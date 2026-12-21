import { FileCode2, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { projectFileBasename } from '@/lib/projectFileName';

/**
 * Compact project file rows: one row per file with only the file name and
 * an edit icon. The full path stays in the tooltip and the button's
 * aria-label so files with the same name in different folders stay
 * distinguishable for assistive technology.
 */
export function ProjectFilesList({
  files,
  assetCount = 0,
  onOpenFile,
}: {
  files: readonly { path: string }[];
  assetCount?: number;
  onOpenFile: (path: string) => void;
}) {
  return (
    <div className="border-b border-adam-neutral-700 bg-adam-bg-secondary-dark px-3 py-1">
      <h2 className="sr-only">
        Project files
        {assetCount
          ? ` (${files.length} source ${files.length === 1 ? 'file' : 'files'}, ${assetCount} ${assetCount === 1 ? 'asset' : 'assets'})`
          : ''}
      </h2>
      <div className="max-h-44 overflow-y-auto">
        {files.map(file => {
          const basename = projectFileBasename(file.path);
          return (
            <div
              key={file.path}
              data-testid="project-file-row"
              className="flex w-full items-center gap-2 text-xs text-adam-neutral-300"
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-mono" title={file.path}>
                {basename}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-11 w-11 shrink-0 text-adam-neutral-200 hover:bg-adam-neutral-800"
                aria-label={'Edit ' + file.path}
                title={'Edit ' + file.path}
                onClick={() => onOpenFile(file.path)}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
