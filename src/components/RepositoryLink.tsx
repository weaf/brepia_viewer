import { GitHubIcon } from "@/components/icons/CompanyIcons";

export function RepositoryLink({ compact = false, iconOnly = false }: { compact?: boolean; iconOnly?: boolean }) {
  return (
    <a
      href="https://github.com/weaf/brepia_viewer"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="View Brepia Viewer repository on GitHub"
      title="View source code on GitHub (opens in a new tab)"
      className={compact
        ? "inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md border border-adam-neutral-700 bg-[var(--brepia-secondary-button)] px-2.5 text-[11px] font-medium text-adam-neutral-200 transition-colors hover:bg-adam-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
        : "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md border border-adam-neutral-700 bg-[var(--brepia-secondary-button)] px-3 text-xs font-medium text-adam-neutral-200 transition-colors hover:border-adam-neutral-500 hover:bg-adam-neutral-800 hover:text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"}
    >
      <GitHubIcon className="h-4 w-4" aria-hidden="true" />
      <span className={iconOnly ? "hidden" : undefined}>GitHub</span>
    </a>
  );
}
