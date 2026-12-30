import type { PrintService } from "@/config/printServices";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Confirmation before the model leaves brepia viewer for an external print
 * service. Brepia stays generic: it shows the model, its size and colors
 * and the chosen service — price and ordering belong to the service.
 */
export function OrderPrintConfirmDialog({
  service,
  modelName,
  dimensionsMm,
  colorCount,
  changedSettings = [],
  includedParts = null,
  onCancel,
  onConfirm,
}: {
  service: PrintService | null;
  modelName: string;
  dimensionsMm: readonly [number, number, number] | null;
  colorCount: number;
  /** Customized text/name and other changed settings, plain words. */
  changedSettings?: readonly { label: string; value: string }[];
  /** What the sent file contains, when the model has a parts choice. */
  includedParts?: string | null;
  onCancel: () => void;
  onConfirm: (service: PrintService) => void;
}) {
  return (
    <Dialog open={service !== null} onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Order a print from {service?.name}?</DialogTitle>
          <DialogDescription>
            You'll see the price there before paying — checking the price is free and does not commit you to ordering. You are leaving
            brepia viewer: the model file is sent to {service?.name} in a
            new tab, where you finish the order. Nothing is ordered or
            paid yet — Stay here keeps you in brepia viewer.
          </DialogDescription>
        </DialogHeader>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-adam-neutral-400">Model</dt>
            <dd className="font-medium">{modelName}</dd>
          </div>
          {dimensionsMm && (
            <div className="flex justify-between gap-4">
              <dt className="text-adam-neutral-400">Size</dt>
              <dd className="font-medium">
                {dimensionsMm.map((value) => value.toFixed(1)).join(" × ")} mm ({dimensionsMm.map((value) => (value / 10).toFixed(1)).join(" × ")} cm)
              </dd>
            </div>
          )}
          {includedParts && (
            <div className="flex justify-between gap-4">
              <dt className="text-adam-neutral-400">Included</dt>
              <dd className="break-words text-right font-medium">{includedParts}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-adam-neutral-400">Colors</dt>
            <dd className="font-medium">
              {colorCount > 1 ? `${colorCount} colors` : "One color"}
            </dd>
          </div>
          {changedSettings.slice(0, 6).map((setting) => (
            <div key={setting.label} className="flex justify-between gap-4">
              <dt className="text-adam-neutral-400">{setting.label}</dt>
              <dd className="break-words text-right font-medium">{setting.value}</dd>
            </div>
          ))}
          {changedSettings.length > 6 && (
            <div className="flex justify-between gap-4">
              <dt className="text-adam-neutral-400">More changes</dt>
              <dd className="font-medium">{changedSettings.length - 6} more changed settings</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-adam-neutral-400">Print service</dt>
            <dd className="font-medium">{service?.name}</dd>
          </div>
        </dl>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Stay here
          </Button>
          <Button
            type="button"
            className="bg-brepia-primary-button text-brepia-primary-button-text hover:bg-brepia-primary-button-hover"
            onClick={() => { if (service) onConfirm(service); }}
          >
            Continue to {service?.name}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
