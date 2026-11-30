# Bracket

A bracket drawn on its whole box: an outline on three sides, open on the side the field names. Use it beside a group of rows or items on a documentation page, to say "these belong together".

## Fields

- **Color** (optional): a color token name of an applied library or `#RRGGBB`. Empty, or a name that is not a color, draws `#79747E`.
- **Thickness** (optional): the stroke width, in the units of the component. Empty draws **1**; **0** draws no outline.
- **Style** (optional): `solid` (default) or `dashed`, a dashed stroke (6 on, 4 off).
- **Open side** (optional): the side with no stroke. `right` (default) draws `[`, with the left, top and bottom sides; `left` draws `]`; `bottom` and `top` draw the horizontal brackets. Make the box tall and narrow for `right` and `left`, wide and short for `bottom` and `top`.
- **Width** and **Height** (optional): the size of the marking, in the units of the component. Dragging its handles or typing them in Details writes them; empty draws the default size.

## Decorative

The bracket is a **decorative** marking: it lives in its space and moves with its container, but it **never contains** other markings, even those drawn inside its box.

## For the agent

Read it with `get_marking`: the values are in the `bracket` annotation and `decorative` is `true`.
