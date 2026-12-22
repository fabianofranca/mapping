# LazyVerticalGrid

Scrollable vertical grid that composes only what is visible. Use it for galleries and catalogs in columns.

Annotation type: `lazy-vertical-grid` (Layout layer).

## Fields

| Key                             | Label                         | Type   | Required | Options                          | Default | Description                                                                                             |
| ------------------------------- | ----------------------------- | ------ | -------- | -------------------------------- | ------- | ------------------------------------------------------------------------------------------------------- |
| `minSize`                       | minSize                       | number | no       |                                  |         | If filled, the columns adapt to this width (GridCells.Adaptive) and the number of columns is ignored.   |
| `columnWidth`                   | columnWidth                   | number | no       |                                  |         | If filled (and minSize empty), cells of exactly this width in dp, as many as fit (GridCells.FixedSize). |
| `columns`                       | columns                       | number | no       |                                  | `2`     | Number of fixed columns (GridCells.Fixed).                                                              |
| `verticalArrangementSpacedBy`   | verticalArrangementSpacedBy   | number | no       |                                  |         | Space between the grid rows in dp (verticalArrangement).                                                |
| `horizontalArrangementSpacedBy` | horizontalArrangementSpacedBy | number | no       |                                  |         | Space between the grid columns in dp (horizontalArrangement).                                           |
| `contentPadding`                | contentPadding                | number | no       |                                  |         | Inner padding of the grid in dp (PaddingValues). Empty = 0.                                             |
| `width`                         | width                         | enum   | no       | `wrap`, `fillMaxWidth`, `fixed`  | `wrap`  | wrap fits the content, fillMaxWidth takes all the available width and fixed uses fixedWidth.            |
| `fixedWidth`                    | fixedWidth                    | number | no       |                                  |         | Width in dp when Width is fixed. Dragging the marking's edge writes it.                                 |
| `height`                        | height                        | enum   | no       | `wrap`, `fillMaxHeight`, `fixed` | `wrap`  | wrap fits the content, fillMaxHeight takes all the available height and fixed uses fixedHeight.         |
| `fixedHeight`                   | fixedHeight                   | number | no       |                                  |         | Height in dp when Height is fixed. Dragging the marking's edge writes it.                               |

## Compose

- Symbol: `androidx.compose.foundation.lazy.grid.LazyVerticalGrid`
- File (`path`): `compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/lazy/grid/LazyGridDsl.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
LazyVerticalGrid(
    columns = GridCells.Fixed(2),            // minSize = 120: GridCells.Adaptive(120.dp); columnWidth: GridCells.FixedSize
    verticalArrangement = Arrangement.spacedBy(8.dp),
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    contentPadding = PaddingValues(16.dp),
    modifier = Modifier.fillMaxSize(),
) {
    item { /* child 1 */ }
    item { /* child 2 */ }
}
```

Notes from `code` (what the tool hands to the agent):

> Pass `columns = GridCells.Fixed(<columns>)`; with `minSize` filled, use `GridCells.Adaptive(<minSize>.dp)` instead. Each child marking becomes an `item { … }` (identical, repeated children become `items(list) { … }`). `verticalArrangementSpacedBy` and `horizontalArrangementSpacedBy` become `Arrangement.spacedBy(<n>.dp)` in `verticalArrangement` and `horizontalArrangement`, and `contentPadding` becomes `PaddingValues(<contentPadding>.dp)`; the grid needs a bounded height. Size: `fill` becomes `Modifier.fillMaxWidth()`/`fillMaxHeight()`, `fixed` becomes `Modifier.width(<fixedWidth>.dp)`/`height(<fixedHeight>.dp)` and `weight` becomes `Modifier.weight(<weight>f)` (only inside a Row, Column or FlowRow).

## Examples

- **Two-column gallery**: columns=2, verticalArrangementSpacedBy=8, horizontalArrangementSpacedBy=8, contentPadding=16, width=fillMaxWidth, height=fillMaxHeight
- **Adaptive grid**: minSize=120, verticalArrangementSpacedBy=12, horizontalArrangementSpacedBy=12, width=fillMaxWidth, height=fillMaxHeight

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). This type belongs to Foundation, not to Material: it has no tokens file, and the drawing follows the foundation behavior, with the values coming from the fields.

**Files used**

- `compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/lazy/grid/LazyGridDsl.kt` (lines 67 to 77: `LazyVerticalGrid(columns, contentPadding = PaddingValues(0.dp), reverseLayout = false, verticalArrangement, horizontalArrangement = Arrangement.Start)`; lines 325 to 335: `GridCells.Fixed(count)`, `n` equal columns; lines 354 to 366: `GridCells.Adaptive(minSize)`, `maxOf((availableSize + spacing) / (minSize + spacing), 1)` columns).
- `compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/lazy/grid/LazyGridMeasuredLineProvider.kt` (lines 41 to 42: the child is measured with the cell width as `Constraints.fixedWidth`).
- `compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/ScrollingContainer.kt` (line 56: the `clipScrollableContainer` that `LazyGrid.kt`, lines 125 to 150, applies through `scrollingContainer`).

**How the drawing follows Compose**

- The slot is a **grid** (`layout.type: "grid"`, format 4): `columns` gives `n` equal columns (the `GridCells.Fixed`) and, with `minSize` filled, the grid becomes adaptive, `max(1, floor((content + gap) / (minColumnWidth + gap)))` columns (the `GridCells.Adaptive`, the same calculation as `LazyGridDsl.kt`, line 363). The two fields become two track keys by expression and the one that has a value applies; `minSize` wins over `columns`, like the type's `code`.
- `horizontalArrangementSpacedBy` is the `gap` between the columns and `verticalArrangementSpacedBy` the `lineGap` between the rows; `contentPadding` is the slot's `padding`, inside the clipped box, like Compose's `PaddingValues`. The slot layout puts each child in a cell, from left to right and from top to bottom (a child smaller than the cell stays at its start).
- The slot has `clip: true` (format 4): a child that goes past the component's box is clipped at the edge, like Compose's `clipScrollableContainer`.
- No color, font or radius is drawn; the slot's label shows only the size and the `weight` (the grid itself is drawn by the layout).
- `contentPaddingHorizontal` and `contentPaddingVertical` are the `PaddingValues(horizontal =, vertical =)` of Compose: the slot's `padding` is `[vertical, horizontal]`, and each side takes its field when filled (0 is a value) and `contentPadding` (0 when empty) otherwise, so with both empty the padding is the `contentPadding` as before.

**What still differs from Compose**

- The columns have equal size: `columnWidth` (used without `minSize`) fixes the cell width (`GridCells.FixedSize`) and a child marking's `span` takes more than one column (`GridItemSpan`); cells of different widths do not exist.
- `reverseLayout` stacks the lines in reverse order, keeping each line's own order; the reversed lines still start at the top of the box, while Compose with the default arrangement anchors them at the bottom. The horizontal grid (`LazyHorizontalGrid`) is not a field of this type.
- A child whose width is `hug` is stretched to the cell width, as Compose measures it (`Constraints.fixedWidth`, `LazyGridMeasuredLineProvider.kt` lines 41 to 42); a child with a set width keeps it, at the start of the cell.
- Scrolling and `state` do not exist in a static drawing: whatever goes past the box is clipped and there is no way to scroll to it. A grid has no main axis, so the layout ignores the children's `weight`.
