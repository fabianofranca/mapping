# Navigation rail

Side navigation bar for wide screens. The narrow rail (`NavigationRail`), the wide rail (`WideNavigationRail`) and the modal wide rail (`ModalWideNavigationRail`) take one destination per child marking: `navigation-rail-item` in the narrow rail, `wide-navigation-rail-item` in the other two.

Annotation type: `navigation-rail` (Components layer).

## Fields

| Key                        | Label                    | Type   | Required | Options                                                           | Default          | Description                                                                                                                                                                                                                                                                                           |
| -------------------------- | ------------------------ | ------ | -------- | ----------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `composable`               | composable               | enum   | no       | `NavigationRail`, `WideNavigationRail`, `ModalWideNavigationRail` | `NavigationRail` | The composable: NavigationRail (80 wide), WideNavigationRail (collapsed or expanded) or ModalWideNavigationRail (which expands over the screen).                                                                                                                                                      |
| `initialValue`             | initialValue             | enum   | no       | `Collapsed`, `Expanded`                                           | `Expanded`       | Only for WideNavigationRail and ModalWideNavigationRail: Expanded shows the icon beside the label; Collapsed, the icon above (rememberWideNavigationRailState). The wide items read it.                                                                                                               |
| `interaction`              | interaction              | enum   | no       | `none`, `hovered`, `focused`, `pressed`                           | `none`           | Resting look of the interaction state of the selected destination: hovered, focused or pressed; none = no state layer. It only changes the drawing, it does not go into the code. The type has no disabled state (no enabled): the state always draws. With no selected destination, nothing changes. |
| `containerColor`           | containerColor           | enum   | no       | one of the 36 color roles                                         |                  | Color used as the background of the navigation rail. Use `Color.Transparent` for no color.                                                                                                                                                                                                            |
| `contentColor`             | contentColor             | enum   | no       | one of the 36 color roles                                         |                  | Preferred color for the content inside the navigation rail. Empty = the Material 3 default (the content color matching `containerColor`).                                                                                                                                                             |
| `colorsContainerColor`     | colorsContainerColor     | enum   | no       | one of the 36 color roles                                         |                  | Color used as the background of a non-modal wide navigation rail.                                                                                                                                                                                                                                     |
| `colorsContainerColor2`    | colorsContainerColor2    | enum   | no       | one of the 36 color roles                                         |                  | Color used as the background of a non-modal wide navigation rail, the collapsed modal one (see Fidelity).                                                                                                                                                                                             |
| `modalContainerColor`      | modalContainerColor      | enum   | no       | one of the 36 color roles                                         |                  | Color used as the background of a modal wide navigation rail.                                                                                                                                                                                                                                         |
| `modalScrimColor`          | modalScrimColor          | enum   | no       | one of the 36 color roles                                         |                  | Color of the overlay (scrim) over the background content of a modal wide navigation rail.                                                                                                                                                                                                             |
| `modalContentColor`        | modalContentColor        | enum   | no       | one of the 36 color roles                                         |                  | Preferred color for the content inside a modal wide navigation rail. Empty = the Material 3 default (the content color of the modal container).                                                                                                                                                       |
| `shape`                    | shape                    | enum   | no       | `none`, `extraSmall`, `small`, `medium`, `large`, `extraLarge`    |                  | Defines the shape of the wide navigation rail container.                                                                                                                                                                                                                                              |
| `collapsedShape`           | collapsedShape           | enum   | no       | `none`, `extraSmall`, `small`, `medium`, `large`, `extraLarge`    |                  | Shape of the wide navigation rail container when it is collapsed.                                                                                                                                                                                                                                     |
| `expandedShape`            | expandedShape            | enum   | no       | `none`, `extraSmall`, `small`, `medium`, `large`, `extraLarge`    |                  | Shape of the wide navigation rail container when it is expanded.                                                                                                                                                                                                                                      |
| `hideOnCollapse`           | hideOnCollapse           | enum   | no       | `true`, `false`                                                   | `false`          | Defines whether the wide rail slides off the screen and is hidden when collapsed, or stays on screen as a collapsed wide rail (default).                                                                                                                                                              |
| `expandedHeaderTopPadding` | expandedHeaderTopPadding | number | no       | dp                                                                | `0`              | Spacing applied to the top of the rail, in dp. It is usually needed to align the content between the collapse and the expand animations.                                                                                                                                                              |
| `arrangement`              | arrangement              | enum   | no       | `Top`, `Center`, `Bottom`                                         |                  | Vertical arrangement of the destinations of the wide rails; empty is Top.                                                                                                                                                                                                                             |

## Slots

| Id        | Name  | Accepts                                             | Description                                                             |
| --------- | ----- | --------------------------------------------------- | ----------------------------------------------------------------------- |
| `content` | Items | `navigation-rail-item`, `wide-navigation-rail-item` | The destinations, the `content` lambda of the rail, from top to bottom. |

The slot provides `interaction` and `railExpanded` (1 when the rail is wide and expanded, from `initialValue`) to its destinations.

## Compose

- Symbol: `androidx.compose.material3.NavigationRail`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationRail.kt`
- The `composable` field chooses the symbol; values without a case of their own use the base one.

| `composable`              | symbol                                                     |
| ------------------------- | ---------------------------------------------------------- |
| `NavigationRail` (base)   | `NavigationRail` (items `NavigationRailItem`)              |
| `WideNavigationRail`      | `WideNavigationRail` (items `WideNavigationRailItem`)      |
| `ModalWideNavigationRail` | `ModalWideNavigationRail` (items `WideNavigationRailItem`) |

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
// NavigationRail
NavigationRail {
    // one NavigationRailItem per navigation-rail-item child marking
    NavigationRailItem(
        selected = true,
        onClick = { /* screen logic */ },
        icon = { Icon(Icons.Filled.Home, contentDescription = null) },
        label = { Text("Home") },
        alwaysShowLabel = true,
    )
}

// WideNavigationRail (ModalWideNavigationRail takes the same parameters)
val state = rememberWideNavigationRailState(initialValue = WideNavigationRailValue.Expanded)
WideNavigationRail(state = state) {
    // one WideNavigationRailItem per wide-navigation-rail-item child marking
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

> Stable, no opt-in. The destinations are the child markings (`navigation-rail-item` in `NavigationRail { … }`, `wide-navigation-rail-item` in the wide rails), each one as its own call. The rail's `header = { … }` slot (a FAB or the menu button) is not a field: pass `header` in the code. The minimum width is 80 dp, coming from the composable; the height fills the screen (`fillMaxHeight`). The Scaffold has no slot for the rail: it goes in a `Row` before the content, inside `content = { innerPadding -> Row(Modifier.padding(innerPadding)) { rail; Box(Modifier.weight(1f)) { … } } }`.

Variant `WideNavigationRail`: `WideNavigationRail(state = rememberWideNavigationRailState(initialValue = <initialValue>)) { … }`; the composable reads the same `state`. The `ModalWideNavigationRail` variant takes the same state: collapsed, it stays in place; expanded, it opens over the screen with a scrim, and `hideOnCollapse = true` makes it leave the screen when it collapses. The collapsed rail is 96 dp wide and the expanded one from 220 to 360 dp, coming from the composable.

## Examples

- **Narrow rail**: composable=NavigationRail
- **Expanded wide**: composable=WideNavigationRail, initialValue=Expanded
- **Collapsed wide**: composable=WideNavigationRail, initialValue=Collapsed
- **Expanded modal**: composable=ModalWideNavigationRail, initialValue=Expanded

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization's tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx tokens files; no color, font or opacity is left literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationRail.kt` (lines 112 to 123: `contentColor`; 146 to 168: `DefaultNavigationRailOverride`, the `Surface` with a `Column` of `widthIn(min = 80)` and `padding(vertical = 4)`; 327 to 332: `containerColor`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/WideNavigationRail.kt` (lines 209 to 415: `WideNavigationRailLayout`; 230 to 252: the minimum width 96 or 220 and the minimum item height; 264: the top of 44; 317 to 336: the measuring of the items (`fitPrioritizingWidth`) and the rail width by the widest item plus 20; 788 to 814: `WideNavigationRailDefaults`, the shapes; 855 to 860: `containerColor` and `modalContainerColor`; 993 to 1000: the `Surface` of the expanded modal rail; 1135 to 1157: `ItemHorizontalPadding` 20, `WNRVerticalPadding` 44, `CollapsedRailWidth`, `ExpandedRailMinWidth` 220, `ExpandedRailMaxWidth` 360).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/`: `NavigationRailCollapsedTokens.kt` (24 to 31: width 96, 80 narrow, `TopSpace` 44, `ItemVerticalSpace` 4, color surface), `NavigationRailExpandedTokens.kt` (24 to 32: width 220 to 360, `ModalContainerShape` CornerLarge, `ModalContainerColor` surface container) and `NavigationRailColorTokens.kt` (24 to 31: icon `on-secondary-container`, indicator `secondary-container`, label `secondary` or `on-surface-variant`).

**How the drawing follows Compose**

- Narrow rail (`composable: NavigationRail`): a sheet of 80 in `surface`, with 4 of vertical padding; the destinations are stacked with the item sizes of `navigation-rail-item`.
- Collapsed wide: a sheet of 96 in `surface`, 44 at the top, with the destinations of `wide-navigation-rail-item` centered in the width.
- Expanded wide: a width of at least 220 and at most 360, which grows with the widest destination plus 20 (`hug` with `minWidth` and `maxWidth`).
- Expanded modal: `surface-container` with all four corners of 16 (`corner-large`); collapsed, the same as the collapsed wide.
- **Fields that change the drawing (an empty field draws exactly what the rail drew before):**
  - Container color, by variant and state, as the rails paint it: `containerColor` on the narrow rail; `colorsContainerColor` on the `WideNavigationRail`, collapsed or expanded; on the `ModalWideNavigationRail` rail, `colorsContainerColor2` while collapsed and `modalContainerColor` while expanded. A role of the 36 draws its token, in light and dark; empty is `surface` (`surface-container` on the expanded modal). A field of another variant or state does not apply.
  - Shape (tokens `corner-none` to `corner-extra-large`) sets the sheet's corners: `shape` on the `WideNavigationRail` (collapsed and expanded), `collapsedShape` and `expandedShape` on the `ModalWideNavigationRail` rail, by its state. Empty is 0 (`corner-large` on the expanded modal); the narrow rail has no shape.
  - `hideOnCollapse` `true` on a `ModalWideNavigationRail` rail whose `initialValue` is `Collapsed` draws nothing: the rail slides off the screen when collapsed. `false`, empty, the expanded modal and the other styles stay on screen.
  - `expandedHeaderTopPadding` (dp) adds that space above the destinations of the expanded `ModalWideNavigationRail` rail, after the 44 of the top (the top padding of the header slot, which is not drawn); empty is 0.
  - `contentColor`, `modalContentColor` and `modalScrimColor` do not draw: they only set the content color of the rail's slots, or the scrim, which the drawing does not have (see below). They go into the code only. The items paint their icon, label and indicator with their own colors.

**Interaction state (the `interaction` field)**

The field chooses the resting look of a state for the selected destination; it does not go into the `code` or the `variants`. The options are `none`, `hovered`, `focused` and `pressed`. The rail passes the value to its slot, and each destination draws the state layer on its selected item (see the item docs); the rail tokens **do not name** item states. **This type has no `enabled`**, so there is no disabled state that wins: the state always draws.

**What still differs from Compose**

- `arrangement` (wide rails, `WideNavigationRail.kt`): Top starts under the 44 of the top, Center centers the destinations in the whole height and Bottom ends them at the bottom.
- The scrim (mark it with the `scrim` type, over a mirror of the screen: `scrim.md`), the expand and collapse animation and the header (`header`: menu button, FAB or logo) are not part of the drawing; the `ModalWideNavigationRail` style draws only the sheet. The modal sheet has no shadow in the composable (the Level2 token is not applied), the same as the drawing.
- The narrow rail's width is `hug` with a minimum of 80 (Compose's `widthIn(min = 80)`); the collapsed wide is capped at 96 even with a wider label, like Compose's `actualMinWidth`.
- The `interaction` is a resting frame: no animated ripple or focus ring (Compose does not define `FocusIndicatorColor` for it in the pinned commit), and no `enabled`.

## Accessibility

The rail has `accessibility.role` `navigation` and no label of its own. Its destinations are the `navigation-rail-item` or `wide-navigation-rail-item` children, each one a `tab` named by its label (or by its icon description when it has no label); see those docs.
