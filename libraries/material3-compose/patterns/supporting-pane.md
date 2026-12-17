# Supporting pane

The **supporting pane** layout of Material 3's canonical layouts ([Foundations › Layout](https://m3.material.io/foundations/layout/canonical-layouts/supporting-pane)).

A primary pane with the main content and a narrower supporting pane beside it that holds related material, such as notes, tools or suggestions. Use it in an expanded window; in a compact window the supporting pane moves below the primary content or into a sheet.

## What the pattern builds

A `scaffold` with a `top-app-bar` in its top bar; in its content, the primary pane is a `column` of `text`s and the supporting pane is a `column` of `card`s. Each card or row carries example text in the spirit of the guidance, so replace it with the related material. The pattern has no geometry: sizes come from each type and each position from its parent's slot.

## In a compact window

In a compact window the supporting pane moves into a bottom sheet: use `supporting-pane-compact`.

## About the source

Material 3 shows this layout as a diagram of regions, not as code. This pattern is a reading of that diagram with the library's own types; it is not an official sample.
