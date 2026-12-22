# Navigation rail item

One destination of the narrow `navigation-rail` (`NavigationRail`): the icon in a 56 × 32 indicator with the label under it, or only the icon.

Annotation type: `navigation-rail-item` (Components layer). Child of `navigation-rail`.

## Fields

| Key                      | Label                  | Type   | Required | Options                                                  | Default | Description                                                                                                                                                           |
| ------------------------ | ---------------------- | ------ | -------- | -------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                  | label                  | string | no       | free text                                                |         | Text of the destination. Empty = the icon-only destination (give it an icon description).                                                                             |
| `icon`                   | icon                   | icon   | no       | name of an icon of the set (`home`, `search`, `person`…) |         | Icon of the destination.                                                                                                                                              |
| `iconContentDescription` | iconContentDescription | string | no       | free text                                                |         | Accessible description of the icon, for an item with no text (icon only); with `label` filled, the text already names the item. Empty with no label = a pending item. |
| `selected`               | selected               | enum   | no       | `true`, `false`                                          | `false` | true marks the current destination.                                                                                                                                   |
| `alwaysShowLabel`        | alwaysShowLabel        | enum   | no       | `true`, `false`                                          | `true`  | false shows the label only when the item is selected.                                                                                                                 |

## Compose

- Symbol: `androidx.compose.material3.NavigationRailItem`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationRail.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
NavigationRail {
    NavigationRailItem(
        selected = true,
        onClick = { /* screen logic */ },
        icon = { Icon(Icons.Filled.Home, contentDescription = null) },
        label = { Text("Home") },
        alwaysShowLabel = true,
    )
    NavigationRailItem(                    // icon only: no label
        selected = false,
        onClick = { /* ... */ },
        icon = { Icon(Icons.Filled.Home, contentDescription = "Home") },
        label = null,
    )
}
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. Inside `NavigationRail { … }`: `selected`, `onClick = { /* screen logic */ }`, `icon = { Icon(Icons.Filled.<icon>, contentDescription = <iconContentDescription>) }` and `label = { Text(<label>) }` and `alwaysShowLabel = <alwaysShowLabel>`; an item with no `label` is the icon-only one (`label = null`, with `iconContentDescription`). Since material3 1.4.0 icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`. `iconContentDescription` names an icon-only item (no `label`), and is `null` when the item has a `label` that already names it. The icon fields hold the set's snake_case name: write it in PascalCase after `Icons.Filled.`.

## Examples

- **Selected with label**: label=Home, icon=home, selected=true, alwaysShowLabel=true
- **Icon only**: icon=home, selected=false, iconContentDescription=Home

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization's tokens (`tokens`, in the `light` and `dark` modes); no color, font or opacity is left literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationRail.kt` (lines 200 to 316: `NavigationRailItem`, `defaultMinSize(minHeight = 56)` and `widthIn(min = 80)`; 274 to 302: the state layer only on the indicator, the `ripple()` of the item; 693 to 753: `placeLabelAndIcon`; 767 to 797: the inset and size constants; 252: `Role.Tab`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationRailVerticalItemTokens.kt` (lines 24 to 30: indicator 56 × 32, `IconLabelSpace` 4, label medium) and `NavigationRailColorTokens.kt` (lines 24 to 31: icon `on-secondary-container`, indicator `secondary-container`, label `secondary` or `on-surface-variant`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: the state opacities).

**How the drawing follows Compose**

- Item of 80 wide (`fill` of the rail) and 56 high (`hug`, with the 56 minimum). The indicator, 56 × 32 in `corner-full`, sits at the top; the 24 icon is centered in it (4 from its top).
- With a label, the label is in `label-medium` 4 below the indicator (at 36 from the top), centered. With `alwaysShowLabel` false, the label disappears on the unselected items and the icon is centered in the 56 (y = 16).
- Icon only (no label): the item is the indicator and the icon, centered in the 56.
- Colors: icon `on-secondary-container` when selected and `on-surface-variant` on the others; label `secondary` when selected and `on-surface-variant` on the others; indicator `secondary-container` on the selected one only.
- The label is `cap-middle` (centered by the cap height) and `hug`. Compose's `Text` centers by the font's line box; with Roboto the two coincide to within 1 px.

**Interaction state (the `interaction` value of the rail)**

The rail provides its `interaction` to the item, which draws the state on the selected one only: a `rect` the size of the 56 × 32 indicator, `corner-full`, in `on-surface`, with the opacities `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10). The rail tokens do not name the layer: it is the indicator's ripple at rest.

**What still differs from Compose**

- The state is a resting frame: no animated ripple and no focus ring (Compose does not define `FocusIndicatorColor` for it at the pinned commit).
- The label is `hug` and stays on one line; the drawing check warns when it does not fit.
- The icon is only a name from the library's Material Icons set.

## Accessibility

The item has role `tab` and is named by its `label` or, when it is icon only, by its `iconContentDescription`. Compose gives each item `Role.Tab` (`compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationRail.kt`, line 252).
