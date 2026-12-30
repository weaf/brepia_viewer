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

   When the model is a built-in library model at exactly its default
   parameters or one of its Customizer presets, the handoff also carries
   a pre-sliced estimate (see below), so the service can price the model
   immediately instead of slicing it in the visitor's browser:

   ```js
   printEstimate: {
     version: 1,
     source: "pre-sliced",
     modelId: "parametric-designs:Ball_Buddies/ball_buddies.scad",
     presetName: "01 Pac-Man", // absent for default parameters
     parameterHash: "…",       // SHA-256 of the canonical parameter values
     dimensionsMm: { x: 148.33, y: 102.48, z: 140.53 },
     printTimeSeconds: 72960,
     filaments: [{ colorHex: "#FFCC05", grams: 87.2 }, …],
     primeTowerGrams: 19.8,    // already included in filaments
     profile: { printer: "Snapmaker U1 (0.4 nozzle)", material: "PLA" }
   }
   ```

   The field is optional and backward compatible: a service that does
   not know it ignores it and slices as before. A service that uses it
   validates the values against the file it received (dimensions,
   plausible grams/time) and falls back to slicing when they do not
   agree. Only grams and seconds are sent — the service applies its
   own per-kg and per-hour prices. Changed parameters, hand-edited
   code, uploads and gradient archives never carry an estimate.
4. The service validates the message (Brepia origin, file extension
   `.3mf`/`.stl`/`.obj`, size limit) and replies to `window.opener`:
   `{ type: "brepia:print-service-received", version: 1 }`

Timeouts: if `ready` does not arrive within 20 seconds, or `received`
within 30 seconds after the handoff, Brepia shows a manual fallback —
download the model file and upload it at the service (with a link). The
same fallback appears when the browser blocks the popup. A service that
never implements the protocol therefore still works through the fallback,
but `link` is the honest registry entry for such a service.

## Pre-sliced estimates

`src/lib/printEstimates.json` holds slice results for every built-in
model at its default parameters and each Customizer preset, generated
offline by `scripts/generate-print-estimates.mjs`:

```sh
npm run estimates:print            # regenerate whatever is stale
npm run estimates:print -- --force # re-slice everything
```

The generator compiles each parameter set with the vendored OpenSCAD
WASM (the same coloured geometry the preview and export use) and
slices it headless with three-slicer — the OrcaSlicer WASM kernel the
print service quotes with, a devDependency here — using the service's
profile: Snapmaker U1 (0.4 nozzle), "0.20 Standard" process, Snapmaker
PLA filament, and the service's print settings (infill, walls, speeds,
supports, 270×270×270 mm build volume) written over the presets.
Grams come from the kernel's filament stats, per tool when the model
is painted, prime tower/purge included; print time from the kernel
estimate, or integrated from the G-code when the painted path reports
none. If the service changes its profile or print settings, update the
constants at the top of the generator and regenerate.

Each estimate is keyed by model, the catalog fingerprint of the
model's folder (`sourceRevision`, the same revision the thumbnail
cache keys on) and the SHA-256 of the canonical parameter values
(`shared/printEstimate.ts`, shared by app and generator so the hash
cannot drift). At handoff time an estimate is attached only when the
model revision still matches, the source is the library source with
only parameter values changed, and the hash matches a sliced set —
so a model changed in its library simply stops hitting until the
estimates are regenerated, and is never priced from stale numbers.
The file records the catalog tree SHA it was generated from and a
`failures` list: parameter sets that are larger than the build volume
in the sliced orientation (the service quotes those from a labelled
geometry estimate instead), or that fail to compile or slice, with the
reason. Regenerate after the model library changes; unchanged models
are reused, so a refresh only slices what actually changed.

## Adding a service

1. Implement the protocol above on the service page (steps 2 and 4), or
   decide on `link`.
2. Add one entry to `PRINT_SERVICES` in `src/config/printServices.ts`.
3. The service appears under "Order print" in the Export menu.
