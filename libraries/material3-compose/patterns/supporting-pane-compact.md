# Supporting pane (compact)

The **supporting pane** layout of Material 3's canonical layouts in a compact window ([Foundations › Layout](https://m3.material.io/foundations/layout/canonical-layouts/supporting-pane)). The page says, in substance, that in a compact window the supporting pane goes into a bottom sheet, so the main content fills the screen and the related material sits in a `bottom-sheet`.

## What the pattern builds

A `scaffold` with a `top-app-bar` in its top bar; in its content, a `column` of `text`s with the main content and a standard `bottom-sheet` holding the supporting material as `list-item`s in its content slot. Replace the example text with your own. The pattern has no geometry: sizes come from each type and each position from its parent's slot.

## States

None. Material 3 shows this screen with the sheet collapsed only; the expanded sheet is not drawn as a separate screen.

## About the source

Material 3 shows this layout as a diagram of regions, not as code. This pattern is a reading of that diagram with the library's own types; it is not an official sample.
