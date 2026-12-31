import { default as openscad } from '@/vendor/openscad-wasm/openscad.js';
import { ZipReader, BlobReader, Uint8ArrayWriter } from '@zip.js/zip.js';
import { OpenSCAD } from '@/vendor/openscad-wasm/openscad.d.js';
import WorkspaceFile from '../lib/WorkspaceFile.ts';

import {
  FileSystemWorkerMessageData,
  OpenSCADWorkerMessageData,
  OpenSCADWorkerResponseData,
  type OpenScadCompilePhases,
} from './types';
import OpenSCADError from '@/lib/OpenSCADError';
import { getOpenScadExportFormat } from '@/lib/openScadExportFormats';
import { libraries } from '@/lib/libraries.ts';
import {
  getOpenScadEntrypoint,
  normalizeOpenScadProject,
  type OpenScadProject,
} from '@shared/openScadProject';
import {
  validateOpenScadProjectAssetReferences,
  validateOpenScadProjectSourceReferences,
} from '@shared/openScadProjectReferences';

const fontsConf = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig></fontconfig>`;

// Credit
// https://github.com/seasick/openscad-web-gui/blob/main/src/worker/openSCAD.ts

/**
 * Blank out string literals and comments so library detection only sees
 * active code. Regexes can't do this reliably (a `//` inside a string, a
 * quote inside a comment), so this is a single-pass scanner over OpenSCAD's
 * lexical shapes: double-quoted strings with backslash escapes, `//` line
 * comments, and slash-star block comments. Replaced spans become spaces so a
 * detection regex can never match across a removed region; newlines are kept
 * so nothing merges across lines.
 *
 * Without this, a commented-out `include <BOSL2/std.scad>` (or one quoted in
 * an `echo()`) would trigger a library fetch — and a failed fetch is fatal to
 * the compile, which must never happen for a library the code doesn't use.
 */
export function stripStringsAndComments(code: string): string {
  let out = '';
  let i = 0;
  const n = code.length;
  while (i < n) {
    const ch = code[i];
    if (ch === '"') {
      i++;
      while (i < n && code[i] !== '"') {
        if (code[i] === '\n') out += '\n';
        i += code[i] === '\\' ? 2 : 1;
      }
      i++;
      out += ' ';
    } else if (ch === '/' && code[i + 1] === '/') {
      while (i < n && code[i] !== '\n') i++;
    } else if (ch === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      out += ' ';
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

let defaultFont: ArrayBuffer;

interface BundledLibraryFile {
  path: string;
  content: Uint8Array;
}

/**
 * Unpacked bundled libraries, kept for the worker's lifetime. Every
 * compile runs in a fresh WASM instance, but fetching and unzipping
 * e.g. BOSL2 (thousands of files) again for every model — every
 * gallery thumbnail included — was pure repeated work; only writing
 * the files into the new instance's FS is per-compile.
 */
const bundledLibraryCache = new Map<
  string,
  Promise<BundledLibraryFile[]>
>();

function loadBundledLibrary(
  name: string,
  url: string,
): Promise<BundledLibraryFile[]> {
  let cached = bundledLibraryCache.get(name);
  if (!cached) {
    cached = (async () => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} fetching ${url}`);
      }
      const zip = await response.blob();
      const entries = await new ZipReader(new BlobReader(zip)).getEntries();
      const files = await Promise.all(
        entries
          .filter((entry) => entry.directory === false)
          .map(async (entry) => ({
            path: `/libraries/${name}/${entry.filename}`,
            content: await (entry as { getData: (writer: Uint8ArrayWriter) => Promise<Uint8Array> }).getData(new Uint8ArrayWriter()),
          })),
      );
      return files;
    })();
    // A failed load must not poison the cache for the session.
    cached.catch(() => bundledLibraryCache.delete(name));
    bundledLibraryCache.set(name, cached);
  }
  return cached;
}

class OpenSCADWrapper {
  log: { stdErr: string[]; stdOut: string[] } = {
    stdErr: [],
    stdOut: [],
  };

  files: WorkspaceFile[] = [];

  async getInstance(phases?: OpenScadCompilePhases): Promise<OpenSCAD> {
    const wasmStartedAt = performance.now();
    const instance = await openscad({
      noInitialRun: true,
      print: this.logger('stdOut'),
      printErr: this.logger('stdErr'),
    });
    if (phases) phases.wasmInitMs = performance.now() - wasmStartedAt;
    const fontsStartedAt = performance.now();
    try {
      if (!defaultFont) {
        const fontResponse = await fetch(
          `${import.meta.env.BASE_URL}Geist-Regular.ttf`,
        );
        defaultFont = await fontResponse.arrayBuffer();
      }

      // Make sure the root directory exists
      this.createDirectoryRecursive(instance, 'fonts');

      // Write the font.conf file
      instance.FS.writeFile('/fonts/fonts.conf', fontsConf);

      // Add default font
      instance.FS.writeFile(
        '/fonts/Geist-Regular.ttf',
        new Int8Array(defaultFont),
      );
    } catch (error) {
      console.error('Error setting up fonts', error);
    }
    if (phases) phases.fontSetupMs = performance.now() - fontsStartedAt;

    const cachedFilesStartedAt = performance.now();
    for (const file of this.files) {
      // Make sure the directory of the file exists
      if (file.path) {
        const path = file.path.split('/');
        path.pop();
        const dir = path.join('/');

        if (dir && !this.fileExists(instance, dir)) {
          this.createDirectoryRecursive(instance, dir);
        }

        const content = await file.arrayBuffer();
        instance.FS.writeFile(file.path, new Int8Array(content));
      }
    }
    if (phases) phases.cachedFilesMs = performance.now() - cachedFilesStartedAt;

    return instance;
  }

  fileExists(instance: OpenSCAD, path: string) {
    try {
      instance.FS.stat(path);
      return true;
    } catch {
      return false;
    }
  }

  createDirectoryRecursive(instance: OpenSCAD, path: string) {
    const parts = path.split('/');
    let currentPath = '';

    for (const part of parts) {
      currentPath += '/' + part;

      if (!this.fileExists(instance, currentPath)) {
        instance.FS.mkdir(currentPath);
      }
    }
  }

  logger = (type: 'stdErr' | 'stdOut') => (text: string) => {
    this.log[type].push(text);
  };

  /**
   *
   * @param data
   * @returns
   */
  async exportFile(
    data: OpenSCADWorkerMessageData,
  ): Promise<OpenSCADWorkerResponseData> {
    const parameters = data.params.map(({ name, type, value }) => {
      if (type === 'string' && typeof value === 'string') {
        value = this.escapeShell(value);
      } else if (type === 'number[]' && Array.isArray(value)) {
        value = `[${value.join(',')}]`;
      } else if (type === 'string[]' && Array.isArray(value)) {
        value = `[${value
          .map((item) => {
            if (typeof item === 'string') return this.escapeShell(item);
          })
          .join(',')}]`;
      }

      return `-D${name}=${value}`;
    });

    const { exportFormat } = getOpenScadExportFormat(data.fileType);

    parameters.push(`--export-format=${exportFormat}`);
    parameters.push(`--backend=manifold`);
    parameters.push(`--enable=lazy-union`);

    return await this.executeOpenscad(data.project, data.fileType, parameters);
  }

  /**
   *
   * @param data
   * @returns
   */
  async preview(
    data: OpenSCADWorkerMessageData,
  ): Promise<OpenSCADWorkerResponseData> {
    const parameters = data.params
      .map(({ name, type, value }) => {
        if (type === 'string' && typeof value === 'string') {
          value = this.escapeShell(value);
        } else if (type === 'number[]' && Array.isArray(value)) {
          value = `[${value.join(',')}]`;
        } else if (type === 'string[]' && Array.isArray(value)) {
          value = `[${value
            .map((item) => {
              if (typeof item === 'string') return this.escapeShell(item);
            })
            .join(',')}]`;
        } else if (type === 'boolean[]' && Array.isArray(value)) {
          value = `[${value.join(',')}]`;
        }
        return `-D${name}=${value}`;
      })
      .filter((x) => !!x);

    // In addition to the primary STL output, emit an OFF file —
    // OpenSCAD's manifold backend preserves per-face colors in OFF
    // (RGBA appended to each face line), which we parse client-side to
    // render OpenSCAD color() calls. --backend=manifold is required to
    // get the color-aware mesh; --enable=manifold was the old
    // (now-default) experimental flag and does not alone enable color
    // propagation.
    //
    // The STL companion is written to /out.binstl: the .binstl
    // extension selects binary STL per output, while the global
    // --export-format would override the /out.off companion too.
    // ASCII STL was the dominant cost for heavy models — the
    // articulated snake's companion was 419 MB of text and most of
    // its >90s preview compile; binary is 66 MB and identical
    // geometry. Verified against the vendored 2025.03.25 WASM build:
    // `-o /out.binstl -o /out.off` yields binary STL plus colored OFF
    // in one call.
    //
    // Multi-output via two -o flags is supported by that build: the
    // help text notes "May be used multiple times for different
    // exports". If an older wasm is ever vendored, this will need
    // re-verification.
    const exportParams = [
      '--backend=manifold',
      '--enable=lazy-union',
      '--enable=roof',
    ];
    if (data.fastPreview) {
      // The model's own fast preview geometry (OpenSCAD F5 semantics).
      // Only ever set after a full preview timed out; exports never
      // carry this flag.
      exportParams.push('-D$preview=true');
    }

    const includeColorData = data.includeColorData !== false;
    const render = await this.executeOpenscad(
      data.project,
      data.fileType,
      parameters.concat(exportParams),
      includeColorData ? [{ path: '/out.off', key: 'off' }] : [],
      data.fileType === 'stl' ? 'binstl' : undefined,
    );

    // Check `render.log.stdErr` for "Current top level object is not a 3d object."
    // and if it is, rerun it with exporting the preview as a SVG.
    if (
      render.log.stdErr.includes('Current top level object is not a 3D object.')
    ) {
      // Create the SVG, which will internally be saved as out.svg.
      // Use the same flag set as the 3D path — the 2025.x build dropped
      // --enable=manifold / --enable=fast-csg in favor of --backend=manifold.
      const svgExport = await this.executeOpenscad(
        data.project,
        'svg',
        parameters.concat([
          '--export-format=svg',
          '--backend=manifold',
          '--enable=lazy-union',
          '--enable=roof',
        ]),
      );

      if (svgExport.exitCode === 0) {
        return svgExport;
      }

      // If the SVG export failed, return the original error, but add the logs from the SVG export
      render.log.stdErr.push(...svgExport.log.stdErr);
      render.log.stdOut.push(...svgExport.log.stdOut);
    }

    return render;
  }

  async writeFile(data: FileSystemWorkerMessageData) {
    // XXX Because of a bug I haven't figured out yet, where OpenSCAD would throw
    // a number as an error, we cannot use a persistent instance of OpenSCAD. Instead,
    // we have to create a new instance every time we want to use OpenSCAD. That is
    // why the files are stored in this class, instead of written to the FS of OpenSCAD.

    // Filter out any existing file with the same path
    this.files = this.files.filter((file) => file.path !== data.path);

    // Only add the file if content exists
    if (data.content) {
      let workspaceFile: WorkspaceFile;

      if (data.content instanceof ArrayBuffer) {
        // Reconstruct WorkspaceFile from transferred ArrayBuffer
        workspaceFile = new WorkspaceFile([data.content], data.path, {
          path: data.path,
          type: data.type || 'application/octet-stream',
        });
      } else if (data.content instanceof File) {
        // It's a File/WorkspaceFile - wrap it to ensure path is set
        workspaceFile = new WorkspaceFile(
          [data.content],
          data.content.name || data.path,
          {
            path: data.path,
            type: data.content.type || 'application/octet-stream',
          },
        );
      } else {
        // Unknown type, skip
        return false;
      }

      // Ensure the path is set before adding
      if (!workspaceFile.path) {
        workspaceFile.path = data.path;
      }
      this.files.push(workspaceFile);
    }

    return true;
  }

  async readFile(
    data: FileSystemWorkerMessageData,
  ): Promise<FileSystemWorkerMessageData> {
    const found = this.files.find((file) => file.path === data.path);

    return {
      path: data.path,
      content: found,
    };
  }

  async unlinkFile(data: FileSystemWorkerMessageData) {
    this.files = this.files.filter((file) => file.path !== data.path);

    return true; // TODO `boolean` might not be the best thing to return here
  }

  /**
   *
   * @param code Code for the OpenSCAD input file
   * @param fileType e.g. STL, AMF, 3MF, OFF, etc
   * @param parameters array of parameters to pass to OpenSCAD
   * @returns
   */
  async executeOpenscad(
    project: OpenScadProject,
    fileType: string,
    parameters: string[],
    extraOutputs: { path: string; key: string }[] = [],
    outputExtension?: string,
  ): Promise<OpenSCADWorkerResponseData> {
    const start = Date.now();
    const totalStartedAt = performance.now();
    const compilePhases: OpenScadCompilePhases = {
      wasmInitMs: 0,
      fontSetupMs: 0,
      cachedFilesMs: 0,
      projectMountMs: 0,
      libraryLoadMs: 0,
      callMainMs: 0,
      outputReadMs: 0,
      totalMs: 0,
    };

    // Reset log
    this.log.stdErr = [];
    this.log.stdOut = [];

    const normalizedProject = normalizeOpenScadProject(project);
    const references =
      validateOpenScadProjectSourceReferences(normalizedProject);
    validateOpenScadProjectAssetReferences(normalizedProject);
    const bundledLibraryNames = new Set(
      references
        .filter((reference) => reference.bundledLibrary)
        .map(
          (reference) => reference.target.replace(/\\/g, '/').split('/', 1)[0],
        ),
    );
    const entrypoint = getOpenScadEntrypoint(normalizedProject);
    const projectRoot = '/project';
    const inputFile = `${projectRoot}/${normalizedProject.entrypointPath}`;
    const outputFile = '/out.' + (outputExtension ?? fileType);
    const instance = await this.getInstance(compilePhases);
    const importLibraries: string[] = [];
    const mountingStartedAt = performance.now();

    // Mount exactly this request's normalized source project into the fresh WASM FS.
    this.createDirectoryRecursive(instance, projectRoot);
    for (const file of normalizedProject.files) {
      const projectPath = `${projectRoot}/${file.path}`;
      const pathParts = projectPath.split('/');
      pathParts.pop();
      const dir = pathParts.join('/');
      if (dir && !this.fileExists(instance, dir)) {
        this.createDirectoryRecursive(instance, dir);
      }
      instance.FS.writeFile(projectPath, file.content);
    }

    const projectSourcePaths = new Set(
      normalizedProject.files.map((file) => file.path),
    );

    if (normalizedProject.assets?.length) {
      // Explicit assets are hydrated into the persistent worker cache under
      // their exact project-relative manifest path. Mount only declared assets
      // into /project so imports from support files keep their normal relative
      // semantics and unrelated cached files cannot leak into the project.
      const cachedFiles = new Map(
        this.files
          .filter(
            (file): file is WorkspaceFile & { path: string } => !!file.path,
          )
          .map((file) => [file.path, file]),
      );
      for (const asset of normalizedProject.assets) {
        if (projectSourcePaths.has(asset.path)) {
          throw new Error(
            `OpenSCAD project asset collides with project source: ${asset.path}`,
          );
        }
        const cachedAsset = cachedFiles.get(asset.path);
        if (!cachedAsset) {
          throw new Error(
            `OpenSCAD project asset is not hydrated: ${asset.path}`,
          );
        }
        const projectPath = `${projectRoot}/${asset.path}`;
        const pathParts = projectPath.split('/');
        pathParts.pop();
        const dir = pathParts.join('/');
        if (dir && !this.fileExists(instance, dir)) {
          this.createDirectoryRecursive(instance, dir);
        }
        const content = await cachedAsset.arrayBuffer();
        instance.FS.writeFile(projectPath, new Int8Array(content));
      }
    }

    if (!this.fileExists(instance, '/libraries')) {
      instance.FS.mkdir('/libraries');
    }

    compilePhases.projectMountMs = performance.now() - mountingStartedAt;
    const libraryStartedAt = performance.now();

    // Detect against comment- and string-stripped source so only ACTIVE
    // statements count — a commented-out include must not trigger a (now
    // fatal-on-failure) library fetch.
    // Project reference validation already strips comments/strings and scans
    // every source file, so bundled libraries used only by support files are
    // loaded just like libraries referenced by the entrypoint.
    for (const library of libraries) {
      if (
        bundledLibraryNames.has(library.name) &&
        !importLibraries.includes(library.name)
      ) {
        importLibraries.push(library.name);

        try {
          const files = await loadBundledLibrary(library.name, library.url);
          for (const file of files) {
            const pathParts = file.path.split('/');
            pathParts.pop();
            const dir = pathParts.join('/');
            if (dir && !this.fileExists(instance, dir)) {
              this.createDirectoryRecursive(instance, dir);
            }
            instance.FS.writeFile(file.path, file.content);
          }
        } catch (error) {
          throw new Error(
            `Failed to load OpenSCAD library ${library.name}: ` +
              (error instanceof Error ? error.message : String(error)),
            { cause: error },
          );
        }
      }
    }

    compilePhases.libraryLoadMs = performance.now() - libraryStartedAt;

    const extraOutputArgs = extraOutputs.flatMap(({ path }) => ['-o', path]);
    const args = [
      inputFile,
      '-o',
      outputFile,
      ...extraOutputArgs,
      ...parameters,
    ];
    let exitCode;
    let output;
    const extras: Record<string, Uint8Array> = {};

    const callMainStartedAt = performance.now();
    try {
      exitCode = instance.callMain(args);
    } catch (error) {
      throw new OpenSCADError(
        'Brepia exited with an error' +
          (error instanceof Error ? ': ' + error.message : ''),
        entrypoint.content,
        this.log.stdErr,
      );
    }

    compilePhases.callMainMs = performance.now() - callMainStartedAt;
    const outputStartedAt = performance.now();
    if (exitCode === 0) {
      try {
        output = instance.FS.readFile(outputFile, { encoding: 'binary' });
      } catch (error) {
        if (error instanceof Error) {
          throw new Error('Brepia cannot read created file: ' + error.message, { cause: error });
        } else {
          throw new Error('Brepia cannot read created file', { cause: error });
        }
      }

      for (const { path, key } of extraOutputs) {
        try {
          extras[key] = instance.FS.readFile(path, { encoding: 'binary' });
        } catch {
          // Missing extra output is non-fatal.
        }
      }
    } else {
      throw new OpenSCADError(
        'Brepia did not exit correctly',
        entrypoint.content,
        this.log.stdErr,
      );
    }

    compilePhases.outputReadMs = performance.now() - outputStartedAt;
    compilePhases.totalMs = performance.now() - totalStartedAt;
    return {
      output,
      exitCode,
      duration: Date.now() - start,
      compilePhases,
      log: this.log,
      fileType,
      extraOutputs: Object.keys(extras).length > 0 ? extras : undefined,
    };
  }

  escapeShell(cmd: string) {
    return '"' + cmd.replace(/(["'$`\\])/g, '\\$1') + '"';
  }
}

export default OpenSCADWrapper;
