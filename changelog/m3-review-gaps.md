# Integrated delivery: M3 review gaps — [Não lançado] (épico `epic/m3-review-gaps`, PR #5575, MCP 0.136.0, schema v33)

## Adicionado

- (to be filled by the phases)

## Alterado

- `audit_container` and the batch's `design`: the instance drawn alone now sits on the library's surface of each drawing mode (its `surface` token, else `background`; Material 3: `#FEF7FF` light, `#141218` dark) instead of white; white stays only when the library declares neither or the container has no library. A screen on the library's `surface`/`background` keeps none of the default-color contrast findings; a screen on a literal background (for example a `#FFFFFF` Material 3 screen, which does not follow the dark mode) now keeps the ones the white copy hid by accident (R133.23: three default spacers on `#FFFFFF` now show one `contrast-low` item in `dark`). The copy also leaves out an enum field named `color` whose options are the library's color tokens (the Material 3 token enum), so a color the agent picked stays its own finding. A project with no library (the full example) is unchanged. The cost does not change.
