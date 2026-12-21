# Short navigation bar item

One destination of a `short-navigation-bar`: the icon above the label (the default) or beside it.

Annotation type: `short-navigation-bar-item` (Components layer). Child of `short-navigation-bar`.

## Fields

| Key                      | Label                  | Type   | Required | Options                                                  | Default | Description                                                                                                                                                           |
| ------------------------ | ---------------------- | ------ | -------- | -------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                  | label                  | string | yes      | free text                                                |         | Text of the destination.                                                                                                                                              |
| `icon`                   | icon                   | icon   | no       | name of an icon of the set (`home`, `search`, `person`…) |         | Icon of the destination.                                                                                                                                              |
| `iconContentDescription` | iconContentDescription | string | no       | free text                                                |         | Accessible description of the icon, for an item with no text (icon only); with `label` filled, the text already names the item. Empty with no label = a pending item. |
| `selected`               | selected               | enum   | no       | `true`, `false`                                          | `false` | true marks the current destination.                                                                                                                                   |
| `iconPosition`           | iconPosition           | enum   | no       | `Top`, `Start`                                           | `Top`   | Top puts the icon above the label; Start puts the icon beside it. Repeat the same value in every destination of the bar.                                              |

## Compose

- Symbol: `androidx.compose.material3.ShortNavigationBarItem`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/ShortNavigationBar.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
ShortNavigationBar(arrangement = ShortNavigationBarArrangement.EqualWeight) {
    ShortNavigationBarItem(
        selected = true,
        onClick = { /* screen logic */ },
        icon = { Icon(Icons.Filled.Home, contentDescription = null) },
        label = { Text("Home") },
        iconPosition = NavigationItemIconPosition.Top,
    )
}
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. Inside `ShortNavigationBar { … }`: `selected`, `onClick = { /* screen logic */ }`, `icon = { Icon(Icons.Filled.<icon>, contentDescription = <iconContentDescription>) }` and `label = { Text(<label>) }` (the `label` is nullable, but the bar always shows it), and `iconPosition = <iconPosition>` (an item parameter: repeat the value in every item). Since material3 1.4.0 icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`. `iconContentDescription` names an icon-only item (no `label`), and is `null` when the item has a `label` that already names it. The icon fields hold the set's snake_case name: write it in PascalCase after `Icons.Filled.`.

## Examples

- **Icon above**: label=Home, icon=home, selected=true, iconPosition=Top
- **Icon beside**: label=Home, icon=home, selected=true, iconPosition=Start

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes); no color, font or opacity is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/ShortNavigationBar.kt` (lines 210 to 256: `ShortNavigationBarItem` and the indicator insets by `iconPosition`; 305 to 309: item color; 521 to 540: `TopIconItemVerticalPadding` 6, the indicator insets and `StartIconToLabelPadding` 4).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationItem.kt` (lines 553 to 645: `TopIconOrIconOnlyMeasurePolicy`; 647 to 735: `StartIconMeasurePolicy`; 895 to 975: `placeLabelAndTopIcon` and `placeLabelAndStartIcon`, the positions of the icon, the label and the indicator; 1102 to 1108: `IndicatorRipple`, a `ripple()` clipped to the indicator shape; 266 and 358: `Role.Tab`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationBarVerticalItemTokens.kt` (lines 24 to 27: indicator 56 × 32, `ContainerBetweenSpace` 6) and `NavigationBarHorizontalItemTokens.kt` (lines 24 to 27: `ActiveIndicatorHeight` 40, `ActiveIndicatorLeadingSpace` and `TrailingSpace` 16).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationBarTokens.kt` (lines 24 to 38: the label font, `label-medium`) and `StateTokens.kt` (lines 22 to 25: the state opacities).

**How the drawing follows Compose**

- **Width:** the item is `hug` in width, between a `minWidth` and a `maxWidth` that the bar's `width`, its number of destinations and its `arrangement` give (`$slot.width`, `$sibling.count`, `$slot.arrangement`). With `EqualWeight` both are `width / items`; with `Centered` the minimum is the smaller slice of the group (see the bar).
- **Height:** `fill`, which is the bar's 64. The content is centered in it.
- **Icon above:** a column with the 56 × 32 indicator (the 24 icon in its center), 4 of space and the label in `label-medium`, centered horizontally. Its 52 of content sits centered in the 64, so the icon starts 6 from the top.
- **Icon beside:** a 40-high pill in `corner-full` (the indicator), with 16 of room on each side, the 24 icon, 4 of space and the label in `label-medium`; the label is `cap-middle` and fills the height.
- **Colors:** indicator `secondary-container` (only on the selected one); icon `on-secondary-container` when selected and `on-surface-variant` on the others; label `secondary` when selected and `on-surface-variant` on the others.
- Label centered by the cap height (`cap-middle`), as in the navigation bar.

**Interaction state (the `interaction` value of the bar)**

The bar provides its `interaction` to the item, which draws the state layer on the selected one only, as the navigation bar item does. The layer is the size of the indicator in use: the 56 × 32 one with the icon above, or the 40 pill with the icon beside. It is in `on-surface`, with the opacities `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10), and the `corner-full` radius. The tokens do not name the layer: it is the indicator ripple at rest.

**What still differs from Compose**

- The width the item asks for is that of the content the drawing measures (the 56 indicator or the widest label, with the icon on top; the 40 pill with the icon beside), not the `maxIntrinsicWidth` of the `ShortNavigationBarItem`: with long labels the point where the item stops growing can differ.
- With the icon beside, the pill is the label plus 60 and is wider than `width / items` when the label is wider than that minus 60 (at 412 wide: 43 with 4 destinations, 22 with 5, 9 with 6). The item stops at that ceiling and the pill overflows it, with the "content larger than the box" warning; the drawing neither clips nor abbreviates the label. Compose clamps the pill to the item and wraps the label (`NavigationItem.kt` 647 to 735).
- The state is a still frame: no animated ripple, no indicator animation and no focus ring (Compose does not define `FocusIndicatorColor` for it at the pinned commit).
- The item's 48 minimum touch height does not appear in the drawing.

## Accessibility

The item has role `tab` and is named by its `label` and, when it is icon only, its `iconContentDescription`. Compose gives each item `Role.Tab` (`NavigationItem.kt`, lines 266 and 358).
