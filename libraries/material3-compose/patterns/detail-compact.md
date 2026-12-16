# Detail (compact)

The **detail** pane of Material 3's canonical layouts in a compact window ([Foundations › Layout](https://m3.material.io/foundations/layout/canonical-layouts/list-detail)). The page says, in substance, that a compact window shows one pane at a time, so the detail replaces the list and the top app bar carries the back navigation to it (see `list-compact`).

## What the pattern builds

A `scaffold` with a `top-app-bar` whose navigation icon is the back arrow; in its content, a `column` of `text`s with the chosen item's content. Replace the example text with the item's. The pattern has no geometry: sizes come from each type and each position from its parent's slot.

## States

None. Material 3 shows the compact detail as a single screen with no other state.

## About the source

Material 3 shows this layout as a diagram of regions, not as code. This pattern is a reading of that diagram with the library's own types; it is not an official sample.
