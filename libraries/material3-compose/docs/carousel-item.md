# Carousel item

One item of a carousel: the image and, over its base, an optional label.

Annotation type: `carousel-item` (Components layer). Child of `carousel`.

## Fields

| Key     | Label | Type   | Required | Options   | Default | Description                                                                          |
| ------- | ----- | ------ | -------- | --------- | ------- | ------------------------------------------------------------------------------------ |
| `image` | image | string | yes      | free text |         | https:// address of the item's image. Empty = the placeholder in place of the image. |
| `label` | label | string | no       | free text |         | Text over the image, at the base of the item. Empty = no text.                       |

## Compose

- Symbol: `androidx.compose.material3.carousel.CarouselItemScope`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/carousel/CarouselItemScope.kt`

The item is written inside the carousel's `content` lambda, one branch per child in the order of `position.index` (the values below are examples):

```kotlin
Box {
    AsyncImage(    // remote image: app loader (Coil), outside androidx
        model = "https://example.com/praia.jpg",
        contentDescription = "Beach",
        contentScale = ContentScale.Crop,
        modifier = Modifier.height(205.dp).maskClip(MaterialTheme.shapes.extraLarge),
    )
    Text("Beach")    // only if label is filled in
}
```

Notes from `code` (what the tool hands to the agent):

> Written inside the carousel's `content` lambda, one branch per child in `position.index` order: a remote image with the app's loader (for example Coil `AsyncImage(model = <image>, contentDescription = <label>, contentScale = ContentScale.Crop, modifier = Modifier.height(205.dp).maskClip(MaterialTheme.shapes.extraLarge))`, outside androidx). `maskClip` belongs to the `CarouselItemScope` and gives the clip that follows the scroll; a filled `label` becomes a `Text(<label>)` over the image, in a `Box`. The width is not written on the item: the carousel gives it.

## Examples

- **With label**: image=https://example.com/praia.jpg, label=Beach
- **Image only**: image=https://example.com/serra.jpg

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff`. 1 dp = 1 component unit; the container density converts it to image pixels. `Carousel.kt` defines no color, shape or typography for the item (the image and the label belong to the app); the drawing uses the Material tokens to illustrate it: the `corner-extra-large` (28) clip that `maskClip` receives, the image placeholder in `surface-container-highest`, and the label in `label-large` on one line with `…`, 16 from the sides and 14 from the bottom, in `secondary-fixed` over a 48 scrim (`scrim` with `alpha` 0.55, solid in the bottom 36 px; the library's choice, for a 4.5:1 contrast).

**Width.** Inside a carousel the item takes the keyline width of the carousel's style at the start of the scroll, from its place among its siblings (`$sibling.index` and `$sibling.count`) and the values the carousel offers (`$slot.*`); see `carousel.md`. An item that Compose would not show is not drawn (it is laid past the slot, 1 wide). The item cut by the edge of an uncontained carousel is drawn at its Compose size, and its marking ends at the edge of the carousel. Outside a carousel it fills the space.

## Accessibility

The item is named by its `label` through the image's `contentDescription`.
