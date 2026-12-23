# Dropdown menu

Dropdown menu with a list of actions or options, anchored to the element that opens it. Menu anchors to an icon button, for example; exposed anchors to a text field and chooses a value among the options. The items are child markings.

Annotation type: `dropdown-menu` (Components layer). The items are child markings (`dropdown-menu-item`, `divider`, `text`).

## Fields

| Key               | Label           | Type   | Required | Options                                                        | Default        | Description                                                                                                                                                                                                           |
| ----------------- | --------------- | ------ | -------- | -------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `composable`      | composable      | enum   | no       | `DropdownMenu`, `ExposedDropdownMenu`                          | `DropdownMenu` | The composable that draws it: DropdownMenu, ExposedDropdownMenu.                                                                                                                                                      |
| `expanded`        | expanded        | enum   | no       | `true`, `false`                                                | `true`         | true shows the menu; false hides it. In code it is the screen's `expanded` state.                                                                                                                                     |
| `shape`           | shape           | enum   | no       | `none`, `extraSmall`, `small`, `medium`, `large`, `extraLarge` |                | Shape of the menu.                                                                                                                                                                                                    |
| `containerColor`  | containerColor  | enum   | no       | a theme color role                                             |                | Container color of the menu.                                                                                                                                                                                          |
| `tonalElevation`  | tonalElevation  | number | no       |                                                                |                | Tonal elevation of the menu, in dp. When `containerColor` is `surface`, a translucent overlay of the primary color is applied: the larger the value, the darker in the light theme and the lighter in the dark theme. |
| `shadowElevation` | shadowElevation | number | no       |                                                                |                | Elevation of the shadow below the menu, in dp.                                                                                                                                                                        |
| `borderWidth`     | borderWidth     | number | no       |                                                                |                | Border width of the menu, in dp (Compose's `border = BorderStroke(width, color)`): draws the border together with `borderColor`. Empty = no border.                                                                   |
| `borderColor`     | borderColor     | enum   | no       | a theme color role                                             |                | Border color of the menu (Compose's `border = BorderStroke(width, color)`), drawn only with `borderWidth`. Empty = outline.                                                                                           |
| `offsetX`         | offsetX         | number | no       |                                                                |                | Horizontal offset of the menu from its anchor, in dp (the `x` of Compose's `offset: DpOffset`). Empty = 0. Only applies to the DropdownMenu.                                                                          |
| `offsetY`         | offsetY         | number | no       |                                                                |                | Vertical offset of the menu from its anchor, in dp (the `y` of Compose's `offset: DpOffset`). Empty = 0. Only applies to the DropdownMenu.                                                                            |

## Slots

- `content` (Items): The items (the `content` lambda of the menu). Accepts `dropdown-menu-item`, `divider`, `text`.

## Compose

- Symbol: `androidx.compose.material3.DropdownMenu`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Menu.kt`
- The `composable` field chooses the symbol.

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {    // ExposedDropdownMenu(…) in the exposed case
    DropdownMenuItem(text = { Text("Edit") }, onClick = { expanded = false }) // one child, one call
}
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. The menu is a popup anchored to the composable where it is declared: put it in a `Box` next to the anchor element (the `IconButton` that opens it) and connect `expanded` to a screen state (`var expanded by remember { mutableStateOf(<expanded>) }`), with `onDismissRequest = { expanded = false }`. The items are the child markings (`dropdown-menu-item`, `divider` or `text`), written inside `DropdownMenu { … }`, each one as its own call. The width goes from 112 to 280 dp by content. Anchored (`anchor`, side `bottom`, alignment `start`), the menu opens right below the element, aligned to its start, and above it without room, as Compose does; the default `offset` is `DpOffset(0.dp, 0.dp)`; `offsetX` and `offsetY` are its `x` and `y`, and `DpOffset` takes both, so pass `0.dp` for the empty one.

Case `ExposedDropdownMenu` (`androidx.compose.material3.ExposedDropdownMenu`):

> Requires @OptIn(ExperimentalMaterial3Api::class) (`ExposedDropdownMenuBox` and `ExposedDropdownMenu` are experimental at the pinned commit). The anchor is a `text-field` marking: `ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) { … }` holds that field and, after it, `ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) { … }`, an extension of the `ExposedDropdownMenuBoxScope`. The items are the child markings (`dropdown-menu-item`), written inside its lambda, each one as its own call, with `onClick` storing the choice and closing with `expanded = false` and `contentPadding = ExposedDropdownMenuDefaults.ItemContentPadding`. The menu has the width of the field (`matchAnchorWidth = true`, the default).

## Examples

- **Open menu**: composable=DropdownMenu, expanded=true
- **Open exposed menu**: composable=ExposedDropdownMenu, expanded=true
- **Closed menu**: composable=DropdownMenu, expanded=false

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or radius is literal in the component, no text node declares `family` (all inherit `font-sans`) and the icons are the `icon` node of the library's set (the items read their own fields), with no SVG path in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Menu.kt` (lines 181 to 258: `MenuDefaults`, `ShadowElevation` = `MenuTokens.ContainerElevation`, the shape, the container color and `itemColors()` by the `ListTokens`, `DropdownMenuItemContentPadding` of 12 horizontally; 359 to 417: `DropdownMenuContent`, the `Surface` and the `Column` with `padding(vertical = DropdownMenuVerticalPadding)` and `width(IntrinsicSize.Max)`; 419 to 505: `DropdownMenuItemContent`, the `Row` with `sizeIn(minWidth = 112, maxWidth = 280, minHeight = 48)`, `padding(contentPadding)`, `ProvideTextStyle(labelLarge)` on line 450, the leading and trailing icon in a `Box` of minimum width 24 and the text with 12 on each side that has an icon; 523 to 528: the constants 48, 12, 8, 112 and 280).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/MenuTokens.kt` (`ContainerColor` `SurfaceContainer`, `ContainerElevation` `Level2` = 3, `ContainerShape` `CornerExtraSmall`) and `tokens/ListTokens.kt` (`ListItemLabelTextColor` `OnSurface`, `ListItemLeadingIconColor` and `ListItemTrailingIconColor` `OnSurfaceVariant`, the disabled colors `OnSurface` with opacity 0.38, 24 icons) and `tokens/ElevationTokens.kt` (`Level2` 3 dp).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/ExposedDropdownMenu.kt` (lines 137 to 150: `ExposedDropdownMenuBox`; 310 to 365: the `ExposedDropdownMenu` with `matchAnchorWidth = true` and `exposedDropdownSize`; 512 to 514: `TrailingIcon`, the `Icons.Filled.ArrowDropDown` rotated 180 degrees when open; 844 and 845: `ItemContentPadding`; 1536: `ExposedDropdownMenuItemHorizontalPadding` 16) and `tokens/FilledAutocompleteTokens.kt` (field `SurfaceContainerHighest` with shape `CornerExtraSmallTop`, 1 indicator in `OnSurfaceVariant`, label and text `BodyLarge`, 24 trailing icon in `OnSurfaceVariant`, menu `SurfaceContainer`, `Level2` and `CornerExtraSmall`). The field follows the filled `TextField` described in `text-field.md`.
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: `HoverStateLayerOpacity`, `FocusStateLayerOpacity`, `PressedStateLayerOpacity`; `DraggedStateLayerOpacity` 0.16 is the `state-dragged`).

**How the drawing follows Compose**

- Menu: `surface-container`, shape `corner-extra-small`, the two level 2 shadows and 8 of padding on top and bottom. The width is that of the widest item, between 112 and 280 (an item whose text wraps takes the 280); in the exposed case it is the width of the anchor (the text field), as `matchAnchorWidth` does.
- The menu is a popup: the marking is anchored (`anchor`, side `bottom`, alignment `start`) to the element that opens it, and `flip` puts it above the anchor when there is no room below.
- In the exposed case the field is a separate `text-field` marking, the `menuAnchor` of the box.
- The items of an exposed menu have 16 of side padding, of the other menu 12 (the menu provides it).
- **Fields that change the drawing:** all of them act on the menu panel, in both composables. `shape` replaces the `corner-extra-small` radius. `containerColor` replaces the `surface-container` fill. `tonalElevation` draws the `surface-tint` overlay at the opacity `(4.5 × ln(dp + 1) + 2) / 100`, with the menu's corners, when `containerColor` is `surface` (none for another color, empty or 0). `shadowElevation` draws the two shadows of the level that the dp falls in (up to 1 dp the level 1, then 2, 3, 4 and 5 from 2, 4, 7 and 10 dp) and none at 0 dp; empty keeps the 3 dp of `MenuDefaults`, the level 2. `borderWidth` and `borderColor` are the two parts of Compose's `border = BorderStroke(width, color)` (the spec maps them to `border.width` and `border.color`): the width draws an inside border of that many dp, in the `borderColor` role or, with no color, in `outline`; a color without a width draws nothing, as `BorderStroke` needs both.
- `expanded` false hides the menu.

**What still differs from Compose**

- A long menu does not scroll (scrolling is not part of the format, #1078), and there is no opening animation.
- When the menu flips above its anchor, `offsetY` still moves it away from the anchor, where Compose adds it downwards. A new `offsetX` or `offsetY` moves the menu at the next Snap to anchor or Arrange.
- The anchor only positions: the width of the field is read when the menu is measured.
- A migrated exposed menu leaves its text field without the arrow (`ExposedDropdownMenuDefaults.TrailingIcon`): set `trailingIcon` `arrow_drop_down` on the field to draw it.

## Accessibility

The menu has no role of its own; each item has role `menuitem` (see `docs/dropdown-menu-item.md`).
