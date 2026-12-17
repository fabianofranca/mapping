# List-detail

The **list-detail** layout of Material 3's canonical layouts ([Foundations › Layout](https://m3.material.io/foundations/layout/canonical-layouts/list-detail)).

A list of items beside the detail of the one that is chosen. In an expanded window both panes show at once; in a compact window the list and the detail are two screens, and choosing an item opens the detail.

## What the pattern builds

A `scaffold` with a `top-app-bar` in its top bar; in its content, the list pane is a `lazy-column` of `list-item`s and the detail pane is a `column` of `text`s. Each card or row carries example text in the spirit of the guidance, so replace it with the chosen item's content. The pattern has no geometry: sizes come from each type and each position from its parent's slot.

## In a compact window

In a compact window the two panes become two screens: use `list-compact` for the list and `detail-compact` for the chosen item.

## About the source

Material 3 shows this layout as a diagram of regions, not as code. This pattern is a reading of that diagram with the library's own types; it is not an official sample.
