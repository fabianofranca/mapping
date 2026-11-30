# Materialized size — 2026-11-30 (épico `epic/materialized-size`)

## Pendências

- **Details: Fit to materialization button** (phase MZ3). It replaces the **Arrange** button in the marking's Details row (the same `IconButton` with text, icon `fit-layout`, which replaces the `arrange` icon): it shows only on a marking that has the pending item **Size differs from its materialization**, is disabled in read-only and, in a perspective, with the hint "Main only". The canvas context menu has the same item, under the same condition. The icon `fit` stays the zoom-to-fit one. No new token or control.
- **Incomplete: Fit all to materialization** (phase MZ3). A `Button` in the filters row of the Incomplete window, after the **Visible layers only** choice, shown while some marking has the pending item; disabled while locked and, in a perspective, with the hint "Main only". Its result is a short notice ("Fitted N marking(s) to the materialization", or the first layout warning).
- **`Alt+Shift+A` and the Arrange row of the shortcuts list leave** (phase MZ3), with the `arrange.*` texts. The pending item reads "Size differs from its materialization".

- **Canvas: the edge handles** (phase MZ4). A new canvas state of the selected marking: besides the four corner handles, a materialized marking whose `sizing` reads a number field shows square handles at the middle of the edges of that axis (east and west for the width, north and south for the height; the corners show too when both axes have a field), the same `size-handle` square, stroke and fill as the corner ones (`tokens.handleSize`, `tokens.line`, the selection color). The cursor over them is `ew-resize` or `ns-resize`. A materialized marking with no field axis shows no handle at all; an observation marking keeps the four corners. No new token or icon.
- **Details: read-only Width, Height, X and Y with a hint** (phase MZ4). On a materialized marking the Width or Height of an axis with no field, and X and Y of a child of a slot that arranges, are the existing disabled `TextField`, and the label's tooltip says why ("Its size comes from the component…", "Placed by the layout of the slot it is in."). No new token or control.

## Sincronização

Versões 124 and 125 of the Mapping artifact, recorded 2026-11-30 (the index, with `lastChange`, went last in version 125). Recorded, in the artifact's Portuguese text, with no new token, control or preview change, so no contrast check was needed beyond reusing existing tokens:

- **Details: Fit to materialization button** (MZ3): `components/MarkingPanel/README.md` (button replaces Arrange, condition, read-only and perspective states) and `components/Menu/README.md` (same item in the canvas context menu; Arrange and the `Alt+Shift+A` mention removed).
- **Incomplete: Fit all to materialization** (MZ3): described in the state list of `components/MarkingPanel/README.md`, since the Incomplete window has no guide of its own.
- **`Alt+Shift+A` and the Arrange row leave** (MZ3): row removed from `Atalhos.md`.
- **Canvas: the edge handles** (MZ4): `Canvas.md` (Handles paragraph) and `components/CanvasMarking/README.md` (states).
- **Details: read-only Width, Height, X and Y with a hint** (MZ4): `components/MarkingPanel/README.md`.
- **Icon `fit-layout`**: uploaded as `fit-layout.svg` (the same drawing as the old `arrange`), recorded in the index `assetGroups.Icons` and in `assets/Icons/README.md` (94 icons; `arrange.svg` kept, since no DS file is deleted).
