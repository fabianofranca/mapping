# Short navigation bar

Short bottom navigation bar with three to six destinations. Each destination is a `short-navigation-bar-item` child marking, with the icon above or beside its label.

Annotation type: `short-navigation-bar` (Components layer).

## Fields

| Key              | Label          | Type | Required | Options                                 | Default       | Description                                                                                                                                                                                                                                                                                           |
| ---------------- | -------------- | ---- | -------- | --------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arrangement`    | arrangement    | enum | no       | `EqualWeight`, `Centered`               | `EqualWeight` | EqualWeight splits the width equally (narrow screens); Centered groups the destinations in the middle (medium screens; the drawing takes 60%, 70%, 80% or 90% of the width with 3, 4, 5 or 6 destinations, and each one grows up to width / items when its content is larger).                        |
| `interaction`    | interaction    | enum | no       | `none`, `hovered`, `focused`, `pressed` | `none`        | Resting look of the interaction state of the selected destination: hovered, focused or pressed; none = no state layer. It only changes the drawing, it does not go into the code. The type has no disabled state (no enabled): the state always draws. With no selected destination, nothing changes. |
| `containerColor` | containerColor | enum | no       | one of the 36 color roles               |               | Color used as the background of the navigation bar. Empty = `surface-container`. Use `Color.Transparent` for no color.                                                                                                                                                                                |
| `contentColor`   | contentColor   | enum | no       | one of the 36 color roles               |               | Content color inside the navigation bar.                                                                                                                                                                                                                                                              |

## Slots

| Id        | Name  | Accepts                                    | Description                                                                               |
| --------- | ----- | ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `content` | Items | `short-navigation-bar-item` (three to six) | The destinations, the `content` lambda of `ShortNavigationBar`, in the order they appear. |

The slot provides `interaction`, `arrangement` and the bar's `width` to its destinations, so each one can size itself and draw the state of the selected one.

## Compose

- Symbol: `androidx.compose.material3.ShortNavigationBar`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/ShortNavigationBar.kt`
- The `arrangement` field is a parameter of the bar; the icon position is a parameter of each item.

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
ShortNavigationBar(arrangement = ShortNavigationBarArrangement.EqualWeight) {
    // one ShortNavigationBarItem per short-navigation-bar-item child marking
    ShortNavigationBarItem(
        selected = true,
        onClick = { /* screen logic */ },
        icon = { Icon(Icons.Filled.Home, contentDescription = null) },
        label = { Text("Home") },
        iconPosition = NavigationItemIconPosition.Top,    // the same in all items
    )
    ShortNavigationBarItem(
        selected = false,
        onClick = { /* ... */ },
        icon = { Icon(Icons.Filled.Search, contentDescription = null) },
        label = { Text("Search") },
        iconPosition = NavigationItemIconPosition.Top,
    )
}
```

Notes from `code` (what the tool hands to the agent):

> The destinations are the child markings (`short-navigation-bar-item`, three to six): they are written inside `ShortNavigationBar(arrangement = <arrangement>) { … }`, each one as its own call. Inside a Scaffold, the bar goes in `bottomBar`. The minimum height is 64 dp, coming from the composable; the width is the screen's.

## Examples

- **Distributed**: arrangement=EqualWeight
- **Centered**: arrangement=Centered
- **Hovered**: arrangement=EqualWeight, interaction=hovered
- **Focused**: arrangement=EqualWeight, interaction=focused
- **Pressed**: arrangement=EqualWeight, interaction=pressed

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or opacity is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/ShortNavigationBar.kt` (lines 121 to 146: `DefaultShortNavigationBarOverride`, the `Surface` with `defaultMinSize(minHeight = NavigationBarTokens.ContainerHeight)` and the choice between `EqualWeight` and `Centered`; 263 and 265 to 267: container color and `contentColor` = `contentColorFor(containerColor)`; 384 to 434: `EqualWeightContentMeasurePolicy`, the width split equally; 436 to 499: `CenteredContentMeasurePolicy`; 501 to 518: `calculateCenteredContentHorizontalPadding`, the margins for 3 to 6 items).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationBarTokens.kt` (lines 24 to 38: container and label tokens).

**How the drawing follows Compose**

- Container 64 (`NavigationBarTokens.ContainerHeight`) in `surface-container`, no shadow.
- `EqualWeight`: the destinations split the width equally, with no space between them (`EqualWeightContentMeasurePolicy`). Each destination's minimum and maximum width is `width / items`.
- `Centered`: the destinations are grouped in the middle, like `CenteredContentMeasurePolicy`. Each destination's minimum width is its slice of the group, `width × (1 − 2 × m) / items`, with `m` the margin on each side, `max(0, 0.35 − 0.05 × items)` (20% with 3 items, 15% with 4, 10% with 5 and 5% with 6; none above six). Its maximum width is `width / items`. The group stays in the center, and the width left over is split equally on both sides.
- The destinations' widths use the bar's `width` and the sibling count, provided by the slot (`$slot.width`, `$sibling.count`, `$slot.arrangement`).
- **Fields that change the drawing (an empty field draws exactly what the bar drew before):** `containerColor` replaces the bar's `surface-container` with the role. `contentColor` only sets the `LocalContentColor` of the bar's `Surface`: the destinations take their own item colors, so it changes nothing in this drawing.

**Interaction state (the `interaction` field)**

The field chooses the resting look of a state for the selected destination; it does not go into the `code` or the `variants`. The options are `none`, `hovered`, `focused` and `pressed`. The bar passes the value to its slot, and each `short-navigation-bar-item` draws the state layer on its selected item (see that doc). Neither `NavigationBarTokens.kt` nor `ShortNavigationBar.kt` names item states. **This type has no `enabled`**, so there is no disabled state that wins: the state always draws.

**What still differs from Compose**

- The drawing does not round the margin or the widths to whole pixels: Compose uses integer division and `roundToInt()` (`ShortNavigationBar.kt` 461 and 517), so the margin can differ by up to 1 px (the one for 5 items at 412 wide is 41.2 here and 41 there).
- The `interaction` is a still frame: no animated ripple, no indicator animation (the drawing is the final state), no focus ring (Compose does not define `FocusIndicatorColor` for it at the pinned commit) and no `enabled`.
- A custom `ShortNavigationBarItemColors` has no field in the type, and the item's 48 minimum touch height and `windowInsets` do not appear in the drawing.

## Accessibility

The bar has `accessibility.role` `navigation` and no label of its own. Its destinations are the `short-navigation-bar-item` children, each one a `tab` named by its label (or by its icon description when it has no label); see that doc.
