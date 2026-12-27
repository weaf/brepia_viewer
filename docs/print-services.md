# Print services ("Order print")

The Export menu can hand the current model to an external print service so
the user can get a price quote and order a physical print. Brepia is
generic: services live in a registry, and adding one is a registry entry —
no new UI code.

## Registry

Services are registered in `src/config/printServices.ts`:

```ts
{
  id: "noty-print-lab",          // stable, unique
  name: "Noty Print Lab",        // shown in the Export menu
  description: "Get a price quote and order a 3D print of this model.",
  url: "https://weaf.github.io/Noty-design-print-price-estimator/",
  origin: "https://weaf.github.io",  // must equal the URL's origin
  handoffMethod: "postMessage",      // or "link"
}
```

- `postMessage` services receive the model file through the protocol below.
- `link` services are simply opened in a new tab; the user downloads the
  model file in Brepia and uploads it at the service.
- URLs must be https (http is allowed for localhost during development),
  and `origin` must match the URL's origin. The registry is validated
  before anything is opened or sent.

The file handed over comes from the Export menu's single 3MF
generation. A colored model is sent as the Orca Color (Single Object)
variant — standard color data plus Orca filament painting
(`paint_color`) and filament colors in the project settings, which
Orca-based tools need to show and slice the colors; the generic
`.3MF`'s standard color data alone renders uncolored there. An
uncolored model is sent as the generic `.3MF`, and when a gradient is
active the physical gradient archive is sent instead. The manual
fallback download is the same file.

## Handoff protocol v1

Nothing is sent without the user's click on the service in the Export
menu. The sequence:

1. Brepia opens the service `url` in a new tab/window.
2. On load, the service sends to `window.opener`:
   `{ type: "brepia:print-service-ready", version: 1 }`
   (target origin: the Brepia origin, e.g. `https://viewer.notydesign.se`).
3. Brepia verifies the message's `event.source` is the window it opened
   and `event.origin` is the service's registered `origin`, then sends to
   that origin only:

   ```js
   {
     type: "brepia:print-service-handoff",
     version: 1,
     file: { name: "model.3mf", mimeType: "model/3mf", data: ArrayBuffer },
     model: { name: "Model name", sourceUrl: "https://…" } // both optional
   }
   ```

   `model.sourceUrl` is present for built-in library models and links back
   to the model in Brepia.
4. The service validates the message (Brepia origin, file extension
   `.3mf`/`.stl`/`.obj`, size limit) and replies to `window.opener`:
   `{ type: "brepia:print-service-received", version: 1 }`

Timeouts: if `ready` does not arrive within 20 seconds, or `received`
within 30 seconds after the handoff, Brepia shows a manual fallback —
download the model file and upload it at the service (with a link). The
same fallback appears when the browser blocks the popup. A service that
never implements the protocol therefore still works through the fallback,
but `link` is the honest registry entry for such a service.

## Adding a service

1. Implement the protocol above on the service page (steps 2 and 4), or
   decide on `link`.
2. Add one entry to `PRINT_SERVICES` in `src/config/printServices.ts`.
3. The service appears under "Order print" in the Export menu.
