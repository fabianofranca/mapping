# Text

Text in the theme typography. Use it for titles, paragraphs, labels and any loose text.

Annotation type: `text` (layer Content).

## Fields

| Key              | Label          | Type   | Required | Options                                                                                     | Default     | Description                                                                                     |
| ---------------- | -------------- | ------ | -------- | ------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| `text`           | text           | string | yes      |                                                                                             |             | The text shown.                                                                                 |
| `style`          | style          | enum   | no       | `MaterialTheme.typography` roles (`displayLarge` to `labelSmall`)                           | `bodyLarge` | Theme typography role (MaterialTheme.typography).                                               |
| `color`          | color          | enum   | no       | `ColorScheme` roles and `custom`                                                            |             | Theme color role. Empty = content color (LocalContentColor).                                    |
| `colorCustom`    | colorCustom    | color  | no       | free `#RRGGBB`                                                                              |             | Free color used when `color` is `custom`. Code: `Color(0xFFRRGGBB)`.                            |
| `textAlign`      | textAlign      | enum   | no       | `Start`, `Center`, `End`, `Justify`                                                         |             | Horizontal text alignment (TextAlign). Empty = Compose default.                                 |
| `maxLines`       | maxLines       | number | no       |                                                                                             |             | Line limit (Int). Empty = no limit.                                                             |
| `width`          | width          | enum   | no       | `wrap`, `fillMaxWidth`, `fixed`                                                             | `wrap`      | wrap fits the content, fillMaxWidth takes all the available width and fixed uses fixedWidth.    |
| `fixedWidth`     | fixedWidth     | number | no       |                                                                                             |             | Width in dp when Width is fixed. Dragging the marking's edge writes it.                         |
| `height`         | height         | enum   | no       | `wrap`, `fillMaxHeight`, `fixed`                                                            | `wrap`      | wrap fits the content, fillMaxHeight takes all the available height and fixed uses fixedHeight. |
| `fixedHeight`    | fixedHeight    | number | no       |                                                                                             |             | Height in dp when Height is fixed. Dragging the marking's edge writes it.                       |
| `fontStyle`      | fontStyle      | enum   | no       | `Normal`, `Italic`                                                                          |             | Upright or italic (FontStyle). Empty = the one of `style`.                                      |
| `fontWeight`     | fontWeight     | enum   | no       | `Thin`, `ExtraLight`, `Light`, `Normal`, `Medium`, `SemiBold`, `Bold`, `ExtraBold`, `Black` |             | Thickness of the glyphs (FontWeight). Empty = the weight of `style`.                            |
| `fontFamily`     | fontFamily     | enum   | no       | `Default`, `SansSerif`, `Serif`, `Monospace`, `Cursive`                                     |             | Font family (FontFamily). Empty = the one of `style`.                                           |
| `textDecoration` | textDecoration | enum   | no       | `None`, `Underline`, `LineThrough`                                                          |             | Line drawn on the text (TextDecoration). Empty = none.                                          |
| `overflow`       | overflow       | enum   | no       | `Clip`, `Ellipsis`                                                                          |             | How text that does not fit is handled (TextOverflow). Empty = Clip.                             |
| `autoSize`       | autoSize       | enum   | no       | `true`, `false`                                                                             |             | Sizes the text to the space available (TextAutoSize.StepBased).                                 |

## Compose

- Symbol: `androidx.compose.material3.Text`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Text.kt`

How the annotation becomes the call (the values below are examples; the parameter names and expressions are those of `params` and `values` in `code`):

```kotlin
Text(
    text = "Settings",
    style = MaterialTheme.typography.headlineMedium,
    color = MaterialTheme.colorScheme.onSurfaceVariant,   // only if color is filled
    textAlign = TextAlign.Center,                          // only if textAlign is filled
    maxLines = 2,                                          // only if maxLines is filled
)
```

`code` notes (what the tool hands to the agent):

> `color` and `textAlign` are only included when filled; with `maxLines`, consider filling `overflow` with `Ellipsis`. `TextAutoSize.StepBased()` goes from 12 to 112 sp; pass `maxFontSize = <size>.sp` to keep the size of `style` as the ceiling, as the drawing does. If the app uses string resources, the `text` becomes `stringResource(R.string.x)`. Size: `fill` becomes `Modifier.fillMaxWidth()`/`fillMaxHeight()`, `fixed` becomes `Modifier.width(<fixedWidth>.dp)`/`height(<fixedHeight>.dp)` and `weight` becomes `Modifier.weight(<weight>f)` (only inside Row, Column or FlowRow).

## Examples

- **Screen title**: text=Settings, style=headlineSmall
- **Paragraph**: text=Short supporting text., style=bodyMedium, color=onSurfaceVariant
- **Centered label**: text=Save, style=labelLarge, textAlign=Center, width=fillMaxWidth

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or radius is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Text.kt` (lines 105 to 120: `color`, `overflow = TextOverflow.Clip`, `softWrap = true`, `maxLines = Int.MAX_VALUE` and `style = LocalTextStyle.current`).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/TypeScaleTokens.kt`: size, line height, weight and letter spacing of the 15 scales (`BodyLargeSize` 16 sp on line 26, `LabelLargeWeight` on line 73, `TitleMediumTracking` 0.2 sp on line 92…).
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/ColorLightTokens.kt` and `ColorDarkTokens.kt`: the color roles (`color`).

**How the drawing follows Compose**

- Each style reads the fields of its scale composite, `<scale>.size`, `<scale>.lineHeight`, `<scale>.weight` and `<scale>.letterSpacing` (for example `body-large.size`); without `style`, `bodyLarge` applies.
- The family is not written in the component: the text inherits the specialization's `font-sans` (Roboto), as the Compose `TypefaceTokens.Plain` inherits the theme font.
- The color is the role chosen in `color`; without `color`, the inherited content color (`on-surface` when nothing offers one). Each role has the `light` mode color and the `dark` one.
- `maxLines` cuts the text at the last allowed line, with no ellipsis, because the `Text` default is `TextOverflow.Clip`; `overflow` `Ellipsis` ends the last line of `maxLines` in `…` (`font.ellipsis`). The format draws the ellipsis only with `maxLines`: text that overflows a fixed height without it is cut with no `…`, while Compose would draw one.
- `fontStyle`, `fontWeight`, `fontFamily` and `textDecoration` are `font.italic`, `font.weight`, `font.family` and `font.decoration`; empty keeps what `style` gives. `Default` inherits the theme font, `SansSerif` is the `font-sans` token (Roboto); `Serif`, `Monospace` and `Cursive` are the `font-serif`, `font-mono` and `font-cursive` tokens (generic families). The library embeds Roboto 400 and 500 upright only: the other weights and italic are what the renderer synthesizes from them.
- `autoSize` `true` shrinks the text from its size (`style` or `fontSize`) down to 12 sp until it fits the width, and `maxLines` when filled (`font.fit: "shrink"`, in eight steps); a size of 12 or less stays.
- `fontSize`, `letterSpacing` and `lineHeight` replace the `size`, `letterSpacing` and `lineHeight` that the `style` scale gives (1 sp = 1 dp here); each one applies by itself, and an empty one keeps the scale's value. A `lineHeight` of 3 or less reads as a multiple of the size (the format's rule), as Compose's `em`.
- `softWrap` `false` lays the text on one line without wrapping (`font.wrap: none`); `true` or empty wraps by word, as before.
- `minLines` greater than 1 reserves at least that many lines of height (`minLines` x the resolved line height) in the text's box, so a short text hugs the reserved height; 1 or empty reserves nothing extra.

**What still differs from Compose**

- `autoSize`: `TextAutoSize.StepBased()` also grows the text (up to 112 sp) and takes the height into account; the drawing only shrinks it, by the width. Pass `maxFontSize = <size>.sp` to keep the ceiling the drawing shows.
- `overflow` offers `Clip` and `Ellipsis` only: the format draws neither `Visible` nor the start and middle ellipsis.
- `textAlign = Justify` draws justified (`font.align: "justify"`): the lines stretch to both edges of the box and the last line of each paragraph stays on the left, like `TextAlign.Justify` (`Text.kt`, line 133: `textAlign` goes to the style).
- Without `color`, the text reads the inherited content color (`LocalContentColor`, `Text.kt`, line 123: `color.takeOrElse { style.color.takeOrElse { LocalContentColor.current } }`): inside a `surface` or `scaffold` it comes out in the color the parent offers (for example `on-primary` over `primary`), and with no parent, in `on-surface`. A chosen `color` wins over inheritance.
- The `*Emphasized` variants of the scale (Material 3 Expressive) are out of scope for the stage.
