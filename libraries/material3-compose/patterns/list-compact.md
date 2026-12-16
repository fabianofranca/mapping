# List (compact)

The **list** pane of Material 3's canonical layouts in a compact window ([Foundations › Layout](https://m3.material.io/foundations/layout/canonical-layouts/list-detail)). The page says, in substance, that a compact window shows one pane at a time, so the list is a screen of its own and choosing an item opens the detail (see `detail-compact`).

## What the pattern builds

A `scaffold` with a `top-app-bar` in its top bar; in its content, a `lazy-column` of `list-item`s that fills the window. Each row carries example text, so replace it with one item of the list. The pattern has no geometry: sizes come from each type and each position from its parent's slot.

## States

None. Material 3 shows the compact list as a single screen with no other state.

## About the source

Material 3 shows this layout as a diagram of regions, not as code. This pattern is a reading of that diagram with the library's own types; it is not an official sample.
