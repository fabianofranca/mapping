# Tabs

Row of tabs to switch between views at the same level. Primary sits under the top bar; Secondary separates content inside an area; the scrollable ones accept more tabs than fit. Each tab is a `tab` or `leading-icon-tab` child marking.

Annotation type: `tabs` (Components layer). Each tab is a child marking (`tab`, `leading-icon-tab`).

## Fields

| Key                | Label            | Type   | Required | Options                                                                                    | Default         | Description                                                                                                                                                                                                                                                                           |
| ------------------ | ---------------- | ------ | -------- | ------------------------------------------------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `composable`       | composable       | enum   | no       | `PrimaryTabRow`, `SecondaryTabRow`, `PrimaryScrollableTabRow`, `SecondaryScrollableTabRow` | `PrimaryTabRow` | primary (3 indicator the size of the content), secondary (2 indicator the width of the tab) or the scrollable version of each (tabs with the width of the content, at least 90, and an edge padding of 52 on both sides).                                                                             |
| `interaction`      | interaction      | enum   | no       | `none`, `hovered`, `focused`, `pressed`                                                    | `none`          | Resting look of the interaction state of the selected tab: hovered, focused or pressed; none = no state layer. It only changes the drawing and does not go into the code. The type has no disabled state (no enabled): the state always draws. With no selected tab, nothing changes. |
| `selectedTabIndex` | selectedTabIndex | number | no       |                                                                                            |                 | Index of the currently selected tab.                                                                                                                                                                                                                                                  |
| `containerColor`   | containerColor   | enum   | no       | a theme color role                                                                         |                 | Color used as the background of the tab row. Use `Color.Transparent` for no color.                                                                                                                                                                                                    |
| `contentColor`     | contentColor     | enum   | no       | a theme color role                                                                         |                 | Preferred color for the content inside the tab row. Empty = the Material 3 default (the content color matching `containerColor`).                                                                                                                                                     |
| `edgePadding`      | edgePadding      | number | no       |                                                                                            |                 | Space, in dp, between the start and end edges of the scrollable tab row and the tabs inside it. It tells the user the row can be scrolled, unlike `TabRow`.                                                                                                                           |
| `minTabWidth`      | minTabWidth      | number | no       |                                                                                            |                 | Minimum width of a `Tab` in this tab row, in dp, regardless of the content size.                                                                                                                                                                                                      |

## Slots

- `tabs` (Tabs): The tabs (the `tabs` lambda of the tab rows). Accepts `tab`, `leading-icon-tab`.

## Compose

- Symbol: `androidx.compose.material3.PrimaryTabRow`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/TabRow.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
PrimaryTabRow(selectedTabIndex = 0) {    // SecondaryTabRow, PrimaryScrollableTabRow
    Tab(selected = true, onClick = { /* screen logic */ }, text = { Text("Home") }) // one child, one call
}
```

Notes from `code` (what the tool hands to the agent):

> The tabs are the child markings (`tab` or `leading-icon-tab`), each one written inside `PrimaryTabRow(selectedTabIndex = <selectedTabIndex, or the position of the tab with selected = true>) { … }` as its own call (`composable` chooses the row). `TabRow` and `ScrollableTabRow` are `@Deprecated` (replaced by the four rows): do not use them. The four rows are stable, with no opt-in. The fixed row splits the width equally; the scrollable ones (`edgePadding` 52, `minTabWidth` 90, `scrollState`) give each tab the width of its content. Width and position come from the `Modifier` (the row has no size of its own; it usually goes under the `TopAppBar` or above the page content).

## Examples

- **Primary**: composable=PrimaryTabRow
- **Secondary**: composable=SecondaryTabRow
- **Scrollable primary**: composable=PrimaryScrollableTabRow
- **Hovered**: composable=PrimaryTabRow, interaction=hovered
- **Focused**: composable=PrimaryTabRow, interaction=focused
- **Pressed**: composable=PrimaryTabRow, interaction=pressed

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or opacity is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Tab.kt` (lines 90 to 123: `Tab` with text and icon, the style `PrimaryNavigationTabTokens.LabelTextFont`; 154 to 196: `LeadingIconTab`, height `SmallTabHeight`, `padding(horizontal = 16)` and the 8 space; 229 to 262: the base `Tab`, which takes the row width; 270 to 293: `TabTransition` and the content color; 301 to 364: `TabBaselineLayout`, the height 48 or 72; 367 to 417: `placeTextOrIcon` and `placeTextAndIcon`; 420 to 438: `SmallTabHeight` 48, `LargeTabHeight` 72, `HorizontalTextPadding` 16, `SingleLineTextBaselineWithIcon` 14, `IconDistanceFromBaseline` 20.sp and `TextDistanceFromLeadingIcon` 8).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/TabRow.kt` (lines 150 to 165: `PrimaryTabRow`, indicator with `matchContentSize = true`; 201 to 216: `SecondaryTabRow`, indicator with `matchContentSize = false`; 253 to 282 and 324 to 350: the scrollable rows; 392 to 505: `TabRowImpl`, `tabWidth = tabRowWidth / tabCount` (447) and the indicator of at least 24 (459 to 461); 511 to 650: `ScrollableTabRowImpl`, the tab of `maxOf(minTabWidth, width)` (605) and the indicator centered on the tab (637); 682 to 745: `TabIndicatorOffsetNode`; 976 to 1090: `TabRowDefaults` with `ScrollableTabRowMinTabWidth` 90 (981), `ScrollableTabRowEdgeStartPadding` 52 (987), the container and content colors (998 to 1018), `PrimaryIndicator` (1054) and `SecondaryIndicator` (1078)).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Divider.kt` (lines 49 to 61: `HorizontalDivider`, a line of `DividerDefaults.Thickness`; 113 to 116: `DividerDefaults`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/PrimaryNavigationTabTokens.kt` (lines 25 to 51: 3 indicator in `Primary`, `RoundedCornerShape(3)`, `Surface` container of 48, 24 icon, active `Primary` and inactive `OnSurfaceVariant` colors, `LabelTextFont` `TitleSmall`) and `SecondaryNavigationTabTokens.kt` (lines 24 to 42: active `OnSurface`, inactive `OnSurfaceVariant`, `ContainerHeight` 48).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/DividerTokens.kt` (lines 23 to 26: `Color` `OutlineVariant`, `Thickness` 1) and `TypographyTokens.kt` (`TitleSmall`: 14, line 20, weight 500, spacing 0.1).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/PrimaryNavigationTabTokens.kt` and `tokens/SecondaryNavigationTabTokens.kt` (lines 33 to 50 and 32 to 42: `Active*`/`Inactive*` `Hover`, `Focus` and `Pressed` of the icon and the label; only `Primary` names `Active*`, and all repeat the normal state color) and `Tab.kt` (lines 166 to 169: `ripple(bounded = true, color = selectedContentColor)`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: `HoverStateLayerOpacity`, `FocusStateLayerOpacity`, `PressedStateLayerOpacity`; `DraggedStateLayerOpacity` 0.16 is the `state-dragged`).

**How the drawing follows Compose**

- The row hugs the height of its tabs (at least 48) over the `surface` background (`containerColor` replaces it), with the 1 divider in `outline-variant` at the bottom; every tab is stretched to the tallest one, as in `TabRowImpl`.
- Fixed rows split the width equally, as `tabRowWidth / tabCount` (`TabRow.kt` line 447).
- Scrollable rows scroll (`Modifier.horizontalScroll(…).clipToBounds()`, lines 570 to 606): they are inset `edgePadding` (empty: 52) on both sides and give each tab the width of its content, at least `minTabWidth` (empty: 90), even past the box, where they are clipped.
- The row offers to its tabs the indicator (`primary` or `secondary`), the content color (`primary` on primary rows, `on-surface` on secondary ones, or `contentColor`), `selectedTabIndex` and `interaction`. Every tab, selected or not, takes the content color, as `Tab` does without `unselectedContentColor`.
- `selectedTabIndex` (0 is the first tab) chooses the selected tab whatever the `selected` field of the tabs says; empty follows the fields.

**Interaction state (`interaction` field)**

The field chooses the resting appearance of a state; it does not go into the `code` or the `variants`. The options are `none` and the three states that the tab tokens name: `hovered`, `focused` and `pressed` (there is no `Dragged*`). **This type has no `enabled`**, so there is no disabled state that wins: the state is always drawn.

- **State layer:** the `state` node is a `rect` the size of the tab (the whole tab, the `ripple(bounded = true)` of the `Tab`), behind the content, in the ripple color: `selectedContentColor`, which in the drawing is the row content color (`primary` on the primary rows, `on-surface` on the secondary ones). The opacity comes from the `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10) tokens. The tab tokens **do not name** the layer or the opacity: it is the resting `Tab` ripple.
- **Content colors:** `ActiveHover*`, `ActiveFocus*` and `ActivePressed*` (icon and label) repeat `primary`, and the `Inactive*` ones `on-surface`: they are the usual colors, so the icon and label do not change.
- **Tab of the state:** the row provides its `interaction` to the tabs and it applies to the selected one (decision 6 of the stage); with no selected tab nothing changes. Compose draws the state on the tab that the mouse, focus or touch reaches.

**What still differs from Compose**

- There is no scroll position (`scrollState`), no animated indicator and no shift that centers the selected tab: in the scrollable rows, the clip only hides what goes past the width.
- No `badge` over the icon and no free-content `Tab`.
- The interaction states are still frames: no animated ripple and no focus ring.

## Accessibility

The row has no role of its own; each tab has its own role `tab` (see `docs/tab.md`).
