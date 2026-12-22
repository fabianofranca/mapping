# Segmented button row

Row of two to five segments to choose one option (single selection) or several (multiple selection). Each segment is a `segmented-button-item` child marking.

Annotation type: `segmented-button` (Components layer). Each segment is a child marking (`segmented-button-item`).

## Fields

| Key           | Label       | Type   | Required | Options                                                           | Default                          | Description                                                                                                                                                                                                           |
| ------------- | ----------- | ------ | -------- | ----------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `composable`  | composable  | enum   | no       | `SingleChoiceSegmentedButtonRow`, `MultiChoiceSegmentedButtonRow` | `SingleChoiceSegmentedButtonRow` | The composable: SingleChoiceSegmentedButtonRow checks one segment; MultiChoiceSegmentedButtonRow accepts several.                                                                                                     |
| `interaction` | interaction | enum   | no       | `none`, `hovered`, `focused`, `pressed`                           | `none`                           | Resting look of the interaction state: hovered, focused or pressed; none = no state layer. It only changes the drawing and does not go into the code. Applies to the selected segments; a disabled one draws nothing. |
| `space`       | space       | number | no       |                                                                   |                                  | Amount of overlap between the buttons, in dp; empty = 1, the border width used on the items.                                                                                                                          |

## Slots

- `content` (Segments): The segments (the `content` lambda of the row). Accepts `segmented-button-item`.

## Compose

- Symbol: `androidx.compose.material3.SingleChoiceSegmentedButtonRow`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/SegmentedButton.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
SingleChoiceSegmentedButtonRow {    // selection multi: MultiChoiceSegmentedButtonRow
    SegmentedButton(…) // one child, one call
}
```

Notes from `code` (what the tool hands to the agent):

> The segments are the child markings (`segmented-button-item`, two to five): they are written inside `SingleChoiceSegmentedButtonRow { … }`, each one as its own call. No type requires an opt-in.

Case `MultiChoiceSegmentedButtonRow` (`androidx.compose.material3.MultiChoiceSegmentedButtonRow`):

> The segments are the child markings (`segmented-button-item`): they are written inside `MultiChoiceSegmentedButtonRow { … }`, each one as its own call.

## Examples

- **Single selection**: composable=SingleChoiceSegmentedButtonRow
- **Multiple selection**: composable=MultiChoiceSegmentedButtonRow
- **Hovered**: composable=SingleChoiceSegmentedButtonRow, interaction=hovered
- **Focused**: composable=MultiChoiceSegmentedButtonRow, interaction=focused
- **Pressed**: composable=SingleChoiceSegmentedButtonRow, interaction=pressed

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or radius is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/SegmentedButton.kt` (lines 130 to 170 and 210 to 250: the `SegmentedButton` with `weight(1f)`, `defaultMinSize` of `ButtonDefaults.MinWidth` and `MinHeight` and the `Surface` with the `border`; 328 to 347 and 364 to 381: the rows, with `Arrangement.spacedBy(-space)` that overlaps the segments by 1 (the border) and a minimum height of `ContainerHeight`; 383 to 462: `SegmentedButtonContent`, with the 18 icon, `IconSpacing` 8 and the centered group; 541 to 567: the default colors (selected `SelectedContainerColor`, border `OutlineColor`, disabled with `DisabledLabelTextOpacity` and `DisabledOutlineOpacity`); 582 to 611: `BorderWidth`, `itemShape` (full shape only at the ends), `IconSize` and `ContentPadding`; 614 to 622: the `ActiveIcon` is the `Icons.Filled.Check`; 841: `IconSpacing`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/OutlinedSegmentedButtonTokens.kt` (lines 25 to 54: `ContainerHeight` 40, `OutlineWidth` 1, `Shape` `CornerFull`, `LabelTextFont` `LabelLarge`, `IconSize` 18, and the selected and unselected roles).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Button.kt` (lines 479 to 543: `TextButtonContentPadding` 12 and 8, `MinWidth` 58 and `MinHeight` 40).

**How the drawing follows Compose**

- The row is 48 high (touch target) with the segments, 40 high, centered, at least 58 each; the segments split the row width equally.
- Consecutive segments overlap by `space` (empty = 1, the border width), `Arrangement.spacedBy(-space)`.
- The row provides its `interaction` to the segments.

**What still differs from Compose**

- No animated transition of the check or of the label shift.
- The `composable` does not change the drawing (both rows use the same check); it only changes the row symbol, and `selected` against `checked` in the segment call.

## Accessibility

The row has no role of its own; each segment has role `radio` (see `docs/segmented-button-item.md`).
