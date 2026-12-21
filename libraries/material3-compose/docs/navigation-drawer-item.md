# Navigation drawer item

One destination of a `navigation-drawer`: a 56-high row with the icon, the label and an optional badge, in the full shape.

Annotation type: `navigation-drawer-item` (Components layer). Child of `navigation-drawer`.

## Fields

| Key                      | Label                  | Type   | Required | Options                                                  | Default | Description                                                                                                                                                           |
| ------------------------ | ---------------------- | ------ | -------- | -------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                  | label                  | string | yes      | free text                                                |         | Text of the destination.                                                                                                                                              |
| `icon`                   | icon                   | icon   | no       | name of an icon of the set (`home`, `search`, `person`…) |         | Icon of the destination.                                                                                                                                              |
| `iconContentDescription` | iconContentDescription | string | no       | free text                                                |         | Accessible description of the icon, for an item with no text (icon only); with `label` filled, the text already names the item. Empty with no label = a pending item. |
| `selected`               | selected               | enum   | no       | `true`, `false`                                          | `false` | true marks the current destination.                                                                                                                                   |
| `badge`                  | badge                  | string | no       | free text                                                |         | Text of the badge at the end of the item (a count, for example). It is the default content of the `badge` slot.                                                       |

## Slots

| Id      | Name  | Accepts         | Max | Description                                                                          |
| ------- | ----- | --------------- | --- | ------------------------------------------------------------------------------------ |
| `icon`  | Icon  | `icon`          | 1   | The icon of the item (the `icon` lambda); by default the `icon` field.               |
| `badge` | Badge | `badge`, `text` | 1   | The badge at the end of the item (the `badge` lambda); by default the `badge` field. |

## Compose

- Symbol: `androidx.compose.material3.NavigationDrawerItem`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationDrawer.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
ModalDrawerSheet {
    NavigationDrawerItem(
        label = { Text("Inbox") },
        selected = true,
        onClick = { /* screen logic */ },
        icon = { Icon(Icons.Filled.Email, contentDescription = null) },
        badge = { Text("24") },
        modifier = Modifier.padding(NavigationDrawerItemDefaults.ItemPadding),
    )
}
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. Inside the drawer sheet (`ModalDrawerSheet { … }`): `label = { Text(<label>) }`, `selected = <selected>`, `onClick = { /* screen logic */ }`, `icon = { Icon(Icons.Filled.<icon>, contentDescription = <iconContentDescription>) }` (nullable), `badge = { Text(<badge>) }` (nullable) and `modifier = Modifier.padding(NavigationDrawerItemDefaults.ItemPadding)`. The `icon` and `badge` slots take any marking in place of the fields (a `BadgedBox`, a richer icon). Since material3 1.4.0 icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`. `iconContentDescription` names an icon-only item (no `label`), and is `null` when the item has a `label` that already names it.

The same item goes in the `dismissible` (`DismissibleDrawerSheet`) and `permanent` (`PermanentDrawerSheet`) drawers.

## Examples

- **Selected with badge**: label=Inbox, icon=email, selected=true, badge=24
- **Unselected**: label=Favorites, icon=favorite, selected=false

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization's tokens (`tokens`, in the `light` and `dark` modes); no color, font or opacity is left literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationDrawer.kt` (lines 1068 to 1111: `NavigationDrawerItem`, `heightIn(min = 56)`, `fillMaxWidth()`, `padding(start = 16.dp, end = 24.dp)` and the 12 `Spacer`s; 1076 to 1090: the item's `Surface` receives the `interactionSource` and `color = containerColor(selected)`, so the ripple covers the whole item and takes the `contentColor` of the background; 1146 to 1188: the item colors and `ItemPadding` 12; 1084: `Role.Tab`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationDrawerTokens.kt` (lines 28 to 58: `ActiveIndicatorHeight` 56, `ActiveIndicatorShape` full, `ActiveIndicatorWidth` 336, `LabelTextFont` and `LargeBadgeLabelFont` label large; 24 to 51: the `Active*` and `Inactive*` hover, focus and pressed colors; line 40: `FocusIndicatorColor` secondary).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: the state opacities).

**How the drawing follows Compose**

- 336 wide (the sheet's 360 less 12 on each side), at least 56 high (`minHeight`), in the `corner-full` shape. The selected one is filled with `secondary-container`; the others paint no background.
- The row holds, from the start: 16 of inset, the 24 icon, 12 of space, the label (which fills the rest, in `label-large`: 14 / 20, weight 500, 0.1), 12 of space, the badge (in `label-large`), and 24 of inset at the end.
- Colors: icon, label and badge are `on-secondary-container` when selected and `on-surface-variant` on the others.
- Label and badge are `cap-middle`, centered by the cap height; the item's height is the content's, with a minimum of 56.
- **Focus ring:** when the item is selected and the interaction is `focused`, a ring of 3 in `secondary` is drawn outside the shape, offset 2.

**Interaction state (the `interaction` value of the sheet)**

The sheet provides its `interaction` to the item, which draws the state on the selected one only: a `rect` the size of the item, `corner-full`, in `on-secondary-container`, with the opacities `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10). The drawer tokens do not name the layer: it is the `Surface` ripple at rest. Icon, label and badge keep their colors in every state, as the `Active*` state colors repeat the normal ones.

**What still differs from Compose**

- `NavigationDrawerItem` does not apply a text style: the typography comes from the `Text` the screen passes. The drawing uses the tokens' label font (`label-large`).
- The badge is text in the drawing (the `badge` field); a composable badge is not drawn.
- The width (3) and offset (2) of the focus ring come from the stage decision; the tokens file only brings the color.
- The state is a resting frame: no animated ripple.

## Accessibility

The item has role `tab` and is named by its `label` or, when it has no label, by its `iconContentDescription`. Compose gives each item `Role.Tab` (`compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationDrawer.kt`, line 1084).
