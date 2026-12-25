<div align="center">
  <img src="./public/brepia-logo.svg" alt="Brepia Viewer" width="420" />
</div>

# Brepia Viewer

Brepia Viewer is a web-based OpenSCAD editor and 3D viewer.

[Open Brepia Viewer](https://viewer.notydesign.se/)

Browse OpenSCAD models or open your own `.scad` files and project folders. Edit the code, adjust parameters, and preview the result in 3D. OpenSCAD runs in your browser, and your imported models and edits are saved locally in that browser.

## Features

- Model gallery with designs from public GitHub repositories, plus import of public OpenSCAD files, folders and GitHub repositories from URL.
- OpenSCAD editor with syntax highlighting, autocomplete, search and code templates.
- Live parameter controls, saved parameter variants and OpenSCAD Customizer JSON presets.
- 3D preview with distance/angle measurement, part selection and Part Move.
- Gradient: physical multi-filament color regions (Rings, Lines and Dither, including general 3D models) exported as 3MF through the export menu.
- Import and save local OpenSCAD projects; projects and edits stay in your browser.
- Works offline after the first visit (installable PWA): the app shell, OpenSCAD WASM and library zips are precached by a service worker, and previously browsed built-in models stay available. Updates are offered in the app instead of interrupting ongoing work.
- Export to STL, 3MF, OFF, AMF, WRL and other OpenSCAD formats, including Orca Color and Snapmaker U1 3MF variants from the export menu.

## 3MF color exports

All 3MF variants are exported from the same place: the **Export** menu, and
all of them carry the model colors.

- **.3MF:** Generic 3MF with standard color data for most slicers; whether a
  slicer turns the colors into filament assignments depends on the slicer.
- **Orca Color — Single Object:** For Orca Slicer; colors as filament
  painting on one 3MF object.
- **Orca Color — Parts:** Separate 3MF parts where possible, keeping their
  color assignments through splitting.
- **Snapmaker U1:** The Orca exports plus a Snapmaker U1 printer/process
  profile for the selected nozzle. The original layout and scale are preserved
  regardless of build volume. Arrange parts in the slicer before printing.
- **Physical gradient:** When Gradient is active, the export menu's 3MF
  contains the physical filament regions instead.

Check part geometry and filament assignments in OrcaSlicer or Snapmaker Orca before printing.

## Share model links

Brepia Viewer can open a model directly from a shareable link. Example:

```text
https://viewer.notydesign.se/?model=https%3A%2F%2Fexample.org%2Fmodels%2Fbox.scad
```

When a GitHub folder contains an **OpenSCAD Customizer JSON** with `fileFormatVersion: "1"` and `parameterSets`, Viewer automatically imports its named variants into **Presets** alongside the selected SCAD model. This works with GitHub folder imports, direct GitHub links and built-in GitHub library models. There is no need to upload the JSON separately. Viewer prefers `model.json` alongside `model.scad`, or uses a differently named JSON when exactly one SCAD model shares that folder. When several SCAD models or unrelated JSON files share a folder without matching names, Viewer does not guess. Invalid or oversized JSON is reported without preventing the SCAD model from loading. A preset is applied only when you select it; local edits are preserved on library refresh.

The `model` parameter accepts a direct HTTPS `.scad` file hosted with CORS enabled, or a public GitHub repository, folder or `.scad` file link. A GitHub `blob` link identifies the entrypoint and opens it with its project dependencies; a repository containing multiple models may ask the visitor to choose an entrypoint first. External models are imported as **local browser copies**: the link grants no write access to the source repository.

For curated library models, the editor's **Share** button copies a stable library-model link:

```text
https://viewer.notydesign.se/?library=parametric-designs&file=Box%2FBox.scad
```

The library ID and path identify the model in the JSON registry. Share links always open the model as it exists in that library, with local browser changes preserved where applicable. Only models publicly accessible to the visitor can be fetched.

Share links can also carry parameter values in a validated `params` query value (base64url-encoded JSON). The editor's **Share** button includes the current parameter values, so the recipient opens the model with the same settings. Values are applied only to the recipient's local copy; unknown or type-mismatched parameters are reported and skipped, and opening the same link without `params` restores the model's own defaults.

## Contribute a model library

All public GitHub model sources shown in the built-in gallery are listed in [`src/lib/modelRepositories.json`](src/lib/modelRepositories.json). To propose another source, fork the project, add a single JSON entry and submit a pull request. **No TypeScript changes are required.**

```json
{
  "id": "your-library",
  "label": "Your models",
  "owner": "github-user",
  "repository": "public-openscad-models",
  "branch": "main",
  "path": "models"
}
```

The registry is a JSON **array**; add the object alongside existing entries. `id` must be unique and stable. `path` is relative to repository root, or `""` to include all folders. Only public GitHub repositories are supported as curated libraries. No URLs, commands, credentials, scripts, external API hosts, or custom ports are accepted in this registry. A maintainer reviews each PR and CI runs validation, tests, lint and a production build. PR approval is a curation and safety decision, not a guarantee that user-supplied SCAD geometry is harmless; do not add private or untrusted model sources.

Use the **Library** filter above the model gallery to display a specific source without hiding other sources permanently.

The gallery checks GitHub when opened or reloaded, and rechecks before opening a model from an older listing. A local catalog remains available when the network is unavailable. Model and preset downloads use revision-specific URLs. Reopening a built-in model carries compatible Customizer choices onto the new source while retaining manual edits. So that a first-time visitor still sees the models when the API cannot be reached (for example when GitHub's unauthenticated rate limit is already exhausted on their IP), a snapshot of the catalog is baked into the app bundle at `src/lib/catalogSnapshot.json` and used as a fallback, with a notice in the gallery when it is shown. The fresh API catalog always wins over the snapshot. Maintainers can refresh the snapshot with `npm run snapshot:catalog` after models are added or renamed in a library.

## Run locally

Requires [Node.js](https://nodejs.org/) 20.19+ or 22.12+ and npm 10+.

```bash
git clone https://github.com/weaf/brepia_viewer.git
cd brepia_viewer
npm ci
./start.sh
```

Open the local address shown in the terminal (usually `http://localhost:8005/`). For development with live reload, run `npm run dev` instead of `./start.sh`.

Brepia Viewer is open source under [GPL-3.0](LICENSE). See [Third-party notices](THIRD_PARTY_NOTICES.md) for credits.
