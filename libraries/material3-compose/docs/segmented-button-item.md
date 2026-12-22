# SegmentedButton

One segment of a segmented button row: the label, or an icon, and the check when selected.

Annotation type: `segmented-button-item` (Components layer). Child of `segmented-button`.

## Fields

| Key                      | Label                  | Type   | Required | Options                    | Default | Description                                                                                                                                                           |
| ------------------------ | ---------------------- | ------ | -------- | -------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                  | label                  | string | no       | free text                  |         | Text of the segment.                                                                                                                                                  |
| `icon`                   | icon                   | icon   | no       | name of an icon of the set |         | Icon of the unchecked segment; when checked, the segment shows the check. Empty = text only (and the check when checked).                                             |
| `iconContentDescription` | iconContentDescription | string | no       | free text                  |         | Accessible description of the icon, for an item with no text (icon only); with `label` filled, the text already names the item. Empty with no label = a pending item. |
| `selected`               | selected               | enum   | no       | `true`, `false`            | `false` | true checks the segment. In single selection, only one.                                                                                                               |
| `enabled`                | enabled                | enum   | no       | `true`, `false`            | `true`  | false disables the segment.                                                                                                                                           |

## Compose

- Symbol: `androidx.compose.material3.SegmentedButton`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/SegmentedButton.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
SegmentedButton(
    selected = true,    // in MultiChoiceSegmentedButtonRow: checked = true, onCheckedChange = { }
    onClick = { /* screen logic */ },
    shape = SegmentedButtonDefaults.itemShape(index = 0, count = 3),
    enabled = true,
    icon = { SegmentedButtonDefaults.Icon(active = true) },
    label = { Text("Day") },
)
```

Notes from `code` (what the tool hands to the agent):

> Written inside the row's lambda: `SegmentedButton(selected = <selected>, onClick = { /* screen logic */ }, shape = SegmentedButtonDefaults.itemShape(index = <position.index>, count = <position.count>), enabled = <enabled>, icon = { SegmentedButtonDefaults.Icon(active = <selected>) }, label = { Text(<label>) })`; `index` and `count` are the `position` of the marking in the hints. In a `MultiChoiceSegmentedButtonRow` the same value is `checked` and the callback `onCheckedChange`, in place of `selected` and `onClick`. With `icon` filled, pass `inactiveContent = { Icon(Icons.Filled.<icon>, contentDescription = <iconContentDescription>, Modifier.size(SegmentedButtonDefaults.IconSize)) }` to `SegmentedButtonDefaults.Icon`. `SegmentedButton` is an extension function of the row scope: import `androidx.compose.material3.SegmentedButton`. Since material3 1.4.0 icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`. The icon fields hold the set's snake_case name: write it in PascalCase after `Icons.Filled.` (`shopping_cart` becomes `ShoppingCart`; `Icons.AutoMirrored.Filled.` for the names that mirror, see `docs/conventions.md`, "Icons").

## Examples

- **Selected**: label=Day, selected=true
- **Unselected**: label=Week, selected=false
- **Icon only**: icon=home, iconContentDescription=Home, selected=false
- **Disabled**: label=Month, enabled=false

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or opacity is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/SegmentedButton.kt` (lines 130 to 170 and 210 to 250: the `SegmentedButton` with `weight(1f)`, `defaultMinSize` of `ButtonDefaults.MinWidth` and `MinHeight` and the `Surface` with the `border`; 328 to 347 and 364 to 381: the rows, with `Arrangement.spacedBy(-space)` that overlaps the segments by 1 (the border) and a minimum height of `ContainerHeight`; 383 to 462: `SegmentedButtonContent`, with the 18 icon, `IconSpacing` 8 and the centered group; 541 to 567: the default colors (selected `SelectedContainerColor`, border `OutlineColor`, disabled with `DisabledLabelTextOpacity` and `DisabledOutlineOpacity`); 582 to 611: `BorderWidth`, `itemShape` (full shape only at the ends), `IconSize` and `ContentPadding`; 614 to 622: the `ActiveIcon` is the `Icons.Filled.Check`; 841: `IconSpacing`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/OutlinedSegmentedButtonTokens.kt` (lines 25 to 54: `ContainerHeight` 40, `OutlineWidth` 1, `Shape` `CornerFull`, `LabelTextFont` `LabelLarge`, `IconSize` 18, and the selected and unselected roles).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Button.kt` (lines 479 to 543: `TextButtonContentPadding` 12 and 8, `MinWidth` 58 and `MinHeight` 40).

**How the drawing follows Compose**

- 40 high, with an outline of 1 in `outline`. The shape follows `SegmentedButtonDefaults.itemShape(index, count)`: the first segment of the row has the start corners full, the last one the end corners, the middle ones are square.
- Selected: `secondary-container` background, check and label in `on-secondary-container`; the check replaces the icon. Unselected: no background, `on-surface`.
- The icon (18) and the label (`label-large`) are 8 apart and centered, with 12 on the sides. Without an icon and unselected the segment keeps the room of the check (side padding 25), so the width is the same selected or not.
- Disabled: outline at `state-disabled-container`, label and icon in `on-surface` at `state-disabled-content`.

**Interaction state (the `interaction` value of the row)**

- **State layer:** the `state` node is a `rect` the size of the segment, between the background and the content, with the content color of the selected segment, `on-secondary-container` (`SelectedHoverLabelTextColor`, `SelectedFocusLabelTextColor`, `SelectedPressedLabelTextColor` and the `Selected*IconColor`, lines 36 to 42 of `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/OutlinedSegmentedButtonTokens.kt`) and `opacity` from the `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10) tokens, which mirror `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25). The ends of the row stay rounded because the root clips.
- **Which segment:** the layer lands on the selected segment; in multiple selection, on each selected one.
- **Content color:** the label and the icon of the segment keep their resting color in every state (the tokens repeat `on-secondary-container` when selected and `on-surface` when unselected). Elevation and outline do not change with the state in the segmented button tokens.
- **Disabled wins:** with `enabled` `false` on the segment the `state` node is invisible, so the drawing is the disabled one, whatever the `interaction`.

**What still differs from Compose**

- The label stays on one line with an ellipsis in a segment narrower than its content; Compose's `Text` wraps and the segment grows taller.
- The corners follow the physical order of the siblings; the drawing does not mirror them in `rtl`.
- The interaction states are still frames: no animated ripple and no focus ring (the tokens define none).

## Accessibility

The segment has role `radio` (`Role.RadioButton` of the single-choice item) and is named by its `label` and, when it is icon only, its `iconContentDescription`.
