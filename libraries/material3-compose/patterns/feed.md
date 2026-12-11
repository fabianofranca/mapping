# Feed

The **feed** layout of Material 3's canonical layouts ([Foundations › Layout](https://m3.material.io/foundations/layout/canonical-layouts/feed)).

A stream of independent items, such as cards, that the person scrolls through and opens one by one. The grid adapts to the window: more columns as it grows, one or two in a compact window.

## What the pattern builds

A `scaffold` with a `top-app-bar` in its top bar; in its content, the content is a `lazy-vertical-grid` of `card`s. Each card or row carries example text in the spirit of the guidance, so replace it with one entry of the stream. The pattern has no geometry: sizes come from each type and each position from its parent's slot.

## About the source

Material 3 shows this layout as a diagram of regions, not as code. This pattern is a reading of that diagram with the library's own types; it is not an official sample.
