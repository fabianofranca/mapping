# Layer markers on the canvas — [Não lançado] (épico `epic/layer-markers`)

## Pendências

- **LM3 (#5469):** the Details layer header draws the layer's icon (`LayerIcon`, an inline SVG sized with `--size-icon`, in `--layer-color`) in place of `.layer-dot`; a free layer's ⋮ gains **Icon…** and its grid (`LayerIconPicker`, the icon picker's grid with one section per source, headed by the specialization's name or `Pack: <name>`). Pending: a design review of both and of the "(not found)" line.
- **LM4 (#5470):** the eye's panel "Show on canvas" is regrouped (Elements with five items and no hint, Drawings, and the new Layer markers, whose rows pair `LayerIcon` with the layer name in `.view-panel-layer`), and the canvas bar loses the bubble button. Pending: a design review of the panel and of the bar without the button.
- **LM5 (#5471):** the canvas gets the layer marker: a white pill at a marking's bottom edge with up to three layer icons (the layer color, monochrome) with their counts, then "+N"; a new `size-cv-marker-*` token group (`height`, `pad`, `glyph`, `gap`, `digit`, `handle`) and the `cv-marker-bg`, `cv-marker-text` and `cv-marker-halo` color tokens it reads, drawn at screen size at any zoom. Pending: a design review of the pill, its compact form below zoom 0.5 and its hover title.
- **LM6 (#5472):** the marker's popover (`LayerMarkerPopover`, the `.popover` panel with the class `.layer-marker-popover`): one section per layer with a header (`LayerIcon`, name in `.layer-marker-name`, count text) and one `Button` row per item, the add button last in Edit. It sits beside the marking (right, or left without room). Pending: a design review of the popover, its rows and its placement.
- **LM7 (#5473):** the notice pill replaces the arrival chip (white `cv-marker-*` tokens, the perspective glyph in `--cv-marker-text`, the label; the same height as the arrival chip), with a hover (message and "Click to dismiss") and `DismissNoticeDialog` (an alert dialog: Cancel focused, Dismiss as the danger action). Pending: a design review of the pill and of the dialog; the arrival chip leaves the design system.

## Sincronização

Not written yet.

## Ficou sem gravar

None yet.
