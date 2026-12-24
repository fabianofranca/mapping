# Row

Places the children in a row, from left to right. Use it for action bars, icon and text pairs and any row of components.

Annotation type: `row` (Layout layer).

## Fields

| Key                             | Label                         | Type   | Required | Options                                                                | Default | Description                                                                                                      |
| ------------------------------- | ----------------------------- | ------ | -------- | ---------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `horizontalArrangement`         | horizontalArrangement         | enum   | no       | `Start`, `End`, `Center`, `SpaceBetween`, `SpaceAround`, `SpaceEvenly` | `Start` | How the children are distributed on the horizontal axis (Arrangement).                                           |
| `verticalAlignment`             | verticalAlignment             | enum   | no       | `Top`, `CenterVertically`, `Bottom`                                    | `Top`   | How the children are aligned on the vertical axis (Alignment).                                                   |
| `horizontalArrangementSpacedBy` | horizontalArrangementSpacedBy | number | no       |                                                                        |         | Space between the children in dp (Arrangement.spacedBy). Empty = 0.                                              |
| `background`                    | background                    | enum   | no       | `none` and the `ColorScheme` roles and `custom`                        | `none`  | Theme color role used as the background (Modifier.background). none = no background.                             |
| `backgroundCustom`              | backgroundCustom              | color  | no       | free `#RRGGBB`                                                         |         | Free color used when `background` is `custom`. Code: `Color(0xFFRRGGBB)`.                                        |
| `padding`                       | padding                       | number | no       |                                                                        |         | Modifier.padding in dp. Empty = 0.                                                                               |
| `horizontalScroll`              | horizontalScroll              | enum   | no       | `false`, `true`                                                        | `false` | true makes the content scrollable without using lazy (verticalScroll/horizontalScroll with rememberScrollState). |
| `width`                         | width                         | enum   | no       | `wrap`, `fillMaxWidth`, `fixed`                                        | `wrap`  | wrap fits the content, fillMaxWidth takes all the available width and fixed uses fixedWidth.                     |
| `fixedWidth`                    | fixedWidth                    | number | no       |                                                                        |         | Width in dp when Width is fixed. Dragging the marking's edge writes it.                                          |
| `height`                        | height                        | enum   | no       | `wrap`, `fillMaxHeight`, `fixed`                                       | `wrap`  | wrap fits the content, fillMaxHeight takes all the available height and fixed uses fixedHeight.                  |
| `fixedHeight`                   | fixedHeight                   | number | no       |                                                                        |         | Height in dp when Height is fixed. Dragging the marking's edge writes it.                                        |

## Compose

- Symbol: `androidx.compose.foundation.layout.Row`
- File (`path`): `compose/foundation/foundation-layout/src/commonMain/kotlin/androidx/compose/foundation/layout/Row.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
Row(
    horizontalArrangement = Arrangement.SpaceBetween,
    verticalAlignment = Alignment.CenterVertically,
    modifier = Modifier.fillMaxWidth(),
) {
    /* children */
}

// with horizontalArrangementSpacedBy = 8: horizontalArrangement = Arrangement.spacedBy(8.dp)
// with horizontalScroll = true: Modifier.horizontalScroll(rememberScrollState())
```

Notes from `code` (what the tool hands to the agent):

> The children go in the `content`. With `horizontalArrangementSpacedBy`, pass `Arrangement.spacedBy(<horizontalArrangementSpacedBy>.dp)` in place of `horizontalArrangement` (to keep Center or End use `Arrangement.spacedBy(<horizontalArrangementSpacedBy>.dp, Alignment.CenterHorizontally)` or `Alignment.End`). Build the `modifier` in the order size, `background`, `padding` and, with `horizontalScroll = true`, `Modifier.horizontalScroll(rememberScrollState())`. Size: `fill` becomes `Modifier.fillMaxWidth()`/`fillMaxHeight()`, `fixed` becomes `Modifier.width(<fixedWidth>.dp)`/`height(<fixedHeight>.dp)` and `weight` becomes `Modifier.weight(<weight>f)` (only inside a Row, Column or FlowRow).

## Examples

- **Action bar**: horizontalArrangement=SpaceBetween, verticalAlignment=CenterVertically, width=fillMaxWidth
- **Spaced row**: horizontalArrangement=Start, verticalAlignment=CenterVertically, horizontalArrangementSpacedBy=8, padding=16
- **Horizontal scroll**: horizontalScroll=true, horizontalArrangementSpacedBy=12, width=fillMaxWidth

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization's tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx tokens files; no color, font or radius is left literal in the component.

**Files used**

- `compose/foundation/foundation-layout/src/commonMain/kotlin/androidx/compose/foundation/layout/Row.kt` (lines 94 to 98: `Row(horizontalArrangement = Arrangement.Start, verticalAlignment = Alignment.Top)`).
  `ColorLightTokens.kt` and `ColorDarkTokens.kt`: the theme color roles, read as tokens (`$token`) in both modes.

**How the drawing follows Compose**

- `horizontalArrangement` becomes the `justify` of the slot's layout (`Start` to `start`, `End` to `end`, `Center` to `center`, `SpaceBetween` to `space-between`) and `verticalAlignment` becomes the `align` (`Top` to `start`, `CenterVertically` to `center`, `Bottom` to `end`); before, the slot was always at `start`.
- `horizontalArrangementSpacedBy` is the `gap` (`Arrangement.spacedBy`) and `padding` is the slot's inset, after the background, as in the order of the `Modifier`s.
- The background follows the theme role in both modes; `none` draws no background.
- The slot has `clip: true` (format 4): a child that goes past the component's box is clipped at the edge. Compose's `Row` does not clip (`Row.kt` lines 94 to 106: only the `Layout` with the `measurePolicy`, without `clipToBounds`); what keeps the child from going past are the measure constraints, which the format does not have. The clip is the visual approximation of those constraints.

**What still differs from Compose**

- `SpaceAround` and `SpaceEvenly` become `space-around` and `space-evenly` of the `justify`.
- With `horizontalScroll` `true` the slot scrolls, as `Modifier.horizontalScroll(rememberScrollState())`: the children keep their widths (a `fill` one is as wide as its content) and nothing is cut to the space left. There is no scroll position: the clip only hides what goes past the box.
- Compose limits the children to the Row's width through the measure constraints (a 300 dp child in a 200 dp Row measures 200); the format clips whatever goes past the box, instead of shrinking the child. A child's `weight` shares the Row's free width (the layout applies it); a child without one keeps its size. With `horizontalScroll = true` the width has no limit: nothing is clipped or shrunk along it and `weight` shares nothing.
