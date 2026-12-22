# UX plan

Seven UX items, worked on the `development` branch in priority order
**1, 3, 4, 2, 6, 5, 7**. Each item lands as its own commit(s) with tests,
and CI must be green before the next item starts. Nothing merges to `main`
until the whole plan is reviewed.

| # | Item | Status |
|---|------|--------|
| 1 | Camera framing + visible Fit/Reset view. The model could open cropped, end up tiny after wireframe/measure/expanded view, or the camera could end up inside the model; there was no visible Fit/Reset and double-click did not reset. Fix predictable framing on open and on mode changes, add a visible Fit/Reset button in the viewer, regression tests for the framing logic. | Done (part A) |
| 3 | Gradient filament ↔ color stops. Adding a third filament changed nothing visibly because only two color stops existed. Adding a filament must create a matching color stop automatically (or ask clearly) so simple mode is reliable. | Done (part A) |
| 4 | Variant deletion + silent feedback. Deleting a saved variant must update the list immediately and show a toast (with undo if simple). Clamped parameter values (e.g. 999 → 36) must be explained to the user. Disabled export choices must say why (title/text in the menu). | Done (part A) |
| 2 | Mobile header text + danger zone. In the model view, share/GitHub/Experimental/Export/Save/Clear local data sat as small packed icons, the trash can directly beside Save — easy to mis-tap on mobile. Export and Save get text labels on mobile; Clear local data moves away from Save into a More/overflow menu danger zone with danger colour and its confirmation dialog. Accessible names and 44px touch targets kept; desktop kept or gently improved. | Done (part B) |
| 6 | Recommended export choice. The Export menu had many choices with no recommendation, descriptions repeated the same thing, and it was not clear that plain STL loses color. Put the recommended choice first ("3MF – Recommended", or the gradient equivalent), one sentence on the color/slicer consequence per alternative. Keep the For printing/Other formats grouping and the single 3MF path. | Done (part B) |
| 5 | Thumbnails + truncation. Gallery mixed real previews with bare generic cubes (heavy models such as snowflake looked broken); model names, the storage warning, measure values and card paths were cut off mid-text. Thumbnails already render at runtime and cache locally, so instead of build-time generation (built-ins come from remote catalogs at runtime) the render now retries STL-only when the colored compile fails, renders at thumbnail size, and pending/failed cards show a consistent labelled placeholder (gradient + initials + Rendering/Preview unavailable) rather than a broken-looking cube. Critical text wraps instead of truncating: model/folder names, categories, full paths, storage warning, editor header, recent models, measure pill/status, move offsets, parts/print-readiness summaries. | Done (part C) |
| 7 | Parameter structure + honest Print readiness. Snowflake's dozens of parameters were one long list without search/groups/changed marking; dimensionless factors were labelled "mm"; slider tracks were faint. Customizer groups from the source now render as collapsible sections with counts and changed badges, search appears for lists of 8+, parameters differing from the model's original values (the saved-variants baseline) get a dot, per-parameter reset and reset-all, descriptions are shown, mm labelling is token-based with a dimensionless veto (factor/ratio/scale/count/angle never get mm), labels wrap, and slider track/fill are stronger. Print readiness gains a selectable print bed (180/220/256/300/350 mm presets, remembered, default 256×256×256) with a real too-large warning naming the oversize axes (baloon 414 mm on a 256 bed warns), a rotate-to-fit hint when swapping X/Y fits, and the bed warning counts in the summary and the mobile info badge. | Done (part C) |

Invariants while working through the plan:

- The single 3MF export path via the Export menu stays the only 3MF path.
- No vendor names in public files.
