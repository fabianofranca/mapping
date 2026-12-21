# Navigation bar item

One destination of a `navigation-bar`: the icon in a 56 × 32 indicator (the selected one, in `secondary-container`) with the label under it.

Annotation type: `navigation-bar-item` (Components layer). Child of `navigation-bar`.

## Fields

| Key                      | Label                  | Type   | Required | Options                                                  | Default | Description                                                                                                                                                           |
| ------------------------ | ---------------------- | ------ | -------- | -------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                  | label                  | string | yes      | free text                                                |         | Text of the destination.                                                                                                                                              |
| `icon`                   | icon                   | icon   | no       | name of an icon of the set (`home`, `search`, `person`…) |         | Icon of the destination.                                                                                                                                              |
| `iconContentDescription` | iconContentDescription | string | no       | free text                                                |         | Accessible description of the icon, for an item with no text (icon only); with `label` filled, the text already names the item. Empty with no label = a pending item. |
| `selected`               | selected               | enum   | no       | `true`, `false`                                          | `false` | true marks the current destination.                                                                                                                                   |
| `alwaysShowLabel`        | alwaysShowLabel        | enum   | no       | `true`, `false`                                          | `true`  | false shows the label only when the item is selected.                                                                                                                 |

## Compose

- Symbol: `androidx.compose.material3.NavigationBarItem`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationBar.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
NavigationBar {
    NavigationBarItem(
        selected = true,
        onClick = { /* screen logic */ },
        icon = { Icon(Icons.Filled.Home, contentDescription = null) },
        label = { Text("Home") },
        alwaysShowLabel = true,
    )
}
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. Inside `NavigationBar { … }`: `selected`, `onClick = { /* screen logic */ }`, `icon = { Icon(Icons.Filled.<icon>, contentDescription = <iconContentDescription>) }` and `label = { Text(<label>) }` and `alwaysShowLabel = <alwaysShowLabel>`. Since material3 1.4.0 icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`. `iconContentDescription` names an icon-only item (no `label`), and is `null` when the item has a `label` that already names it. The icon fields hold the set's snake_case name: write it in PascalCase after `Icons.Filled.` (`shopping_cart` becomes `ShoppingCart`; `Icons.AutoMirrored.Filled.` for the names that mirror, see `docs/conventions.md`, "Icons").

## Examples

- **Selected with label**: label=Home, icon=home, selected=true, alwaysShowLabel=true
- **Unselected**: label=Search, icon=search, selected=false, alwaysShowLabel=true
- **Label only when selected**: label=Search, icon=search, selected=false, alwaysShowLabel=false

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization's tokens (`tokens`, in the `light` and `dark` modes); no color, font or opacity is left literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationBar.kt` (lines 196 to 316: `NavigationBarItem`, the `weight(1f)`, the label that only appears with `alwaysShowLabel` or when selected; 407 to 411: the item colors; 680 to 742: `placeLabelAndIcon`, the icon and label positions; 752 to 772: `NavigationBarItemHorizontalPadding` 8, `NavigationBarIndicatorToLabelPadding` 4, `IndicatorHorizontalPadding` and `IndicatorVerticalPadding`; 250: `Role.Tab`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationBarTokens.kt` (lines 24 to 38: `ItemActiveIconColor`, `ItemActiveIndicatorColor`, `ItemActiveIndicatorShape` full, `ItemActiveLabelTextColor` secondary, `ItemInactive*` on surface variant, `LabelTextFont` label medium).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationBarVerticalItemTokens.kt` (lines 24 to 27: `ActiveIndicatorHeight` 32, `ActiveIndicatorWidth` 56, `IconSize` 24).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationBar.kt` (lines 272 to 294: the state layer only appears on the indicator, `indicatorRipple` with a `ripple()` clipped to `ItemActiveIndicatorShape`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: `HoverStateLayerOpacity`, `FocusStateLayerOpacity`, `PressedStateLayerOpacity`).

**How the drawing follows Compose**

- The item fills the bar's height (80) and its share of the width. Its content is a column with a gap of 4, centered horizontally; with the label shown, the content starts 12 from the top, and without it (or with `alwaysShowLabel` false on an unselected item) the content is centered vertically.
- Indicator of the selected one of 56 × 32 (`IndicatorHorizontalPadding` 16 and `IndicatorVerticalPadding` 4 around the 24 icon) in the `corner-full` shape, in `secondary-container`; the unselected one paints no background. The 24 icon sits at the center of the indicator: `on-secondary-container` when selected, `on-surface-variant` on the others.
- With a label, the content starts 12 from the top, with the indicator, 4 of space and the label in `label-medium` (12 / 16, weight 500, 0.5): `secondary` when selected, `on-surface-variant` on the others.
- With `alwaysShowLabel` false, the label disappears on the unselected items and the icon moves down to the center of the height (`unselectedIconY = (height - icon) / 2`, 28).
- One-line label centered by the cap height (`cap-middle`): the `label` node uses `font.verticalAlign: "cap-middle"` and is `hug` in height. Compose's `Text` centers by the font's line box (ascent and descent); the drawing centers the cap height in the box, and with Roboto the two coincide to within 1 px.

**Interaction state (the `interaction` value of the bar)**

The bar provides its `interaction` to the item. The state applies to the selected item (decision 6 of the stage); with no selected item nothing changes. `NavigationBarItem` draws the layer through the Material ripple, and these three states are the ones the ripple has.

- **State layer:** the `state` node is a `rect` the size of the indicator (56 × 32) with a `corner-full` radius, on top of it, in `on-surface`. Compose's ripple is clipped to the indicator, not to the whole destination. The opacity comes from the tokens `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10). It is not a frame that an item token defines: it is what Compose's ripple paints at rest.
- Compose draws the state on the item that the mouse, the focus or the touch reaches; choosing "the first" would require the item index in the `repeat` (#897), and an item index field is left out.

**What still differs from Compose**

- The Compose 1.4.0 indicator measures 56 × 32 (`NavigationBarVerticalItemTokens.ActiveIndicatorWidth`): the drawing follows the `.kt`.
- The label is `hug` and stays on one line; the drawing does not wrap it. Keep it short or widen the destination; the drawing check warns when it does not fit.
- The state is a resting frame: no animated ripple and no focus ring (Compose does not define `FocusIndicatorColor` for it in the pinned commit).
- The icon is only a name from the library's Material Icons set.

## Accessibility

The item has role `tab` and is named by its `label` and, when it is icon only, its `iconContentDescription`. Compose gives each item `Role.Tab` (`compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationBar.kt`, line 250).
