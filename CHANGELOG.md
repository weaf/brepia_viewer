# Changelog

## Unreleased

- Scroll lock is now on by default on mobile: the 3D viewer stays at the top while Customize/Gradient/info scroll in the panel below, so the model never leaves the screen while adjusting parameters — the same behaviour the short-lived "Sticky 3D view" experiment provided, now simply the lock button's default state. Unlocking with the lock button is remembered per device; desktop keeps normal scrolling by default. The sticky and "Drag dimension handles" experiments are removed, including their Experimental menu entries and stored choices; parameters are adjusted in Customize as before.

- Clean 3D view, orientation cube and projection icons restored: the rotation cube is visible by default again on mobile and desktop (smaller, placed clear of the expand button and file-name chip; the toolbar cube button still toggles it), orthographic/perspective is back to the original square/cube icons with accessible names instead of the Ortho/Persp text pill, and the Front/Top/Side/Fit text pill and the dimension strip (size · pieces · colors) are removed from the 3D view entirely — Fit stays as a toolbar icon, and dimensions remain in the info tab/Print check. The mobile viewer is one compact icon row beside the background-brightness control, with no text rows over the model.

- Parameter presentation: only the first parameter group starts open (the rest start collapsed, with counts and changed badges), long lists get a "Changed only" filter plus a showing-count and a clear button in search, and each numeric parameter now uses a two-row layout — full label and value with its correct unit (mm, °, %, ×; ratios also spelled out as a percentage) on the first row, a full-width slider between 44px −/+ steppers on the second, a value bubble while dragging, and "Range … · Original …" in plain text under the field instead of a tooltip. The slider tick marks the model's original value, reset appears only on parameters that actually differ (with a visible "Changed" badge, not color alone), enum choices are humanised ("print_layout" → "Print layout", with a one-line explanation for assembled vs print layout), and sliders announce their value with its unit to assistive tech.

- Flow and representation fixes from the same review: compiling no longer blurs out the model — a progress bar and banner say the previous model stays visible and export waits, with Cancel beside it; "too detailed to list pieces" now says how many pieces there are and that they export together, and color chips are numbered with their share of the surface; the viewer gets a one-time gesture hint; the Export menu always opens and explains at the top why export is unavailable or what happens to colors, instead of a disabled button with no visible reason; the header button says "Save locally"; adding a gradient filament renumbers F1/F2/F3 in gradient order instead of F1/F3/F2; sharing no longer copies the link just because the panel opened — copying happens on Copy link; gallery search gets a clear button and match count, built-in cards badge presets and source size, uploaded cards show parameter/variant counts, and history entries summarise how many parameters differ from now.

- The editor tab formerly called "Source" (desktop: "Source and parameters") is now "Customize" on both mobile and desktop, since it holds the parameters and project files users adjust. The mobile info tab now explains itself in plain language instead of presenting raw statistics: "Print check" leads with the conclusion (surface closed or not, anything to fix; the print-bed fit check and bed size picker are removed since size and placement are adjusted in the slicer, while the model's dimensions remain as information), findings that need action are separated from usually-harmless notes with the consequence and what to do — degenerate triangles, for example, are explained as zero-area slivers slicers normally ignore and no longer count toward the warning badge — and size, pieces, volume and triangle count sit underneath with a short note on what each is good for. "Parts & colors" says how many colors need filaments assigned (and that STL drops them) instead of just counting triangles, and the OpenSCAD console states whether its messages need attention or are echo notes with no action needed.

- UX review fixes (2026-12-22): the model name no longer wraps letter by letter in the mobile editor header (one ellipsised line, Export/Save keep their text); the camera re-frames on expand/resize, history preview and large size changes, Fit uses the full rotated extent with toolbar-aware padding, and double-click reset works in measure mode too; stale clamp warnings clear when the value returns to range; variant actions, Experimental and Recent carry visible text, disabled variant actions explain themselves in text, sliders/color inputs/projection/lock controls have clear accessible names and states (the projection toggle keeps clear accessible names); the gallery More menu gets the same red Danger zone as the editor; the import panel has Cancel and closes with Escape; file paths break at slashes instead of mid-word, numbers use one consistent format, "Other formats" descriptions wrap, share links open a visible copyable panel that states gradient settings are not included, parameter search ranks name matches first and badges description matches, the history preview banner gets full width on mobile, and gradient stop markers (F1/F2/F3) are visible on the main gradient bar. Measure snap text reads "Snapped to corner on part 1" instead of jargon without spaces.

- Built-in catalog snapshot fallback: the gallery no longer opens empty when GitHub's unauthenticated API rate limit is already exhausted on a first-time visitor's IP (or the API otherwise cannot be reached, or answers with an empty/incomplete list). A snapshot of the catalog is baked into the app bundle and served in that case, with a discreet notice in the gallery that the list comes from the snapshot and newer models may be missing; models still open normally since the files are fetched directly. A fresh catalog from the API always wins over the snapshot, and the local 24-hour cache behaves as before — when the API fails, the newest of cache and snapshot is shown. Maintainers refresh the snapshot with `npm run snapshot:catalog`.

- Generic .3MF export now carries the model colors as standard 3MF color data, built from the same colored geometry as the preview instead of the colorless STL mesh. Every 3MF variant therefore keeps colors: generic .3MF for most slicers (filament assignment depends on the slicer), Orca Color/Parts with Orca filament painting and part extruders, and Snapmaker U1 as the Orca variant plus U1 printer/process metadata. The Export menu recommends Orca Color for colored models, generic .3MF otherwise, and the gradient archive with a gradient active.

- Version history preview now renders in the model view: tapping the eye on a history entry shows that version in the 3D view and its values in the parameter fields (read-only), with a banner offering Restore or Cancel. Previewing never saves over the current version, creates no history entries, and is cleared by cancelling, restoring, switching model or tab, or going back to the gallery; export, save, share and editing stay with the current model until the preview is cancelled or restored.

- Parameter structure: parameters now render in their Customizer groups from the source as collapsible sections with counts, long lists (8+) get a search box, parameters that differ from the model's original values are marked with a dot and a per-group changed badge, and each changed parameter — or all of them at once — can be reset to its original value. Parameter descriptions are shown, labels wrap instead of being cut off, dimensionless factors (factor, ratio, scale, count, angle, …) are no longer labelled "mm", and slider tracks and fills are clearly visible.

- Gallery thumbnails and text wrapping: model previews are rendered once and cached locally as before, but a failed colored render now retries as a plain STL preview (heavy models get a real preview instead of none), previews render at thumbnail size, and cards whose preview is still rendering or could not be rendered show a consistent labelled placeholder instead of a bare generic cube that looked broken next to real previews. Model and folder names, categories, full file paths, the local-storage warning, the editor header name, recent-model names and measure/move values now wrap to the next line instead of being cut off with an ellipsis.

- Export menu: the recommended choice now comes first — ".3MF" with a Recommended badge (the physical gradient archive when a gradient is active) — and every printing choice says in one sentence what happens to colors and in the slicer: every 3MF carries the model colors (generic .3MF as standard color data, Orca Color as filament painting, Parts through splitting, Snapmaker U1 with the U1 profile) and only .STL loses them. "Other formats" descriptions now state what each format is for instead of repeating its name. The For printing / Other formats grouping and the single Export-menu 3MF path are unchanged.

- Editor header: Export and Save now show their text labels instead of icon-only buttons, so the main actions are recognisable on mobile. "Clear local data" is no longer a trash icon directly beside Save — it moved into the header's More menu under a red "Danger zone" heading (still with its confirmation dialog), and on mobile the GitHub link moved into the same menu to make room. Header touch targets are at least 44px.

- Silent feedback fixes: deleting a saved variant now updates the list immediately and shows a toast with Undo (no confirm dialog), and a failed save restores the previous list. A parameter value outside its allowed range now explains the clamp (for example "999 is outside the allowed range 1–100, so 100 is used") instead of silently changing. Disabled Export menu choices say why they are unavailable (compiling, no compiled model yet, gradient not ready, export in progress) in the menu text and title.

- Gradient: adding a filament now creates its color stop in the gradient immediately (at the midpoint of the largest gap, with a distinct starter color) and says where it landed, instead of changing nothing visible because only the old stops existed. Removing a filament also removes its interior color stop, and filaments that cannot be removed now say why.

- Fix 3D viewer camera framing: the model could open cropped, end up tiny after wireframe/measure/expanded view, or the camera could end up inside the model, with no visible way back. Framing is now deterministic and instant — the whole model is fitted with margin when a model opens, when the projection switches, and on viewport resize while the user has not framed manually; entering or leaving measure/move/expanded modes never moves the camera by itself, and a manual framing keeps the same visible height across resizes. A visible Fit/Reset button in the viewer toolbar (and double-clicking the model) re-frames and re-centers the model. Zoom and dolly limits scale with the model size so the model cannot vanish or strand the camera.

## 0.9.0 - 2026-12-21 (Mobile layout, Gradient fixes, backup history)

- Project backup ZIP files now include each project's version history (the latest 20 snapshots, as kept locally), and restoring a backup brings the history back with the imported copy. Restore stays non-destructive: projects are added as new local copies with their history attached to the copy, and existing projects and their history are never overwritten. Backups made before this change, without history, still restore as before.
- The Gradient panel now warns before standard/high Rings run on a model that is not a flat XY extrusion — the geometry those routes would reject after calculating — and offers Progressive Rings (the general 3D route) instead. The warning uses the same flat-extrusion check as the export worker and does not change any gradient settings by itself.
- Documentation and deployment diagnostics now describe the hosting setup in provider-neutral terms.
- Mobile editor and gallery take less room: the Saved variants (Presets) panel stays closed on mobile until the Presets icon is tapped (desktop still reveals it automatically for models with presets), and Presets/History/Scroll plus all preset actions (update, rename, delete, save new, import/export JSON, original) are 44px icon buttons on one row. Version history entries preview their parameter values against the current ones before restoring — Cancel leaves the current values untouched, Restore applies the version after saving the current one as before — and each entry has a trash icon that deletes it after confirmation. Project files are one compact row per file showing only the .scad file name with an edit icon instead of the full path and an Open button. Recently opened models move from a chip row above the gallery behind a clock icon next to More, hidden while searching/filtering and when there are no recents. The single Export-menu 3MF path is unchanged.
- Make the compact gallery grid and the compact, icon-only editor header the standard layout (previously GUI experiments under Experimental). A grid icon in the gallery toolbar switches between the compact grid and the previous roomier cards, remembered on the device. The "Parameters first" and "Viewer-first workspace" experiments are removed, along with the GUI experiments section of the Experimental menu; stored experiment choices are ignored and cleaned up. Layout only — model, parameters and the single Export-menu 3MF path are unchanged.
- Fix Gradient Dither on ordinary models: the 3D Dither cell prefilter compared source-coordinate triangle boxes against origin-centered cells and treated solid interior cells as empty, so models sitting on z=0 (and chunky models generally) failed with a volume-conservation error after a long calculation. The prefilter is now exact (surface cells plus a boundary flood fill), cell measurement has a deadline, and when 3D Dither volumes cannot be built for a model the established surface Dither route is used instead with a warning, rather than failing or timing out. Per-part Lines now also falls back to the whole-surface route for parts that are not flat extrusions, like whole-model Lines already did. A model × pattern × export matrix test drives the production gradient worker across flat, tall, curved and multi-part models.
- Move the model detail sections ("Parts & colors", "Print readiness", "OpenSCAD console") from the mobile info-button overlay into an icon-only info tab next to "Source and parameters" and "Gradient", keeping the warning badge on the tab. Desktop keeps the sections under the viewer.

## 0.8.0 - 2026-12-20 (Offline/PWA, version history, console and mobile UI)

- Add PNG app icons (192, 512 and maskable 512) generated from the Brepia mark to the web app manifest, so the install prompt works on Android/Chromium; the icons are precached for offline use and the 192 icon doubles as the Apple touch icon.
- The mobile gallery header is compact: intro text and catalog status are hidden or shortened, Upload model stays prominent while folder/URL import, backup, GitHub and clear-data move into a "More" menu, and search/filter take one compact row each so models appear much higher on the screen.
- On mobile, the viewer's "Parts & colors", "Print readiness" and "OpenSCAD console" sections no longer take rows under the 3D view: they hide behind a discreet info button overlaying the viewer, opening in a sheet below it, with a warning badge on the button when the console or print readiness reports problems. Desktop keeps the visible rows.
- Mobile viewer panels take less room: "Parts & colors" and "Print readiness" are compact collapsible rows (collapsed by default on mobile, choice remembered) with key figures in the summary, and the Export menu's "Other formats" now expands inline within the menu instead of opening a submenu that could run off small screens.

- Add offline/PWA support: a build-generated service worker precaches the app shell, hashed assets, the OpenSCAD WASM binary, fonts and library zips in a content-hash-versioned cache, so the editor, local projects and exports work offline after the first visit and the app can be installed. Navigations are network-first with a cached-shell fallback; built-in model data from GitHub is stale-while-revalidate cached so previously browsed models remain available offline, while user-chosen URL imports are never cached. A new version never interrupts work — it activates on the next visit or when accepted from the "Update available" prompt, and old caches are cleaned up on activation. Registration is production-only on https/localhost and failures leave the app online-only.
- Add version history for local projects: every save stores a snapshot of the source, parameter values and saved variants in this browser (latest 20 per project, identical saves deduplicated, with a per-project size cap). The History panel in the editor lists versions and restores one, first saving the current version so a restore can itself be undone. History is stored alongside existing local data without a database migration, is removed with the project or when local data is cleared, and is not part of project backup files.
- Add an OpenSCAD console under the preview: `echo()` output, warnings and errors from the latest compile are shown in a collapsible panel (opened automatically when warnings or errors appear), cleared on every render, with renderer statistics filtered out and runaway output capped.

- Add a dismissible first-visit introduction to the gallery explaining the pick → adjust → export flow and the Gradient multi-filament 3MF export; it stays hidden after dismissal.
- Give the Gradient panel a simple mode first: a short three-step guide, pattern tiles, then filament colors, with gradient range and fade controls moved under Advanced settings. Settings and persistence are unchanged.

- Group the Export menu under "For printing" (STL and the 3MF variants) with all other formats, including debug output, under a collapsed "Other formats" submenu.
- Add a "Recently opened" row to the gallery, drag-and-drop import of .scad files and project folders onto the gallery page, and actions in empty states (clear search/filters, upload). Make gallery labels consistently English.

## 0.7.0 - 2026-12-20 (Single 3MF export path, print readiness and share links)

- Fix Gradient Dither reset: selecting Dither restores Linear, Smooth and the legacy radial metric, so switching from Rings to Dither no longer keeps Radial. A regression test covers Rings to Dither.
- Large models such as Baloon get a General 3D fallback when the volume budget is exceeded: Rings use Orca facet paint on the original mesh with a warning that Fade is disabled, and Lines fall through to the established 3D route.
- Fix a stack overflow in general3dVolumes.ts on large arrays; the 100,000-triangle limit remains.
- Consolidate 3MF export to a single path: every 3MF variant (standard, Orca Single/Parts, Snapmaker U1, physical Gradient) is exported from the Export menu; the Gradient panel's separate download button and the duplicate exporter/parser copies are removed.
- Add a Print readiness panel with dimensions, triangle count, volume, closed/manifold checks, body count and warnings before export.
- Show local storage usage in the gallery, request persistent storage for your own projects, and warn before the browser quota fills up.
- Share links can include current parameter values; recipients open the model with those settings applied to their local copy.
- Load the editor workspace lazily from the gallery shell (gallery chunk ~935 kB → ~315 kB) and enforce bundle, typecheck, lint and dead-code gates in `npm run check`.
- Ship a Content-Security-Policy meta tag for static hosting; remaining CDN headers are documented in `docs/security-headers.md`.
- Add a cross-browser (Chromium/Firefox/WebKit) core-flow test with axe accessibility checks.

## 0.6.0 - 2026-12-17 (Standard Gradient and General 3D)

- Promote Gradient to a standard feature. General 3D Gradient for Rings, Lines and Dither no longer needs the Experimental toggle.
- Add through-volume material regions on general 3D models; Låda V4 Rings works with General 3D and physical 3MF export.
- Raise generated STL limits to 128 MiB and 1 000 000 facets, and allow up to 180 seconds for large physical previews and 3MF exports.
- Allow separate printed bodies to overlap in General 3D proofs while keeping closed-surface, orientation and volume checks.
- Keep existing planar, stepped and per-part Gradient routes where General 3D does not apply.
- Fall back to the planar Dither route when the General 3D cell grid exceeds its budget.

Verify material regions, filament mapping and toolpaths in your slicer before printing.

## 0.5.0 - 2026-11-19 (Part Move, mobile fullscreen and OpenSCAD tools)

- Select and move individual model parts directly in 3D using touch or mouse. Switch between Selected Part and Whole Model, choose X/Y/Z and reset positions.
- Expand the 3D viewer on mobile. Move now has its own toolbar icon and compact, horizontal X/Y/Z buttons.
- Create parametric chains with individual segment settings; preview or export SCAD, and import/export chain JSON.
- Save named parameter variants and import/export OpenSCAD Customizer JSON presets.
- Import public OpenSCAD files, folders and GitHub repositories from URL; browse models grouped by folder.
- Measure distances and angles, with snapping on 3D geometry.
- Better OpenSCAD editor navigation, parameter handling and preserved camera zoom.
- Additional preview diagnostics and optional Fast STL preview under Experimental.

Move changes the 3D preview only; it does not rewrite the SCAD source or change model exports.

## 0.4.0 - 2026-11-08 (Orca Color 3MF and Viewer improvements)

- Add **Export → Orca Color → Single Object / Parts** with full RGB model colors and Orca-compatible color and filament metadata.
- Export separate selectable 3MF parts when possible, keeping part-level filament assignments; label meshes that still need checking or repair.
- Keep the original single-object color export and the standard STL/3MF export options.
- Add Undo and Redo in the OpenSCAD editor menu and code templates for text, arrows and manual dimensions.
- Improve mobile editor controls, search metadata, public model browsing and browser-based exports.

**Slicer note:** Part topology, filament mapping and actual slicing should still be checked in Snapmaker Orca or OrcaSlicer; open meshes are not automatically repaired.

## 0.3.0 - 2026-11-07 (CodeMirror 6 OpenSCAD editor and mobile UX)

- Replace the previous source textbox with the integrated CodeMirror 6 OpenSCAD editor.
- Add syntax highlighting, line numbers, search/replace, autocomplete, multi-cursor selection and accessible editor controls.
- Add 57 searchable OpenSCAD insert templates across nine categories, with compact icon labels.
- Preserve per-file source drafts, project dependencies, Save/Discard, parameter customizer, OpenSCAD WebAssembly rendering and STL export.
- Keep the viewer-visible, separately scrollable parameter layout, with Scroll on / Scroll locked labels.

