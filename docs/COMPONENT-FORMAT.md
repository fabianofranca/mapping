# Component format (`mapping-component`, `formatVersion` 1, 2, 3 and 4)

The format of the file that draws an annotation type: a **component**. It is for whoever writes one by hand or generates one (the `spec-author` skill and agents). The component lives inside a library package (see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Library: the package"); this document describes only its file.

Supporting files:

- `docs/component.schema.json`: JSON Schema (draft 2020-12) of the structure. It is documentation: the source of truth is the code (`src/model/components/parseComponent.ts`), and a test checks the schema against the Material 3 components and against the parser.
- `libraries/material3-compose/components/*.json`: real components (50 Material 3 types); the examples in this document come from components like these, shortened. The file format plugin that turns an external system's JSON into components is in `examples/libraries/sdui-backend/`.
- The engine that reads the format: `src/model/components/` (`componentFormat.ts`, `parseComponent.ts`, `expressions.ts`, `instantiate.ts`, `layout.ts`, `arrange.ts`, `origin.ts`). Pure, no DOM: it runs in the browser and in Node.

## What a component is

A component is the **generic drawing** of an annotation type: a tree of neutral primitives (frame, rectangle, ellipse, text, path, slot, in `formatVersion` 2 `repeat`, in 3 `image` and, in 4, the stroke with cap, join and sides, the layout with an expression, the `min`/`max` size limits, the `distribute` of `repeat`, the radial and angular gradients and the rich text in `runs`) whose attributes can be **bound to the fields** of the type by expressions. Changing the value of a field redraws the component.

- **One file per component.** The specialization's type only references it, with the `component` key (`"component": "components/button.json"`).
- The path is **relative to the specialization file**, with `/`, no `..`, no leading `/` and no drive letter, and ends in `.json`.
- The component's `id` does **not** need to equal the `id` of the type that references it. A single file cited by two types produces a warning from the library validator.
- The component **does not declare fields**: they come from the type. The file only says how the values appear in the drawing (`preview` carries example values).
- A type without `component` remains valid, it just has no drawing.
- **Motion vs. state appearance.** The drawing is a still frame: no animation, animated ripple or state change by the mouse. The **appearance** of an interaction state (hover, focus, pressed, dragged) is drawable and, when the source defines it (the design system's state tokens), it enters as an optional `enum` field of the type, outside the `code`, like disabled and selected. When listing what stays out in a plan or in the Fidelity, separate motion (out) from state appearance (field). Example from the `material3-compose` library: the `interaction` field of `button` (`none`, `hovered`, `focused`, `pressed`) picks a `rect` layer with the state's opacity token, and a `$switch` over it changes the elevation; with disabled turned on the layer does not draw.

## The file root

```json
{
  "format": "mapping-component",
  "formatVersion": 1,
  "id": "button",
  "name": "Button",
  "description": "Button with a label; hug width, 40 tall.",
  "size": { "width": 120, "height": 40 },
  "minSize": { "width": 48, "height": 40 },
  "sizing": { "width": "hug", "height": 40 },
  "preview": { "label": "Label", "variant": "filled" },
  "template": {
    "type": "frame",
    "name": "button",
    "layout": {
      "type": "row",
      "padding": [0, 24],
      "align": "center",
      "justify": "center"
    },
    "cornerRadius": 20,
    "fill": {
      "$switch": "variant",
      "cases": { "filled": "#6750A4", "tonal": "#E8DEF8" },
      "default": "rgba(0, 0, 0, 0)"
    },
    "children": [
      {
        "type": "text",
        "name": "label",
        "text": { "$field": "label", "default": "Label" },
        "font": { "family": "Roboto", "size": 14, "weight": 500, "lineHeight": 20 },
        "color": {
          "$if": { "$eq": ["variant", "filled"] },
          "then": "#FFFFFF",
          "else": "#6750A4"
        }
      }
    ]
  }
}
```

| Property        | Required | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`        | yes      | Always `"mapping-component"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `formatVersion` | yes      | `1`, `2`, `3`, `4`, `5`, `6`, `7` or `8`. `2` is `1` plus the `repeat` node (the drawn table); `3` is `2` plus the `image` node; `4` is `3` plus `stroke.cap`, `stroke.join`, `stroke.sides`, `stroke.offset`, `stroke.gap` and `stroke.cornerRadius`, `stroke.dash` by expression, `shadow.spread`, `shadow.inner` and `shadow` as a list, `$token` in `shadow` and in the items of `cornerRadius` and of `stroke.dash`, `alpha` and `over` in the color `$token`, `font.align` `justify`, the image `fit` values `fill-width`, `fill-height`, `scale-down` and `none`, `layout.justify` `space-around` and `space-evenly`, `layout.reverse`, `layout.wrap`, `layout.lineGap`, `layout.maxPerLine` and `layout.maxLines` (and the four in `repeat`), expression in `layout.type`, `layout.align`, `layout.justify`, `width` and `height`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight` and `repeat.distribute`, `layout.align` and `layout.justify` in `none`, `clip` of the slot and `clip` of the frame by expression and the reading direction (`direction` on the node, `anchors.start`/`end`, `font.align` `start`/`end`, `mirror` on `icon` and `path`, the `$direction` condition) the `component` node (another component of the library), `scale`, `filter` (`grayscale`) and `blendMode` on any node, the root included, and the `radial` and `angular` gradients in `fill` and the track list in the grid's `columns` and `rows`, and `overflow` on a node and `childOverflow` on a `slot` (an intended overflow), and `position: "absolute"` on a node (a child out of the flow of a `row`, `column` or `grid`), and a negative `gap` in a `row` or `column` layout, in a slot and in a `repeat` (the children overlap), and `ignorePadding` on a node (a child that takes sides out of its `row` or `column` parent's padding), and `provide` on a `frame` and `inherit` at the root (a value that an outer drawing offers once and an inner component's field takes). `repeat` in a `1`, `image` in a `1` or `2` and the keys of `4` in a lower one are an error. `5` (`component (provisional)`, stage #5491) is `4` plus the sizing value `"fill-max"` in a node's `width` and `height` and in the root `sizing` (see "Sizing"); the literal in a lower version is `only allowed with formatVersion 5`, and by expression the drawing falls back with `invalid value in width: fill-max`. `6` (`component (provisional)`, stage #5622) is `5` plus `weightFill` next to `weight` on a template node and at the root (see "Sizing", "Weights"); in a lower version it is `only allowed with formatVersion 6`. The two-pass measurement ("Sizing") applies in all versions. `7` (`component (provisional)`, stage #5493) is `6` plus the `$slot.*` pseudo-fields (see "The `$slot.*` pseudo-fields"), `anchor.flip` (see "Anchor") and `provideTo` on a slot (see "Provided values"); in a lower version each is `only allowed with formatVersion 7`. `8` (`component (provisional)`, stage #5674) is `7` plus a condition in a slot's `layout.scroll` (see "Scrolling slot"); in a lower version the condition is `only allowed with formatVersion 8`. All eight are accepted. |
| `id`            | yes      | Text matching the pattern `^[a-z0-9][a-z0-9-_]*$`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `name`          | yes      | Display name, not empty.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `description`   | no       | Help text.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `size`          | yes      | `{ width, height }`, positive numbers (px). **Initial** size of the instance and, without `sizing`, the size of both axes in size-based arrangement.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `minSize`       | no       | `{ width, height }`, positive and **not greater** than `size`. Floor of resizing and of every computed size.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sizing`        | no       | `{ width?, height? }`: sizing of an instance **without a rectangle** (see "Sizing").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `weight`        | no       | Only in `formatVersion` 4: the share of the free main-axis space this component takes as a **child marking** of a `row` or `column` slot (see "Sizing", "Weights"). A number greater than 0 or an expression; an empty result does not grow.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `weightFill`    | no       | Only in `formatVersion` 6 (`component (provisional)`, stage #5622), next to the root `weight` (without it, the error `weightFill: only valid next to weight`): a boolean or an expression, default `true`. `false` makes the component, as a child **marking** of a `row` or `column` slot, take only what its content needs within its share (Compose's `Modifier.weight(w, fill = false)`); the leftover stays in the slot. A marking's own `weight`/`weightFill` pair beats it. A result that is not a boolean is `invalid value in weightFill: <value>` and the default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `screen`        | no       | Only in `formatVersion` 4: draws the component in screen pixels (see "Screen pixels: `screen` and `stroke.scale`").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `anchor`        | no       | Only in `formatVersion` 4: how the type prefers to attach to the anchor (see "Anchor"). `{ side?, align?, offset? }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `preview`       | no       | Example values of the fields (`key` → text, number or `null`; in a `table` field, the list of rows; in an `object` field, the object, with its inner tables as rows without `_id`), used when creating an instance (the app's Palette uses the simple values and never seeds a `table` field, which is born empty; the MCP's `create_marking` only the fields that are required and have no `default`), in the Catalog and in the drawing check. The fields come from the type, not from here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `inherit`       | no       | Only in `formatVersion` 4: `{ "<field key>": "<provided name>" }`. The type fields of **this** component that take a value that an outer drawing offers (a frame's or a `component` node's `provide`) when a `component` node draws it; the value must **fit the field's type**, or the field takes its `default` and the drawing warns (see "Provided values (`provide`, `$provided` and `inherit`, `formatVersion` 4)").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `template`      | yes      | The root of the drawing. It must be a `frame` node; it fills the instance's whole rectangle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Any other key at the root is a problem (the format is strict). The `template` root takes the common node keys (see "Template nodes"), except `rotation` and `overlay` (`overlay` is `not valid on the root`).

## Template nodes

Each node has a `type` (`frame`, `rect`, `ellipse`, `text`, `path`, `slot`, in `formatVersion` 2 `repeat`, in 3 `image` or, in 4, `icon`, `component` or `polyline`) and the common keys below. The keys of each type come afterward. **An unknown key is a problem**, so that typos show up.

| Key                                              | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                           | Node name (shows up in warnings and in the tree). Optional.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `visible`                                        | Boolean expression (see "Expressions and conditions"). An invisible node takes no space and does not take part in the arrangement. Default: visible.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `opacity`                                        | Number from 0 to 1 (accepts an expression). Default 1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `rotation`                                       | `formatVersion` 4. Rotates the node in degrees, clockwise, around the center of the box (accepts an expression); drawing only. Applies to every node except the root (see "Rotation: `rotation`"). Default 0.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `overlay`                                        | `formatVersion` 4. `true` draws the node above the child markings of the same container (see "Above the child markings: `overlay`"); drawing order only. Applies to every node except the root. Default: drawn in place.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `action`                                         | `formatVersion` 4. `{ "open": <text expression> }` makes the node a link that opens from the app canvas (the selected marking) and the viewer (`onLink`), never from the MCP; drawing, layout and measurement do not change. Applies to every node except `repeat`, the root included (see "Links: `action`"). Default: not a link.                                                                                                                                                                                                                                                                                                                             |
| `backdropBlur`                                   | `formatVersion` 4. `frame` and `rect` only. A number greater than or equal to 0 in component units (accepts an expression and a number `$token`): blurs what is drawn under the node, like CSS `backdrop-filter: blur(<n>px)`; drawing only (see "Backdrop blur: `backdropBlur`"). Default 0.                                                                                                                                                                                                                                                                                                                                                                   |
| `scale`                                          | `formatVersion` 4. Scales the drawing uniformly around the center of the box (number greater than or equal to 0; accepts an expression); drawing only. Applies to every node, the root included (see "Scale: `scale`"). Default 1.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `filter`                                         | `formatVersion` 4. `{ grayscale }`: turns the node's subtree gray (accepts an expression); drawing only. Applies to every node, the root included (see "Filter: `filter`").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `blendMode`                                      | `formatVersion` 4. One of 16 values (`normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`, `saturation`, `color`, `luminosity`; accepts an expression): mixes each shape of the node's subtree with what the component drawings painted under it, like CSS `mix-blend-mode`; drawing only. Applies to every node, the root included (see "Blend: `blendMode`"). Default `normal`.                                                                                                                                                                          |
| `width`, `height`                                | Node size (see "Sizing"): px, `"fill"`, `"fill-max"` (`formatVersion` 5), `"hug"` or `"NN%"`. In `formatVersion` 4 they accept an expression (see "Sizing").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `minWidth`, `maxWidth`, `minHeight`, `maxHeight` | `formatVersion` 4. Limits of the node size, in px (number greater than or equal to 0; they accept an expression). They apply to any node, after `fill`/`hug`/`%` are resolved (see "Size limits").                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `direction`                                      | `formatVersion` 4. `"ltr"` or `"rtl"` (literal, never an expression): fixes the reading direction of the subtree (see "Reading direction"). Applies to every node except `repeat`, where `direction` remains the stacking of the rows (`row`/`column`). Without the key, the node follows its parent's direction.                                                                                                                                                                                                                                                                                                                                               |
| `overflow`                                       | `formatVersion` 4. `"intended"` (the only value, a literal): the node may go past its parent's box on purpose, such as a 48 px touch target in a 44 px bar. The parent's "does not fit" checks are repeated without the flagged children (see "Engine warnings"). Layout, measurement, `hug`, `clip` and the drawing do not change; only the warning does. Applies to every node except the root and `repeat` (on the root it is `not valid on the root`; on a `repeat` it is `unknown key`, because the drawing belongs to the `template`).                                                                                                                    |
| `position`                                       | `formatVersion` 4. `"absolute"` (the only value, a literal): takes the node out of the flow of a `row`, `column` or `grid` parent, like CSS `position: absolute`; its `anchors` place it against the parent's whole box (see "Out of the flow: `position: \"absolute\"`"). Applies to every node except the root and a `repeat`'s `template` (`not valid on the root`; a `repeat` takes it itself, and its generated frame inherits it). In a `none` parent it changes nothing.                                                                                                                                                                                 |
| `ignorePadding`                                  | `formatVersion` 4. A literal, non-empty list of distinct sides among `start`, `end`, `top` and `bottom` (no expression): the node reaches the edge of its `row` or `column` parent's frame on those sides, ignoring the parent's padding there (see "Ignoring the padding: `ignorePadding`"). Not valid on the template root (`not valid on the root`); valid on the root of a `repeat`'s `template`, and the `repeat`'s generated frame inherits it. No effect in a `none` or `grid` parent or on an absolute child.                                                                                                                                           |
| `anchors`                                        | `{ left?, right?, start?, end?, top?, bottom?, centerX?, centerY? }`. Only takes effect when the parent is a frame with `layout: none` or on a `position: "absolute"` node. `start` and `end` are logical (`formatVersion` 4; see "Reading direction").                                                                                                                                                                                                                                                                                                                                                                                                         |
| `fill`                                           | CSS color (`#rrggbb`, `#rrggbbaa`, `rgba(...)`), `"none"` or gradient (`linear`, `radial` or `angular`; see "Gradients" below; `radial` and `angular` need `formatVersion` 4). Accepts an expression.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `stroke`                                         | `{ color, width?, align?, dash? }`. `color` is required and accepts an expression; `width` defaults to 1, `0` draws no outline (like the color `"none"`) and a negative width counts as 0 (the scene keeps a stroke of width 0); `align` is `inside` (default; `center` in `path`), `center` or `outside`; `dash` is the list of lengths (in `formatVersion` 4, also by expression and with `$token` in the items). Color `"none"` turns it off. In `formatVersion` 4 it also accepts `cap`, `join`, `sides`, `offset`, `gap` and `cornerRadius` (partial `sides` follow the corner radius; see "Stroke: cap, join and sides").                                 |
| `shadow`                                         | `{ color, x?, y?, blur?, spread?, inner? }`, or, in `formatVersion` 4, a **list** of 1 to 4 of these objects (see "Shadows: list and `spread`"). `color` is required (`"none"` turns it off); `x` and `y` in px; `blur` greater than or equal to 0. `inner: true` (`formatVersion` 4, only on `frame`, `rect`, `ellipse`, `path` and `icon`) draws the shadow inside the shape (see "Shadows: list and `spread`"). In `formatVersion` 4, `x`, `y`, `blur` and `spread` accept a number `{ "$token": … }` (and only `$token`; a `blur` that resolves negative is 0, with the warning `invalid value in shadow.blur: <value>`).                                   |
| `cornerRadius`                                   | Number greater than or equal to 0 or list of 4 (top-left, top-right, bottom-right, bottom-left). Accepts an expression. In `formatVersion` 4, each item of the list also accepts a number `{ "$token": … }` (`[{ "$token": "corner-extra-small" }, 0, 0, { "$token": "corner-extra-small" }]`) or an expression (`$switch`, `$if`, `$field`, the math, `$var`) that gives a number: `[{ "$switch": "top", "cases": { "round": 16, "square": 0 } }, 0, { "$token": "radius-md" }, { "$mul": [2, 4] }]`. An item that resolves to a negative number or to text draws 0, with the warning `invalid value in cornerRadius: <value>`. Applies to `frame` and `rect`. |

### Equivalents in other vocabularies

The format's keys follow the vocabulary of CSS flexbox and grid where they can. The table says, for each key, where it is written (`node` is a template node, `layout`, `font`, `stroke` and `shadow` are the objects of those names, `repeat` is a `repeat` node, `instance` is the file root and `expression` is an operator) and what it is called in CSS, in Jetpack Compose, in SwiftUI, in Flutter and in the plain words of an auto-layout frame (hug contents, fill container, fixed size, spacing between items, clip content, absolute position). A `—` means the vocabulary has no equivalent; a cell with `≈` is close, not the same. A row with a value (`width: "hug"`) is one value of the key that is the concept by itself. Use it to write the format's key from the one you know, and to read a component that comes from code.

A key or value from another vocabulary is still an error, and the message says what to write: `unknown key: justifyContent; this format uses layout.justify` (the path is relative to the object where the key was written), or, for a value, today's message plus `; this format writes "flex-start" as start`. The hint only names a key the node takes: `clipContent` on a `text` node, `backdropFilter` on an `ellipse` or `borderRadius` on a `polyline` keep the plain `unknown key` message. See "Validation".

| Key                           | Where        | CSS                                                                 | Compose                                          | SwiftUI                                          | Flutter                                 | Auto layout                                |
| ----------------------------- | ------------ | ------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------ | --------------------------------------- | ------------------------------------------ |
| `type`                        | `layout`     | `display: flex`, `flex-direction`, `display: grid`                  | `Row`, `Column`, `Box`, `LazyVerticalGrid`       | `HStack`, `VStack`, `ZStack`, `LazyVGrid`        | `Row`, `Column`, `Stack`, `GridView`    | horizontal or vertical flow                |
| `gap`                         | `layout`     | `gap`, `column-gap`                                                 | `Arrangement.spacedBy`                           | `spacing:`                                       | `spacing`                               | spacing between items                      |
| `padding`                     | `layout`     | `padding`                                                           | `Modifier.padding`                               | `.padding`                                       | `Padding`, `EdgeInsets`                 | padding                                    |
| `align`                       | `layout`     | `align-items`                                                       | `verticalAlignment`, `horizontalAlignment`       | `alignment:`                                     | `crossAxisAlignment`                    | alignment across the flow                  |
| `justify`                     | `layout`     | `justify-content`                                                   | `horizontalArrangement`, `verticalArrangement`   | `Spacer`                                         | `mainAxisAlignment`                     | distribution along the flow                |
| `reverse`                     | `layout`     | `row-reverse`, `column-reverse`                                     | `reverseLayout`                                  | —                                                | `reverse`                               | reverse order                              |
| `wrap`                        | `layout`     | `flex-wrap`                                                         | `FlowRow`, `FlowColumn`                          | —                                                | `Wrap`                                  | wrap                                       |
| `lineGap`                     | `layout`     | `row-gap`                                                           | `verticalArrangement = Arrangement.spacedBy`     | —                                                | `runSpacing`                            | spacing between lines                      |
| `maxPerLine`                  | `layout`     | —                                                                   | `maxItemsInEachRow`                              | —                                                | —                                       | —                                          |
| `maxLines`                    | `layout`     | —                                                                   | `maxLines` of `FlowRow`                          | —                                                | —                                       | —                                          |
| `columns`                     | `layout`     | `grid-template-columns: repeat(n, 1fr)`                             | `GridCells.Fixed(n)`                             | `GridItem` repeated n times                      | `crossAxisCount`                        | —                                          |
| `minColumnWidth`              | `layout`     | `repeat(auto-fit, minmax(<n>px, 1fr))`                              | `GridCells.Adaptive(<n>.dp)`                     | `GridItem(.adaptive(minimum:))`                  | —                                       | —                                          |
| `rows`                        | `layout`     | `grid-template-rows`                                                | `LazyHorizontalGrid(GridCells.Fixed(n))`         | `LazyHGrid`                                      | —                                       | —                                          |
| `minRowHeight`                | `layout`     | `repeat(auto-fit, minmax(<n>px, 1fr))` on rows                      | `LazyHorizontalGrid(GridCells.Adaptive(<n>.dp))` | `LazyHGrid` with `GridItem(.adaptive(minimum:))` | —                                       | —                                          |
| `clip`                        | `node`       | `overflow: hidden`                                                  | `Modifier.clipToBounds()`                        | `.clipped()`                                     | `ClipRect`, `clipBehavior`              | clip content                               |
| `width`                       | `node`       | `width`                                                             | `Modifier.width`                                 | `.frame(width:)`                                 | `SizedBox(width)`                       | fixed size                                 |
| `width: "hug"`                | `node`       | `width: fit-content`                                                | `Modifier.wrapContentWidth()`                    | the default size of a view                       | `IntrinsicWidth`                        | hug contents                               |
| `width: "fill"`               | `node`       | `flex: 1` or `width: 100%`                                          | `Modifier.fillMaxWidth()`                        | `.frame(maxWidth: .infinity)`                    | `Expanded` or `double.infinity`         | fill container                             |
| `width: "fill-max"`           | `node`       | `width: 100%` (`flex: 1` shares; this takes what is left)           | `Modifier.fillMaxWidth()`                        | `.frame(maxWidth: .infinity)`                    | `double.infinity`                       | fill container (takes what is left)        |
| `width: "min-content"`        | `node`       | `width: min-content`                                                | `IntrinsicSize.Min`                              | `.fixedSize()`                                   | `IntrinsicWidth`                        | —                                          |
| `width: "max-content"`        | `node`       | `width: max-content`                                                | `IntrinsicSize.Max`                              | `.fixedSize()`                                   | `IntrinsicWidth`                        | —                                          |
| `height`                      | `node`       | `height`                                                            | `Modifier.height`                                | `.frame(height:)`                                | `SizedBox(height)`                      | fixed size                                 |
| `height: "hug"`               | `node`       | `height: fit-content`                                               | `Modifier.wrapContentHeight()`                   | the default size of a view                       | `IntrinsicHeight`                       | hug contents                               |
| `height: "fill"`              | `node`       | `flex: 1` or `height: 100%`                                         | `Modifier.fillMaxHeight()`                       | `.frame(maxHeight: .infinity)`                   | `Expanded` or `double.infinity`         | fill container                             |
| `height: "fill-max"`          | `node`       | `height: 100%` (`flex: 1` shares; this takes what is left)          | `Modifier.fillMaxHeight()`                       | `.frame(maxHeight: .infinity)`                   | `double.infinity`                       | fill container (takes what is left)        |
| `height: "min-content"`       | `node`       | `height: min-content`                                               | `IntrinsicSize.Min`                              | `.fixedSize()`                                   | `IntrinsicHeight`                       | —                                          |
| `height: "max-content"`       | `node`       | `height: max-content`                                               | `IntrinsicSize.Max`                              | `.fixedSize()`                                   | `IntrinsicHeight`                       | —                                          |
| `minWidth`                    | `node`       | `min-width`                                                         | `Modifier.widthIn(min = …)`                      | `.frame(minWidth:)`                              | `BoxConstraints(minWidth:)`             | minimum width                              |
| `maxWidth`                    | `node`       | `max-width`                                                         | `Modifier.widthIn(max = …)`                      | `.frame(maxWidth:)`                              | `BoxConstraints(maxWidth:)`             | maximum width                              |
| `minHeight`                   | `node`       | `min-height`                                                        | `Modifier.heightIn(min = …)`                     | `.frame(minHeight:)`                             | `BoxConstraints(minHeight:)`            | minimum height                             |
| `maxHeight`                   | `node`       | `max-height`                                                        | `Modifier.heightIn(max = …)`                     | `.frame(maxHeight:)`                             | `BoxConstraints(maxHeight:)`            | maximum height                             |
| `span`                        | `node`       | `grid-column: span n`                                               | `GridItemSpan(n)`                                | `.gridCellColumns(n)`                            | —                                       | —                                          |
| `weight`                      | `node`       | `flex-grow`                                                         | `Modifier.weight`                                | `.layoutPriority` (≈)                            | `Expanded(flex:)`                       | fill container (share of the space)        |
| `weightFill: "false"`         | `node`       | `flex: 0 1 auto` with `min-width: 0` (≈: CSS shrinks in proportion) | `Modifier.weight(w, fill = false)`               | a `Text`'s default in an `HStack` (≈)            | `Flexible(flex: w, fit: FlexFit.loose)` | hug, shrinking at the share                |
| `position`                    | `node`       | `position: absolute`                                                | `Box` with `Modifier.align`                      | `.overlay`                                       | `Positioned`                            | absolute position                          |
| `anchors`                     | `node`       | `top`, `right`, `bottom`, `left`, `inset`                           | `Modifier.align`, `Modifier.offset`              | `.position`, `.offset`                           | `Positioned(top:, left:)`               | constraints (pin to the edges)             |
| `ignorePadding`               | `node`       | negative margin (≈)                                                 | `Modifier.layout` with `offset` (≈)              | —                                                | —                                       | —                                          |
| `overflow`                    | `node`       | —                                                                   | —                                                | —                                                | —                                       | —                                          |
| `fill`                        | `node`       | `background`, `background-color`                                    | `Modifier.background`                            | `.background`, `.fill`                           | `BoxDecoration(color:)`, `ColoredBox`   | fill                                       |
| `stroke`                      | `node`       | `border`, `outline`                                                 | `Modifier.border`                                | `.stroke`, `.border`                             | `Border`, `BorderSide`                  | stroke                                     |
| `align`                       | `stroke`     | `outline-offset` (≈)                                                | —                                                | `strokeBorder` (inside), `stroke` (center)       | `BorderSide.strokeAlign`                | stroke position: inside, center, outside   |
| `sides`                       | `stroke`     | `border-top`, `border-right`, `border-bottom`, `border-left`        | —                                                | —                                                | `Border(top:, right:, bottom:, left:)`  | individual strokes                         |
| `cornerRadius`                | `node`       | `border-radius`                                                     | `RoundedCornerShape`                             | `.cornerRadius`, `RoundedRectangle`              | `BorderRadius`                          | corner radius                              |
| `shadow`                      | `node`       | `box-shadow`                                                        | `Modifier.shadow`                                | `.shadow`                                        | `BoxShadow`                             | drop shadow                                |
| `inner`                       | `shadow`     | `box-shadow: inset`                                                 | —                                                | `ShadowStyle.inner`                              | —                                       | inner shadow                               |
| `spread`                      | `shadow`     | the spread of `box-shadow`                                          | —                                                | —                                                | `spreadRadius`                          | spread                                     |
| `opacity`                     | `node`       | `opacity`                                                           | `Modifier.alpha`                                 | `.opacity`                                       | `Opacity`                               | opacity                                    |
| `blendMode`                   | `node`       | `mix-blend-mode`                                                    | `BlendMode`                                      | `.blendMode`                                     | `BlendMode`                             | blend mode                                 |
| `backdropBlur`                | `node`       | `backdrop-filter: blur()`                                           | —                                                | `.background(.ultraThinMaterial)` (≈)            | `BackdropFilter`                        | background blur                            |
| `rotation`                    | `node`       | `transform: rotate()`                                               | `Modifier.rotate`                                | `.rotationEffect`                                | `Transform.rotate`                      | rotation                                   |
| `scale`                       | `node`       | `transform: scale()`                                                | `Modifier.scale`                                 | `.scaleEffect`                                   | `Transform.scale`                       | scale                                      |
| `family`                      | `font`       | `font-family`                                                       | `fontFamily`                                     | `.font(.custom)`                                 | `fontFamily`                            | font family                                |
| `size`                        | `font`       | `font-size`                                                         | `fontSize`                                       | `.font(.system(size:))`                          | `fontSize`                              | font size                                  |
| `weight`                      | `font`       | `font-weight`                                                       | `fontWeight`                                     | `.fontWeight`                                    | `fontWeight`                            | font weight                                |
| `italic`                      | `font`       | `font-style: italic`                                                | `fontStyle`                                      | `.italic()`                                      | `fontStyle`                             | italic                                     |
| `lineHeight`                  | `font`       | `line-height`                                                       | `lineHeight`                                     | `.lineSpacing` (≈)                               | `height`                                | line height                                |
| `letterSpacing`               | `font`       | `letter-spacing`                                                    | `letterSpacing`                                  | `.tracking`                                      | `letterSpacing`                         | letter spacing                             |
| `align`                       | `font`       | `text-align`                                                        | `textAlign`                                      | `.multilineTextAlignment`                        | `textAlign`                             | text alignment                             |
| `verticalAlign`               | `font`       | `vertical-align`                                                    | —                                                | —                                                | —                                       | vertical text alignment                    |
| `verticalAlign: "cap-middle"` | `font`       | `text-box-trim`, `text-box-edge: cap` (≈)                           | `LineHeightStyle.Trim` (≈)                       | —                                                | `TextHeightBehavior` (≈)                | trim to the cap height                     |
| `decoration`                  | `font`       | `text-decoration`                                                   | `textDecoration`                                 | `.underline()`, `.strikethrough()`               | `decoration`                            | underline and strikethrough                |
| `wrap`                        | `font`       | `white-space`                                                       | `softWrap`                                       | —                                                | `softWrap`                              | text wrapping                              |
| `ellipsis`                    | `font`       | `text-overflow: ellipsis`                                           | `TextOverflow.Ellipsis`                          | `.truncationMode(.tail)`                         | `TextOverflow.ellipsis`                 | truncate with an ellipsis                  |
| `maxLines`                    | `font`       | `-webkit-line-clamp`                                                | `maxLines`                                       | `.lineLimit`                                     | `maxLines`                              | maximum lines                              |
| `baselinePadding`             | `node`       | —                                                                   | `Modifier.paddingFromBaseline`                   | `.alignmentGuide(.firstTextBaseline)` (≈)        | —                                       | —                                          |
| `distribute`                  | `repeat`     | `flex: 1 1 0` on each row                                           | `Modifier.weight(1f)` on each item               | —                                                | `Expanded` on each item                 | distribute evenly                          |
| `$lines`                      | `expression` | —                                                                   | `TextLayoutResult.lineCount`                     | —                                                | `TextPainter.computeLineMetrics()`      | —                                          |
| `size`                        | `instance`   | `width` and `height` of the root                                    | `Modifier.size`                                  | `.frame(width:height:)`                          | `SizedBox`                              | fixed size of the frame                    |
| `minSize`                     | `instance`   | `min-width`, `min-height`                                           | `Modifier.sizeIn(minWidth, minHeight)`           | `.frame(minWidth:minHeight:)`                    | `BoxConstraints(minWidth:, minHeight:)` | minimum size                               |
| `sizing`                      | `instance`   | `width` and `height` with `fit-content` or `100%`                   | `wrapContentSize`, `fillMaxSize`                 | `.fixedSize()`, `.frame(maxWidth: .infinity)`    | `IntrinsicWidth`, `Expanded`            | hug contents, fill container or fixed size |

### `frame`

The node that groups. The children go in `children` and are distributed according to the `layout`.

| Key           | Description                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `layout`      | `{ "type": "none" }` (default), `row` or `column` (see "Sizing"). In `formatVersion` 4, `type`, `align` and `justify` accept an expression, and there is `reverse`.                                                                                                                                                                                                                                    |
| `children`    | List of nodes.                                                                                                                                                                                                                                                                                                                                                                                         |
| `clip`        | Clips the children to the frame's box (and its stroke and shadow, see "Root clipping"). Default `true` at the template root and `false` in the other frames. In `formatVersion` 4, it accepts an expression (see "`clip` on the frame and the slot").                                                                                                                                                  |
| `clipPath`    | (`formatVersion` 4) Clips the children to a vector shape: `{ d, viewBox, fillRule?, mirror? }` (see "Clip path on a frame: `clipPath`"). Drawing only; the frame's own fill, stroke and shadow stay whole.                                                                                                                                                                                             |
| `let`         | (`formatVersion` 4) Frame variables: name → expression, used with `{ "$var": "name" }` in the frame and in descendants (see "Variables: `let` and `$var`").                                                                                                                                                                                                                                            |
| `provide`     | (`formatVersion` 4) Values that the frame **offers** to the inner drawing of every `component` node in its subtree: `{ "<name>": <text or number expression> }` Only a color also reaches `$provided`; any value reaches `inherit` (see "Provided values (`provide`, `$provided` and `inherit`, `formatVersion` 4)").                                                                                  |
| `drawingMode` | (`formatVersion` 4) Pins the drawing mode of the frame and its whole subtree: `{ "<axis>": "<entry>" }`, a **literal** entry per axis (a section chosen by a field becomes an inner component drawn by a `component` node). Its own `fill`, `stroke`, `shadow`, `cornerRadius`, `padding`, `gap`, sizes and `provide` read the pin too (see "Pinned drawing mode (`drawingMode`, `formatVersion` 4)"). |

### `rect` and `ellipse`

Only the common keys. `rect` accepts `cornerRadius`.

`ellipse` also accepts, in `formatVersion` 4, an **arc** (like Compose's `drawArc` without the center):

| Key          | Description                                                                                                                                                                                                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startAngle` | Where the arc starts, in degrees (literal, expression or number `$token`; default 0). 0 points right and the angle grows **clockwise**, as in the linear gradient and `rotation`. The angle is **parametric**: it is taken on the circle before it is stretched to the box, as in Skia.      |
| `sweepAngle` | How far the arc goes, in degrees (literal, expression or number `$token`). Positive is clockwise, negative is counterclockwise, `\|sweepAngle\| ≥ 360` is the whole ellipse and 0 draws nothing. **Without `sweepAngle` the ellipse is whole**, as before (`startAngle` alone does nothing). |

```json
{
  "type": "ellipse",
  "startAngle": -90,
  "sweepAngle": 216,
  "stroke": { "color": "#2563EB", "width": 3, "align": "inside", "cap": "round" }
}
```

- **The stroke follows only the arc**, with the ellipse's `cap`, `join` and `dash`, and sits where the whole ellipse's stroke would be: `align` (`inside`, `center`, `outside`) and `stroke.offset` move the arc, so an `inside` stroke of 4 px on a 40 × 40 ellipse puts the arc on the 36 × 36 ellipse. The **fill** covers the area between the arc and its chord.
- The engine draws the arc as a scene `path` (stroke `align: center`), so the app, the viewer and the MCP PNG need nothing new. `startAngle` and `sweepAngle` on another node type are `unknown key`; in a `formatVersion` lower than 4 they are `only allowed with formatVersion 4`.
- An invalid value from an expression gives the warning `invalid value in sweepAngle: <value>` (or `startAngle`) and the default (the whole ellipse, or 0).
- The example is the Spinner of `examples/libraries/drawing-keys/`.

### `text`

| Key               | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`            | Required, unless there is `runs` (one or the other). Text or number, or expression (`$field`, `$concat`…). A number becomes text; empty becomes empty text.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `color`           | Text color (accepts an expression). Default `#000000`; `"none"` hides it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `baselinePadding` | `formatVersion` 4. `{ top?, bottom? }` (px greater than or equal to 0, accept an expression), like Compose's `Modifier.paddingFromBaseline(top, bottom)`: `top` is the distance from the top of the node's box to the **first** baseline; `bottom`, from the **last** baseline to the bottom of the box. See "Baseline".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `runs`            | `formatVersion` 4. Non-empty list of runs, in place of `text`: rich text, with weight, color and a background box in the middle of the line (see "Rich text: runs and inline box"). An item can also be `{ "field", "template" }`: one run per row of a `table` field, between the fixed runs (see "Runs from a table field").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `font`            | `{ family?, size?, weight?, italic?, lineHeight?, letterSpacing?, align?, verticalAlign?, decoration?, decorationStyle?, wrap?, ellipsis?, maxLines?, fit?, fitSizes? }`, all accepting an expression. Defaults: `size` 14, `weight` 400 (from 100 to 900), `italic` false, `lineHeight` 1.2, `letterSpacing` 0 (a number in px, or, in `formatVersion` 4, a percentage of the font size as text, `"2%"` or `"-1.5%"`, that resolves to px against the resolved `size`; a number `$token` also works, and a `$switch` can choose between percent texts), `align` `start` (`left`, `center`, `right`, or, in `formatVersion` 4, `justify`: the text fills the width of the box and the last line of each paragraph stays on the left, like `TextAlign.Justify`, rich text, with `runs`, still draws `justify` as `left`; and `start` and `end`, logical: `start`, the default in `formatVersion` 4, is left in `ltr` and right in `rtl`, and `end` the opposite, see "Reading direction". In a lower `formatVersion` the default remains `left` and `start`/`end` are a version error; in `ltr` the `start` default draws like the usual `left`), `verticalAlign` `top` (`top`, `middle`, `bottom`, or `cap-middle` in `formatVersion` 4: see "Centering on the capital: `cap-middle`"), `decoration` `none` (`underline` or `line-through`), `decorationStyle` `solid` (`dotted` or `dashed`, `formatVersion` 4 only, like CSS `text-decoration-style`: it shapes the `decoration` line and has no effect without a `decoration`, or with `none`; a value from an expression that is not one of the three draws `solid`; a rich text's run takes it and may override it, see "Rich text: runs and inline box"; an app or MCP from before this stage refuses the key with `unknown key: decorationStyle`). `lineHeight` up to 3 is a multiple of the size; above that it is px. As in CSS, px is the line height as is (not rounded up) and the multiple is multiplied by the size without rounding before multiplying by the lines: 2 lines of `lineHeight` 18.5 measure 37 and of 1.4 × 13, 36.4. `wrap`, `ellipsis` and `maxLines` are `formatVersion` 4 only (see "Single-line text, ellipsis and `maxLines`"). `family` is a family (`Roboto`) or a CSS stack (`system-ui, "Segoe UI", Roboto, sans-serif`): the stack is used as is, a name with a space may come in quotes (`"Segoe UI"`), and a generic name (`system-ui`, `monospace`) stands alone, without quotes; a library font (`fonts`) is used if the stack starts with its name. A value that CSS does not accept (unclosed quotes, empty item) produces a **warning** in validation and the text falls back to `sans-serif`. Without `family`, the drawing uses the built-in `font-sans` token, which is the embedded Mapping Sans in the app, the viewer and the MCP (the fixed `Inter` is gone; see "Design tokens (`$token`)"). **Warning:** the width of a text without `family` changes relative to the versions that used `Inter` or the host's system font, and with it the `hug`, the line wrapping and the `text larger than the box`; whoever needs a stable width declares the `family`. `fit` and `fitSizes` (`formatVersion` 4: text that shrinks to fit its width, see "Single-line text, ellipsis and `maxLines`", "Shrink to fit"). |

The text **wraps** when the node has a defined width (px, `fill` or `%`), and a `hug` text wraps when its single line does not fit the space it is given (it takes `min(single line, space)`; a word wider than the space keeps its width; `wrap: "none"` never wraps). Without `width` and `height`, the text is `hug` on both axes (all other nodes are `fill`).

### `image` (remote image, `formatVersion` 3)

Shows an image from an `https://` URL (avatar, photo, logo whose URL comes from the data). Example, an avatar with a name:

```json
{
  "type": "frame",
  "name": "avatar",
  "layout": { "type": "row", "gap": 8 },
  "children": [
    {
      "type": "image",
      "name": "photo",
      "src": { "$field": "foto" },
      "fit": "cover",
      "width": 40,
      "height": 40,
      "fill": "#e0e0e0",
      "cornerRadius": 20
    },
    { "type": "text", "text": { "$field": "nome" }, "width": "fill" }
  ]
}
```

| Key    | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src`  | Required. A literal `https://...` text, a literal package image path (`formatVersion` 4), exactly `{ "$field": "<field>" }`, or a `$switch`/`$if` of package image paths (see below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `fit`  | `cover` (default: fills the box and crops the excess), `contain` (fits entirely) or `fill` (stretches). In `formatVersion` 4: `fill-width` and `fill-height` (fill the width or the height, centered and clipped, Compose's `FillWidth` and `FillHeight`), `scale-down` (like `contain`, without enlarging) and `none` (natural size, centered), with the sizes of the downloaded image (of the decoded image, for a package image). In `formatVersion` 4 `fit` also accepts an expression that gives one of the fits (`{ "$field": "fit", "default": "cover" }`, a `$switch`); a value that is not a fit draws `cover`, with the warning `invalid value in image.fit: <value>`. In a version lower than 4 an expression in `fit` is `only allowed with formatVersion 4`. The MCP PNG draws a package image with the `fit` (the same arithmetic as the app) and the placeholder for a remote one. |
| common | `name`, `visible`, `opacity`, `width`, `height`, `anchors`, `fill` (the background, behind the image), `stroke`, `shadow` and `cornerRadius`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

- **Restricted `src`.** Only the literal or `{ "$field": "<field>" }`, without `default`, plus, for package images, a `$switch`/`$if` of package paths (below). `$concat` and any other expression are an error. Reason: the component must not be able to build a URL from the values of other fields, which would send project data to the server of whoever wrote the specialization.
- **`src` and a dotted path.** The path of `{ "$field": "<path>" }` may be dotted (`{ "$field": "media.url" }`, a `string` inside an `object` field); the restriction stays exactly this shape.
- **Literal.** It must be an absolute `https://` URL, without username and password, up to 2048 characters. `http:` and `data:` are an error, and a relative path is only accepted as a package image path (see below).
- **Package image (`formatVersion` 4 only).** Besides the remote URL, `src` can cite an image file of the library package, which is copied with the package (applying a library already copies the whole folder) and needs no consent and no network. The forms:
  - a **literal package path**: relative to the package root (the specialization file's folder), with `/`, no `..`, no leading `/`, no drive letter or scheme, ending in `.png`, `.jpg`, `.jpeg` or `.webp` (any case), e.g. `"images/logo.png"`;
  - `{ "$field": "<field>" }`, unchanged: at draw time a value that is a package path draws the package image, an `https://` value draws the remote image (with today's consent) and anything else draws the placeholder;
  - a **`$switch` or `$if`** (only these) whose every result (`cases`, `default`, `then`, `else`) is a literal package path, e.g. a `$switch` over an `enum` field that picks the picture; any other result is the error `src: in $switch and $if every result must be a package image path`. A `$switch` with no matching case and no `default` draws the placeholder. A remote URL still cannot be built by `$switch`/`$if`;
  - `http:`, `data:`, `$concat` and any other expression stay errors. In a `formatVersion` 1 to 3 a package path is `only allowed with formatVersion 4`.
- **Package image formats and limits.** PNG, JPEG and WebP, and the content must match the extension's format (checked by the file header). Each **cited** image is at most 1 MB and 2048 px on each side; the distinct cited images of the package add up to at most 8 MB. The package limits (500 files, 64 MB) stay. An image file that no component cites does not count and does not warn. The `fit` values that use the natural size (`none`, `scale-down`, `fill-width`, `fill-height`) use the decoded image's size; EXIF orientation applies.
- **Drawing a package image.** The scene's image paint carries the package path (`asset`); the bytes are local, so the consent and the URL policy do not apply, and nothing new is written to the project. The MCP raster draws it (`render_marking`, `render_container` and `get_marking_image`, with `fit` and `cornerRadius`; PNG, JPEG with its EXIF orientation and WebP decoded with the server's codecs and cached by file; a missing, corrupt or oversized file is the placeholder, with a `warning` in the response); the app and the viewer draw it in a later phase of the epic, and until then show the placeholder. Remote images in the MCP stay the placeholder.
- **The field bound** to `src` must be `string` (in `repeat`, a `string` column of the `table`); the library validator checks it. No source declaration: the URL is the value of a field like any other.
- **Size.** `width`/`height` `"hug"` is an **error**: the arrangement never depends on the downloaded image, so that the drawing is the same in the app, in MCP and before loading. The default for both axes is `fill`, as in the other nodes that are not text. Use px, `fill` or `%`.
- **Placeholder.** While the image has not loaded (or has an empty `src`), without consent from the origin, or with a refused URL, the node draws the neutral placeholder (the gray box with a gray X, no dashed outline). The MCP server **never downloads** a remote image and always draws the neutral placeholder for it.
- **Failure look.** An image that failed to load (any reason, timeout included) or is too large draws the gray box, the X and a **dashed outline** of the node's box in `#d9480f` (token `cv-component-image-failed`, `palette.failedLine` in the viewer), in screen pixels at any zoom; there is no text on the canvas. In the Catalog the item also lists a warning naming the origin, and the problem report (**Settings** › **About** › **Copy**) counts it in the `remote-image` line (`failed`).
- **CORS.** The image server must send `Access-Control-Allow-Origin`; check it with `curl -sI <url>` and look for the `access-control-allow-origin` header. Without it the image fails and draws the failure look. With Settings › Privacy › "Show images from servers without CORS" on, it shows only on the main canvas: never in the Catalog (failure look and the `remote-image-opaque` warning) nor in the viewer, which never asks without CORS. Choose image sources that send the header.
- **Consent.** The image is only requested from the network after the person allows that origin in the app (Settings › Privacy); nothing is saved in the project beyond the URL.
- It applies inside the `template` of a `repeat` (the `src` binds to a `string` column).

### `path`

| Key        | Description                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `d`        | Required. SVG path data, or an expression (a `$switch` swaps the icon).                                                                                                              |
| `viewBox`  | Required. Positive `[width, height]`: the box in which `d` was drawn; the path is scaled to the node's box.                                                                          |
| `fillRule` | `nonzero` (default) or `evenodd`.                                                                                                                                                    |
| `mirror`   | `formatVersion` 4. Boolean or expression (default `false`): in `rtl` the path is mirrored horizontally inside the node's box (see "Reading direction"). In `ltr` it changes nothing. |

A different scale on the two axes (node box with a different proportion than the `viewBox`) stretches the icon and produces a warning.

### `polyline` (a line from a table field, `formatVersion` 4)

Draws a **line** (and, with a `fill`, an **area** under it) through the rows of a `table` field of the type: a chart series, a sparkline, a progress trace. It is the way to bring a design tool's line chart as data instead of an exported curve, so the numbers stay in the annotation and the drawing follows them.

| Key                                   | Description                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field`                               | Required. Literal text: the key of a `table` field of the type. Each row is one point, in the table's order.                                                                                                                                                                                                                                                                                       |
| `y`                                   | Required. A number or an expression read **per row**: a column of the table (`{ "$field": "value" }`), a field of the type or `$index`. A row whose `y` is not a number is a **gap**.                                                                                                                                                                                                              |
| `x`                                   | A number or an expression read per row, like `y`. Without it, `x` is the row's position (`$index`, 0, 1, 2…).                                                                                                                                                                                                                                                                                      |
| `xMin`, `xMax`, `yMin`, `yMax`        | The range mapped to the node's box (a number or an expression of the instance's fields). A bound that is not given is the minimum or maximum of the valid points; when a minimum equals its maximum the points sit in the middle of that axis. Nothing is clamped.                                                                                                                                 |
| `range`                               | `own` (default) or `shared`, a literal. `shared`, inside a `repeat`'s `template`: each bound that is not given is the minimum or maximum of this polyline's valid points over **every row** of the nearest enclosing `repeat`, so the series share one scale. A given bound stays. Outside a `repeat` it draws as `own`. Anything else, an expression included, is `expected one of: own, shared`. |
| `curve`                               | `linear` (default: straight segments) or `smooth` (the monotone cubic in x, see below). Any other literal is refused (`expected one of: linear, smooth`); an expression that gives another value draws linear with the warning `invalid value in curve: <value>`.                                                                                                                                  |
| `mirror`                              | Boolean or expression (default `false`): in `rtl` the line is mirrored horizontally inside the node's box. In `ltr` it changes nothing.                                                                                                                                                                                                                                                            |
| `fill`, `stroke`, `shadow`, `anchors` | As on a `path`. The `fill` paints the **area**, the `stroke` the **line** (always centered; its `align` is ignored). `cornerRadius` does not exist here (`unknown key`).                                                                                                                                                                                                                           |

```json
{
  "type": "polyline",
  "field": "series",
  "x": { "$field": "day" },
  "y": { "$field": "value" },
  "yMin": 0,
  "yMax": 100,
  "width": "fill",
  "height": 80,
  "fill": "#1E88E533",
  "stroke": { "color": "#1E88E5", "width": 2, "join": "round" }
}
```

Two series of a fixed number are two `polyline` nodes in a `none` frame, each with its own `field` and the same `yMin`/`yMax`, so the lines share the scale. A chart with **any number of series** is a `table` of series with a `points` sub-table, and one `polyline` with `range: "shared"` inside a `repeat` (below).

- **Mapping.** `px = (x − xMin) / (xMax − xMin) × width` and `py = height − (y − yMin) / (yMax − yMin) × height`: larger values go up. A minimum above its maximum flips the axis. The points are joined in the table's order (the `x` is not sorted), with straight segments or, with `curve: "smooth"`, the curve below.
- **`curve: "smooth"`.** The monotone cubic in x of Fritsch–Carlson (d3's `curveMonotoneX`): a cubic Bezier per segment that passes through every point and never overshoots between two of them, so a peak stays a peak and a flat stretch stays flat. A segment whose x does not increase (a repeated or decreasing `x`) is drawn straight, and the points on each side of it are the ends of their own curve; two points are a straight segment. The area under a smooth line follows the same curve, each run closed down to the bottom of the box, and `mirror` flips the whole curve. Other curves (step, Catmull-Rom) do not exist.
- **Gaps.** A row with no number in `x` or `y` (empty, text that is not a number, missing column) breaks the line there; text that reads as a number (`"40"`) counts as that number, and a value that overflows the box (an infinite coordinate) is a gap too and it goes on from the next valid point; the area breaks the same way. A run with a **single** valid point draws nothing, and neither does a table with fewer than 2 valid points.
- **Area.** The `fill` closes each run down to the bottom edge of the box (`py = height`), whatever the range; draw the baseline with a sibling node if it must differ. The `shadow` goes on the line, or on the area when there is no `stroke`.
- **Size.** `width` and `height` accept a number, `fill` and `NN%`, never `hug`, `min-content` or `max-content` (the data does not size the node): a literal is refused, as on the `image`, and one that comes from an expression is the warning `invalid value in width` (or `height`) and draws as `fill`. The default size is `fill`.
- **Valid places.** On any node that holds children, and inside the `template` of a `repeat` at any level (not a `slot`, which stays `slot is not allowed inside a repeat`). In a `repeat`, `field` names a `table` column of the current row, else of an enclosing row (innermost first), else a top-level `table` field of the type (`library.polylineNotTable` when it is none of them). An older app or MCP refuses it there with `polyline is not allowed inside a repeat` and `unknown key: range`. In a version lower than 4 it is `only allowed with formatVersion 4`, at the `type` path.
- **The row's expressions.** In `x` and `y`, `{ "$field": "name" }` reads the column `name` of the current row first and then the type's field; `$index` is the row's position. Inside a `repeat`, the polyline's own table is the innermost row: `x` and `y` read its columns and its `$index` first, then the columns of the enclosing rows (innermost first), then the type's fields. A name that is neither a column nor a field of the type is `library.repeatRowUnknownColumn` in `validate_library`. `shadow.inner` is not valid on a polyline, and `rotation`, `scale`, `opacity`, `blendMode` and `filter` apply as on any node.
- **Several series on one scale.** A `repeat` over the `series` table (columns `name`, `color` and `points`, a sub-table of `day` and `value`) with one `polyline` draws a line per series, each with `range` `own` by default. With `range: "shared"` every line maps through the minimum and maximum of all the series' valid points; a bound you give (`yMin: 0`) stays and only the others are filled. In a `repeat` inside a `repeat` (a chart per row), the scale is per chart. The expansion writes the bounds into each row's copy, so the app, the Catalog, the viewer and the MCP draw the same. To overlay the series in one box, give the `repeat` a negative `gap` equal to the row's height:

```json
{
  "type": "repeat",
  "field": "series",
  "direction": "column",
  "gap": -80,
  "template": {
    "type": "frame",
    "children": [
      {
        "type": "polyline",
        "field": "points",
        "x": { "$field": "day" },
        "y": { "$field": "value" },
        "range": "shared",
        "yMin": 0,
        "width": "fill",
        "height": 80,
        "stroke": { "color": { "$field": "color" }, "width": 2 }
      }
    ]
  }
}
```

- **Drawing only the shape.** The node's box, the layout and the measurement come from `width`, `height` and the anchors, never from the data.

### `icon` (icon from the library's set, `formatVersion` 4)

Draws an icon from the set declared in `icons` in the specialization (`formatVersion` 15; see `docs/SPEC-FORMAT.md`, "Icon set"), instead of a `$switch` with all the paths inside the component.

```json
{
  "type": "icon",
  "name": { "$field": "icone" },
  "color": { "$token": "primary" },
  "width": 24,
  "height": 24
}
```

| Key           | Description                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Required. The name of the icon: text or expression (`$field`, `$switch`…). A **library** icon is its name in the set; an icon of a **project icon pack** is `<pack>:<name>` (pack id, a colon, the icon's name in the pack, e.g. `brand:logo`), which the template can also write as a literal or receive from an `icon` field. It is the name of the **icon**: the `icon` node has no node name. |
| `color`       | Node color (expression); default `#000000`. Paints the paths without their own color and those that ask for the node's color (`fill` or `stroke` `true`).                                                                                                                                                                                                                                         |
| `strokeWidth` | Width of the strokes, in units of the icon's `viewBox` (expression); replaces the `width` of all stroked paths.                                                                                                                                                                                                                                                                                   |
| `mirror`      | Boolean or expression: in `rtl` the icon is mirrored horizontally inside the node's box. Without the key, the icon's `mirror` in the set applies (`mapping-icons` `formatVersion` 2), which in turn defaults to `false`. See "Reading direction".                                                                                                                                                 |
| common        | `visible`, `opacity`, `width`, `height` (`hug` = the icon's `viewBox`), `minWidth`…, `anchors`, `fill`, `stroke`, `shadow` and `cornerRadius`.                                                                                                                                                                                                                                                    |

- **Scale.** The paths are drawn in the icon's `viewBox` (its own, otherwise the set's) and scaled to the node's box; a different proportion stretches and produces the warning `stretched icon: different scale on the two axes`. The stroke width scales along.
- **Color.** `color` paints only what has no color of its own: `fill` or `stroke` `true` and the path with neither `fill` nor `stroke` use the node's color; `fill`/`stroke` with a color of their own keep it.
- **Fill rule.** Each path of the icon draws its fill with the path's own `fillRule` in the set (`nonzero`, the default, or `evenodd`; `mapping-icons` `formatVersion` 3, see `docs/SPEC-FORMAT.md`, "Icon set"). With `evenodd` the inner shapes of a path are holes, in the app, the viewer and the MCP's PNG; the stroke does not change. The `icon` node has no `fillRule` of its own: the rule belongs to the icon's data. The `path` node has its own `fillRule`.
- **Gradient fill and clip.** In an icons file of `formatVersion` 4 the `fill` of a path may be a gradient (`linear` with `angle` or `from` and `to`, `radial` or `angular`, with literal-color `stops`) and an icon may carry a `clip` (`{ d, fillRule? }` in `viewBox` units) that clips all its paths (see `docs/SPEC-FORMAT.md`, "Icon set"). The gradient box is the icon's `viewBox`, and the `color` of the `icon` node does not tint a gradient path (`fill: true` and the default still take it). In the scene, the icon group carries the clip as `clipPath { d, fillRule, transform }`, with the same matrix as its children (mirrored in `rtl`).
- **Project icon packs.** The drawing merges the project's icon packs (`iconPacks`) into the set: `<pack>:<name>` is looked up in that pack only, with the pack's `viewBox`, and a plain name only in the library's set, so a pack never shadows a library icon. The library validator does not look a literal `<pack>:<name>` up (a library cannot know the packs of the projects that use it). A pack or a name that does not exist draws the placeholder with the same warning below.
- **Name outside the set.** In the drawing (name coming from a field, or without a loaded set) the node becomes the **placeholder** and the warning `unknown icon: <name>` accompanies it. A **literal** name outside the set is a `validate_library` error (level 2), and an `enum` field bound to the `name` with an option outside the set is a warning (level 3).
- In a component `formatVersion` lower than 4: `template.children[0].type: only allowed with formatVersion 4`.

### `slot`

The space reserved for other instances: the **child marking** of a marking with this type is drawn inside the slot. A component with a slot receives child markings inside the slot.

| Key             | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`            | `formatVersion` 4. The slot's name (`^[a-z][a-zA-Z0-9_-]*$`), unique in the component. Required when the component has more than one slot. See "Several slots and default content".                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `fallback`      | `formatVersion` 4. The default content: a `frame` node drawn when no child marking is in the slot, and not drawn when there is one. It cannot contain a `slot`.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `label`         | Text of the slot's label (accepts an expression). Default: the node's `name`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `layout`        | How the children are organized: `row` or `column` (with `gap`, `padding`, `align`, `justify`) or `none`/absent (each child stays where it is; the `none` slot with `align`/`justify`, `formatVersion` 4, aligns the children in the slot's box when the person asks for **Arrange**, see "Aligned overlay"). `gap` and `padding` can come from fields.                                                                                                                                                                                                                                                    |
| `clip`          | `formatVersion` 4. Boolean or expression (default `false`): the child markings drawn inside the slot are clipped by the slot's box. See "`clip` on the frame and the slot".                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `childOverflow` | `formatVersion` 4. `"intended"` (the only value, a literal; `unknown key` on any other node): the child markings may go past the slot's box on purpose (touch targets). They give no `content larger than the box: slot` shortfall. `slot-not-accepted`, `slot-full`, `slot-hidden` and the slot's `clip` do not change.                                                                                                                                                                                                                                                                                  |
| `provide`       | `formatVersion` 4. Values that the slot **offers** to the child markings: `{ "<name>": <text or number expression> }`, the content color, for example. Each value is resolved in the parent (its fields, tokens and mode) and the child reads it with `$provided`; only a color (`#hex`, `rgb()`, `hsl()`, `transparent`, `none`) reaches it, a text or a number reaches no one. From `formatVersion` 7 the child reads **every** offered value with `{ "$field": "$slot.<name>" }` (see "The `$slot.*` pseudo-fields"). See "Provided values (`provide`, `$provided` and `inherit`, `formatVersion` 4)". |
| `provideTo`     | `formatVersion` 7. `"slot"`, only next to `provide`: the whole `provide` reaches only the child markings in this slot (and their descendants), stacked over the marking-wide offer; a scoped slot never feeds that offer (see "Scoped to one slot").                                                                                                                                                                                                                                                                                                                                                      |

The slot is the space; what is drawn inside it are the children. Its `width`, `height` and `anchors` work as in any node. An invisible slot (`visible` false) keeps its children: they are not drawn, still count for the code, and get the pending item `slot-hidden`.

### Several slots and default content (`formatVersion` 4)

A component may have more than one `slot`, each one named by its `id` (the pattern and the rules are in the table above). The `fallback` of a slot is the content the component draws by itself while the slot is empty.

**Which slot a child marking is in.** It is **stored**: a materialized child of a parent with several slots carries `slot` in the project (`Marking.slot`, stage #3087), written along with `parentId` by the operation that sets the parent (the drop, the Palette, `create_marking.inside`, `update_marking.parent`, the creation rule). The drawing, Arrange, the viewer and the MCP's PNG put the child **in that slot, whatever its rectangle**, and a child may lie past its parent's or its slot's edge and stay in it (the slot's `clip` cuts what passes). Containment (`settleHierarchy`) does not read slots. Two cases fall back to the geometry below:

- **No stored `slot`** (a project from before the field, or a parent with a single slot, which never stores one): the child is in the slot its rectangle falls in, exactly as before.
- **A stored `slot` the component does not have** (a library update renamed it, or the parent has no slot at all): the child is drawn where the geometry puts it and gets the pending item `slot-missing` (in Details, in the Incomplete list and in the MCP's `issues`); setting the parent again, or editing the `slot`, clears it. The type's `accepts` and `max` still apply to a stored slot: a child it does not accept gets `slot-not-accepted`, one beyond the `max` gets `slot-full`.

For a child with no stored slot, the candidate slots come in three orders, and the first non-empty one is used:

1. the slots that explicitly accept the child's type (`accepts`, arriving in a later phase of the stage);
2. the slots without `accepts` (they accept everything, including a child without a type);
3. none accepts: all the slots, and the child gets the notice `slot-not-accepted` at the slot it lands in.

Inside the chosen order, the slot whose box has the **greatest intersection** with the child's rectangle wins; with no intersection, the **closest** slot (center to center); a tie goes to the **template order**. A child without a type only enters slots without `accepts`. A slot hidden by `visible` is still a candidate, with the box it would have if visible; on equal intersection a visible slot wins, so a child only goes to a hidden slot when it overlaps that slot's box more than any visible one, or when it lies entirely inside a hidden slot's box that is smaller than the visible one's (a strip inside the content, like the `backgroundContent` of the `swipe-to-dismiss`). The hidden slot's box comes from a second pass of the engine (`revealSlots`) that runs only when the marking has children and some slot is missing from the probe. A child of a hidden slot keeps its outline and stays selectable, but its drawing and its descendants' are not drawn (in the app, the viewer and the MCP's PNG: `render_container` and `render_marking` skip them too); a new child with no geometry never goes to a hidden slot. A component with a single slot behaves as before: every child goes to it. A slot's `max` (also later) never changes the assignment: it only gives `slot-full` to the siblings beyond it, in sibling order.

**A new child without geometry** (a screen from a backend JSON, `create_marking` without `rect`) goes to, in this order: the slot asked for; else the first slot that accepts its type and is not full; else the first that accepts it (full); else the first slot (`slotForPlacement`, `src/model/components/slots.ts`).

Cases to keep in mind:

- `scaffold`: slots with an explicit `accepts` win over slots without one, even where the boxes overlap; the others take what is left.
- `top-app-bar` (`navigationIcon`, `title`, `actions`): the position decides; two icons at the right of a bar with no icon at the left both go to `actions`.
- `swipe-to-dismiss` (`background`, `content`): the two boxes overlap, so the type (and, without it, the template order) decides.

**Default content.** The `fallback` is a `frame` (`the fallback must be of type "frame"`) and replaces nothing else: with a child in the slot the `fallback` is not drawn. In the drawing it is a sibling of the slot's node, right after it, with the slot's box: it paints on top of the slot's fill (the slot's own fill only shows in the MCP's PNG: see "Known limits"). The viewer draws it in the slots that stay empty and hides it in those that receive children of the screen's tree. A code content lambda becomes a slot named by the parameter, with the drawing of its fields as the `fallback` and the `$has` condition that turns it on inside the `fallback`.

**The box rule.** The slot's own `visible`, sizes (`width`, `height`, `minWidth`…, `maxHeight`), `anchors` and `layout`, and those of the slot's ancestors in the template, must not cite a field that **only the `fallback`s cite**; otherwise the slot's box would depend on the default content that the child replaces.

**Errors**, each at the path of the key:

| Where                    | Message                                                                  |
| ------------------------ | ------------------------------------------------------------------------ |
| the slot node            | `slot: with more than one slot, each one needs an id`                    |
| `<slot>.id`              | `slot: repeated id: <id>`                                                |
| `<slot>.id`              | `expected text matching ^[a-z][a-zA-Z0-9_-]*$`                           |
| `<slot>.fallback.type`   | `the fallback must be of type "frame"`                                   |
| the nested slot's `type` | `fallback: cannot have a slot`                                           |
| the key that cites it    | `slot: the box cannot depend on a field of the default content: <field>` |

In a component `formatVersion` 1 to 3, `id` and `fallback` are `only allowed with formatVersion 4` (two slots without `id` stay valid there).

**The concept in each platform.**

| Mapping slot        | Compose                       | SwiftUI                    | Web               | Vue           | React                  |
| ------------------- | ----------------------------- | -------------------------- | ----------------- | ------------- | ---------------------- |
| `slot` with an `id` | a lambda parameter (slot API) | a `@ViewBuilder` parameter | a named `<slot>`  | a named slot  | a prop (or `children`) |
| `fallback`          | the default lambda            | the default view           | the `<slot>` body | the slot body | the prop's default     |

### `repeat` (the drawn table, `formatVersion` 2)

Repeats the drawing of **one row** per row of a `table` field of the type: this is how a data table (the events of a screen, the properties of a call) becomes a drawing, without numbered fields (`label1`, `label2`…).

To repeat **runs of a rich text** (not frames) per row, use a `runs` item `{ "field", "template" }` instead (see "Rich text: runs and inline box", "Runs from a table field").

```json
{
  "type": "repeat",
  "name": "rows",
  "field": "linhas",
  "direction": "column",
  "gap": 4,
  "template": {
    "type": "frame",
    "name": "row",
    "layout": { "type": "row", "gap": 12 },
    "children": [
      { "type": "text", "text": { "$field": "chave" }, "width": "hug" },
      { "type": "text", "text": { "$field": "valor" }, "width": "fill" }
    ]
  }
}
```

| Key          | Description                                                                                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field`      | The `key` of the type's `table` field whose rows are repeated. **Exactly one of `field` and `count`.**                                                                                  |
| `count`      | `formatVersion` 4. Repeats the `template` `max(0, floor(count))` times, without a `table` field (see "Repeat by count" below). Number or number expression.                             |
| `template`   | Required. A `frame` node: the drawing of **one** row. It cannot have `slot` inside; a `repeat` inside is valid from `formatVersion` 4 (see "Repeat inside repeat").                     |
| `direction`  | `column` (default: the rows stack) or `row` (side by side).                                                                                                                             |
| `layout`     | `formatVersion` 4. A complete `layout` (`row`, `column` or `grid`) in place of `direction` + `gap` (see `repeat.layout` below).                                                         |
| `distribute` | `formatVersion` 4. `"none"` (default) or `"fill"`: with `fill`, the `repeat` fills the parent's axis and the rows divide the rows' axis equally (see below).                            |
| `gap`        | Space between the rows in px (accepts an expression over the type's fields). Default 0. In `formatVersion` 4 it can be negative: the rows overlap (see "Negative gap").                 |
| `wrap`       | `formatVersion` 4. `"none"` (default), `"wrap"` or `"wrap-reverse"`: the rows of the `repeat` break into lines (see "Line wrapping" in "Layouts: `none`, `row`, `column` and `grid`").  |
| `lineGap`    | `formatVersion` 4, only with `wrap`. Space between the lines in px (accepts an expression). Default 0.                                                                                  |
| `maxPerLine` | `formatVersion` 4, only with `wrap`. Rows of the `repeat` per line, at most (integer greater than or equal to 1).                                                                       |
| `maxLines`   | `formatVersion` 4, only with `wrap`. Lines, at most (integer greater than or equal to 1): the rows beyond the last line are not drawn (warning `<n> children beyond maxLines: <node>`). |
| common       | Only `name`, `visible`, `opacity`, `width`, `height` and `anchors`. `fill`, `stroke`, `shadow` and `cornerRadius` do not apply to `repeat` (the drawing belongs to the `template`).     |

How the `template` reads the row:

- Inside the `template`, `{ "$field": "<column>" }` (and `$has`, `$eq`, `$switch`, in any expression or condition) reads the **row's column**. A column **shadows** the type's field of the same name; whatever is not a column keeps reading the type's field (a `{ "$field": "titulo" }` inside the `template` shows the annotation's title in each row). What counts as a column is what the rows carry, and the library validator checks that each cited key is a column of the `table` or a field of the type.
- **A `repeat` over an object.** `repeat.field` may name a `table` inside an `object` field by its dotted path (`filters.chips`). A table column that is an object is read in the row as `price.amount`; the first part is the column, which shadows the type's field of the same name.
- The row values arrive as text, number or empty. In a `ref` column (see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Value types"), the cell arrives as the **target's text**, resolved one level like the `ref` field: the row's label (`rowLabel`) when the target is a table row, the value of the free tuple, the value of the simple field; a broken target, in a cycle or more than one level deep becomes empty and warns (`broken reference: table[2].column`). The `ref` column does **not** draw an arrow: it is data.
- A table without rows (or null) draws an empty frame. The order of the rows is that of the field.

How the `repeat` is sized (it is a frame underneath): `hug` on the **rows' axis** (the height in `column`, the width in `row`) and `fill` on the other, unless `width` or `height` say otherwise; and the `template` is also `hug` on the rows' axis if it does not say otherwise. So the component's height follows the **measured** number of rows, but the marking's box does not grow by itself: too many rows for the box come out clipped (the root clips) and the drawing warns `content larger than the box` (the marking gets the pending item that the component does not fit). The component's `preview` carries a few example rows, which the Catalog and the drawing check use.

**`distribute: "fill"` (`formatVersion` 4).** For a list that fills the height its parent gives it (and not that of the measured rows), with rows of equal heights:

- the `repeat` fills the parent's axis, like a `fill` child (the height in `column`, the width in `row`);
- the rows divide the rows' axis **equally**, after discounting the `gap`s: the `template`'s `fill` on that axis (or the omitted axis) is the fraction; an explicit value (px, `hug` or `%`) in the `template` or in the `repeat` stays as written, and the `fill` rows divide only what is left;
- without `distribute` (or `"none"`), the `repeat` is a `hug` frame underneath: a `fill` in the `template` on the rows' axis is worth what the row would hug (clamped by its limits and by the available limit, see "Sizing"), so each row has its content.

```json
{
  "type": "repeat",
  "field": "linhas",
  "gap": 4,
  "distribute": "fill",
  "template": { "type": "frame", "layout": { "type": "row" }, "children": [] }
}
```

`distribute` in a `formatVersion` lower than 4 is an error (`template.children[0].distribute: only allowed with formatVersion 4`).

**`repeat.layout` (`formatVersion` 4).** The `repeat` accepts `layout`, a complete `layout` like a frame's (`row`, `column` or `grid`, with `gap`, `lineGap`, `columns`, `minColumnWidth`, `rows`, `minRowHeight`, `align`, `justify`, `reverse`, `wrap`, `padding`), in place of `direction` + `gap`. The expressions inside it apply as in any frame (`$rows`, `$size`, `$field`). The `template` remains the drawing of **one** row, which in a grid is a **cell** (and the `template` is `fill` in the cell, not `hug` on the rows' axis as in the column). Without `distribute`, the frame generated by a grid is `hug` on both axes (the grid hugs the cells); the `repeat`'s own `width`, if any, rules. The equal segments of a `SegmentedButton`, by the widest label (Compose's `IntrinsicSize.Min`):

```json
{
  "type": "repeat",
  "name": "segments",
  "field": "options",
  "width": "hug",
  "layout": { "type": "grid", "columns": { "$rows": "options" } },
  "template": {
    "type": "frame",
    "name": "segment",
    "layout": { "type": "row", "justify": "center", "padding": [0, 12] },
    "children": [{ "type": "text", "text": { "$field": "label" } }]
  }
}
```

- **`layout` together with `direction` or `gap` is an error** (`repeat.layout: does not combine with direction or gap`). `wrap`, `lineGap`, `maxPerLine` and `maxLines` loose on the `repeat` remain as before (without `layout`); with `layout`, they are an error (`repeat.layout: the key goes inside layout (wrap)`): those inside the `layout` apply. `repeat.layout` with `type: "none"` is also an error (`repeat.layout: use row, column or grid`). `span` and `weight` on the `repeat` itself apply to the frame it generates.
- **`distribute: "fill"` with a literal `layout.type` of `grid` is an error** (`distribute: does not apply with layout grid`); with `row`/`column` in the `layout` it applies as with the equivalent `direction`.
- In a `formatVersion` lower than 4, `layout` on the `repeat` is an error (`only allowed with formatVersion 4`, at the key's path).

**Repeat by count and `$index` (`formatVersion` 4).** The `repeat` accepts `count` in place of `field`: the `template` repeats `max(0, floor(count))` times, without a table. It serves for what is a number and not data: the days of a month, the ticks of a dial, the dots of a page indicator.

```json
{
  "type": "repeat",
  "count": 31,
  "direction": "row",
  "template": {
    "type": "frame",
    "children": [{ "type": "text", "text": { "$add": [{ "$field": "$index" }, 1] } }]
  }
}
```

- **`count`** is a number or a number expression (`{ "$field": "n" }`, `{ "$rows": "items" }`, a calculation). A negative or non-integer literal is an error (`template.children[0].count: expected an integer greater than or equal to 0`); an expression that gives negative or no value is 0, and the fractional part is dropped (`3.9` is 3).
- **Cap of 1000 rows.** Above that, 1000 rows come out and the drawing warns `repeat limited to 1000 rows: <node name>` (`repeat` when the node has no `name`).
- **Cap of 2000 rows in all (`formatVersion` 4).** Besides the 1000 of each `repeat`, a drawing instantiates at most 2000 `template` rows, summed over every `repeat` at every level; the runs that runs tables expand count too, at every level (a top-level runs table included). The rows past it are not drawn and the drawing warns once `repeats limited to 2000 rows in all: <node name>` (`engine.repeatTotalLimited`; the name is the first `repeat` that was cut, or the `text` node whose runs table was cut: `text` without a `name`). It is the same in the app, the Catalog, the viewer and the MCP.
- **`{ "$field": "$index" }`** inside the `template` is the **row index** (0, 1, …), in the `repeat` by `count` and in the one by `field`. It goes through the same shadowing as the columns and is **not a field of the type**: it does not need to be declared nor does it count as an unused field. In a `repeat` inside another, the innermost one applies. `$index` outside a `repeat`'s `template` is an error (`template.children[0].text.$field: $index only applies inside a repeat`).
- In a `repeat` by `count`, the rest of the `template` reads **fields of the type** (there are no columns); the library validator checks that each cited key is a field of the type.
- `count` and `$index` in a `formatVersion` lower than 4 are an error (`only allowed with formatVersion 4`, at the key's path).

**Repeat inside repeat (`formatVersion` 4).** The `template` of a `repeat` may hold another `repeat`: a list of groups, each with its own items (a payload of sections with options, a menu of sections, items and sub-items).

```json
{
  "type": "repeat",
  "field": "variations",
  "template": {
    "type": "frame",
    "layout": { "type": "row", "gap": 6 },
    "width": "hug",
    "height": "hug",
    "children": [
      {
        "type": "text",
        "text": { "$field": "section", "default": "" },
        "width": "hug",
        "height": "hug"
      },
      {
        "type": "repeat",
        "field": "options",
        "direction": "row",
        "gap": 4,
        "template": {
          "type": "frame",
          "layout": { "type": "row" },
          "width": "hug",
          "height": "hug",
          "children": [
            {
              "type": "text",
              "text": { "$field": "value", "default": "" },
              "width": "hug",
              "height": "hug"
            }
          ]
        }
      }
    ]
  }
}
```

- **Which table the inner `repeat` reads.** Its `field` is a `table` column of the **current row** (here `options`, a column of `variations`), else of an enclosing row (the innermost first), else a top-level `table` field of the type. An inner `repeat` by `count` is valid too. A `field` that names none of those, or a column or field that is not a `table`, is an error in the library validator (`library.repeatNotTable`).
- **Shadowing.** `$field`, `$has`, `$eq` and the other readers resolve the **innermost row first**, then the outer rows, then the fields of the type: a column of the inner table shadows a column of the same name in the outer one, and both shadow a field of the type. `$index` is the innermost `repeat`'s.
- **`$rows`.** `{ "$rows": "options" }` counts the rows of a `table` column of the current row (or of an enclosing one) as it does for a top-level field.
- **Depth.** At most 4 levels of `repeat` (the depth of a nested `table` column). The fifth is `repeat nests at most 4 levels`, at that `repeat`'s path. In a `formatVersion` lower than 4 a `repeat` inside a `repeat` stays an error (`repeat is not allowed inside a repeat`). Only `slot` stays refused inside a `repeat`, at any level.
- **`$join` and the runs table read the row's sub-table.** Inside a `repeat`'s `template`, at any level, the `field` of a `$join` and of a runs table (a `text` node's `runs` item) names a `table` column of the **current row**, else of an enclosing row (the innermost first), else a top-level `table` field of the type: each row reads its own sub-table (`"options"` joined as "S, M, L" per group, or one run per option of the group). The per-row expressions of the `$join` and the runs table read the node's own row first (its columns and `$index`), then the enclosing rows, then the type's fields, so an inner column shadows an outer one of the same name. The runs of runs tables count toward the cap (see "Cap of 2000 rows in all" above).
- **Sizing.** Each `repeat` is a frame underneath: an outer column that `hug`s the inner rows grows with them, and `hug`, `fill` and `distribute` work on the inner and the outer `repeat`.
- **A `component` node fed by a sub-table.** In the `template` of a `repeat`, the `values` of a `component` node may give a `table` field of the inner component `{ "$field": "<column>" }` with a `table` column of the current row (or of an outer row), besides a top-level `table` field: the inner component's own `repeat` draws those rows. The value passed is the sub-table as stored (an empty sub-table is an empty list).
- **A `component` node fed by an object.** The `values` of a `component` node may give an inner component's `object` field `{ "$field": "<object path>" }` (`variant`, or `filters.chips` for a nested one): the whole object is passed on. An `enum` inside an object can resolve an instance-swap `id`: `{ "$field": "variant.kind" }`.
- **Cap.** The rows drawn in all are capped (see "Cap of 2000 rows in all" above).

### Stroke: cap, join and sides (`formatVersion` 4)

In `formatVersion` 4 the `stroke` gains six keys (`cap`, `join` and `sides` accept an expression; `offset` accepts a literal or `$token`; `gap` is an object with `padding` by expression; `cornerRadius` takes the forms of the node's) and they only apply from 4 on: in a lower version the parser refuses with `<key path>: only allowed with formatVersion 4` (e.g. `template.children[0].stroke.cap: only allowed with formatVersion 4`).

| Key            | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cap`          | The stroke's end (where it starts and ends, at the ends of dashed lines and of the `sides` sides): `butt` (default), `round` or `square`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `join`         | The corner between two stroke segments: `miter` (default, sharp point), `round` or `bevel`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `sides`        | Non-empty list, without repetition, of `top`, `right`, `bottom` and `left`: only those sides are stroked. Absent, or with all four sides, it is the whole outline (with the corner radius). Only in `frame` and `rect`; in `ellipse` and `path` it is an error (`only valid in frame and rect (this is <type>)`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `offset`       | Distance of the stroke from the shape, in px greater than or equal to 0 (literal or number `{ "$token": … }`). Only in `frame`, `rect` and `ellipse`; in `path` and the others it is an error (`only valid in frame, rect and ellipse (this is <type>)`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `cornerRadius` | `formatVersion` 4 only; `frame` and `rect` only (on `ellipse`, `path` and the others: `<path>.stroke.cornerRadius: only valid in frame and rect (this is <type>)`; in `formatVersion` 1 to 3: `<path>.stroke.cornerRadius: only allowed with formatVersion 4`). The same forms as the node's `cornerRadius` (a number ≥ 0, a list of 4, a `$token` per item, an expression): the radius of each corner of the outline the stroke is drawn on (the shape grown by `offset`). It **replaces** "the node's radius + `offset`", and `align` is relative to it (`inside`: the outer edge has `r` and the inner edge `r − width`, at least 0). It applies to the whole outline, to `sides` and to `gap`; the fill, the clip and the shadows keep the node's radius. Scene: `Stroke.cornerRadius`. |
| `gap`          | The outline interrupted over a template node: `{ "node": "<name>", "padding"?: Expr<number> }` (`padding` defaults to 0). Only in `frame` and `rect`, and not valid together with `sides`. See below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

- `sides` can come from an expression that returns the list (a `$switch` with one list per case, for example).
- With a corner radius (the node's `cornerRadius` or `stroke.cornerRadius`) and partial sides, the stroke of a requested side runs along the side **and the arcs of its two corners**. Where both sides of a corner are requested (`["bottom", "left"]`), the arc keeps the full width; where the neighboring side is not requested, the band tapers to 0 at that side's tangent point, like a CSS border next to a 0-width border (the inner curve has radius `r − width` along the stroked side's normal and `r` along the other axis). `align` and `offset` move the band as before, and a tapered end has no `cap`. A corner with radius 0 stays a straight end with its `cap`. The model returns the band as polygons that the app, the viewer and the MCP PNG only fill, so the three match. With `dash` or `scale: false` the segments stay straight (see "Known limits").
- The requested sides have the **same** color, width, `align` and `dash`. A different color or width per side calls for **two nodes** (see "Known limits").
- The MCP server's raster (`get_marking_image`) respects `cap`, `join` and `sides`.
- **`offset`** draws the stroke over the outline of the shape **grown** by `offset` on each side, with the radius of each corner + `offset` (like CSS's `outline-offset`; `stroke.cornerRadius` replaces that radius); the `align` applies relative to that outline. With `sides`, the offset applies only to the requested sides. The root's enlarged clip counts `offset` + the stroke's extent (see "Root clipping"), so a child `rect` that fills the shape, with an `outside` stroke and `offset` 2, draws the Material 3 focus ring outside the box (3 wide, offset 2). A `rect` with radius 0 and `stroke: { "align": "inside", "width": 2, "offset": 2, "cornerRadius": 4 }` draws a ring with 4 px round on the outside and 2 px inside (the Link of `examples/libraries/drawing-fidelity/`). The scene carries the value in `Stroke.offset`.
- **`gap`** (`frame` and `rect`) interrupts the outline where the box of a template node crosses it: it is the outline cutout of the `OutlinedTextField`, which follows the measured width of the minimized label. The outline is the usual one (with the radius of each corner), but the side that the named node's box crosses stays **without stroke over the stretch it covers, plus the `padding` on each side**. The arrangement computes the stretch (in the scene, `Stroke.gaps`, with `side`, `from` and `to` in px along the side); the app and the MCP raster only draw.
  - The **first node with that name** in template order applies (a node's default name is its type). An invisible node, or one that crosses no side, opens no gap.
  - The gap stays only on the **straight part** of the side: corners with a radius are never cut. The box used is the **unrotated** one (`rotation` does not count).
  - Errors: `stroke.gap.node: node not found: <name>`, `stroke.gap.node cannot cite the node itself: <name>`, `stroke.gap.node cannot cite a node inside a repeat: <name>`, `stroke.gap cannot be used inside a repeat` (the gap only opens on a node outside a `repeat` that is not the node itself), `gap does not apply with sides`, `only valid in frame and rect (this is <type>)`, missing `node` (`required field`) and unknown key in `gap` (`unknown key: <key>`). In a version lower than 4: `only allowed with formatVersion 4`, at the key's path.
- **`dash` by expression** (`formatVersion` 4): `$switch`, `$if` or `$field` that return the list, and number `{ "$token": … }` in each item. A resolved value that is not a list of numbers greater than or equal to 0 gives the warning `invalid value in stroke.dash: <value>` and no dashing. The literal list of numbers remains valid in all versions; an expression or `$token` in a lower version is `only allowed with formatVersion 4`.

```json
{
  "type": "frame",
  "name": "divider",
  "height": 48,
  "stroke": { "color": "#CAC4D0", "width": 1, "sides": ["bottom"] }
}
```

The outline of an outlined text field, with the gap over the minimized label (the `label` node, which rises above the border):

```json
{
  "type": "frame",
  "name": "outline",
  "cornerRadius": 4,
  "stroke": { "color": "#79747E", "width": 1, "gap": { "node": "label", "padding": 4 } }
}
```

### Shadows: list and `spread` (`formatVersion` 4)

In `formatVersion` 4 the `shadow` accepts an object (as before) or a **list of 1 to 4 shadows**, and each shadow gains `spread`. The list in a version lower than 4 is an error (`only allowed with formatVersion 4`, at the path of `shadow`); so is `spread` (at its path). An empty list or one with more than 4 items: `shadow: expected 1 to 4 shadows`. Each item of the list is an object with the same keys as a single shadow.

- The **first in the list stays on top**, as in CSS's `box-shadow`; the others come underneath, in order.
- **`spread`** (px, literal or number `{ "$token": … }`; negative is valid) grows the shadow's shape by `spread` on each side (or shrinks it, if negative), with the radii + `spread` (a straight corner stays straight), as in CSS. The `blur` blurs the already grown outline.
- **An expression in the numbers** (`formatVersion` 4): `x`, `y`, `blur` and `spread` also accept an expression that gives a number (`$switch`, `$if`, `$field`, the math, `$var`), in a single shadow and in each item of a list (`"blur": { "$switch": "size", "cases": { "s": 4, "m": 8, "l": 16 } }`). A negative `blur` or a value that is not a number draws the default (0), with the warning `invalid value in shadow.<key>: <value>`. In a version lower than 4 an expression in `x`, `y` or `blur` is `only allowed with formatVersion 4`, at its path.
- The list and the `spread` apply to `frame`, `rect` and `ellipse`, in the app, in the viewer and in the MCP raster. In other node types the `spread` is ignored, and a list on a type that is not `frame`, `rect` or `ellipse` draws only the first outer shadow (and every inner one, on `path` and `icon`) (see "Known limits").
- The root's clip counts the `spread` and all the outer shadows (see "Root clipping"). The scene carries the shadows in `effects`, each with `spread`.
- **`inner`** (literal `true` or `false`, default `false`; not an expression) draws the shadow **inside** the shape, like CSS's `inset`. It is valid only on `frame`, `rect`, `ellipse`, `path` and `icon`: on any other node type (`text`, `image`) it is the error `shadow.inner: only valid on frame, rect, ellipse, path and icon` (at the key's path); a value that is not a boolean is `expected true or false`; in a version lower than 4 it is `only allowed with formatVersion 4`. It can be on a single shadow or on any item of a list, mixed with outer ones, and the limit of 4 counts both.
  - The shadow is clipped by the shape's outline (the radii, the ellipse and the radius per corner included) and drawn **above the fill and below the stroke and the children**; among inner shadows the first of the list is on top.
  - `x` and `y` move the shadow, `blur` blurs it and `spread` makes it thicker: the hole shrinks by `spread` on each side (the radii shrink with it), as in CSS `inset`. A negative `spread` makes the hole larger, so less of the shape is shaded.
  - **On a `path` and an `icon`** the shadow follows the glyphs: on a `path`, the path with its `fillRule`; on an `icon`, the union of its paths (each with its own fill rule), inside the icon's `clip`, so it lies over each glyph and never over the holes or the gaps between them. It is above the fill and below the stroke, `spread` is ignored (as it is for the outer shadow), and a list on a `path` or `icon` draws the first outer shadow and every inner one (the limit of 4 counts both). An `ellipse` with `sweepAngle` is drawn as a `path`, so it has the inner shadow too, with no `spread`.
  - It does not enlarge the root's clip or a frame's enlarged clip. The scene carries it in `effects` with `inner: true`.
  - It draws in the app, in the viewer and in the MCP's PNG, within the parity tolerance of the blur (the same as the outer shadow's).

```json
{
  "type": "frame",
  "name": "card",
  "cornerRadius": 12,
  "shadow": [
    { "color": "#0000004D", "y": 1, "blur": 3 },
    { "color": "#00000026", "y": 4, "blur": 8, "spread": 3 }
  ]
}
```

### Screen pixels: `screen` and `stroke.scale` (`formatVersion` 4)

`screen` is a key **of the file root** (not of a node): `"screen": { "anchor": "top-left" }`. With it, the template is drawn at the component's `size` in **screen pixels**, at any zoom (it does not scale with the image or the zoom), anchored at the `anchor` point of the marking's rectangle. The marking stays in image pixels; only the drawing has a fixed size on screen, like the comment pins.

- `anchor`: `center` (default), `top-left`, `top`, `top-right`, `left`, `right`, `bottom-left`, `bottom` or `bottom-right`. The point of the drawing and the point of the rectangle with the same name coincide (in `center`, the centers).
- The drawing may extend beyond the marking's rectangle; for that reason the "does not fit" pending item is not generated for a component with `screen`.
- The size of the drawing is always the `size` (the marking's rectangle only says **where**); `sizing`, `minSize` and resizing the marking do not change the size of the drawing.
- Limit: the drawing in screen pixels is not a layout node; the children of a `slot` stay in their own rectangles and are not arranged inside it.
- `screen` with an unknown key or an `anchor` outside the set is an error with a path (`screen.anchor: expected one of: …`). In a version lower than 4: `screen: only allowed with formatVersion 4`. On a child node, `screen` is an unknown key.

`stroke.scale` (boolean literal, `formatVersion` 4): `true` (default) scales the stroke width with the zoom, like the rest of the drawing; `false` keeps the width in **screen pixels**, at any zoom (a stroke of 2 is 2 pixels at 50% and at 400%). In a lower version: `…stroke.scale: only allowed with formatVersion 4`.

### Rotation: `rotation` (`formatVersion` 4)

`rotation` (number in degrees, **clockwise**, accepts an expression) rotates the node around **the center of its box**. It applies to any node (`frame`, `rect`, `ellipse`, `text`, `path`, `icon`, `image`, `slot` and `repeat`), except the template root (`template.rotation: does not apply at the root`).

- **It is drawing only**, like CSS's `transform`: it does not change the layout, the measurement, the `hug`, the `fill`, the "does not fit" warnings or the node's box in the arrangement. Arrange and `hug` give the same result with and without `rotation`; the box that the marking and the anchors see is the unrotated one.
- **The children of a rotated frame rotate along**, and the frame's `clip` rotates with it (the root's clip does not rotate, because the root has no `rotation`). In a `repeat`, the `rotation` rotates the whole frame of the rows.
- **No value or 0 does not rotate**: an empty field is 0 and the drawing is the same as before, without `rotation`. Negative values and values above 360 are valid. An operand that is not a number makes the value not exist (see "Calculations and comparisons").
- **The same rotation in the app, in the viewer and in the MCP PNG.** A 40 × 10 `rect` with `rotation` 90 draws a vertical 10 × 40 bar centered on the same point. The hover and the clickable area follow the rotated shape.
- **Slot:** the content that the instance puts in a `slot` inside a rotated node is positioned by the unrotated box and **does not rotate** with the node.
- In a `formatVersion` lower than 4 the key is an error (`only allowed with formatVersion 4`).

The hands and handles of dials (which previously called for a table of positions) come from `rotation` or from `$sin` and `$cos` (see "Calculations and comparisons"); the center of the rotation is the center of the box, so to rotate around another point use a larger frame, with the drawing offset inside it.

### Scale: `scale` (`formatVersion` 4)

`scale` (number greater than or equal to 0, accepts an expression and a number `$token`) scales the drawing uniformly around **the center of the node's box**, like `rotation`. It applies to any node, **the template root included**.

- **It is drawing only**: it does not change the layout, the measurement, the `hug`, the `fill`, `fit_marking`, the "does not fit" warnings, the node's box in the arrangement or the box that the marking and the anchors see. A pressed button that draws at `scale` 0.96 keeps the same box.
- **It composes with `rotation`** in the node's transform; the order does not matter.
- **The children of a scaled frame scale along**, with the stroke, the shadow and the frame's `clip`. On the root, the root's clip and the enlarged clip (stroke and shadow outside the box) scale with it.
- **Slot:** the content that the instance puts in a `slot` inside a scaled node is positioned by the unscaled box and **does not scale** (as with `rotation`).
- **It reaches the drawing of a `component` node.** An embedded component inside a scaled node scales with it, and an inner `scale` composes (multiplies) with the outer one. A `scale` on the outer root (a pressed state) reaches an embedded Badge, Flag or Spinner without copies, and an inner `let k` needs no rewriting.
- **No value or 1 does not scale**; 0 draws nothing. A negative literal is `expected a number greater than or equal to 0`. A value that comes from an expression and is invalid (negative or not a number) warns `invalid value in scale: <value>` and draws at scale 1.
- **The same scale in the app, in the viewer and in the MCP PNG.** The hover and the clickable area follow the scaled drawing.
- In a `formatVersion` lower than 4 the key is an error (`only allowed with formatVersion 4`).

### Filter: `filter` (`formatVersion` 4)

`filter` is an object that applies an effect to the node's whole subtree. It applies to any node, **the template root included**. Its only key is `grayscale`: a number from 0 (no change) to 1 (fully gray), literal, expression or number `$token`, with the amount and the matrix of CSS's `grayscale()`. A value out of the range is clamped; a value that is not a number warns `invalid value in filter.grayscale: <value>` and draws 0. Any other key inside `filter` is `unknown key: <key>`.

```json
{
  "type": "frame",
  "filter": { "grayscale": { "$if": { "$field": "disabled" }, "then": 1, "else": 0 } }
}
```

- **It is drawing only**, like `scale`: layout, measurement and boxes do not change.
- **It turns gray** the solid fills, the gradient stops, the stroke, the shadow colors, the text color, the color and the chip background of the rich-text runs and the icon paths. The alpha does not change. Nested filters compose (`1 - (1 - a)(1 - b)`).
- **An image** carries the amount: the app applies the same matrix to that image alone (an embedded image used as the fill of an `ellipse` or `path` too: its pixels are turned gray before they become the pattern). The MCP PNG applies the amount to a package image's pixels; a remote image has no pixels there and stays the placeholder, which ignores the amount. An image loaded without CORS draws in color (see "Known limits"). The gray image is cached at its box size and the device pixel ratio, so at a high zoom it looks softer than the same image in color.
- **A `slot`** inside a filtered node is not filtered: the content that the instance places there is not part of the drawing of the component, like the slot content of a scaled node (see "Known limits").
- **It reaches the drawing of a `component` node:** `filter.grayscale` on an ancestor, or on the `component` node itself, turns the embedded drawing gray too.
- **The same filter in the app, in the viewer and in the MCP PNG.**
- In a `formatVersion` lower than 4 the key is an error (`only allowed with formatVersion 4`).

### Above the child markings: `overlay` (`formatVersion` 4)

`"overlay": true` draws the node (and its subtree) **above the child markings** of the same container, in a second pass. Use it for what must sit over the content a slot receives, such as a scrollbar over a list.

- **A literal boolean, on any node except the root.** An expression is not accepted. Errors: `not valid on the root` on the root, `expected true or false` for a non-boolean and `only allowed with formatVersion 4` in versions 1 to 3.
- **Drawing order only.** The node keeps its place in the layout, the measurement, the `hug`, the anchors, `stroke.gap`, the slots and the warnings. Conditional display stays with `visible`.
- **The pass.** The overlay nodes of a drawing are drawn after every drawing of the same space (the container's, or the canvas's); among themselves they follow the drawing order (each root's tree whole, in array order, a parent's before a child's). A floating marking draws its overlay in the floating layer's own second pass. A drawing without overlay nodes mounts the same groups as before. On a `slot` node it has no effect: the slot's children are other markings, with their own drawings.
- **What an overlay node keeps** from its ancestors: the transform (rotation and scale included), the clip, the opacity and the grayscale filter. It does **not** keep their own paint (fills, stroke and shadows), which stays in the first pass.
- **A click still selects by geometry:** clicking the scrollbar over a child selects the child.
- **Where it is drawn:** the MCP PNG (`render_marking`, `render_container`, `get_marking_image` of a container without a file), the app's canvas, the Catalog and the example images (a lone drawing paints its overlay last, in the same group) and the viewer (the instances in order, then the overlays, each with its instance's clip): all draw the scrollbar above the child. In the app and the viewer the overlay does not take clicks: a click on it goes to what is below, as for the rest of the drawing.
- A project with no `overlay` draws the same PNG as before.

```json
{
  "type": "rect",
  "name": "scrollbar",
  "overlay": true,
  "width": 4,
  "height": 80,
  "fill": "#6B7280",
  "anchors": { "right": 0, "top": 0 }
}
```

### Links: `action` (`formatVersion` 4)

`"action": { "open": <text expression> }` makes the node a **link**: the address in `open` opens when the person clicks the node on the app canvas or in the viewer. Use it for a row that points at a web page or at another marking (the notes library's Links rows).

- **A common key, with only `open`.** It applies to every node except `repeat` (the rows of a `repeat` take it in their `template`), the root included. Any other key in `action` is `unknown key: <key>`; `open` is required (`required field`), and `action` that is not an object is `expected an object with `open``. `open` is a text expression (`$field`, `$concat`, a literal).
- **The address.** It is live when it is an absolute `http://` or `https://` address (an external link) or a `mapping://<project>/<kind>/<code>` reference. An **empty** value (or one that is blank after trimming) is no link and no warning. The address is **trimmed** first, and the link opens the trimmed address (`" https://example.com "` opens `https://example.com`). Any **other** text (`example.com`, `javascript:…`, `#anchor`) is no link, with the engine warning `invalid value in action.open: <value>`. A **literal** `open` that is not empty and not a live address is a validation error, at `…action.open` (`not a link: expected an absolute http(s):// address or mapping://`).
- **The instance lists its link boxes.** `instantiate` gives `links`: `{ box, href }` in the root's space and in component units, in tree order. A `repeat` gives one per row, a hidden node (`visible` false, or under a hidden parent) gives none, and the geometry is shared by every surface. The scene node carries the address as `href`; drawing, layout, measurement, `hug` and `$lines` ignore it.
- **What opens it.** The app canvas, only on the **selected** marking: the pointer cursor shows over the link and a click without a drag opens it (an external link in a new tab, a `mapping://` reference by selecting the item; a reference to another project, or to nothing, shows a toast). The viewer calls `ViewerOptions.onLink(href)`. The MCP draws as before: `render_marking`, `render_container` and the other PNGs ignore the key, `get_component` shows it and `validate_library` validates it.
- **In a `formatVersion` lower than 4** the key is `only allowed with formatVersion 4`, at `…action`. An app or MCP from before this stage refuses the file with `unknown key: action` (documented).

```json
{
  "type": "frame",
  "name": "link row",
  "action": { "open": { "$field": "url" } },
  "layout": { "type": "row", "gap": 6 },
  "children": [{ "type": "text", "text": { "$field": "label" } }]
}
```

### Backdrop blur: `backdropBlur` (`formatVersion` 4)

`backdropBlur` (number greater than or equal to 0, literal, expression or number `$token`) blurs what is drawn **under** a `frame` or a `rect`, like CSS `backdrop-filter: blur(<n>px)` (`<n>` is the standard deviation, in component units: it scales with the density and the zoom). Use it for a translucent bar over scrolling content.

- **Where it is valid:** `frame` and `rect`, in `formatVersion` 4. On another node type it is `unknown key: backdropBlur`, in a lower version `only allowed with formatVersion 4`, and a negative literal `expected a number greater than or equal to 0`. A value from an expression that is invalid (negative or not a number) warns `invalid value in backdropBlur: <value>` and draws 0.
- **The blur is clipped to the node's shape** (the radius of each corner included) and drawn **before the node's fill**, so a translucent fill tints the blur.
- **What it blurs.** In the app and the viewer: the component drawings already drawn below it in the same canvas layer; the container's image is in another layer and is **not** blurred. In the MCP PNG: everything painted below it, the image included (see "Known limits"). With `overlay: true` the bar blurs the child markings under it.
- **Without `ctx.filter`** (the viewer in Safari, for example) the node draws without the blur and the drawing warns `backdrop-blur-unsupported`.
- **It is drawing only:** the layout, the measurement, the anchors and the clips do not change.

```json
{
  "type": "rect",
  "name": "bar",
  "overlay": true,
  "backdropBlur": 16,
  "width": 200,
  "height": 56,
  "fill": "#FFFFFFB3",
  "anchors": { "left": 0, "right": 0, "top": 0 }
}
```

### Blend: `blendMode` (`formatVersion` 4)

`blendMode` mixes the colors a node paints with what is already painted under it, like CSS `mix-blend-mode`. Use it for a `multiply` shadow or a `screen` highlight that a design tool exports.

- **Values.** `normal` (the default), `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`, `saturation`, `color` and `luminosity`. It takes a literal or an expression, like `opacity`. A literal outside the set is `expected one of: normal, multiply, …` at the key's path; an expression that gives another value warns `invalid value in blendMode: <value>` and draws `normal`.
- **Where it is valid.** Every node, the template root included, in `formatVersion` 4 (in a lower version `only allowed with formatVersion 4`). On a `repeat` the generated frame inherits it, as with `filter`; on a `component` node it reaches the inner drawing (an inner root with its own non-`normal` mode keeps it); on a `slot` it applies to the slot's own drawing (the `fallback` included), while the child markings are drawings of their own and keep their own mode.
- **The backdrop: drawings only.** A node mixes with the **component drawings of the same space** already painted under it, in drawing order: the earlier nodes of its own drawing, the drawings of the materialized markings below it, the child markings drawn before it and, for an `overlay` node, everything drawn before the second pass. It never mixes with the container's image or background color, the observation markings, the arrows or the selection chrome, and a floating marking mixes only with the drawings of the floating layer. Over a transparent backdrop the result is the normal paint, so a `multiply` straight over a photo looks like `normal`: to mix with a background, the library draws that background.
- **Pass-through.** The mode belongs to the node, and each shape of its subtree blends **on its own** with what is under it: fills, stroke, shadows, text, run chips, icons and images. The mode of a shape is the one of its nearest node, itself or an ancestor, whose mode is not `normal`: an inner `normal` inherits the outer mode and an inner non-`normal` mode replaces it for its subtree. On a leaf node (`rect`, `ellipse`, `path`, `icon`, `image`, `text`) the result is the CSS one. On a frame with children each child also blends over the frame's own fill, unlike CSS, which isolates the element ("Known limits").
- **Interactions.**
  - `opacity` multiplies as before and is the source alpha of the blend formula: `Cs' = (1 − αb)·Cs + αb·B(Cb, Cs)`, then source-over with `αs`.
  - `filter.grayscale` grays the colors before the blend.
  - `clip` cuts as usual.
  - `overlay`: an `overlay` node keeps the mode of its ancestors (the mode is not paint) and its own.
  - `backdropBlur`: the blurred copy is drawn normally and the node's fills then blend over it.
  - `rotation` and `scale` do not change anything.
- **It is drawn the same in the app, the viewer, the Catalog and the MCP PNG** (`render_marking`, `render_container` and `get_marking_image`). The MCP has no canvas: it paints all the drawings of a render call on a transparent layer of its own (the 16 blend functions are the W3C Compositing Level 1 ones, in 8-bit sRGB like canvas 2D) and only then composes that layer over the container's image or background color, so a node never mixes with the image, as in the app. A render with no `blendMode` paints exactly as before.
- **It is drawing only.** The layout, the measurement, `hug`, the anchors, the warnings, the hover and the click (by geometry) do not change.
- **An older app or MCP** refuses the key with `unknown key: blendMode` at its path and never draws it wrongly; update the MCP before opening a library that uses it.

```json
{
  "type": "rect",
  "name": "shadow",
  "blendMode": "multiply",
  "width": 120,
  "height": 24,
  "fill": "#00000040"
}
```

### Gradients

A `fill` accepts three gradient types, literally or as the result of `$switch`/`$if`. The stroke has no gradient (it keeps a color).

| Type      | Keys                          | Notes                                                                                                                                                                                                                                               |
| --------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `linear`  | `angle` (required), `stops`   | 0° goes from left to right and 90° from top to bottom.                                                                                                                                                                                              |
| `radial`  | `center?`, `radius?`, `stops` | Always a circle. `center` is two numbers from 0 to 1, fractions of the node's box (default `[0.5, 0.5]`). `radius` is in px, a number greater than 0 (default: half the smaller side of the box). Beyond the last stop the last color continues.    |
| `angular` | `center?`, `angle?`, `stops`  | A sweep around `center` (same rule as `radial`). It starts at `angle` degrees (default 0), with the format's linear convention: 0° points right and the angle grows **clockwise**. The offsets cover the full turn; the seam is at the start angle. |

`stops` follow one rule in all three: at least 2, each `{ offset, color }` with `offset` from 0 to 1, and `color` accepts an expression (`$token`, `$field`, …).

```json
{ "type": "linear", "angle": 90, "stops": [{ "offset": 0, "color": "#fff" }, { "offset": 1, "color": "#000" }] }
{ "type": "radial", "center": [0.3, 0.3], "radius": 40, "stops": [{ "offset": 0, "color": "#fff" }, { "offset": 1, "color": { "$token": "primary" } }] }
{ "type": "angular", "angle": -90, "stops": [{ "offset": 0, "color": "#f00" }, { "offset": 0.5, "color": "#0f0" }, { "offset": 1, "color": "#f00" }] }
```

The app draws `radial` with Konva's radial fill and `angular` with the canvas `createConicGradient`; without it, an `angular` gradient falls back to the first stop's color and the drawing warning `angular-gradient-unsupported`. Likewise, without `ctx.filter` a node with `backdropBlur` draws without the blur and the drawing warns `backdrop-blur-unsupported`. The MCP raster (`render_marking`, `render_container`, `get_marking_image`) paints the three types per pixel (non-premultiplied sRGB, like canvas 2D); a stroke or a text there still use the gradient's first color. In a `formatVersion` 1 to 3, a gradient that is not `linear` is `only allowed with formatVersion 4`.

### Root clipping

The template root (and an inner frame with `clip: true`) clips the children to the instance's box. In **all** versions, the clip also includes the extent of the stroke and shadow of the frame itself and of the children that go past the box **only** through stroke or shadow:

- an `outside` stroke is included whole and a `center` one by half (the `inside` already fits in the box); with `stroke.offset` (`formatVersion` 4) the offset is also included, per side of `sides` when there is one (an `inside` stroke offset by 2 sticks out 2 from the box);
- an inner shadow (`inner: true`) is **not** included: it stays inside the shape;
- a shadow is included with its reach (the `blur` plus the `spread`, in `formatVersion` 4) and the displacement (`x`, `y`), per side; with a list of shadows, **the one that reaches farthest** applies, of all the outer shadows, not just the first.

The **content** (shapes and text) is still clipped to the instance's rectangle. In the scene, the enlarged clip is `FrameNode.clipBox`, a local rectangle present only when larger than the box. The ring of an `outside` stroke at the root, which used to vanish, now shows up.

### Clip path on a frame: `clipPath` (`formatVersion` 4)

`clip` cuts the children to the frame's rectangle. `clipPath` cuts them to an **arbitrary vector shape**, like the `clip` of an icon in an icons file of `formatVersion` 4: a card silhouette, a cut-out avatar, a shaped hero image. It is the way to bring a design tool's mask over a group: the mask's shape becomes the frame's `clipPath`, and the mask layer is not drawn.

```json
{
  "type": "frame",
  "width": 120,
  "height": 80,
  "fill": "#E0E0E0",
  "clipPath": {
    "d": "M0 0H100V70L90 80H0Z M30 30H70V50H30Z",
    "viewBox": [100, 80],
    "fillRule": "evenodd"
  },
  "children": [{ "type": "rect", "width": "fill", "height": "fill", "fill": "#1E88E5" }]
}
```

- **Shape.** `{ "d": …, "viewBox": [w, h], "fillRule"?, "mirror"? }`. `d` and `viewBox` are required. `d` is SVG path data or a text expression, the same as `path.d` (`$field`, `$switch`, `$if`, `$concat`); empty data (a literal `""` included, or an expression with no value) clips everything, so every child is hidden. `viewBox` is a literal pair of positive numbers. `fillRule` is a literal, `nonzero` (default) or `evenodd`: with `evenodd` a subpath inside another is a hole.
- **Where it is valid.** On any `frame`, the template root included. On a `repeat` (its generated frame does not inherit it) and on any other node type it is `unknown key: clipPath`. In a version lower than 4 it is `only allowed with formatVersion 4`, at the key's path.
- **Scale.** `d` is in `viewBox` units and is scaled on each axis to the frame's box (`width / viewBox width` and `height / viewBox height`), like the `path` node. A different proportion stretches the shape, with **no** warning: the clip of a resizable component follows its box. Draw the silhouette at the component's `size`.
- **What it clips: the children only.** The path clips everything the frame draws as children: shapes, text, images, icons, inner frames and `component` nodes. The frame's own `fill`, `stroke`, shadows and `backdropBlur` are drawn whole, outside the path (a frame with no fill and no stroke has no shape of its own to cast its shadow, so, as without `clipPath`, the first child carries it and the path clips it with that child); a silhouette-shaped background is a child `rect` or `path`.
- **With `clip`.** When the frame's `clip` is true (the default at the root), the children are clipped by the box (as in "Root clipping") **and** by the path: the intersection. With `clip: false`, only the path clips them.
- **Transforms and direction.** The path lives in the frame's local space, so the frame's `rotation` and `scale` turn and scale the clip with it; a child's own `rotation` does not move it. `mirror` (a boolean or an expression, default `false`) flips the path horizontally inside the box when the frame's effective direction is `rtl`, as on the `path` node; in `ltr` it changes nothing, and `direction` on the frame sets the direction its `mirror` reads. A child with `overlay` keeps the clip of its ancestors. A frame with `screen` draws its path clip the same way.
- **Drawing only.** The frame's box, its layout, the measurement, `hug`, the anchors, the fit warnings and the hit area do not change.
- **A slot's child marking is not cut by the path.** The path clips the component's own drawing; a child marking drawn in a `slot` inside the frame keeps the clip of its slot and of the rounded corners of its ancestor frames (see "Known limits"). The template content of the frame, the slot's `fallback` included, is clipped.
- **Where it is drawn.** The app's canvas, the viewer and the Catalog draw it through the shared renderer (`renderScene`), and the MCP PNG (`render_marking`, `render_container`) through the coverage mask of the flattened path under its fill rule, inside the box clip when `clip` is true, rotated frames included. The frame's own fill, stroke and shadow, and a slot's child marking, are drawn whole in all of them.

## Units and density

Every number in the component file is in **component units**: `size`, `minSize`, `width`/`height` of the nodes,
`gap`, `padding`, `font.size`, anchors, radii, strokes, shadows and offsets. One unit is 1 dp on Android, 1 pt
on iOS and 1 CSS px at 1x; **write the component in logical units, never in pixels of a capture** (do not multiply
by 2 or 3).

What says how many image pixels one unit is worth is the **container**: `containers[].density` (from 0.5 to 8; default 1;
see [`FORMAT.md`](FORMAT.md), "Fields of v19"). In a 3x capture of a 360 dp phone, the density is 3: a `button`
with `size` 58 × 40 and `minSize` 58 × 40 takes up 174 × 120 px, and the 14-unit label comes out at 42 px. The marking's `rect`
stays in image pixels (`rect` = units × `density`).

- **What scales:** everything drawn in the component's space. The engine instantiates the component in the box **in
  units** (`rect` ÷ density) and the scene root carries `translate(rect.x, rect.y) · scale(density)`; text is measured
  in units (the measurement does not depend on the density) and drawn scaled.
- **What does not scale:** what is already in screen pixels. A component with `screen` measures `size` in screen pixels and
  `stroke.scale: false` keeps the width in output pixels; both ignore the density, as they ignore the zoom.
- **Marking sizes:** a materialized marking's size is laid out in units and written in pixels after every operation (`density` of the container × units); `minSize` is worth `minSize` × density (rounded up) as the marking's minimum size; the
  new instance is born at `size` × density; Arrange and fit-to-content measure in units and write in pixels.
  When the geometry moves the marking to another space (drag, `create_marking` or `update_marking` over a container,
  Floating), it keeps its size **in units**: the `rect` is scaled by the density × scale of the new space over the old one, so a Text
  dropped into a density-2 container is drawn twice as big in pixels, with no overflow before Arrange.
- **Warnings:** the `missing` of `component-overflow` is in **image pixels** (the shortfall in units × density), because
  it is the `rect` that gets adjusted. The library check (`validate_library`) is in units and does not change.

## Sizing

There are three different questions: **how big the instance is** (the root), **how big each node inside the template is** and **how the children of a component with a slot are arranged**.

### The instance: `size`, `minSize` and `sizing`

- `size` is the **initial** size of the instance, in px, and applies when the instance **has a rectangle** (a marking in the editor, a `*.screen.json`): the marking's rectangle rules and the template adapts to it.
- `minSize` is the floor. No computed size falls below it (neither the divided `fill` nor the `hug`), except where the space its parent passes is smaller: the space wins (see "The space in order" under "Continuous layout", below).
- `sizing` applies when the instance arrives **without a rectangle**, that is, in a screen coming from an external JSON (source, see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Sources") or arranged by `layoutScreen`, and **by action** on a marking (see "Fit to content", below). A **materialized** marking (a type with a `component`) is the exception: its rectangle follows its content and its parent after every operation (see "Continuous layout", below). Each axis is:
  - **px**: fixed size;
  - **`"fill"`**: takes up the space the parent gives on that axis. In a **materialized** marking in a slot it takes the slot's share (see "`fill` in a slot" under "Continuous layout", below);
  - **`"fill-max"`** (`formatVersion` 5): the whole space the parent passes on that axis, never a share; in a `row`/`column` without `wrap` it takes what is left after the earlier children and the `gap`s, in children order. Everywhere else it equals `fill` (see "A template node: `width` and `height`"). In a screen without geometry (`layoutScreen`) a `row` or `column` root child follows the same rule; the Arrange of a materialized marking reads it too (see "The space in order");
  - **`"hug"`**: the size of the content (the measured template and, in a component with a slot, the children already arranged);
  - **`"min-content"`** and **`"max-content"`** (`formatVersion` 4): the content measured **without the parent's space limit**. In `sizing.width`, `max-content` is the size without wrapping (the `maxWidth` limit of the fit measurement does not apply) and `min-content` is the largest unbreakable piece (the widest word); in `sizing.height` both are worth `hug`. An axis measured this way counts as "follows the content", like `hug`. See "Intrinsic size" below;
  - **missing axis** (or missing `sizing`): the px of `size` on that axis;
  - **expression** (`formatVersion` 4): `$switch` by style, `$if` by a field… evaluated with the instance's values, which gives px (≥ 0), `"fill"` or `"hug"`; a number `{ "$token": … }` is also valid in `sizing.width` and `sizing.height` (resolved with the table of the drawing mode, so a token that changes by mode changes the size). A value that is none of those (or an expression with no value) falls back to that axis's `size` with the warning `invalid value in sizing.height: <value>`. `$size` and `$lines` are not valid in `sizing` (the `sizing` is evaluated before measuring): they are a validation error (`sizing.height: $size is not valid in sizing`).
  - **`$anchor.*` and `$direction` in `sizing`** (`formatVersion` 4): an expression in `sizing` reads the five `$anchor.*` pseudo-fields and the `{ "$direction": … }` condition like the template does, with the same values the instance draws with: `fitComponentSize` (the creation and `fit_marking`), Arrange and `layoutScreen` pass the marking's anchor and the reading direction. Without an anchor the five are empty (the `$switch` takes its `default`); without a direction it is `ltr`. See "The `$anchor.*` pseudo-fields" and "Reading direction".

```json
"size": { "width": 360, "height": 200 },
"minSize": { "width": 160, "height": 96 },
"sizing": { "width": "fill", "height": "hug" }
```

The Material 3 card takes up the width of the column it is in and has the height of what it carries. A button `{ "width": "hug", "height": 40 }` has the width of the label and a height of 40.

```json
"sizing": {
  "width": "fill",
  "height": { "$switch": "style", "cases": { "small": 64, "medium": 112, "large": 152 } }
}
```

The Material 3 top bar measures 64, 112 or 152 depending on the style: in a screen without geometry, in the catalog playground and in the **Arrange** of a component with a slot, the axis is worth what the expression gives (a literal px `sizing` still applies only in a screen without geometry). The same evaluated `sizing` tells the drawing check what the component's **fitted size** is (see "Engine warnings").

**Fit to content.** The evaluated `sizing` is also what the marking's fit follows, and it only runs by **action** (never on load, when applying a proposal or when editing a value):

- the **new** instance is born at the measured size (without a `rect`, in the app and in the MCP's `create_marking`), with the given values and the `preview` (all of it in the app; in the MCP's `create_marking`, only the required fields without a `default`); whoever gives the `rect` (the agent that reads the image, the drag) still rules, and a component with a slot is born at `size`;
- the MCP's **`fit_marking`** op (in the batch, in the preview and in a proposal) on a **slotless** component marking with a fittable axis takes each axis to the measured size: `"hug"` (or the expression that gives `hug`) measures the content on the other, current axis, rounded up to an integer; an expression that gives px is worth the px; both between the `minSize` and the root's `minWidth`/`maxWidth`/`minHeight`/`maxHeight` (resizing by hand is not limited by them), never below a marking's minimum, and never beyond the image. The top-left corner stays; `fill`, the missing axis (the px of `size` do not come back) and the axis that the parent's `align: "stretch"` stretches do not change. Locked geometry fails (`locked`) and so does a component without a fittable axis (`not-fittable`). A component **with** a slot and children stays on `arrange_marking`, which already fits its `hug` after arranging the children. Undo is a single entry.
- **The fit checks the drawing.** After measuring, when an axis is `hug`, the fit instantiates the component at the size it found (with the same options) and, if the drawing still reports a text or content that does not fit, grows each `hug` axis by what is missing (rounded up to an integer) and checks again, up to 3 times, never past the root's `maxWidth`/`maxHeight` nor the space to the edge of the image. The measure and the drawing can disagree by a fraction of a unit (a line measures a little wider once it gets a width limit), so the marking never gets "does not fit" (`component-overflow`) from the fit itself, at any scale or density. An axis that is not `hug` (px by expression, kept) does not change; if the growth cannot remove the shortfall (the image edge or the root's `max` stops it), the measured size stays. `hug` is rounded **up**, never down.

**Continuous layout (materialized markings).** The rectangle of a materialized marking is not stored by hand: after every operation that changes a value, a child, the parent or slot, the library, or the container's size or density, the app (the store hook), the MCP batch and the previews (the Proposed view, `render_container`, `render_marking`) lay out the affected trees with `layoutAfterOperation` (`src/model/materializedLayout.ts`). Editing a label's text therefore widens the label, its parent box and the siblings that follow it, in the same undo entry as the edit; `plan_changes`, `propose_changes` and the proposal's `changes` carry the laid-out rectangles, so no `arrange_marking`/`fit_marking` is needed to follow a text. A result equal to the project before the layout adds no history entry. The model operations themselves never lay out: they keep working on stored rectangles, and the layout runs after them (a gesture's final operation settles after the layout, so a `fill` marking that is moved takes its new width before the containment is decided). Load, undo, redo and reload do not run it.

**The space in order (materialized markings, the rule of #5491).** The slot of a laid-out parent passes each child a space, and the child never takes more on that axis. In a `row` or `column` without `wrap`, the children are measured in children (array) order: each unweighted child gets what is left of the content after the earlier unweighted ones and the `gap`s up to it (`reverse` changes the placement, not this order), and the weighted children (a marking or root `weight`, or a `fill` main axis) are set aside and share what is left after all of them. On the cross axis the space is the content; with `wrap` each child gets the whole line. A px child takes `min(px, space)`, a `hug` child is measured within the space (a `hug` text wraps at it), and the floors (`minSize`, `minWidth`/`minHeight`) yield to it down to one image pixel; weighted children keep their floors and caps between themselves. Two fixed 136-wide children in a `row` 200 wide with `gap` 8 are 136 and 56. A `hug` parent is the exception: its children are its content, so they are limited by the space the parent itself was passed, not by its current box. A scrolling axis (`layout.scroll`) and an `itemSize` slot pass no limit on that axis, and a `grid` or a `none` slot keep what they do today. A child the space ran out before is left one image pixel with the warning `no space left for <child>`, which never blocks. A `fill-max` main axis (a `row`/`column` slot) takes **the whole space left in order**, never a share: before a sibling it takes all of it and the sibling is left that one pixel; after a fixed sibling it takes the rest; a `hug` slot counts it by its content; in a `grid` cell and a plain `none` slot it equals `fill`; Fit and `fit_marking` leave the axis alone. A root `hug` marking in a container takes at most the room to the container's edge. Opening a project lays nothing out: a marking whose laid-out size now differs is listed as **Size differs from its materialization** until Fit.

**`fill` in a slot (materialized markings).** A materialized child whose `sizing` axis is `fill` takes what its parent's slot gives it, as the same node does in a template (the table of "A template node: `width` and `height`"):

- **`row`/`column` cross axis** (the width in a column, the height in a row): the slot's content, that is the slot box minus the padding, at the start of the content whatever the slot's `align` (`start`, `center` or `end`), like Compose's `fillMaxWidth()` in a `Column` and CSS's `width: 100%`. With `wrap` it takes its line's extent, as `align: stretch` does.
- **`row`/`column` main axis**: without a root `weight`, a `fill` axis counts as a weight of 1 and shares the free space like a weighted child (see "The root `weight` and the slot's Arrange"); it does not keep whatever width the marking was stored with.
- **`grid`**: on the tracks' axis the cell (the track's extent); on the lines' axis its line's extent, which is the largest contribution among the line's children (a `fill` child counts by its content). `justify` and `align` do not move a `fill` axis. A child marking occupies one cell, or the tracks of its own `span` (next bullet group, "The child's own keys").
- **`none`**: in an aligned `none` (with `align`/`justify`), the slot box on that axis, at its start; in a plain `none`, the room from the child's offset to the slot box's far edge (the rule of a `fill` marking over an observation parent), so Material 3's Scaffold slots give a `fill` Top app bar the scaffold's width.
- **The child's own keys (`align`, `justify`, `weight`, `span`; stage #5491, project schema 34).** A materialized child marking can carry them (Details › In the parent, `update_marking`, `create_tree`), and its parent's slot reads them in Arrange, only where its layout uses them (elsewhere they are kept and ignored, with no warning):
  - **`align`** overrides the slot's `align` for this child, on the cross axis of a `row`/`column` (Compose `Modifier.align`, CSS `align-self`), on the height in a `none` slot and on the lines' axis of a `grid` cell. **`justify`** does the same on the width in a `none` slot and on the tracks' axis of a `grid` cell (CSS `justify-self`); a `row`/`column` reads no `justify` of the child (its main axis is the slot's). The values are `start`, `center`, `end` and `stretch`; `stretch` takes the content (or the cell) on that axis, as the slot's `stretch` does. A child's own `align` also beats the slot's `baseline` for that child. In a **plain `none`** slot (no `align` or `justify`), a child with its own `align` or `justify` is placed by it on that axis inside the slot box (both `center` centers it; `end` on both is Compose's `Alignment.BottomEnd`) and keeps its offset on the other axis.
  - **`weight`** (a number greater than 0) is the child's share of the free main-axis space of a `row`/`column`, and beats the component's root `weight`; the floors and the cap stay the component's (`minSize`, root `minWidth`/`maxWidth`, or the height ones). Without one, the root `weight` and the implicit weight of a `fill` main axis apply as before. A `weight` in a `grid` or `none` slot, or in a scrolling slot, changes nothing.
  - **`weightFill`** (a boolean, next to `weight`; schema 35, stage #5622) says whether the weighted child takes its whole share (`true`, the default) or only what it needs within it (`false`): `min(its own size, share)`, where a `hug` child is measured within the share and a `fill` main axis counts as `hug`. The leftover of the share stays in the slot (the slot's `justify` places it) and goes to no sibling. The pair follows the weight: a marking with its own `weight` reads its own `weightFill` and never the root's; a marking without one reads the root's `weight` and `weightFill`; the implicit weight of a `fill` axis takes its whole share. Fit (`fit_marking`) leaves the axis alone whatever it says.
  - **`span`** (an integer of at least 1) is the number of tracks the child covers in a `grid` slot, with the gaps between them (CSS `grid-column: span n`, `GridItemSpan`). The cells are placed by the same rule as the template's (a child that does not fit what is left of the line goes to the next one and leaves the hole), a span larger than the tracks is the whole line, and a `hug` track is sized only by the children of span 1.
- **Limits.** The floors (`minSize`, the root's `minWidth`/`minHeight`, one image pixel) and the cap (`maxWidth`/`maxHeight`) apply after the share, and a capped axis stays at the start. A fixed, `$field`, `hug` or weighted axis does not change, and a child of a slot that is not drawn (hidden by `visible`) keeps its rectangle.
- **A `hug` parent measures a `fill` child by its content.** For a `hug` slot (and for the grid's `hug` tracks and lines), a child whose axis the slot sizes (`fill`, or stretched by `align: stretch`) counts by its own content measure on that axis, then takes the size the layout gives it: a `hug` column with a Text and a `fill` Card is as wide as the widest content and shrinks when the text gets shorter. Weighted children keep counting by their floors.
- **Whole pixels.** A tree drawn at a density above 1 lays out in component units; the children's positions and shares are rounded to whole image pixels, not to whole units, so a grid cell at density 2.875 is the exact pixel width (the second column of two equal 522 px cells starts at x 614).

**Fit to materialization and the pending item.** A project that comes from outside (a `mapping.json` edited by hand, written by another tool, or saved before the layout existed) can hold a materialized marking whose stored rectangle is not what its materialization gives. The pending item **Size differs from its materialization** (`size-differs`) lists those markings: `sizeDifferences` (`src/model/materializedLayout.ts`) lays each tree out, in memory, and flags the member whose **width or height** differs from the layout's by more than 1 image pixel (the position is not compared, so the measurer's rounding across siblings in a row does not flag children). It is computed like `component-overflow`, in `src/store/derived.ts`, memoized per tree by the identity of the tree's inputs: an edit lays out only the tree it touched. **Fit to materialization** fixes it: the **Fit to materialization** button in Details and the canvas menu item (shown only on a marking with the item) fit the marking's tree, and **Fit all to materialization** in the Incomplete window fits every differing tree. Each is one undo entry (none when nothing changes), writes an empty `$field` axis with the current size (see "`$field` axes"), is Main only in a perspective and disabled in review and read-only. **Arrange** (the Details button, the menu item and `Alt+Shift+A`) left the app: the layout does what it did. The MCP's `size-differs` and `fit_marking` follow in the MCP phase of the stage.

**Resizing a materialized marking is editing a field.** A materialized marking has no rectangle of its own to drag, so an axis is resizable only when its `sizing`, evaluated with the marking's values, lands on a `{ "$field": "<key>" }` of a `number` field of the type: the leaf itself, or the branch a `$switch` or `$if` picks (so a Text whose `width` option is `fixed` resizes by its `fixedWidth` field and one that is `auto` does not). The canvas shows edge handles on those axes only (east and west for the width, north and south for the height, plus the corners when both are fields); an axis that is fixed, `hug`, `fill` or computed has no handle. Dragging a handle, or typing a Width or Height in Details, writes the field as `round(pixels ÷ the container's density)` (the value is in component units), no lower than `max(minSize, the root's minWidth/minHeight)` and no higher than the root's `maxWidth`/`maxHeight`, and the layout then gives the new rectangle; a drag from the west or north edge keeps the opposite edge. The whole gesture is one undo entry, and a locked marking is not resized. In Details, Width and Height are read-only on an axis without a field, and X and Y are read-only for a child of a slot that arranges (`row`, `column`, `grid`, aligned `none`), whose position is the layout's. An observation marking keeps its four corner handles and its free rectangle. In the MCP the same resize is an `update_annotation` of the field.

So declare `sizing` `hug` (or an expression) on the axis that should **follow the content** (the height of a long-label button, the width of a chip) and none on fixed-size axes.

### A template node: `width` and `height`

| Value           | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| number          | Fixed px.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `"fill"`        | Takes up what is left in the parent. In `row`/`column`, on the main axis, it splits what is left with the other `fill`s; on the cross axis and in `layout: none`, it takes up the parent's content area (minus the anchors).                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `"fill-max"`    | (`formatVersion` 5) The whole space the parent passes (Compose's `fillMaxWidth`/`fillMaxHeight`; decision 27 of #5491). In a `row`/`column` without `wrap`, on the main axis, it takes **what is left** after the earlier unweighted children and the `gap`s, in children order, and never counts as a weight: a child after it is cut to what remains (0 when nothing does). On the cross axis, in a `grid` cell and in a `none` box it equals `fill`. In a `hug` parent it counts by its content on that axis, then takes what the layout gives it. A `weight` on it is the existing error (`weight: only valid on a fill child on the main axis of a row or column`). |
| `"hug"`         | The size of the content: measured text, a frame that hugs its children, path = `viewBox`, `component` node = the inner drawing measured with its values, rectangle, ellipse and slot = 0.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `"min-content"` | (`formatVersion` 4) The largest unbreakable piece of the content, without the parent's space limit. See "Intrinsic size".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `"max-content"` | (`formatVersion` 4) The content without wrapping, without the parent's space limit. See "Intrinsic size".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `"NN%"`         | Fraction of the parent's **content area** (without the padding).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| missing         | `hug` for text, the inner component's `sizing` (else its `size`) for a `component` node, and `fill` for everything else, on both axes. In a `none` parent, a child with no size and no anchors takes up the whole parent.                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**Expression in `width` and `height` (`formatVersion` 4).** The evaluated value must be a finite number greater than or equal to 0, a pure numeric text (`"120"` is worth 120 px), `"fill"`, `"fill-max"` (`formatVersion` 5; in 4 it is an invalid value, `invalid value in width: fill-max`), `"hug"` or `"NN%"`. Any other value falls back to the node type's default (`hug` for text, `fill` for the rest) and the engine warns `invalid value in width: <value>` (or `height`). An invalid literal remains a validation error, in all versions. The expression may also give `"min-content"` or `"max-content"`.

#### Intrinsic size: `min-content` and `max-content` (`formatVersion` 4)

They are CSS's `min-content` and `max-content` (and Compose's `IntrinsicSize.Min`/`Max`). They apply to `width` and `height` of any node (except `image`) and to `sizing.width`/`sizing.height`. The computations include the frame's padding.

- **`max-content`**: the size without wrapping. **`min-content`**: the largest unbreakable piece.
- **`hug`** remains the _shrink-to-fit_ limited by the parent's space (a `hug` text wraps at it).
- **The space in children order (rule of #5491, items 1 and 2).** Inside a `row` or `column` without `wrap`, the unweighted children are measured in children order, each within what is left of the content after the earlier ones and the `gap`s up to it (`reverse` changes the placement, not this order); the `fill` (weighted) children share the rest. On the cross axis (and with `wrap`) a child gets the whole content. A px or `hug` child takes at most its space (`min(px, space)`), and the floors (`minWidth`/`minHeight`, `minSize`) yield to it; a `hug` text wraps at it. A row [136, 136] in 200 with `gap` 8 gives 136 and 56, and the cut holds on both axes: a `column` 200 high with `gap` 8 and two 136-high children gives 136 and 56 (the mirror), a `column` with content 100 and three 40 px children gives 40, 40 and 20, and in a `row` 48 high a px child 64 high is cut to 48 (the cross axis). A `hug` text cut on the height draws the lines that fit (see "Only the lines that fit the height"). The `ellipsis` text that used to shrink is now this cut: the `…` closes what the space leaves. `min-content` and `max-content` are **not** limited to that space: a `max-content` `row` does not wrap and, if it is larger than the parent, the warning `content larger than the box` comes out as usual. The node's own `minWidth`/`maxWidth` still apply.
- **Height**: `min-content` and `max-content` are worth `hug` (the height the content asks for at the already-resolved width), as in CSS.

| Node or layout                            | `max-content` (width)                                                                                                                                                                                        | `min-content` (width)                                                                                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                                    | the widest line (respects `\n`); never wraps                                                                                                                                                                 | the widest word; a word that crosses `runs` segments is a single one; the chip (a segment with a background) is atomic and counts whole with its breathing room; with `font.wrap: "none"` the whole line applies |
| `row`                                     | sum of the children's `max-content` + `gap`s                                                                                                                                                                 | without `wrap`: sum of the children's `min-content` + `gap`s                                                                                                                                                     |
| `row` with `wrap`                         | the same (a single line)                                                                                                                                                                                     | the largest `min-content` among the children                                                                                                                                                                     |
| `column`                                  | the largest child                                                                                                                                                                                            | the largest `min-content` among the children                                                                                                                                                                     |
| `none`                                    | the largest child: each child adds anchor start + size + anchor end; one centered by anchor counts only its size; one stretched by both anchors counts its own natural size (as in `hug`) plus start and end | the same, with the children's `min-content`                                                                                                                                                                      |
| `grid`                                    | _n_ tracks × the largest cell + `gap`s (with `span`)                                                                                                                                                         | _n_ × the largest `min-content` cell + `gap`s                                                                                                                                                                    |
| adaptive `grid` (`minColumnWidth`)        | all children in a single line                                                                                                                                                                                | one track of at least `minColumnWidth`                                                                                                                                                                           |
| horizontal `grid` (`rows`/`minRowHeight`) | the sum of the flow lines (each the size of the largest child) + `lineGap`                                                                                                                                   | the same                                                                                                                                                                                                         |
| `slot`                                    | the width of the slot's content                                                                                                                                                                              | the width of the slot's content (see "Known limits")                                                                                                                                                             |

**The `hug` slot and its default content.** A `hug` slot measures what it holds: with children, the box that joins them plus the slot's `padding` (never the box the slot had without them); empty, its `fallback`, at the `fallback`'s own size (the default size is what the slot's `hug` measures). With several slots, each one measures its own content, and the box of one never depends on the default content of the others. The `slot` of a `hug` axis measures the `fallback` only while empty.

**Each child's contribution to the measured parent.** A child in px contributes the px (between its `min*`/`max*`); a `fill` or `hug` child contributes its own `min-content`/`max-content`, in the parent's mode; a child with its own `min-content`/`max-content` contributes its own; a `"N%"` child contributes 0.

The engine keeps the intrinsic measurement per node and mode (the nested grid and row do not re-measure the subtree on every pass) and calls the text measurer at most once per (text, font, limit) in an instantiation.

```json
{ "type": "text", "text": "Pay now", "width": "min-content" }
{ "type": "frame", "width": "max-content", "layout": { "type": "row", "wrap": "wrap", "gap": 8 }, "children": [] }
```

The `image` node accepts neither (`the image node does not accept min-content or max-content: the layout does not depend on the downloaded image`). In a `formatVersion` from 1 to 3 the literal fails with `only allowed with formatVersion 4`, at the key's path (`width`, `height`, `sizing.width`, `sizing.height`). By expression, the invalid value falls back to the axis default with the warning `invalid value in width: <value>` (likewise `height` and `sizing.<axis>`).

### Size limits: `minWidth`, `maxWidth`, `minHeight`, `maxHeight` (`formatVersion` 4)

Four keys on **any** node, in px (a number greater than or equal to 0; they accept an expression, and a value that is not a finite number greater than or equal to 0 counts as missing). The limit is applied **after** the node's size is resolved (px, `%`, `hug` or `fill`) and **before** the instance's `minSize`.

- **`fill` with `max` (or `min`)** behaves as in flexbox: the child that hits the limit **freezes** at it and the difference is split among the other `fill`s of the same parent. Two `fill`s side by side, one with `maxWidth: 100`, give 100 px to the first and **all the rest** to the second.
- **`min` greater than `max`** with literals is a validation error (`template.children[1].minWidth: cannot be greater than maxWidth`). When it comes from an expression, `min` wins.
- **`hug` text** cut by `maxWidth` wraps at the cut width, and the height is that of the resulting lines. `maxWidth: { "$size": "width" }` on a `hug` text makes it as wide as its content, up to the instance's width, where it wraps (in an instance 120 wide, a short text keeps its content width and a long one wraps at 120). On an axis that is being measured as `hug` (the fit to content), `$size` does not limit: the limit is absent.
- **At the root** of the template the limits only apply when the component is **measured** (a `hug` axis, for example `sizing` in a screen without a rectangle); in a marking with a rectangle the root takes up the box and its limits change nothing.
- In a version lower than 4 the four keys are an error (`only allowed with formatVersion 4`).

### Layouts: `none`, `row`, `column` and `grid`

`layout.type` is `none` (default), `row` (children side by side), `column` (children stacked) or `grid` (`formatVersion` 4: children in the cells of a grid; see "Grid: `layout.type: \"grid\"`").

**Concept map.** The format follows the vocabulary of CSS flexbox; "Equivalents in other vocabularies" (in "Template nodes") says where each key comes from and what it is called on the other platforms.

| Key              | Values                                                                                                                                                                         | Description                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `gap`            | number (accepts an expression); in `formatVersion` 4 a negative number overlaps the children in `row`/`column`, in `grid` and `lineGap` it stays greater than or equal to 0    | Space between children, on the main axis. A negative `gap` is a `row`/`column` thing: see "Negative gap" below. |
| `padding`        | number, `[vertical, horizontal]` or `[top, right, bottom, left]` (accepts an expression; in `formatVersion` 4 each item of the list is also a number expression, floored at 0) | Inner margin. Counts toward the frame's `hug` size.                                                             |
| `align`          | `start` (default), `center`, `end`, `stretch`, `baseline` (`formatVersion` 4, only in `row`)                                                                                   | Position on the **cross** axis. `baseline` aligns the children by the first baseline (see "Baseline").          |
| `justify`        | `start` (default), `center`, `end`, `space-between`, `space-around`, `space-evenly`                                                                                            | Position on the **main** axis (width in `row`, height in `column`).                                             |
| `reverse`        | boolean or expression (default `false`; `formatVersion` 4)                                                                                                                     | The children in reverse order on the main axis and `start` becomes the end.                                     |
| `wrap`           | `none` (default), `wrap`, `wrap-reverse` (`formatVersion` 4, only in `row` and `column`)                                                                                       | Breaks the row into lines, like CSS's `flex-wrap` (Compose's `FlowRow`/`FlowColumn`). See "Row wrapping".       |
| `lineGap`        | number greater than or equal to 0 (accepts an expression; only with `wrap`)                                                                                                    | Space between the lines, on the cross axis. The `gap` stays between the children of the same line.              |
| `maxPerLine`     | integer greater than or equal to 1 (accepts an expression; only with `wrap`)                                                                                                   | Children per line, at most (the `maxItemsInEachRow`).                                                           |
| `maxLines`       | integer greater than or equal to 1 (accepts an expression; only with `wrap`)                                                                                                   | Lines, at most: children beyond the last one are not drawn.                                                     |
| `columns`        | integer greater than or equal to 1, or a list of 1 to 24 tracks (accepts an expression; `grid` only)                                                                           | Equal columns of the grid, or the tracks of a list (one of the four track keys; see "Grid").                    |
| `minColumnWidth` | number greater than 0 (accepts an expression; `grid` only)                                                                                                                     | As many columns as fit: the `GridCells.Adaptive`.                                                               |
| `rows`           | integer greater than or equal to 1, or a list of 1 to 24 tracks (accepts an expression; `grid` only)                                                                           | Equal rows (or the tracks of a list) of the **horizontal** grid, which fills columns.                           |
| `minRowHeight`   | number greater than 0 (accepts an expression; `grid` only)                                                                                                                     | As many rows as fit, in the horizontal grid.                                                                    |
| `columnWidth`    | number greater than 0 (accepts an expression; `grid` only; `formatVersion` 5)                                                                                                  | Tracks of exactly that width, as many as fit: the `GridCells.FixedSize` (see "Grid").                           |
| `rowHeight`      | number greater than 0 (accepts an expression; `grid` only; `formatVersion` 5)                                                                                                  | Rows of exactly that height in the horizontal grid.                                                             |
| `justifyTracks`  | the six `justify` values (accepts an expression; `grid` only; `formatVersion` 5)                                                                                               | The leftover of the tracks' axis between and around the tracks (CSS's `justify-content`).                       |
| `alignLines`     | the six `justify` values (accepts an expression; only with `wrap`; `formatVersion` 5)                                                                                          | The leftover of the cross axis between and around the lines (CSS's `align-content`).                            |
| `reverseLines`   | boolean or expression (`grid` only; `formatVersion` 5)                                                                                                                         | The flow lines in reverse order, each keeping its children's order (Compose's `reverseLayout` on a grid).       |

**Expression in the layout (`formatVersion` 4).** `layout.type`, `layout.align` and `layout.justify` accept an expression (a `$switch` over an `enum` field chooses `row` or `column`, for example), in a frame and in a slot. The resolved value must be in the set in the table above; outside it the default applies (`none`, `start`, `start`) and the engine warns `invalid value in layout.type: <value>` (or `layout.align`, `layout.justify`). Literals are still checked at validation, in all versions; an expression on those keys in a version lower than 4 is an error (`only allowed with formatVersion 4`). With a literal `type` of `"none"`, only `type`, `align` and `justify` are valid in the `layout` (see "Aligned overlay"); `gap`, `padding`, `reverse` and `wrap` (and `lineGap`, `maxPerLine`, `maxLines`) remain unknown keys.

Inside a template:

- **`hug` on a frame, in two passes** (flexbox's `shrink-to-fit`; applies in all versions of the format):
  1. the content is measured within the **limit the frame receives from the parent** (the parent's content, or the limit the parent itself received; on the root, its `maxWidth`/`maxHeight`). A `fill` child contributes the **smaller** of that limit and what it would hug inside itself (text wrapped at the limit, a frame measured at the limit, `path` and `icon` their `viewBox`, an empty slot its `fallback`; `rect`, `ellipse` and `image` 0, like their `hug`), clamped by its own `minWidth`/`maxWidth` (`minHeight`/`maxHeight`). On the **cross** axis (or in a `none` frame) that is the child's size. On the **main** axis (`row` width, `column` height, without `wrap`), the `fill` children ask for their `hug` size (a text, its unwrapped width) and the frame measures the smallest size at which the split of the second pass gives each `fill` at least what it asks for: with one `fill`, the sum; with several, the smallest size at which the weights and the limits give each one its own (the intrinsic main size of flexbox; for two `fill`s of 100 and 50 with equal weights, 200; with weights 2:1, 150; with the first one's `maxWidth` 60, 120). The part that the `fill`s ask for never passes what is left of the available limit after the fixed children, the `gap`s and the padding (the result is `min(content, available)`); the fixed children are not capped. A `"NN%"` child contributes the limit × NN / 100. With no known limit, `%` is worth 0;
  2. the result becomes the frame's size; then `fill` and `%` are resolved against it and the text is measured **at that width**: when the limit capped the `fill`s, the label wraps (or `ellipsis` cuts it).

  So a `fill` text in a `hug` column wraps into lines of words, and the frame has their height, and a `hug` row with a `fill` label (a menu item: a `hug` root with `minWidth` 96 and `maxWidth` 136, an icon and a `fill` label) is as wide as its content, between its limits. A `hug` text takes `min(its single line, the space it is given)` and wraps at that space (see "The space in children order" below). A text that is measured with a maximum width of 0 (for example, a `fill` text in a `none` frame of width 0) warns `text measured with width 0: <node>`.

- **`fill` on the main axis** splits what is left (content minus fixed sizes minus `gap`s) equally among the `fill` children; what is left is never negative.
- **`align: stretch`** stretches the child on the cross axis to the content area (a `hug` with `stretch` becomes `fill`); the `center` and `end` position uses the child's size.
- **`justify: space-between`** splits the slack among the children (with a single child, it does nothing).
- **`justify: space-around` and `space-evenly`** (`formatVersion` 4), as in CSS flexbox (Compose's `Arrangement.SpaceAround`/`SpaceEvenly`): `space-around` gives each child half a gap on each side (the ends get half the gap between children); `space-evenly` gives the same gap at the ends and between children. With a single child, both center it. In a lower version, the literal is `only allowed with formatVersion 4`, at the path of `layout.justify`.
- **`layout.reverse`** (`formatVersion` 4), like CSS's `row-reverse`/`column-reverse` (Compose's `reverseLayout`): the first child goes to the end of the main axis and `start` becomes the end (`justify: end` packs at the beginning). Applies in a frame, in a slot (the arrangement of the children, `arrange`) and in the screen layout. The `repeat` has no `layout`: in a parent with `reverse`, the block of rows moves as a single child and the rows keep their order. With `type: "none"`, `reverse` is an unknown key (like `align` and `justify`).
- **Row wrapping: `layout.wrap`** (`formatVersion` 4), in a `row`/`column` frame, in the slot and in the `repeat`:
  - `"wrap"` and `"wrap-reverse"` make a child that does not fit in what is left of the main axis go to the **next line**; a child larger than the whole line stays alone on a line (and warns `content larger than the box: <frame>` as today). `"none"` (default) is a single line.
  - `lineGap` is the space between the lines (the `FlowRow`'s `verticalArrangement = spacedBy`, CSS's `row-gap`); the `gap` stays between the children of the same line. `maxPerLine` and `maxLines` limit the children per line and the lines: with `maxLines`, the children beyond the last line **are not drawn** and the engine warns `<n> children outside maxLines: <node>`.
  - `justify` and `reverse` apply **to each line** (each line splits its own slack; `reverse` mirrors each line, not the stack of lines); `align` applies within the line (with `"baseline"`, by the first baseline of each line) and `stretch` stretches to the line's height. The lines stay together at the start of the cross axis, separated by the `lineGap`; **`alignLines`** (`formatVersion` 5; `start` default, `center`, `end`, `space-between`, `space-around`, `space-evenly`; CSS's `align-content`, `FlowRow(verticalArrangement = …)`) spreads the cross-axis leftover of a box taller than its lines between and around them, in the visual order (a `hug` cross axis has no leftover). `"wrap-reverse"` stacks the lines in the opposite direction (the new line goes **above** in a `row`, which is what the `AlertDialogFlowRow` does with the confirm button).
  - **`hug`**: on the main axis, with no given width, the frame measures **a single line** (CSS's `max-content`; only `maxPerLine` wraps) and it is the widest line; on the cross axis, the **sum of the lines** with the `lineGap`s. A `fill` child on the main axis is worth the base of what it would hug to decide the lines and then splits the slack of its own line.
  - **In the `repeat`**, the four keys stay on the node itself (`wrap`, `lineGap`, `maxPerLine`, `maxLines`), because the `repeat` has no `layout`; they apply with `direction: "row"` (the `repeat`'s lines wrap) and with `column` (the columns).
  - **In the slot**, **Arrange** (`arrange`) puts the child markings in lines by the same rule and the new child goes after the last one, on the next line when it does not fit. `maxLines` holds in the slot in every version, as in a template: the child markings beyond the last line **are not drawn** (the canvas and the MCP PNG), keep their rectangle (the arrangement neither moves nor deletes them) and do not count in the measure, and the drawing warns `<n> children outside maxLines: <slot>`. The `hug` of the component with a slot measures the lines that stay. The screen without geometry warns the same.
  - Errors: `layout.lineGap: only valid with wrap` (likewise `maxPerLine` and `maxLines`, with `wrap` missing or a literal `"none"`; in the `repeat`, at the key's path), `expected an integer greater than or equal to 1` (`maxPerLine`, `maxLines`), `expected one of: none, wrap, wrap-reverse` and `only allowed with formatVersion 4` in a lower version. When coming from an expression, the invalid value falls back to the default with the warning `invalid value in layout.wrap: <value>` (or `layout.maxPerLine`, `layout.maxLines`).
- **Negative `gap`** (`formatVersion` 4), in a `row`/`column` frame, in the slot and in the `repeat` (its `gap` with `direction`, and the `gap` of its `layout`): a negative number, literal or by expression, overlaps the children, like a negative `margin` or the `-space-x-2` of an avatar stack.
  - **Overlap and drawing order.** Each child advances by its size plus the `gap`, so the next one starts `|gap|` px inside the previous one (four 32 px avatars with a `gap` of -8 take 104 px: 4 × 32 − 3 × 8). The drawing order stays the children order: a later child draws on top, and `reverse` still mirrors the row.
  - **The `hug` floor.** The main size of a `hug` frame is `max(sum of sizes + gaps, largest child)` plus the padding, so a very negative `gap` never makes the frame smaller than its biggest child (two children with a `gap` of -50 hug the larger one).
  - **`fill`, `wrap`, `justify` and `distribute`.** The `fill` share is the content minus the fixed sizes minus the gaps, so a negative `gap` gives the `fill`s more room. `wrap` fits each line with the same sum (a child that fits only because of the overlap stays on the line). `justify: space-*` computes the slack with the negative gap and spreads it on top, as with a positive one. `repeat.distribute: "fill"` splits the axis minus the gaps. The fit warnings (`content larger than the box`) use the same sum, so a positive `gap` warns as before.
  - **The slot.** The `gap` of a `row`/`column` slot keeps its sign for a `formatVersion` 4 component: the continuous layout (and `arrange`) puts the child markings overlapping, they keep their stored parent and slot, and the component's `hug` follows the sum with the same floor.
  - **What stays at 0 or more.** The `gap` and the `lineGap` of a literal `grid` layout, and the `lineGap` of `wrap`, keep `expected a number greater than or equal to 0`. A `layout.type` that an expression resolves to `grid` uses 0 for a negative `gap`, with no warning. In `formatVersion` 1 to 3 a negative literal keeps `expected a number greater than or equal to 0` at the `gap`'s path, and a negative value from an expression counts as 0, so an old file draws as before.
  - **An older app or MCP** (from before this version of the format) refuses a negative `gap` with `expected a number greater than or equal to 0`.

#### Aligned overlay: `none` with `align` and `justify`

In `formatVersion` 4, `layout: { "type": "none" }` accepts `align` and `justify`, literal or by expression (the same set as an expression in `row`/`column`):

| Key       | Values                                        | Description                                                          |
| --------- | --------------------------------------------- | -------------------------------------------------------------------- |
| `align`   | `start` (default), `center`, `end`, `stretch` | Position of the children on the **vertical** axis (top to bottom).   |
| `justify` | `start` (default), `center`, `end`, `stretch` | Position of the children on the **horizontal** axis (left to right). |

It is Compose's `Box(contentAlignment)`, the `place-items` of a CSS Grid cell and SwiftUI's `ZStack(alignment:)`: the children stay one on top of the other (they are not stacked and have no `gap`), and each one is placed by the frame's rule **on each axis where it has no `anchors`**.

- **The child's `anchors` win, per axis.** A child with `anchors` on an axis (`left`/`right`/`centerX` horizontally, `top`/`bottom`/`centerY` vertically) is placed by them on that axis, and by the frame's `align`/`justify` on the other. It is Compose's `Modifier.align` and CSS's `place-self`: the frame gives the alignment for all and each child opens the exception.
- **`stretch`** makes a child with no size on the axis take up the content area, and a `hug` with `stretch` becomes `fill`, as in `row`/`column`. A fixed-size child keeps its size and stays at the start. The `justify`'s `stretch` applies only in `none` and in the grid: in `row`/`column`, `justify: "stretch"` remains invalid.
- **Without `align`/`justify`, nothing changes**: each child starts from the top-left corner (or from its `anchors`), as always.
- **Not valid in `none`**: `align: "baseline"`, `justify: "space-between"`, `space-around` and `space-evenly` (a value error at validation), nor `gap`, `padding`, `reverse` and `wrap`.
- In a `formatVersion` from 1 to 3, `align` and `justify` in `none` are an error, `only allowed with formatVersion 4`, at the key's path (`template.layout.align`).

A badge centered on the right edge of an icon, with no `anchors` arithmetic:

```json
{
  "type": "frame",
  "name": "icon with badge",
  "width": 48,
  "height": 48,
  "layout": { "type": "none", "align": "center", "justify": "end" },
  "children": [
    {
      "type": "rect",
      "name": "badge",
      "width": 12,
      "height": 12,
      "cornerRadius": 6,
      "fill": "#B3261E"
    }
  ]
}
```

The badge is 12×12 and lands at mid-height (`align: center`) and flush right (`justify: end`). In the nine points of a 3×3, `align` and `justify` each take `start`, `center` and `end`. For a child that breaks the rule (a second badge in the top-right corner), `anchors: { "top": 0, "right": 0 }` is enough: it uses the anchors on both axes, and the first one stays aligned.

#### `clip` on the frame and the slot

- **The frame's `clip`** (`frame`): in all versions, a literal boolean; in `formatVersion` 4, also an expression (a `boolean` field or a condition). An expression that does not give a boolean takes the default (`true` at the root, `false` elsewhere). The clip includes the frame's stroke and shadow (see "Root clipping").
- **The slot's `clip`** (`formatVersion` 4, default `false`): boolean or expression. With a true `clip`, the **child** markings drawn inside the slot are clipped by the **slot's box**: a child entirely outside the box disappears and one that crosses the edge shows only the inside part, in the app, in the viewer and in the MCP's PNG (`render_container`, `render_marking`). Without `clip`, the child appears whole, as always. It is Compose's `LazyColumn` `clipToBounds` and CSS's `overflow: hidden`.
- **The cut follows the frame's corners.** When a frame that contains the slot has `clip` true and a `cornerRadius` greater than 0 (the template root, for instance), the child is also cut by that rounded outline, in the app, in the viewer's image of the app and in the MCP's PNG: a child that fills the slot of a bar with radius 16 loses the corner. A radius per corner cuts only the corners that have one; a radius larger than half the side is limited, as in the frame; a frame with `clip: false` does not round, and a slot with `clip` false leaves the child whole. A child of the child keeps the cuts of its parent and adds its own. Without a radius, a frame that contains the whole slot box adds no cut: it is the slot's rectangle, as before. A clipping frame above the slot that does **not** contain the whole slot box (a collapsed sheet) also cuts the child, rounded or not. The rounded cut does not apply to drawing in screen pixels (`screen`): there every such frame cuts by its rectangle.
- **It does not scroll.** `clip` only hides what overflows; scrolling (a `LazyColumn` that moves) does not exist in the format.
- The drawing check does not change with `clip`: a child that goes past the slot still warns `content larger than the box: slot`, with or without it. With several slots the warning names the slot (`content larger than the box: slot <id>`), and only the children of that slot count. Only `childOverflow: "intended"` on the slot turns that warning off (see "Intended overflow" under "Engine warnings").
- In a `formatVersion` from 1 to 3, `clip` on the slot and `clip` by expression are an error, `only allowed with formatVersion 4`, at the key's path.

#### Grid: `layout.type: "grid"` (`formatVersion` 4)

The grid puts the children in **cells** of tracks that are equal (`columns: 3` is CSS Grid's `repeat(3, 1fr)` and Compose's `LazyVerticalGrid`) or of different sizes (`columns` as a track list, CSS's `grid-template-columns: 56px 1fr auto`). It applies in a frame, in a slot, in a screen without geometry and in the `repeat` (`repeat.layout`).

```json
{
  "type": "frame",
  "name": "grid",
  "layout": { "type": "grid", "columns": 3, "gap": 8, "lineGap": 8, "padding": 10 },
  "children": [
    { "type": "rect", "name": "a", "height": 20, "span": 2, "fill": "#B3261E" },
    { "type": "rect", "name": "b", "height": 20, "fill": "#1565C0" }
  ]
}
```

**Tracks: exactly one of six keys** (`columnWidth` and `rowHeight` from `formatVersion` 5).

| Key              | Value                                               | Grid                                                                                                                                                                             |
| ---------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `columns`        | integer greater than or equal to 1, or a track list | **Vertical**: `n` equal columns, or the listed ones; the children fill line by line, left to right.                                                                              |
| `minColumnWidth` | number greater than 0                               | **Adaptive** vertical: `max(1, floor((content + gap) / (minColumnWidth + gap)))` columns (the `GridCells.Adaptive`, the `auto-fit`).                                             |
| `rows`           | integer greater than or equal to 1, or a track list | **Horizontal**: `n` equal rows, or the listed ones; the children fill column by column, top to bottom (the `LazyHorizontalGrid`).                                                |
| `minRowHeight`   | number greater than 0                               | Adaptive horizontal: the same computation, with the height.                                                                                                                      |
| `columnWidth`    | number greater than 0 (`formatVersion` 5)           | **Fixed-size** vertical: `max(1, floor((content + gap) / (columnWidth + gap)))` columns of **exactly** that width (the `GridCells.FixedSize`, CSS's `repeat(auto-fill, <n>px)`). |
| `rowHeight`      | number greater than 0 (`formatVersion` 5)           | Fixed-size horizontal: the same computation, with the height.                                                                                                                    |

None or more than one, written out literally, is an error (`layout: provide exactly one of columns, minColumnWidth, columnWidth, rows, minRowHeight and rowHeight`); **several keys are only valid when all are expressions of the same orientation** (`columns`, `minColumnWidth` and `columnWidth`, or `rows`, `minRowHeight` and `rowHeight`), and the **first one that has a value** applies (an empty field, or an `$if` with no `else` that is not met, does not provide the key): this is how a type chooses between `GridCells.Fixed` (`columns`) and `GridCells.Adaptive` (`minColumnWidth`) by a field, like Material 3's `lazy-vertical-grid` (the order of preference is that of the table above). All four accept an expression; an invalid value coming from an expression falls back to a single track (`columns: 1`, or `rows: 1` in the horizontal one) and the engine warns `invalid value in layout.columns: <value>` (or `layout.minColumnWidth`, `layout.rows`, `layout.minRowHeight`). With a `type` by expression that resolves to `"grid"` without a valid track, `columns: 1` applies. `wrap`, `maxPerLine` and `maxLines` are not valid in the grid (validation error: not valid in a grid layout).

- **Spaces.** The `gap` stays between the **tracks** (the columns of the vertical grid) and the `lineGap` between the **flow lines** (the ones formed when filling), without requiring `wrap`. The `padding` is that of any frame. With an integer the tracks have **equal size**: `(content − gaps) / n`, the `1fr` of each; a track list sizes them one by one (see "Track list" below).
- **Track list (`columns` or `rows` as a list).** A non-empty list of up to 24 tracks, literal or the result of an expression (`$if`, `$switch`, a `$field` `default`); each item is a number greater than or equal to 0 (px), `"<n>fr"` with `n` greater than 0 (`"1fr"`, `"2.5fr"`) or `"hug"`: `"columns": [56, "1fr", "hug"]` is a fixed 56 px column, a column that takes what is left and a column as wide as its content. `minColumnWidth` and `minRowHeight` take no list. The sizes:
  - **px** is fixed.
  - **`hug`** is the largest child with `span` 1 placed in that track, measured as `hug` (a track with no child is 0).
  - **`fr`** tracks split what is left (content − px − `hug` − gaps) in proportion to `n`, never below 0: `[72, "1fr", "2fr"]` in 372 px with `gap` 12 is 72, 92 and 184.
  - A child with `span` greater than 1 does not size a `hug` track; it occupies the sum of its tracks plus the gaps between them.
  - The `hug` of the grid on the tracks' axis is px + the `hug` tracks + gaps + padding; with `fr` tracks it also adds the largest (cell need ÷ `n`) among the `fr` cells times the total of `n`, the CSS `1fr` minimum by content. With an integer the rule below stands (equal columns by the largest).
  - Placement, `span`, `reverse`, `lineGap`, the alignment in the cell, the flow lines (always the largest child of each line) and the warnings are the same as with an integer. The list works in the frame, in `repeat.layout`, in the slot (Arrange puts each child marking in its cell, and a `hug` track measures the child markings placed in it) and in the screen without geometry.
- **Fixed-size tracks and `justifyTracks`** (`formatVersion` 5, decision 23 of #5491). `columnWidth` 100 with `gap` 8 in 328 gives 3 tracks of exactly 100 (`floor(336 / 108)`), and the 12 px left stay at the end. `justifyTracks` (`start` default, `center`, `end`, `space-between`, `space-around`, `space-evenly`; CSS's `justify-content`) spreads that leftover between and around the tracks: `space-between` puts 14 between them (8 + 12 ÷ 2); a `span` cell takes the extra between the tracks it covers. It applies to fixed-size tracks and to a track list with no `fr` track (an `fr` track takes the leftover itself); a `hug` grid on the tracks' axis has none. `hug` on that axis is `n` tracks of that size (one in `min-content`, all on one line in `max-content`). **`reverseLines`** (boolean) reverses the order of the **flow lines**, each line keeping its children's order (Compose's `reverseLayout` on a grid); `reverse` still flips the whole child list. A version before 5 refuses all of them: `only allowed with formatVersion 5`, at the key's path; `justifyTracks` and `reverseLines` on a `row`/`column` are `only valid in a grid layout`, `alignLines` without `wrap` is `only valid with wrap`. They work in the frame, in the slot (Arrange) and in the screen without geometry.
- **Placement and `span`.** The **visible** children enter in template order (`reverse` reverses the list before placing: the last child goes to the first cell), filling each flow line from the start track to the end. `span` (integer greater than or equal to 1, number or expression, only on a child of `grid`) takes up neighboring tracks, limited to the number of tracks; a child that does not fit in what is left of the line goes to the next one and leaves the **hole** (without `dense`, like `LazyVerticalGrid` and CSS's automatic placement). By expression, a `span` that is not an integer greater than or equal to 1 is worth 1 and the engine warns `invalid value in span: <value>`. `span` on a child of another layout is an error (`span: only valid on a child of a grid layout`).
- **Each flow line** has the extent of its largest child (the `grid-auto-rows: auto`); the lines stack from the start, separated by the `lineGap`. A `fill` child on the lines' axis takes up the whole line, and on the tracks' axis the whole cell (it is the default for everything that is not text). `px` stays as written, `%` is a fraction of the cell and `hug` hugs the content; text is `hug` by default and is measured at the cell's width when it is `fill`.
- **Alignment in the cell.** `justify` (the tracks' axis) and `align` (the lines' axis) apply **within the cell**: `start` (default), `center`, `end` and `stretch`; the latter makes the `hug` child take up the cell. In the grid, `space-*` and `baseline` are a value error (literal) or the warning `invalid value in layout.justify: …` (expression), and `start` applies.
- **Grid size.** `fill`, px and `%` as in any frame. **`hug` on the tracks' axis** (the width of the vertical grid) with an integer is `n × the largest cell + gaps + padding`: **equal columns by the largest**, the `SegmentedButton`'s `IntrinsicSize.Min` with `weight(1f)`; a child with `span` contributes its part per track. With `minColumnWidth`, `n` comes from the limit the parent gives; with no limit, it is one column. **`hug` on the lines' axis** is the sum of the flow lines plus the `lineGap`s and the padding, with the children already measured at the cell's width (the text wraps). The width is resolved before the height.
- **Warning.** `content larger than the box: <frame>` when the sum of the lines exceeds the content, or when a child in px exceeds the cell, with a tolerance of `max(1 px, 5%)` of the content on that axis when there is text among the children (`EPS` without text).
- **In the `repeat`** the grid comes through `repeat.layout` (see above). **In the slot** and **in the screen without geometry**, see "Size-based screen layout".
- In a `formatVersion` from 1 to 3, `grid`, the four track keys and `span` are an error, `only allowed with formatVersion 4`, at the key's path.

#### Weights: `weight`

A child of `row` or `column` (also of a `wrap` line) gets `weight` (a number greater than 0, literal or expression; `formatVersion` 4; default 1): what is left on the main axis after the fixed sizes and the `gap`s is split among the `fill` children **in proportion to the weights**. Three `fill`s with `weight` 1, 2 and 1 split the slack into 25%, 50% and 25%. It is Compose's `Modifier.weight(w)` and CSS's `flex-grow: w`, and the same freezing as before applies: a child that hits the `minWidth`/`maxWidth` (or `minHeight`/`maxHeight`) stays at the limit and the difference is split among the others in the same proportion, until it settles.

- **Only on a `fill` child on the main axis.** A `hug`, px or `%` child on the main axis, a child of `none` or of `grid` and a `fill` only on the cross axis, with a literal `weight`, is an error (`weight: only valid on a fill child on the main axis of a row or column`). A child with no `width`/`height` on the main axis counts as `fill` (the default for what is not text); a text with neither is `hug`. When the parent's `layout.type` or the child's size is an expression, the validator accepts it.
- **By expression**, a value that is not a finite number greater than 0 is ignored (weight 1) and the engine warns `invalid value in weight: <value>`.
- In a `formatVersion` from 1 to 3, the `weight` of a template node is an error, `only allowed with formatVersion 4`.
- **`weightFill`** (`formatVersion` 6, `component (provisional)`; a boolean or expression; default `true`; the node's pair `weight` + `weightFill`, a `component` node keeps it with `span`/`weight`; Compose's `Modifier.weight(w, fill = false)`). `true` takes the whole share, as before. `false` passes the child its share as its space and it takes what any child takes within a space: px is `min(px, share)`, `hug` its content measured within the share, and a `fill` counts as `hug`; the floor (`minWidth`) applies only when there is room and the cap (`maxWidth`) holds. The shares do not change (every weighted child shares what the unweighted children leave, by weight, with the floors and caps between them), and **what a `weightFill: false` child leaves of its share is not given to a sibling**: it stays in the slot and the slot's `justify` places it. With weights 2 and 1 and a 250 content each in 300, they take 200 and 100. A `hug` text wraps at the share and measures `min(single line, share)`; an `ellipsis` text is cut at its share, so the icon after it stays visible. In a `hug` parent the share comes from the space the parent was passed, over all its weighted children (a `hug` row passed 300 with contents 30 and 70 gives 30 and 70; passed 100 with 80 and 80, 50 and 50); with no known space the child takes its own size. A share of 0 with something asked is the `no space left for <child>` warning. `weightFill` is read where `weight` is, and kept and ignored elsewhere (a scrolling slot, a `grid`, a `none`, `itemSize`); the **root** `weightFill` is read by Arrange and `layoutScreen` for a marking with no `weight` of its own. `weightFill` without a `weight` key on the same node, or at the root without a root `weight`, is the error `weightFill: only valid next to weight` (checked statically, after the `weight`'s own error); a result of an expression that is not a boolean is `invalid value in weightFill: <value>` and the default; below version 6, `only allowed with formatVersion 6`.
- The `weight` of a **template node** is the one above. The **root** `weight` (see "The file root") is another thing: it is the weight of the component itself as a child **marking** of a `row` or `column` slot, read by Arrange (below).

##### The root `weight` and the slot's Arrange (`formatVersion` 4)

A component's root `weight` (a number greater than 0, literal or expression with the instance's values; `$size` and `$lines` are not valid in it, as in `sizing`) tells Arrange and `layoutScreen` that the instance grows on the main axis of the `row`/`column` slot it sits in, like Compose's `Modifier.weight(w)` and CSS's `flex-grow: w`:

- The free main-axis space (the slot's content minus the fixed children and the `gap`s) is split among the children that have a `weight` in proportion to the weights, with the same freezing as above at the child's `minSize` and the root `minWidth`/`maxWidth` (and the height ones) in Arrange; `layoutScreen` freezes only at the `minSize`. A child without a `weight` keeps its own size. In a `wrap` slot the weights split each line, and the line breaks use the floors.
- `sizing` `fill` on the **main axis** of a `row`/`column` slot counts as a root `weight` of 1 when the component has no `weight`: the child shares the free main-axis space with the other `fill` and weighted children in proportion to the weights, with the floors and ceiling of a weighted child (`minSize`, the root's `minWidth`/`maxWidth` or the height ones); in a `wrap` slot each line shares its own space. The value is a function of the tree, never the stored size. It does not apply to `itemSize` (which still beats the child's size), to `grid` and `none` slots, nor to `fit_marking` and Fit, which leave the shared axis alone. A `hug` slot counts it by its own content measure, then gives it the share (next bullets). On the cross axis it takes the slot's share, see "`fill` in a slot". In `layoutScreen` a valid `weight` counts as `fill` on the main axis.
- An empty or invalid result (`0`, a negative number, text) means no weight: the child keeps its size, and the engine warns `invalid value in weight: <value>` for a value that is not a number greater than 0.
- **`weightFill: false` (the marking's, or the root's for a marking with no `weight`)**: Arrange passes the child its share as its space on the main axis and the child takes `min(own size, share)`; the share is the same as for a `weightFill: true` child and the leftover is not given to a sibling. In a `hug` parent the share comes from the space the parent was passed (minus its padding), after the unweighted children and the `gap`s, shared over all its weighted children, so a `hug` row passed 300 with contents 30 and 70 gives 30 and 70 and passed 100 with 80 and 80 gives 50 and 50; a tree's root on the canvas has no space, so the child takes its own size. A share of 0 with something asked is the `no space left for <child>` warning.
- A `hug` parent counts the floors of the children with a root `weight` (their `minSize`) as the content, so it never gets smaller than they need; the exception is a `fill` child with no root `weight`, which a `hug` slot counts by its own content measure (never below its floor); a weighted child that is itself `hug` (or a container that hugs its content) takes the width the weight gives, not its own measured size.
- `fit_marking` and the app's fit leave the weighted axis alone: the weight, not the content, owns it, so only the other axis follows the content.
- A `grid` or `none` slot has no main axis: the root `weight` is ignored there (and the `layoutScreen` wrap path does not read it).
- In a `formatVersion` from 1 to 3, the root `weight` is `only allowed with formatVersion 4`; a non-positive literal is `weight: expected a number greater than 0`.

#### Page size: `itemSize`

A pager (a carousel, a swipeable page list) gives every child the same size on the main axis, whatever the child is. `layout.itemSize` on a **slot** whose layout is `row` or `column` (`formatVersion` 4, no version raise) says that size:

- **`"fill"`**: the slot's inner extent on the main axis, the box less the padding (each page is as wide as the slot in a `row`, as tall in a `column`).
- **A number of px**, or **an expression** that gives `"fill"` or a number (`{ "$mul": [{ "$field": "$container.width" }, 0.8] }` is a page of 80% of the container's width).

```json
{
  "type": "slot",
  "id": "pages",
  "clip": true,
  "layout": { "type": "row", "gap": 8, "itemSize": "fill" }
}
```

- **It beats the child's own size on the main axis**: its `sizing`, root `weight`, `fill`, `minSize` and `minWidth`/`maxWidth` (or the height ones) no longer apply there. The cross axis behaves as without `itemSize`, and a `hug` height is measured again at the page's width, as in "`fill` in a slot". The children follow one another with `gap`.
- **The overflow is intended.** The pages add up to more than the slot, so the main axis raises no overflow warning (`component-overflow`, `<label>: content is larger than the container`): the drawing is cut by the slot's `clip`. A slot with a number `itemSize` that is `hug` on the main axis asks for the pages' sum.
- **A `"fill"` in a slot that is `hug` on the main axis** has no extent to give: each child keeps its own size, and the engine warns `<id>: itemSize fill inside hug: using the child's size`.
- **Refused:** with `wrap` (`itemSize is not allowed with wrap`), on `grid` or `none` (`itemSize needs a row or column layout`), on a frame (`itemSize is only valid on a slot`), a value that is not `"fill"` or a number greater than or equal to 0 (`expected "fill" or a number greater than or equal to 0`), all at `layout.itemSize`.
- In a `formatVersion` from 1 to 3, `itemSize` is `only allowed with formatVersion 4`, at `layout.itemSize`.
- It works in the app, in the MCP and in the screen layout (`layoutScreen`): all three give each child the same size.

#### Scrolling slot: `scroll`

A lazy list (Compose's `LazyRow`, `LazyColumn`, `LazyVerticalGrid`) has no free space to share along its scroll axis: its items are as big as their content. `layout.scroll` on a **slot** whose layout is `row`, `column` or `grid` (`formatVersion` 4, no version raise) says that the slot scrolls along its main axis (a `row` its width, a `column` its height, a `grid` the lines' axis: the height of a vertical grid, the width of a horizontal one). A literal boolean (`false` is the same as no key) or, in `formatVersion` 8 (`component (provisional)`), a boolean expression over the instance's fields.

```json
{
  "type": "slot",
  "id": "items",
  "clip": true,
  "layout": { "type": "column", "gap": 8, "scroll": true }
}
```

**By condition.** The expression (`$eq`, `$or`, `$and`, `$not`, `$has`, `$field`) is read with the instance's values, as `layout.reverse` is; a result that is not `true`, an empty field included, means the slot does not scroll. So one slot can scroll in some styles of a component and not in others, and changing a cited field lays the children out again:

```json
"layout": {
  "type": "row",
  "scroll": { "$eq": ["style", "scrollable"] }
}
```

In a lower `formatVersion` the expression is `only allowed with formatVersion 8`; a literal stays valid from 4.

On the scroll axis only:

- **A `fill` child is its content size**, as `hug` (Compose's unbounded constraint: `fillMaxWidth()` in a `LazyRow` item does nothing). A grid's `fill` there is the child's own content, not the height of its line.
- **A root `weight` shares nothing**: a lazy list has no free space, so a weighted child is its content too.
- **The overflow is intended.** The content may pass the slot's box with no `content is larger than the container` warning and no `component-overflow` on that axis; `clip` cuts it.
- **`itemSize` still sets each page's size**: a pager can scroll too.
- The cross axis behaves as without the key.
- **Ignored** with `wrap` (a wrapped line has no scroll axis) and when a `type` given by an expression resolves to `none`.

`scroll` changes only the sizing and the warning: there is no scroll position, and `clip` still only hides. It works in the app, in the MCP and in the screen layout (`layoutScreen`). An older app or MCP refuses the key (`unknown key: scroll`), and reads a file of `formatVersion` 8 as a newer version.

### Anchors (`layout: none`)

In a `none` frame the children are not stacked: each one starts from the top-left corner (or from where the frame's `align`/`justify` puts it, see "Aligned overlay"), unless it has `anchors`, a fixed distance from the edge, like a design tool's constraints.

```json
{
  "type": "ellipse",
  "name": "handle on",
  "width": 24,
  "height": 24,
  "anchors": { "right": 4, "centerY": true },
  "fill": "#FFFFFF"
}
```

- `left`/`right` (and `top`/`bottom`) are distances in px from the edge. **With both sides**, the child stretches between them, even if it has a fixed size (`left` + `right` and `top` + `bottom` make the child take up the whole parent minus the distances).
- `start`/`end` (`formatVersion` 4) are the same distances, but **logical**: they follow the reading direction (see "Reading direction").
- `centerX` and `centerY` center on the axis and ignore `left`/`right` or `top`/`bottom`.
- **Anchors win over the frame's alignment, per axis**: a child with `left` (or `right`, `centerX`) ignores the parent's `justify` horizontally, and with `top` (or `bottom`, `centerY`), the `align` vertically; on the axis without an anchor the frame's alignment applies.
- Anchors outside a `none` parent have no effect, unless the node is `position: "absolute"` (see below).
- **Anchor by expression (`formatVersion` 4).** `left`, `right`, `top` and `bottom` accept a number expression, and `centerX` and `centerY` a condition or boolean expression (`visible` has the same form). An expression that does not produce a number counts as a **missing anchor**, as if the key did not exist:

```json
{
  "type": "rect",
  "width": 12,
  "height": 12,
  "anchors": {
    "left": { "$mul": [{ "$size": "width" }, 0.5] },
    "centerY": { "$gt": [{ "$field": "n" }, 5] }
  }
}
```

Literals are checked as usual (`anchors.left: expected a number`). In a `formatVersion` lower than 4, the expression is an error (`template.children[0].anchors.left: only allowed with formatVersion 4`).

### Out of the flow: `position: "absolute"` (`formatVersion` 4)

`"position": "absolute"` takes a child of a `row`, `column` or `grid` out of the flow, like CSS `position: absolute` in a flex or grid parent. The template that needs an overlay over a `column` (the state layer and the focus ring of a list item) puts the overlay in the column with `position: "absolute"` and `anchors`, instead of wrapping the column in a `none` root only to hold it.

```json
{
  "type": "frame",
  "layout": { "type": "column", "padding": 16, "gap": 8 },
  "children": [
    { "type": "text", "text": { "$field": "title" }, "width": "fill", "height": 20 },
    { "type": "text", "text": { "$field": "subtitle" }, "width": "fill", "height": 20 },
    {
      "type": "rect",
      "name": "state layer",
      "position": "absolute",
      "anchors": { "left": 0, "right": 0, "top": 0, "bottom": 0 },
      "fill": "#00000014"
    }
  ]
}
```

- **Out of the flow.** The absolute child takes no place on the main axis, no `gap`, no `fill` share and no `justify` spacing; it takes no grid cell and no flow line (with or without `wrap`) and does not count for `maxPerLine`/`maxLines`; `weight` and `span` on it have no effect. The siblings sit where they sit without it.
- **It does not count for the parent's size.** The parent's `hug`, `min-content` and `max-content` ignore it, and so do `align: baseline` and the parent's first baseline: the `hug` height of the example is `16 + 20 + 8 + 20 + 16`, with or without the overlay. A parent with only absolute children hugs its padding.
- **Size and place: a child of a `none` frame of the parent's whole box.** The padding does not apply. The `anchors` place it (`start`/`end` logical, `centerX`/`centerY`; both sides stretch it), `fill` takes the whole box minus the anchors, `"NN%"` is a fraction of the whole box and `hug` measures its own content. On an axis without an anchor it sits at the start of the box (the right edge in `rtl`), ignoring the parent's `align` and `justify`. It is sized after the parent's size is known, in the same two-pass measurement.
- **Draw order is the template order.** There is no z-index: an absolute child draws above the siblings that come before it in `children` and below the ones that come after, as any other child does.
- **In a `none` parent it changes nothing**: the child is already out of any flow.
- **Fit check.** The child's extent (start anchor + size + end anchor; only the size when centered) is checked against the parent's box by the `none` rule, with the usual warning `content larger than the box: <parent>`; `overflow: "intended"` on the child turns it off (see "Intended overflow"). A `slot` with `position: "absolute"` has its box from the scene, and the Arrange of child markings uses it as before.
- **On a `repeat`.** The key goes on the `repeat` itself (the whole table leaves the flow); on the root of its `template` it is `not valid on the root`.

### Ignoring the padding: `ignorePadding` (`formatVersion` 4)

A child that must reach the edge of its parent's frame (a full-bleed header, a button that sits in the padding) takes `"ignorePadding"`, a literal, non-empty list of distinct sides among `start`, `end`, `top` and `bottom`, instead of a negative anchor or `position: "absolute"` (which takes the child out of the flow and collapses a `hug` parent). It is like a CSS negative margin that cancels the parent's padding. It is valid on every node except the template root.

```json
{
  "type": "frame",
  "layout": { "type": "column", "padding": 16, "gap": 8 },
  "children": [
    {
      "type": "rect",
      "name": "header",
      "width": "fill",
      "height": 48,
      "ignorePadding": ["start", "end", "top"],
      "fill": "#E0E0E0"
    },
    { "type": "text", "text": { "$field": "title" }, "width": "fill", "height": 20 }
  ]
}
```

The header draws flush with the top and both sides of the card; the text below keeps the padding. The `hug` height of the card is `48 + 8 + 20 + 16`: the header's top padding counts 0.

- **Values and errors.** `start` and `end` are logical: they follow the node's effective direction (`rtl` swaps them). A value that is not a non-empty list is `expected a non-empty list of sides`; a side outside the four is `expected one of: start, end, top, bottom`; a side twice is `repeated side: <side>`; on the template root it is `not valid on the root`; before `formatVersion` 4 it is `only allowed with formatVersion 4`. All at the key's path. An expression is not accepted.
- **Cross axis** (`top`/`bottom` in a `row`; `start`/`end` in a `column`). The child's area reaches the frame's edge on the ignored side: `align` `start`/`end` put it at the edge, and `stretch` or `fill` grow it by that padding. The frame's cross `hug` is the largest of each child's cross size plus the paddings that child does not ignore.
- **Main axis** (`start`/`end` in a `row`; `top`/`bottom` in a `column`). Only the child at that end of its line counts: the first for `start`/`top` and the last for `end`/`bottom` (with `reverse`, the one at that edge; with `wrap`, per line). The line's padding on that side counts 0 for the content, the positions and the `hug`. The child stays in the flow: the `gap`, the `fill` share, `justify`, the baseline and the `hug` count it as any other child. A child in the middle of its line has no effect on the main axis. With `wrap`, the lines are broken against the padded content width first; the padding a line's end children ignore then gives that line more room for its `fill`s, its positions and the frame's `hug`, so it never changes where a line breaks.
- **Fit check.** On the ignored sides the box of the fit check is the frame's own box, so the child does not raise `content larger than the box`.
- **`align: "baseline"` and `wrap`.** With `align: "baseline"` or with `wrap` the cross-axis sides have no effect; the main-axis rule still applies per line with `wrap`.
- **No effect** in a `none` or `grid` parent, or on an absolute child (`position: "absolute"`, which already ignores the padding).
- **On a `repeat`.** The key on the `repeat` is inherited by the generated frame. On the root of the `repeat`'s `template` it is valid, and each row ignores the padding of the `repeat`'s `row`/`column` `layout` on those sides.
- **An older app or MCP** refuses the key with `unknown key: ignorePadding` at its path and never draws it wrongly; update the MCP before opening a library that uses it.

### Size-based screen layout

When the screen arrives **without geometry** (a backend JSON, for example), `layoutScreen` computes **sizes and positions** from each component's `sizing`. The input is a tree of nodes (type, values, children) plus the screen's roots; the output is the screen with each instance's rectangle.

The screen is the **root component**, in a column, with no padding or gap. The rules:

- **Spec per axis**: `sizing[axis]`, or `size[axis]` if missing. Every final size respects `minSize`.
- **`hug` is rounded up** (to the next integer), so the text does not wrap because of rounding. The rest stays exact.
- **A component with a slot** (a component with `slot`) has the slot's layout (`row`, `column` or `none`, with `gap`, `padding`, `align` and `justify`), which arranges the children. The `hug` of a component with a slot measures the **children already arranged**, so the card's height grows with the text it carries.
- **Several slots** (`formatVersion` 4): the node's `slot` is the slot of its children. Without geometry the slot of a new child follows `slotForPlacement` (the slot asked for, else the first that accepts the type and is not full); once the children have rectangles, each one goes to the slot it is stored in, else to the one the geometry gives (see "Several slots and default content").
- **`fill` on the main axis inside a `hug` parent, in the screen layout (without geometry)** has nowhere to take size from: the child **falls back to `hug`**. In a `hug` `column` this raises the warning `<id>: fill inside hug: using hug`; in a `hug` `row`, the `fill` width also falls back to `hug`, **without a warning**. On the cross axis of a `hug` `row`, the `fill` children receive the largest height of the other children.
- **The space in children order** (rule items 1 and 2 of #5491, as inside a component): on the main axis of a `row` (without `wrap`) each unweighted child gets what is left of the content after the earlier ones and the `gap`s up to it; on the cross axis (a `column`'s width) it gets the whole content. A px or `hug` child is cut to that space and a `hug` text wraps within it; the space wins over the floors. Two fixed 136 children in a 200 `row` with `gap` 8 give 136 and 56, and two 136-high children in a 200-high `column` with `gap` 8 give 136 and 56 (the cut holds on both axes).
- **`stretch` only affects `hug` children** (a fixed-size child keeps its own). A `hug` child in a `column` is limited to the content width.
- **An invisible slot** (`visible` false) **ignores the children** on the screen path (`layoutScreen` and the viewer), with the warning `<id>: invisible slot: children ignored`. A child _marking_ of a hidden slot is kept instead (see "Several slots and default content").
- **An empty slot** counts only the slot's **padding**. (A card without actions ends up with the frame's `gap` extra at the bottom: a known issue.)
- **`none`** in a slot puts each child at the content's corner, without stacking. (With `align`/`justify` the `none` slot aligns the children in the slot's box, here too and in **Arrange**.)
- **`grid`** in a slot (`formatVersion` 4) arranges the children in the grid's cells (the four track keys, `gap`, `lineGap`, `padding`, `reverse`, `align` and `justify` in the cell): **each child takes up one cell** (the child marking has no `span`), keeps its size (`stretch` makes it take up the cell) and the flow lines have the extent of the largest child. It applies in `layoutScreen`, in `arrange` and in the app's Arrange. The new child of a marking with a grid slot goes into the **next free cell**: the first, in placement order, whose rectangle does not overlap any child; with all occupied, the first of the line after the last one.
- **`wrap`** in a `row`/`column` slot splits the children into lines by natural size on the main axis (the slot's space, or only the `maxPerLine` when the component is `hug` on that axis) and arranges each line as a slot without `wrap`; the lines stack with the `lineGap`, and the component's `hug` measures their sum. Children beyond `maxLines` lines get no rectangle, with the warning `<n> children outside maxLines: <component id>`.
- Content larger than the screen **warns** (`screen: content taller than the screen height`) and **neither clips nor refuses**.

### Screen anchors

A screen root can sit **outside the flow**, anchored to the screen (the bottom bar, the floating button, a modal sheet). A root without an anchor enters the column; one with an anchor is positioned by the anchor and by the `margin`.

| Anchor                                 | Position                            |
| -------------------------------------- | ----------------------------------- |
| `top-start`, `top`, `top-end`          | At the top, left, center, right.    |
| `start`, `center`, `end`               | At mid-height, left, center, right. |
| `bottom-start`, `bottom`, `bottom-end` | At the bottom, left, center, right. |

Anchors with `start` and `end` are **logical**: the table applies in `ltr`; in an `rtl` screen (`LayoutScreen.direction`), `start` is the **right** and `end` the left (see "Reading direction"). `top`, `center` and `bottom` do not change.

- `margin` (px, default 0) is the distance from the edges touched by the anchor. A root with `margin` and no `anchor` is a problem in the source: `margin is only valid with anchor`, at the root's `margin` path.
- On an anchored root, `fill` takes up the screen **minus the margin on both sides**; `hug` uses the content; px is px.
- A root can have a **scrim**: a component's type (`sdui-scrim`) drawn below the root, covering the whole screen. Its instance goes right before the root, with the id `<root id>#scrim`, with the fields' default values.
- What declares the roots, the anchors and the scrim is the specialization's **source** (`origins`, see [`SPEC-FORMAT.md`](SPEC-FORMAT.md)).

### Test case: the `hug` supporting text inside a `hug` column

A card (`fill` × `hug`) with a supporting text (`hug` in height, `fill` in width) inside a column (`fill` × `hug`), followed by another card. With a longer supporting text, the card, the column that contains it and the next sibling **grow by the same amount** (the height of the extra lines; in the test, with Node's approximate measurement, 80 px), and the width does not change. Nobody needs to tell the card how much it is worth.

The test that proves it is `tests/model/components/layout.test.ts` (group "Material 3 card inside a column", `the height of the card and the column grow with the body, and the sibling moves down by the same amount`). It also checks that the actions slot's button is at the card's bottom-right corner (`justify: end`), with 16 px of padding.

### Test case: `fill × hug` multi-line text inside a `hug` column

A column (`hug` × `hug`, `gap` 0, `padding` 0) with a long text (`fill` × `hug`, five lines at 393 px) followed by a short one, laid out at the left edge of a 393 px wide image. The `hug` column asks for the width of its children's single line, which is wider than the image, so the image's edge (or, for a column nested in another `hug` column, the room its parent gave it) limits it to 393 px. The long text then gets 393 px, is **measured again at that width** and is as tall as its lines (the same height as in a column fixed at 393 px); the short text sits right under it and the column is as tall as both. The width a `hug` column is cut to never goes below what its children cannot shrink under, so an unbreakable piece is not cut. The whole thing converges in one layout call (the passes loop), with no extra undo entry.

The tests that prove it are `tests/model/hugFillReflow.test.ts` (the model, the nested variant, the shrink back after editing the text to one line, and the same tree through `layoutScreen`) and `tests/mcp/hugFillReflow.test.ts` (a `create_tree` batch gives the same rectangles as the column fixed at 393 px and no `component-overflow` item).

### Two ways to lay out

- **`layoutScreen`** (above): a screen without rectangles; computes sizes and positions. It feeds the screens coming from an external source.
- **`arrange`** (`arrange.ts`): instances that **already have a rectangle**; the slot's `layout` only **positions** the children (order among siblings, `gap`, `padding`, `align`, `justify`), rounding to whole px, and writes the rectangles. The rectangle remains the source of truth; the layout is an editing tool. A slot without a layout (or `none`) leaves the children where they are. With `grid`, `arrange` and Arrange write the children into the cells (see "Size-based screen layout"). With `wrap`, `arrange` and the app's Arrange put the children in lines (`lineGap`, `maxPerLine`, `justify` and `reverse` per line); children beyond `maxLines` lines stay where they are. The "Arrange" action in the app is from phase B3. Arrange reads each child's **stored slot** (the geometry only for a child without one) and clamps a child into the **image only**, never into its parent's rectangle: a child that the layout puts past the slot's edge stays there, still its child, drawn cut by the slot's `clip`, and the drawing reports `component-overflow` unless the slot declares `childOverflow: "intended"`.

## Reading direction (`formatVersion` 4)

The instance is drawn **left to right** (`ltr`, the default) or **right to left** (`rtl`, Arabic, Hebrew, Persian). What says the direction is whoever instantiates: `instantiate`, `measureComponent`, `layoutScreen` and `arrange` receive `direction` (`"ltr"` or `"rtl"`), and the screen without geometry declares it in `LayoutScreen.direction` (the source, in `origins[].screen.direction`; see [`SPEC-FORMAT.md`](SPEC-FORMAT.md)). The component **has no language**: it only follows the direction it receives.

The `Screen` that `layoutScreen` returns carries the direction in `Screen.direction` (only `"rtl"`; in `ltr` the key does not exist): whoever draws the screen (the `ScreenRenderer`, in the viewer) uses it to instantiate the inside of each component, so that the boxes and the inside mirror together. The `ScreenRenderer.update`'s `direction` option, if given, wins over the screen's.

The final position remains **physical**: each node's rectangle carries the `x` measured from the **left** edge. The scene and the four renderers (Konva in the app, the MCP's raster, the embeddable viewer and the arrangement) know nothing about direction; only the text (`TextStyle.direction`, `"rtl"` when the node reads right to left) and the mirror (`mirror`, the matrix `[-sx, 0, 0, sy, x + w, y]`) reach them.

| Part of the format                                                         | What changes in `rtl`                                                                                                                                 |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layout: row` (and each line of a `wrap`)                                  | Runs right to left: the first child is on the **right** and `justify: start` packs to the right.                                                      |
| `layout: column`                                                           | Still stacks top to bottom; `align: start` aligns to the **right** and, with `wrap`, the columns stack right to left.                                 |
| `layout: none` with `align`/`justify`                                      | The `justify` (horizontal) mirrors (`start` is the right); the `align` (vertical) does not change.                                                    |
| `layout: grid`                                                             | The tracks are filled right to left (in the horizontal grid, the flow lines).                                                                         |
| `anchors`                                                                  | `start` is the **right** edge and `end` the left; `left`, `right`, `top`, `bottom`, `centerX` and `centerY` do not change.                            |
| `font.align`                                                               | `start` (the default) draws on the right and `end` on the left; `left`, `center`, `right` and `justify` do not change.                                |
| `icon` and `path` with `mirror`                                            | The node is flipped horizontally inside its box.                                                                                                      |
| Screen anchors                                                             | `top-start`, `start` and `bottom-start` go to the right; `top-end`, `end` and `bottom-end`, to the left (`top`, `center` and `bottom` do not change). |
| `padding`, the vertical axis, `wrap-reverse` in a `row` and its cross axis | Nothing changes: the `padding` is **physical** (`[top, right, bottom, left]` as always).                                                              |

- **`reverse` composes with the direction.** In an `rtl` `row`, `reverse` runs left to right again, like `row-reverse` with `direction: rtl` in CSS: the two together cancel out.
- **Asymmetric indentation that follows the direction** comes from a condition, because the `padding` is physical: `"padding": { "$if": { "$direction": "rtl" }, "then": [0, 8, 0, 16], "else": [0, 16, 0, 8] }`.
- **In `ltr` nothing changes.** A component without `direction`, without `$direction` and without `mirror` draws exactly as before; `font.align` `start` in `ltr` is the usual `left`.
- **`$direction` also in `sizing`.** The `{ "$direction": "rtl" }` condition in an axis of `sizing` sees the instance's direction, in the measures (`fit_marking`, the creation, Arrange) and in `layoutScreen` (the screen's direction), so a component whose width depends on the direction is measured on the branch it draws.

### Logical anchors: `anchors.start` and `anchors.end`

On the horizontal axis of a `none` frame, `start` is the edge where reading begins and `end` the opposite one: in `ltr` they are `left` and `right`; in `rtl`, `right` and `left`. `left` and `right` remain **physical** and, with both sides (one logical and one physical) falling on the same side, the **physical one wins**.

```json
{
  "type": "icon",
  "name": "chevron",
  "width": 24,
  "height": 24,
  "anchors": { "end": 8, "centerY": true },
  "mirror": true
}
```

- `start` together with `left` on the same node is an error (`anchors.start: cannot be combined with left`), and so is `end` together with `right` (`anchors.end: cannot be combined with right`). `start` with `right` (or `end` with `left`) is **not** an error: they are different sides in `ltr`.
- In a `formatVersion` lower than 4: `anchors.start: only allowed with formatVersion 4` (likewise `anchors.end`), at the key's path.

### `direction` on a node: fixing the subtree's direction

Any node (except the `repeat`) accepts `direction`, **literal** `"ltr"` or `"rtl"`: a phone number, an email address, a piece of code or a media controls bar that must stay in the same order in any language.

```json
{
  "type": "frame",
  "name": "phone",
  "direction": "ltr",
  "layout": { "type": "row", "gap": 4 },
  "children": [{ "type": "text", "text": { "$field": "fone" } }]
}
```

- The node **itself** is placed by the parent in the parent's direction (it is a child like the others); what is **inside** it follows the direction it fixes.
- In a `slot` node, "inside" is only the subtree of the template itself: the child markings that the screen puts in the slot follow the screen's direction, because each one is instantiated by whoever instantiates the screen, with its direction.
- In the `repeat`, `direction` remains the stacking of the rows (`"row"`/`"column"`, in every version): to fix the reading direction of the rows, put the `direction` on the `template`'s frame or on a frame around the `repeat`.
- A value outside the set: `expected one of: ltr, rtl`. In a `formatVersion` lower than 4: `direction: only allowed with formatVersion 4`, at the node's path.

### The `$direction` condition

`{ "$direction": "rtl" }` (or `"ltr"`) applies wherever a condition applies (`$if`, `visible`, `$and`, `$or`, `$not`) and is true when the **effective direction of the node the condition is in** is that one — the node's own, when it fixes it with `direction`, otherwise the inherited one. It serves what does not mirror by itself: `padding`, an asymmetric corner radius, a different path `d`, a supporting text.

```json
{
  "type": "rect",
  "cornerRadius": {
    "$if": { "$direction": "rtl" },
    "then": [8, 0, 0, 8],
    "else": [0, 8, 8, 0]
  }
}
```

### `mirror`: flipping what points

An arrow, a chevron, an "undo", a speech bubble with a tail: their drawing flips horizontally in `rtl`. A clock, camera or person icon does not.

- **In the icon set** (`mapping-icons` `formatVersion` 2), each icon carries `mirror?: boolean` (default `false`): whoever mirrors is marked once, in the set, and every component benefits.
- **On the node.** `mirror` on the `icon` node wins over the set's; `mirror` on the `path` node (default `false`) is the way to mirror a path written inside the component. Both accept a boolean expression.
- **Only what the template marks mirrors.** The `image` node does not mirror (there is no `mirror` on it) and a `path` without `mirror` stays as it is. In `ltr`, `mirror` does nothing.
- **`clipPath.mirror`.** A frame's `clipPath` has its own `mirror` (default `false`): in `rtl` the clip path flips inside the frame's box, with the direction the frame fixes (see "Clip path on a frame: `clipPath`").
- The mirror is drawing only: the node's box, the measurement and the layout do not change.

## Anchor (`formatVersion` 4)

A marking can declare another marking in the **same space** as its **anchor** (`anchor` on the marking: side, alignment and offset). The relation belongs to the project (`docs/FORMAT.md`); the component takes care of two things: saying **how it prefers to attach** (the root's `anchor` key) and **reading the anchor** to draw what depends on it (the `$anchor.*` pseudo-fields), like a tooltip's arrow.

### `anchor` at the file root

```json
{ "anchor": { "side": "top", "align": "center", "offset": { "main": 4, "cross": 0 } } }
```

| Key            | Values                                                 | Default  | Description                                                                                                  |
| -------------- | ------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------ |
| `side`         | `top`, `bottom`, `start`, `end`                        | `top`    | Which side of the anchor the marking sits on (outside it). `start` and `end` follow the effective direction. |
| `align`        | `start`, `center`, `end`, `corner-start`, `corner-end` | `center` | The alignment along that side; `corner-*` puts the marking's **center** on the anchor's corner (see below).  |
| `offset.main`  | number or numeric expression                           | `0`      | The distance from the anchor's edge, in **component units** (negative overlaps).                             |
| `offset.cross` | number or numeric expression                           | `0`      | The offset along the side, in units (logical: see below).                                                    |
| `flip`         | boolean (`formatVersion` 7)                            | `false`  | The snap uses the **opposite** side when the declared one would pass the container (see below).              |

The `offset.cross` is **logical**: with `side` `top` or `bottom`, positive goes in the reading direction (to the right in `ltr`, to the left in `rtl`); with `start` or `end`, positive goes down. The `offset.main` is always the distance outward from the anchor's edge.

An `offset` axis can be an **expression** (`$switch`, `$if`, `$field`, the math of "Math and comparisons"), evaluated with the instance's values as the root `weight` is: `{ "offset": { "main": { "$switch": "style", "cases": { "large": -12 }, "default": -6 } } }` snaps a `large` instance and a `small` one at different offsets, in the app, the MCP batch and the drawing alike. An empty result, or one that is not a finite number, counts as 0, as an absent key does; `$container.*` is not valid there (the offset is read outside the drawing) and a `$token` takes the component's default tokens; any other value is `expected a number` at `anchor.offset.main` or `.cross`. A new instance reads the values it is created with (the batch's `create_marking`/`create_tree`) or, where there are none (the app's palette), the type's defaults.

Everything is optional (`anchor: {}` gives the defaults). They are the defaults of a marking that declares an anchor without saying the side, the alignment or the offset; what the marking says wins. The `offset` is in **units** (see "Units and density"): when applying, the container's density converts it to pixels (`componentAnchorDefaults(file, density)` returns the three defaults already in pixels). A value outside the set is an error (`expected one of: top, bottom, start, end`; for `align`, `expected one of: start, center, end, corner-start, corner-end`), and so is an unknown key; in a `formatVersion` 1 to 3 the error is `only allowed with formatVersion 4`, at the key's path (`anchor`).

#### `flip` (`formatVersion` 7)

With `"flip": true` the snap picks the side by the room there is: when the rectangle on the declared `side` would pass the container's edge on that axis (the bottom edge for `bottom`, the top for `top`, the physical left or right for `start`/`end`) and the **opposite** side (`top`↔`bottom`, `start`↔`end`) fits inside the container, the marking sits there; with no room on either side it keeps the declared one (and the usual clamp applies). A menu declared `bottom` under a field near the container's bottom opens above it, and opens below again when the field moves up. The choice is made again wherever the snap runs: Snap to anchor, Arrange, a moved anchor or container, a new instance; the offset and the alignment are the declared ones on whichever side is used. `$anchor.side` reads the side **used**, so a template that draws by the side (an arrow) follows the flip; the `anchor.side` stored on the marking is never changed. A component without `flip` behaves as before. `flip` before `formatVersion` 7 is `only allowed with formatVersion 7`, and a value that is not a boolean is `expected a boolean`, both at `anchor.flip`.

#### Corner alignment (`corner-start` and `corner-end`)

With `align: "corner-end"` (or `"corner-start"`) the marking's **center** sits on the anchor's corner instead of its edge sitting along the side, so it stays there while the marking grows. It is how a Badge on a bare icon (no background) is declared: the count grows from `3` to `12` to `99+` and the center stays on the icon's top-end corner. `corner-start` and `corner-end` are `formatVersion` 4 values (no new component version) and are also valid on the marking's own `anchor.align` (project schema v22; `docs/FORMAT.md`, "Fields of v22").

```json
{ "anchor": { "side": "top", "align": "corner-end" } }
```

- On `top`/`bottom`, the center x is the anchor's start edge (`corner-start`) or end edge (`corner-end`), in the reading direction (`corner-end` is the right edge in `ltr` and the left one in `rtl`), and the center y is the anchor's top (`top`) or bottom (`bottom`) edge.
- On `start`/`end`, the center x is that side's edge and the center y is the anchor's top (`corner-start`) or bottom (`corner-end`) edge. `top` + `corner-end` and `end` + `corner-start` are the same point.
- `offset.main` then moves the center **outward** from the corner (negative inward) and `offset.cross` moves it **along** the side, as above, in units × density. Without offsets the center is exactly on the corner.
- The rectangle comes from the marking's current size, so **Snap to anchor** (and Arrange, which fits the marking to its content and then snaps) keeps the center on the corner at any width. The measured Icon Chip case (a badge against the outside of a circular background) keeps `end`/`start` with its measured offsets.

### The `$anchor.*` pseudo-fields

The template reads the anchor as it reads a field, with `{ "$field": "$anchor.x" }`. There are five names, which **are not fields of the type** (the library validator accepts them without the type declaring them, and they do not count as a cited field):

| Name             | Value                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `$anchor.side`   | The **logical** side declared on the marking (or, without `side`, the component's default): `top`, `bottom`, `start` or `end`. Text.           |
| `$anchor.x`      | The anchor's **center** on the horizontal axis, in units, relative to the corner of the instance's box. It can be negative or go past the box. |
| `$anchor.y`      | The anchor's center on the vertical axis, in units, relative to the corner of the instance's box.                                              |
| `$anchor.width`  | The anchor's width, in units.                                                                                                                  |
| `$anchor.height` | The anchor's height, in units.                                                                                                                 |

They apply in `$field`, `$switch`, `$eq`, `$has` and in the `formatVersion` 4 operations (`$sub`, `$add`…), and wherever those apply (`anchors`, `width`, `visible`, `fill`…). **Without an anchor all five are empty**: the `$field` falls back to the `default`, the `$switch`, to the `default` (or to the place's default), the `$has` is false. A field of the type with the same name never sees them (names with `$` do not exist as a field; the engine shadows them, like the `$index`). Any other `$anchor.*` is a validator error (`field does not exist: $anchor.foo`); in a `formatVersion` 1 to 3, `only allowed with formatVersion 4`.

The `$anchor.side` is the **logical** side (`start`/`end`), not the physical one: the direction already mirrors what the template positions by `anchors.start`/`end`, and choosing by the logical side keeps a single template for `ltr` and `rtl`. The numbers are in **units**, like every number in the template, and relative to the instance's box, so they work directly in `anchors`. A tooltip's arrow under the anchor's center:

```json
{
  "type": "rect",
  "name": "arrow",
  "width": 16,
  "height": 8,
  "visible": { "$eq": ["$anchor.side", "top"] },
  "anchors": { "left": { "$sub": [{ "$field": "$anchor.x" }, 8] }, "top": 40 }
}
```

Whoever instantiates hands the anchor to the engine through the `anchor` option (`InstantiateOptions`; `anchorValues`, in `componentValues.ts`, builds it from the rectangles and the density); `instantiate` and `measureComponent` read it.

**The measures read the anchor too.** Whoever measures an anchored marking passes the same anchor the drawing receives, so the size is the drawn one, in `sizing` as in the template: `fit_marking`, Arrange (from the rectangles it is arranging, in units) and the creation without `rect`. The creation measures once without the anchor, attaches that size to the anchor and then repeats (reads the anchor at the box it ended up in, measures, attaches again) until the size repeats, at most three measurements with the anchor; a size that depends on `$anchor.side`, `$anchor.width`, `$anchor.height` or the direction converges at once, and one that depends on `$anchor.x`/`$anchor.y` is born at the box it draws at (a size that never settles stops at the last measurement).

**Known limit.** A size that depends on `$anchor.x`/`$anchor.y` is measured at the box the marking has when it is measured. When something moves the marking afterwards (the snap that follows the app's Arrange on an anchored marking, the MCP batch's refit to the table rows, or a slot that places the child), the drawing reads the new box and the next Arrange measures there. A size that depends on `$anchor.side`, `$anchor.width`, `$anchor.height` or on the direction is exact.

### The `$container.*` pseudo-fields (`formatVersion` 4)

The template (and the `sizing`) reads the container the instance is in as it reads a field: `{ "$field": "$container.window" }`. The names **are not fields of the type** (the library validator accepts them without the type declaring them, and they do not count as a cited field):

| Name                | Value                                                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$container.width`  | The container's width **in units** (pixels divided by its effective density). A number.                                                                       |
| `$container.height` | The container's height in units. A number.                                                                                                                    |
| `$container.<set>`  | The container's class in the set `<set>` of the component's specialization (`containerClasses`), computed by the size or chosen on the container. A class id. |

They apply in `$field`, `$switch`, `$eq`, `$has` and the operations, and wherever those apply (`width`, `padding`, `visible`, a slot's `layout`, `sizing`…). **Without a class for the set, or on the canvas (no container), the field is empty**: the `$switch` takes its `default`. The empty cases are the canvas, floating markings, the Catalog and Palette preview, the Playground and the drawing proof outside its per-class passes. **A screen without an image (the viewer: `screenFromSource` and `screenFromFormat` screens) is its own container**: `$container.width` and `.height` are the screen's size (already in units) and `$container.<set>` is the class in `Screen.classes` (a computed set from the size, a chosen one from the `classes` the host or the format gives); the Catalog preview and the drawing proof draw a screen with `container: 'none'`, so they stay empty. Any other name is `field does not exist: $container.<name>`, and in a `formatVersion` lower than 4 the expression is `only allowed with formatVersion 4`. A `component` node and a slot's `fallback` pass the container on to the inner instance.

```json
{
  "type": "frame",
  "layout": {
    "type": "row",
    "padding": {
      "$switch": "$container.window",
      "cases": { "compact": 16 },
      "default": 24
    }
  },
  "children": []
}
```

The drawing follows the container: choosing a class or resizing the container redraws only the markings whose component reads the changed value (the cache compares what the component cites, not the whole container); the measures (`fit_marking`, Arrange, creation) read the same values the drawing does. **The library proof** (`validate_library`, level 3) draws a component that reads a set once without a container and once per class of each set it reads (the sum of the classes, not the product); a warning that only a class gives is prefixed `in container <set>=<class>:`. The example is `sdui-column` in `examples/libraries/sdui-backend/`: 16 px of padding in a `compact` container, 24 px in the others.

## Expressions and conditions

Almost every attribute accepts, in place of a literal, an **expression** over the annotation's fields.

The Catalog Playground draws them as the canvas does for a loose marking: it works on a scratch project in memory (a copy of the open project, or an empty one with the library applied) holding one marking with one annotation of the type, so the reserved values below have there what that marking gives them.

| Expression                                                                                | Result                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `{ "$field": "label", "default": "Button" }`                                              | The field's value. If the field is empty (`null`, missing or only whitespace), the `default` applies; without a `default`, the attribute's default applies.                                                                                                                                                                                                                                                        |
| `{ "$if": <condition>, "then": …, "else": … }`                                            | `then` if the condition holds; otherwise `else` (optional; without it the attribute's default applies). `then` and `else` are expressions.                                                                                                                                                                                                                                                                         |
| `{ "$switch": "variant", "cases": { "a": …, "b": … }, "default": … }`                     | The case whose name is the field's value; `default` (optional) if there is no such case or the field is empty.                                                                                                                                                                                                                                                                                                     |
| `{ "$concat": ["R$ ", { "$field": "preco" }] }`                                           | Text only: joins the parts (numbers become text).                                                                                                                                                                                                                                                                                                                                                                  |
| `{ "$add": […] }`, `{ "$mul": […] }`, `{ "$sin": … }`…                                    | `formatVersion` 4. Number math (see "Math and comparisons").                                                                                                                                                                                                                                                                                                                                                       |
| `{ "$rows": "items" }`, `{ "$size": "width" }`                                            | `formatVersion` 4. The number of rows of a `table` field and the width or height of the instance (see "Math and comparisons").                                                                                                                                                                                                                                                                                     |
| `{ "$length": <text> }`                                                                   | `formatVersion` 4. The number of characters of a text (empty text, 0); a number, so it applies wherever `$rows` does (see "Text operations").                                                                                                                                                                                                                                                                      |
| `{ "$charAt": [<text>, <index>] }`, `{ "$slice": […] }`, `$upper`, `$lower`, `$trim`      | `formatVersion` 4. Text operations: one character, a substring, upper case, lower case and trimmed text; valid wherever `$concat` is (see "Text operations").                                                                                                                                                                                                                                                      |
| `{ "$join": { "field": "points", "template": …, "separator": " " } }`                     | `formatVersion` 4. Text only: the rows of a `table` field joined into one text, the `template` evaluated per row with the row's columns and `$index`; valid wherever `$concat` is, a `repeat`'s `template` included (it then reads the current row's sub-table; see "Joining the rows of a table: `$join`").                                                                                                       |
| `{ "$sum": { "field": "slices", "template": { "$field": "value" }, "range": "before" } }` | `formatVersion` 4. Number only: the sum of the `template` over the rows of a `table` field; `range` `before` or `through` is the running sum inside a `repeat` over the same table (see "Summing the rows of a table: `$sum`").                                                                                                                                                                                    |
| `{ "$lines": "msg" }`                                                                     | `formatVersion` 4. The number of **measured** lines of the `text` node named `msg` (see "Math and comparisons" and "Height from content").                                                                                                                                                                                                                                                                         |
| `{ "$token": "primary" }`                                                                 | `formatVersion` 4. The value of the specialization's token in the drawing's mode (see "Design tokens (`$token`)"). Only where a color, number or font family is expected.                                                                                                                                                                                                                                          |
| `{ "$provided": "content-color", "default": { "$token": "on-surface" } }`                 | `formatVersion` 4. The value that an ancestor offers through its slot's `provide`, or that an enclosing frame or `component` node of the drawing offers through its `provide` (only in a color position); with no ancestor offering it, the `default` applies (an expression), and without a `default`, the attribute's default (see "Provided values (`provide`, `$provided` and `inherit`, `formatVersion` 4)"). |
| `{ "$tokenNamed": { "$field": "cor" }, "default": { "$token": "on-surface" } }`           | `formatVersion` 4. The token a **field value** names (see "A token named by a field value (`$tokenNamed`)"); only where a color or a font family is expected. With no such token the text itself, when it is a color or a family, else the `default`.                                                                                                                                                              |
| `{ "$placeholder": "label" }`                                                             | `formatVersion` 4. Text only: the field's `placeholder`, **on the editor canvas only**; `""` everywhere else (see "Placeholder and readable ink").                                                                                                                                                                                                                                                                 |
| `{ "$inkOn": { "$field": "color" } }`                                                     | `formatVersion` 4. Color only: a text color with contrast 4.5:1 or more over the color inside, keeping its hue (see "Placeholder and readable ink").                                                                                                                                                                                                                                                               |

```json
{
  "text": { "$concat": [{ "$field": "label" }, " (", { "$field": "count" }, ")"] },
  "visible": { "$has": "label" },
  "fill": { "$switch": "variant", "cases": { "filled": "#6750A4" }, "default": "none" }
}
```

**Conditions** (`$if`, `visible`, `italic`): an object with **one** operator.

| Condition                                  | True when                                                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `{ "$field": "selected" }`                 | The field is "truthy" (truthiness, below).                                                               |
| `{ "$eq": ["variant", "ghost"] }`          | The field equals the value (compared as text; an empty field is never equal).                            |
| `{ "$has": "label" }`                      | The field is not empty.                                                                                  |
| `{ "$not": <condition> }`                  | The condition is false.                                                                                  |
| `{ "$and": [<condition>, …] }`             | All hold.                                                                                                |
| `{ "$or": [<condition>, …] }`              | Any holds.                                                                                               |
| `{ "$gt": [a, b] }`, `$gte`, `$lt`, `$lte` | `formatVersion` 4. Number comparison; an operand with no value gives false (see "Math and comparisons"). |
| `{ "$direction": "rtl" }` (or `"ltr"`)     | `formatVersion` 4. The **node's effective** reading direction is this one (see "Reading direction").     |
| `{ "$startsWith": [<text>, <text>] }`      | `formatVersion` 4. The first text starts with the second (see "Text conditions").                        |
| `{ "$valueKind": [<text>, "<kind>"] }`     | `formatVersion` 4. The trimmed text is of that kind (see "Text conditions").                             |

**`$field` in a condition reads the field by truthiness**, never as text: the field is true when it is not empty and the value, ignoring case, is not `""`, `"não"`, `"nao"`, `"no"`, `"false"`, `"0"` or `"off"`; a number is true when different from 0. This is how booleans work: **a boolean is an `enum` field with `["sim", "não"]`**, and `{ "$field": "selected" }` holds for `sim`. The same applies in `visible: { "$field": "x" }`. The operators `$eq`, `$has`, `$not`, `$and`, `$or`, `$direction`, `$startsWith`, `$valueKind`, `$gt`, `$gte`, `$lt` and `$lte` can appear directly in `visible` and `italic`; `$field` stays an expression.

**Repeat over the columns of a table: `columns` (`formatVersion` 4).** A table field with `customColumns` or `sections` (`docs/SPEC-FORMAT.md`) has columns the user chooses (stage #5100), so a drawing cannot name them. A `repeat` takes `"columns": "<table field>"` in place of `field` and `count` (exactly one of the three) and draws **one copy of its `template` per resolved column**, in order: the annotation's own list, else its style's, else the declared columns. Inside the `template`, `{ "$column": "name" | "id" | "type" | "index" | "value" }` reads the column:

```json
{
  "type": "repeat",
  "columns": "items",
  "direction": "row",
  "template": {
    "type": "frame",
    "children": [
      { "type": "text", "text": { "$column": "name" }, "font": { "weight": 600 } }
    ]
  }
}
```

- **`name`, `id`, `type`, `index`.** The column's name, its id (a declared column's `key`), its type (`string`, `number` or `boolean`) and its position from 0 (text for the first three, a number for the last).
- **`value`: the current row's cell.** In the `template` of a `repeat` by `field` over **the same table** (the column header row and the data rows of one table), a `columns` `repeat` reads `{ "$column": "value" }` as that row's cell in each column: the text or the number; a boolean cell is `"true"` or `"false"`; an empty cell, `""`. Anywhere else `value` is empty.
- **`$column` only inside a `columns` `repeat`'s `template`** (`$column is only valid inside a repeat over columns`), and `$index` there is the column's position as in any `repeat`.
- **The field** must be a `table` field of the type (the library validator says so as for `field`); a `columns` `repeat` over a table that has neither `customColumns` nor `sections` has no columns to draw.
- `columns` in a `formatVersion` lower than 4 is an error (`only allowed with formatVersion 4`, at the key's path); it counts toward the same 1000 rows of each `repeat` and 2000 in all.

An expression that cites a field that the **type does not declare** is a library validator error (the drawing cannot find the value); a type field that the drawing does not use is a warning (the drawing is the `template`, the root `weight` and the root `sizing`: a field read only by the `sizing` or the `weight` counts as used), **unless the type's `code` uses it**: a key of `params` or of `values`, the `field` of `variants` (or of its cases) or a whole word of the `notes` (this is the case of `width`, `height`, `weight` and `contentDescription`, which become a modifier or an argument in the code and do not change the drawing).

### A dotted path into an `object` field (`formatVersion` 4)

An `object` field of the type (specialization `formatVersion` 35) holds a nested object, and the component reads it with a **dotted** `$field`: `{ "$field": "variant.category" }`. `$has`, `$eq`, `$switch` (`{ "$switch": "variant.kind", "cases": { … } }`) and the boolean `$field` take the same path.

- The first part resolves as a field name does today (inside a `repeat`, the innermost row's column shadows the type's field, see "Repeat"); each next part is an inner key of the object.
- An absent part reads as absent, so the `default` applies; a dotted path on a value that is not an object is absent too.
- The component's `formatVersion` stays 4: a dotted path is a new accepted value, not a new key. An older MCP finds no field with that name and draws the `default`.

### The `$style.name` pseudo-field (`formatVersion` 4)

The template (and the `sizing`) reads the name of the annotation's style as it reads a field: `{ "$field": "$style.name" }`. It is **not a field of the type** (the library validator accepts it without the type declaring it, and it does not count as a cited field). A marking whose annotation has a style (stage #4147) gives the style's name; **without a style the field is empty**, and so it is in the Catalog and Palette preview and the drawing proof, which have no annotation, and in the Playground while its scratch annotation has no style. It applies wherever a field does (`$field`, `$switch`, `$eq`, `$has`, `text`, `visible`, `sizing`…), and a `component` node and a slot's `fallback` pass it on to the inner instance. The measures (`fit_marking`, Arrange, creation) read the same value the drawing does. It is the only `$style.*` name: another one is `field does not exist: $style.<name>`, and in a `formatVersion` lower than 4 the expression is `only allowed with formatVersion 4`.

```json
{ "type": "text", "text": { "$field": "$style.name", "default": "" } }
```

### The `$sibling.*` pseudo-fields (`formatVersion` 5)

A materialized child knows where it sits among its siblings (stage #5491, `component (provisional)`). The template (and the `sizing`) reads it as it reads a field: `{ "$field": "$sibling.index" }`. There are four names, which **are not fields of the type** (the library validator accepts them without the type declaring them, and they do not count as a cited field):

| Name             | Value                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `$sibling.index` | The child's place, from 0.                                                                                 |
| `$sibling.count` | How many siblings there are, the child included.                                                           |
| `$sibling.first` | `1` for the first sibling, `0` otherwise: a number, so `$field`, `$if` and `visible` read it as a boolean. |
| `$sibling.last`  | `1` for the last sibling, `0` otherwise.                                                                   |

The **siblings** are the markings with the same parent **and the same slot** (a child with no stored slot is in the one the component has), in array order, which is the drawing order. A child of another slot of the same parent counts apart. A screen without geometry gives the same to an instance from its parent's children list. **A root has no siblings**: the four are empty, the `$field` takes its `default` and a `$switch` its `default`.

```json
{
  "type": "rect",
  "cornerRadius": {
    "$if": { "$field": "$sibling.first" },
    "then": [12, 0, 0, 12],
    "else": { "$if": { "$field": "$sibling.last" }, "then": [0, 12, 12, 0], "else": 0 }
  }
}
```

This is Material 3's `SegmentedButtonDefaults.itemShape(index, count)`: the first segment rounds its start, the last its end, the middle ones are square. The drawing (the app, the `render_*` PNG) and Arrange's measure read them, and `get_code_hints` gives the same numbers per node as `position: { index, count, first, last }` (`first` and `last` are booleans there), so the code takes `itemShape(index, count)` from the hint instead of counting. Any other `$sibling.*` is the error `field does not exist: $sibling.<name>`; in a component `formatVersion` lower than 5, `only allowed with formatVersion 5`.

### The `$slot.*` pseudo-fields (`formatVersion` 7)

A slot's `provide` also offers its values **by name** to the child markings (stage #5493, `component (provisional)`): a number, a text or a color, each one resolved in the parent (its fields). The child reads one as it reads a field, in any position of the template, of `sizing` and of `weight`: `{ "$field": "$slot.<name>", "default": … }`. `$slot.<name>` is **not a field of the type** (the library validator accepts it without the type declaring it, and it does not count as a cited field); `<name>` is a name the parent's `provide` offers (letters, digits, `_` and `-`).

- **The nearest wins, per name.** The ancestor markings are walked from the nearest up; the first whose offer to the child (the marking-wide one plus the scoped one of the child's slot, see "Scoped to one slot") has the name gives its value, and one that offers nothing is crossed (as `$provided` does). It is empty with none: at the root, in the Catalog and the Playground, and in a drawing proof, the `$field` takes its `default`.
- **The value is whatever the parent offers:** a text that is not blank or a finite number (anything else offers nothing). A color is a text, so it reaches `$slot.<name>` and, as before, `$provided`.
- **`$provided` does not change:** it stays a color read, with its texts unchanged. `$slot.*` reads every value the slot offers, color or not.
- **Everything measures with them**, as with `$container.*`: the drawing, Arrange (`arrange_marking`), `fit_marking` and the creation size read the child with the parent's offers. Changing a parent's field that changes an offered value redraws and lays out again only the children that read that name.

```json
{ "type": "rect", "width": { "$field": "$slot.width", "default": 40 }, "height": 8 }
```

In a version before 7, `$slot.*` is the error `only allowed with formatVersion 7`, at the key's path.

### The `$author.*` and `$editor.*` pseudo-fields (`formatVersion` 4)

The template (and the `sizing`) reads who created the marking and who last edited it, as it reads a field: `{ "$field": "$author.name" }`. They are **not fields of the type** (the library validator accepts them without the type declaring them, and they do not count as cited fields). Six names exist, all text, read from the `created` and `edited` stamps of the marking (or arrow) that owns the annotation (stage #4196):

| Name                                              | Value                                                                                                                                                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$author.name`                                    | The creator's current name: the profile with that email in the project's people, else the name stored.                                                                                                      |
| `$author.mention`                                 | The creator as a mention: `@Name` in plain text, and a chip in a `markdown` run item (see "Rich text").                                                                                                     |
| `$author.date`                                    | The creation date as `YYYY-MM-DD`, in the local time zone of the machine that draws.                                                                                                                        |
| `$editor.name`, `$editor.mention`, `$editor.date` | The same for the last edit, **only when it was made by someone other than the creator** (same email, any case, is the creator). Without `edited.by`, the date stays and the name and the mention are empty. |

Each is **empty when unknown**: a marking without stamps, and the Catalog, the Palette preview and the drawing proof, which have no project (the Playground's scratch marking is authored by the session's person; without one, as on the home screen, only the names and mentions are empty there and the dates are filled), so write a `default` and make the drawing look right that way too. The date is not localized, so the app and the MCP draw the same text. They apply wherever a field does (`$field`, `$switch`, `$eq`, `$has`, `text`, `visible`, `sizing`…), and the measures (`fit_marking`, Arrange, creation) read the same values the drawing does. A `component` node does **not** pass them on to the inner instance; a library that wants them there passes them as a prop. There is no photo name: the chip draws the person's face. Another `$author.<x>` or `$editor.<x>` is `field does not exist: $author.<x>`, and in a `formatVersion` lower than 4 the expression is `only allowed with formatVersion 4`. The component `formatVersion` does not change, so **an older app refuses a library that uses them** (`field does not exist`).

```json
{ "type": "text", "text": { "$field": "$author.date", "default": "" } }
```

### Math and comparisons (`formatVersion` 4)

In `formatVersion` 4 expressions **compute**. Each operand is a number expression: a literal, `$field`, a numeric `$token`, another operation, `$if` or `$switch`. The operations apply wherever a number applies (sizes, `gap`, `padding`, `opacity`, `cornerRadius`, `font.size`…) and inside `$concat`.

| Operation                                        | Result                                                                                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ "$add": [a, b, …] }`, `{ "$mul": [a, b, …] }` | Sum and product of 2 or more operands.                                                                                                         |
| `{ "$sub": [a, b] }`, `{ "$div": [a, b] }`       | Exactly 2 operands.                                                                                                                            |
| `{ "$mod": [a, b] }`                             | Remainder with the **sign of the divisor** (`((a % b) + b) % b`): `-1 mod 12` is `11`.                                                         |
| `{ "$round": a }`, `$floor`, `$ceil`, `$abs`     | One operand.                                                                                                                                   |
| `{ "$min": [a, b, …] }`, `{ "$max": [a, b, …] }` | The smallest and the largest of 2 or more.                                                                                                     |
| `{ "$clamp": [value, min, max] }`                | The value clamped to the range.                                                                                                                |
| `{ "$sin": a }`, `{ "$cos": a }`                 | Sine and cosine, with `a` in **degrees**.                                                                                                      |
| `{ "$ln": a }`, `{ "$log": [a, base] }`          | Natural logarithm (Kotlin's `ln`) and logarithm in a base (`{ "$log": [100, 10] }` is 2). `a ≤ 0`, `base ≤ 0` or `base = 1` give **no value**. |

```json
{ "width": { "$mul": [{ "$field": "progress" }, 200] } }
```

- **No number, no value.** An empty operand, or one whose trimmed text is not a number (the comma does not count: `"0,5"` is not a number), makes the operation **produce no value**, like an empty `$field` without `default`: the default for that spot applies. Division and remainder by zero too. The drawing does not warn; the validator rejects a **literal** operand that is not a number (`template.width.$add[1]: must be a number`) and a wrong arity (`template.width.$sub: needs 2 operands`).
- **Number in text.** In `$concat` and in `text`, a non-integer number comes out with up to 6 decimal places, without trailing zeros (`0.1 + 0.2` becomes `0.3`, not `0.30000000000000004`); an integer comes out as usual.
- **Comparisons** are conditions: `{ "$gt": [a, b] }`, `$gte`, `$lt` and `$lte`, each with two number operands. They apply in `$if`, `visible`, `$and`, `$or` and `$not`; an operand with no value gives **false**. `$eq` remains `[field, value]`.
- **`$rows` and `$size`.** `{ "$rows": "<table field>" }` is the field's **number of rows** (no rows, 0); the library validator rejects a field that is not a `table` of the type (`$rows counts the rows of "titulo", which is a string field of type "tabela", not a table`). `{ "$size": "width" }` or `"height"` is the **instance's width or height**, in image px (the marking's rectangle): this is what lets a carousel or a bar follow the available width, and `left: { "$mul": [{ "$size": "width" }, 0.5] }` follows the marking as it is resized. In the drawing proof and in the instance's `hug` measurement (`measureComponent`), the component's `size` applies. `$size` with another value is an error (`template.width.$size: expected "width" or "height"`).
- **`$lines`.** `{ "$lines": "<text node>" }` is the **number of measured lines** of the `text` node with that `name` (at most `maxLines`; empty text, 0). It applies wherever a number applies and in comparisons (`{ "$gt": [{ "$lines": "msg" }, 1] }`). The name must be that of a unique `text` node of the template: `text node "msg" does not exist` and `more than one text node "msg"` are validation errors, at the `$lines` path; inside a `repeat` the node of the same row applies (from outside the `repeat`, citing a node that is inside it is an error: `text node "cell" is inside a repeat`). `$lines` inside the cited node itself (in its `width`, for example) is an error (`the node cannot depend on its own lines`). See "Height from content".
- **Cited fields.** The fields inside an operation, a `$rows` or a comparison count for redrawing as in any other expression. `{ "$field": "$index" }` (the row index of a `repeat`) is not a field of the type.
- **Compute instead of enumerating.** Do not write a `$switch` with dozens of cases over a number (nor one `$eq` per value): use the math. In a `formatVersion` lower than 4, each new key is the error `only allowed with formatVersion 4`, at its path (`template.width.$mul`).

### Text conditions (`formatVersion` 4)

Two conditions decide by the **text** of a value, so a drawing can highlight a section row or color a value by what it is. They are valid wherever a condition is (`visible`, `$if`, `$and`, `$or`, `$not`, `italic`).

- **`{ "$startsWith": [<text>, <text>] }`** is true when the first text starts with the second. Both operands are read like `$concat` parts (any text expression; a number becomes its text). The comparison is case-sensitive and does not trim. An empty first or second text gives false.
- **`{ "$valueKind": [<text>, "<kind>"] }`** is true when the text, trimmed first, is of that kind. The kind is a literal among `quoted` (starts and ends with `"`), `number` (`42`, `-1.5e3`), `boolean` (`true` or `false`), `variable` (a name in single braces, letters, digits, `_`, `.`, `$` or `-` (`{userId}`, `{user.id}`), or anything in double braces (`{{name}}`)), `text` (anything else) and `link`. An empty text gives false for every kind; a kind outside the list is a validation error (`expected one of: quoted, number, boolean, variable, text, link`).
- **The `link` kind.** True when the trimmed text is a link that opens: what `action.open` accepts (an absolute `http(s)://` address or a `mapping://` reference; `https://`, `https://exa mple.com`, `#anchor`, `example.com` and a text with a control character are not). It is **not exclusive**: it is tested on its own, so `https://example.com` is `link` and also still `text`, and the other kinds give what they gave. Use it to draw a row as a link exactly when it opens. An app or MCP from before this kind refuses it with `expected one of: quoted, number, boolean, variable, text`.
- **Older apps.** In a version lower than 4 each key is `only allowed with formatVersion 4`; an app that does not know them reports `unknown key: $startsWith` (or `$valueKind`) at the key's path.

A section row of a table (the key starts with `## `) in bold:

```json
{
  "type": "text",
  "text": { "$field": "key" },
  "font": {
    "weight": {
      "$if": { "$startsWith": [{ "$field": "key" }, "## "] },
      "then": 700,
      "else": 400
    }
  }
}
```

A value colored by its kind (`42` and `-1.5e3` green, `42 items` left alone):

```json
{
  "$if": { "$valueKind": [{ "$field": "value" }, "number"] },
  "then": "#0B6E4F",
  "else": "#1F2328"
}
```

### Text operations (`formatVersion` 4)

In `formatVersion` 4 expressions also **take text apart**: `{ "$length": <text> }` is the number of characters; `{ "$charAt": [<text>, <index>] }` is one character; `{ "$slice": [<text>, <start>, <end>?] }` is a substring; `{ "$upper": <text> }`, `{ "$lower": <text> }` and `{ "$trim": <text> }` change the case or remove the whitespace at both ends. They replace the numbered fields (`digit1`, `digit2`, `digit3`…) and the cases per letter.

- **A character is a grapheme cluster** (`Intl.Segmenter('en', { granularity: 'grapheme' })`, a fixed locale, so the split does not depend on the language of the browser or of Node; where `Segmenter` does not exist, code points, and the grapheme rules follow the ICU of each host). An "e" followed by U+0301, a family emoji and a flag are one character each.
- **The text operand** is read like a `$concat` part: a number becomes its text (`12.5` is `"12.5"`), an empty field (`null`, missing or only whitespace) is empty text unless its `default` applies, and a `table` value is empty text. Any expression works as an operand (`$field`, `$concat`, `$if`, another text operation, `$var`).
- **Indexes** are numbers: only the integer part counts (`1.9` is 1, `-1.5` is -1). A negative index counts from the end (`-1` is the last character). `$charAt` out of range gives no value. `$slice` is JavaScript's `slice` over the characters: `start` and `end` are clamped, a missing `end` means to the end of the text, and a `start` at or after `end` gives empty text. An index with no value (empty, non-numeric text, an operation with no value) makes the **whole operation produce no value**.
- **Case and trim.** `$upper` and `$lower` use the plain `toUpperCase()` and `toLowerCase()` (no locale): `"ß"` becomes `"SS"`, so the length can change. `$trim` is `trim()`: the Unicode whitespace at both ends.
- **Results.** The five text operations give text. An empty result (out of range, empty text, a `$trim` of only spaces) is **no value**, like an empty `$field` without `default`: the default of the spot applies (in a `$concat` it is empty text, in a `text` node an empty text). `$length` is a **number** and never gives no value: empty text is 0, so `{ "$lt": [{ "$field": "$index" }, { "$length": { "$field": "code" } }] }` is false in every cell of an empty PIN.
- **Where they are valid.** `$length` is valid where `$rows` is: where a number is expected, as an operand of the math and of the comparisons, as a `$concat` part, and in a `text`, `provide` or `component` value; anywhere else it is `$length is only valid where a number is expected`. The five text operations are valid wherever `$concat` is. The image `src` refuses them as it refuses `$concat` (`src only accepts literal text or { "$field": "<field>" }`). They work inside `let`/`$var`, in `sizing` and in the root `weight`; `$size` and `$lines` stay forbidden there.
- **Cited fields.** A `$field` inside a text operation is a cited field like any other: the drawing redraws when it changes, an undeclared field is the usual library error, and a field read only inside a text operation counts as used. Inside a `repeat` template, `{ "$field": "$index" }` is the row index.

A PIN or one-time code: a counted `repeat` with one cell per digit; each cell shows the character of `code` at its own index, and the filled look follows the length. Do not declare `digit1`, `digit2`… fields:

```json
{
  "type": "repeat",
  "count": 4,
  "layout": { "type": "row", "gap": 8 },
  "template": {
    "type": "frame",
    "width": 40,
    "height": 48,
    "cornerRadius": 8,
    "fill": {
      "$if": { "$lt": [{ "$field": "$index" }, { "$length": { "$field": "code" } }] },
      "then": "#E8DEF8",
      "else": "#FFFFFF"
    },
    "stroke": { "color": "#79747E", "width": 1, "align": "inside" },
    "layout": { "type": "row", "align": "center", "justify": "center" },
    "children": [
      {
        "type": "text",
        "text": { "$charAt": [{ "$field": "code" }, { "$field": "$index" }] },
        "font": { "size": 22 }
      }
    ]
  }
}
```

A masked number, only the last four characters visible (a negative start counts from the end; a number shorter than four keeps what it has):

```json
{
  "type": "text",
  "text": { "$concat": ["•••• ", { "$slice": [{ "$field": "number" }, -4] }] }
}
```

The initial of a name, in capitals, ignoring leading spaces (`$trim`, then the character at 0, then `$upper`):

```json
{
  "type": "text",
  "text": { "$upper": { "$charAt": [{ "$trim": { "$field": "name" } }, 0] } }
}
```

This gives one initial ("A" from "ana souza"). The initials of two words ("AS" from "Ana Souza") are out: there is no `$split` or `$words`, so draw the first initial and let the type carry a second field when the design needs both.

A character counter, red when over the limit:

```json
{
  "type": "text",
  "text": {
    "$concat": [{ "$length": { "$field": "message" } }, "/", { "$field": "limit" }]
  },
  "color": {
    "$if": { "$gt": [{ "$length": { "$field": "message" } }, { "$field": "limit" }] },
    "then": "#B3261E",
    "else": "#49454F"
  }
}
```

An app or MCP from before this stage refuses `{ "$length": … }` with `unknown key: $length` (the same for the other five keys): update it first.

### Joining the rows of a table: `$join` (`formatVersion` 4)

A `table` field can build **one text** from its rows: `{ "$join": { "field": "<table>", "template": <text expression>, "separator": "<literal text>" } }`. It is how the data of a `path` (a bar chart, a line with its own scale, a grid of dots) comes from the rows instead of a number of exported curves. For a line with an automatic range, the `polyline` node is simpler (see "`polyline`").

- **Shape.** `field` and `template` are required; `separator` is optional literal text between the parts (default: none). `field` and `separator` are literal text, never an expression (`expected text`); another key is `unknown key: <key>`.
- **The row scope.** The `template` is evaluated once per row, in the table's order, with the same scope as a `repeat`'s `template` and a `polyline`'s `x` and `y`: the row's columns, which **shadow** a type field of the same name (a column the row lacks is empty), and `{ "$field": "$index" }`, the row's position from 0. Any other `$field` reads the type's fields, so a `maxValue` field of the instance scales every row.
- **The parts.** The `template` is read like a `$concat` part: a number becomes its text (`12.5` is `"12.5"`), and an expression with no value is empty text. The parts are joined by `separator`; none follows the last one.
- **No value.** An empty table, a field that is not a table and a result that is empty text are **no value**, so the default of the position applies, like an empty `$field` without `default` (a `path` with no data draws nothing). In a `$concat` the part is empty text.
- **Where it is valid.** Wherever `$concat` is: a `path`'s `d`, a `clipPath`'s `d`, a `text`, a `$concat` part and the operand of a text operation. The image `src` refuses it as it refuses `$concat` (`src only accepts literal text or { "$field": "<field>" }`).
- **Inside a `repeat`.** In a `repeat`'s `template` (or a runs table's), at any level, the `field` names a `table` column of the current row, else of an enclosing row (the innermost first), else a top-level `table` field: `{ "$join": { "field": "options", "template": { "$field": "value" }, "separator": ", " } }` in a group's row joins that group's options. The `template` reads the joined row's own columns and `$index` first, then the enclosing rows' columns, then the type's fields. The joined rows are not template instances (no count toward the cap).
- **What it cannot do.** A `$join` inside another `$join`'s `template` is `$join cannot be nested`; in a `polyline`'s `x` or `y` it is `$join is not allowed inside a polyline`. The error is at the path of the `$join` key. Before `formatVersion` 4 it is `only allowed with formatVersion 4`, at the same path.
- **Cited fields.** The `field` of the `$join` is cited, so the drawing redraws when a row changes, like a `repeat`. The names read in the `template` are columns, not type fields: they are not reported as undeclared, a missing column is not `field not provided`, and a type field read there counts as used.

A bar chart: one bar per row, 40 wide with a 4 gap, as tall as the row's `value` over the instance's `max` (the `path` is 320 × 160 with the same `viewBox`, so the data is in pixels):

```json
{
  "type": "path",
  "viewBox": [320, 160],
  "width": 320,
  "height": 160,
  "fill": "#2563EB",
  "d": {
    "$join": {
      "field": "bars",
      "separator": " ",
      "template": {
        "$concat": [
          "M",
          { "$add": [{ "$mul": [{ "$field": "$index" }, 40] }, 4] },
          " ",
          {
            "$mul": [
              { "$sub": [1, { "$div": [{ "$field": "value" }, { "$field": "max" }] }] },
              160
            ]
          },
          " h32 V160 h-32 Z"
        ]
      }
    }
  }
}
```

A line with a scale of its own: an `M` for the first row (`$index` below 1) and an `L` for the others, `x` scaled by the instance's `maxDay` and `y` by `maxValue` (both from 0, with larger values going up):

```json
{
  "type": "path",
  "viewBox": [320, 160],
  "width": 320,
  "height": 160,
  "stroke": { "color": "#7C3AED", "width": 2 },
  "d": {
    "$join": {
      "field": "points",
      "separator": " ",
      "template": {
        "$concat": [
          { "$if": { "$lt": [{ "$field": "$index" }, 1] }, "then": "M", "else": "L" },
          { "$mul": [{ "$div": [{ "$field": "day" }, { "$field": "maxDay" }] }, 320] },
          " ",
          {
            "$mul": [
              {
                "$sub": [
                  1,
                  { "$div": [{ "$field": "revenue" }, { "$field": "maxValue" }] }
                ]
              },
              160
            ]
          }
        ]
      }
    }
  }
}
```

### Summing the rows of a table: `$sum` (`formatVersion` 4)

A `table` field can give **one number** from its rows: `{ "$sum": { "field": "<table>", "template": <number expression>, "range": "all" } }`. With it a component draws a donut, a stacked bar or a share from one `table`, with no auxiliary numeric fields for the total or the running sum.

- **Shape.** `field` and `template` are required; `range` is optional and one of `all` (the default), `before` and `through`. `field` and `range` are literal, never an expression (a `range` of another value is an error at the `range` path); another key is `unknown key: <key>`. It joins `formatVersion` 4: before it, `only allowed with formatVersion 4`, at the path of the `$sum` key.
- **The row scope.** The `template` is evaluated once per row, in the table's order, with the scope of `$join`: the row's columns (which shadow a type field of the same name), `{ "$field": "$index" }`, the enclosing rows' columns and then the type's fields. Inside a `repeat`, the `field` names a `table` column of the current row, else of an enclosing row, else a top-level `table` field, as `$join` does.
- **The number.** A value that is not a finite number (empty, text that is not a number, an operation with no value) adds 0, and an empty table, a missing field or a field that is not a table gives 0. The sum is always a number, so a division by it (`$div`) is the only place a zero total makes a value disappear.
- **The running sum.** `range: "before"` adds the rows **below** the current row's `$index` of the enclosing `repeat` over the same `field` (row 0 gives 0), and `"through"` adds them up to and **including** it; `"all"` ignores the `repeat`. `before` or `through` outside a `repeat` over the same `field` (a `repeat` by `count`, over another table, or none) is `range "before" needs a repeat over "<field>"`, at the path of the `$sum`. In a repeat nested in the one over the table, the outer row is still the one the `$sum` reads.
- **Where it is valid.** Wherever a number expression is valid: an operand of `$div` and `$mul`, an angle, a size, a `path`'s numbers. A `$sum` inside another `$sum`'s or a `$join`'s `template` is `$sum cannot be nested`, at the path of the inner `$sum` key.
- **Cited fields.** The `field` of the `$sum` is cited, so the drawing redraws when a row changes, like a `repeat`. The names read in the `template` are columns: they are not reported as undeclared, and a type field read there counts as used. In `validate_library`, a `field` that is not a `table` is `library.sumNotTable`, and a name the `template` reads that is neither a column nor a field is `library.repeatRowUnknownColumn`.

A donut from one `table` of slices (`value` per row, no total field): each row is an `ellipse` arc that starts at `360 × before / all` and sweeps `360 × value / all`, so the four arcs of a 10, 20, 30, 40 table close the circle:

```json
{
  "type": "repeat",
  "field": "slices",
  "template": {
    "type": "frame",
    "children": [
      {
        "type": "ellipse",
        "width": 100,
        "height": 100,
        "stroke": { "color": "#7C3AED", "width": 8 },
        "startAngle": {
          "$mul": [
            360,
            {
              "$div": [
                {
                  "$sum": {
                    "field": "slices",
                    "template": { "$field": "value" },
                    "range": "before"
                  }
                },
                { "$sum": { "field": "slices", "template": { "$field": "value" } } }
              ]
            }
          ]
        },
        "sweepAngle": {
          "$mul": [
            360,
            {
              "$div": [
                { "$field": "value" },
                { "$sum": { "field": "slices", "template": { "$field": "value" } } }
              ]
            }
          ]
        }
      }
    ]
  }
}
```

### Design tokens (`$token`, `formatVersion` 4)

`{ "$token": "<name>" }` reads a named value from the specialization's `tokens` key (its `formatVersion` 15, see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Design tokens"). The engine replaces each `$token` with the value before drawing, so the token applies anywhere the expression applies, including as the result of `$switch` and `$if`.

```json
{
  "type": "frame",
  "fill": { "$token": "primary" },
  "cornerRadius": { "$token": "radius-md" },
  "padding": { "$token": "space-4" },
  "children": [
    {
      "type": "text",
      "text": { "$field": "label" },
      "color": {
        "$switch": "variant",
        "cases": { "filled": { "$token": "on-primary" } },
        "default": { "$token": "primary" }
      },
      "font": { "family": { "$token": "font-mono" }, "size": 14 }
    }
  ]
}
```

- **Where it applies:** color (`fill`, `color`, `stroke.color`, `shadow.color`, the color of each gradient stop, `background` and `color` of a `runs` run), number (`gap`, `padding` (also each item of a `padding` list and the `padding` of a `runs` run), `font.size`, `font.weight`, `font.letterSpacing` (a number token, in px; a percent text is not a token kind), `sizing.width`/`sizing.height`, `cornerRadius`, `minWidth`/`maxWidth`/`minHeight`/`maxHeight`, `width`/`height`, `opacity`…) and font family (`font.family`, a run's `family`). In an enum, boolean or text (`layout.type`, `visible`, `text`…) it is the error `$token only applies where a color, number or font family is expected`.
- **Also applies in:** `shadow.x`, `shadow.y`, `shadow.blur` and `shadow.spread` (also in each shadow of a list), in each item of the `cornerRadius` list and in each item of `stroke.dash` and in `stroke.offset` (number `$token` only, no other expression). The shadow numbers, the `cornerRadius` items and `image.fit` also accept every other expression (`$switch`, `$if`, `$field`, the math, `$var`), so a `$token` item can sit next to a `$switch` one.
- **`alpha`** (opacity): in a color position, `{ "$token": "scrim", "alpha": 0.32 }` multiplies the alpha of the token's color (a `#rrggbbaa` with alpha 0.5 and `alpha` 0.5 gives 0.25; `alpha: 0` is transparent, useful at a gradient stop; `none` stays `none`). `alpha` is a number from 0 to 1 or a number `{ "$token": … }`. The engine returns `#rrggbbaa`, so the app, the viewer and the raster receive the finished color. Outside a color it is the error `alpha only applies to a color $token` (at the `…$token` path); outside 0 to 1, `expected a number between 0 and 1`.
- **`over`** (composited color, v4): in a color position, `{ "$token": "on-surface", "alpha": 0.38, "over": "surface" }` composites the token's color (already with the `alpha`) over the `over` color and delivers an **opaque color over an opaque base** (Compose's `compositeOver`; `on-surface` at 0.38 over white `surface` gives `#9e9e9e`). `over` is the name of a color token (the library rejects an unknown one, like any `$token`) or a literal color (`#fff`, `rgb(…)`); if the bottom color is not opaque, the result carries its alpha (it does not become opaque); `none` stays `none`. The computation is pure (the app, the viewer and the raster receive the finished color). Outside a color it is the error `over only applies to a color $token` (at the `…$token` path); an `over` that is not text, `expected a token name or color`.
- **A field by dot** (specialization `formatVersion` 23): `{ "$token": "title.size" }` reads one field of a composite token (a plain object of named fields in `tokens.values`). It applies wherever a scalar `$token` applies, including `alpha`, `over`, `let` and `provide`. Field names follow `[a-z][a-zA-Z0-9]*`. A color field accepts `alpha` and `over` like a color token.
- **The whole composite in `font` and in a shadow:** `"font": { "$token": "title", "align": "center" }` and `"shadow": { "$token": "elevation-1" }` (the single `shadow` object and each item of a `shadow` list) take every field of the composite at once. The composite gives its fields and the **explicit keys next to `$token` win** (above, `align` is not in `title`; `"size": 30` next to it would replace the token's size). The valid fields are, for a font composite, `family` (a font family), `size`, `weight`, `lineHeight` and `letterSpacing` (numbers) and, for a shadow composite, `color` (a color), `x`, `y`, `blur` and `spread` (numbers). In a shadow with `$token`, `color` is no longer required. No other position accepts a whole composite.
- **Messages** (`validate_library`, level 2, at the node's path): a whole composite where a scalar is expected is `the token "title" is a composite; read one field (title.<field>)`; a missing field is `the token "x" has no field "y"`. At `…font.$token` or `…shadow.$token`: `the token "x" is not a composite`, `field "<f>" of the token "x" is not a key of font` (or `of shadow`) and the wrong-kind error (`the token "x.y" is a number, but a color is expected here`). A component that reads a token with a `deprecated` or `removed` notice is only a **warning**, never an error: `the token "x" is deprecated: <message>` or `the token "x" is removed: <message>`.
- **No new component version:** all of this stays in `formatVersion` 4. An engine older than the specialization's version 23 rejects the dotted name and the `$token` in `font` (an error, not a silent misread).

```json
{
  "type": "text",
  "text": { "$field": "label" },
  "color": { "$token": "on-primary" },
  "font": { "$token": "title", "align": "center" },
  "shadow": { "$token": "elevation-1", "color": { "$token": "primary", "alpha": 0.2 } },
  "padding": { "$token": "title.lineHeight" }
}
```

- **Version:** only in the component's `formatVersion` 4; in versions 1 to 3 the error is `only allowed with formatVersion 4`, at the key's path. The name follows `[a-z0-9][a-z0-9-]*`, or `name.field` to read one field of a composite (the whole-composite `$token` of `font` and of a shadow takes the plain name only); the object accepts only `$token` and, in a color, `alpha` and `over`.
- **Built-in tokens:** `font-sans` and `font-mono` (family) exist in every library and are the stacks `"Mapping Sans", sans-serif` and `"Mapping Mono", monospace`, the embedded faces that the app canvas, the Catalog, the viewer (unless its `fonts` option overrides them) and the MCP all register and draw with (see "Text measurement"). The interface's own `--font-sans` is a different, system stack and does not enter the drawing. The specialization can redefine them in `tokens.values`, and its definition wins over the host's. Text without `font.family` uses `font-sans`.
- **Mode:** the drawing follows the project's and the container's mode (`drawingMode`, see `docs/FORMAT.md`); with no mode chosen, it uses the **first** of `tokens.modes`, and an undeclared mode falls back to the first, without a warning. A `frame` or a `component` node can pin an axis for its own drawing (see "Pinned drawing mode (`drawingMode`, `formatVersion` 4)").
- **Validation:** `parseComponent` checks the shape and the position and delivers the file's list of `$token`s; the library validator (`validate_library`, level 2) cross-checks it against the specialization's `tokens` and rejects a nonexistent token (`token "x" does not exist in the specialization tokens`) and one of the wrong type (`token "primary" is a color, but a number is expected here`), with the node's path (`template.children[0].fill`). Without `tokens` in the specialization, only the built-in ones exist. The **drawing proof** runs one pass per entry of each axis of `tokens.axes` (the other axes at their default, so the passes add up, they are not the product); its messages cite `mode light` for the `mode` axis and `theme=dark` for a named axis.

### Placeholder and readable ink (`$placeholder`, `$inkOn`, `formatVersion` 4)

`{ "$placeholder": "<field key>" }` gives the `placeholder` of a top-level `string` field of the type (`docs/SPEC-FORMAT.md`), so a note can draw its hint in the empty box:

```json
{
  "type": "text",
  "text": {
    "$if": { "$has": "label" },
    "then": { "$field": "label" },
    "else": { "$placeholder": "label" }
  }
}
```

- **Editor canvas only.** Only what the editor's canvas paints asks for placeholders (`drawingValues` with `placeholders: true`, set only for `paintDrawingsOf` in `src/store/derived.ts`); `drawingsOf`, `viewDrawingsOf` and the scenes that the audit and the pending items read carry none. Every other drawing gets `""`: image and file-format exports, the MCP renders and `measure_component`, the viewer, the Catalog and Palette previews, and the layout (`layoutAfterOperation`). No size, measure or layout ever depends on it.
- **Where it applies:** where a text (or a `$concat` part) is expected. Anywhere else it is `$placeholder is only valid where a text is expected`, at the expression's path; any other key is `unknown key`.
- **The key** must be a field of the type: another one is the usual `field does not exist` (the library validator). A field with no `placeholder` gives `""`.

`{ "$inkOn": <color expression> }` gives a `#RRGGBB` text color with a contrast of **4.5:1 or more** against the color the inner expression gives, keeping its hue (`src/model/inkOn.ts`, pure): lightness 0.16 on a light background (relative luminance above 0.18) or 0.90 on a dark one, saturation capped at 0.9, lightness stepped by 0.02 until the contrast reaches 4.5:1. An input that is not a `#RRGGBB` gives the ink for `#FFFFFF`.

```json
{
  "type": "text",
  "text": { "$field": "label" },
  "color": { "$inkOn": { "$field": "color", "default": "#FFFFFF" } }
}
```

- **Where it applies:** the same color positions as `$tokenNamed` (`fill`, `color`, `stroke.color`, the color of a gradient stop…), not a `provide` or a `component` value: `$inkOn is only valid where a color is expected`. It takes no other key.
- In a `formatVersion` lower than 4 both are `only allowed with formatVersion 4`, at the key's path.

### Columns and sections of a table (`$columns`, `$sections`, `$section`, `formatVersion` 4)

Three expressions read what a table with `customColumns` or `sections` holds (stage #5100); `$column` is described with the `columns` source of `repeat`.

- **`{ "$columns": "<table field>" }`** is the number of **resolved columns** of the field (its own list, its style's or the declared columns). A number: it is valid wherever `$rows` is.
- **`{ "$sections": "<table field>" }`** is the number of **section rows** of the field. `$rows` keeps counting every row, section rows included, so the data rows are `$rows` minus `$sections`.
- **`{ "$section": true }`** inside the `template` of a `repeat` by `field` is that row's **section title**, or `""` on a data row: `$if` on `{ "$has": … }` is not needed, an `$eq` of it with `""` tells a section row from a data row. Outside a `repeat`: `$section is only valid inside a repeat`.
- Each of them is `only allowed with formatVersion 4` below 4. The component's `formatVersion` stays 4: an older MCP refuses a library that uses them at their path.

### Tags of a `tagSet` field (`repeat` over `tags`, `$tag`, `$tags`, `formatVersion` 4)

A `tagSet` field (stage #5100, specialization `formatVersion` 41) holds a list of tag ids. A component draws them by name, color and icon with a `repeat` whose source is `tags`:

- **`{ "type": "repeat", "tags": "<tagSet field>", "template": <a frame> }`**: one copy per tag the field holds, in the order of the value. An id that is no tag of the field's set is skipped, and an empty value draws nothing. `tags` is exclusive with `field`, `count` and `columns`.
- **`{ "$tag": "name" | "color" | "icon" | "index" }`** inside that `template` is the current tag's name, color (`#RRGGBB`), icon (`""` when the tag has none) or 0-based position. Outside a `repeat` over `tags`: `$tag is only valid inside a repeat over tags`.
- **`{ "$tags": "<tagSet field>" }`** is the number of tags the field holds (the ids that are tags of the set), valid wherever `$rows` is.
- A `tagSet` field read with `$field` is the known tag names joined by `, ` (empty when there are none), so a plain `text` shows them without a `repeat`.
- Each of them is `only allowed with formatVersion 4` below 4. The component's `formatVersion` stays 4: an older MCP refuses a library that uses them at their path.

### A token named by a field value (`$tokenNamed`, `formatVersion` 4)

`{ "$token": "primary" }` fixes the token in the file. When the **name is data** (a field of the annotation holds `on-surface` or `font-mono`), use `$tokenNamed`:

```json
{
  "type": "text",
  "text": { "$field": "texto" },
  "color": { "$tokenNamed": { "$field": "cor" }, "default": "#1F1F1F" },
  "font": {
    "family": {
      "$tokenNamed": { "$field": "familia" },
      "default": { "$token": "font-sans" }
    }
  }
}
```

- **Shape:** `{ "$tokenNamed": <text expression>, "default"?: <expression> }`; any other key is `unknown key`. The inner expression gives the name (a `$field`, a `$concat`, a `$switch`…); it is trimmed, and an empty name goes straight to `default`.
- **Where it applies:** the same color and font-family positions where a `$token` of that kind is valid: `fill`, `color`, `stroke.color`, `shadow.color`, the color of a gradient stop, a `runs` run's `color`, and `font.family` or a run's `family`. Anywhere else (`font.size`, `text`, `visible`, a number, a `provide` value or a `component` node's `values`) it is the error `$tokenNamed is only valid where a color or font family is expected`, at the expression's path. In a `formatVersion` lower than 4 it is `only allowed with formatVersion 4`, at the `$tokenNamed` key's path.
- **Resolution:** the name is looked up among the tokens each applied specialization **declares** (`tokens.values`): the component's **own library first**, then the **other applied libraries in `specializations[]` order**, then the built-ins `font-sans` and `font-mono`. Each library is read in the drawing selection of the marking's space (the container's pinned axes over the project's, as the container background does), so a token with `light` and `dark` values draws its `dark` value in a container pinned to `dark`. The first token **of the position's kind** wins: a number, a composite or a token of the other kind is skipped.
- **Literals and defaults:** with no token of that name, the text itself is used as is when it is a literal of the position's kind (a color such as `#FF0000` in a color position; a family stack such as `Roboto Mono` in a family one); otherwise `default` applies and, without it, the attribute's default. A name that resolves to nothing never fails: in a color position it draws the default; in a family position any text that is not a color or a number is taken as the family itself, so a misspelled token name (`font-monoo`) draws as that family, with approximate metrics, and not the default.
- **Nothing to check:** the name is data, so neither `validate_library` nor the project checks it against the tokens; the fields the expression cites count as used by the drawing (an unused-field warning does not fire for them).
- **Outside a project** (the Catalog preview, the library preview, `validate_library` and the viewer) there is only the component's own library and the built-ins; the viewer's API does not change. In a project, the app and the MCP (`measure_component`, `render_marking`, `fit_marking`, the drawing proof) use the same lookup.
- **No `alpha` or `over`:** the key is only `$tokenNamed` and `default`; derive a color with a `$token` where the name is fixed.

### `component` (another component of the library, `formatVersion` 4)

Draws **another component of the same library** inside this one, with the field values the node gives. It is a fixed composition that the outer component owns (an icon button that always draws a `spinner`), unlike the `slot`, where the person places markings. Editing the inner component's file redraws every outer one. The node is drawn by the engine.

```json
{
  "type": "component",
  "id": "spinner",
  "values": { "size": 24, "tone": { "$field": "tone" }, "label": "Loading" },
  "provide": { "content-color": { "$token": "on-primary" } },
  "width": 24,
  "height": 24
}
```

| Key           | Description                                                                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`          | Required. The `id` of an annotation type **of the same specialization** that has a `component` (the type id pattern), or an expression that chooses it (see "Instance swap" below). The fields that `values` fills are that type's.                                                                          |
| `values`      | Optional. Object from an inner field key to a value, evaluated in the **outer** scope (see below).                                                                                                                                                                                                           |
| `provide`     | Optional. Values that the inner drawing reads, a color with `$provided` and any value, through its `inherit`, in a field that it fits (see "Provided values (`provide`, `$provided` and `inherit`, `formatVersion` 4)").                                                                                     |
| `drawingMode` | Optional (`formatVersion` 4). Pins the drawing mode of the **inner** drawing: `{ "<axis>": <entry> }`, where an entry is a literal, `{ "$field": … }` of an `enum` field, `$switch` or `$if` with literal results (see "Pinned drawing mode (`drawingMode`, `formatVersion` 4)").                            |
| common        | `name`, `visible`, `opacity`, `rotation`, `direction`, `width`, `height`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `span`, `weight` and `anchors`, with the rules of every node. `fill`, `stroke`, `shadow`, `cornerRadius` and `children` are `unknown key`: the drawing is the inner component's. |

- **`values`.** Each value is an expression in the outer scope: a literal (text, number, `null`), `$field`, `$if`, `$switch`, `$concat`, the math operations, `$token`, `$var` or `$provided`. It can read the outer fields, the columns of the row and `$index` inside a `repeat` template, and the outer instance's `$anchor.*`. An inner `table` field accepts only `{ "$field": "<outer table field>" }`; an inner `ref` field and a literal list of rows cannot be given. The outer fields cited in `values` count as used by the drawing (a field that does not exist is `library.fieldUndeclared`, and they never raise `fieldUnused`).
- **Missing fields.** A field that `values` does not give takes, in this order: the value that an enclosing frame's or the node's `provide` offers under the name that the inner component's `inherit` maps the field to (see "Provided values (`provide`, `$provided` and `inherit`, `formatVersion` 4)"); otherwise the type's `default`; otherwise it is empty. The inner `preview` is never used.
- **Size.** `width` and `height` on the node follow the rules of every node (px, `fill`, `hug`, `%`, `min-content`, `max-content`, `min*`/`max*`); `hug` measures the inner drawing with its values. An axis without a size takes the inner component's `sizing` on that axis (evaluated with the inner values) and, without it, the inner `size` in px. The inner `minSize` is a floor on both axes.
- **Drawing.** The inner component is instantiated apart, in the node's box, like the slot's `fallback`. With `drawingMode`, its tokens resolve in the space's mode with the pin on top (the node's own keys stay in the outer mode). It receives the outer instance's tokens and mode, icon set, measurer and `provided` scope: what the ancestor markings' slots offer (so the inner drawing sees their colors, as a marking drawn at that place would), with the `provide` of the frames around the node and the node's own on top, name by name (the nearest wins). The outer `let` and `$var` do **not** reach it: its own `let` is evaluated in its own scope, with its own values, and an outer value gets in only through `values` or `provide`. The inner root `anchor` is ignored and its `$anchor.*` are empty. It draws as an instance of its own at that size would, root clip included; the node's `visible`, `opacity` and `rotation` apply to the whole inner drawing (the rotation adds to the inner root's own), and the inner first baseline is the node's baseline. In the scene the node is the inner root frame: its ids are prefixed `<outer path>/component` and its name is the node's `name` or, without one, the inner component's `name`. The inner warnings and "does not fit" shortfalls come to the outer instance, so they reach the pending items, `plan_changes` and the drawing proof.
- **An unavailable inner component** (a type that does not exist or has no component, a cycle, or a nesting deeper than 8 levels) draws nothing and warns `component not available: <id>`. `validate_library` (level 2) already reports it as an error, so the warning only shows in a broken package that still opened.
- **Where the inner component comes from (outside the file).** The component file never carries the inner components: each loader (the app's and the MCP's `loadSpecComponents`, `withHostTokens` for the viewer, the drawing proof and the screen layout, and the Catalog's `buildCatalog`) attaches them when it reads the specialization, with the inner component's tokens and icons and its type's field defaults. The types in a cycle get no entry. Every component file is read together, so editing an inner file gives the outer component a new identity and every outer drawing is redone, in the app and in the MCP.
- **Does not accept.** An inner component with a `slot` or with `screen` (an error), the components of other specializations, a `ref` field and a literal list of rows for a `table` field.
- In a component `formatVersion` lower than 4: `template.children[0].type: only allowed with formatVersion 4`.

#### Instance swap: `id` by expression (`formatVersion` 4)

The `id` of a `component` node can be an **expression** that resolves to a type id, so a single node draws **one of several types** of the same specialization, chosen by a field of the outer annotation (the leading element of a list item: an icon, an avatar or a badge). Details, the Catalog Playground, the MCP and proposals edit the choice like any `enum` field.

- **Forms of `id`.** A literal (as before); `{ "$field": "<key>" }` (with an optional literal `default`), where `<key>` is a top-level `enum` field of the outer type or, inside a `repeat`'s `template`, an `enum` column of that repeat's table (the column shadows the field); `{ "$switch": "<key>", "cases": { … }, "default": … }`, whose results are literals; and `{ "$if": <condition>, "then": …, "else": … }`, whose results are literals or one of these same forms. Any other expression (`$concat`, `$var`, a `$field` of a `string`, `number` or `date` field) is the level 2 error `the id of a component node must resolve to a known list of types: a literal, $field of an enum field, or $switch/$if with literal results`, at `<node>.id`.
- **Candidates.** The types a node can draw are the literal leaves of these forms plus the options of the cited `enum` (and its `default`), in document order and without repeats. `validate_library` checks **each candidate** like a literal `id`: it exists, it has a component, that component has no slot and no `screen`, and there is no cycle (the errors above, at `<node>.id`, with the candidate's type id in the text). Editing the file of any candidate redraws the outer component.
- **`values`: one object for all candidates.** Each key goes to the candidates that have that field; a candidate ignores the keys it does not have, with no warning. A key must be a field of **at least one** candidate: with a single candidate the error stays `the type "<id>" has no field "<key>"`; with more than one it is `no type this node can draw has the field "<key>"`, at `<node>.values.<key>`. The checks of a value (an `enum` literal outside the options, `table`, `ref`) run for each candidate that has the key and are reported once. Every candidate's required fields must be given: with one candidate the error stays `required field missing in values: <key>`; with more than one it is `required field of "<id>" missing in values: <key>`, at `<node>.values`.
- **An empty choice draws nothing.** A result that is `null`, `""`, a `$switch` with no matching case and no `default`, or a `$if` that is false with no `else` makes the node **not visible**: it takes no space, is left out of the layout and gives no warning or pending item, as with `visible: false`. A result that is not empty but is not an attached type (an `enum` value outside the options after a library update) draws nothing and warns `component not available: <id>`, as today.
- **Size.** Everything else reads the chosen type, as with a literal `id`: its `sizing` and `minSize`, the `hug` measures, the baseline, the inner warnings and the `provide`. Changing the choice can change the outer component's intrinsic size (a `hug` row grows from a 24 px icon to a 32 px avatar); the engine's fit warnings apply as when any field changes the content.
- **The annotation keeps every value.** Changing the choice changes only that field. A field that fed only the previous type keeps its value in the annotation and in `mapping.json`; the library hides those fields with `visibleWhen` on the choosing field. The Details select shows the option text, so a library that wants readable options maps them to type ids with `$switch`.

```json
{
  "type": "component",
  "id": {
    "$switch": "leading",
    "cases": { "icon": "lead-icon", "avatar": "lead-avatar", "badge": "lead-badge" }
  },
  "values": { "initial": { "$field": "initial" }, "label": { "$field": "badgeLabel" } }
}
```

With the outer field `leading` (`enum` `none`/`icon`/`avatar`/`badge`), `none` matches no case, so nothing is drawn; `initial` is only a field of `lead-avatar` and `label` only one of `lead-badge`, so each inner type takes its own.

**Slot or instance swap.** A `slot` holds **child markings**, which the person places and which have a stored structure. Instance swap draws **one of several fixed compositions**, chosen by a field of the outer annotation, with no marking of its own: the outer marking is materialized by its own type, and the chosen inner drawing has no marking, no slot and no stored parent, slot or order. A candidate with a slot or `screen` is still refused, so a swap never brings slots.

### Provided values (`provide`, `$provided` and `inherit`, `formatVersion` 4)

Text, icon and icon button inside a container (a surface, a scaffold, a card) have the **content** color that the container defines: in Compose, the `LocalContentColor` (a `CompositionLocal`). Without this, each child would repeat the color or receive a field just for it. The container **offers** the color in the `slot`, and the child **reads** it.

```json
{
  "format": "mapping-component",
  "formatVersion": 4,
  "id": "surface",
  "name": "Surface",
  "size": { "width": 200, "height": 80 },
  "template": {
    "type": "frame",
    "fill": { "$token": "surface" },
    "children": [
      {
        "type": "slot",
        "provide": {
          "content-color": {
            "$switch": "tone",
            "cases": { "inverse": { "$token": "inverse-on-surface" } },
            "default": { "$token": "on-surface" }
          }
        }
      }
    ]
  }
}
```

The child (here, the `texto` component) reads it with `$provided`:

```json
{
  "type": "text",
  "text": { "$field": "label" },
  "color": { "$provided": "content-color", "default": { "$token": "on-surface" } }
}
```

- **`provide`** (on the `slot`, on the `component` node and on a `frame`, only in `formatVersion` 4; on any other node it is `unknown key`): an object from name to a text or number expression. The name is free (no platform name) and cannot be empty (error `template…provide: empty name`). Each value is resolved **in the parent**, with its fields, tokens and mode, and reaches the child ready. A value that produces nothing (an empty `$field` without `default`) offers nothing. Inside `provide`, `$token` only applies to color; numeric operations apply.
- **`$provided`** (`{ "$provided": "<name>", "default": <expression> }`) only applies in a **color position** (the color of the text, the icon, the background, the stroke and the shadow); where it touches geometry (size, spacing, text) it is the error `$provided only applies where a color is expected`, and the `image`'s `src` stays literal or `{ "$field" }` only. The `default` is also an expression (it can be `$token` or `$field`). Without a name (empty or not text): `…$provided: expected the name of the provided color (non-empty text)`; another key next to `$provided` and `default`: `unknown key`.
- **Which children a slot's `provide` reaches.** Without `provideTo`, the offer is marking-wide: the first `slot` of the template with a non-empty `provide` (and no `provideTo`) offers to the child markings of **every** slot, as a `Scaffold` offers its content color to the bars, the content and the button.
- **Scoped to one slot (`provideTo: "slot"`, `formatVersion` 7).** Compose wraps a single lambda in its own `CompositionLocalProvider` (`TopAppBar` around `navigationIcon` and around `actions`). With `provideTo`, the slot's whole `provide` (colors to `$provided`, every value to `$slot.*`) reaches only the child markings the drawing assigns to that slot. A child inherits its parent's scope, then the marking-wide offer on top, then its own slot's scoped offer on top, name by name (the nearest wins), and passes the result on to its descendants. A child the drawing assigns to no slot gets only the marking-wide offer. Drawing only: the code does not change. So a `top-app-bar` in a `Scaffold` whose `containerColor` is `primary` draws the icon of `navigationIcon` in `on-surface` and those of `actions` in `on-surface-variant`, while a `text` in the `content` still draws `on-primary`:

  ```json
  {
    "type": "slot",
    "id": "actions",
    "provideTo": "slot",
    "provide": { "content-color": { "$token": "on-surface-variant" } }
  }
  ```

- **`provide` on the `component` node.** Same rules as the slot's (an object from a non-empty name to a text or number expression; `$token` only applies to color; a value that produces nothing offers nothing; the same error texts, at `…provide`), but each value is resolved in the **outer** scope (its fields, tokens, mode, `$var` and the row in a `repeat`). The inner component's `provided` scope is the outer instance's scope with the node's `provide` on top, name by name (the node wins); every color of it reaches `$provided` and every value reaches `inherit` of the inner drawing, a nested `component` node included, and nothing outside the node. It does not change what the outer `slot` offers to its child markings.
- **Which one applies:** the **nearest** ancestor that offers that name, going up the containment tree (`parentId`), like Compose's `CompositionLocal`. An ancestor that does not offer the name is passed through; with parent and grandparent offering the same name, the parent's applies.
- **With no ancestor offering it** (a floating marking, a canvas marking with no parent, an instance at screen level, the drawing proof of the library examples and the Catalog): the `default` applies; without a `default`, the default for that spot, like an empty `$field`.
- **Redrawing:** the drawing cache also compares the offered values that the child reads. Changing the parent's field that changes the offered value redraws **only the children that read** that name; the others come back with the same drawing. In the viewer's and the lab's screens the inheritance comes from the instance's `parentId`. In the MCP, `render_marking` of a child alone uses the ancestor's value.
- **It is drawing only.** Inheritance does not change the type's `code` and there is no code parameter; the inherited color only decides what is seen.
- In a `formatVersion` 1 to 3, `provide` and `$provided` are the error `only allowed with formatVersion 4`, at the key's path (`…provide`, `…color.$provided`).
- **`provide` on a `frame` (`formatVersion` 4).** Any frame takes it: the template root, a child frame or a `repeat`'s `template` frame. It has the slot's shape and rules (an object from a non-empty name to a text or number expression; `$token` only applies to color; a value that produces nothing offers nothing; the same error texts, at `…provide`). Each value is evaluated in the **frame's own scope**: the outer fields, tokens and mode, `$var` (expanded when read) and, inside a `repeat`'s `template`, the row's columns and `$index`; a `$provided` in it reads the scope the outer instance received. It reaches the inner drawing of **every `component` node in the frame's subtree**, nested ones included: their `$provided` and their `inherit`. It does **not** reach the `$provided` of the nodes of its own template (they use `$field`), the child markings of a slot (the slot keeps its own `provide`) or a slot's `fallback`.
- **The two scopes.** The inner drawing of a `component` node reads two scopes:
  - the **color scope** (`$provided`): what the ancestor markings' slots offer, plus the `provide` of the enclosing frames and of the node, **only the values that are a color** (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `hsl()`, `transparent`, `none`, or a `$token` that resolves to one). A text or a number offered under a name never reaches `$provided`: the read keeps the color an outer provider gave, else its `default`;
  - the **in-drawing scope** (`inherit`): only the `provide` of the frames and nodes of the drawings that enclose the node, **every** offered value, colors included. It is empty at a marking's top level, so it never holds what a slot or an ancestor marking offers.

  | Who offers                          | `$provided` (color only)                      | `inherit` (any field)                           |
  | ----------------------------------- | --------------------------------------------- | ----------------------------------------------- |
  | a slot's `provide` (child markings) | a color; a text or a number: no               | no                                              |
  | a frame's `provide`                 | a color, in the inner drawings of its subtree | any value, in the inner drawings of its subtree |
  | a `component` node's `provide`      | a color, in its inner drawing                 | any value, in its inner drawing                 |

  The **nearest provider wins**, name by name: the node's own `provide` first, then the nearest enclosing frame, then the outer frames, then the scope the outer instance received.

- **One name, two scopes.** `provide` has one namespace for both: a frame offering `{ "content-color": "enabled" }` gives `enabled` to an inner `inherit` that maps a field to `content-color`, and leaves an inner `{ "$provided": "content-color", "default": … }` with the color an outer provider gave, else its `default`. Sharing a name is legal and there is no warning; a slot's `provide` that offers a text or a number reaches no one (it was never a valid color). Pick distinct names when one value is a color for a read and a text for a field.

- **`inherit`** (at the file root, `formatVersion` 4): `{ "<field key>": "<provided name>" }`, for example `"inherit": { "state": "state" }`. It belongs to the component that **reads** (the one drawn inside) and is opt-in: a field that is not in `inherit` never takes a provided value. The key is one of that component's type fields; the name is free, non-empty text. It applies only when the component is drawn by a `component` node, at any depth. Drawn as a marking, in the Catalog, in the Playground or in the drawing proof, `inherit` is ignored: the field is the annotation's value, the `preview` or the `default`, as before. Details and the annotation never show an inherited value, and `get_code_hints` does not change: the inner drawing has no marking, so `inherit` adds no code parameter (the library's code passes `state` to its inner composables itself, like a `CompositionLocal`).
- **The value of an inner field** drawn by a `component` node, in this order:
  1. the key in the node's `values`, even when it evaluates empty (`values` stays explicit);
  2. otherwise, when the inner component maps the field in `inherit` and the in-drawing scope has the name, that value **if it fits the field's type**:
     - `number`: a number as is, or a text that reads as a number (it becomes that number);
     - `enum`: one of its options, or a number whose text is an option (it becomes that text);
     - `string` and `date`: a text as is, and a number becomes its text;
     - a value that does not fit is **not taken**: the field goes on to step 3, and the engine warns `inherited value does not fit the field` (see "Engine warnings"). The `values` of the node are not checked this way: an expression there stays as it is;
  3. otherwise, the type's `default`;
  4. otherwise, empty.

  `inherit` does not relax `required`: a required inner field still has to be in the node's `values`; a library that wants an inherited field gives it a `default`. From there the inherited value reads like any field in every position (`visible`, `$switch`, `$if`, sizes, text), so the outer marking measures what it draws: the cache, the marking's size, Arrange, `fit_marking` and `measure_component` do not change, and an inherited field that changes geometry (a skeleton switch that is narrower) changes the outer drawing's `hug` as any field does.

- **`$provided` stays color only.** Its text, `$provided is only valid where a color is expected`, does not change. It was already valid in a `component` node's `values` (where a color is expected) and inside a `provide` value; everywhere else it stays a color-position read. To read a provided text or number, the inner component declares `inherit`.
- **The inner drawing sees the ancestor markings' colors.** A `component` node's inner drawing receives what the ancestor markings' slots offer, so a `label` drawn by a `wrap` that sits in a panel whose slot offers `ink` draws `ink`, as the same `label` placed in the panel would. The outer marking redraws when the ancestor's offered value changes, and a marking whose drawing reads nothing keeps its drawing.
- **Pattern for a composite component** (a list item with a radio, a switch and texts that follow its `state`): offer `state` **once**, in the root frame's `provide`, and have each inner control declare `inherit: { "state": "state" }`:

  ```json
  {
    "type": "frame",
    "name": "list-item",
    "provide": { "state": { "$field": "state" } },
    "children": [
      { "type": "component", "id": "radio" },
      { "type": "component", "id": "toggle" },
      { "type": "component", "id": "radio", "provide": { "state": "enabled" } }
    ]
  }
  ```

  and, in the `radio` component, `"inherit": { "state": "state" }`. Use `values` for an explicit value on one node and the node's own `provide` for an override (the last `radio` above stays `enabled`). The control keeps working alone: as a marking it draws its own `state` field.

- **Pattern for the library:** the container (surface, scaffold) offers the content color (`content-color`, for example); the text, the icon and the icon button read it with `default` (the default for that spot, `on-surface`). That way loose text, with no container, keeps the usual color.

- **A pin does not change what is offered.** A provided value is resolved **where it is offered** and crosses a `drawingMode` pin unchanged, like a `CompositionLocal` provided outside a nested theme; a `provide` on a pinned frame, or inside it, resolves in the pin (see "Pinned drawing mode (`drawingMode`, `formatVersion` 4)"). `inherit` passes field values, not tokens, so a pin does not change it.

### Pinned drawing mode (`drawingMode`, `formatVersion` 4)

`$token` resolves in the drawing's mode, which comes from the project and the container (`drawingMode`, `docs/FORMAT.md`). A `frame` or a `component` node can **pin** that mode for its own drawing, so the same semantic token resolves to its dark value inside a light screen, as Compose's nested theme (`Theme(darkTheme = …)`) does. It replaces literal colors passed through `provide`.

```json
{
  "type": "component",
  "id": "page-indicator",
  "drawingMode": { "theme": { "$field": "pageIndicatorColorMode" } },
  "anchors": { "bottom": 8, "centerX": 0 }
}
```

- **The key.** An object from an axis name to an entry, the shape of the project's `drawingMode`: `{ "mode": "dark" }` in a library with `modes` (one axis, named `mode`), `{ "theme": "dark" }` in one with `axes`. There is no string shorthand. Only the `frame` (the template root, a child frame, a `repeat`'s `template` frame and a slot's `fallback` frame) and the `component` node accept it; on any other node it is `unknown key: drawingMode`.
- **Forms of the value.** On a `frame`, a **literal** entry only. On a `component` node, a literal or one of the forms of the instance swap `id`: `{ "$field": "<key>" }` (with an optional literal `default`) of a top-level `enum` field, or of an `enum` column inside a `repeat`'s `template`; `$switch` with literal results; `$if` with literal results or one of these forms. The candidates of an axis are the literal leaves plus the options of the cited `enum` and its `default`, collected by the same function as the `id`'s. A section chosen by a field in the same drawing becomes an inner component drawn by a `component` node.
- **What a pin covers: the node itself versus its inside.** A `frame` pin covers the frame's own drawing keys (`fill`, `stroke`, `shadow`, the gradients, `cornerRadius`, `padding`, `gap`, its sizes and its `provide`) and every node of its subtree, a slot's `provide` and `fallback` included: the frame is the section, and its background is part of it. A `component` node pin covers the **inner** drawing, including the inner root `sizing` and `let`; the node's own keys (`values`, `provide`, `width`, `height` and the other common keys) are arguments of the outer drawing and resolve in the selection where the node sits.
- **Nested pins.** The nearest pin wins, **axis by axis**; an axis no pin names keeps the outer selection. A `theme: dark` pin under a project with `contrast: high` draws `dark` and `high`.
- **`$tokenNamed`, `$var` and the root keys.** `$tokenNamed` follows the pin like `$token`, in every library that declares the axis. `$var` expands where it is used, so its `$token`s follow the pin of that place. The component file's root `sizing` and `minSize` read the selection the instance receives: only the template is pinned by a frame.
- **Empty and undeclared entries.** An empty result (`null`, `""`, a `$switch` with no matching case and no `default`, a false `$if` with no `else`) pins nothing on that axis. A non-empty entry the axis does not declare (an `enum` option outside the axis after a library update) uses the axis default, with no warning; `validate_library` rejects it beforehand.
- **Provided values.** A value is resolved where it is offered and crosses the pin unchanged; a `provide` on a pinned frame, or inside it, resolves in the pin; a `component` node's own `provide` resolves where the node sits.
- **Child markings of a slot.** A child marking placed in a slot inside a pinned frame draws in **its own space's** selection, as before; only what the slot's `provide` offers carries the pin to it, through `$provided`.
- **Cache, measurement and code.** A pin depends only on the marking's values and the space's selection, which the drawing cache already compares, so the cache, `hug`, Arrange, `fit_marking` and `measure_component` read the same geometry (a number token that differs by mode under a pin changes a `hug` as any value does). The pin is drawing only: `get_code_hints` does not change, and the library's code wraps its inner composable in its nested theme itself.
- **Version.** Only in the component `formatVersion` 4, without bumping it; in versions 1 to 3 the error is `only allowed with formatVersion 4`.

### Variables: `let` and `$var` (`formatVersion` 4)

A long subexpression that repeats (the width of a carousel's large item, the color of a state) can be written once, in a frame's `let`, and used by name with `$var`. The substitution happens **at read time**: `parseComponent` replaces each `$var` with the variable's content, like a macro, before checking the file, and returns the component **without** `let` or `$var`. The engine, the MCP raster, the viewer and the Catalog only see the already substituted component, so the drawing is the same as that of the component written by hand without variables.

```json
{
  "type": "frame",
  "let": {
    "gap": 8,
    "ink": { "$token": "on-surface" },
    "next": { "$add": [{ "$field": "$index" }, 1] }
  },
  "layout": { "type": "row", "gap": { "$var": "gap" } },
  "children": [
    {
      "type": "text",
      "text": { "$var": "next" },
      "color": { "$var": "ink" },
      "font": { "size": 12 }
    }
  ]
}
```

- **`let`** applies in any `frame` (the template root, the children and the `template` of a `repeat` that is a `frame`): an object from name to expression. The name follows `[a-z][a-zA-Z0-9]*` (no `$`, no hyphen); another name is the error `<node>.let.<name>: expected a variable name ([a-z][a-zA-Z0-9]*)`. On a node that is not a frame, `let` is `unknown key: let`; if the `let` is not an object, `expected an object`.
- **`{ "$var": "name" }`** applies wherever an expression or condition applies (number, color, text, `visible`, `$if`, `repeat.count`, anchors, `layout`…): it is an object with only that key and the name (text). Another key next to it is `unknown key`.
- **Scope.** The variable applies in all the keys of the **frame itself** (including `layout`, sizes, anchors and `visible`) and in those of the **descendants**, including a `repeat`'s `template`. An inner `let` hides the outer one with the same name; a sibling frame does not see the other's variables.
- **Free order inside the `let`.** A `$var` whose name is in the same `let` points to it, even if declared later (`b` can use `a` declared below); a name that is not in it is looked up in the outer `let`s, from the nearest to the farthest. A variable's content sees the `let` where it was declared and the outer ones, not those of the inner frames.
- **Macro: the place of use decides.** `$index`, the row columns (`$field` inside a `repeat`) and `$size` inside a variable are those of the **place of use**: a root `let` variable that cites `$index` is the index of the row where it is used, and can only be used inside a `repeat` (outside it, `$index only applies inside a repeat`, at the path of the use).
- **Checking at the place of use.** The content is checked where the variable is used, with the type that the position expects (number, color, text, condition). The error carries the path of the use with the segment `$var(<name>)`: `template.children[1].width.$var(gap).$add[0]: must be a number` (the `$add[0]` is from inside `gap`); when the `$var` is an operand, the segment comes at the end: `template.children[1].width.$add[0].$var(gap): must be a number`. Variables inside variables accumulate the segments. A variable **with no use** is not checked and produces no warning.
- **Expansion errors** (the file is not checked further, the problems in the rest of the root continue): `undefined variable: <name>` (at the path of the use); `variable cycle: a → b → a` (at the path of the `let` of the variable that closes the cycle, including one that uses itself: `a → a`); and `variable expansion too large (more than 100000 nodes)` (at the root), the cap so that a small file does not become a huge tree (it counts only the nodes that the variable substitution creates; a chain of more than 500 variables nested one inside another gives the same error).
- **`get_component` shows the file as it is** (with `include: ["component"]`: the compact default leaves it out), with `let` and `$var`; the component that the engine uses and that `render_marking` draws is the substituted one.
- In a `formatVersion` 1 to 3, `let` and `$var` are the error `only allowed with formatVersion 4`, at the path of the `let` and of the `$var`. An MCP before 0.38.0 (or an earlier app) rejects the component with `unknown key: let`: see "Known limits".
- `docs/component.schema.json` accepts `let` in the frame and `$var` where there is an expression or condition (the name and the shape); that the variable exists, the cycle and the type at the place of use are up to `parseComponent`.

## Engine warnings

The engine **warns**; it does not clip or reject: content larger than the slot or the screen is drawn as requested and the warning accompanies it. The warnings are texts (in English) and come from three places.

**When drawing a component** (`instantiate`):

| Warning                                                                        | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field not provided: <key>`                                                    | The template cites a field that is not in the received values (the field exists in the type and the value did not come).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `text measured with width 0: <node>`                                           | A text with a defined width (`fill` or `%`) was measured with a maximum width of 0 (the parent has no width for it); it comes out broken letter by letter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `invalid value in <key>: <value>`                                              | An expression of `layout.type`, `layout.align`, `layout.justify`, `width` or `height` (`formatVersion` 4), or of `layout.columns`, `layout.minColumnWidth`, `layout.rows`, `layout.minRowHeight`, `span` or `weight` (the invalid track falls back to `columns: 1`, or `rows: 1` in the horizontal grid; `span` and `weight` become 1), or the `sizing.width` / `sizing.height` (which falls back to the axis's `size`) resolved outside the set; the default applies. Also a negative `shadow.blur` (becomes 0), a negative `stroke.offset` (becomes 0) and a `stroke.dash` that is not a list of numbers greater than or equal to 0 (no dashing).                                                                                         |
| `invalid value in font.fitSizes: <value>`                                      | A `font.fitSizes` candidate that is not greater than 0, or not smaller than the previous candidate kept (`formatVersion` 4): it is skipped. A `fit` from an expression on a node with `runs` gives `invalid value in font.fit: shrink` and the text keeps `font.size`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `invalid value in action.open: <value>`                                        | The `action.open` of a node, read at the instance, is text that is not empty and not a live link (an absolute `http(s)://` address or `mapping://`; `formatVersion` 4): the node is no link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `text larger than the box: <node>`                                             | A text with defined width and height wraps into more lines than the height holds (`max(1 px, 5%)` tolerance of the height), or has a word wider than the node's width (the text only wraps between words; with `runs`, a run or chip wider than that), and has no `maxLines` or `ellipsis` that cuts it (`formatVersion` 4 or not). The lines are compared with the height the text **asked for** before the space cut it: a `hug` text that the space of a `column` cuts to fewer lines does not give it (the column gives `content larger than the box`), while a text whose own height (px, `maxHeight`) is too small still does.                                                                                                        |
| `<n> children outside maxLines: <slot>`                                        | The `maxLines` of a slot with `wrap` leaves <n> child markings beyond the last line: they are not drawn and keep their rectangle (`<slot>` is the slot's name).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `<n> children beyond maxLines: <node>`                                         | The `maxLines` of a frame (or `repeat`) with `wrap` cut <n> children: they are not drawn.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `$lines unstable: <node>`                                                      | The number of lines of a node cited by `$lines` changed from the first to the second pass (the second one's stays).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `repeats limited to <n> rows in all: <node>`                                   | A drawing instantiated more than 2000 `repeat` template rows in all (every `repeat`, at every level, summed; `formatVersion` 4): the rows past the limit are not drawn. `<node>` is the first `repeat` that was cut (`repeat` when it has no `name`). Once per drawing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `content larger than the box: <frame>`                                         | The children (fixed sizes plus `gap`s) exceed the frame's content on the main axis, or a fixed child exceeds the content on the cross axis (`max(1 px, 5%)` of the content tolerance when there is text among the children). It also applies when the parent is `none`: a child's extent on an axis (start anchor + size + end anchor; only the size when the child is centered or aligned) exceeds the parent's content area, with the same tolerance when there is text among the children. Stroke and shadow are left out of the computation; the `shortfall` says how much is missing. The check leaves out the children flagged `overflow: "intended"` (see "Intended overflow" below): the shortfall is what the other children miss. |
| `content larger than the box: slot <id>`                                       | The children of the slot `<id>` (a component with more than one slot) go past its box. With a single slot without `id`, the text stays `content larger than the box: slot`. The `fallback` of an empty slot warns like any frame, as part of the instance. A slot with `childOverflow: "intended"` never gives it.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `no space left for <child>`                                                    | The space the parent passed a child in a `row`/`column` without `wrap` is 0 (the earlier children and the `gap`s took it all) and the child asks for more: a `fill-max` one asks for the whole space. The child is left 0 on that axis (1 image pixel as a marking, see "Sizing"); the warning only informs and never blocks (decision 29 of #5491).                                                                                                                                                                                                                                                                                                                                                                                        |
| `overflow intended: <frame>`                                                   | Only in the `validate_library` drawing proof (`reportIntended`): the frame's "does not fit" check fails only because of children flagged `overflow: "intended"`. It is a note, not a defect: it records no shortfall and needs no fix. The app, the viewer, the MCP reads, `plan_changes` and `measure_component` never show it.                                                                                                                                                                                                                                                                                                                                                                                                            |
| `backdrop-blur-unsupported`                                                    | The canvas has no `ctx.filter` (the viewer in Safari): a node with `backdropBlur` draws without the blur.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `icon stretched: different scale on the two axes`                              | The box of a `path` or `icon` has a different proportion than the `viewBox`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `unknown icon: <name>`                                                         | The `name` of an `icon` node is not in the specialization's icon set (or it does not declare `icons`): the node becomes the placeholder (`formatVersion` 4).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `component not available: <id>`                                                | The `id` of a `component` node has no inner component to draw: the type does not exist or has no component, it is in a nesting cycle, or the nesting is deeper than 8 levels. The node draws nothing (`formatVersion` 4).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `inherited value does not fit the field "<key>" (<kind>) of "<type>": <value>` | A `component` node's inner field takes its value through `inherit`, and the offered value does not fit the field's type (a text in a `number` field, a value outside an `enum`'s options): the value is not used and the field takes its `default`, else empty. Not repeated: the same field, type and value warn once.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `unknown tag: <name>`                                                          | A `markup` item's text has a tag its format (`inlineFormats`) does not declare: the content is drawn in the outer style, without the tag. Once per name per instance; a closing tag with no open match is dropped with no warning (`engine.inlineTagUnknown`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `unknown inline format: <id>`                                                  | A `markup` item names a `format` the component does not carry (a component read without its library, or a format removed): the raw text is drawn as one plain run (`engine.inlineFormatUnknown`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `markup limited to <n> pieces and <m> open tags: <node>`                       | A `markup` item has more than 1000 pieces (text stretches and tags) or opens more than 32 tags at once: the rest is dropped, or the deeper tag ignored and its content drawn (`engine.markupLimited`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**When laying out a screen without geometry** (`layoutScreen`; the text carries the instance id in front):

| Warning                                           | When                                                                                                                  |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `<id>: type without component: <type>`            | The instance's type has no component (or the file was missing or invalid); the instance and the subtree are left out. |
| `<id>: children ignored (component without slot)` | The instance has children but its component has no slot.                                                              |
| `<id>: fill inside hug: using hug`                | A `fill` child on the height of a `hug` `column`.                                                                     |
| `no space left for <id>`                          | The same warning for an instance after the space ran out in a `row` or `column` root (the id is the instance's).      |
| `<id>: invisible slot: children ignored`          | The slot has `visible` false (screen path only; a marking's drawing keeps the child and raises `slot-hidden`).        |
| `<id>#scrim: type without component: <type>`      | The requested scrim has no component.                                                                                 |
| `screen: content taller than the screen height`   | The flow's roots exceed the screen height.                                                                            |

**When translating an external JSON** (source): an external type without an annotation type (the node and the subtree are left out), an unknown property (one that is not a field's path nor in `ignore`), a value outside an `enum`'s `options`, an object where a simple value was expected, an invalid anchor (it uses `top-start`) and an invalid margin. The warnings carry the node's path (`content.children[1].props.foo`). See [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Sources".

The `none` parent's warning appears where the others appear: in the app's "The component does not fit" pending item, in the `component-overflow` (with `kind: content`) of `plan_changes`/`propose_changes` and in the `validate_library` warnings. A corner badge that is meant to overflow on purpose is not a component node: it is an anchored marking, not a node that leaves the box. A node that is part of the drawing and goes past its parent on purpose, such as a touch target bigger than its bar, says so with `overflow: "intended"`.

### Intended overflow: `overflow` and `childOverflow` (`formatVersion` 4)

- **`overflow: "intended"` on the node that overflows.** Each of the five checks behind `content larger than the box: <frame>` is repeated **without the flagged children**: the main axis of a `row` or `column` sums the other children's fixed sizes and the gaps between them; the cross axis, a `none` parent's extent, the grid cells and the flow lines take the largest of the other children. What the other children still miss is the usual warning, with its shortfall; what only the flagged children add is no warning and no shortfall. A flagged `text` keeps its own `text larger than the box`: the key is about the parent's box.
- **Only the warning changes.** Layout, measurement, `hug`, `clip`, the drawing and the scene are the same with and without the key. `ComponentDrawing.overflow` stays false for a flagged overflow and true for a sibling's real one.
- **`childOverflow: "intended"` on a `slot`.** The child markings past the slot's box give no `content larger than the box: slot <id>` shortfall. The `slot-not-accepted`, `slot-full` and `slot-hidden` pending items and the slot's `clip` do not change. The scene does not change either: the key is read from the slot template.
- **A `hug` axis no longer overflows.** A materialized marking is always the size of its materialization, so the overflow that is left comes from the fixed and `fill` axes (and from a `hug` axis held by the root's `maxWidth`/`maxHeight`); the validator proves each case at that size.
- **Who reports it.** Only `validate_library` (level 3), with the warning `overflow intended: <frame>` once per case. It is expected and does not need fixing. A slot with `childOverflow` has no note, since the validator draws no child markings.

Warnings are not repeated. The same rule applies in the library validator's drawing proof (level 3), where each engine warning becomes a package warning. Each case (the `preview`, or the default values, then each values example) is proved **once per mode, at its materialized size** (the size the marking has once materialized): a `hug` axis (or `min-content`/`max-content`) is measured by the case's values (between the root's limits), an axis whose `sizing` is a field takes that field's value in the case (the `size` when the case has none), and the fixed and `fill` axes stay at `size`. There is no second pass at another size: the messages say `initial size W×H` with that size. A `sizing` axis whose `$field` names a declared field that is not a `number` field of the type (directly, or in a branch of a `$switch` or `$if`) gets the warning `the axis cannot be resized` (`library.sizingField`), once per field and axis. The proof runs **in each mode** of the specialization's `tokens`, with the mode's tokens resolved (the text's size and family come from the token); the warning cites the mode (`type "card", the preview, mode dark, initial size 300×120: …`) the same warning in all modes comes out once, with no mode, and, without `tokens`, the message carries no mode.

## Single-line text, ellipsis and `maxLines`

In `formatVersion` 4, the `text` node's `font` gains three keys (all accept an expression, and `$field`/`$switch` apply as in the others):

| Key        | Values                      | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wrap`     | `"word"` (default) `"none"` | `"word"` wraps by word at the box's width. `"none"` is **one line per paragraph**: the text does not wrap. In a fixed-width box without `ellipsis`, the line that exceeds the box is **clipped by pixel** at the text's box (the letter comes out cut in half, like `white-space: nowrap; overflow: hidden`), with `align` `left`, `center` or `right`; in the app, in the viewer and in the MCP's PNG, which start each line in the same place (see "Where each line of clipped text starts"). |
| `ellipsis` | `true` / `false` (default)  | Text that does not fit ends in `…`: at the width, with `wrap: "none"`; at the height, after `maxLines` lines.                                                                                                                                                                                                                                                                                                                                                                                   |
| `maxLines` | integer ≥ 1                 | Maximum number of lines. The last allowed line carries the `…` (with `ellipsis`) or is cut (without). Zero, negative or fractional is an error.                                                                                                                                                                                                                                                                                                                                                 |

The text measurement (`hug`, wrapping and the drawing proof) receives the three keys and measures what the drawing shows: `wrap: "none"` measures a single line, and `maxLines` limits the height to `maxLines` × the line height. A single line wraps only when it exceeds the box's width by more than **0.5 px** (a single tolerance, the same in the engine, in the Konva measurer and in the drawing): the sum of the words' widths and the width measured by the DOM differ at the floating-point tip, and without the tolerance the last word would fall to the line below by a fraction of a pixel.

In a `formatVersion` lower than 4 they are an error (`template.children[0].font.wrap: only allowed with formatVersion 4`, also with an expression).

**An `ellipsis` text and the space (rule of #5491).** In a `row` the children are measured in order, so an `ellipsis` text is cut by the space it is given (the `…` closes what the space leaves) and the children after it get what is left; the text no longer yields a proportional share to its neighbors. As in Compose (a `Text` before an `Icon` in a `Row`), the following unweighted sibling may get 0 when the text takes the whole space; with `fill` on the text, the sibling keeps its size and the text takes the rest.

**Where each line of clipped text starts.** In a clipped text (`wrap: "none"` without `ellipsis`, fixed-width box) with several paragraphs, the lines align **with each other by the widest one** (the block) and the block aligns in the box by the `align`; a block wider than the box starts at the left edge, and the shortest line aligns inside it (`center` and `right`), not in the box. `justify` counts as `left`. This is what the app does and what the MCP's PNG draws. Text that is not clipped does not change.

**Only the lines that fit the height.** With a fixed height (`height > 0`), the app and the MCP's PNG draw only the lines that Konva keeps: the first always and each following one while `(k + 1) × lineHeight ≤ height` (3 lines in a box of 2 draw 2; in one of 2.5 lines, also 2), in every `verticalAlign`; `middle`, `bottom` and `cap-middle` count the drawn lines. With `ellipsis`, the cut by height applies as a `maxLines` equal to the lines that fit, and the last drawn line ends in `…`. The measurement (`hug`, wrapping, the `text larger than the box` warning) and `$lines` keep counting all the lines, and rich text (`runs`) is not cut by height.

When the wrapped lines exceed the node's height, or a word exceeds the node's width (the text only wraps between words, as in CSS with `overflow-wrap: normal`, and the whole word stays alone on the line, beyond the edge), and nothing cuts them (neither `maxLines` nor `ellipsis`), the drawing warns `text larger than the box: <node>`, which enters the "The component does not fit" pending item like `content larger than the box`. In both, the excess that **comes from text** has a tolerance of `max(1 px, 5%)` of the extent compared per text node (the DOM, the canvas and the MCP's HarfBuzz measure the same text with widths that differ by a fraction of it: `TEXT_SIZE_SHARE`, decision 13 of #3248).

**Shrink to fit (`fit` and `fitSizes`).** `formatVersion` 4 only. `font.fit` is `"none"` (default) or `"shrink"` (it accepts an expression, like the other font enums); `font.fitSizes` is a literal list of 1 to 8 sizes, each a number greater than 0 or a number expression, going strictly from the largest to the smallest. A literal `fit: "shrink"` needs `fitSizes`; `fitSizes` without `fit: "shrink"` has no effect. Neither key is part of a font `$token` composite. The candidates, in order, are `font.size` and then each `fitSizes` item; an item that is not greater than 0, or not smaller than the previous candidate kept, is skipped with the warning `invalid value in font.fitSizes: <value>`.

The limit is the text box's width as laid out (px, `fill`, `%`, or a `hug` text cut by `maxWidth`); a text with no width limit (a `hug` text without `maxWidth`) keeps `font.size`. A candidate **fits** when, measured at that width without `maxLines` or `ellipsis`, no line is wider than the box (with the wrap slack of 0.5 px); with `maxLines`, the text has at most that many lines; with `wrap: "none"`, each paragraph's single line must fit. The first candidate that fits wins. If none fits, the smallest applies, and then `ellipsis`, `maxLines`, the cut and the warning `text larger than the box` act as today.

What follows the chosen size: the measurement (`hug`, wrapping), the baselines, `cap-middle`, `$lines`, a `%` `letterSpacing`, a multiple `lineHeight` and the scene's `style.fontSize`; a `lineHeight` in px stays as written. The intrinsic sizes follow too: `min-content` is the widest word at the smallest candidate and `max-content` is the widest line at `font.size`. Only the engine chooses the size: the app and the MCP pick the same one with their own measurer, and neither drawer changes (they read the scene's `fontSize`).

It is not a continuous shrink and only the width decides (a text taller than its box is cut or warned as today). It does not apply to `runs`: a literal `fit: "shrink"` on a node with `runs` is the error `font.fit: does not combine with runs`, and from an expression the text keeps `font.size` with the warning `invalid value in font.fit: shrink`.

Money value:

```json
{
  "type": "text",
  "name": "value",
  "width": "fill",
  "font": { "size": 41, "fit": "shrink", "fitSizes": [32, 29], "wrap": "none" },
  "text": { "$field": "amount" }
}
```

The text is drawn at 41, then 32, then 29, until the amount fits the width, never ending in `…`. An app or MCP from before this stage refuses the keys with `unknown key: fit`.

## Centering on the capital letter: `cap-middle` (`formatVersion` 4)

`font.verticalAlign` accepts, besides `top`, `middle` and `bottom`, the value `"cap-middle"` (literal or by expression: a `$switch`/`$if` can return it). It is opt-in: `middle` still centers the **line box** (like CSS and the app's DOM) and no drawing that does not use the new value changes.

**The rule.** The block that goes from the **top of the first line's capital letter** to the **baseline of the last line** is centered in the node's box. It measures `capHeight + (n − 1) × lineHeight`; the first baseline sits at `(height − block) / 2 + capHeight` and the following ones go down `lineHeight`. With a single line, the center of the capital letter's height falls on the box's center, whatever the font. Text taller than the box draws only the lines that fit (see "Only the lines that fit the height") and the centered block is that of those lines; the `text larger than the box` warning does not change. It also applies to `maxLines` (it centers the lines that remain) and to `runs`, with the `capHeight` of the node's base font and the baselines of the first and last line.

**Where the `capHeight` comes from.** It is the capital letter's height of the effective font at the node's size, in fractional px: in the app and in the viewer, the canvas's `measureText('H').actualBoundingBoxAscent` (without it, `0.7 × size`). The text measurement (`hug`, wrapping, warnings) does not change: only the drawing position.

In a `formatVersion` lower than 4 the literal is an error: `template.children[0].font.verticalAlign: only allowed with formatVersion 4`.

## Baseline: `baselinePadding` and `align: baseline` (`formatVersion` 4)

Text is positioned by the **baseline**, like Compose's `paddingFromBaseline` and `alignByBaseline` (and CSS's `align-items: baseline`). The model does not know the font: whoever knows the baseline is the injected measurer, which returns `firstBaseline` and `lastBaseline` (px from the top of the text's box, with the text at the top) and `lineCount`. The three measurers use the same computation (`lineBaseline`: the center of the line plus half of `ascent − descent`), each with its font's measurements: Konva uses the canvas's `ascent`/`descent`, the MCP server, those of the free font it draws with, and the approximate one, `ascent` 0.93 and `descent` 0.24 × the size (Roboto 14/20's baseline gives 14.83, close to Compose's 15). A measurer that does not report the baseline falls back to the approximate one's computation.

- **`baselinePadding`** on the `text` node: `{ "top"?: Expr<number>, "bottom"?: Expr<number> }`, px greater than or equal to 0.
  - In the height's `hug` the node measures `max(top, first) + (last − first) + max(bottom, height − last)`: the distance never gets smaller than the font's own. A `top` smaller than the font's baseline is then worth the font's.
  - The text is drawn with the first baseline at `top` (the app and the MCP's PNG, within ≤ 0.5 px, in any font and at any zoom). With a fixed height or `fill`, `font.verticalAlign` stops applying on the node that has `top`: the literal combination is an error (`baselinePadding.top: does not combine with verticalAlign`); coming from an expression, the `top` wins.
  - `bottom` only: the text stays at the top and the `hug` grows at the bottom.
- **`layout.align: "baseline"`** in a `row` frame, in a row `repeat` and in the `row` slot: the children align by the **first baseline**. A `text` child's baseline is its first one (with the `baselinePadding.top`, when there is one); a frame's is that of the first child, in order, that has one; a node without text (a `rect`, an icon) uses the bottom of the box, like CSS. The `hug` row on the height measures from the highest top to the lowest bottom after aligning.
  - In a `column`, a literal `"baseline"` is an error (`baseline only applies in row`); coming from an expression, it falls back to `start` with the warning `invalid value in layout.align: baseline`.
  - In the slot, a child marking's baseline is that of its drawing (the same plan that the proof uses); the layout (**Arrange**) follows the rule.
- **Rich text (`runs`):** the baseline of each line is that of the node's base font. Larger runs can exceed it (see "Known limits").
- In a `formatVersion` from 1 to 3, both keys fail with `only allowed with formatVersion 4`.

## Height from content: `$lines` and `sizing` by expression (`formatVersion` 4)

A component's height can depend on **how many lines** the text occupies: the snackbar measures 48 with one line, 68 with two and the lines' height with three or more.

```json
{
  "formatVersion": 4,
  "sizing": { "width": "fill", "height": "hug" },
  "template": {
    "type": "frame",
    "height": "hug",
    "minHeight": { "$if": { "$gt": [{ "$lines": "msg" }, 1] }, "then": 68, "else": 48 },
    "layout": { "type": "column", "padding": [14, 16] },
    "children": [
      {
        "type": "text",
        "name": "msg",
        "text": { "$field": "msg" },
        "width": "fill",
        "height": "hug"
      }
    ]
  }
}
```

- **Two passes.** The number of lines is only known after laying out. With `$lines` in the template, the engine lays out once with `$lines` = 1, reads the number of **measured** lines of each cited node (at its final width) and lays out again with those numbers. If the second pass measures a different number on a cited node, the second one's stays and the engine warns `$lines unstable: <node>` (no third pass). Without `$lines` in the template there is a single pass: no drawing today changes.
- **What `$lines` counts.** The measured lines, not those that fit in the box (the cut by height is only the drawing's). With `font.maxLines`, at most `maxLines`; empty text, 0. A node that is not drawn (`visible` false) is 0 in the second pass.
- **Root limits.** The root's `minWidth`, `maxWidth`, `minHeight` and `maxHeight` accept an expression (and therefore `$lines`) and apply on the measured axis: this is the snackbar's 48/68 and the limits of the `search-bar` and the `text-field`. They now also apply in the rectangle fit (the marking's fit to the content uses the same measurement function: `fitComponentSize`, in `src/model/components/sizing.ts`).
- **`sizing` by expression.** See "The instance": the axis takes the px, the `fill` or the `hug` that the expression gives, evaluated with the instance's values.
- **Only in `formatVersion` 4.** `$lines` and the expression in `sizing` in a `formatVersion` from 1 to 3 fail with `only allowed with formatVersion 4`, at the key's path.

## Rich text: runs and inline box

In `formatVersion` 4, the `text` node accepts `runs` **in place of** `text`: a non-empty list of **runs**, each with its own style, which wrap together as a single text. It serves for bold or color in the middle of a sentence and for the "chip" (a box with a background inside the line, like the `overdue` label of an invoice). Use `runs` instead of replacing the label with spaces and drawing the chip on top with another node: the chip follows the text when it wraps or changes width.

Each run is an object with `text` (required) and the keys below, or an **icon run** (`{ "icon": … }`, see "Icon run" below). All accept an expression, and the run's `text` accepts `$field`, `$concat` and the others, evaluated like the node's `text` (a number becomes text, empty becomes empty text).

| Key               | Values                                                                                                                               | Effect                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`            | text, number or expression                                                                                                           | The run's text. Required.                                                                                                                                                                                                 |
| `weight`          | 100 to 900                                                                                                                           | Overrides the node's `font.weight`.                                                                                                                                                                                       |
| `italic`          | `true` / `false`                                                                                                                     | Overrides the node's `font.italic`.                                                                                                                                                                                       |
| `family`          | family or CSS stack                                                                                                                  | Overrides the node's `font.family` (family or CSS stack, as in `font`).                                                                                                                                                   |
| `size`            | number                                                                                                                               | Overrides the node's `font.size`. The run's line height scales with it (see below).                                                                                                                                       |
| `decoration`      | `none`, `underline`, `line-through`                                                                                                  | Overrides the node's `font.decoration`.                                                                                                                                                                                   |
| `decorationStyle` | `solid`, `dotted`, `dashed`                                                                                                          | Overrides the node's `font.decorationStyle`, also when the run's `decoration` comes from the node. No effect without a `decoration`. An app or MCP from before this stage refuses it with `unknown key: decorationStyle`. |
| `color`           | CSS color                                                                                                                            | Overrides the node's `color`.                                                                                                                                                                                             |
| `background`      | CSS color                                                                                                                            | **Makes the run a chip**: an inline box with that background. Without it, the run is just text.                                                                                                                           |
| `radius`          | number greater than or equal to 0                                                                                                    | The chip's corner radius. Only applies with `background`. Default 0.                                                                                                                                                      |
| `padding`         | number, or `[vertical, horizontal]` (numbers greater than or equal to 0; in `formatVersion` 4 each item is also a number expression) | The chip's breathing room: a number applies on both axes. Only applies with `background`. Default 0.                                                                                                                      |
| `baselineShift`   | number (px), or a signed percentage of the run's size (`"33%"`, `"-20%"`)                                                            | Moves the run up (positive) or down, for `sub` and `sup`. **The drawing only.** Default 0.                                                                                                                                |

Example, an invoice with the month in bold and a red chip at the end of the line:

```json
{
  "type": "text",
  "name": "aviso",
  "width": "fill",
  "color": "#1D1B20",
  "font": { "size": 14, "lineHeight": 20 },
  "runs": [
    { "text": "Invoice for " },
    { "text": { "$field": "mes" }, "weight": 700 },
    { "text": " " },
    {
      "text": "overdue",
      "color": "#FFFFFF",
      "background": "#B3261E",
      "radius": 8,
      "padding": [2, 6]
    }
  ]
}
```

The width measured for rich text is the width the line breaking sums (each word and each run of spaces measured apart), so a `hug` text is drawn on the lines it was measured with.

**Baseline shift (`sub` and `sup`).** `baselineShift` moves the **whole piece** up (a positive value) or down: the chip's background, the text and the decoration line, in the app and in the MCP's PNG, by the same px. A number is px; a percentage is of the **run's own size** (`"33%"` of a run of `size` 12 is 3.96 px; `"-20%"` goes down). It is **the drawing only**: the measurement (`hug` size, wrapping, `$lines`, the baselines and the warnings) is the same with and without it, so a shifted run needs room in the line height (the node's `lineHeight`) to avoid touching its neighbors. An expression that gives something other than a number or a percentage draws 0 with the warning `invalid value in baselineShift`. An app or MCP from before this stage refuses the key with `unknown key: baselineShift`.

```json
{
  "type": "text",
  "name": "formula",
  "width": "fill",
  "font": { "size": 14, "lineHeight": 22 },
  "runs": [
    { "text": "H" },
    { "text": "2", "size": 10, "baselineShift": "-33%" },
    { "text": "O and x" },
    { "text": "2", "size": 10, "baselineShift": "40%" }
  ]
}
```

**Icon run.** A run with `icon` in place of `text` puts an icon of the library's set (`icons` of the specialization) inside the line. It accepts only these keys, each literal or an expression:

| Key             | Values                                                   | Effect                                                                                                      |
| --------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `icon`          | the icon's name in the set, or an expression             | The icon. Required.                                                                                         |
| `color`         | CSS color                                                | Paints the icon's paths; default: the node's `color`.                                                       |
| `size`          | number (px)                                              | The icon's **height**; the width is `size × viewBox width / viewBox height`. Default: the node's font size. |
| `baselineShift` | number (px), or a signed percentage of the icon's `size` | Moves the icon up (positive) or down. **The drawing only**, as in a text run.                               |

The icon is an **unbreakable box**, like the chip, **centered vertically on the line**: it never breaks inside, its edges are wrapping opportunities, and one that does not fit in the rest of the line goes whole to the line below (larger than the whole line, it stays alone and exceeds the width). The line is as tall as the greatest of the node's `lineHeight` and the icon's `size`. With `ellipsis`, the icon comes out whole, never cut. In `rtl`, the pieces of the line run right to left and the icon takes the set's `mirror`, like the `icon` node. The run's `text` is empty, so the node's `text` is the concatenation of its text runs.

An **unknown name** keeps an empty box of `size × size` and warns `unknown icon: <name>`; a name that evaluates to **empty text** gives no piece and no warning, like an empty text run. A literal name (or a literal inside `$if`/`$switch`) that is not in the set is a `validate_library` error at `…runs[i].icon`, and an `enum` option read by the name that is not in the set warns, with the same codes as the `icon` node. `text` or any other text-run key (`weight`, `italic`, `family`, `decoration`, `decorationStyle`, `background`, `radius`, `padding`) on an icon run is an error (see "Validation"). An icon of the set can be in the line; a component still cannot. An app or MCP from before this stage refuses the key with `unknown key: icon`.

```json
{
  "type": "text",
  "name": "status",
  "width": "fill",
  "font": { "size": 14, "lineHeight": 22 },
  "runs": [
    { "icon": "check", "size": 16, "color": "#0a7a3d", "baselineShift": "-10%" },
    { "text": " Paid on " },
    { "text": { "$field": "date" }, "weight": 700 }
  ]
}
```

**Runs from a table field.** An item of `runs` can be `{ "field": "<table>", "template": { …run… } }` (the words of the `repeat` node): it gives **one run per row** of the `table` field, in order, between the fixed runs, and all of them wrap together as one text, by word. This is how a formatted text that comes as a list of pieces (an SDUI `html_tagged`: a text and a style for each piece) is drawn without numbered fields (`piece1`, `piece2`…).

- The `template` is **one run** (a text run or an icon run) or a `$switch` / `$if` that **picks the run of each row** (see "Rows that choose their kind" below). There is no `count` (the `repeat` has it) and no second run per row.
- The `template` reads the row's columns with `$field`; a column **shadows** a type field of the same name, and `$index` is the row's index (0-based), exactly as inside a `repeat`'s `template`. Any key of the run can be an expression of the columns (`$switch` on a `style` column picks the weight, the color or the chip).
- An **empty table** gives no run; a `field` that the instance does not provide warns `field not provided: <key>` (`engine.fieldMissing`), as in the `repeat`.
- Inside the `template` of a `repeat`, at any level, the `field` names a `table` column of the current row (an enclosing row's, or a top-level `table` field, when the current row has none): the item draws one run per row of **that row's** sub-table. The run's `template` reads the item's own row first (its columns and `$index`), then the enclosing rows, then the type's fields. The runs count toward the cap of 2000 rows in all.
- The library validator reads the item like a `repeat` (see "Validation").

```json
{
  "type": "text",
  "name": "body",
  "width": "fill",
  "font": { "size": 14, "lineHeight": 22 },
  "runs": [
    { "text": "Terms: " },
    {
      "field": "pieces",
      "template": {
        "text": { "$field": "text" },
        "weight": { "$switch": "style", "cases": { "b": 700, "h": 700 }, "default": 400 },
        "color": {
          "$switch": "style",
          "cases": { "h": "#0b5fff" },
          "default": "#1f2937"
        },
        "decoration": {
          "$switch": "style",
          "cases": { "h": "underline" },
          "default": "none"
        }
      }
    },
    { "icon": "check", "size": 16 }
  ]
}
```

With the rows `[{ "text": "Read the ", "style": "n" }, { "text": "policy", "style": "h" }, { "text": " first.", "style": "n" }]`, the line reads "Terms: Read the policy first." followed by the icon, and a row that does not fit in the rest of the line breaks in the middle, by word, like any other text (it does not jump whole to the next line as a `repeat` block would). An app or MCP from before this stage refuses the item with `unknown key: field`.

**Rows that choose their kind.** When a row can be a text or an icon (an SDUI `html_tagged` with inline icons), the `template` is a `$switch` (`cases`, optional `default`) or a `$if` (`then`, optional `else`) whose **results are runs**. The choice is made per row, at the expansion, with the row's columns and `$index` in scope: the `$switch` reads a column (or, when no column has the name, the type's field), and the `$if` evaluates its condition with the row in scope. Each result is a run like the single `template` (every key may still be an expression of the columns), and it is **one level only**: a result that is not a run object, a nested `$switch` or `$if` included, is `expected an object (run)`. A row with no matching case and no `default`, or a false `$if` with no `else`, gives **no run**, with no warning.

```json
{
  "type": "text",
  "name": "status",
  "width": "fill",
  "font": { "size": 14, "lineHeight": 20 },
  "runs": [
    {
      "field": "pieces",
      "template": {
        "$switch": "kind",
        "cases": {
          "text": { "text": { "$field": "text" } },
          "icon": { "icon": { "$field": "name" }, "size": 16 }
        }
      }
    }
  ]
}
```

With the rows `[{ "kind": "text", "text": "Paid " }, { "kind": "icon", "name": "check" }, { "kind": "text", "text": " today" }, { "kind": "note" }]`, the line draws "Paid ", the check icon and " today", in that order, wrapping together as one text; the last row (`note`) matches no case and gives no run. An app or MCP from before this stage refuses a branching `template` with `unknown key: $switch` (or `unknown key: $if`).

**Markdown in the runs: `{ "markdown": … }`.** An item of `runs` can be `{ "markdown": <text expression> }`: restricted markdown (the same reader the library documents use, `parseMarkdown` with the line breaks kept) that becomes runs **where the item stands**, between the fixed runs and a runs table, before or after them. It is the way to draw a text a person wrote (a note, a comment, an SDUI `markdown` field) with bold, code, lists and link labels, without splitting it into pieces by hand. The expansion happens before the engine, with the runs tables, so the canvas, the MCP image, the viewer and the measurement draw and measure it like the same text written as runs by hand: the same `hug` width and the same `$lines`.

| Key                            | Values                                                                 | Effect                                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `markdown`                     | text, number or expression                                             | The markdown text, evaluated like a run's `text` (empty gives no run). Required.                           |
| `strong`, `em`, `code`, `link` | an object with any run key but `text`, each a literal or an expression | The style of that mark. It goes **over the default**, key by key; everything not said comes from the node. |

The defaults are `strong` = `weight` 700, `em` = `italic` true, `code` = `family` `{ "$token": "font-mono" }` and `link` = `decoration` `underline`. Marks that nest merge (`**a *b***` is bold, and the `b` is bold italic).

- **Paragraphs** are separated by one empty line (`\n\n`) and a single line break in the text is kept.
- **Lists.** A list item is one line prefixed `• ` (unordered) or `<n>. ` (ordered), with two no-break spaces of indent per nested level and no hanging indent. Its text keeps the marks.
- **Plain lines.** Headings, quotes and tables become plain lines of their inline text (a table row is one line, its cells joined with `|`); they have no size, weight or bar of their own. A fenced code block is one `code` run per line.
- **Links.** A link is its **label** with the `link` style: the address is dropped and the label is not clickable in this item.
- **Raw HTML** stays text, and a hostile text never fails: what the reader cannot take is drawn as text.
- Inside a `repeat`'s `template` the item reads the row's columns (`{ "markdown": { "$field": "body" } }` is the row's `body`), like any run expression.

```json
{
  "type": "text",
  "name": "note",
  "width": "fill",
  "font": { "size": 13, "lineHeight": 18 },
  "runs": [
    {
      "markdown": { "$field": "body" },
      "link": { "color": "#0b5fff" },
      "code": { "background": "#f1f3f5", "radius": 3, "padding": [0, 3] }
    }
  ]
}
```

With `body` = `"Pay **now** with `card`\n\n- see [the policy](https://example.com)\n- ask support"`, the node draws "Pay" and "now" in bold and "card" in the mono font in a chip, an empty line, and two lines `• see the policy` (the label underlined and blue) and `• ask support`. An app or MCP from before this stage refuses the item with `unknown key: markdown`; `text` next to `markdown` is `unknown key: text`.

**Marked-up text in the runs: `{ "markup": …, "format": … }`.** An item of `runs` can be `{ "markup": <text expression>, "format": "<id>" }`: a text that carries its own tags (an SDUI `html_tagged` string, BBCode, a small tag DSL), read through an **inline format** that the specialization declares at its root (`inlineFormats`, see `SPEC-FORMAT.md`) and turned into runs **where the item stands**, between the fixed runs, a runs table and a `markdown` item. It replaces the auxiliary `table` field (`parts`) that a library kept only so the canvas could draw the text: the annotation holds the very `string` the code reads. The expansion happens before the engine, with the runs tables, so the canvas, the MCP image, the viewer and the measurement draw and measure it like the same text written as runs by hand: the same `hug` width and the same `$lines`. No library code runs: the format is a table.

| Key      | Values                     | Effect                                                                                                   |
| -------- | -------------------------- | -------------------------------------------------------------------------------------------------------- |
| `markup` | text, number or expression | The marked-up text, evaluated like a run's `text` (a number becomes text; empty gives no run). Required. |
| `format` | a literal id               | The `id` of an entry of the specialization's `inlineFormats`. Never an expression. Required.             |

- **The syntax** (shown with the default delimiters `<` and `>`; a format may declare others, `["[", "]"]` reads BBCode): an opening tag `<name attrs>`, a closing tag `</name>` and a self-closing tag `<name attrs/>`; a name is a letter followed by letters, digits, `_` or `-`, matched case-insensitively. Attributes are `key="value"`, `key='value'`, `key=value` (up to whitespace or the closing delimiter) and a bare `key` (the value `"true"`); the BBCode form `[name=value]` gives the attribute `value`. Names are lowercased. Any delimiter sequence that is not a tag is **literal text** (`a < b` draws as written), and so is a tag longer than 4096 characters. Spaces around `=` are allowed. With `entities: true` in the format, `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&nbsp;`, `&#<n>;` and `&#x<h>;` are decoded in the text and in the attribute values.
- **The cascade.** Each piece takes the node's base, then the `style` of each open tag from the outermost to the innermost: the inner tag wins **per key**. A tag's `before` and `after` texts are drawn in that tag's style (`"li": { "before": "• ", "after": "\n" }`), a `hide` tag draws nothing (nested tags included) and an `icon` tag draws the icon run in place of the tag (written with content, `<img name="x">text</img>` draws the icon and then the content in the outer style).
- **What a tag reads.** Each tag occurrence is its own scope: its expressions (`$field`, `$has`, `$eq`, `$switch`, tokens) read **only that tag's attributes**, an attribute the tag does not carry being empty, and never the fields of the type; `$token`s resolve in the instance's drawing mode like any run's.
- **Broken markup never fails.** A closing tag closes the innermost open tag of its name and every tag opened inside it; a closing tag with no open match is dropped, with no warning; tags still open at the end close there.
- **Unknown tag and format.** A tag the format does not declare draws its content in the outer style, without the tag, with the warning `unknown tag: <name>` (once per name per instance). A `format` the component does not carry draws the raw text as one plain run with `unknown inline format: <id>`.
- **Limits.** At most 1000 pieces per item and 32 tags open at once; beyond them the rest is dropped (or the deeper tag ignored and its content drawn) with the warning `markup limited to 1000 pieces and 32 open tags: <node>`.
- Inside a `repeat`'s `template` the item reads the row's columns (`{ "markup": { "$field": "text" }, "format": "html" }` is the row's `text`), like any run expression.
- It is **not a run**: as the `template` of a runs table (or a branch of it) it is the error `markup is not a run: use it in runs`.

```json
{
  "type": "text",
  "name": "terms",
  "width": "fill",
  "font": { "size": 13, "lineHeight": 18 },
  "runs": [{ "markup": { "$field": "text" }, "format": "html" }]
}
```

With the format `html` (`b` with `style: { weight: 700 }`, `i` with `style: { italic: true }` and `br` with `before: "\n"`) and `text` = `Read <b>the <i>terms</i></b><br/>now`, the node draws "Read ", "the " in bold, "terms" in bold italic, a line break and "now"; `<blink>oi</blink>` draws "oi" with the warning `unknown tag: blink`. An app or MCP from before this stage refuses the item with `unknown key: markup`; `text` next to `markup` is `unknown key: text`.

**The mention chip of a `markdown` item.** When the item's text is exactly `{ "$field": <key> }` of a `mentions` field (the note's text), or an `$if` whose taken branch is, and the instance has mentions, each `@[email]` outside inline code and code blocks is drawn as a chip instead of `@Name`; no format key is added. The text comes from the reserved `$mentionText.<key>` value and the faces from `$mentionFaces` (see the people and mentions docs); an email is found before the markdown is read, so its characters never start emphasis, and inside `` `code` `` or a code block it stays `@[email]` as written. Any other expression around the field (`$concat`, `$switch`) and every plain `text` run draw the `@Name` text.

**The author chip.** A `markdown` item whose text is exactly `{ "$field": "$author.mention" }` (or `$editor.mention`) draws one chip for the creator (or the last editor): the initials or photo and the person's current name, the same chip a `mentions` field draws. Any other expression around it draws `@Name`. See "The `$author.*` and `$editor.*` pseudo-fields".

The chip is a pill, as tall as the run's line height + 2, with a radius of half that height and the run's color at alpha 0.12 as background. It holds a circle of height − 4 diameter, 2 px from the left edge, with the person's initials (white, weight 700) on their drawing color, or their photo when the host has it; the name (no `@`) starts 4 px after the circle, in the run's color and font at weight 600 (700 inside bold), and ends 8 px before the right edge. It is an unbreakable atom: it moves whole to the next line and `ellipsis` never cuts it. Its width never depends on the photo. The scene run carries it as `avatar` (`initials`, `color`, `diameter`, `person`, `photo`; the last two empty without a profile or a photo). An older app or MCP draws the same text as `@Name`, and one that does not know `avatar` draws the chip's background and the name.

**What belongs to the node and what to the run.** The node gives the base: the `font` and the `color`. The run overrides only `weight`, `italic`, `family`, `size`, `decoration`, `decorationStyle` and `color`. `lineHeight`, `letterSpacing`, `align`, `verticalAlign`, `wrap`, `ellipsis` and `maxLines` are **the node's only** and apply to all runs (they do not exist on the run: unknown key).

**Line wrapping.** The runs wrap **as a single text, by word**, and not one run per line:

- The wrapping opportunities are the **spaces of runs without a background** and the **edges of a chip**. A word that crosses runs with no space between them (`"Pa"` and `"gar"`) is a single word: bold in the middle of the word does not split it.
- `\n` in a run without a background breaks the line; in a chip it becomes a space.
- A space at the start of the line is **discarded** in a run without a background and **kept** in a chip (the chip draws the whole text, with the leading space inside the padding). A space at the end of the line does not count toward the width.

**The chip.** It is an unbreakable atom: the width is the text's plus 2·h (the horizontal `padding`) and the height is the run's line height plus 2·v (the vertical). If it does not fit in the rest of the line, it goes **whole** to the line below; if it is larger than the whole line, it stays alone on the line and exceeds the width (it never breaks inside). A library component inside the line does not exist: the chip is a run, not a node (an icon of the set can be in the line as an icon run, below).

**Line height.** A run's line height is the node's `lineHeight` times the run's size over the node's size (a run with `size` 21 in a node of 14 and `lineHeight` 20 has a line of 30). Each line has the greatest height among the node's and its pieces'; the chip counts with the vertical padding (a chip with `padding` `[2, 6]` on a line of 20 makes the line 24). The pieces are **vertically centered** on the line, not aligned by the baseline (see "Known limits").

**Ellipsis and maximum lines.** The node's `wrap`, `ellipsis` and `maxLines` apply to rich text. `ellipsis` removes characters from the end of the line's last text piece (it cuts in the middle of a run, if needed; a chip comes out whole, never cut) and the `…` uses that piece's font.

In a `formatVersion` lower than 4, `runs` is an error (`template.children[0].runs: only allowed with formatVersion 4`). Other errors: `text` and `runs` together (`template.children[0]: text and runs together: use one or the other`), an empty `runs` or one that is not a list (`template.children[0].runs: expected a non-empty list of runs`), a run without `text` (`template.children[0].runs[0].text: required field`) and an unknown key in the run (`template.children[0].runs[1].bogus: unknown key: bogus`); in a `markdown` item, `text` or any other run key next to `markdown` (`template.children[0].runs[0].text: unknown key: text`), a style object that is not an object (`template.children[0].runs[0].strong: expected an object`) and a key that is not a text-run style inside it (`template.children[0].runs[0].strong.text: unknown key: text`).

## Text measurement

`hug`, line wrapping and the height of a text depend on the **text measurement**, which the engine receives from outside (a `TextMeasurer` function). There are two:

- **Real**, in the browser: Konva measures the text with the loaded font. It is the `konvaMeasurer`, used by the app and by the viewer. The line height follows CSS (see `lineHeight` in "Nodes"): the Chromium test (`tests/e2e/textMetrics.spec.ts`) checks that the canvas and the DOM measure the same height (2 lines of `lineHeight` 18.5 px = 37).
- **Within a space.** A `hug` text is measured twice when it does not fit: its single line (no limit) and at the space it is given (`min(single line, space)`, a word wider than the space keeps its width); each measure is remembered by (text, limit). `measureComponent` and `fitComponentSize` measure the same way.
- **Free font, in the MCP server**: `createMeasurer` (`mcp/image/textMeasurer.ts`) measures with HarfBuzz (WebAssembly), the shaping engine of the browser, and the built-in font (Mapping Sans and Mono, regular and bold) or the library's `fonts`, applying every GSUB and GPOS lookup of the font (kerning, ligatures, contextual alternates, alternate glyphs) and `letterSpacing`; `render_marking`/`render_container` draw the letters with the same font, so measurement and drawing go together. The server reads `.ttf`, `.otf`, `.woff` and `.woff2` fonts (`.woff2` is decoded by the server itself, `mcp/image/woff2.ts`), but not a font collection (`.ttc`, or a WOFF2 with the `ttcf` flavor); a file that is not a usable font (a collection, a corrupt file, no `head`/`hhea` table or no code point) is not read and the built-in font applies to that family. Without the component's font (the app's system font), the width is that of the free font, not the app's. As a last resort, a text whose shaping fails is measured and drawn with the built-in font (Mapping Mono for a monospace family name such as `JetBrains Mono`, library font or not, Mapping Sans otherwise), with the ascent, descent, `cap-middle` and baseline of that same face, so a library font never makes a tool fail; `validate_library` warns about a font the server cannot lay out. With the built-in fonts, a pair kerned by the font (`AV`, `To`, `Ty`, `Ti`) is a little narrower than it was before the server used HarfBuzz, which is what Chromium draws. **Variable fonts and letter spacing follow Chromium:** a library font with an `fvar` table is set like Chromium sets it (stage #2574, 0.58.1): `wght` = the text's weight, clamped first to the weight range the entry declares in `fonts` and then to the axis (a `wght` 100 to 900 font declared `"400"` and asked for 700 measures at 400 and gets the synthetic bold; declared `"100 900"` it measures at 700 with none); `opsz` = its size in px (Chromium's `font-optical-sizing: auto`), clamped to the axis; `slnt` comes from the **declared** style, whatever style the text asks for: −14 for a face declared `italic` and 0 for one declared `normal`, clamped to the axis, even when the axis default is not 0; `ital` and every other axis stay at their defaults, and a font without `fvar` gets no variations. A text with a non-zero `letterSpacing` is shaped once, as a whole, without the optional ligatures (`liga`, `clig`) and the contextual alternates (`calt`), which Chromium turns off for spaced text, and the spacing goes after each character; the width is the advance plus `letterSpacing` for each code point. `tests/e2e/shapingParity.spec.ts` checks the server's widths against Chromium's text layout within 0.1 px (the app's `konvaMeasurer` is not the reference there: it measures without the canvas `letterSpacing`, so it keeps `ii` → `m` when spaced).
- **Missing glyph, in the MCP server** (stage #4002, C1): a character that neither the font that draws the text (the library's or the built-in one) nor the built-in fallback has a glyph for (HarfBuzz glyph 0; control, format, space and combining characters are not checked) is drawn as an empty box. The measurer and the raster record it, and the batch (`plan_changes`, `propose_changes`) reports `missing-glyph` in its `warnings` with `char`, `codepoint`, `font` and the `op` and `node` of the tree whose text has it; a render's `warning` carries the same line. The app draws with the browser's fonts and does not change.
- **Mixed-direction text (bidi), in the MCP server** (stage #2448, 0.57.6): each line the server measures or draws is split into directional runs with the Unicode bidirectional algorithm (UAX #9, `bidi-js`), with the node's `direction` as the base (`ltr` when absent). Each run is shaped in its own direction and with its own script, and the runs are laid out in visual order: a Hebrew or Arabic run inside a Latin line comes out reversed in place, a number inside an `rtl` line keeps its left-to-right order, a neutral at the edge of an `rtl` line (`Pay invoice.`) goes to the left, where Chromium puts it, and a bracket in a right-to-left run is mirrored. The width of a mixed line is the sum of its runs, so it can differ by fractions of a pixel from what a single shaping gave (kerning does not cross a run boundary). A text with no code unit at or above U+0590 in `ltr` is one run and measures and draws exactly as before. Each line and each rich-text piece is reordered on its own; a justified line is reordered as a whole, as in the DOM: each word is laid out in the direction of its run, the words of a right-to-left run go from right to left, and every space gets the same share of the slack. The reference is Chromium's text layout (the DOM), checked within 0.1 px by `tests/e2e/shapingParity.spec.ts`.
- **Weight and style, in the MCP server** (stage #2448, 0.57.6): a library family is matched like CSS (Fonts 4, 5.2): the style first, then the weight (a weight inside a face's range matches it; from 400 to 500 the faces up to 500, then the lighter ones, then the heavier; below 400 the lighter, then the heavier; above 500 the heavier, then the lighter), so faces 400 and 900 asked for 550 measure with the 900 one, as in Chromium. A text of weight 600 or more whose chosen library face has no weight from 600 is drawn with **synthetic bold**, as the browser does: each contour grows by `size × ratio / 2` (Skia's ratio, 1/24 up to 9 px and 1/32 from 36 px) with miter joins; the advance does not change, so no measurement moves. An italic text whose face is not italic is **slanted**: 0.25 for a library face (Chromium's skew) and 0.2 for the embedded fonts; a library italic file is not slanted again, and neither is a file that already slants (stage #2574, 0.58.1): one whose `OS/2.fsSelection` has bit 0 (italic) or bit 9 (oblique) set, or a variable font whose `slnt` or `ital` default is not 0, declared `normal` and asked for in italic, is drawn with no skew, as Chromium draws it (`head.macStyle` and `post.italicAngle` alone do not count). The embedded fonts are never emboldened (they have a bold file). Ship the real bold and italic files for the real drawing.
- **Baseline:** the three measurers also return `firstBaseline`, `lastBaseline` and `lineCount` (see "Baseline"); the `ascent`/`descent` come from Konva's canvas, from the server's free font and, in the approximate one, from 0.93 and 0.24 × the size.
- **Approximate**, in Node (and in the model tests): `approximateMeasurer`, with no canvas. Width ≈ 0.55 × the font size per character (0.6 if the weight is 600 or more) plus the letter spacing; height = number of lines × line height; with a maximum width, it wraps by words; it respects `wrap`, `ellipsis` and `maxLines` and returns the lines already cut (`lines`).

Rich text (`runs`) uses the same measurement: the runs' layout measures each piece of a line with the measurer, in the run's font, and **the same layout** serves the `hug` measurement, the validator's drawing proof and the drawing. That is why the height of a `hug` text with `runs` is the sum of the lines (with the chip's height) and the width is that of the widest line. The MCP server also draws rich text with letters (`render_marking`, `render_container` and the `get_marking_image` of a container without a file), with the built-in free font.

Whoever reads a warning ending in **`(approximate)`** (the library validator's drawing proof, in the MCP server or in the skill) should understand that some text of that drawing was measured with the embedded font in place of its family (a family that is not a library font and does not start with `Mapping Sans` or `Mapping Mono`, so text in the default font is not approximate in the MCP's drawing proof, which measures with those very faces; the validator's `approximateMeasurer` is unchanged; a drawing set in a library family does not carry it, even in a library with other fonts): a "content larger than the box" warning can disappear, or appear only at another size, when the browser measures with the real font. The warning is a signal to look, not a verdict. And the opposite also holds: without the warning, the browser may measure a little wider.

## Validation

`parseComponent(json)` (in `src/model/components/parseComponent.ts`) returns the same contract as `parseSpec`:

```ts
{ ok: true; component: ComponentFile }
| { ok: false; issues: { path: string; message: string }[]; errors: string[] }
```

- **`weightFill` (`formatVersion` 6):** on a template node or at the root without a `weight` key beside it, `weightFill: only valid next to weight`; in a version before 6, `only allowed with formatVersion 6`, at the key's path; a literal that is not a boolean is an error.
- **`fill-max` (`formatVersion` 5):** the literal in a node's `width`/`height` and in the root `sizing` is valid from 5; in a lower version it is `only allowed with formatVersion 5`, at the key's path (`template.children[0].width`, `sizing.height`). By expression in a lower version the drawing falls back to the node type's default with the warning `invalid value in width: fill-max`. A `weight` on a `fill-max` child is `weight: only valid on a fill child on the main axis of a row or column`.
- **`fill` on a `text` node (warning, level 1):** `fill` is a base key of every node and a `text` node accepts it, but the text is drawn with `color` (`buildText` replaces the node's fills with it), so the key does nothing. `parseComponent` and the library validator warn at `<node>.fill`: `fill does nothing on a text node; the text color is color`. The file stays valid and the drawing does not change.
- `errors[i]` is `"path: message"` (or just the message when the path is empty), with the JSON path of the problem: `template.children[1].text: expected text or number`.
- The format is **strict**: an unknown key in any node, expression, style or at the root is a problem (`unknown key: <key>`). Other problems: wrong `format`/`formatVersion` (`expected 1, 2, 3, 4 or 5`), `image` in a `formatVersion` lower than 3 (`the image node only exists in formatVersion 3`), `src` outside the `image` node's rule, `width`/`height` `hug` on the `image` (and `min-content`/`max-content`: `the image node does not accept min-content or max-content: the layout does not depend on the downloaded image`), `repeat` in a `formatVersion` 1 (`the repeat node only exists in formatVersion 2`, at the node's path), the `icon` node, `runs`, `stroke.cap`, `stroke.join`, `stroke.sides`, `stroke.offset`, `stroke.gap`, `shadow.spread`, `shadow.inner`, `shadow` as a list, `layout.reverse`, `layout.wrap`, `layout.lineGap`, `layout.maxPerLine` or `layout.maxLines` (also the four on the `repeat`), `stroke.dash` by expression, `layout.justify` `space-around` or `space-evenly`, `font.wrap`, `font.ellipsis` or `font.maxLines` (a `font.maxLines` that is not an integer greater than or equal to 1: `expected an integer greater than or equal to 1`), `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `repeat.distribute` or an expression in `layout.type`, `layout.align`, `layout.justify`, `width` or `height` in a `formatVersion` lower than 4 (`only allowed with formatVersion 4`, at the key's path), `width`/`height` `min-content` or `max-content` and `sizing.width`/`sizing.height` with them in a `formatVersion` lower than 4 (`only allowed with formatVersion 4`, at the key's path), `text` and `runs` together on the same node (`text and runs together: use one or the other`, at the node's path), an empty `runs` or one that is not a list (`expected a non-empty list of runs`), a run without `text` or with an unknown key, a run's negative `padding` or `radius`, `lineGap`, `maxPerLine` or `maxLines` without `wrap` (`layout.lineGap: only applies with wrap`), a literal `min` greater than the `max` of the same axis (`<node>.minWidth: cannot be greater than maxWidth`), a negative `minWidth`, `maxWidth`, `minHeight` or `maxHeight` or one that is not a number (`expected a number greater than or equal to 0`), `distribute` outside `none`/`fill`, an empty or repeated `sides` or one outside `top`/`right`/`bottom`/`left`, `sides` on `ellipse` or `path`, `stroke.offset` outside `frame`, `rect` and `ellipse` (`only applies in frame, rect and ellipse (this is <type>)`) or negative, `stroke.gap` outside `frame` and `rect` (`only applies in frame and rect (this is <type>)`), together with `sides` (`gap does not apply with sides`), without `node` (`required field`) or with a `node` that is not the name of a template node (`stroke.gap.node: node not found: <name>`), `shadow` an empty list or with more than 4 shadows (`shadow: expected 1 to 4 shadows`), the `$token`'s `alpha` outside a color (`alpha only applies to a color $token`) or outside 0 to 1, `over` outside a color (`over only applies to a color $token`), `font.align: justify` or `fit` `fill-width`, `fill-height`, `scale-down` or `none` in a `formatVersion` lower than 4 (`only allowed with formatVersion 4`, at the key's path), `repeat` without `field` or without `template`, `repeat` or `slot` inside a `repeat`, an `id` outside the pattern, invalid `size`/`minSize`, a `minSize` greater than `size`, a template root that is not a `frame`, `children` or `layout` on a node that is not a frame (the `slot` accepts `layout`), a node size outside `number`/`fill`/`hug`/`min-content`/`max-content`/`NN%` (`expected a number greater than or equal to 0, "fill", "hug", "min-content", "max-content" or "<number>%"`; in `sizing`, without the `"<number>%"`), an expression with more than one operator, a condition without an operator, a font weight outside 100 to 900, an empty color.
- **`$author.*` and `$editor.*` (`formatVersion` 4):** in a version lower than 4 each is `only allowed with formatVersion 4`, at the cited path (also in `sizing`); in version 4 only `$author.name`, `$author.mention`, `$author.date`, `$editor.name`, `$editor.mention` and `$editor.date` exist, and any other (`$author.photo`, `$editor.email`) is `field does not exist: <name>`. The library validator does not report them as undeclared fields. An app or MCP from before this stage refuses a library that uses them.
- **`$style.name` (`formatVersion` 4):** in a version lower than 4 it is `only allowed with formatVersion 4`, at the cited path (`$field`, `$has`, `$switch` or the first item of `$eq`); in version 4 any other `$style.<name>` is `field does not exist: $style.<name>`. The library validator does not report `$style.name` as an undeclared field. An app or MCP from before this stage reads the name as a field of the type and refuses it (`field does not exist` in the library check, an empty value in the drawing).
- **Dotted `$field` into an `object` field (specialization `formatVersion` 35; the component stays at `formatVersion` 4):** `$field`, `$has`, `$eq`, `$switch` and the boolean `$field` accept a dotted path (`variant.kind`). `parseComponent` reads it as a plain name, so a component with no dotted path gives the same errors as before; the library validator (level 2) checks the path against the type: the first part must be a field (or, in a `repeat`, a column of the row) and each next part an inner field of an `object`, else the warning `library.fieldPathUnknown` (`the drawing reads "<path>", which is not a field of the type "<id>"`), at the node's path. An `object` field read through any of its paths is used (no `library.fieldUnused`). `preview` and `examples[].values` take the object (a table inside has rows with no `_id`), checked at every level with the full path, and level 3 draws them. An older MCP finds no field with that name and draws the `default`.
- **Hints from other vocabularies:** a key or a value that CSS, Compose, SwiftUI, Flutter or an auto-layout frame writes by habit is still an error, and the message names the format's own. An unknown key that is one of those names says `; this format uses <key>`, with the path relative to the object where it was written, and only a key that object would take (a `none` layout is never told `gap`) (`template.justifyContent: unknown key: justifyContent; this format uses layout.justify`; inside `layout`, `template.layout.rowGap: unknown key: rowGap; this format uses gap or lineGap`, both rows when the name belongs to two); any other unknown key keeps `unknown key: <key>` exactly. An invalid literal value that is another vocabulary's keeps its message and gains `; this format writes "<value>" as <use>` (`template.layout.justify: expected one of: start, center, end, space-between, space-around, space-evenly; this format writes "flex-start" as start`); the places are `layout.type`, `layout.justify`, `layout.align`, a node's `width` and `height`, `sizing.width`, `sizing.height` and `direction`, and an expression's value is not hinted. The names and values are the ones in "Equivalents in other vocabularies"; a foreign `fixed` is written `<number>` (a size in px). The codes are `component.unknownKeyUse` and `component.unknownKeyUseEither` for a key, and the check's own code with `Use` after it (`component.expectedOneOfUse`, `component.expectedLayoutFlowUse`, `component.expectedSizeUse`, `component.expectedSizingUse`) for a value, in both languages.
- **Pinned drawing mode (`formatVersion` 4):** at the node's path, `drawingMode: expected an object of axis names to entries`, `drawingMode: expected at least one axis`, `invalid axis name; use [a-z0-9][a-z0-9-]*` and `invalid entry name; use [a-z0-9][a-z0-9-]*` (at `…drawingMode.<axis>`), on a frame a value that is not a literal is `a frame pins a literal entry; choose the entry by a field on a component node`, `drawingMode` on any other node is `unknown key: drawingMode`, and in a version lower than 4 it is `only allowed with formatVersion 4`. On a `component` node any expression object passes level 1. The library validator (level 2, at `<node>.drawingMode.<axis>`, all errors) adds `the axis "<axis>" is not declared in the specialization tokens`, `the axis "<axis>" has no entry "<entry>"` (once for each candidate) and, on a `component` node, `the drawing mode of a component node must resolve to a known list of entries: a literal, $field of an enum field, or $switch/$if with literal results`.
- **Package images** (`formatVersion` 4; errors from the library validator, level 1, at the `image` node's path in the component file, the total at the package): `file not found: <path>`, `image is not PNG, JPEG or WebP: <path>`, `image larger than 1 MB: <path>`, `image larger than 2048 px: <path> (<w>×<h>)`, `the package images exceed 8 MB`, and, from the parser, `src: in $switch and $if every result must be a package image path`. Without bytes (a reader that only knows the file exists) only existence and extension are checked. Level 3 (drawing proof): an example's `$field` value or a `preview` value that is a package path missing from the package gives the warning `package image not found: <path>`, and the drawing shows the placeholder.
- **Reading direction (`formatVersion` 4):** `direction` on a node, `anchors.start`, `anchors.end`, `font.align` `start` or `end`, `mirror` (on the `icon` and on the `path`) and the `$direction` condition in a version lower than 4 are `only allowed with formatVersion 4`, at the key's path. The other problems: `direction` outside the set (`expected one of: ltr, rtl`), `anchors.start` together with `left` (`anchors.start: does not combine with left`) and `anchors.end` together with `right` (`anchors.end: does not combine with right`). In the icon set file (`mapping-icons`), a `mirror` that is not a boolean is `expected true or false`, `mirror` with `formatVersion` 1 is `only allowed with formatVersion 2` a `fillRule` in a `formatVersion` 1 or 2 file is `only allowed with formatVersion 3` and a `formatVersion` outside 1, 2, 3 and 4 is `must be 1, 2, 3 or 4`, and a gradient `fill` or a `clip` in a file below `formatVersion` 4 is `only allowed with formatVersion 4` (see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Icon set").
- **Gradients (`formatVersion` 4):** `fill.type` outside the set is `expected "linear", "radial" or "angular"` (at `fill.type`); `fill.center` that is not two numbers from 0 to 1 is `expected two numbers from 0 to 1`; `fill.radius` that is not greater than 0 is `expected a number greater than 0`; fewer than two stops is `expected at least 2 stops`. In a `formatVersion` 1 to 3, a gradient that is not `linear` is `only allowed with formatVersion 4`, at the `fill.type` path (also inside the results of `$switch`/`$if`).
- **Grid track list (`formatVersion` 4):** `columns` and `rows` that are not an integer greater than or equal to 1 nor a list are `expected an integer greater than or equal to 1 or a list of tracks` (at the key); a list of fewer than 1 or more than 24 items is `expected 1 to 24 tracks` (at the key); an item outside the set is `expected a number ≥ 0, "<n>fr" or "hug"` (at the item's path, `layout.columns[2]`: `"0fr"`, a negative px and `"auto"` are each one). A list in a `formatVersion` 1 to 3 is `only allowed with formatVersion 4`, at the key's path. From an expression, a value outside the set is not an error but the engine warning `invalid value in layout.columns: <value>` (a single track applies).
- **Percent tracking, `padding` items and `$token` in `sizing` (`formatVersion` 4):** `font.letterSpacing: expected a number or a percentage ("2%")`; a `padding` list item is checked as a non-negative number (`layout.padding[1]: expected a number greater than or equal to 0`); in a version lower than 4, an expression item of a `padding` list and a percent text of `font.letterSpacing` are `only allowed with formatVersion 4`. A value that resolves to something invalid at draw time warns `invalid value in font.letterSpacing: <value>` and draws 0.
- **Variables (`let` and `$var`, `formatVersion` 4):** `parseComponent` replaces the `$var`s before checking (see "Variables: `let` and `$var`"); the new problems are the name outside the pattern (`expected a variable name ([a-z][a-zA-Z0-9]*)`), `undefined variable: <name>`, `variable cycle: a → b → a`, `variable expansion too large (more than 100000 nodes)` and `only allowed with formatVersion 4` on a `let` or `$var` of an earlier version. The paths of a variable's content carry `$var(<name>)`.
- **Scrolling slot (`layout.scroll`, `formatVersion` 4):** a literal boolean or, in `formatVersion` 8, a boolean expression, on a `row`, `column` or `grid` slot. On a frame it is `scroll is only valid on a slot`, on a `none` layout `scroll needs a row, column or grid layout` (`false` is accepted anywhere a slot is, as no key; with a literal `type: "none"` an expression is refused too), a literal that is not a boolean (`"true"` included) `expected true or false`, all at `layout.scroll`; in a `formatVersion` from 1 to 3 the key is `only allowed with formatVersion 4`, and in one from 1 to 7 an expression is `only allowed with formatVersion 8`, both at `layout.scroll`.
- **Intended overflow (`overflow` and `childOverflow`, `formatVersion` 4):** in a version lower than 4 each is `only allowed with formatVersion 4`, at the key's path. A value other than `"intended"` (or an expression) is `expected one of: intended`; `overflow` on the template root is `not valid on the root` and on a `repeat` it is `unknown key: overflow`; `childOverflow` on a node that is not a `slot` is `unknown key: childOverflow`.
- **Absolute children (`position`, `formatVersion` 4):** in a version lower than 4 it is `only allowed with formatVersion 4`, at the key's path. A value other than `"absolute"` (or an expression) is `expected one of: absolute`; `position` on the template root or on the root of a `repeat`'s `template` is `not valid on the root`. It is valid on every other node type, `repeat` and `component` included.
- **Links (`action`, `formatVersion` 4):** in a version lower than 4 it is `only allowed with formatVersion 4`, at the key's path. `action` that is not an object is `expected an object with `open``; a key other than `open` is `unknown key: <key>`; a missing `open` is `required field`; a literal `open` that is not text is `expected text` and one that is neither empty nor a live address (an absolute `http(s)://` one or `mapping://`) is `not a link: expected an absolute http(s):// address or mapping://`, at `…action.open`. On a `repeat` the key is `unknown key: action` (put it in the `template`).
- **Repeat inside repeat (`formatVersion` 4):** in a version lower than 4 it is `repeat is not allowed inside a repeat`, at the inner `repeat`'s `type` path; in version 4 it is valid up to 4 levels, and the fifth `repeat` is `repeat nests at most 4 levels`, at its own path. Only `slot` stays refused inside a `repeat` at any level; a `polyline`, a `$join` and a runs table are valid there and read the current row's sub-table. The library validator checks each level (see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Library validation"): an inner `field` that is neither a `table` column of an enclosing row nor a top-level `table` field is `library.repeatNotTable`; a key cited in a nested `template` must be a column of the innermost table, of an outer one, or a field of the type (`library.repeatRowUnknownColumn`, naming the table path); a field read at any depth counts as used; a `preview` row with a list for a `table` column is checked at every level with the whole path.
- **Slots (`formatVersion` 4):** `id` and `fallback` in a version lower than 4 are `only allowed with formatVersion 4`; in version 4, `slot: with more than one slot, each one needs an id`, `slot: repeated id: <id>`, `expected text matching ^[a-z][a-zA-Z0-9_-]*$`, `the fallback must be of type "frame"`, `fallback: cannot have a slot` and `slot: the box cannot depend on a field of the default content: <field>` (see "Several slots and default content").
- **The `component` node (`formatVersion` 4).** Level 1 (`parseComponent`): `only allowed with formatVersion 4` in a lower version, at the node's `type`; the `id` that is text outside the type id pattern, or missing (an object `id` is read as an expression); `unknown key` for `fill`, `stroke`, `shadow`, `cornerRadius` and `children`; `values` and `provide` with the shapes above (the `provide` errors are the slot's, at `…provide`). Level 2 (`validate_library`), at the node's path in the component file: `the type "<id>" does not exist in the specialization`, `the type "<id>" has no component`, `the component of the type "<id>" has a slot and cannot be drawn by a component node`, `the component of the type "<id>" draws in screen pixels and cannot be drawn by a component node`, `the type "<id>" has no field "<key>"`, `required field missing in values: <key>`, `"<value>" is not an option of the field "<key>"` (an `enum` literal), `the table field "<key>" only accepts { "$field": … } of a table field`, `the ref field "<key>" cannot be given in values` and `component cycle: a → b → a`. With an `id` by expression ("Instance swap"), each candidate gets those errors at `<node>.id`, and the new ones are `the id of a component node must resolve to a known list of types: a literal, $field of an enum field, or $switch/$if with literal results` (at `<node>.id`), `no type this node can draw has the field "<key>"` (at `<node>.values.<key>`, more than one candidate) and `required field of "<id>" missing in values: <key>` (at `<node>.values`, more than one candidate). Level 3 (the drawing proof) draws the composed component, and the inner warnings come along.
- **Provided values (`provide` on a `frame` and `inherit`, `formatVersion` 4).** Level 1 (`parseComponent`): the frame's `provide` has the slot's errors, at `…provide` (`expected an object`, `empty name`, a value that is not text or a number); in a version lower than 4 it is `only allowed with formatVersion 4`, at `…provide`; on a node that is not a `frame`, `slot` or `component` it is `unknown key: provide`. `inherit`: `inherit: expected an object`, `inherit: empty field key`, `inherit.<key>: expected the name of a provided value (non-empty text)`, `inherit: only allowed with formatVersion 4` in a version lower than 4, and `unknown key: inherit` inside the template. Level 2 (`validate_library`), at `inherit.<key>` of the component file: `the type "<id>" has no field "<key>"` and `the field "<key>" is a table or ref field and cannot inherit`; and the **warning** `no frame or component node of the library offers "<name>"` for an `inherit` value that no `frame` or `component` node of any component of the library offers in its `provide` (the whole template, `repeat` templates and slot fallbacks included; a slot's `provide` does not count, it never reaches `inherit`), so a typo such as `"sate"` does not silently fall back to the default. `inherit` does not relax `required field missing in values: <key>`.
- **`provideTo` on a slot (`formatVersion` 7).** Level 1 (`parseComponent`): `provideTo: expected "slot"`, `provideTo is only valid with provide`, `unknown key: provideTo` on a node that is not a `slot`, and `only allowed with formatVersion 7` at `…provideTo` in a lower version.
- **A token named by a field value (`$tokenNamed`, `formatVersion` 4):** in a version lower than 4 it is `only allowed with formatVersion 4`, at the `$tokenNamed` key's path; outside a color or font-family position it is `$tokenNamed is only valid where a color or font family is expected`, at the expression's path; a third key is `unknown key: <key>`; the name is a text expression and `default` an expression. The library validator reads no token from it: a name that resolves to nothing is not an error.
- **`scale` and `filter` (`formatVersion` 4):** in a version lower than 4 they are `only allowed with formatVersion 4`, at the key's path (`scale` or `filter`). The other problems: a negative literal `scale` (`scale: expected a number greater than or equal to 0`) and any other key inside `filter` (`filter: unknown key: blur`). An invalid value that comes from an expression only warns at draw time (`invalid value in scale: <value>`, `invalid value in filter.grayscale: <value>`).
- **`startAngle` and `sweepAngle` (`formatVersion` 4):** only on `ellipse` (`unknown key: sweepAngle` on another node) and, in a version lower than 4, `only allowed with formatVersion 4`, at the key's path. A literal that is not a number is `expected a number`.
- **Decoration style (`font.decorationStyle` and `runs[i].decorationStyle`, `formatVersion` 4):** a literal that is not `solid`, `dotted` or `dashed` is `template.children[0].font.decorationStyle: expected one of: solid, dotted, dashed` and, on a run, `template.children[0].runs[0].decorationStyle: expected one of: solid, dotted, dashed`. In a version lower than 4, `font.decorationStyle` is `only allowed with formatVersion 4`, at the key's path (with no `unknown key`), and the whole `runs` is `only allowed with formatVersion 4`. On an icon run it is `template.children[0].runs[0].decorationStyle: unknown key: decorationStyle`. From an expression, an invalid value is not a parse error: the drawing takes `solid`, with no warning. An app or MCP from before this stage refuses the key with `unknown key: decorationStyle`.
- **Baseline shift (`runs[i].baselineShift`, `formatVersion` 4):** a value that is not a number nor a signed percentage is `template.children[0].runs[0].baselineShift: expected a number or a percentage ("33%")`. In a version lower than 4 the whole `runs` is `only allowed with formatVersion 4`, at the `runs` path. From an expression, an invalid value is not a parse error: the drawing takes 0 and the engine warns `invalid value in baselineShift`.
- **Icon run (`runs[i].icon`, `formatVersion` 4):** `text` together with `icon` is `template.children[0].runs[0]: text and icon together: use one or the other`; any other text-run key on an icon run (`weight`, `italic`, `family`, `decoration`, `decorationStyle`, `background`, `radius`, `padding`) is `template.children[0].runs[0].weight: unknown key: weight`; an `icon` that is not text is `template.children[0].runs[0].icon: expected text`. In a version lower than 4 the whole `runs` is `only allowed with formatVersion 4`, at the `runs` path. From an expression, an unknown name is not a parse error: the box stays empty and the engine warns `unknown icon: <name>`. In `validate_library`, a literal name outside the set is `the icon "<name>" does not exist in the icon set (<path>)` at `…runs[i].icon`, and an `enum` option read by the name that is not in the set is a warning, as for the `icon` node.
- **Runs table (`runs[i]` = `{ field, template }`, `formatVersion` 4):** in a version lower than 4 the whole `runs` is `only allowed with formatVersion 4`, at the `runs` path. A key other than `field` and `template` is `template.children[0].runs[0].count: unknown key: count`; a `field` that is not text is `template.children[0].runs[0].field: expected text`; a missing one is `…runs[0].field: required field`; a missing `template` is `template.children[0].runs[0].template: required field`, and the `template` is checked like a run (`…runs[0].template.bold: unknown key: bold`). A branching `template` (`$switch` or `$if`) is checked branch by branch, each with the run rules, at `…runs[0].template.cases.<k>`, `…template.default`, `…template.then` and `…template.else` (`…template.cases.text.bold: unknown key: bold`); a branch that is not a run object, a nested `$switch` or `$if` included, is `…template.cases.text: expected an object (run)`; the selector is a field key (`…template.$switch: expected a field key (non-empty text)`), `cases` an object (`…template.cases: expected an object of cases`), a `$if` needs its `then` (`…template.then: required field`), and `$switch` together with `$if` is `expression with more than one operator: $switch, $if`. The library validator (level 2) reads the item like a `repeat`: the table field counts as used, a `field` that is not a `table` is `library.repeatNotTable` at `…runs[i].field`, and a name that is neither a column nor a field of the type is `library.repeatRowUnknownColumn` (or `library.repeatRowUnknown`) inside `…runs[i].template` (the selector of a `$switch`, the condition of a `$if` and every branch count, each at its own path); a type field read inside the `template` counts as used. The icons of every branch are checked like an icon run: a literal name outside the set is a `validate_library` error at `…runs[i].template.cases.<k>.icon`, `…template.default.icon`, `…template.then.icon` or `…template.else.icon`.
- **Markdown item (`runs[i]` = `{ markdown, strong?, em?, code?, link? }`, `formatVersion` 4):** in a version lower than 4 the whole `runs` is `only allowed with formatVersion 4`, at the `runs` path. `text` next to `markdown` is `template.children[0].runs[0].text: unknown key: text`, and so is every other run key at the item (`…runs[0].weight: unknown key: weight`); a `markdown` that is not text, a number or an expression is `…runs[0].markdown: expected text or a number`. Each style object must be an object (`…runs[0].strong: expected an object`) and takes the text-run keys but `text`, checked like a run's (`…runs[0].strong.text: unknown key: text`, `…runs[0].em.bold: unknown key: bold`, `…runs[0].link.decoration: expected one of: none, underline, line-through`); the colors and families of a style object warn like a run's, at `…runs[0].link.color` or `…runs[0].code.family`. The item is valid inside the `template` of a `repeat` and a field it cites counts as used. An app or MCP from before this stage refuses it with `unknown key: markdown`.
- **Markup item (`runs[i]` = `{ markup, format }`, `formatVersion` 4):** in a version lower than 4 the whole `runs` is `only allowed with formatVersion 4`, at the `runs` path. `format` is **required** (`…runs[0].format: required field`) and a **literal id** of lowercase letters, digits and hyphens (an expression, a number or another text is `…runs[0].format: expected the literal id of an inline format`); a `markup` that is not text, a number or an expression is `…runs[0].markup: expected text or a number`. `text` next to `markup` is `…runs[0].text: unknown key: text`, and so is every other key at the item. As the `template` of a runs table (or of a branch of it) it is `…runs[0].template: markup is not a run: use it in runs`. `resolvedInlineFormats` (what the catalog attaches to the component) in the file is `resolvedInlineFormats: unknown key: resolvedInlineFormats`. The item is valid inside the `template` of a `repeat` and a field it cites counts as used. Whether the `format` exists in the specialization is `validate_library`'s check, not the parser's. An app or MCP from before this stage refuses it with `unknown key: markup`.
- **Shrink to fit (`font.fit` and `font.fitSizes`, `formatVersion` 4):** in a version lower than 4 they are `only allowed with formatVersion 4`, at the key's path (`template.children[0].font.fit`, `template.children[0].font.fitSizes`). The other problems: a literal `fit: "shrink"` without `fitSizes` is `font.fitSizes: required with fit "shrink"`; a literal list that does not go from the largest to the smallest is `font.fitSizes: expected sizes from the largest to the smallest`; a `fitSizes` that is not a list of 1 to 8 items is `font.fitSizes: expected a list of 1 to 8 sizes`; an item that is not a number greater than 0 (or a number expression) is `font.fitSizes[i]: expected a number greater than 0`; a literal `fit: "shrink"` on a node with `runs` is `font.fit: does not combine with runs`. Warnings: a candidate that is not greater than 0, or not smaller than the previous one kept, is skipped with `invalid value in font.fitSizes: <value>`; a `fit` that comes from an expression on a node with `runs` keeps `font.size` with `invalid value in font.fit: shrink`. An app or MCP from before this stage refuses both keys with `unknown key: fit` / `unknown key: fitSizes`.
- **Colors (warnings only).** The colors the format writes are `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` and `hsl()`/`hsla()` (hue in `deg`, `grad`, `rad` or `turn`), plus `none` and `transparent`; one reader (`parseFormatColor` in `src/model/components/tokens.ts`) serves the engine (token `alpha`/`over`, the filter) and the MCP PNG, so `hsl()` is painted in the PNG like in the app. A **literal** that is not one of them (`"banana"`, `red`) is the warning `component.colorUnknown` at its path (`template.fill`, `template.fill.stops[1].color`, `template.stroke.color`, `…color` of a `text` or `icon`, `…shadow.color` and `…shadow[1].color`, a run's `…runs[0].color` and `…runs[0].background`): `not a color of the format: "red" (use #rrggbb, rgb(), hsl(), transparent or none)`. Nothing is refused. A value inside an expression (`$switch`, `$if`, `$field`, `$token`) and the value of a token are not checked. The app and the viewer still draw a named color; the MCP PNG does not paint it.
- **Text operations (`$length`, `$charAt`, `$slice`, `$upper`, `$lower`, `$trim`, `formatVersion` 4):** in a version lower than 4 each key is `only allowed with formatVersion 4`, at its path (`template.text.$length: only allowed with formatVersion 4`). `$length`, `$upper`, `$lower` and `$trim` take **one** operand, not a list: a list is `needs 1 operand`. `$charAt` takes a list of exactly 2 (`expected a list of operands` when it is not a list, `needs 2 operands` for another count); `$slice` takes a list of 2 or 3 (`expected a list of operands`, `needs 2 or 3 operands`). A text operand literal that is not text or a number is `expected text or a number` (`template.text.$upper: expected text or a number`), and an index literal that is not a number is `must be a number` (`template.text.$charAt[1]: must be a number`). `$length` outside a place that expects a number is `template.fill: $length is only valid where a number is expected`; the image `src` refuses the other five as it refuses `$concat` (`src only accepts literal text or { "$field": "<field>" }`).
- **Clip path on a frame (`clipPath`, `formatVersion` 4):** `d` and `viewBox` are required (`template.children[0].clipPath.d: required field`, the same for `viewBox`); a `viewBox` that is not two positive numbers is `expected [width, height] with positive numbers`; a `fillRule` outside the set is `expected one of: nonzero, evenodd`; a `mirror` or `d` of the wrong kind has the `path` node's errors; any other key inside is `unknown key: <key>` and a `clipPath` that is not an object is `expected an object`. In a version lower than 4 it is `only allowed with formatVersion 4`, at the `clipPath` path, and on a node that is not a `frame` (a `repeat` included) it is `unknown key: clipPath`.
- **Polyline (`polyline`, `formatVersion` 4):** `field` and `y` are required (`template.children[0].field: required field`); `field` must be text (`expected text`); `x`, `y` and the four bounds are numbers or number expressions (`expected a number`); `range` accepts only the literal `own` or `shared` (`expected one of: own, shared`, an expression included); `curve` accepts only `linear` or `smooth` as a literal (`expected one of: linear, smooth`); `mirror` is a boolean or a boolean expression; any other key is `unknown key: <key>` (`cornerRadius` and the `path` keys `d`, `viewBox` and `fillRule` included). `hug` in `width` or `height` is `the polyline node does not accept hug: the layout does not depend on the data`, and `min-content` or `max-content` is `the polyline node does not accept min-content or max-content: the layout does not depend on the data`; a `slot` inside the `template` of a `repeat` is `slot is not allowed inside a repeat`. In a version lower than 4 it is `only allowed with formatVersion 4`, at the `type` path. Level 2 (`validate_library`): `library.polylineNotTable` when `field` is not a `table` of the type, `library.repeatRowUnknownColumn` for an `x` or `y` that reads a name that is neither a column nor a field of the type; `$index` is valid there.
- **Join (`$join`, `formatVersion` 4):** `field` and `template` are required (`template.children[0].d.$join.field: required field`); `field` and `separator` must be text (`expected text`); the value must be an object (`expected an object`); any other key is `unknown key: <key>`; the `template` is a text or number expression (`expected text or a number`). A `$join` inside another is `$join cannot be nested` and in a `polyline`'s `x` or `y` it is `$join is not allowed inside a polyline`, all at the `$join` key's path; in an image `src` it is `src only accepts literal text or { "$field": "<field>" }`. In a version lower than 4 it is `only allowed with formatVersion 4`, at the `$join` key's path. `$index` is valid in the `template`. Level 2 (`validate_library`): `library.joinNotTable` when `field` is not a `table` of the type, `library.repeatRowUnknownColumn` for a `template` name that is neither a column nor a field of the type.
- **Sum (`$sum`, `formatVersion` 4):** `field` and `template` are required (`….$sum.field: required field`); `range` is `all`, `before` or `through` (`expected all, before or through`, at the `range` path); `$sum` outside a number position is `$sum is only valid where a number is expected`; `before` and `through` outside the `template` of a `repeat` over the same `field` are `range "before" needs a repeat over "<field>"`; a `$sum` inside another `$sum` or a `$join` is `$sum cannot be nested`; before `formatVersion` 4 it is `only allowed with formatVersion 4`. `validate_library` reports a `field` that is not a `table` as `library.sumNotTable`. An app or MCP from before this stage refuses the key with `unknown key: $sum`.
- `parseComponentText(text)` reads the JSON text (invalid JSON becomes a problem with an empty path) and `validateComponent(json)` returns only the `string[]` list.
- `docs/component.schema.json` mirrors the structure (for editors and generators); it does **not** replace the parser, and the code is the source of truth.
- The **library validator** (`src/model/library.ts`, see [`SPEC-FORMAT.md`](SPEC-FORMAT.md), "Library validation") runs `parseComponent` on each component of the package and checks what depends on more than one file (the field cited by the drawing exists in the type, the declared `slot` exists in the template; in a `repeat`, the `field` is a `table` of the type and each key cited in the `template` is a column of it or a field of the type; the `preview` of a `table` is a list of rows with columns that exist).

## Known limits

- **An unbreakable word, a weighted floor and a scrolling axis can still pass the space.** The rule cuts px and `hug` children to their space on both axes, but a word wider than the space keeps its width (the parent's `clip` cuts the drawing), and a weighted child keeps its floors among its siblings.
- **`$placeholder` and `$inkOn` in an old app or MCP.** Both enter `formatVersion` 4 without bumping the version. An app or MCP from before them refuses a component that uses them with `unknown key: $placeholder` or `unknown key: $inkOn`, at the expression's path, and never draws it wrongly.
- **A `hug` component that draws `$placeholder` may overflow on the canvas only.** Layout, export and the MCP measure without the placeholder text, so a `hug` box is sized for the empty field; the editor's canvas draws the placeholder inside it and the text can go past the box (never saved, never exported).
- **`drawingMode` in an old app or MCP.** The key enters `formatVersion` 4 without bumping the version. An app or MCP from before it refuses a frame or a `component` node that uses it with `unknown key: drawingMode`, at its path, and never draws it; update the app or MCP before using it.
- **A frame pins a literal only, and a pin leaves child markings alone.** A section chosen by a field is an inner component drawn by a `component` node with `drawingMode`. A `slot`, a `repeat` and a shape node take no `drawingMode`, and a child marking in a slot follows its space's mode (only the slot's `provide` carries the pin). There is no `mode` argument on `$token`.
- **`$join` in an old app or MCP.** The expression enters `formatVersion` 4 without bumping the version. An app or MCP from before it refuses a component that uses it with `unknown key: $join`, at the expression's path, and never draws it wrongly; update the MCP before opening a library that uses it.
- **`$join` builds text, not a drawing of its own.** It has no automatic range (the scale comes from fields of the instance, so the `polyline` node is the tool for a line that fits its data), no curve and no gap for a row with no value (the row's part is empty text, so a `separator` stays between its neighbors). It is valid in a `repeat` template at any level (it reads the current row's sub-table) and not valid inside another `$join`, and its result is as long as its rows: a table of many thousands of rows makes a path of that size.
- **`polyline` in an old app or MCP.** The node enters `formatVersion` 4 without bumping the version. An app or MCP from before it refuses a component that uses it with `unknown node type: "polyline"`, at the node's `type` path, and never draws it wrongly; update the MCP before opening a library that uses it.
- **`polyline` has two curves only.** `curve` is `linear` or `smooth` (monotone in x); a step, a Catmull-Rom or a basis spline needs a `path` node. A line of more than a few thousand rows is drawn as it is, with no simplification.
- **`clipPath` in an old app or MCP.** The key enters `formatVersion` 4 without bumping the version. An app or MCP from before it refuses a frame that uses it with `unknown key: clipPath`, at its path, and never draws it wrongly; update the MCP before opening a library that uses it.
- **A slot's child marking is not cut by a `clipPath`.** The path clips only the component's own drawing. A child marking in a `slot` inside a frame with `clipPath` is a drawing of its own (as with `rotation`, which does not turn a slot's content): it keeps the clip of its slot and of the rounded corners of the frames above it, and the path does not reach it. The path also does not clip the frame's own fill, stroke or shadow, and a different proportion of `viewBox` stretches the shape with no warning.
- **`blendMode` in the quick review's ghost mixes only inside the ghost.** The ghost of the quick review (`src/canvas/renderers/quickGhost.ts`) is a cached group, so a `blendMode` there blends only with the shapes of the ghost itself, never with the drawings under it.
- **`blendMode` on a frame with children differs from CSS.** Each shape of the subtree blends on its own (pass-through), so each child also blends over the frame's own fill; CSS isolates the element and blends it as a whole. A `blendMode` on a leaf node gives the CSS result.
- **New `formatVersion` 4 forms in an old MCP: percent `letterSpacing`, expression `padding` items, `$token` in `sizing`, `scale`, `filter`, the arc of an `ellipse`, `overflow`, `childOverflow` and `position`.** An MCP or app from before them reports `unknown key: overflow`, `unknown key: childOverflow` and `unknown key: position` at their paths, `expected a number` at `font.letterSpacing` and at the `padding` items, `$token is only valid…` or `expected a number greater than or equal to 0, "fill"…` at `sizing`, and `unknown key: scale`, `unknown key: filter` and `unknown key: sweepAngle` (or `startAngle`) at their paths; in `formatVersion` 1 to 3 the same forms are `only allowed with formatVersion 4`. A token holding the text `"4%"` has kind `family`, and `font.letterSpacing` accepts only a number token: to take a percent from a field, use a `$switch` over the field.
- **What the drawing keys of the Format gaps stage leave out.** `scale` is uniform (no `scaleX`/`scaleY`) and always around the center of the box; `filter` has only `grayscale` (no `blur`, `brightness`, `contrast`, `sepia` or `opacity`; the node's `opacity` is still how to fade); an `ellipse` arc is open (no pie arc through the center, no `arc` node and no arc on a `rect`); `font.letterSpacing` in percent is per text node (none per run of rich text); and `$token` is not accepted in an instance's `size` or `minSize`. The SVG import (`import_icons`) refuses what it cannot convert faithfully, naming it (`transform`, a gradient on a stroke, a gradient on a path with no width or height, `href`, a focal point or an ellipse, `mask`, `filter`, a `clipPath` that cannot be the one `clip` of the whole icon (several shapes, `objectBoundingBox` units, a `transform`, a clip inside another clip, a clip over only part of the icon), `use`, `text`, `image`, opacity below 1, `stroke-dasharray`, a `viewBox` with an origin other than `0 0` and units other than px).
- **No z-index: an absolute child draws in the template order.** `position: "absolute"` leaves the flow but not the drawing order: the child draws where it stands in `children`, so an overlay that must sit on top is the last child. CSS's "positioned children paint on top" rule does not exist, and neither do a z-index or a negative margin.
- **Two slots without `id` in a `formatVersion` 4 component are now an error.** A component with two or more slots needs an `id` on each (`slot: with more than one slot, each one needs an id`); a file that had two nameless slots in version 4 passed before. In versions 1 to 3 it stays valid. Only the first slot offers `provide`, as before.
- **Image remote or from the package, and only in the `image` node.** The component file does not carry a bitmap; the image comes from an `https://` URL (a `string` field, not saved in the project) or from an image file of the library package (`formatVersion` 4: PNG, JPEG or WebP, each cited image up to 1 MB and 2048 px, 8 MB in all). Only the `image` node draws an image: `frame`, `rect`, `ellipse` and `path` do not accept one as fill (a circle is an `image` with `cornerRadius`). The package images are PNG, JPEG and WebP only: no SVG (convert it to a path or an icon), and an animated file draws its first frame.
- **`formatVersion` 1, 2, 3 and 4.** Version 2 adds only the `repeat`, 3 only the `image`, 4 only `stroke.cap`, `stroke.join`, `stroke.sides`, `stroke.offset`, `stroke.gap` and `stroke.cornerRadius`, `stroke.dash` by expression, `shadow.spread`, `shadow.inner` and `shadow` as a list, `provide` on the slot and `$provided` (the inherited color), `$token` in shadow, radii and dashing, `alpha` and `over` on the color `$token`, `font.align: justify`, the image's new `fit`s, `layout.justify` `space-around`/`space-evenly`, `layout.reverse`, `layout.wrap`, `layout.lineGap`, `layout.maxPerLine`, `layout.maxLines`, `layout.align: baseline`, `baselinePadding`, `font.wrap`, `font.ellipsis` and `font.maxLines`, the expression in layout and size, `min-content` and `max-content`, `minWidth`/`maxWidth`/`minHeight`/`maxHeight`, `repeat.distribute`, `layout.align`/`layout.justify` on `none`, the slot's `clip` and by expression, the grid (`layout.type: "grid"`, `columns`, `minColumnWidth`, `rows`, `minRowHeight`), `span`, `weight` and `repeat.layout`, `runs` (rich text), `$token` (design tokens) and the `icon` node (the icon set), variables (`let` and `$var`), reading direction (`direction` on the node, `anchors.start`/`end`, `font.align` `start`/`end`, `mirror` on the `icon` and on the `path` and the `$direction` condition) (the two-pass measurement applies in all of them), and the earlier ones continue to be accepted unchanged. Changing the component format requires a new version and the decision to accept the old ones.
- **Gradients: circular radial only, and only in `fill`.** The `radial` gradient is a circle (`radius` in pixels, centered at `center`); there is no elliptical radial (an `ellipse`-shaped gradient needs a node with the same aspect ratio, which a circle does not give). A gradient is a `fill`: the `stroke` keeps a single color, and the `shadow` too.
- **`min-content` and `max-content`: height is `hug`, `%` is 0, no `fit-content()`.** On the height both are the `hug` (the content's height at the already resolved width). A `"N%"` child contributes 0 to the measured parent, and there is no `fit-content()` (the `hug` limited by the parent's space is the `hug`).
- **A child of a `hug` slot sets its own place and size.** The box of a slot that takes its children's size (`width` or `height` `hug`, intrinsic or an expression) is the content's, so it does not limit the child on that axis and the pending item `component-overflow` (`kind: slot`) only counts the children's extent there, never where they sit. A hug slot also grows to take in the children assigned to it: the children in a row from an empty one stay in it instead of straying to the slot on the other side.
- **Placing a child in a slot uses the first slot only on the legacy path.** `arrange()`, `findSlot` and `childTargets` in `src/model/components/arrange.ts` read only the component's first slot. Nothing in `src/` or `mcp/` calls them (the arrangement and the placement go through `componentArrange.ts` and `componentMarkings.ts`, per slot), only tests do, so it is out of scope.
- **Slot and `min-content`.** The slot is worth its content's width; in a component with a slot, the `min-content` uses the slot's content measured as `hug` (that of the laid-out children), not their `min-content`.
- **`hug` text in a `min-content` `row` does not shrink on its own.** The text's `hug` is the whole line; for the text to follow the row's minimum width, use `fill` on it.
- **Grid without areas, named tracks, `order`, `dense` or `align-content`.** The tracks are equal (`columns: 3`) or a list of px, `fr` and `hug` (`columns: [56, "1fr", "hug"]`); there is no `grid-template-areas`, named tracks, track list for `minColumnWidth`/`minRowHeight` or track list on the flow lines' axis (the lines are always the largest child of each). There is no per-child `order` (the order is the template's, with `reverse`), no `dense` placement (a `span` that does not fit leaves the hole) and no `align-content`/`justify-content` between lines: the flow lines stay together at the start, separated by the `lineGap`.
- **A parent without a main axis, or a `hug` parent, ignores the weight in part.** The root `weight` of a child marking only acts in a `row` or `column` slot (a `grid` or `none` slot has no main axis, and the child takes a cell, the tracks of its own `span` or stays where it is); a `hug` parent measures the weighted children by their floors, not by the width the weight would give. (A `fill` or stretched child is different: a `hug` parent counts it by its own content measure, then gives it the share, see "`fill` in a slot".) The `layoutScreen` wrap path does not read the root `weight`.
- **The `none` slot's alignment only acts in the layout of the slot.** With `align`/`justify` (`formatVersion` 4) the `none` slot puts each child alone in the slot's box when the slot is laid out; a child moved by hand stays where it was put until the next layout of the slot. The children overlap (there is no `gap` or `padding` in `none`). Without `align`/`justify` (or both at `start`), the layout does not touch the children. The **screen without geometry** (`layoutScreen`) aligns by the same `align`/`justify`, but only on the axes where the content has a known size (on a `hug` axis the alignment has no slack).
- **An icons file `formatVersion` 3 needs an up-to-date app or MCP.** The `fillRule` of an icon path (`mapping-icons` `formatVersion` 3) is refused by an earlier app or MCP with `formatVersion: must be 1 or 2` at level 1, so it never draws the holes filled: update the MCP (the version that brought `fillRule`, 0.49.0) before opening a library that uses it. Files in versions 1 and 2 keep validating and drawing as before.
- **An icons file `formatVersion` 4 needs an up-to-date app or MCP.** The gradient `fill` and the `clip` of an icon (`mapping-icons` `formatVersion` 4) are refused by an earlier app or MCP with `formatVersion: must be 1, 2 or 3` at level 1: update the MCP before opening a library that uses them. Files in versions 1 to 3 keep validating and drawing as before.
- **Two differences between the app and the MCP's PNG that are expected.** (1) The MCP's PNG paints the slot's own `fill` (the one the template gives the `slot` node); the app does not draw the slot node (`showSlots: false`), so that fill shows in the MCP's PNG (and in the viewer, which draws the reserved area) and not in the app. The `fallback` of an empty slot is a sibling right after the slot's node and paints above the slot's fill in both, so the app and the PNG differ only by the slot's own fill. (2) Text measurement is each renderer's own: a label truncated by the width, in the `segmented-button`, shows `S…` in the app and `…` in the MCP's PNG. Neither difference changes the drawing of the engine's scene or what is stored.
- **`clip` does not scroll and does not clip in screen pixels.** The slot's and the frame's `clip` only hide what exceeds the box; scrolling does not exist. The slot's clipping does not apply to drawing in screen pixels (`screen`).
- **An inner component with a slot or `screen` is an error.** The `component` node only draws components that have neither (`the component of the type "<id>" has a slot and cannot be drawn by a component node`, and the same for `screen`); only components of the same specialization are accepted, and a `ref` field or a literal list of rows for a `table` field cannot be given in `values`.
- **The inner component's root `anchor` is ignored in the node.** A `component` node places its inner component with the node's own `anchors`, `width` and `height`: the inner root `anchor` (for example the Badge's `top` + `corner-end`) only applies when that component is a **marking** anchored to another, never when it is drawn inside another one (its `$anchor.*` stay empty). The corner alignment's `offset` is in pixels (`main` outward from the corner, `cross` along the side); a fraction of the marking's size is not supported.
- **`corner-start` and `corner-end` in an old app or MCP.** The two values enter the root `anchor` (component `formatVersion` 4, no bump) and the marking's `anchor` (project schema 22). An older MCP rejects the unknown `align` at its path; an older app opens a project that uses them read-only (the schema is newer than it knows). Update the MCP and the app before opening a library or a project that uses them.
- **The drawing proof draws only the candidate an example chooses.** Level 3 draws the `preview` and each values example, so with an `id` by expression it draws only the candidate they choose; the other candidates are checked by level 2 (existence, no slot or `screen`, no cycle, `values`), so a candidate's "does not fit" only shows when an example chooses it. Give one example per candidate when the size matters.
- **Instance swap in an old app or MCP.** The `id` by expression enters `formatVersion` 4 without bumping the version. An app or MCP from before it refuses an object `id` with `expected text matching …` at `<node>.id`; update the MCP before opening a library that uses it.
- **The `component` node in an old MCP.** The node enters `formatVersion` 4 without bumping the version. An MCP earlier than the one that brought it rejects the unknown node type at its path (`template…type`), and never draws it wrongly; update the MCP before opening a library that uses it.
- **New `formatVersion` 4 key in an old MCP.** Format 4 gains keys without bumping the version (`font.align: justify`, `over` on the `$token`, the new `fit`s, `shadow.spread`, `shadow.inner`, the shadow list, `stroke.gap`, `stroke.cornerRadius`, `provide` and `$provided`, the `radial` and `angular` gradient types, and an expression in each `cornerRadius` item, in `image.fit` and in `shadow.x`, `y`, `blur` and `spread`, and one in `anchor.offset.main`/`.cross`, which an older MCP rejects as `expected a number`; `$container.*` is not valid there). An MCP earlier than the one that brought them reads a component that uses them and rejects the unknown key or value at its path (`expected one of: …`, `unknown key: over`, `expected "linear"` at `fill.type` for the new gradients; an MCP before 0.57.0 rejects `radial` and `angular`; an older MCP rejects an expression in a `cornerRadius` item or in a shadow number with `expected a number` and in `image.fit` with `expected one of: cover, contain, …`); update the MCP before opening a library that uses them. It also applies to `provide` on the slot and `$provided` (the inherited color): the old MCP rejects the unknown key (`unknown key: provide`). The same goes for `align`/`justify` on `none` and for `clip` on the slot: an old MCP that reads a new v4 rejects the unknown key at its path (`unknown key: clip`). The same goes for `overlay` (`unknown key: overlay`) and for `backdropBlur` (`unknown key: backdropBlur`). The same goes for the grid (`layout.type: "grid"` and the keys `columns`, `minColumnWidth`, `rows`, `minRowHeight`), `span`, `weight` and `repeat.layout`: the old MCP rejects the unknown value or key at its path (`expected one of: none, row, column`, `unknown key: span`).
- **`let` and `$var` in an earlier MCP or app.** Variables enter `formatVersion` 4 without bumping the version (decision of stage #1504). An MCP earlier than 0.38.0, or an app earlier than it, reads a component that uses them and rejects `unknown key: let` (and `unknown key: $var` where they appear); update the MCP before opening a library that uses them. Variables have no parameter (they are not functions), do not apply outside a `frame`, and are not shared between components nor declared in the specialization.
- **Math only with numbers, no dates; text only through the text operations.** The operations (`$add`, `$mul`, `$sin`, `$ln`…), the comparisons (`$gt`…), `$rows`, `$size`, the `repeat` by `count` with `$index` and the anchors by expression apply only in the component's `formatVersion` 4 and only over numbers: there is no date function (`$weekday`), nor text formatting beyond the number (fixed decimal places, leading zero, thousands separator). An MCP earlier than this version rejects the new key at its path.
- **What the text operations leave out.** There is no `$split`, `$words`, regular expression, `$replace`, `$indexOf`, `$padStart` or number formatting, so the initials of two words stay out. A case change that depends on the language (the Turkish dotted İ and the dotless ı) follows the plain Unicode mapping of `toUpperCase()` and `toLowerCase()`. The grapheme rules come from the ICU of the browser and of Node: a very new emoji sequence may count differently between an old browser and a new Node, which changes `$length` and `$charAt` for that text. An app or MCP from before the text operations refuses a component that uses them with `unknown key: $length` (the same for the other five keys): update it first.
- **An earlier app or MCP refuses `inherit` and the frame's `provide`.** Both enter `formatVersion` 4 without bumping the version. An app or MCP from before the stage that brought them reads a component that uses them and rejects `unknown key: provide` (on a `frame`) and `unknown key: inherit` (at the root): update it before opening such a library.
- **`inherit` never reaches a child marking, and a slot's `fallback` gets no frame `provide`.** An inherited field reads only what the outer component's own frames and `component` nodes offer, inside one drawing. A slot's `provide` and the ancestor markings stay color only (`$provided`), and an annotation's field never inherits: a child marking never takes its parent's `state`. The `fallback` of a slot is drawn apart and does not see the `provide` of the frames around the slot.
- **Inherited color only applies between parent and child markings of the same drawing.** Without `provideTo`, only the first `slot` with a `provide` offers, to every slot; with `provideTo: "slot"` a slot offers to its own children only; the value is text or number, resolved in the parent, and there is no lookup between siblings or downward. A floating marking and a canvas marking without a parent always use the `default`.
- **An anchor that resizes is left out.** `$anchor.width` and `$anchor.height` let the template follow the anchor's size (the menu with the field's width), but the marking's rectangle does not change by itself: the anchor only **positions** (by action, "Snap to anchor"), never gives the size. Resizing the anchor also does not move the anchored one.
- **`filter.grayscale` only turns the colors the format writes: `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` and `hsl()`/`hsla()`.** A CSS named color (`red`) is not a color of the format: the app and the viewer draw it (Konva understands it) but `filter.grayscale` leaves it in color, and the MCP PNG does not paint it at all (`parseColor` is `null`). The validator warns about it (`component.colorUnknown`, see "Validation"); write hex, `rgb()` or `hsl()`.
- **An image loaded without CORS draws in color under `filter.grayscale`.** The app's "Show images from servers without CORS" switch loads the image as `opaque`, which cannot be read back to apply the matrix; that image is drawn in color while the rest of the node stays gray, with no warning. The MCP PNG draws the placeholder for a remote image, and the placeholder stays as it is.
- **`overlay` has no effect in a `screen` component or inside a `component` node.** A `screen` component and an embedded component have no child markings, so the engine does not set the flag on their inside nodes and they draw in place (a `component` node itself may carry `overlay: true` in the outer component).
- **`backdropBlur` does not blur the container's image in the app and the viewer.** There it blurs only the component drawings below the node in the same canvas layer; the MCP PNG blurs everything painted below it, image included, so the PNG and the app differ where a bar sits over the image. When a render has a node with a `blendMode`, the MCP paints the drawings on their own layer first, so in that render the PNG blurs only the component drawings too, like the app. Without `ctx.filter` (the viewer in Safari) the node draws without the blur and warns `backdrop-blur-unsupported`. `filter` still has only `grayscale`: there is no `filter.blur`.
- **`scale` and `filter` are drawing only.** Like `rotation`, they do not change layout or measurement, and the content of a `slot` inside a scaled node does not scale.
- **`rotation` is drawing only and rotates around the box's center.** It does not change layout or measurement; the content of a `slot` inside a rotated node does not rotate; the enlarged clip (stroke and shadow outside the box) of a frame with rotated children counts the rotated child's box, not what is inside it.
- **An arc draws one outer shadow, with no `spread`.** An `ellipse` with `sweepAngle` is drawn as a `path`, so the `spread` is ignored and a list draws only the first outer shadow (every inner one is drawn), like the other `path` nodes. An arc in an old MCP or app is refused with `unknown key: sweepAngle` (at its path): update before using it.
- Shadow up to 4 per node, only on `frame`, `rect` and `ellipse` (see below); one border per node.
- **`shadow.spread` and the outer shadow list only on `frame`, `rect` and `ellipse`; `shadow.inner` also on `path` and `icon`.** On other node types the `spread` is ignored (the inner shadow of a `path` or `icon` too) and a list draws only the first outer shadow (without a warning); `inner` on `text` or `image` is refused at validation (`shadow.inner: only valid on frame, rect, ellipse, path and icon`). Where the paths of one icon overlap, the app's inner shadow shades the overlap as if it were outside the glyphs; the PNG treats the union exactly.
- Lists that become numbered fields (`label1`, `label2`…) are fragile: for data in table form (a screen's events, a call's properties), declare a `table` field and draw it with `repeat`. The Material 3 components (the navigation bar, the sheet with N items) still use numbered fields.
- The `repeat` does not measure the table to grow the marking by itself: the box belongs to the marking (a component whose `sizing` is `hug` follows its content). A row drawing with columns of width aligned across rows (a grid) needs fixed or `%` widths; `hug` measures each row separately. For rows of equal height that fill the parent's space, use `distribute: "fill"` (`formatVersion` 4).
- Text measurement in Node is approximate (see above).
- **`dash` or `scale: false` with partial `sides` and a corner radius.** The segments stay straight: a corner with a radius is not followed by the arc (only a solid stroke that scales follows it).
- **`stroke.sides` with a color or width per side.** The requested sides share color, width, `align` and `dash`; for different values per side, use two nodes (each with its own `sides`).
- **`wrap` wraps only by the children's natural size.** The lines come from each child's size on the main axis (the `hug` of a `fill` child); a text that changes height when wrapping inside its own line does not change the lines. There is no `alignContent` (the lines stay together at the start of the cross axis, separated only by the `lineGap`), and `hug` on the main axis measures a single line. In the slot, children beyond `maxLines` lines stay where they are, and the new child of a `wrap-reverse` goes after the last (Arrange puts the new line at the top).
- **`$lines` in two passes, no third.** A template in which the number of lines changes the width of the text itself (or of a sibling that squeezes it) may not settle: the second pass's number stays and the engine warns `$lines unstable: <node>`. The `sizing` is evaluated before measuring, so it accepts neither `$lines` nor `$size`.
- **`middle` centers the line box, not the capital letter.** The line box has the font's ascent and descent, which vary from one font to another; a one-line label can end up a few tenths of a px above or below the letter's center. For a one-line label (button, chip, tab, field), use `cap-middle`; for a paragraph, or to match the DOM line by line, `middle`.
- **`cap-middle` with runs larger than the node's.** The `capHeight` is that of the node's base font; a run with a larger `size` can end up off-center.
- **Rich text aligns by the baseline only in the node's base font.** `baselinePadding` and `align: "baseline"` use the base font's baseline; the pieces of a line (text of different sizes and chips) stay vertically centered on the line. With runs of very different `size`, the letters may not touch the same baseline; for a large highlight, prefer a chip or a separate node.
- **A library component inside the text line does not exist.** The chip is a run with a background (text, color, radius and padding), not a node: an icon or another component in the middle of the text requires a `row` frame with neighboring nodes.
- **Reading direction and its bidi limits.** `rtl` mirrors the **layout** (rows, grids, logical anchors, `font.align` and the `mirror` nodes); the order of the glyphs inside a line follows the Unicode bidirectional algorithm, in the browser's canvas and in the MCP's raster (see "Text measurement"). What remains: (1) **script itemization**: a run of one direction is shaped with the script HarfBuzz guesses from it (Latin followed by Greek, for example), while Chromium also splits it by script; (2) **letter-spaced or justified lines in the app**: Konva draws a letter-spaced or justified `ltr` line letter by letter in logical order, with no bidi, and does not stretch a justified `rtl` line, so for mixed-direction text and for a justified `rtl` line the app's image and the server's differ there; (3) **characters outside the BMP**: an emoji is a neutral, as in the browser, but the rare right-to-left scripts above U+FFFF (Adlam, for example) are neutrals too, where the browser reads them right to left (`bidi-js` classifies each UTF-16 unit on its own, so the server masks each such character). The `image` node **does not mirror** (only `icon` and `path` have `mirror`) and the `padding` is physical. For a run that must stay in a fixed direction, use `direction` on its node.
- **Rich text in `rtl`: the order of the pieces and the glyphs inside each one.** The `text` node with `runs` in `rtl` puts each line's pieces from right to left (the first run at the right edge) and Konva draws each piece with `direction: rtl`; the glyphs inside a piece follow bidi with the node's direction as the base (the MCP's raster included), and line wrapping continues by the logical order of the words.
- **The MCP's image is not the app's.** `render_marking` and `render_container` draw with the built-in free font (or the library's `fonts`), shaped like the browser does but rasterized by the server itself (no hinting, its own antialiasing), so the pixels are not the app's. The default font is the same Mapping Sans/Mono in both, so its widths agree; a library font or italic text (the browser synthesizes its own oblique, the server slants by 0.2) may still make a line break fall elsewhere. Only the remote image is a placeholder: the package images, the gradients and the inner shadow are drawn, and so is the `clip` of an icon (a mask of its path under its fill rule, like the app's clip).
