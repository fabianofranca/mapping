# Scrim

Film that dims the screen behind a modal: a dialog, a bottom sheet, a navigation drawer or a modal navigation rail.

Annotation type: `scrim` (Components layer).

## A modal state

1. Mark the base screen once.
2. Make a mirror of it (`add_container` with `mirrorOf`): it shows the base screen and follows its changes.
3. On the mirror, put the `scrim` over the whole screen and the modal (`alert-dialog`, `bottom-sheet`, `navigation-drawer` or `navigation-rail`) over the `scrim`.

## Fields

| Key           | Label       | Type  | Required | Options                                                         | Default | Description                                                                                                                  |
| ------------- | ----------- | ----- | -------- | --------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `color`       | color       | enum  | no       | the 36 color roles of `divider` (see `divider.md`) and `custom` |         | Color of the film. Empty = `MaterialTheme.colorScheme.scrim.copy(alpha = 0.32f)`. A role is painted as it is, with no alpha. |
| `colorCustom` | colorCustom | color | no       | free `#RRGGBB`                                                  |         | Free color used when `color` is `custom`. Code: `Color(0xFFRRGGBB)`.                                                         |

## Compose

- Symbol: `androidx.compose.foundation.layout.Box`
- File (`path`): `compose/foundation/foundation-layout/src/commonMain/kotlin/androidx/compose/foundation/layout/Box.kt`

The scrim is usually not a composable of its own: the modal draws it.

```kotlin
// drawn by the modal: pass the color to it
ModalBottomSheet(onDismissRequest = { }, scrimColor = BottomSheetDefaults.ScrimColor) { }
ModalNavigationDrawer(drawerContent = { }, scrimColor = DrawerDefaults.scrimColor) { }
ModalWideNavigationRail(colors = WideNavigationRailDefaults.colors(), hideOnCollapse = true) { }

// standalone
Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.scrim.copy(alpha = 0.32f)))
```

In `ModalWideNavigationRail` the color is the `modalScrimColor` of its `WideNavigationRailColors`. A `Dialog` window dims what is behind it by itself (the window dim, not a Compose parameter).

## Examples

- **Behind a modal**: no field

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/SheetDefaults.kt` (`BottomSheetDefaults.ScrimColor`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationDrawer.kt` (`DrawerDefaults.scrimColor`).

**How the drawing follows Compose**

- One frame filling the box, in the `scrim` role at 32% when `color` is empty.

**What still differs from Compose**

- The drawing is static: no fade with the opening of the modal and no dismiss on tap.
