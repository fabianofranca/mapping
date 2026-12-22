# Wide navigation rail item

One destination of a wide `navigation-rail` (`WideNavigationRail` and `ModalWideNavigationRail`): the icon above the label when the rail is collapsed, the icon beside the label when it is expanded.

Annotation type: `wide-navigation-rail-item` (Components layer). Child of `navigation-rail`.

## Fields

| Key                      | Label                  | Type   | Required | Options                                                  | Default | Description                                                                                                                                                           |
| ------------------------ | ---------------------- | ------ | -------- | -------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                  | label                  | string | yes      | free text                                                |         | Text of the destination.                                                                                                                                              |
| `icon`                   | icon                   | icon   | no       | name of an icon of the set (`home`, `search`, `person`…) |         | Icon of the destination.                                                                                                                                              |
| `iconContentDescription` | iconContentDescription | string | no       | free text                                                |         | Accessible description of the icon, for an item with no text (icon only); with `label` filled, the text already names the item. Empty with no label = a pending item. |
| `selected`               | selected               | enum   | no       | `true`, `false`                                          | `false` | true marks the current destination.                                                                                                                                   |

The expanded or collapsed state comes from the rail (its `initialValue`), not from a field of the item.

## Compose

- Symbol: `androidx.compose.material3.WideNavigationRailItem`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/WideNavigationRail.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
val state = rememberWideNavigationRailState(initialValue = WideNavigationRailValue.Expanded)
WideNavigationRail(state = state) {
    WideNavigationRailItem(
        selected = true,
        onClick = { /* screen logic */ },
        icon = { Icon(Icons.Filled.Home, contentDescription = null) },
        label = { Text("Home") },
        railExpanded = state.targetValue == WideNavigationRailValue.Expanded,
    )
}
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. Inside `WideNavigationRail { … }`: `selected`, `onClick = { /* screen logic */ }`, `icon = { Icon(Icons.Filled.<icon>, contentDescription = <iconContentDescription>) }` and `label = { Text(<label>) }`, and `railExpanded = state.currentValue == WideNavigationRailValue.Expanded` (the rail's state, which the rail marking draws from its `initialValue`; the item reads it, it is not a field). Since material3 1.4.0 icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`. `iconContentDescription` names an icon-only item (no `label`), and is `null` when the item has a `label` that already names it.

## Examples

- **Selected**: label=Home, icon=home, selected=true
- **Unselected**: label=Search, icon=search, selected=false

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization's tokens (`tokens`, in the `light` and `dark` modes); no color, font or opacity is left literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/WideNavigationRail.kt` (lines 209 to 415: `WideNavigationRailLayout`; 410: the items' position; 1135 to 1157: `ItemHorizontalPadding` 20, `TopIconItemMinHeight` 64).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationItem.kt` (lines 895 to 975: `placeLabelAndTopIcon`, the collapsed item: indicator at the top, icon at 4, label at 36; 978 to 1075: `placeAnimatedLabelAndIcon`, the expanded item: the pill with the icon 16 from the start, 8 up to the label and 20 from the edge; 1102 to 1108: `IndicatorRipple`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationRailBaselineItemTokens.kt` (lines 24 to 32: `ContainerHeight` 64, `IconSize` 24), `NavigationRailHorizontalItemTokens.kt` (lines 24 to 30: indicator 56 high, `IconLabelSpace` 8, label large) and `NavigationRailColorTokens.kt` (lines 24 to 31).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: the state opacities).

**How the drawing follows Compose**

- **Collapsed** (the rail is not expanded): the item is 64 high, with the indicator (56 × 32 in `corner-full`) centered horizontally in the rail (20 from each edge of a 96 rail) at the top, the 24 icon in it, and the label in `label-medium` 4 below the indicator, centered.
- **Expanded** (`railExpanded`): the item is 56 high with 20 of padding on each side. The pill, 56 high in `corner-full`, holds the 16 inset, the 24 icon, 8 of space and the label in `label-large` (14 / 20, weight 500, 0.1), then 16 on the end; its width is what that content measures.
- Colors: icon `on-secondary-container` when selected and `on-surface-variant` on the others; label `secondary` when selected and `on-surface-variant` on the others; indicator `secondary-container` on the selected one only.
- Labels are `cap-middle`; Compose's `Text` centers by the font's line box, and with Roboto the two coincide to within 1 px.

**Interaction state (the `interaction` value of the rail)**

The rail provides its `interaction` to the item, which draws the state on the selected one only, on the indicator of the layout in use (the 56 × 32 one collapsed, the 56-high pill expanded). The layer is `on-surface`, `corner-full`, with the opacities `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10).

**What still differs from Compose**

- The drawing is the final frame of the rail's `initialValue`: the animation between the collapsed and expanded layouts (`placeAnimatedLabelAndIcon`) is not drawn.
- The state is a resting frame: no animated ripple and no focus ring (Compose does not define `FocusIndicatorColor` for it at the pinned commit).
- The label is required (the wide destination has no icon-only form in the type).

## Accessibility

The item has role `tab` and is named by its `label` or, when it has no label, by its `iconContentDescription`. Compose gives each item `Role.Tab` (`compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationItem.kt`, lines 266 and 358).
