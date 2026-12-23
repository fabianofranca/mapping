# Icon toggle button

An icon button that toggles on and off (favorite, pin, mute). Standard, filled, tonal or outlined, checked or unchecked.

Annotation type: `icon-toggle-button` (Components layer).

## Fields

| Key                      | Label                  | Type   | Required | Options                                                                                                 | Default            | Description                                                                                                                                                                                                    |
| ------------------------ | ---------------------- | ------ | -------- | ------------------------------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content`                | content                | icon   | yes      | name of an icon of the set (`home`, `search`, `person`…)                                                | `favorite`         | Icon of the button.                                                                                                                                                                                            |
| `contentDescription`     | contentDescription     | string | no       |                                                                                                         |                    | Accessibility text of the button (goes in the Icon's `contentDescription`). Empty = no name for screen readers.                                                                                                |
| `composable`             | composable             | enum   | no       | `IconToggleButton`, `FilledIconToggleButton`, `FilledTonalIconToggleButton`, `OutlinedIconToggleButton` | `IconToggleButton` | The composable that draws it: IconToggleButton (standard), FilledIconToggleButton, FilledTonalIconToggleButton or OutlinedIconToggleButton (OutlinedIconToggleButton).                                         |
| `checked`                | checked                | enum   | no       | `true`, `false`                                                                                         | `false`            | true turns the button on (the style's selection color).                                                                                                                                                        |
| `enabled`                | enabled                | enum   | no       | `true`, `false`                                                                                         | `true`             | false disables the button.                                                                                                                                                                                     |
| `interaction`            | interaction            | enum   | no       | `none`, `hovered`, `focused`, `pressed`                                                                 | `none`             | Resting appearance of the interaction state: hovered, focused or pressed; none = no state layer. It only changes the drawing, it does not go in the code. With enabled false nothing is drawn (disabled wins). |
| `containerColor`         | containerColor         | enum   | no       | one of the 36 color roles                                                                               |                    | Container color when enabled.                                                                                                                                                                                  |
| `contentColor`           | contentColor           | enum   | no       | one of the 36 color roles                                                                               |                    | Icon color when enabled.                                                                                                                                                                                       |
| `disabledContainerColor` | disabledContainerColor | enum   | no       | one of the 36 color roles                                                                               |                    | Container color when disabled.                                                                                                                                                                                 |
| `disabledContentColor`   | disabledContentColor   | enum   | no       | one of the 36 color roles                                                                               |                    | Icon color when disabled.                                                                                                                                                                                      |
| `checkedContainerColor`  | checkedContainerColor  | enum   | no       | one of the 36 color roles                                                                               |                    | Container color when checked.                                                                                                                                                                                  |
| `checkedContentColor`    | checkedContentColor    | enum   | no       | one of the 36 color roles                                                                               |                    | Icon color when checked.                                                                                                                                                                                       |

## Compose

- Symbol: `androidx.compose.material3.IconToggleButton`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/IconButton.kt`
- The `composable` field chooses the symbol; values without their own case use the base one.

| `composable`                  | symbol                        |
| ----------------------------- | ----------------------------- |
| `IconToggleButton` (base)     | `IconToggleButton`            |
| `FilledIconToggleButton`      | `FilledIconToggleButton`      |
| `FilledTonalIconToggleButton` | `FilledTonalIconToggleButton` |
| `OutlinedIconToggleButton`    | `OutlinedIconToggleButton`    |

How the annotation becomes the call (the values below are examples; the parameter names and expressions are those of `params` and `values` in `code`):

```kotlin
IconToggleButton( // composable FilledIconToggleButton, FilledTonalIconToggleButton or OutlinedIconToggleButton changes the symbol
    checked = checked,
    onCheckedChange = { checked = it },
    enabled = true,
) {
    Icon(Icons.Filled.Favorite, contentDescription = "Favorite")
}
```

Notes from `code` (what the tool hands to the agent):

> `onCheckedChange` connects to the screen logic and the icon goes in `content = { Icon(Icons.Filled.<content>, contentDescription = <contentDescription>) }`. It is customary to swap the icon when checked (for example `Icons.Filled.Favorite` checked and `Icons.Outlined.FavoriteBorder` unchecked): the drawing uses the same `icon` in both states. No style requires an opt-in. 1.4.0 does not ship the icons: the app adds `androidx.compose.material:material-icons-core` (or `-extended`) or uses a Material Symbol with `painterResource`.

The color fields are the `colors` argument, built by the factory of the composable (`IconButtonDefaults.iconToggleButtonColors`, `filled…`, `filledTonal…` and `outlined…`); only the filled ones are written, and with none filled the call has no `colors`.

## Examples

- **Off**: content=favorite, contentDescription=Favorite, composable=IconToggleButton, checked=false
- **Filled on**: content=favorite, contentDescription=Favorite, composable=FilledIconToggleButton, checked=true
- **Outlined on**: content=notifications, contentDescription=Notifications, composable=OutlinedIconToggleButton, checked=true
- **Hovered**: content=favorite, contentDescription=Favorite, composable=FilledIconToggleButton, checked=true, interaction=hovered
- **Focused**: content=notifications, contentDescription=Notifications, composable=OutlinedIconToggleButton, checked=false, interaction=focused
- **Pressed**: content=favorite, contentDescription=Favorite, composable=FilledTonalIconToggleButton, checked=true, interaction=pressed

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or radius is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/IconButton.kt` (lines 316 to 350: `IconToggleButtonImpl`, the same `Box` of `smallContainerSize()` as the `IconButton`, with `containerColor(enabled, checked)`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/IconButtonDefaults.kt` (lines 215 to 232: colors of the `IconToggleButton`; 380 to 400: filled; 486 to 504: tonal; 687 to 708: outlined; 787 to 793: the outlined border disappears when checked; 849 to 880: `CornerFull` shape and `smallContainerSize` 40 by 40).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/SmallIconButtonTokens.kt` (`ContainerHeight` 40, `IconSize` 24, `OutlinedOutlineWidth` 1), `tokens/IconButtonTokens.kt`, `FilledIconButtonTokens.kt`, `FilledTonalIconButtonTokens.kt` and `OutlinedIconButtonTokens.kt` (checked and unchecked roles and disabled opacities).

**How the drawing follows Compose**

- A 40 by 40 container in the `corner-full` shape and a 24 icon centered, drawn by the `icon` node.
- Standard: no background; icon `on-surface` unchecked and `primary` checked.
- Filled: unchecked `surface-container` with an `on-surface-variant` icon; checked `primary` with `on-primary`.
- Tonal: unchecked `secondary-container` with `on-secondary-container`; checked `secondary` with `on-secondary`.
- Outlined: unchecked no background, `on-surface` icon and 1 outline in `on-surface`; checked `inverse-surface` with `inverse-on-surface` and **no outline** (`outlinedIconToggleButtonBorder` returns `null` when checked).
- Disabled: filled and tonal become `on-surface` at 0.1 on the container (checked or not); the icon and the outline go to 0.38 (`state-disabled-content`) over `on-surface`. In the disabled outlined the container is transparent also when checked, as in `defaultOutlinedIconToggleButtonColors`.
- **Fields that change the drawing (an empty field draws exactly what the icon toggle button drew before):**
  - `shape` (`none`, `extraSmall`, `small`, `medium`, `large`, `extraLarge`) sets the corner radius (tokens `corner-none` to `corner-extra-large`) of the `container`, the `outline` and the `state` layer; empty is `corner-full`.
  - `borderWidth` (dp) is the border width of the **outlined** composable (`BorderStroke(width, color)` of `OutlinedIconButton`); empty is 1. `borderColor` (a role, no `custom`) is that border's color; empty is `on-surface`. Both change only the outline node, which only the outlined style draws (unchecked only: checked outlined has no outline); the disabled outline keeps its `state-disabled-content` opacity.

**Interaction state (`interaction` field)**

The field chooses the resting appearance of a state, as `enabled` chooses the disabled one; it does not go in the `code` or in the `variants`. The options are `none` and the states that the commit's `*IconButtonTokens.kt` define, split into checked (`Selected*`) and unchecked (`Unselected*`): `hovered`, `focused` and `pressed`; there is no `Dragged*` in the tokens, so there is no `dragged`.

- **State layer:** the `state` node is a `rect` in the button's shape (`corner-full`), between the outline and the icon, with the content color that the tokens give to the style and to the selection (`Selected{Hovered,Focused,Pressed}Color` and `Unselected{Hovered,Focused,Pressed}Color`): standard, checked `primary` and unchecked `on-surface-variant` (`IconButtonTokens.kt`, lines 28, 29, 31 and 32, 33, 35); filled, checked `on-primary` and unchecked `on-surface-variant` (`FilledIconButtonTokens.kt`, lines 32, 33, 35 and 37, 38, 40); tonal, checked `on-secondary` and unchecked `on-secondary-container` (`FilledTonalIconButtonTokens.kt`, lines 32, 33, 35 and 37, 38, 40); outlined, checked `inverse-on-surface` and unchecked `on-surface-variant` (`OutlinedIconButtonTokens.kt`, lines 33, 34, 36 and 38, 39, 42). The `opacity` comes from the tokens `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10), which mirror `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: `HoverStateLayerOpacity`, `FocusStateLayerOpacity`, `PressedStateLayerOpacity`; `DraggedStateLayerOpacity` 0.16 is the `state-dragged`).
- **Elevation and outline:** the icon button tokens do not change the elevation or the outline color between states (the unchecked outlined outline is `OutlineVariant` in all three, `OutlinedIconButtonTokens.kt`, line 41, and disappears when checked); only the layer appears.
- **Disabled wins:** with `enabled` `false` the `state` node is invisible, so the drawing is the disabled one, whatever the `interaction`.

**Colors** (`IconButtonDefaults.kt`): `containerColor` paints the container (also on the standard and outlined styles), `contentColor` the icon and the state layer, and `disabledContainerColor` and `disabledContentColor` replace the disabled ones without the disabled opacity; on the standard and outlined styles the disabled icon follows `contentColor` at 0.38. The checked colors apply only when `checked` is `true`; unchecked, `containerColor` and `contentColor` apply. The filled toggle keeps its token content color unchecked; the tonal one takes `contentColorFor` of the container, and the filled, tonal and outlined ones do the same for `checkedContainerColor` when checked. The outlined border keeps `borderColor` (empty is `on-surface`).

**What still differs from Compose**

- No animated ripple and no transition between states or animation of the color swap (the drawing is a still frame). Compose defines no focus ring for this type at the pinned commit (none of its `*Tokens.kt` has `FocusIndicatorColor`): none is drawn.
- The state layer of unchecked standard and outlined uses `on-surface-variant`, the color the tokens give to the state; the resting icon and outline stay in `on-surface`, so the layer does not have the same color as the icon in these two cases.
- The content of unchecked `IconToggleButton` and unchecked `OutlinedIconToggleButton` is the `LocalContentColor` (`IconButtonDefaults.kt`, lines 166 and 638): the drawing reads the inherited content color (`on-surface` with no parent) when the button is enabled. When checked, `FilledIconToggleButton` and `FilledTonalIconToggleButton` have their own content; the disabled one follows `on-surface`: these do not inherit.
- The disabled 0.1 on the container is literal in the component (the `state-disabled-container` token is 0.12).
- Compose draws the same `shape` checked and unchecked: `IconToggleButtonImpl` (`IconButton.kt` lines 316 to 350) takes a single `shape`, and nothing reads the `SelectedContainerShape*` tokens (`SmallIconButtonTokens.kt` lines 34 and 35) at the pinned commit. `IconToggleButton` has no container width parameter, so the `Narrow` and `Wide` widths have no field.

**Accessibility** (stage #1081; the unit is the dp, 1 dp = 1 component unit): the type has `accessibility.role` `checkbox` and reads the accessible name from the `contentDescription` field. It declares `touchTarget` `expanded` (48 × 48, inherited from the root): Compose enlarges the touch area to the minimum with `minimumInteractiveComponentSize`, `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/IconButton.kt` (line 327); the role is `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/IconButton.kt` (line 335: `Role.Checkbox`), so the toggle is a `checkbox`, not a `switch`. The overlap of the expanded touch areas between neighbors is audited (`touch-target-overlap`).
