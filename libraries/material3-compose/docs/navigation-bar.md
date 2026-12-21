# Navigation bar

Bottom navigation bar with three to five destinations. Each destination is a `navigation-bar-item` child marking.

Annotation type: `navigation-bar` (Components layer).

## Fields

| Key              | Label          | Type   | Required | Options                                                            | Default | Description                                                                                                                                                                                                                                                                                           |
| ---------------- | -------------- | ------ | -------- | ------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `interaction`    | interaction    | enum   | no       | `none`, `hovered`, `focused`, `pressed`                            | `none`  | Resting look of the interaction state of the selected destination: hovered, focused or pressed; none = no state layer. It only changes the drawing, it does not go into the code. The type has no disabled state (no enabled): the state always draws. With no selected destination, nothing changes. |
| `containerColor` | containerColor | enum   | no       | one of the 36 color roles (`primary` to `surfaceContainerHighest`) |         | Background color of the navigation bar. Empty = `surface-container`. Use `Color.Transparent` in the code for no color.                                                                                                                                                                                |
| `contentColor`   | contentColor   | enum   | no       | one of the 36 color roles                                          |         | Preferred color for the bar's content. Empty = the Material 3 default (the content color of `containerColor`, or `LocalContentColor`).                                                                                                                                                                |
| `tonalElevation` | tonalElevation | number | no       | dp                                                                 |         | In dp. When `containerColor` is `surface`, applies a translucent overlay of the primary color: the larger it is, the darker in the light theme and the lighter in the dark theme.                                                                                                                     |

## Slots

| Id        | Name  | Accepts                               | Description                                                                          |
| --------- | ----- | ------------------------------------- | ------------------------------------------------------------------------------------ |
| `content` | Items | `navigation-bar-item` (three to five) | The destinations, the `content` lambda of `NavigationBar`, in the order they appear. |

The slot provides `interaction` to its destinations, so each `navigation-bar-item` draws the state of the selected one.

## Compose

- Symbol: `androidx.compose.material3.NavigationBar`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationBar.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
NavigationBar {
    // one NavigationBarItem per navigation-bar-item child marking
    NavigationBarItem(
        selected = true,
        onClick = { /* screen logic */ },
        icon = { Icon(Icons.Filled.Home, contentDescription = null) },
        label = { Text("Home") },
        alwaysShowLabel = true,
    )
    NavigationBarItem(
        selected = false,
        onClick = { /* ... */ },
        icon = { Icon(Icons.Filled.Search, contentDescription = null) },
        label = { Text("Search") },
        alwaysShowLabel = true,
    )
}
```

Notes from `code` (what the tool hands to the agent):

> The destinations are the child markings (`navigation-bar-item`, three to five): they are written inside `NavigationBar { … }`, each one as its own call. Inside a Scaffold, the bar goes in `bottomBar`.

The bar's own parameters are `containerColor`, `contentColor` and `tonalElevation` (`{value}.dp`). The item parameters (`selected`, `label`, `alwaysShowLabel`, the icon) belong to each `navigation-bar-item`.

## Examples

- **Default**: no field set
- **Hovered**: interaction=hovered
- **Focused**: interaction=focused
- **Pressed**: interaction=pressed

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization's tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx tokens files; no color, font or opacity is left literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationBar.kt` (lines 102 to 115: `contentColor` = `contentColorFor(containerColor)`; 138 to 158: `DefaultNavigationBarOverride`, the `Surface` with a `Row` of `defaultMinSize(minHeight = NavigationBarHeight)` and `Arrangement.spacedBy(NavigationBarItemHorizontalPadding)`; 321 to 329: `NavigationBarDefaults`, `Elevation` Level0 and `containerColor`; 752 to 772: `NavigationBarHeight`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationBarTokens.kt` (lines 24 to 38: `ContainerColor` surface container, `TallContainerHeight` 80, `NavShape` none).

**How the drawing follows Compose**

- Container of 80 (`TallContainerHeight`, the row's `defaultMinSize`) in `surface-container`, with no corner and no shadow (the composable's default elevation is Level0, not the Level2 of the tokens file).
- The destinations share the width: the slot is a `row` with `gap` 8 and no margin at the ends, and each `navigation-bar-item` is `width: fill`, so they split the width equally, as `weight(1f)` does in Compose.

**Interaction state (the `interaction` field)**

The field chooses the resting look of a state for the selected destination; it does not go into the `code` or the `variants`. The options are `none`, `hovered`, `focused` and `pressed`. The bar passes the value to its slot, and each `navigation-bar-item` draws the state layer on its selected item (see that doc). `NavigationBarTokens.kt` **does not name** item states; the three states are the ones Material's ripple has (`StateTokens.kt`). **This type has no `enabled`**, so there is no disabled state that wins: the state always draws. With no selected destination nothing changes.

**Fields that change the drawing (an empty field draws exactly what the bar drew before)**

- `containerColor` replaces the bar's `surface-container` with the role; Use `Color.Transparent` in the code for no color.
- `tonalElevation` draws the surface tint over the bar, at the opacity `(4.5 × ln(dp + 1) + 2) / 100`, only when `containerColor` is `surface` and not at 0 or empty.
- `contentColor` only sets the `LocalContentColor` of the bar's `Surface`: the destinations take their own `NavigationBarItemDefaults` colors, so it changes nothing in this drawing.

**What still differs from Compose**

- The `interaction` is a resting frame: no animated ripple, no indicator expansion animation (the drawing is the final state) and no focus ring (Compose does not define `FocusIndicatorColor` for it in the pinned commit); no `enabled` (it is not a field of the type).
- `contentColor` is a field and code, but no node of the drawing reads it; `windowInsets` and custom `NavigationBarItemColors` are not fields of the type.

## Accessibility

The bar has `accessibility.role` `navigation` and no label of its own. Its destinations are the `navigation-bar-item` children, each one a `tab` named by its label (or by its icon description when it has no label); see that doc.
