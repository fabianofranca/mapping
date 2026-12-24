# Examples

This guide says **what you can see in each example** of the repository and how to open it. It is for people who use the app and the MCP server: to learn a feature, pick the example that shows it and open it.

The examples live in three places:

- `libraries/`: the real, ready-to-use libraries. They are the first source of examples for any feature.
- `examples/`: only what the libraries do not cover, plus the projects and ready-made zips for the test scripts.
- `tests/fixtures/`: files that only the tests read. They are not examples and are not in this guide.

The packages of `examples/libraries/` and `examples/specs/sdui.json` are also served by the MCP as **references**, with no install and no repository: `list_reference_libraries` lists them (the id is the folder name, and `sdui` for the single file), `get_reference_file` reads a file and `reference: "<id>"` on `list_components`, `get_component` and `get_library_document` opens one like a package.

The test `tests/examples/featureCoverage.test.ts` guarantees that every feature of the specialization and component formats has at least one example. The test `tests/examples/examplesReadme.test.ts` guarantees that every example on disk has a section here and that no section points to something that no longer exists.

Button and menu names are the app's English texts. On the home screen: **Open folder**, **Open zip** and **Open library**. Under **Specializations**: **Apply specialization…**, **Apply folder…** (Chrome and Edge only), **Apply zip…** and **Update from folder…**. The **Catalog** opens with `Ctrl+Shift+9`. The `R…` scripts are in [`docs/TESTING.md`](../docs/TESTING.md).

## Ready-made libraries (`libraries/`)

### `libraries/notes/`

**What it is.** Loose notes on the canvas: the sticky **Note** (title, text, an optional key-value table and a closing text, in six colors) and the plain **Text**. The note is floating; the text is not. The note's title, text and details accept mentions: typing `@` opens the project's people (library version 9).

**How to open.** It ships with the app and is applied by itself to every new project. To see the design and the documentation without a project: **Open library** on the home screen and pick the folder. With a project open: **Catalog** (`Ctrl+Shift+9`), **Components** tab, **Notes** library; in the **Palette** tab, **Add**.

**What you can see.**

- The floating marking: the note sits on top of everything, belongs to no screen and does not move with it (`floating` on the `note` type).
- The note (`note`): fields `title`, `tags`, `text`, `rows` (a table whose columns are `key` and `value` by default, or the note's own, with section rows; drawn row by row by the `repeat` node), `details` and `color` (any color; the palette offers six pastel tones), a card with a shadow. A part with no value takes no room, so a note with only rows is a table.
- The text (`text`, not floating): `family` (a font token of an applied library or a family stack), `align` (`start`, `center`, `end`) and `color` by token name or `#RRGGBB`, read by `$tokenNamed`.
- One document per type (`docs/note.md`, `docs/text.md`) and one named example on each type.
- Simple sizing: `size`, `minSize` and `sizing` with `fill`; conditions with `$has` to hide the empty title.

**Scripts.** R10.8, R11.5, R12.13 to R12.16.

### `libraries/kotlin/`

**What it is.** Kotlin declarations as annotation types: class, data class, sealed class, enum class, value class, annotation class, object, data object, interface, sealed interface and fun interface. Each one is a modern class-diagram card, in light and dark, and a **Relation** arrow type draws the relations between them (version 6).

**How to open.** It is not embedded. **Specializations** › **Apply folder…** (or **Apply zip…** with a zip of the folder). Without a project: **Open library**. Already applied and with data: `examples/suggestions-kotlin.zip` and `examples/relations-kotlin.zip`.

**What you can see.**

- Two layers (`kotlin-classes` and `kotlin-interfaces`) with eleven declaration types, each with a component, a document and an example, and the **Relation** arrow type (no component) in the first one.
- The **Relation** type (`appliesTo: ["arrow"]`): one `kind` field (`extends`, `implements`, `composition`, `aggregation`, `association`, `dependency`) and `arrows.variants`, so the arrow takes its markers, line and color from the kind (`hollow-triangle` at the parent, `diamond` and `hollow-diamond` at the whole, `dot` and `open-arrow`, with the `accent-interface`, `accent-class` and `muted` tokens). The arrow's name is the label (`docs/relation.md`).
- Two drawing modes, `light` and `dark`, declared as design tokens (`surface`, `card`, `card-border`, `ink`, `body`, `muted`, `soft`, `divider`, `footer`, `accent-class`, `accent-interface`, `shadow`): a project or container in dark mode draws dark cards, and the Catalog and `render_catalog` show both.
- A fixed card width (240) with a `hug` height: the card follows its content, never overflows and never stretches to the image edge after an edit. Updating a project from version 4 is additive: no step, the cards are laid out again at 240 wide.
- Multi-column tables: **Properties**, **Functions**, **Supertypes** and **Constants** (enum class), drawn by `repeat`, with the height measured by the number of rows.
- References between declarations: the `outer` field (**Declared in**) and the `typeRef` column (**Mapped type**) are `ref` fields that accept the `kotlin-type` tag. Each **Properties** row is a reference target with the tags `data-field` and `kotlin-property`, named by the `name` column (`rowLabel`).
- Text suggestions: the **Type** column of **Properties** has `suggestions` (`String`, `Int`, `List`…), which do not restrict the value.
- Mapped targets in the list: `linkedRef` links the **Type** column to the **Mapped type** column; choosing a declaration saves the text and the reference together, in one undo entry.
- One library document (`documents`): **Conventions**, with how the declarations are mapped, the `ref` fields that accept `kotlin-type`, how an agent reads them (`refs` and `backlinks`) and the **Relations** section; the type document `docs/relation.md` teaches the six kinds. Both are listed in the Catalog.
- `enum` with a default value (visibility, modality) and components with `$switch`, `$if`, `$concat`, `$has` and `$field` with `default`, `$token` colors with `alpha` and a two-layer `shadow`.

**Scripts.** R14, R100.

### `libraries/material3-compose/`

**What it is.** Material Design 3 for Jetpack Compose: 51 types in four layers (layout, content, components and flow), pinned to `androidx.compose.material3` 1.4.0, with the Roboto font in the package.

**How to open.** It is not embedded. **Specializations** › **Apply folder…**, or **Apply zip…** with `examples/material3-compose.zip`. Without a project: **Open library**. Through the MCP: `validate_library` and `apply_specialization`.

**What you can see.**

- **Version 23** (`formatVersion` 43): the whole Material Icons Filled set (2,122 icons, one snake_case spelling in the 35 icon fields, with a `22 -> 23` migration that keeps a project's icons); content slots on `card`, `list-item`, `alert-dialog` and `navigation-drawer`; a free color (`custom` and a `<key>Custom` field) on the 15 primitive color fields; the **Transition** arrow type on the `flow` layer (five kinds, drawn in light and dark); `usage` on every type, read by `get_component` and the Catalog's search; and the `design` section with `topics`, read by `get_design_guidance` and `audit_container`. The detail is in [`libraries/README.md`](../libraries/README.md).
- The Button, with the variants table in the Catalog (`variants` in `code`): the `style` field switches the composable (`Button`, `OutlinedButton`, `TextButton`, `FilledTonalButton`, `ElevatedButton`). Twenty-six types have variants.
- Six screen patterns (`patterns`, `formatVersion` 32; library `version` 23): List-detail, Supporting pane and Feed, plus the three compact-window ones (List compact, Detail compact and Supporting pane compact), in `patterns/`. `list_patterns` lists them by the `path` of the folder and `get_pattern` returns the tree to create.
- The complete `code` of each type on the Compose platform: `symbol`, `path` in the androidx repository (with `repo` pinned to a commit and `urlTemplate`), `params`, `values` (the translation of the options into the code expression) and `notes`.
- The size by option: on the 22 types with **Width**/**Height** (`wrap`, `fill`, `fixed`), `wrap` hugs the content, `fill` fills and `fixed` reads **Fixed width (dp)**/**Fixed height (dp)** (`fixedWidth`/`fixedHeight`), which dragging the marking's edge writes.
- The four ready-made container sizes (`containers`): Phone, Large phone, Tablet and Desktop, in the **New container** dialog, each filled with the `background` token (`#FEF7FF` in the light theme). With the package applied, a container's Details shows its **Window** class (`containerClasses`): Compact, Medium or Expanded by width.
- The chip's role follows its style (`accessibility.variants`): `checkbox` for filter, filter-elevated and input, `button` for the others.
- The Roboto 400 and 500 fonts as `.woff2` (`fonts`), so the texts come out in Roboto and validation gives no warnings.
- Components with room for children (the `slot` node): Scaffold, Surface, Box, Row, Column, LazyColumn, LazyRow, LazyVerticalGrid, FlowRow, HorizontalPager and PullToRefresh.
- Drawn tables (`repeat`, in the column and in the row): Date picker, Slider and Time picker.
- Items as child markings in a slot: the navigation bars, rails and drawer, Tabs, Segmented button, Dropdown menu, Bottom sheet and Carousel.
- Remote image (the `image` node with `fit` `cover`, `contain` and `fill`): Image, Card (`media`), List item (`leadingImage`) and Carousel item. Without the origin's consent, the gray placeholder appears.
- Icons and shapes: the `path` node (most types), `ellipse` (Switch, Radio button, Slider, Progress indicator) and `rect`.
- Official minimum size (`minSize`) only where Compose defines it on both axes: Button 58 × 40, Text field 280 × 56, FAB 40 × 40 and others.
- Text suggestions on the icon fields (`suggestions`: `Home`, `Search`, `Add`…).
- Sizing with percentages (Slider, Short navigation bar), anchors (`anchors`, including `centerX`), gradient (Carousel), dashed stroke and `outside`, `$and`, `$or` and `$not` in conditions.
- Two library documents (`documents`): **Foundations** (the color roles, the type scale, the shape, the elevation and the state layers, with the values of the tokens) and **Conventions** (slots, Scaffold, size, alignment, icons, remote image and opt-in), listed under **Documents** in the Catalog and read by `get_library_document`.
- All 51 types have a document and one to three examples, and 50 have a component (the Transition type is arrow-only).

**Scripts.** R17.

## Libraries that stay (`examples/libraries/`)

### `examples/libraries/analytics/`

**What it is.** Analytics events on the canvas: the **Event** (a loose table with a name and properties) and the **Transition** (the annotation of an arrow).

**How to open.** **Specializations** › **Apply folder…** and pick the folder. Or **Open library** to only see the Catalog.

**What you can see.**

- The type that only applies to an arrow (`appliesTo: arrow`): the **Transition** only shows up when an arrow is selected, with the **Condition** and **Event** fields. The only other arrow-only type is the Kotlin library's **Relation**, which also declares the look of its arrows.
- The **Event** is a floating marking with a component: a purple header with the event name and one row per property, drawn by the `repeat` node (the `properties` field).
- One document per type (`docs/event.md`, `docs/transition.md`) and one named example on each.
- A library document (`documents`, `docs/conventions.md`, `formatVersion` 21): the event conventions, listed under **Documents** in the Catalog and read by the MCP with `get_library_document`.
- Named values outside a design system (`formatVersion` 23): the event names are `tokens` in the group `events`, each with a `$description` (the `$value` wrapper), and one old name is an alias with a `deprecated` notice. The **Name** field of the Event and the **Event** field of the Transition list `{ "$tokens": "events" }` in `suggestions`: typing offers `checkout_started`, `purchase_completed` and `button_click`, without the deprecated one.

**Scripts.** R10.15, R10.16, R12.19 and R12.20.

### `examples/libraries/sdui-backend/`

**What it is.** The example of a **file format with components**: a fictional external system (an SDUI backend) describes screens in JSON and the `sdui` file format (`fileFormats`) has a plugin that creates the screen from the JSON and generates the JSON back from the screen. Six types: **Column** (with a slot), **Button**, **FAB** (floating), **Bottom sheet** (modal), **Scrim** and **Endpoint** (a marking-only annotation, with no component). Version 3, no fonts.

**How to open.** **Specializations** › **Apply folder…** and pick the folder. Or **Open library** to only see the Catalog (no errors or warnings).

**What you can see.**

- The file format `sdui` (`fileFormats`, scope `container`): the plugin `plugins/sdui.js` reads an SDUI JSON into a container with the screen size and background, the components as markings, the children of a Column in its slot, a bottom bar anchored at the bottom and the FAB at its corner, and writes the container back as the same JSON. The example `examples/home.sdui.json` round-trips (`validate_library` checks it). A `modal` is left out with a warning (no sheet and no scrim).
- The matches with the external system (`sources`): `slot` and `ignore` on the type, the `id` of a non-executable system (`design-tool`), and `path` and `values` on the fields and on a table column, as plain data the plugin reads.
- The version contract (`migrations`): a migration from version 1 to 2 with the six steps (`rename-type`, `rename-field`, `map-values`, `fill-field`, `remove-field`, `remove-type` in `convert` and in `delete`).
- The **Endpoint** type: `appliesTo: marking`, `linkedRef` (the response type text saves the link together), and a table with `number`, `date`, `enum` with an origin and `ref` that accepts `free` columns.
- A container with `background` (`containers[].background`).
- **Container classes** (`containerClasses`, `formatVersion` 21): the chosen set `platform` (`android`, `ios`, `web`) and the set `window`, computed from the container's width in units (`compact` below 600, `medium` below 840, `expanded`). The ready-made sizes carry the choice: **Phone** is `android` and the new **Web desktop** (1440 × 900) is `web`. In the container **Details**, `platform` is a selector and `window` a read-only line with the size in units.
- **A type meant for some classes** (`appliesIn`): the Bottom sheet is meant for `platform` `android` and `ios`, and the FAB for `window` `compact` and `medium`. In a container of another class, the marking gets the pending item `outside-container-class` in **Incomplete**.
- **The container in a component** (`$container.*`, component `formatVersion` 4): the `sdui-column` pads 16 px in a `compact` container and 24 px in the others when the type has no `padding`; the `padding` field has no default, so the class decides.
- **A role per case** (`accessibility.variants`): the Button's `mode` `link` has the role `link` instead of `button`; `get_code_hints` and **Incomplete** follow the case.
- Component features: `font.decoration` (underline and strikethrough in the Button), `verticalAlign` `top` and `bottom` and `layout.align` `end` (Bottom sheet), `fillRule` `nonzero` and `evenodd` (FAB) and an image with a literal `src` (Bottom sheet).

**Scripts.** R10.10, R10.11, R32 and R41 (container classes).

### `examples/libraries/composition/`

**What it is.** The example of **component composition**: an **Icon button** that draws other components of the library through `component` nodes. Four types: **Glyph** (a 24 × 24 `path`), **Spinner** (`size` and `color`), **Badge** (`count`, `hug` width) and **Icon button** (`state`, `showBadge` and `count`).

**How to open.** **Specializations** › **Apply folder…** and pick the folder. Mark an Icon button and change `state` to `loading` or turn `showBadge` on.

**What you can see.**

- The `component` node (`id`, `values`, `provide`): the Icon button draws the Glyph, the Spinner and the Badge, and `values.count` copies its own `count` to the Badge.
- The node's `provide`: the Icon button hands its content color to the Spinner, whose stroke reads `{ "$provided": "content-color", "default": { "$field": "color" } }`; while loading the ring has the button's color, not the Spinner's `color`.
- The corner alignment: the Badge's root `anchor` is `{ "side": "top", "align": "corner-end" }`, and it stays on the button's top-end corner as `3` grows to `99+`.

**Scripts.** R38.

### `examples/libraries/drawing-keys/`

**What it is.** The example of the **drawing keys** that the format gained after the faithful components. Today it has five types, **Icon holes** (fields `icon` and `tint`), **Tag** (fields `label`, `tone` and `spacing`), **Pressed button** (fields `label` and `state`), **Flag** (fields `label` and `disabled`) and **Spinner** (field `size`), drawn with the icons file in `formatVersion` 3 (`icons/icons.json`: `ring`, `square-hole` and `star-evenodd`, written by hand, plus five icons that the MCP tool `import_icons` imported from `tests/fixtures/svg-icons/`: `icon-current-color`, `icon-evenodd-export`, `icon-flag`, `icon-shapes` and `icon-stroked`).

**How to open.** **Specializations** › **Apply folder…** and pick the folder. Mark an Icon holes and change `icon` and `tint`.

**What you can see.**

- The `fillRule` of an icon path (icons file `formatVersion` 3): the three icons are `"fillRule": "evenodd"`, so the ring's inner circle, the square's hole and the middle of the self-intersecting star are cut out and the tile's gray shows through. The same icon with the default `nonzero` would be filled.
- The icons that came in through `import_icons` (the SVG import, FG3): `icon-evenodd-export` keeps its `evenodd` hole, `icon-current-color`, `icon-shapes` and `icon-stroked` follow the `tint` (one color), and `icon-flag` keeps its three literal colors and its own `viewBox`. Point the `icon` field at one of them in the file to see it.
- The Tag (FG4): the letter spacing in percent (`"-1%"`, `"4%"`, `"8%"` from the `spacing` field), the `padding` items from a token (`tag-padding`) and the `sizing` height from a token (`tag-height`); change the drawing mode (`compact`/`comfortable`) and the tag changes size.
- The Pressed button (FG5): `scale` 0.96 on the template root when `state` is `pressed`, an expression on the field. The drawing shrinks around the box center and the layout does not change; the embedded Flag (a `component` node) scales along with the root.
- The Flag (FG5): `filter: { "grayscale": 1 }` on the root when `disabled` is `true`, so the whole flag draws gray (CSS `grayscale()`; drawing only).
- The Spinner (FG6): an `ellipse` with `startAngle: -90` and `sweepAngle: 216` (60% of the circle, clockwise from the top) with round caps, over a faint full ring; the `size` field picks the box and the stroke width (2, 3 or 5 px). The stroke follows only the arc and `align: "inside"` keeps it where the whole ellipse's would be, with no `dash` computed from the circumference.
- The same drawing in the app, in the viewer and in the `render_marking` PNG.

**Scripts.** R39 in `docs/TESTING.md` ("Icon fill rule, SVG import and drawing keys"): it copies the package and the SVGs, runs `import_icons` (`dryRun`, for real, `replace` and the refusals), applies the package in a folder project and checks the five components with pixel probes in the app and in the `render_marking` PNG.

### `examples/libraries/named-values/`

**What it is.** The example of the **named values** of specialization `formatVersion` 23, written as a small design system. Two mode axes (`theme` with `light` and `dark`, `contrast` with `standard` and `high`), a base palette, semantic aliases (one derived with `alpha`), two composite values (the text style `title` and the shadow `raised`) and one deprecated token (`old-accent`). Two types: **Card** (fields `title` and `body`) and **Badge** (field `label`). The `Screen` preset (360 × 640) has `{ "$token": "surface" }` as its background.

**How to open.** **Specializations** › **Apply folder…** and pick the folder. Mark a Card and a Badge; in **Settings** change the **Theme** and the **Contrast**, and pin one axis in the container Details.

**What you can see.**

- The Card reads the whole `title` composite in `font` and the whole `raised` composite in `shadow`; the contrast axis changes the title weight (500 in `standard`, 700 in `high`) and the theme the shadow color.
- The colors by alias: `card-container` is an alias of `surface`, `ink-muted` and `outline` derive from `ink` with `alpha`; each follows both axes by itself, in the four combinations.
- The Badge reads one field of a composite: its text size is `{ "$token": "title.size" }`.
- A container created from the `Screen` preset through the MCP stores `"background": { "$token": "surface" }`: its board is light or dark with the theme; in the app, **New container** fills the field with the resolved color, and the container Details offers **Use a fixed color**.
- The Specializations window lists the axes, an alias, a composite and the deprecated badge of `old-accent`.

**Scripts.** R31 in `docs/TESTING.md` ("Named values").

### `examples/libraries/library-gaps/`

**What it is.** The example of the **library format gaps** stage (#2829): one type per gap it closes, added phase by phase (the specialization goes up to the version each type needs). Today it has five types: **HSL swatch** (`hsl-swatch`, 96 × 48, no fields), **Brand badge** (`brand-badge`, 48 × 48, one field `tint`, default `#FFFFFF`; the `brand` icon of `icons/icons.json`, `formatVersion` 4, with a gradient and a clip) and **Masked field** (`masked-field`, 160 × 40: `label` is drawn; `mask` and `keyboard` are `codeOnly`, with no `code` entry), plus **Expand row** (`expand-row`, 300 × 56, a `row` slot, no fields) and **Expand item** (`expand-item`, 40 × 40, one field `weight`, no default; its root `weight` comes from that field). The specialization is `formatVersion` 24 and `version` 3: the `tint` field of the Brand badge is dropped in the 1 → 2 migration (`remove-field`) and comes back in 2 → 3 (`add-field`).

**How to open.** **Specializations** › **Apply folder…** and pick the folder; mark an HSL swatch. With the MCP server, apply the folder to a project and call `render_marking` on it.

**What you can see.**

- The frame is `hsl(210, 100%, 50%)` (`#0080FF`), the right square `hsla(0, 100%, 50%, 0.5)` (about `#804080` over the frame) and the left one is white with a `hsl(120, 100%, 25%)` stroke (`#008000`, 4 wide, inside).
- The app and the MCP PNG paint the same colors: the PNG reads colors with the model's one reader, which understands `hsl()` and `hsla()`.
- The package validates with no error and no warning: `hsl()` is a color of the format. A literal such as `red` would be the warning `component.colorUnknown`.
- The Brand badge icon has a linear gradient `fill` from `[0, 0]` to `[24, 0]` (red to blue), a radial gradient in the middle and a `clip`; the clip is a circle of radius 12 at the center, as the file says. A node `color` does not tint the gradient paths.
- The icons file is `formatVersion` 4: the gradient `fill` and the `clip` are only allowed there (`only allowed with formatVersion 4` below it).
- The Masked field's `mask` and `keyboard` are not drawn and have no `code` entry, and the package still validates with no warning: `codeOnly: true` (specialization `formatVersion` 24) says they are deliberately non-visual. Remove the key from both and `validate_library` gives two `library.fieldUnused` warnings; add `mask` to the drawing and it gives `library.codeOnlyDrawn`.
- Put two Expand items inside an Expand row (a marking inside the row's rectangle) and give them `weight` 1 and 2: the layout gives them the free width in proportion, so the second one is about twice as wide as the first (a gap of 8 and padding of 8 stay). With the `weight` empty the item keeps its width, and `fit_marking` on a weighted item never changes the width the weight owns. A component whose `sizing` is `fill` on the main axis counts as a `weight` of 1 (`docs/COMPONENT-FORMAT.md#sizing`).
- The `migrations` of the package show `add-field`: `tint` is removed in version 2 and added again in version 3, with another meaning. Each version is checked with its own fields, so the file validates with no error. Take the `add-field` step out and `validate_library` gives `the field "tint" still exists in the type`. An update of a project from version 1 clears the old `tint` values (the `remove-field`), and the `add-field` step moves nothing.

**Scripts.** Added with the stage's script (the last phase).

### `examples/libraries/touch-targets/`

**What it is.** The example of the **intended overflow and absolute children** stage (#2913): three types (a layer `targets`). **Top bar** (`top-bar`, 360 × 44, field `title`): a `row` root with `clip: false`, a title and two 48 × 48 action frames, each with a 24 circle, flagged `overflow: "intended"`. **List item** (`list-item`, 360 wide, `hug` height, fields `title` and `supporting`): a padded `body` column, a state-layer `rect` with `position: "absolute"` and `anchors` on all four sides, and a 24 × 24 trailing frame holding a 48 × 48 touch area, centered and `overflow: "intended"`. **Touch row** (`touch-row`, 320 × 40): a 40 high slot `actions` with `childOverflow: "intended"` that accepts the package's own types.

**How to open.** **Specializations** › **Apply folder…** and pick the folder; mark a Top bar at 360 × 44. With the MCP server, apply the folder to a project and call `render_marking` on it.

**What you can see.**

- The 48 actions are drawn past the 44 bar, above and below. The app shows no "The component does not fit" pending item and no `drawing` line in the problem report (**Settings** › **About** › **Copy**): only `validate_library` reports an intended overflow, as the warning `overflow intended: <frame>`. The package validates with no error and exactly four such warnings (the Top bar's and the List item's preview and example).
- The List item is 72 high (16 + two 20 texts + 16): the state layer covers the whole box (the padding does not apply to it) and does not grow the item. In an `rtl` container the touch area moves to the left edge.
- A 48 × 48 child marking in the Touch row's 40 high slot gives no pending item; without `childOverflow` the item reads `content larger than the box: slot actions`.

**Scripts.** R54 in `docs/TESTING.md` ("Intended overflow and absolute children").

### `examples/libraries/nested-lists/`

**What it is.** The example of the **nested tables** stage (#4119): three types (a layer `lists`), specialization `formatVersion` 34 and components at `formatVersion` 4. **Variations** (`variations`, a product block): the `variations` table has `section`, `label` and a nested `options` table (2 levels), and an `enum` `state` at both levels (`enabled` or `disabled`, then `available`, `selected` or `unavailable`). **Option dots** (`option-dots`): one dot per option, the inner component that Variations feeds with `{ "$field": "options" }` from inside its `repeat`. **Menu** (`menu`): `sections` → `items` → `subitems` (3 levels), where the sub-items carry `tags` (`menu-leaf`) and a `rowLabel`, and the `highlight` field is a `ref` that accepts that tag. Each type has an example and a preview with rows at every level.

**How to open.** **Specializations** › **Apply folder…** and pick the folder; mark a Variations or a Menu and open its table in the Table window. With the MCP server, apply the folder to a project and call `render_marking`, or read it with `list_reference_libraries` (`id` `nested-lists`) and `get_reference_file`.

**What you can see.**

- Variations draws a row per section with a chip per option (a `repeat` inside a `repeat`: `$field` reads the option first and then the section) and, at the end of the row, the dots of the same options drawn by the Option dots component. Menu draws three nested `repeat`s.
- In the Table window, a section's **Options** opens the child pane; the path names the section, and adding, editing and dragging an option redraws the canvas.
- A row of any level is cited with an address that gains a `/f/<column>/r/<row>` pair per level (`…/f/variations/r/<c>/f/options/r/<c>`). The `highlight` picker of the Menu lists the tagged sub-items as `<item> › <sub-item>`.
- The package validates with no error and no warning (`highlight` is `codeOnly`: no drawing reads it), and each example draws with no `engine.*` warning (`tests/examples/nestedListsLibrary.test.ts`).

**Scripts.** R94 in `docs/TESTING.md` ("Nested tables").

### `examples/libraries/composite-props/`

**What it is.** The example of the **object fields** stage (#4557): two types (a layer `props`), specialization `formatVersion` 35 and components at `formatVersion` 4. **Avatar** (`avatar`): `variant` is a polymorphic object (`kind` is `initial`, `photo` or `icon`; `category` and `label` show for `initial`, `url` is required while `photo`, `icon` shows for `icon`), drawn with a `$switch` on `variant.kind` and the dotted `$field`s `variant.label`, `variant.url` (an `image`) and `variant.icon` (an `icon`); `form` is an object (`formId`, `fieldName`) whose `fieldName` carries `tags`, so the `linkedTo` `ref` lists it. **Product list** (`product-list`): `items` is a table whose `price` column is an object (`amount`, `currency`) and `filters` is an object that holds a table (`chips`), drawn by a `repeat` on `items` (reading `price.amount`) and a `repeat` on `filters.chips`. Each type has examples and a preview with values at every level.

**How to open.** **Specializations** › **Apply folder…** and pick the folder; mark an Avatar and a Product list and open Details. With the MCP server, apply the folder to a project and call `render_marking`, or read it with `list_reference_libraries` (`id` `composite-props`) and `get_reference_file`.

**What you can see.**

- Details shows `variant` as a collapsible section: the inner fields follow `kind`, a hidden one keeps its value, and `url` is a pending item while `kind` is `photo` and it is empty. Switching `kind` back and forth loses nothing.
- In the Table window the `price` cell shows a one-line summary and, with the row selected, a side pane edits the object; `filters` › `chips` opens as a level of the table.
- A subfield is cited with an address that repeats `/f/` per level (`…/a/<code>/f/variant/f/url`), and the `linkedTo` picker lists the `form.fieldName` of each avatar.
- The package validates with no error and no warning, and each example draws with no `engine.*` warning (`tests/examples/compositePropsLibrary.test.ts`).

**Scripts.** R111 in `docs/TESTING.md` ("Object fields").

### `examples/libraries/type-styles/`

**What it is.** The example of the **type styles** stage (#4147): one type, **Tag** (`tag`, a pill that hugs its content, 28 high), with the fields `label` (`string`), `variant` (`enum`, `solid` or `outline`), `color` (`color`), `icon` (`icon`), `notes` (`string`, `appearance: true`) and `legend` (a `table` with a `color` and an `icon` column). The icon set (`icons/icons.json`) has `dot`, `check` and `bell`. The type has two example `styles` (**Success** and **Warning**) and its document has a "Styles" section that explains them. The specialization is `formatVersion` 31.

**How to open.** **Specializations** › **Apply folder…** and pick the folder; mark a Tag. With the MCP server, apply the folder to a project and call `render_marking` on it, or read it with `list_reference_libraries` (`id` `type-styles`) and `get_reference_file`.

**What you can see.**

- The Tag draws its `color` (a filled pill in `solid`, only the border and the content in `outline`), its `icon` from the set and its `label`. When the annotation has a style, the tag also writes the style's name after the label (`{ "$field": "$style.name" }`); without a style that text is empty.
- `variant`, `color` and `icon` are **linked** in a style (the type's field types decide it: `enum`, `color` and `icon`), `label` is copied (a `string`), and `notes` is linked because it says `appearance: true`. The `legend` table is copied and `notes` and `legend` are `codeOnly`: no drawing reads them, and the package still validates with no warning.
- The two `styles` are suggestions: they do not enter a project by themselves. An agent reads them with `get_specialization` and the type's document, and proposes them to the person (`docs/AGENT-GUIDE.md`, "Styles and settings").
- The package validates with no error and no warning, and each example style draws with no warning (`tests/examples/typeStylesLibrary.test.ts`).

**Scripts.** R95 in `docs/TESTING.md` ("Type styles and icon packs").

### `examples/libraries/data-model/`

**What it is.** The example of the **file formats** (`fileFormats`, `formatVersion` 20) for a specialization **without components**: the data model of a service. Two types, **Class** (the `attributes` table: name, type, required, example) and **Endpoint** (method, path, request, response, timeout), and two formats, each one a plugin with `generate` and `parse`: **OpenAPI** (`yaml`, OpenAPI 3.0.3: the classes become `components.schemas`, the endpoints become `paths`) and **Attributes CSV** (`csv`, one line per attribute of each class).

**How to open.** **Specializations** › **Apply folder…** and pick the folder (the app only reads the declaration and copies the plugins with the package; running a plugin is in the MCP). With the MCP server, apply the folder to a project and call `export_format` (`data-model/openapi` or `data-model/attributes-csv`) to get the text, or the `import_format` operation with `examples/shop.openapi.yaml` or `examples/shop.attributes.csv` to create the classes and endpoints.

**What you can see.**

- The format declaration (`fileFormats`): `id`, `name`, `extension`, `plugin`, `contract`, `description` and `examples`, scope `project`, and the plugins as classic scripts with the YAML reader and writer written inside (no dependency).
- Both directions: `export_format` writes the project as OpenAPI YAML or CSV, and `import_format` reads the file back. New items go to a container with no image named after `info.title` (the CSV: "Data model"); re-reading a file updates the annotations it matches (classes by `name`, endpoints by `method` and `path`) and never deletes.
- One example per format (`examples/shop.openapi.yaml`, `examples/shop.attributes.csv`) that round-trips: `validate_library` reads each one into an empty project and generates it back, and the text must be the same. The CSV has a quoted comma (`"Doe, Jane"`).

**Scripts.** R32.

### `examples/libraries/measured/`

**What it is.** The example of the **`dom`** file format (plugin `plugins/dom.js`, parse only, scope `container`): the rectangle tree of a page (measured in a browser) becomes markings, matching each node to a type through the `sources` (system `dom`). The file is the bare measured tree or `{ tree, scale?, offset? }`. Two types: **Card** and **Button** (fields `label` and `tone`). The example file is `examples/page.measured.json`, inside the library folder.

**How to open.** **Specializations** › **Apply folder…** and pick the folder. In an open container, use **Import from a format** and pick `measured/dom` with `examples/page.measured.json`; through the MCP, the `import_format` op (`format` `measured/dom`, with `file` and `container`). `import_measured` only works for specializations up to `formatVersion` 21.

**What you can see.**

- The plugin matches nodes by `id`, then each class, then `type` against the `name` of the types' `sources` (system `dom`).
- Fields read through the `props` `path`, with `values` on the enum (`danger` becomes `error`).
- The root node and the `x-mysterious` node have no type: they become a warning and are ignored, and the children carry on. A node smaller than its component's minimum size makes the whole import refuse (unlike `import_measured`, which skips it with a note).
- Membership comes from geometry: the buttons end up inside the card because their rectangle fits inside it.

**Scripts.** R25.58 and following.

### `examples/libraries/drawing-extras/`

**What it is.** The example of the **drawing extras** of the component format: radial and angular gradients in a node's `fill`, the inner shadow of `shadow`, the images of the library package in an `image` node's `src` and the grid with tracks of different sizes. Four types. **Gradients** (fields `kind`, `from` and `to`) draws four swatches: the main one changes its gradient type with `kind`, and the other three always show a radial, an angular and a linear gradient side by side. **Inner shadow** (fields `text` and `accent`) draws a sunken text field, a raised button and a pressed button. **Logo** (fields `variant` and `source`) draws three package images side by side: a fixed one, one chosen by `variant` and one named by `source`. **Uneven grid** (fields `title`, `subtitle`, `trailing` and `accent`) draws a list row whose columns are `[56, "1fr", "hug"]` (a fixed leading square, a text column that takes what is left and a trailing text that hugs) and a 12-column grid of twelve `"1fr"` tracks whose cells use `span` (8 + 4, 4 + 4 + 4 and 3 + 3 + 3 + 3). The package has an `images/` folder with three 96 x 96 px files (`logo.png`, `photo.jpg` and `pattern.webp`), each with four flat-color quadrants (top left, top right, bottom left, bottom right: `logo.png` `#E53935`, `#43A047`, `#1E88E5`, `#FDD835`; `photo.jpg` `#8E24AA`, `#00ACC1`, `#FB8C00`, `#6D4C41`, close because JPEG is lossy; `pattern.webp` `#212121`, `#F5F5F5`, `#F06292`, `#26A69A`); they are copied with the library, so applying the folder brings the images along.

**How to open.** **Specializations** › **Apply folder…** and pick the folder. Mark a Gradients and change `kind`, `from` and `to`; mark an Inner shadow and change `text` and `accent`; mark a Logo and change `variant` (`png`, `jpeg` or `webp`) and `source` (one of the three paths); mark an Uneven grid and lengthen `title`, `subtitle` and `trailing`, which only move the middle column (the leading square stays 56 px wide and the trailing text keeps its own width).

**What you can see.**

- The radial gradient (`type: "radial"`, `center`, `radius`): a circle, with the last color continuing beyond the radius.
- The angular gradient (`type: "angular"`, `center`, `angle`): a clockwise sweep that starts at `angle` degrees (0 is to the right).
- The linear gradient next to them, to compare the three types.
- A gradient as the result of a `$switch` in `fill` (the main swatch), with the stop colors read from fields (`$field`).
- The inner shadow (`shadow.inner: true`, like CSS `inset`): a sunken field with one inner shadow and a pressed button with a list of two, clipped by the rounded outline, next to a raised button with an ordinary outer shadow.
- A package image cited three ways in `image.src`: a literal path (`images/logo.png`), a `$switch` over an `enum` field whose every result is a path, and `{ "$field": "source" }` whose value is a path. The three formats (PNG, JPEG and WebP) are drawn with `fit` `cover` and `contain` and a `cornerRadius`, with no network and no consent.
- The grid with uneven tracks (`columns` as a list of px, `"<n>fr"` and `"hug"`): the list row's three column sizes, and the 12-column grid whose children occupy several tracks with `span`.
- The validator checks the cited images: they exist, their content matches the extension, and each is at most 1 MB and 2048 px.

**Scripts.** R42 in `docs/TESTING.md` ("Component drawing extras"): it copies the package, validates it and three broken copies, applies it to a folder project and probes the pixels of the four components in the app and in the MCP's PNG.

### `examples/libraries/drawing-fidelity/`

**What it is.** The example of the **drawing fidelity** keys of the component format, which the stage grows phase by phase. Today it shows an expression in the positions that only took a literal (each item of a `cornerRadius` list, `image.fit` and the shadow numbers `x`, `y`, `blur` and `spread`), partial `sides` that follow the corner radius, `stroke.cornerRadius`, `overlay` (a node drawn above the child markings) and `backdropBlur` (a blur of what is drawn under a node). Eight types. **Corner card** (fields `top` and `bottom`, each `round` or `square`) draws a 160 x 96 card whose four corner radii are four `$switch` items, 16 or 0: round on top and square below by default. **Photo** (field `fit`: `cover`, `contain`, `fill` or `none`) draws the package image in a 160 x 96 box with `fit` read from the field. **Signal** (field `size`: `s`, `m` or `l`) draws a round indicator with a ring icon (an `evenodd` hole) on top, whose outer shadow `y` and `blur` are two `$switch` over `size`. The package has `images/photo.png` (96 x 48 px; four flat-color quadrants, top left, top right, bottom left, bottom right: `#EF4444`, `#22C55E`, `#2563EB`, `#F59E0B`) and the icon set `icons/icons.json` with the `signal` icon. **Divider** (field `elevated`: `true` or `false`) draws a 200 x 16 pill (`cornerRadius` 8) with a 2 px `#1F2937` stroke on `sides: ["bottom"]`: the stroke follows the two bottom arcs and tapers to 0 at the sides' tangent points. **Link** (field `focused`: `true` or `false`) draws a link whose focus ring is a `rect` with radius 0 and `stroke.cornerRadius` 4 (`inside`, 2 px wide, `offset` 2): 4 px round outside and 2 px inside. **Scroll** (no fields) draws a 200 x 240 area with a `column` slot named `content` and a 4 x 80 `#6B7280` scrollbar on the right edge, with `overlay: true`. **Header** (no fields) draws a 200 x 240 area with a `column` slot named `content` and a 200 x 56 `#FFFFFFB3` bar at the top with `overlay: true` and `backdropBlur` 16: the bar blurs what is drawn under it. **Block** (field `color`: `blue`, `green` or `amber`) draws a 200 x 48 bar whose width is `fill`.

**How to open.** **Specializations** › **Apply folder…** and pick the folder. Mark a Corner card and change `top` and `bottom`; mark a Photo and change `fit` (the 2:1 image in a 5:3 box shows the four fits apart); mark a Signal and change `size`; mark a Divider and a Link and change `elevated` and `focused`; mark a Scroll and then a Block inside it that is as wide as the Scroll, and change the Block's `color`.

**What you can see.**

- Each corner of the card follows its own expression: the top pair changes with `top`, the bottom pair with `bottom`.
- The same image with each `fit`: `cover` crops the sides, `contain` leaves bands above and below, `fill` stretches, `none` keeps 96 x 48 in the middle.
- The shadow of the Signal grows with `size` (y 2, 4 or 8; blur 4, 8 or 16), with no repeated node per size.
- The Divider's bottom stroke curves up around the pill's ends and thins to nothing, like a CSS border next to a 0-width one, in the app, the viewer and the PNG alike.
- The Link's focus ring has its own radius (4 outside, 2 inside) although the box has radius 0.
- The ring icon of the Signal has an inner shadow: it darkens the edges of the ring's band, inside its outline, and never the hole or the outside.
- In the MCP's PNG (`render_marking`, `render_container`) the Scroll's scrollbar is drawn above the Block that covers it; in the app and the viewer it still draws in place for now.
- A result outside the allowed set (a negative radius or blur, a text that is not a fit) draws the default and the drawing warns with `invalid value in <key>`.

**Scripts.** None yet: the stage's test script comes with its last phase.

## Single-file specializations (`examples/specs/`)

To apply a loose file: **Specializations** › **Apply specialization…**. The two main ones also come from the app itself, in **Help** (F1) › **Downloads**. Through the MCP: `validate_specialization` and `apply_specialization`.

### `examples/specs/sdui.json`

**What it is.** The SDUI specialization, `formatVersion` 12: components of a server-described interface (Button, Input, Text, Image), events (Action, Feedback and Validation) and screens. The event trigger (Click, Press, Change) is its **role** on the component, not a type.

**What you can see.**

- Three platforms (Android, iOS and BFF), each with `repo`, `urlTemplate` and `ref`, and the `code` of each type on them (`symbol`, `path`, `params`, `values` and `notes`). In Details, the **Definition** row has **Open in repository** and **Copy path**.
- Relations between layers: the Button accepts as children the events of the Interaction group, by **clause** (`allowedChildren: [{ "layer": "events", "groups": ["interaction"] }]`), and the Input accepts those of the Data group; the events require an owner (`requiresOwner`) and the Events layer has `groups`.
- Roles on the link: `childRoles` (Click and Press on the Button, Change on the Input) with `childRolesLabel: "Trigger"`; the child annotation stores the role (`parentRole`) and the owner's "+ Link…" creates the event already in the role.
- Document in an external repository: `docRepos` and the Button's `doc` as an object (`{ "repo", "path" }`).
- Version contract: v4 swaps `onClick`, `onHold` and `onChange` for `action`, `feedback` and `validation` (`migrations`, three `rename-type`) and gives a role to the links that came without one (four `set-role` with `childType`: `click`, `hold` and `change`). Whoever updates from v3 to v4 gets the links with a role and no pending item; whoever is already on v4 keeps the `missing-role` pending item, fixed by hand.
- Strong reference: the `data` field of the Input and of the Text is a `ref` that accepts the `data-field` tag or a free annotation (`accepts`).
- The value types `string`, `number`, `enum` (with a default value) and `table` (the `parameters` of the Action), and required fields.
- A file without a library: it has no component and no document.

**Scripts.** R1.3, R1.16, R3 (R3.1 to R3.9), R8, R19 and R20.

### `examples/specs/roles-migration.json`

**What it is.** A small specialization, `formatVersion` 12, at version 2, only to show the role steps that SDUI does not use: what changed in the `childRoles` from version 1 to 2 and how the migration covers each change. Two components (Button and Slider) with the Interaction event type as a child.

**What you can see.**

- `rename-role`: the Button's `tap` role becomes `click` (which already existed in version 1, so the two **merge**).
- `remove-role` with `mode` `clear`: the Button's `hold` role goes away and the children stay linked, with no role (loss `cleared-role` and pending item `missing-role`).
- `remove-role` with `mode` `unlink`: the Slider's `drag` role goes away and the children are unlinked (loss `unlinked` and pending item `missing-owner`).

**How to open.** **Specializations** › **Update version…** on a project that has version 1 (written in R19), or `plan_library_update` through the MCP.

**Scripts.** R19 (role update steps).

### `examples/specs/data-model.json`

**What it is.** The Data model, `formatVersion` 1, the simplest format: two layers, Classes and Endpoints.

**What you can see.**

- The `date` type (`reviewedAt`, a `YYYY-MM-DD` date) and the `number` with a default value (`version`, `timeoutMs`).
- The `attributes` table with the `data-field` tag and `rowLabel`: each row becomes a reference target, which the SDUI `data` field accepts.
- A specialization without platforms, without `code` and without a library: it is `formatVersion` 1.

**Scripts.** R1.3 and R8.

## Ready-made projects and zips (`examples/`)

### `examples/full-example/` and `examples/full-example.zip`

**What it is.** The app's example project, with four screens, and the source of the interactive guide. The folder and the zip have the same content; the zip is what the guide links to.

**How to open.** Download `examples/full-example.zip` from the repository and use **Open zip** on the home screen (it only saves a copy **On this device**, nothing in a folder), or **Open folder** on the folder (on a fresh clone, run `npm run build:example` first: it materializes `specs/`, which is not versioned). The app does not embed the example. The guide: the **Interactive guide** link on the home screen and in **Help**. The guide is bilingual (en-US and pt-BR) and is published at `guide/` (`public/guide/`; the old `guia/` address redirects).

**What you can see.**

- Four screens side by side: Sign up and Login (with a photo), Settings and Order details (a container without a photo, with `material3-compose` components drawn with the annotations' texts).
- Ten layers and four applied specializations: SDUI, Data model, `material3-compose` (one layer for the layout, with Row and Column, and another for the components) and Notes. There are annotations of all the main types (Button, Input, Text, Action, Feedback, Validation, Screen, class and endpoint; the events already linked by role) and free ones (Model and Questions).
- Editing cases: a locked marking (**Title**), one with a position to review (**Age**, in **Incomplete**), a floating note from the notes library and the nested markings in the **Tree**.
- An open proposal, **Profile screen and Sign up tweak**, with ten changes to practice the review (the types are from `material3-compose`: `top-app-bar`, `list-item` and `button`): accept, reject with a note and apply.
- Three **comments** in `comments/` (made-up names and emails, `example.com`): one opened by the agent on the **style** field of the **Register** button, which waits for you and cites other markings; one on the **Save** marking, which waits for the agent; and a resolved one, on **Manage plan**. Open the **Comments** window (`Ctrl+Shift+0`) and turn on **Comments** in the panel of the eye to see the pins. The guide has a text step about them.
- The continuous layout on a Row with chips and the **Preferences** Column with the two Switches and the Checkbox inside, the **Catalog** with the **Palette**.

**Scripts.** R11 and R22.

### `examples/proposal-example.zip`

**What it is.** The **Shop** project with an agent's proposal to review.

**How to open.** **Open zip** with the file. Then **Proposals** (`Ctrl+Shift+7`) › **Review**.

**What you can see.**

- The proposal **Checkout from the design**: creates the Events layer and the **Confirmation** image (with the **Success message** marking), swaps the Cart image, renames the **Header**, moves the **Pay button**, creates the **Coupon field** (with an Input annotation), removes the **Promotion banner** and touches annotations.
- The **Current** × **Proposed** view, the decision marks, the name conflict (rename before reviewing), the lock on the locked **Pay button**, the note to the agent, **Apply accepted** and the one-step undo.
- **Export** with the proposal open and **Delete proposal…**.

**Scripts.** R4, R6 and R8.

### `examples/proposal-components.zip`

**What it is.** The **Screens** project (a blank 360 × 800 screen with `material3-compose` applied) and an open proposal that creates `button` components. The zip carries the applied package (`specs/material3-compose/`) and a copy of it, with another id (`m3new`), in the proposal's package.

**How to open.** **Open zip** with the file; **Proposals** › **Review** on **New components**.

**What you can see.** In the **Proposed** view, the components the proposal creates, drawn with the created mark, in each review case: the changed **Existing** (the Label `Old` becomes `New value`), **Pending**, **Accepted**, **Rejected** (only the dotted ghost, in both views), **Invalid** (a 3 × 3 rectangle), **Unlabeled** (a required field is missing) and **From the package** (a type that only exists in the proposal's package, which is not written to `specs/`). Also the legend of the marks, in both languages.

**Scripts.** R13.

### `examples/suggestions-kotlin.zip`

**What it is.** The **Kotlin suggestions** project: a plain image and two data classes from the Kotlin library, **User** and **Address**.

**How to open.** **Open zip** with the file. Select **User** and open **Details** (`Ctrl+Shift+3`).

**What you can see.**

- The suggestions list when typing in the **Type** column of **Properties** (24 types such as `String`, `Int` and `List`), which does not restrict the value: `String?` and `List<Address>` are accepted.
- The `active` property with an empty **Type**, to practice.
- The mapped targets in the list: **Address** shows up before the fixed suggestions, and choosing it saves the text and the **Mapped type** together, undone with one `Ctrl+Z`.

**Scripts.** R14.

### `examples/relations-kotlin.zip`

**What it is.** The **Kotlin Relations** project: one container with a plain background (the `surface` token) and twelve Kotlin cards in six pairs, joined by six named arrows that carry the **Relation** annotation of the Kotlin library (version 6): `extends`, `implements`, `items · 1..*`, `players · 0..*`, `customer · 1` and `uses`.

**How to open.** **Open zip** with the file. Select an arrow and open **Details** (`Ctrl+Shift+3`).

**What you can see.**

- Each arrow drawn with the look of its **Kind**: a solid line with a hollow triangle (`extends`), the same dashed (`implements`), a filled diamond (`composition`), a hollow diamond (`aggregation`), a dot with an open arrow (`association`) and the same dashed (`dependency`), in the red, purple and slate of the library's tokens.
- The arrow's name as its label, with the chip border in the relation's color.
- Changing the **Kind** of an arrow changes its look at once; the project's or the container's drawing mode (`light` or `dark`) changes the colors.

**Scripts.** R100.

### `examples/material3-compose.zip`

**What it is.** The `libraries/material3-compose/` package zipped, with the content at the root of the zip. It is for people who cannot pick a folder.

**How to open.** **Specializations** › **Apply zip…**; or **Open library** (the button opens the zip picker when there is no folder); or `validate_library` through the MCP.

**What you can see.** The same as `libraries/material3-compose/`, described above, in a single file. A test checks that the zip equals the folder.

**Scripts.** R17.

### `examples/workspace/`

**What it is.** The skeleton of a central folder of mappings to work with an AI agent: the MCP server, the roots, the `spec-author` skill and the instructions (`AGENTS.md`) for any MCP client.

**How to open.** Copy the folder wherever you want, run `./setup.sh` (to update an old workspace, the transition line is in the folder's `README.md`) and open the folder in the agent (Claude Code, Cursor, Gemini CLI, Copilot or Codex). The projects live in `projects/` and the specializations in `specializations/`.

**What you can see.**

- The `setup.sh`, which downloads `tools/mapping-mcp.js`, the `spec-author` skill and the `AGENTS.md` rules block (between the `mapping:begin` and `mapping:end` markers) from the latest release, checks the `sha256` of everything before replacing any file and updates itself (`--no-self-update` turns it off). Running it again updates, without touching `projects/`, `specializations/` (or the old `projetos/` and `especializacoes/`, which it never moves) or what you wrote outside the block.
- One configuration file per tool (`.mcp.json`, `.cursor/mcp.json` and the others), all pointing to the same command with the two roots.
- The `AGENTS.md` with the "What these mappings are for" section for the person to fill in, and the `CLAUDE.md` that imports it.
- How to work from the code's repository (`get_code_hints`, `find_by_code`).

**Scripts.** None. Section 6 of the tester's guide sets up the MCP server separately, without this folder.

## Where to see each feature

When one exists, the example is from `libraries/`. The features of the file format plugin with components, of `sources` and of migration are in `sdui-backend`; the ones that depend on a font file and on italics (`fonts[].style`) have no example, by the owner's decision (the font is fixed in the mobile client, outside SDUI; they are in `EXCEPTIONS` of the test `tests/examples/featureCoverage.test.ts`, which says which example covers each key and each value).

### Specialization

| Feature                                                                                 | Where to see it                                                                                                           |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `string`                                                                                | Note: `text` (`notes`); Class: `name` (`kotlin`)                                                                          |
| `number`                                                                                | `surface.tonalElevation` (`material3-compose`); `endpoint.timeoutMs` (`data-model.json`)                                  |
| `date`                                                                                  | `class.reviewedAt` (`data-model.json`); `since` column of `endpoint.params` (`sdui-backend`)                              |
| `enum` and boolean as `enum`                                                            | `button.enabled` and `button.style` (`material3-compose`); class visibility (`kotlin`)                                    |
| `table`                                                                                 | Note: `rows` (`notes`); Properties and Functions (`kotlin`); `action.parameters` (`sdui.json`)                            |
| `ref` and `accepts`                                                                     | `outer` and **Mapped type** (`kotlin`); `input.data` with `free` (`sdui.json`)                                            |
| `color` field and `color` table column                                                  | Tag `color` and the `legend` column `color` (`type-styles`)                                                               |
| `icon` field and `icon` table column                                                    | Tag `icon` and the `legend` column `icon` (`type-styles`)                                                                 |
| `appearance` on a field (linked or copied)                                              | Tag `notes` (`type-styles`)                                                                                               |
| `styles` on a type (example styles)                                                     | Tag: **Success** and **Warning** (`type-styles`)                                                                          |
| `$style.name` in a component                                                            | Tag, the text after the label (`type-styles`)                                                                             |
| Tags (`tags`) and `rowLabel`                                                            | Properties with `data-field` and `kotlin-property` (`kotlin`); `class.attributes` (`data-model.json`)                     |
| `suggestions`                                                                           | **Type** column of Properties (`kotlin`)                                                                                  |
| `linkedRef`                                                                             | **Type** columns of Properties and Supertypes (`kotlin`); `examples/suggestions-kotlin.zip` shows the use                 |
| Relations: `allowedChildren` and `requiresOwner`                                        | `button` and `action` (`sdui.json`)                                                                                       |
| References between types                                                                | **Declared in** and **Supertypes** (`kotlin`); `input.data` points to the Data model (`sdui.json` with `data-model.json`) |
| `platforms` and `repo` (`url`, `urlTemplate`, `ref`)                                    | `compose` pinned to a commit (`material3-compose`); `android`, `ios` and `bff` (`sdui.json`)                              |
| `code`: `symbol`, `path`, `params`, `values`, `notes`                                   | All types (`material3-compose`); `button` and `input` on three platforms (`sdui.json`)                                    |
| `variants` in `code`                                                                    | `button.style` and 25 other types (`material3-compose`); the variants table in the Catalog                                |
| `containers` (ready-made sizes)                                                         | Phone, Large phone, Tablet and Desktop (`material3-compose`); `background` on Phone (`sdui-backend`)                      |
| `containerClasses` (chosen and computed sets) and `classes` on a ready-made size        | `platform` and `window`; Phone and Web desktop (`sdui-backend`)                                                           |
| `appliesIn` (classes a type is meant for)                                               | Bottom sheet and FAB (`sdui-backend`)                                                                                     |
| `$container.*` in a component                                                           | `sdui-column` padding by `$container.window` (`sdui-backend`)                                                             |
| `documents` (library documents)                                                         | `docs/conventions.md` (`analytics`), under **Documents** in the Catalog                                                   |
| `tokens` as named values (`$value` wrapper, alias) and `$tokens` in `suggestions`       | The `events` group (`analytics`)                                                                                          |
| `accessibility.variants` (role per case)                                                | `sdui-button` `mode` `link` (`sdui-backend`)                                                                              |
| `fonts`                                                                                 | Roboto 400 and 500 as `.woff2` (`material3-compose`)                                                                      |
| Floating type (`floating`)                                                              | Note (`notes`); Event (`analytics`)                                                                                       |
| `appliesTo`                                                                             | Transition, arrow only (`analytics`); Endpoint, marking only (`sdui-backend`)                                             |
| `arrows` on a type that applies to arrows (`line`, `start`, `end`, `color`, `variants`) | Relation (`kotlin`); `examples/relations-kotlin.zip`                                                                      |
| `patterns` (screen patterns: a pattern file and a document each, `appliesIn`)           | `list-detail`, `supporting-pane`, `feed` and three compact ones (`material3-compose`)                                     |
| `component`, `doc` and `examples` (library package)                                     | All the folders in `libraries/` and `analytics`                                                                           |
| `sources` (plain data for a plugin) and a file format with components                   | `sdui-backend`                                                                                                            |
| `dom` file format (measured layout)                                                     | `measured`                                                                                                                |
| `migrations`                                                                            | `sdui-backend`; `sdui.json` and `roles-migration.json` (role steps)                                                       |
| `formatVersion` 1                                                                       | `data-model.json`                                                                                                         |
| `formatVersion` 4 and 5                                                                 | `sdui-backend` (4); `sdui.json` (5)                                                                                       |
| `formatVersion` 6 to 9                                                                  | `notes` and `analytics` (7); `kotlin` (8); `material3-compose` (9)                                                        |
| `formatVersion` 2 and 3                                                                 | No example of its own: the app accepts them, and a specialization 1 is a 2 without platforms                              |

### Component

| Feature                                                                             | Where to see it                                                                                                                                   |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frame` and `text`                                                                  | All components                                                                                                                                    |
| `rect`                                                                              | Divider and Checkbox (`material3-compose`); the class card (`kotlin`)                                                                             |
| `ellipse`                                                                           | Switch, Radio button, Slider and Progress indicator (`material3-compose`)                                                                         |
| `path`                                                                              | Icons of the Button, the Checkbox, the Chip and others (`material3-compose`)                                                                      |
| `image`                                                                             | Image, Card, List item and Carousel (`material3-compose`)                                                                                         |
| `slot`                                                                              | Box, Column, Row, Scaffold and others (`material3-compose`)                                                                                       |
| `repeat`                                                                            | Note (`notes`); Properties (`kotlin`); Event (`analytics`); Navigation bar, Tabs and Carousel (`material3-compose`)                               |
| Layout `row`, `column` and `none`                                                   | `row` and `column` in all libraries; `none` in the Box (`material3-compose`)                                                                      |
| `gap`, `padding` (number, pair and four sides)                                      | Number in all; pair and four sides (`material3-compose`)                                                                                          |
| `align` and `justify`                                                               | `align` `start`, `center` and `stretch`; `justify` `start`, `center`, `end` and `space-between` (`material3-compose`: Tabs, Alert dialog, Slider) |
| Node size: px, `fill`, `hug` and `%`                                                | px, `fill` and `hug` in all; `%` in the Slider and the Short navigation bar (`material3-compose`)                                                 |
| `size`, `minSize` and `sizing`                                                      | All components; official `minSize` only in the Button, FAB, Text field and others (`material3-compose`)                                           |
| Anchors (`anchors`)                                                                 | `left`, `right`, `top`, `bottom`, `centerX` and `centerY` (`material3-compose`: FAB, Pull to refresh)                                             |
| `overflow: "intended"` on a node and `childOverflow` on a slot                      | Top bar and List item; Touch row (`touch-targets`)                                                                                                |
| `position: "absolute"` (a child out of the flow)                                    | List item state layer (`touch-targets`)                                                                                                           |
| `component` node, its `values` and `provide`                                        | Icon button, with `glyph`, `spinner` and `badge` (`composition`)                                                                                  |
| Corner anchor (`anchor.align: "corner-end"`)                                        | Badge root (`composition`)                                                                                                                        |
| Icon `fillRule` (icons file `formatVersion` 3)                                      | Icon holes (`drawing-keys`)                                                                                                                       |
| Letter spacing in percent, `padding` items and `$token` in `sizing`                 | Tag (`drawing-keys`)                                                                                                                              |
| `scale` (drawing only, composes with an embedded `component`)                       | Pressed button (`drawing-keys`)                                                                                                                   |
| `filter.grayscale`                                                                  | Flag (`drawing-keys`)                                                                                                                             |
| Radial and angular gradients in `fill`, and a gradient from `$switch`               | Gradients (`drawing-extras`)                                                                                                                      |
| An expression in each `cornerRadius` item, in `image.fit` and in the shadow numbers | Corner card, Photo and Signal (`drawing-fidelity`)                                                                                                |
| Partial `sides` that follow the radius, and `stroke.cornerRadius`                   | Divider and Link (`drawing-fidelity`)                                                                                                             |
| `overlay` (drawn above the child markings)                                          | Scroll and Block (`drawing-fidelity`)                                                                                                             |
| `backdropBlur` (blur of what is drawn under a node)                                 | Header (`drawing-fidelity`)                                                                                                                       |
| Inner shadow (`shadow.inner`), alone and in a list                                  | Inner shadow (`drawing-extras`)                                                                                                                   |
| Package images in `image.src`: literal path, `$switch` and `$field`                 | Logo (`drawing-extras`)                                                                                                                           |
| Grid with uneven tracks (`columns` as a list of px, `fr` and `hug`)                 | Uneven grid (`drawing-extras`)                                                                                                                    |
| Arc on `ellipse` (`startAngle`, `sweepAngle`)                                       | Spinner (`drawing-keys`)                                                                                                                          |
| Screen anchors and scrim                                                            | `sdui-scrim` and the roots with `anchor` and `margin` (`sdui-backend`)                                                                            |
| Expressions `$field`, `$if`, `$switch`                                              | `kotlin` and `material3-compose`; `$field` with `default` in both                                                                                 |
| `$concat`                                                                           | Class header (`kotlin`); Box, Column and Image (`material3-compose`)                                                                              |
| Conditions `$has`, `$eq`, `$not`, `$and`, `$or`                                     | `$has` in `notes`; all in `material3-compose`                                                                                                     |
| `visible`, `opacity`, `clip`                                                        | `visible` in `notes`; `opacity` in Surface; `clip` in the Box (`material3-compose`)                                                               |
| `fill`, gradient, `stroke`, `shadow`                                                | Color in all; gradient in the Carousel; `stroke` with `dash` and `align`; `shadow` in `notes` and `kotlin` (`material3-compose`)                  |
| `cornerRadius`                                                                      | Number in all; four corners (`material3-compose`)                                                                                                 |
| Text font: `size`, `weight`, `italic`                                               | All; `italic` in Text (`material3-compose`)                                                                                                       |
| `preview`                                                                           | All; in table form in `notes`, `kotlin` and `analytics`                                                                                           |

For a feature this table does not mention, run the coverage test (`npx vitest run tests/examples/featureCoverage.test.ts`): it says which example covers each key and each value.
