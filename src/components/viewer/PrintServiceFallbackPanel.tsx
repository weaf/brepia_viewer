import { Download, ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PrintService } from "@/config/printServices";

export type PrintServiceFallbackReason =
  | "popup-blocked"
  | "timeout"
  | "link";

/**
 * Manual fallback for "Order print": when the model file could not be
 * handed to the service automatically (popup blocked, no protocol answer,
 * or a link-only service), the user downloads the same file here and
 * uploads it at the service. Nothing was sent anywhere by showing this.
 */
export function PrintServiceFallbackPanel({
  service,
  filename,
  reason,
  onDownload,
  onClose,
}: {
  service: PrintService;
  filename: string;
  reason: PrintServiceFallbackReason;
  onDownload: () => void;
  onClose: () => void;
}) {
  const explanation =
    reason === "popup-blocked"
      ? `Your browser blocked the ${service.name} tab, so the model could not be sent automatically.`
      : reason === "timeout"
        ? `${service.name} did not confirm receiving the model, so it may not have arrived.`
        : `${service.name} takes the model file as an upload.`;
  return (
    <section
      aria-label={`Order print from ${service.name}`}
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
          <h2 className="text-sm font-semibold">
            Order print from {service.name}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-adam-neutral-300">
            {explanation} Download the model file here and upload it at{" "}
            {service.name} instead — it is the same file the automatic
            handoff would have sent.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0"
          aria-label="Close order print panel"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          className="h-11 shrink-0 gap-1.5 px-3"
          onClick={onDownload}
        >
          <Download className="h-4 w-4" aria-hidden="true" /> Download{" "}
          {filename}
        </Button>
        <Button asChild variant="outline" className="h-11 shrink-0 gap-1.5 px-3">
          <a href={service.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open{" "}
            {service.name}
          </a>
        </Button>
      </div>
    </section>
  );
}
