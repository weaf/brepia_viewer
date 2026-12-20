import { StartClient } from "@tanstack/react-start/client";
import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";
import { registerServiceWorkerWhenIdle } from "@/lib/registerServiceWorker";

// Offline/PWA: register the build-generated service worker after load.
// A waiting update is offered, never forced, so ongoing work is not
// interrupted; local projects are stored in the browser either way.
registerServiceWorkerWhenIdle({
  onUpdateAvailable: (applyUpdate) => {
    toast({
      title: "Update available",
      description:
        "A new version of Brepia Viewer is ready. Reload when it suits you — your local projects stay saved in this browser.",
      duration: Infinity,
      action: (
        <ToastAction altText="Reload to update" onClick={applyUpdate}>
          Reload
        </ToastAction>
      ),
    });
  },
});

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
  );
});
