# Dropdown menu item

One item of a dropdown menu: the text with an optional icon on each side.

Annotation type: `dropdown-menu-item` (Components layer). Child of `dropdown-menu`.

## Fields

| Key            | Label        | Type   | Required | Options                      | Default | Description                                                                                                                                                                                                     |
| -------------- | ------------ | ------ | -------- | ---------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`         | text         | string | yes      | free text                    |         | Text of the item.                                                                                                                                                                                               |
| `leadingIcon`  | leadingIcon  | icon   | no       | name of an icon of the set   |         | Icon before the text. Empty = no icon.                                                                                                                                                                          |
| `trailingIcon` | trailingIcon | icon   | no       | name of an icon of the set   |         | Icon after the text. Empty = no icon.                                                                                                                                                                           |
| `enabled`      | enabled      | enum   | no       | `true`, `false`              | `true`  | false disables the item (dimmed text).                                                                                                                                                                          |
| `interaction`  | interaction  | enum   | no       | `none`, `hovered`, `focused` | `none`  | Resting look of the interaction state: hovered or focused (state layer, and a ring when focused); none = no emphasis. It only changes the drawing and does not go into the code. A disabled item draws nothing. |

## Compose

- Symbol: `androidx.compose.material3.DropdownMenuItem`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Menu.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
DropdownMenuItem(
    text = { Text("Edit") },
    onClick = { expanded = false },
    leadingIcon = { Icon(Icons.Filled.Edit, contentDescription = null) },
    enabled = true,
)
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. Written inside the menu's lambda: `DropdownMenuItem(text = { Text(<text>) }, onClick = { expanded = false }, leadingIcon = { Icon(Icons.Filled.<leadingIcon>, contentDescription = null) }, trailingIcon = { Icon(Icons.Filled.<trailingIcon>, contentDescription = null) }, enabled = <enabled>)`, with the icons only when filled. It has no `selected`: an exposed menu shows the choice in its text field. Since material3 1.4.0 icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`. The icon fields hold the set's snake_case name: write it in PascalCase after `Icons.Filled.` (`shopping_cart` becomes `ShoppingCart`; `Icons.AutoMirrored.Filled.` for the names that mirror, see `docs/conventions.md`, "Icons").

## Examples

- **With leading icon**: text=Edit, leadingIcon=edit
- **Disabled**: text=Delete, enabled=false
- **Hovered**: text=Share, trailingIcon=share, interaction=hovered

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or opacity is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Menu.kt` (lines 181 to 258: `MenuDefaults`, `ShadowElevation` = `MenuTokens.ContainerElevation`, the shape, the container color and `itemColors()` by the `ListTokens`, `DropdownMenuItemContentPadding` of 12 horizontally; 359 to 417: `DropdownMenuContent`, the `Surface` and the `Column` with `padding(vertical = DropdownMenuVerticalPadding)` and `width(IntrinsicSize.Max)`; 419 to 505: `DropdownMenuItemContent`, the `Row` with `sizeIn(minWidth = 112, maxWidth = 280, minHeight = 48)`, `padding(contentPadding)`, `ProvideTextStyle(labelLarge)` on line 450, the leading and trailing icon in a `Box` of minimum width 24 and the text with 12 on each side that has an icon; 523 to 528: the constants 48, 12, 8, 112 and 280).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/MenuTokens.kt` (`ContainerColor` `SurfaceContainer`, `ContainerElevation` `Level2` = 3, `ContainerShape` `CornerExtraSmall`) and `tokens/ListTokens.kt` (`ListItemLabelTextColor` `OnSurface`, `ListItemLeadingIconColor` and `ListItemTrailingIconColor` `OnSurfaceVariant`, the disabled colors `OnSurface` with opacity 0.38, 24 icons) and `tokens/ElevationTokens.kt` (`Level2` 3 dp).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/ExposedDropdownMenu.kt` (844 and 845: `ItemContentPadding`; 1536: `ExposedDropdownMenuItemHorizontalPadding` 16).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: `HoverStateLayerOpacity`, `FocusStateLayerOpacity`, `PressedStateLayerOpacity`; `DraggedStateLayerOpacity` 0.16 is the `state-dragged`).

**How the drawing follows Compose**

- At least 48 high, growing when the text wraps; 12 from the edges (16 in an exposed menu), 24 icons 12 apart from the text.
- Text in `label-large` in `on-surface`, icons in `on-surface-variant`. Disabled: `on-surface` at `state-disabled-content`.
- `interaction` draws the resting state layer (`state-hover` or `state-focus`) and, when focused, the 3 ring in `secondary`, 2 away from the item (`MenuTokens.FocusIndicatorColor`). A disabled item draws neither.

**What still differs from Compose**

- Compose's `DropdownMenuItem` has no `selected`, so the item has none: an exposed menu shows the choice in its text field.
- No custom `colors` or `contentPadding`, and free content in the icon lambdas is only an icon.

## Accessibility

The item has role `menuitem` and is named by its `text`.
