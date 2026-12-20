import { describe, expect, it } from 'vitest';
import {
  OPENSCAD_CONSOLE_MAX_ENTRIES,
  parseOpenScadConsoleLog,
} from './openScadConsole';

// Line shapes verified against the vendored OpenSCAD WASM build.
const RENDER_STATS = [
  'Could not initialize localization (application path is \'/\').',
  'Geometries in cache: 1',
  'Geometry cache size in bytes: 792',
  'CGAL Polyhedrons in cache: 0',
  'CGAL cache size in bytes: 0',
  'Total rendering time: 0:00:00.008',
  'Top level object is a 3D object (PolySet):',
  '   Convex:       yes',
  '   Facets:         6',
];

describe('parseOpenScadConsoleLog', () => {
  it('extracts echo output from a successful render and drops render stats', () => {
    const result = parseOpenScadConsoleLog({
      stdOut: [],
      stdErr: ['ECHO: "hello", 3', 'ECHO: x = 42', ...RENDER_STATS],
    });
    expect(result.entries).toEqual([
      { level: 'echo', prefix: 'ECHO', text: '"hello", 3' },
      { level: 'echo', prefix: 'ECHO', text: 'x = 42' },
    ]);
    expect(result.truncatedCount).toBe(0);
  });

  it('classifies warnings, deprecations, errors and traces', () => {
    const result = parseOpenScadConsoleLog({
      stdErr: [
        "WARNING: Ignoring unknown module 'cuboid' in file /main.scad, line 1",
        'DEPRECATED: cylinder() center parameter',
        'ERROR: Assertion \'false\' failed: "nope" in file /main.scad, line 1',
        "TRACE: called by 'assert' in file /main.scad, line 1",
      ],
    });
    expect(result.entries.map((entry) => entry.level)).toEqual([
      'warning',
      'warning',
      'error',
      'error',
    ]);
    expect(result.entries[0].text).toContain('Ignoring unknown module');
  });

  it('keeps unprefixed diagnostics as info and skips blank lines', () => {
    const result = parseOpenScadConsoleLog([
      'ERROR: Parser error: syntax error in file /main.scad, line 2',
      "Can't parse file '/main.scad'!",
      '',
      '   ',
    ]);
    expect(result.entries).toEqual([
      {
        level: 'error',
        prefix: 'ERROR',
        text: 'Parser error: syntax error in file /main.scad, line 2',
      },
      { level: 'info', prefix: null, text: "Can't parse file '/main.scad'!" },
    ]);
  });

  it('returns an empty log for missing or noise-only output', () => {
    expect(parseOpenScadConsoleLog(undefined).entries).toEqual([]);
    expect(parseOpenScadConsoleLog(null).entries).toEqual([]);
    expect(
      parseOpenScadConsoleLog({ stdErr: RENDER_STATS }).entries,
    ).toEqual([]);
  });

  it('caps runaway echo output and reports the omitted count', () => {
    const lines = Array.from(
      { length: OPENSCAD_CONSOLE_MAX_ENTRIES + 25 },
      (_, i) => `ECHO: ${i}`,
    );
    const result = parseOpenScadConsoleLog({ stdErr: lines });
    expect(result.entries).toHaveLength(OPENSCAD_CONSOLE_MAX_ENTRIES);
    expect(result.entries[0].text).toBe('0');
    expect(result.truncatedCount).toBe(25);
  });

  it('preserves repeated echo lines from loops', () => {
    const result = parseOpenScadConsoleLog({
      stdErr: ['ECHO: same', 'ECHO: same', 'ECHO: same'],
    });
    expect(result.entries).toHaveLength(3);
  });
});
