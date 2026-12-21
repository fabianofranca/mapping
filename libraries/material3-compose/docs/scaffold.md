# Scaffold

Material 3 screen structure: top bar, bottom bar, floating action button and content. Each child marking goes to the Scaffold slot given by its type.

Annotation type: `scaffold` (layer Layout).

## Fields

| Key                            | Label                        | Type   | Required | Options                                | Default         | Description                                                                                           |
| ------------------------------ | ---------------------------- | ------ | -------- | -------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------- |
| `containerColor`               | containerColor               | enum   | no       | `ColorScheme` roles                    | `background`    | Theme color role used as the screen background.                                                       |
| `floatingActionButtonPosition` | floatingActionButtonPosition | enum   | no       | `Start`, `Center`, `End`, `EndOverlay` | `End`           | Where the FAB goes (FabPosition). EndOverlay overlaps it on the bottom bar.                           |
| `width`                        | width                        | enum   | no       | `wrap`, `fillMaxWidth`, `fixed`        | `fillMaxWidth`  | wrap fits the content, fillMaxWidth takes all the available width and fixed uses Fixed width (dp).    |
| `fixedWidth`                   | fixedWidth                   | number | no       |                                        |                 | Width in dp when Width is fixed. Dragging the marking's edge writes it.                               |
| `height`                       | height                       | enum   | no       | `wrap`, `fillMaxHeight`, `fixed`       | `fillMaxHeight` | wrap fits the content, fillMaxHeight takes all the available height and fixed uses Fixed height (dp). |
| `fixedHeight`                  | fixedHeight                  | number | no       |                                        |                 | Height in dp when Height is fixed. Dragging the marking's edge writes it.                             |

## Slots by child type

The Scaffold has fixed slots, and each child marking goes to the slot its **type** indicates:

| Child type            | Scaffold slot                     |
| --------------------- | --------------------------------- |
| `top-app-bar`         | top-app-bar                       |
| `navigation-bar`      | navigation-bar                    |
| `fab`, `extended-fab` | `floatingActionButton`            |
| any other             | `content = { innerPadding -> … }` |

The Scaffold lays its slots out as a column: `topBar` (`hug`), then `content` (`fill`), then `bottomBar` (`hug`); `floatingActionButton` and `snackbarHost` are absolute (anchored to the screen, outside the column). The content therefore lies **between** the bars, whatever the order the children were created in and the bar's height: on a 360 × 800 screen a small top bar and a navigation bar leave the content at 64..720, a medium top bar at 112..720 and no bottom bar at 64..800. A `fill` child of the content takes that space, and several children in the content stack one below the other, as in a `Column(Modifier.padding(innerPadding))`. `Modifier.padding(innerPadding)` goes on that `Column` (or on the first child of `content`). A `standard` `bottom-sheet` is not a child of the Scaffold: it is the `BottomSheetScaffold` itself, with the screen in `content`.

## Compose

- Symbol: `androidx.compose.material3.Scaffold`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Scaffold.kt`

How the annotation becomes the call (the values below are examples; the parameter names and expressions are those of `params` and `values` in `code`):

```kotlin
Scaffold(
    containerColor = MaterialTheme.colorScheme.background,
    floatingActionButtonPosition = FabPosition.End,
    modifier = Modifier.fillMaxSize(),
    topBar = { /* top-app-bar child */ },
    bottomBar = { /* navigation-bar child */ },
    floatingActionButton = { /* fab or extended-fab child */ },
) { innerPadding ->
    Column(Modifier.padding(innerPadding)) { /* the other children */ }
}
```

`code` notes (what the tool hands to the agent):

> The slot of each child marking comes from its type: `top-app-bar` goes in `topBar`, `navigation-bar` in `bottomBar`, `fab` and `extended-fab` in `floatingActionButton` and the rest in `content = { innerPadding -> … }`, applying `Modifier.padding(innerPadding)` to the first child of the content. A `modal` `bottom-sheet` goes in the content (the `ModalBottomSheet` opens over the screen); the `standard` one is the `BottomSheetScaffold` itself and replaces the Scaffold. With width and height `fill`, use `Modifier.fillMaxSize()`; `snackbarHost` and `contentWindowInsets` stay at their defaults.

## Examples

- **Default screen**: containerColor=background, floatingActionButtonPosition=End, width=fillMaxWidth, height=fillMaxHeight
- **Centered FAB**: containerColor=surface, floatingActionButtonPosition=Center, width=fillMaxWidth, height=fillMaxHeight

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or radius is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Scaffold.kt` (lines 83 to 94: `Scaffold(containerColor = MaterialTheme.colorScheme.background, floatingActionButtonPosition = FabPosition.End)`; lines 100 to 105: the background is the `Surface(color = containerColor)`, with no tonal elevation; line 355: `FabSpacing = 16.dp`).
  `ColorLightTokens.kt` and `ColorDarkTokens.kt`: the theme color roles, read as tokens (`$token`) in both modes.

**How the drawing follows Compose**

- The background is the `containerColor` role (default `background`), read from the role token in both modes; before, they were fixed hex values, the same in both modes.
- Since the `Surface` in `Scaffold.kt` does not pass `tonalElevation`, the background gets no tonal overlay.

**Slots (named, `formatVersion` 17)**

- `Scaffold` (`Scaffold.kt` lines 83 to 94) has the `topBar`, `bottomBar`, `snackbarHost`, `floatingActionButton` and `content` parameters, and the type has one slot for each, laid out as the column described above: `topBar`, `content` and `bottomBar` in that order (the bars `hug`, the content `fill`s what is left between them), plus `floatingActionButton` (56 by 56) and `snackbarHost` (48 high), both `absolute`, anchored to the screen and placed on the side of `floatingActionButtonPosition` (`Start`, `Center` or `End`; `FabSpacing`, line 355). The compose commit is `5113b82a4ed6416d6344efa50e41db8cb65928ff`.
- Each child marking goes to the slot that accepts its type (`top-app-bar` and `search-bar` in `topBar`; `navigation-bar`, `short-navigation-bar` and `bottom-app-bar` in `bottomBar`; `fab` and `extended-fab` in `floatingActionButton`; `snackbar` in `snackbarHost`) and, among the slots that accept it, by the geometry; what no slot names (a `lazy-column`, a `card`) goes to `content`. The `get_code_hints` writes each child in the argument of its slot (`topBar = { ... }`, `content = { innerPadding -> ... }`).
- The slots have no default content: an empty one draws nothing in the app (the MCP image draws its box).
- `contentColor`, when filled, replaces the `contentColorFor(containerColor)` that the slot offers through the `provide` of `content-color` (the same role-to-token table as `containerColor`, without `custom`): the text, the icon and the icon button inside read it. Empty, the slot offers the `contentColorFor`, as before.

**What still differs from Compose**

- The Scaffold paints only the background (the slots draw nothing of their own): `topBar`, `bottomBar`, `snackbarHost` and `floatingActionButton` are children (other types) that stay where the person marked them. `floatingActionButtonPosition` and the 16 dp `FabSpacing` only place the box of the `floatingActionButton` slot, where a new FAB goes (on a 360 wide Scaffold x 16, 152 or 288 for `Start`, `Center` and `End`, 96 dp above the bottom; `EndOverlay` is 16 dp from the bottom). A FAB already marked does not move when the field changes (the Scaffold has no fit) and, outside the box, gets the `content larger than the box` flag.
- The content color is the inherited one: the slot offers `contentColorFor(containerColor)` (`Scaffold.kt`, line 91, `contentColor: Color = contentColorFor(containerColor)`; the table is in `ColorScheme.kt`, lines 1064 to 1092) through the `provide` of `content-color`, and the text, icon and icon button inside the Scaffold read it. `contentWindowInsets` is not a field of the type.
