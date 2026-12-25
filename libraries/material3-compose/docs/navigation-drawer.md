# Navigation drawer

Side navigation sheet. Modal covers the screen with a scrim; dismissible pushes the content and can be dismissed; permanent is always in view. Each destination is a `navigation-drawer-item` child marking, with `divider` and `text` markings between them. The scrim of the modal one is the `scrim` type (`scrim.md`).

Annotation type: `navigation-drawer` (Components layer).

## Fields

| Key               | Label           | Type   | Required | Options                                                                             | Default                 | Description                                                                                                                                                                                                                                                                                           |
| ----------------- | --------------- | ------ | -------- | ----------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `headline`        | headline        | string | no       | free text                                                                           |                         | Optional title at the top of the sheet, above the items.                                                                                                                                                                                                                                              |
| `composable`      | composable      | enum   | no       | `ModalNavigationDrawer`, `DismissibleNavigationDrawer`, `PermanentNavigationDrawer` | `ModalNavigationDrawer` | The composable: ModalNavigationDrawer, DismissibleNavigationDrawer or PermanentNavigationDrawer.                                                                                                                                                                                                      |
| `interaction`     | interaction     | enum   | no       | `none`, `hovered`, `focused`, `pressed`                                             | `none`                  | Resting look of the interaction state of the selected destination: hovered, focused or pressed; none = no state layer. It only changes the drawing, it does not go into the code. The type has no disabled state (no enabled): the state always draws. With no selected destination, nothing changes. |
| `gesturesEnabled` | gesturesEnabled | enum   | no       | `true`, `false`                                                                     | `true`                  | Defines whether the drawer can be operated by gestures.                                                                                                                                                                                                                                               |
| `scrimColor`      | scrimColor      | enum   | no       | one of the 36 color roles                                                           |                         | Color of the overlay (scrim) that covers the content when the drawer is open.                                                                                                                                                                                                                         |

## Slots

| Id        | Name  | Accepts                                     | Description                                                                                                                     |
| --------- | ----- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `content` | Items | `navigation-drawer-item`, `divider`, `text` | What the sheet holds after the headline: the destinations, dividers and section titles (the content of the `ModalDrawerSheet`). |

The slot provides `interaction` to its destinations.

## Compose

- Symbol: `androidx.compose.material3.ModalNavigationDrawer`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationDrawer.kt`
- The `composable` field chooses the symbol; values without a case of their own use the base one.

| `composable`                   | symbol                                                         |
| ------------------------------ | -------------------------------------------------------------- |
| `ModalNavigationDrawer` (base) | `ModalNavigationDrawer` (sheet `ModalDrawerSheet`)             |
| `DismissibleNavigationDrawer`  | `DismissibleNavigationDrawer` (sheet `DismissibleDrawerSheet`) |
| `PermanentNavigationDrawer`    | `PermanentNavigationDrawer` (sheet `PermanentDrawerSheet`)     |

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
// ModalNavigationDrawer: the drawer wraps the Scaffold; the marking is the sheet
ModalNavigationDrawer(
    drawerContent = {
        ModalDrawerSheet {
            Text("Mapping", Modifier.padding(16.dp), style = MaterialTheme.typography.titleSmall)
            NavigationDrawerItem(    // one per navigation-drawer-item child marking
                label = { Text("Inbox") },
                selected = true,
                onClick = { /* screen logic */ },
                icon = { Icon(Icons.Filled.Email, contentDescription = null) },
                badge = { Text("24") },
                modifier = Modifier.padding(NavigationDrawerItemDefaults.ItemPadding),
            )
        }
    },
    drawerState = rememberDrawerState(DrawerValue.Closed),
) {
    Scaffold { innerPadding -> /* screen content */ }
}

// DismissibleNavigationDrawer + DismissibleDrawerSheet (same items)
// PermanentNavigationDrawer + PermanentDrawerSheet (no drawerState)
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. `ModalNavigationDrawer(drawerContent = { ModalDrawerSheet { … } }, drawerState = rememberDrawerState(DrawerValue.Closed)) { <screen content> }`; inside the `ModalDrawerSheet` go the child markings (`navigation-drawer-item`, `divider`, `text`), each one as its own call; the `headline` becomes a `Text(<headline>, Modifier.padding(16.dp), style = MaterialTheme.typography.titleSmall)` before the items. The marking is the sheet: the screen content goes in the last parameter (`content`) and the scrim belongs to the composable. Opening and closing: `drawerState.open()` and `close()` in a coroutine. The drawer wraps the `Scaffold` (`ModalNavigationDrawer { Scaffold { … } }`), it does not take a slot of it. The width (up to 360 dp) belongs to the composable, and `Modifier.width(<marking width>.dp)` adjusts the sheet.

The `DismissibleNavigationDrawer` and `PermanentNavigationDrawer` variants use the same children; `PermanentNavigationDrawer` has no `drawerState` (the sheet is always visible, beside the content). `gesturesEnabled` and `scrimColor` are parameters of the drawer.

## Examples

- **Modal with headline**: composable=ModalNavigationDrawer, headline=Mapping
- **Dismissible**: composable=DismissibleNavigationDrawer, headline=Folders
- **Permanent without headline**: composable=PermanentNavigationDrawer

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container's density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization's tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx tokens files; no color, font or opacity is left literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/NavigationDrawer.kt` (lines 590 to 612: `ModalDrawerSheet`, default shape and color and Level0 elevation; 679 to 700: `DismissibleDrawerSheet`, `RectangleShape`; 764 to 784: `PermanentDrawerSheet`; 786 to 857: `DrawerSheet`, the width between 240 and 360 and the `Surface`; 997 to 1035: `DrawerDefaults`, `shape`, `standardContainerColor`, `modalContainerColor` and the elevations).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/NavigationDrawerTokens.kt` (lines 28 to 58: `HeadlineColor` and `HeadlineFont` title small, `ContainerShape` CornerLargeEnd, `ContainerWidth` 360, `ModalContainerColor` surface container low, `StandardContainerColor` surface).

**How the drawing follows Compose**

- Sheet 360 wide: the modal in `surface-container-low` with 16 trailing corners (`CornerLargeEnd`); the dismissible and the permanent in `surface`, with no corners. No shadow or tonal elevation (the default elevations are Level0).
- 12 of margin on the sides and 12 at the top (`NavigationDrawerItemDefaults.ItemPadding`); the destinations fill the width of the sheet, with no space between them.
- Optional header of 56 with 16 of inset, in `title-small` and `on-surface-variant` (`HeadlineFont` and `HeadlineColor`), shown only when `headline` is set.
- The slot's children follow the header inside the sheet, as wide as the sheet and as high as they are (`hug`). Without children the slot takes no room.

**Interaction state (the `interaction` field)**

The field chooses the resting look of a state for the selected destination; it does not go into the `code` or the `variants`. The options are `none`, `hovered`, `focused` and `pressed`. The sheet passes the value to its slot, and each `navigation-drawer-item` draws the state layer and, when focused, the focus ring on its selected item (see that doc). The drawer tokens **do not name** the state layer; they name the item's `Active*` state colors. **This type has no `enabled`**, so there is no disabled state that wins: the state always draws.

**Fields that change the drawing**

- `headline` shows or hides the header; `composable` chooses the sheet's container (the modal one has the tinted container and its corners; the others have none).
- `scrimColor` belongs to the `ModalNavigationDrawer`, which paints it over the screen content outside the sheet; the component draws only the sheet, so the field changes nothing in this drawing. Mark the scrim with the `scrim` type, over a mirror of the screen (`scrim.md`). `gesturesEnabled` is a parameter of the composable and is not drawn.

**What still differs from Compose**

- Compose's sheet is 360 wide by default (the items fill up to the `sizeIn(240, 360)`, and a `Modifier.width` passed to the sheet overrides that range); here the sheet takes the marking's width.
- `NavigationDrawerItem` does not apply a text style: the typography comes from the `Text` the screen passes. The drawing uses the tokens file's (`HeadlineFont`, `LabelTextFont`); the official header example uses `titleLarge`. The 56 header and the 12 space at the top are a convention of the drawing (from the example), not of the composable.
- The modal's radius is the list `[0, corner-large, corner-large, 0]` (`$token` per item): the 16 of `CornerLargeEnd` comes from `corner-large`.
- Scrim, gesture, animation and the `DrawerState` variants are left out of the drawing.

## Accessibility

The drawer has `accessibility.role` `navigation` and no label of its own. Its destinations are the `navigation-drawer-item` children, each one a `tab` named by its label (or by its icon description when it has no label); see that doc.
