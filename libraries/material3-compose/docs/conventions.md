# Material 3 conventions

How the library's markings become Jetpack Compose code and how its fields are read. They hold for every type; each type's own document says only what is specific to it. The values of the color, type, shape, elevation and state tokens are in the **Foundations** document.

## Slots

`onClick`, `icon = { … }`, `title = { … }` and `content` are lambdas, not fields: `params` passes only simple values (booleans, colors, numbers, enums). The `notes` of each type say how to build every slot from the fields (`label = { Text(label) }`) and from the children placed in the marking's named slots.

A type that holds children declares them as `slots` in the spec and maps each one to its Compose parameter in `code.compose.slots`: `card.content`, `list-item.leading` and `trailing` (`leadingContent`, `trailingContent`), `alert-dialog.icon`, `alert-dialog.title` and `alert-dialog.content` (each draws its field until a child arrives) and `navigation-drawer.content` (`drawerContent`, the sheet's content, not the screen beside it). A slot with default content draws the field it replaces until a child arrives (`leadingIcon`, `trailingIcon`); a slot with none takes no room while empty, and its padding exists only with children. A type with a single slot never stores `slot` on its children.

## Scaffold by the child's type

The children of a `scaffold` go to the parameter that fits their type: `top-app-bar` in `topBar`, `navigation-bar` in `bottomBar`, `fab` and `extended-fab` in `floatingActionButton` and everything else in `content = { innerPadding -> … }`.

## Size

`width` and `height` (`wrap`, `fillMaxWidth`/`fillMaxHeight`, `fixed`) do not go in `params`; they become modifiers: `Modifier.fillMaxWidth()` for `fillMaxWidth` and `Modifier.fillMaxHeight()` for `fillMaxHeight` (drawn as `fill-max`: the whole space the parent passes), `Modifier.width(<fixedWidth>.dp)` and `Modifier.height(<fixedHeight>.dp)` for `fixed` (the **fixedWidth** and **fixedHeight** fields, which dragging the marking's edge writes). The weight is not a field: it is the marking's own `weight`, and the library's `platforms[].layout` writes it with the marking's `weightFill`: `false` writes `Modifier.weight(<weight>f, fill = false)` (it takes only what it needs and shrinks when the space runs out); absent or `true` writes `Modifier.weight(<weight>f)` (the layout shares a `row`/`column` slot's free space by the children's `weight`; a child without one keeps its size). Every field label is the literal Compose name of its key. A `wrap` marking (the default of most types) is as big as its content, as a composable without `fillMaxWidth()` is; `fillMaxWidth`/`fillMaxHeight` take the room of the parent. In the library's containers 1 px = 1 dp; in a screenshot, divide by the density (image width in px ÷ device width in dp).

Controls with a minimum touch target (`button`, `icon-button`, `icon-toggle-button`, `checkbox`, `switch`, `radio-button`, `chip`, `segmented-button`) occupy 48 on the axes of Compose's `minimumInteractiveComponentSize` and draw their visible size centered in that frame: a button is drawn 40 tall inside a 48 marking. The marking's rectangle is the 48 layout.

## Alignment

The options of an alignment field have the Compose name (`SpaceBetween`, `CenterVertically`, `TopStart`) and `values` translates each one into the full expression (`Arrangement.SpaceBetween`, `Alignment.CenterVertically`).

## Icons

An icon field is an `icon` field: one spelling, the name of the icon in the set (`home`, `search`, `shopping_cart`, `keyboard_arrow_right`…, the set has the whole Material Icons Filled variant: 2122 icons). A name that is not in the set is an `invalid-value` pending item and draws the placeholder; a project written with the Compose names (version 22 and before) is migrated to the set's names by the `22 → 23` migration. The components read the field directly (`{ "$field": "icon" }`). In code, the `icon` type writes `imageVector` as `Icons.Filled.<Pascal>` (or `Icons.AutoMirrored.Filled.<Pascal>` for the names that mirror), and the other types' `notes` say `Icons.Filled.<Pascal(icon)>`, where `Pascal` splits the name on `_` and capitalizes each part (`shopping_cart` → `ShoppingCart`); a name that starts with a digit gets a leading `_`, as androidx does (`10k` → `_10k`, `3d_rotation` → `_3dRotation`). Version 1.4.0 of `material3` stopped shipping the icons: the app adds `androidx.compose.material:material-icons-core` (or `-extended`), or uses a Material Symbol with `painterResource`. The icons that mirror (`arrow_back`, `keyboard_arrow_right`, `list`…) are in `Icons.AutoMirrored.Filled` and, in `rtl`, the drawing flips them (`mirror` in the set).

## Color

A color field of a primitive (`text.color`, `icon.tint`, `surface.color`, `contentColor` and `borderColor`, the `background` of `box`, `row` and `column`, `divider.color`, `progress-indicator.color` and `trackColor`, the `containerColor` and `contentColor` of `card` and `badge`) is a theme role, and its last option is `custom`. With `custom` the sibling field `<key>Custom` (a `color`, shown only then) holds a free `#RRGGBB`: the drawing uses it in light and dark, and the code writes `Color(0xFFRRGGBB)` as the one argument of the same parameter. Back to a role, the stored hex stays and is ignored: the code writes the role (`MaterialTheme.colorScheme.primary`). Where the color goes through a `Modifier` (`background`), the type's notes say how to write it. The other color fields keep the roles only.

## Remote image

`image.url`, `card.media` and `list-item.leadingImage` are URLs. The drawing uses the app's image loader; the code that loads the image (for example Coil's `AsyncImage`) is outside androidx and outside the library, so write it with the project's own loader.

## Opt-in

The types that require `@OptIn(ExperimentalMaterial3Api::class)` (such as `bottom-sheet`) say so in `notes`; add the annotation to the function that calls them.
