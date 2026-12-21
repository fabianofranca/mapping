# Card

Card that groups related content. Filled and elevated stand out through the background and the shadow; outlined, through the outline.

Annotation type: `card` (Components layer).

## Fields

| Key              | Label             | Type   | Required | Options                                            | Default  | Description                                                                                                                                                                                                                               |
| ---------------- | ----------------- | ------ | -------- | -------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`          | Title             | string | yes      |                                                    |          | Card title.                                                                                                                                                                                                                               |
| `subtitle`       | Subtitle          | string | no       |                                                    |          | Supporting line below the title.                                                                                                                                                                                                          |
| `supportingText` | Text              | string | no       |                                                    |          | Supporting paragraph of the card.                                                                                                                                                                                                         |
| `media`          | Image (URL)       | string | no       |                                                    |          | https:// address of the image at the top of the card. Empty = no image.                                                                                                                                                                   |
| `style`          | Style             | enum   | no       | `filled`, `elevated`, `outlined`                   | `filled` | filled (Card), elevated or outlined.                                                                                                                                                                                                      |
| `interaction`    | Interaction       | enum   | no       | `none`, `hovered`, `focused`, `pressed`, `dragged` | `none`   | Still appearance of the interaction state: hovered, focused, pressed or dragged; none = no state layer. Only changes the drawing, does not enter the code. With enabled false no state layer or state elevation is drawn (disabled wins). |
| `enabled`        | Enabled           | enum   | no       | `true`, `false`                                    | `true`   | false disables the card (the clickable overload, with `onClick`).                                                                                                                                                                         |
| `width`          | Width             | enum   | no       | `wrap`, `fill`, `fixed`                            | `wrap`   | wrap fits the content, fill takes all the available width and fixed uses Fixed width (dp).                                                                                                                                                |
| `fixedWidth`     | Fixed width (dp)  | number | no       |                                                    |          | Width in dp when Width is fixed. Dragging the marking's edge writes it.                                                                                                                                                                   |
| `height`         | Height            | enum   | no       | `wrap`, `fill`, `fixed`                            | `wrap`   | wrap fits the content, fill takes all the available height and fixed uses Fixed height (dp).                                                                                                                                              |
| `fixedHeight`    | Fixed height (dp) | number | no       |                                                    |          | Height in dp when Height is fixed. Dragging the marking's edge writes it.                                                                                                                                                                 |
| `weight`         | Weight            | number | no       |                                                    |          | Share of the leftover space in a Row or Column (Modifier.weight); the layout applies it to the main axis. Empty = no weight.                                                                                                              |

The color fields `containerColor` and `contentColor` each also take `custom`, with the `<key>Custom`-style sibling field (`containerColorCustom`, `contentColorCustom`): a free `#RRGGBB` written as `Color(0xFFRRGGBB)` in the code, and it replaces the role argument (never both). The drawing follows them (see "How the drawing follows Compose").

## Compose

- Symbol: `androidx.compose.material3.Card`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Card.kt`
- The `style` field chooses the symbol; values without their own case use the base one.

| `style`         | Symbol         |
| --------------- | -------------- |
| `filled` (base) | `Card`         |
| `elevated`      | `ElevatedCard` |
| `outlined`      | `OutlinedCard` |

How the annotation becomes the call (the values below are examples; the parameter names and expressions are those of `params` and `values` in the `code`):

```kotlin
Card(    // style elevated: ElevatedCard, outlined: OutlinedCard
    modifier = Modifier.fillMaxWidth(),
) {
    Column {
        AsyncImage(    // remote media: app loader
            model = "https://example.com/praia.jpg",
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxWidth(),
        )
        Text("Praia do Rosa")                  // title
        Text("October 12 to 18")               // subtitle
        Text("Sunny weekend.")                 // supportingText
    }
}
```

Notes from the `code` (what the tool hands to the agent):

> The content goes in `content` (a Column): `media` at the top, then `title`, `subtitle` and `supportingText` in `Text`. Remote `media` uses the app's image loader (for example Coil `AsyncImage(model = <media>, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxWidth())`), outside androidx. A clickable card uses the overload with `onClick`. Size: `fill` becomes `Modifier.fillMaxWidth()`/`fillMaxHeight()`, `fixed` becomes `Modifier.width(<fixedWidth>.dp)`/`height(<fixedHeight>.dp)` and `weight` becomes `Modifier.weight(<weight>f)` (only inside Row, Column or FlowRow).

## Examples

- **Simple card**: title=Weekly summary, subtitle=October 12 to 18, supportingText=You completed 8 of 10 tasks., style=filled, width=fill
- **With image**: title=Praia do Rosa, supportingText=Sunny weekend., media=https://example.com/praia.jpg, style=elevated, width=fill
- **Outlined**: title=Free plan, style=outlined, width=fill
- **Hovered**: title=Weekly summary, subtitle=October 12 to 18, style=elevated, width=fill, interaction=hovered
- **Focused**: title=Free plan, style=outlined, width=fill, interaction=focused
- **Pressed**: title=Weekly summary, subtitle=October 12 to 18, style=filled, width=fill, interaction=pressed
- **Dragged**: title=Praia do Rosa, supportingText=Sunny weekend., style=elevated, width=fill, interaction=dragged
- **Disabled**: title=Rosa Beach, supportingText=Sunny weekend., style=elevated, enabled=false, width=fill

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). Colors, radius and typography come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or radius is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/FilledCardTokens.kt` (lines 24 to 26: `ContainerColor = SurfaceContainerHighest`, `ContainerElevation = Level0`, `ContainerShape = CornerMedium`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/ElevatedCardTokens.kt` (lines 24 to 26: `SurfaceContainerLow`, `ContainerElevation = Level1`, `CornerMedium`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/OutlinedCardTokens.kt` (lines 24 to 26: `Surface`, `Level0`, `CornerMedium`; lines 38 and 39: `OutlineColor = OutlineVariant`, `OutlineWidth = 1.0.dp`; the elevations and the outlines per state of the `interaction` field, lines 30 to 41).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Card.kt` (lines 80 to 98: `Card` is a `Surface` with `shape`, `color`, `contentColor`, `shadowElevation` and `border` over a `Column`; lines 370 to 379: `CardDefaults.shape`, `elevatedShape`, `outlinedShape`; lines 486 to 517, 531 to 565 and 580 to 610: `contentColor = contentColorFor(containerColor)`; lines 614 to 624: `outlinedCardBorder`).

**How the drawing follows Compose**

- The radius is `corner-medium` (12) in the three styles, unless `shape` says otherwise.
- `filled` uses `surface-container-highest`, with no shadow and no outline; `elevated` uses `surface-container-low` with the two level 1 shadows (point: `y` 1, `blur` 2; ambient: `y` 1, `blur` 3, `spread` 1; tokens `elevation-1-point` and `elevation-1-ambient`); `outlined` uses `surface` with a 1 outline in `outline-variant`, on the inside. The values change with the mode (light and dark).
- The content color is the background's `contentColorFor`, `on-surface`: the title uses it. The subtitle and the supporting text use `on-surface-variant`, like the `bodyMedium` of a Material card.
- The title is `title-medium` (16/24, weight 500) and the subtitle and the supporting text are `body-medium` (14/20, weight 400), with the letter spacing from the tokens. No `family`: the font is the theme's `font-sans`.
- **Fields that change the drawing (an empty field draws exactly what the card drew before):**
  - `shape` (`none`, `extraSmall`, `small`, `medium`, `large`, `extraLarge`) sets the corner radius (tokens `corner-none` to `corner-extra-large`) of the root, the clip frame, the shadow nodes, the state layer and the focus ring; empty is `corner-medium`.
  - `containerColor` (`custom` reads `containerColorCustom`) replaces the style's fill on the root and on every node that repeats it (the shadow nodes).
  - `contentColor` (`custom` reads `contentColorCustom`) colors the title, the subtitle and the supporting text and is the `content-color` that the `content` slot provides to its children; empty provides nothing.
  - `defaultElevation`, `pressedElevation`, `focusedElevation`, `hoveredElevation` and `draggedElevation` (dp): the field of the current `interaction` (`none` reads `defaultElevation`), when filled, replaces the style's built-in elevation with the shadow of its level, drawn like the `surface`'s `shadowElevation`: above 0 and below 2 dp level 1, from 2 to below 4 level 2, from 4 to below 7 level 3, from 7 to below 10 level 4, 10 or more level 5 (the `state shadow level N` nodes, with the `elevation-N-point` and `elevation-N-ambient` tokens); 0 draws no shadow. The field of another state does not apply, and while the current state's field is empty the elevations of the previous section stay.
  - `borderWidth` (dp) replaces the 1 dp stroke of the outlined style and, in any style, draws a border of that width; `color` (a role, no `custom`) is its color, `outline-variant` by default (`on-surface` when focused, as the outlined card). Only `color`, on an outlined card, recolors the 1 dp stroke; on the other styles it needs `borderWidth`. The border follows `shape` and the shadow nodes repeat it.
  - `enabled` `false` draws the disabled look of `Card.kt` (lines 484 to 607 `cardColors`, `elevatedCardColors`, `outlinedCardColors` and their `default*CardColors`; lines 614 to 622 `outlinedCardBorder`; lines 640 to 730 `CardElevation`; `FilledCardTokens`, `ElevatedCardTokens` and `OutlinedCardTokens`, lines 27 to 29): the container is `disabledContainerColor` as given, else `filled` draws `surface-variant` at 0.38 over `surface-container-highest` and `elevated` and `outlined` draw `surface`; the content (`title`, `subtitle`, `supportingText` and the `content-color` offered to `content`) is `disabledContentColor` as given, else the enabled content color (the `contentColor` field when filled, else `on-surface`) at 0.38 on `filled` and `elevated`, and `on-surface` at 0.38 on `outlined` (`outlinedCardColors` does not read `contentColor` here); the `media` image is not dimmed; the shadow is `disabledElevation` as given, else `filled` 0, `elevated` Level1 and `outlined` 0; an `outlined` card with `borderWidth` and `color` empty draws `outline` at 0.12 over `surface-container-low`, 1 wide, and a filled border field is drawn as given. Disabled wins over `interaction`: no state layer, focus ring or state elevation. With `enabled` `true` or empty the drawing is what it was. Limit: a `contentColor` of `custom` is dimmed on the card's own texts but offered undimmed to `content`.
- The `Surface` clips the content to the shape; the drawing root also clips, so the media at the top gets the card's rounded corners.
- Remote media (the format's `image`) sits on `surface-container-highest` while it does not load; it is the app's image loader (`AsyncImage`) that fetches it, outside androidx.

**Interaction state (`interaction` field)**

The field chooses the still appearance of a state; it does not enter the `code` or the `variants`. The options are `none` and the states that the commit's `*CardTokens.kt` define for the card: `hovered`, `focused`, `pressed` and `dragged`. **This type has no `enabled`**, so there is no disabled state to win: the state always draws.

- **State layer:** the `state` node is a `rect` with the card's shape (`corner-medium`), over the `body` (media and text), like the Compose indicator, with the card's content color, `on-surface` (the background's `contentColorFor`; the `*CardTokens.kt` name no other) and `opacity` from the tokens `state-hover` (0.08), `state-focus` (0.10), `state-pressed` (0.10) and `state-dragged` (0.16), which mirror `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/StateTokens.kt` (lines 22 to 25). For this the body (the column of media and text) became the `body` node, a child of the root, which now stacks layers (`layout: none`); the card size does not change.
- **Elevation per state** (`FilledCardTokens.kt`, `ElevatedCardTokens.kt` and `OutlinedCardTokens.kt`, `*ContainerElevation` lines): filled and outlined go from 0 to level 1 on hover (`HoverContainerElevation`, line 33 on filled and 34 on outlined), stay at 0 on focus and pressed (lines 31 and 36 on filled, 32 and 40 on outlined) and go to level 3 when dragged (`DraggedContainerElevation`, line 30 on both); the elevated goes from 1 (line 25) to level 2 on hover (line 33), stays at 1 on focus and pressed (lines 31 and 36) and goes to level 4 when dragged (line 30). Levels in `ElevationTokens.kt` (`Level1` 1 dp, `Level2` 3 dp, `Level3` 6 dp and `Level4` 8 dp). The shadow's `y` and `blur` accept `$token`, but not an expression (the level does not switch with the state in the same node): level 1 is the root's shadow (y 1, blur 2) and the others are separate nodes, `level 2 shadow` (y 2, blur 6), `level 3 shadow` (y 3, blur 12) and `level 4 shadow` (y 4, blur 16, the values of `elevation-2-point`, `elevation-3-point` and `elevation-4-point` (and their `-ambient` pairs)), each with the card's background (and the outline, on outlined), visible only in the state that asks for the level.
- **Outline color** (outlined, `OutlinedCardTokens.kt`): `OutlineColor` (`outline-variant`, line 38) at rest, on hover (`HoverOutlineColor`, line 35), pressed (line 41) and dragged (`DraggedOutlineColor`, line 31); on focus, `on-surface` (`FocusOutlineColor`, line 33). Filled and elevated have no outline.

**Slots (named, B1 of #5319)**

- `content` is the `ColumnScope.() -> Unit` of `Card` (`Card.kt`, cited above; the compose commit is `5113b82a4ed6416d6344efa50e41db8cb65928ff`). It sits inside the card's padded content, below the `title`, `subtitle` and `supportingText`, as wide as the card and as high as its children (hug); it accepts any type.
- The card has no default content for it: without children the slot takes no room and the drawing is the one of before. The padding above the slot (4) exists only with children; the texts keep their own 4 between them. `get_code_hints` writes the children inside the `content`.

**What still differs from Compose**

- The shadows read the elevation tokens (`$token` in `shadow`): `elevation-1-point` and `elevation-1-ambient` on the root and `elevation-N-point` and `elevation-N-ambient` on the `level N shadow` nodes; changing the token in the specialization reaches the drawing.
- The two shadows (point and ambient) come from the tokens `elevation-1-point` and `elevation-1-ambient` (`$token` in `shadow`, a list of two shadows with `spread`); the elevation's tonal one is not drawn. Material 3 elevation values for the web: `elevation/internal/_elevation.scss` of `material-components/material-web` (version 2.5.0, commit `37aa14b843dcaeb3a46f898679fa6fcd109b1905`), a source outside Compose, which on Android hands the elevation to the platform and does not carry the numbers: point shadow in black at 30% and ambient shadow in black at 15%, with `y`, `blur` and `spread` per level (tokens `elevation-1-point` and `elevation-1-ambient`).
- The 16 of spacing between the edges and the text and the 4 gap between the lines belong to the drawing: Compose's `Card` has no padding, whoever writes the `Column` decides. The media has a fixed height of 140.
- No disabled state (the type has no `enabled`) and no `onClick`. The interaction states are still frames: no animated ripple and no transition, and the focus ring only applies to filled and elevated (`FilledCardTokens.kt` and `ElevatedCardTokens.kt`, line 32: `FocusIndicatorColor`; `OutlinedCardTokens.kt` does not define it): with `focused` it draws the 3 ring in `secondary`, offset 2 from the shape (`stroke.offset`), outside the box (the width and the offset are those of the stage decision; the `*Tokens.kt` only carries the color).
- `Card.kt` does not read all the card state tokens: `outlinedCardElevation` (lines 452 to 458) uses the default elevation (0) on hover, focus and pressed, and `outlinedCardBorder` (lines 614 to 623) only distinguishes enabled and disabled, without the focus color. The drawing follows the `OutlinedCardTokens.kt`, as the stage asks, so the outlined rises to level 1 on hover and gets the `on-surface` outline on focus.
