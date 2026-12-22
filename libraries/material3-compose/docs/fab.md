# FAB

A floating action button for the screen's main action. Small, regular or large.

Annotation type: `fab` (Components layer).

## Fields

| Key                  | Label              | Type   | Required | Options                                                                          | Default                | Description                                                                                                                                                                                                                   |
| -------------------- | ------------------ | ------ | -------- | -------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content`            | content            | icon   | yes      | name of an icon of the set (`home`, `search`, `person`…)                         | `add`                  | Icon of the button.                                                                                                                                                                                                           |
| `contentDescription` | contentDescription | string | no       |                                                                                  |                        | Accessibility text of the button.                                                                                                                                                                                             |
| `composable`         | composable         | enum   | no       | `SmallFloatingActionButton`, `FloatingActionButton`, `LargeFloatingActionButton` | `FloatingActionButton` | The composable that draws it: SmallFloatingActionButton (40 dp), FloatingActionButton (56 dp) or LargeFloatingActionButton (96 dp).                                                                                           |
| `containerColor`     | containerColor     | enum   | no       | `ColorScheme` roles                                                              | `primaryContainer`     | Theme color role used for the button background.                                                                                                                                                                              |
| `interaction`        | interaction        | enum   | no       | `none`, `hovered`, `focused`, `pressed`                                          | `none`                 | Resting appearance of the interaction state: hovered, focused or pressed; none = no state layer. It only changes the drawing, it does not go in the code. The FAB has no disabled state (no enabled): the state always draws. |

## Compose

- Symbol: `androidx.compose.material3.FloatingActionButton`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/FloatingActionButton.kt`
- The `composable` field chooses the symbol; values without their own case use the base one.

| `composable`                  | symbol                      |
| ----------------------------- | --------------------------- |
| `FloatingActionButton` (base) | `FloatingActionButton`      |
| `SmallFloatingActionButton`   | `SmallFloatingActionButton` |
| `LargeFloatingActionButton`   | `LargeFloatingActionButton` |

How the annotation becomes the call (the values below are examples; the parameter names and expressions are those of `params` and `values` in `code`):

```kotlin
FloatingActionButton( // composable SmallFloatingActionButton or LargeFloatingActionButton changes the symbol
    onClick = { /* screen logic */ },
    containerColor = MaterialTheme.colorScheme.primaryContainer,
) {
    Icon(Icons.Filled.Add, contentDescription = "Add")
}
```

Notes from `code` (what the tool hands to the agent):

> The icon goes in `content = { Icon(Icons.Filled.<content>, contentDescription = <contentDescription>) }` and `onClick` connects to the screen logic. `composable` swaps the composable (Small, regular, Large). Inside a Scaffold, the FAB goes in `floatingActionButton`. Since material3 1.4.0 the icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`.

## Examples

- **Add**: content=add, contentDescription=Add, composable=FloatingActionButton
- **Small tertiary**: content=edit, contentDescription=Edit, composable=SmallFloatingActionButton, containerColor=tertiaryContainer
- **Large**: content=add, contentDescription=Add, composable=LargeFloatingActionButton
- **Hovered**: content=add, contentDescription=Add, composable=FloatingActionButton, interaction=hovered
- **Focused**: content=edit, contentDescription=Edit, composable=SmallFloatingActionButton, containerColor=tertiaryContainer, interaction=focused
- **Pressed**: content=add, contentDescription=Add, composable=LargeFloatingActionButton, interaction=pressed

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or radius is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/FloatingActionButton.kt`: the `FloatingActionButton` (lines 109 to 132: `shape`, `containerColor`, `contentColor = contentColorFor(containerColor)`, `elevation`), the common body (lines 134 to 169: a `Surface` with `shadowElevation` and a `Box` with `defaultMinSize` and centered content), the `SmallFloatingActionButton` (lines 199 to 224, minimum `FabSmallTokens`), the `LargeFloatingActionButton` (lines 254 to 280, minimum `FabLargeTokens`) and `FloatingActionButtonDefaults` (lines 507 to 555: `LargeIconSize = 36.dp` on line 510, the shapes on lines 513 to 523, `containerColor` on 530 and `elevation()` with the values of `FabPrimaryContainerTokens`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/FabBaselineTokens.kt` (56 dp, `CornerLarge`, icon 24), `FabSmallTokens.kt` (40 dp, `CornerMedium`, icon 24) and `FabLargeTokens.kt` (96 dp, `CornerExtraLarge`, icon 32).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/FabPrimaryContainerTokens.kt` (lines 21 to 31: `ContainerColor = PrimaryContainer`, `ContainerElevation = Level3`, `IconColor = OnPrimaryContainer`) and `ElevationTokens.kt` (`Level3 = 6.dp`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/ColorScheme.kt` (lines 1064 to 1092: `contentColorFor`, which matches the container role with the content color role; lines 1112 to 1115: the composable `contentColorFor`, which falls back to `LocalContentColor`).
- `ColorLightTokens.kt` and `ColorDarkTokens.kt` (the `containerColor` roles) and `ShapeTokens.kt` (`corner-medium` 12, `corner-large` 16, `corner-extra-large` 28).

**How the drawing follows Compose**

- The regular is 56 with `corner-large`; the small, `corner-medium`; the large, `corner-extra-large` (the box comes from the marking, the drawing only picks the radius by the `composable` field).
- The background color is the `containerColor` role (default `primary-container`), in both modes through the role's token. The icon uses the content color that `contentColorFor` returns for the role (`primary-container` -> `on-primary-container`, `primary` -> `on-primary`, `inverse-surface` -> `inverse-on-surface`, `surface-container-*` -> `on-surface`…); roles that Compose does not match fall back to `on-surface`, the theme's `LocalContentColor`.
- The icon is the `icon` node of the library's set, which reads the `content` field (`add`, the set's name); it is 24, and 36 in the large (`LargeIconSize` of the `Defaults`, which the `.kt` itself marks as different from the 32 token).
- The icon is the default content of the `content` slot: other markings take its place, and the code writes them in `content = { … }`.
- The shadow is that of elevation level 3 (`ContainerElevation`, 6 dp): the two level 3 shadows (point: `y` 1, `blur` 3; ambient: `y` 4, `blur` 8, `spread` 3; tokens `elevation-3-point` and `elevation-3-ambient`). Material 3 elevation values for the web: `elevation/internal/_elevation.scss` of `material-components/material-web` (version 2.5.0, commit `37aa14b843dcaeb3a46f898679fa6fcd109b1905`), a source outside Compose, which on Android hands the elevation to the platform and does not carry the numbers: point shadow in black at 30% and ambient shadow in black at 15%, with `y`, `blur` and `spread` per level (tokens `elevation-<n>-point` and `elevation-<n>-ambient`).

- **Fields that change the drawing (an empty field draws exactly what the button drew before):**
  - `shape` (`none`, `extraSmall`, `small`, `medium`, `large`, `extraLarge`) sets the corner radius (tokens `corner-none` to `corner-extra-large`) of the root, the `elevated shadow` node, the state layer and the shadow nodes; empty keeps the radius of the `composable`.
  - `contentColor` (a role) colors the icon in place of the `contentColorFor` of `containerColor`; the state layer still follows `containerColor`.
  - `defaultElevation`, `pressedElevation`, `focusedElevation` and `hoveredElevation` (dp): the field of the current `interaction` (`none` reads `defaultElevation`), when filled, replaces the built-in elevation (level 3, level 4 on hover) with the shadow of its level: above 0 and below 2 dp level 1, from 2 to below 4 level 2, from 4 to below 7 level 3, from 7 to below 10 level 4, 10 or more level 5 (the `state shadow level N` nodes, with the `elevation-N-point` and `elevation-N-ambient` tokens, drawn like the `surface`'s `shadowElevation`); 0 draws no shadow. The field of another state does not apply, and while the current state's field is empty the built-in elevations of this document stay.

**Interaction state (`interaction` field)**

The field chooses the resting appearance of a state, as `composable` chooses the size; it does not go in the `code` or in the `variants`. The options are `none` and the states that the commit's `FabPrimaryContainerTokens.kt` defines: `hovered`, `focused` and `pressed` (there is no `Dragged*` in the FAB tokens, so there is no `dragged`). Compose's FAB has no `enabled`, so there is no disabled state: the state always draws.

- **State layer:** the `state` node is a `rect` in the button's shape (the same as each `composable`: `corner-medium`, `corner-large` or `corner-extra-large`), between the background and the icon, with the content color of the `containerColor` (the same as the icon: `on-primary-container` by default; `FocusedIconColor`, `HoveredIconColor` and `PressedIconColor` repeat `OnPrimaryContainer` on lines 25, 27 and 30 of `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/FabPrimaryContainerTokens.kt`) and `opacity` from the tokens `state-hover` (0.08), `state-focus` (0.10) and `state-pressed` (0.10), which mirror `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25: `HoverStateLayerOpacity`, `FocusStateLayerOpacity`, `PressedStateLayerOpacity`; `DraggedStateLayerOpacity` 0.16 is the `state-dragged`).
- **Elevation per state** (`FabPrimaryContainerTokens.kt`, lines 23 to 29): hovered rises from level 3 to 4 (`HoveredContainerElevation = Level4`, line 26; `ElevationTokens.kt`, line 28: 8 dp); focused and pressed stay at level 3 (`FocusedContainerElevation` and `PressedContainerElevation`, lines 24 and 29). The shadow accepts a `$token`, but not an expression, so the level 4 one (the two shadows of `elevation-4-point` and `elevation-4-ambient`) belongs to a separate node (`elevated shadow`, with the same background and the same shape, visible only when hovered) and the container's shadow disappears in that state. Focused and pressed draw the same (same opacity, 0.10, and same level).

**What still differs from Compose**

- The two shadows come from the tokens `elevation-3-point` and `elevation-3-ambient` (that of the `elevated shadow` node, from `elevation-4-point` and `elevation-4-ambient`), by `$token`: changing these tokens in the specialization reaches the drawing.
- The shadow has both lights (point and ambient), like Material 3 elevation for the web; the `FloatingActionButton`'s tonal elevation over the container is not drawn.
- No animated ripple and no transition between states (the drawing is a still frame). Compose defines no focus ring for this type at the pinned commit (none of its `*Tokens.kt` has `FocusIndicatorColor`): none is drawn.

**Accessibility** (stage #1081; the unit is the dp, 1 dp = 1 component unit): the type has `accessibility.role` `button` and reads the accessible name from the `contentDescription` field. It declares `touchTarget` `expanded` (48 × 48, inherited from the root): Compose enlarges the touch area to the minimum with `minimumInteractiveComponentSize`, `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Surface.kt` (line 219: `clickable` `Surface`); the role is `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/FloatingActionButton.kt` (lines 149 to 151: `Role.Button` at 151). The overlap of the expanded touch areas between neighbors is audited (`touch-target-overlap`).
