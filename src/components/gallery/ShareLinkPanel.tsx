import { useEffect, useRef, useState } from "react";
import { Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Visible, copyable share link. The link carries the model and its current
 * parameter values only — gradient settings live in the preview/export
 * state and are not part of the link format, which the panel states
 * plainly instead of implying everything is shared. Opening the panel
 * never touches the clipboard — copying happens only when the user
 * presses Copy link — and the link stays on screen as the fallback
 * when the clipboard is unavailable.
 */
export function ShareLinkPanel({
  url,
  onClose,
}: {
  url: string;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [copyStatus, setCopyStatus] = useState(
    "Copy this link to share the model.",
  );

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus("Link copied to the clipboard.");
    } catch {
      inputRef.current?.focus();
      inputRef.current?.select();
      setCopyStatus("Could not copy automatically — copy the selected link manually.");
    }
  };

  useEffect(() => {
    // Focus/select for keyboard users, but do not copy: silently
    // replacing the clipboard just because a panel opened is a surprise.
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [url]);

  return (
    <section
      id="share-link-panel"
      aria-label="Share model link"
      className="mx-3 mt-3 rounded-md border border-adam-neutral-700 bg-adam-bg-secondary-dark px-3 py-3 lg:mx-5"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Share this model</h2>
          <p className="mt-1 text-xs leading-relaxed text-adam-neutral-300">
            Anyone with the link can open this model with the current
            parameter values — no sign-in needed. Gradient settings are
            not included in the link.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0"
          aria-label="Close share link panel"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <Input
          ref={inputRef}
          readOnly
          value={url}
          aria-label="Share link"
          className="min-w-0 flex-1 font-mono text-xs"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          className="h-11 shrink-0 gap-1.5 px-3"
          onClick={() => void copyLink()}
        >
          <Copy className="h-4 w-4" aria-hidden="true" /> Copy link
        </Button>
      </div>
      <p role="status" aria-live="polite" className="mt-2 text-xs text-adam-neutral-300">
        {copyStatus}
      </p>
    </section>
  );
}
