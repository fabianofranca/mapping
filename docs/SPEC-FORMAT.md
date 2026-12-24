# Specialization format (`formatVersion` 1 to 49)

The format of the file that defines layers and annotation types (and, in `formatVersion` 2, the code platforms and the instantiation code of the types; in 3, the external sources; in 4, the **library**: components, documents, examples, fonts, executable origins and the version contract; in 5, the repository of each platform; in 6, the ready-made container sizes; in 7, the floating type; in 8, the text suggestions; in 9, the code variants; in 10, the notices; in 11, the children by layer and group, the link roles and the document in an external repository; in 12, the role migration steps; in 13, the children of the layer itself; in 14, the whole annotation as the target of a `ref`; in 15, the design tokens; in 16, the call factories, formats and parameter paths (and, up to 44, the signature sheets); in 45, the end of the signature sheets and the `null` that removes a base entry in a `variants` case; in 17, the named slots; in 18, the accessibility; in 19, the `copy-field` migration step; in 20, the file formats; in 21, the container classes; in 22, the `sources` as plain data and the plugin of a file format in place of `origins`; in 23, the named values: axes, aliases, composite values and `$tokens` suggestions; in 24, `codeOnly` on a field; in 25, the decorative type; in 26, `except` in a slot's `accepts`, and the field groups and conditional display: `fieldGroups`, `group` and `visibleWhen`; in 27, the touch spacing: `touchTarget.spacing`; in 28, the completion rules: `completion`; in 29, the design guidance: `design` and `topics`; in 30, when to use a type: `usage`; in 31, the `color` and `icon` field types, `appearance` on a field and the example `styles` of a type; in 32, the screen patterns: `patterns`; in 33, the component page layout: `catalogPage`; in 34, the nested table; in 35, the object field; in 36, the arrow look: `arrows`; in 38, the free section of the component page: `notes` and `catalogPage.notesTitle`; in 39, the `person` field type and `mentions`; in 40, the arrow look on a type that applies to arrows, with `start`, `color` and `variants`). The "Help → Specializations" page of the app is a condensed version of this document (a test guarantees that the section titles and the code blocks match).

`formatVersion` 26 is 25 plus **`except` in a clause of a slot's `accepts`** (stage #2918): `{ "layer": "actions", "except": ["lazy-vertical-scroll"] }` takes the types of the layer (or of its groups) minus the listed ones, so a slot can accept a whole layer except some types. Version 26 also adds the **field groups and the conditional display** (stage #2918): `fieldGroups` on an annotation type, `group` on a top-level field and `visibleWhen` on a top-level field or on a group change only what the Details panel shows, so a long form can fold its parts and hide a field that only matters for a value of another (see "Field groups and conditional display"). Versions 1 to 25 are still accepted unchanged; `except` and the three keys are outside the version contract (see "Slots of the type (`slots`)" and "Version contract").

## What a specialization is

A **specialization** is a JSON file that defines **mandatory layers** and the **annotation types** that can be created in them. E.g. the **SDUI** specialization brings the Components layer (Button, Input…) and the Events layer (onClick, onHold…). When you create a Button, the keys are already defined and only the values are left to fill in.

- A project can apply **several** specializations, at any time.
- A specialization **does not cite another by name**. The link between them is made by **strong references** (type `ref`) that pick their targets by **tags**.
- The layers of a specialization only accept **typed** annotations, with no extra keys. Layers created by the user remain free.
- The applied specialization is **copied** to `specs/<id>.json` inside the project, which stays self-contained. The copy keeps the `formatVersion` it was applied with.
- `formatVersion` 12 is 11 plus three **role migration steps**, in `migrations`: `rename-role`, `remove-role` and `set-role` (see "Version contract" and "Link roles (childRoles)"). Before it, removing a role from `childRoles` left the annotations' `parentRole` pointing to a role that no longer exists; 12 treats that change as **breaking** and covers it with a step that renames, removes or fills in the role in the project's annotations. Version 12 is additive: versions 1 to 11 are still accepted unchanged, and each new step in an earlier version is the error `only allowed with formatVersion 12`, at the exact path. Only a specialization that declares one of these steps moves up to 12. A v11 that removes a type's role, or makes it required, without the step is rejected on update until it moves up to 12 with it.
- `formatVersion` 13 is 12 plus the **children of the layer itself**: `allowedChildren` now accepts the `{ layer }` clause with the owner's own layer and the id of a type in the same layer, including the type's own id (see "Children by layer and group"). With that, an event can own other events, each child in the role it links with (`childRoles`), and the **typed** annotation can have an owner in the same layer in the project (schema v15; the **free** one still only has an owner in another layer, and the cycle is still barred). Version 13 is additive: versions 1 to 12 are still accepted unchanged, and the layer or a type of the layer itself in `allowedChildren` in an earlier version is still the usual error (`children must be in another layer`). Only a specialization that declares a child of its own layer moves up to 13.
- `formatVersion` 14 is 13 plus the **whole annotation as a target**: the `accepts` of a `ref` field or column gains `annotations`, a list of type ids or `{ layer, groups? }` clauses of the **same specialization**, with the same syntax and the same resolver as `allowedChildren` (see "References and tags"). Version 14 is additive: versions 1 to 13 are still accepted unchanged, and `annotations` in an earlier version is the error `only allowed with formatVersion 14`, at the path `…accepts.annotations`. Only a specialization that declares `accepts.annotations` moves up to 14.
- `formatVersion` 15 is 14 plus the **design tokens**: the `tokens` key at the root declares named values (colors, radii, spacings, font families), simple or per mode (`light`/`dark`), which format 4 components read with `{ "$token": "name" }` (see "Design tokens"). Version 15 also brings the **icon set**: the `icons` key at the root points to a `.json` file in the package with the icons, which the `icon` node of format 4 components reads (see "Icon set"). Version 15 is additive: versions 1 to 14 are still accepted unchanged, and `tokens` or `icons` in an earlier version is the error `only allowed with formatVersion 15`, at the path of the key. Version 15 also brings `structural` on the annotation type: `structural: true` marks the type that **groups and does not draw** (a group, a section). It has no `component` (`structural` together with `component` is a validation error, at the path `structural`), its marking does not show the header with the name on the canvas, the outline appears only on mouse hover or when selected (like that of one that has a drawing) and it does not count as "without component" in any pending item; `structural` in an earlier version is the error `only allowed with formatVersion 15`, at the path `…annotationTypes[n].structural`. Version 15 also brings the **measured origin**: `origins[].kind` (`tree`, the default, or `measured`; see "Sources (sources)"); `kind` in an earlier version is the error `only allowed with formatVersion 15`, at the path `origins[n].kind`. Only a specialization that declares `tokens`, `icons`, `structural` or `kind: "measured"` moves up to 15.
- `formatVersion` 16 is 15 plus the **signatures and the field models**: the `code` of each platform (and each case of `variants`) can now cite a signature sheet (`signature`) and leave parameters out (`ignore`), link parameters to factories (`calls`) and format the value (`formats`); `params` now accepts the path `colors.containerColor` and the positional `#0`; the type's `sources` accept `signature`; and the root gains `fieldModels`. **Since 45 the sheet feature is gone**: `signature`, `ignore` (in `code`), `fieldModels` and `signature` in `sources` are accepted from 16 to 44 and never read; `calls`, `formats` and the path and positional `params` stay (see "Calls, formats and parameter paths"). Version 16 is additive: versions 1 to 15 are still accepted unchanged, and each new key in an earlier version is the error `only allowed with formatVersion 16`, at the exact path of the key. Before 16, `params` values with `.` or `#0` are opaque text, as they always were.
- `formatVersion` 17 is 16 plus the **named slots**: a type whose component has several slots (see `docs/COMPONENT-FORMAT.md`) can declare, in `slots`, what each slot accepts (`accepts`, with the same syntax as `allowedChildren`) and how many children it holds (`max`), and the `code` of each platform (and each `variants` case) can say which parameter receives each slot (`code.<platform>.slots`) (see "Slots of the type (`slots`)"). Version 17 is additive: versions 1 to 16 are still accepted unchanged, and each new key in an earlier version is the error `only allowed with formatVersion 17`, at the exact path of the key. Only a specialization that declares `slots` on a type or `slots` in a `code` moves up to 17.
- `formatVersion` 18 is 17 plus the **accessibility** (`accessibility`): at the root, the minimum touch target in component units; on a type, the accessibility `role`, the `label` (which fields give the accessible name), the `touchTarget` and the `parts` (icons and table items that come by field). The audit that reads them gives the pending item `accessible-label-missing` and the warnings `touch-target-small` and `touch-target-overlap` (see "Accessibility (`accessibility`)"). The keys are outside the version contract; before 18 they are the usual error `only allowed with formatVersion 18`.
- `formatVersion` 19 is 18 plus the **`copy-field` migration step**, in `migrations`: it copies the value of a field (or of a `table` column) into another one on the annotations that match a condition, so a library update can **split** one field into two without losing the values (see "Version contract"). Version 19 is additive: versions 1 to 18 are still accepted unchanged, and a `copy-field` step in an earlier version is the error `only allowed with formatVersion 19`, at the path `migrations[i].steps[j].op`. Only a specialization that declares the step moves up to 19.
- `formatVersion` 20 is 19 plus the **file formats** (`fileFormats`): at the root, a list of the file formats that the specialization knows how to read and write (`yaml`, `csv`, an OpenAPI document…), each one handled by a **plugin**, a `.js` file of the package (see "File formats (`formatVersion` 20)"). It makes the specialization a package. The key is outside the version contract; before 20 it is the usual error `only allowed with formatVersion 20`, at `fileFormats`. Version 20 is additive: versions 1 to 19 are still accepted unchanged, and `origins` stays as it was. Only a specialization that declares `fileFormats` moves up to 20.
- `formatVersion` 21 is 20 plus the **container classes**: `containerClasses` at the root (named sets of classes, **computed** from the container's size or **chosen** per container), `classes` on a ready-made size of `containers` (the choice the size carries) and `appliesIn` on the type (the classes the type is meant for); see "Container classes (`formatVersion` 21)" in the section "Containers (ready-made sizes)" and "What the type applies to". The keys are outside the version contract; before 21 each one is the usual error `only allowed with formatVersion 21`, at its own path. Version 21 also brings `accessibility.variants` on the type (the role and the label of an `enum` field's option; see "Role and label per case" in "Accessibility (`accessibility`)"), outside the version contract like the other keys, with the same error `only allowed with formatVersion 21` at `…accessibility.variants`. Version 21 is additive: versions 1 to 20 are still accepted unchanged. Only a specialization that declares one of these keys moves up to 21.
- `formatVersion` 22 is 21 plus **`sources` as plain data**: the plugin of a file format (`fileFormats`, version 20) replaces `origins`. `origins` at the root and `system` + `file` on a type example are refused, with `only allowed up to formatVersion 21` at the key; `path` on a field or column source and `slot` and `ignore` on a type source are valid for **any** `system`, as data that the plugins read (the core checks only the shape: `path` syntax with no `[*]`, `slot` against the component's slots at the package level, `ignore` with no repeats); a field or column source needs `name` or `path`; no `system` is executable. Versions 1 to 21 behave exactly as before. Only a specialization that declares `formatVersion` 22 gets these rules.
- `formatVersion` 23 is 22 plus the **named values** (stage #1900): in `tokens`, several independent mode `axes`, **aliases** (`{ "$token": "name" }`), **composite values** (an object of named fields), per-axis values (`{ "$axis": "theme", … }`) and the `{ "$value": … }` metadata wrapper (`$description`, `$group`, `$notices`); and, in `suggestions`, the `{ "$tokens": "<group>" }` item that expands to the text values of a group of tokens. Versions 1 to 22 behave exactly as before: a library of 15 to 22 moves to 23 unchanged, and a 23 that does not use any of this reads as a 22. Only a specialization that declares `formatVersion` 23 gets these rules (see "Design tokens" and "Suggestions").
- `formatVersion` 24 is 23 plus **`codeOnly: true` on a field** (stage #2829): a deliberately non-visual property, such as the mask or the keyboard type of a text input, that only the code uses. The library validator does not warn that the drawing leaves it out (`library.fieldOnlyInCode`, or `library.fieldUnused` when the code does not use it either) and warns if the drawing uses it (`library.codeOnlyDrawn`; see "Library validation"). It is valid only on a top-level field, never on a `table` column; before 24 it is `only allowed with formatVersion 24`. Versions 1 to 23 are still accepted unchanged, and adding or removing `codeOnly` is additive in the version contract.
- `formatVersion` 24 is also 23 plus the **`add-field` migration step** (stage #2829): a field that the library had removed and brings back, with another meaning, is declared with a `remove-field` in one migration and an `add-field` in a later one, and every version of the chain is checked against **its own** fields. It covers no break and moves no value; before 24 it is `only allowed with formatVersion 24`. Versions 1 to 23 are still accepted unchanged.
- `formatVersion` 25 is 24 plus **`decorative: true` on the annotation type** (stage #2826): the type whose instance is a **decorative marking**, one that draws something in its own space (a frame around a grid of samples, a bracket beside a group of rows, a divider line) and is a child like any marking but **never a parent** (see "Decorative type"). Versions 1 to 24 are still accepted unchanged; adding or removing `decorative` is additive in the version contract.
- `formatVersion` 27 is 26 plus the **spacing of WCAG 2.5.8** (stage #1998): `accessibility.touchTarget.spacing`, at the root and on the type, switches on the check of the spacing exception for an undersized `visual` touch target: a circle centered on it must touch no neighbor (see "`touchTarget`"). Versions 1 to 26 are still accepted unchanged; only a specialization that declares `spacing` needs 27 (before it the error is `only allowed with formatVersion 27`, at `accessibility.touchTarget.spacing`), and the key is outside the version contract like the rest of `accessibility`.
- `formatVersion` 28 is 27 plus the **completion rules** (stage #3166): `completion` on a `string` field or on a `string` column of a `table` suggests words from the text before the cursor, as the person types, chosen by a pattern over that text (see "Completion rules"). Versions 1 to 27 are still accepted unchanged; only a specialization that declares `completion` needs 28 (before it the error is `only allowed with formatVersion 28`, at `…completion`), and the key is outside the version contract.
- `formatVersion` 29 is 28 plus the **design guidance** (stage #3585): the `design` section at the root declares what a library says about the look of its screens (the spacing scale and the screen margin, the type roles, the primary actions and its own rules, and the changes it makes to the generic rules of the design guide), and `topics` on an entry of `documents` says which design topics a library document covers (see "Design rules" and "Library documents"). Versions 1 to 28 are still accepted unchanged; only a specialization that declares `design` or `topics` needs 29 (before it the error is `only allowed with formatVersion 29`, at `design` or at `documents[i].topics`), and both are outside the version contract. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 30 is 29 plus **`usage` on an annotation type** (stage #3588): `when`, `whenNot`, `aliases`, `emphasis` and `related` say what the type is for, when another one is the right choice, the other names people ask for it by, how prominent an instance is and which types are confused with it or used next to it (see "When to use the type"). Versions 1 to 29 are still accepted unchanged; only a specialization that declares `usage` needs 30 (before it the error is `only allowed with formatVersion 30`, at `layers[i].annotationTypes[j].usage`), and it is outside the version contract. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 31 is 30 plus the **`color` and `icon` field types, `appearance` on a field and example `styles` on an annotation type** (stage #4147): a `color` field holds a `#RRGGBB` text and an `icon` field the name of an icon of the library's set (or `<pack>:<name>` for a project pack); `appearance: true | false` marks whether a top-level field is part of a type's look; `styles` lists named example looks of the type (see "Appearance fields" and "Example styles"). Versions 1 to 30 are still accepted unchanged; only a specialization that uses any of them needs 31 (before it the error is `only allowed with formatVersion 31`, at the path of the key, or of the `type`), and `appearance` and `styles` are outside the version contract (changing a field to or from `color` or `icon` is a type change, breaking as any other). An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 35 is 34 plus the **object field** (stage #4557): `type: "object"` with `fields` holds a nested object of inner fields (a composite or polymorphic property), at the top level, inside another object and as a `table` column, under one cap of 4 levels shared with tables (the top-level field is level 1; see "Object fields (`formatVersion` 35)"). Versions 1 to 34 are still accepted unchanged; only a specialization that declares an `object` needs 35 (before it the error is `only allowed with formatVersion 35`, at its `type`), and a table or object that would be level 5 is the error `spec.nestingTooDeep`. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 36 is 35 plus **`arrows` on an annotation type** (stage #4150): `arrows: { "line"?: "solid" | "dashed", "end"?: "arrow" | "dot" | "none" }` says how the arrows that leave or reach a marking of the type are drawn (a dashed body, a dot at the end or no head; see "Arrow look (`arrows`, `formatVersion` 36)"). Earlier versions are still accepted unchanged; only a specialization that declares `arrows` needs 36 (before it the error is `only allowed with formatVersion 36`, at `…annotationTypes[n].arrows`). It is drawing only: outside the version contract. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 37 is 36 plus the **`marking` scope of a file format** (stage #4555): `scope: "marking"` on a `fileFormats` entry makes the format export one marking and its descendants (see "File formats (`formatVersion` 20)" and `docs/PLUGIN-FORMAT.md`). Versions 1 to 36 are still accepted unchanged; only a specialization that declares a `marking` format needs 37 (before it the error is `only allowed with formatVersion 37`, at `fileFormats[i].scope`), and any other `scope` value is the error `invalid scope; use "project", "container" or "marking"`, whatever the version.
- `formatVersion` 38 is 37 plus the **free section of the component page** (stage #4355): `notes` on an annotation type is the path of a `.md` file of the package that the Catalog's component page shows as its own section, `notes` is one more id of `catalogPage.sections`, and `catalogPage.notesTitle` is the section's heading (see "The free section of the component page (`notes`, `formatVersion` 38)"). Versions 1 to 37 are still accepted unchanged; only a specialization that declares one of the three needs 38 (before it the error is `only allowed with formatVersion 38`, at `…annotationTypes[j].notes`, at `catalogPage.sections[k]` and at `catalogPage.notesTitle`), and the three are outside the version contract. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 39 is 38 plus the **`person` field type and `mentions`** (stage #4149): a top-level field of `type: "person"` holds a person's email address (a list of distinct emails with `multiple: true`), and a top-level `string` field may declare `mentions: true`, so its text can carry mentions of people (`@[email]`) (see "Value types" and "Mentions"). Versions 1 to 38 are still accepted unchanged; only a specialization that declares a `person` field or `mentions` needs 39, and each of the two keys in an earlier version is the error `only allowed with formatVersion 39`, at the exact path of the key.
- `formatVersion` 40 is 39 plus the **arrow look on a relation type** (delivery #4300): `arrows` is valid on a type that applies to arrows (arrow-only or `["marking", "arrow"]`) and says how each arrow that carries an annotation of the type is drawn, and it gains `start` (the marker at the `from` end), the markers `open-arrow`, `hollow-triangle`, `diamond` and `hollow-diamond`, `color` (`#RRGGBB` or a color token of the specialization, read in the arrow's drawing mode) and `variants` (an `enum` field of the type picks the look per annotation) (see "Arrow look (`arrows`, `formatVersion` 36)"), and the **inline text formats** (delivery #4300, workstream B): `inlineFormats` at the root declares tables that map the tags of a marked-up text to a run style, an inline icon or literal text (see "Inline text formats (`inlineFormats`, `formatVersion` 40)"). Versions 1 to 39 are still accepted unchanged; only a specialization that uses one of these needs 40, and each in an earlier version is the error `only allowed with formatVersion 40`, at the exact path of the key or value. Drawing only: outside the version contract.
- `formatVersion` 41 is 40 plus the **field resources of stage #5100**: `placeholder` on a top-level `string` field (the hint shown while it is empty), `swatches` on a `color` field or column (the palette the picker offers first), and `customColumns`, `sections` and `fixed` on a table and its columns (the user's own columns and section rows; see "Value types"); `$any` and `$style` in a `visibleWhen` of a top-level field or of a group (see "Field groups and conditional display"); and a `map-values` migration step into a field that became a `color` (see "Version contract"). Versions 1 to 40 are still accepted unchanged; only a specialization that declares one of the four needs 41, and each key in an earlier version is the error `only allowed with formatVersion 41`, at the exact path of the key. None of the four takes part in `diffSpecs`, except that the `map-values` step covers the `enum` to `color` break. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 42 is 41 plus **`code.<platform>.rows`** (the constructor or the key/value map of a `table` field's rows, see "Row code (`rows`)") and **`values` on an `icon` field** (stage #5128): `sources[].values` on an `icon` field or column maps an origin value to an icon name, and `code.<platform>.values` (the base and each `variants` case) on an `icon` field maps an icon name to code text (`add` → `IconToken.IC_ADD`), as an `enum` field's `values` do (see "Sources" and "Platforms and code"). It also makes the change of an `enum` of icon names to an `icon` field compatible (see "Version contract"). Versions 1 to 41 are still accepted unchanged; in an earlier version `rows` is `only allowed with formatVersion 42` and `values` on an `icon` field stays the error `only allowed in enum fields` (in `sources`) or `must be an enum field of the type` (in `code`), at the exact path.
- `formatVersion` 43 is 42 plus the **generic format resources** (delivery #5319): a `map-values` step into a field that became an `icon` (a `string` field, or an `enum` with an option that is not an icon name; the targets are icon names), a **`null` translation** in `code.<platform>.values` (the value is written as no argument at all), **one argument per parameter** (when several fields name the same parameter, the first one in field order that has a value is passed) and **`{hex}`** in `formats` on a `color` field (the color as `RRGGBB`, upper case, no `#`). Versions 1 to 42 are still accepted and produce the same code hints as before; in an earlier version each is `only allowed with formatVersion 43` at its exact path (`…migrations[i]`, `…code.<platform>.values.<field>.<value>`, `…code.<platform>.formats.<field>`).
- `formatVersion` 44 is 43 plus the **layer icon** (stage #5127, LM1): an optional `icon` on a layer names an icon of the specialization's own `icons` set (a name such as `flag`, never `<pack>:<name>`), and a layer that has one is drawn as a **marker** in the app. It is drawing only and sits outside the version contract. Versions 1 to 43 are still accepted unchanged; in an earlier version `icon` on a layer is `only allowed with formatVersion 44`, at `layers[i].icon`. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 45 is 44 plus **no signature sheets** (stage #5492, D2): the signature-sheet feature is gone. From 45, `signature` and `ignore` in a `code.<platform>` entry and in a `variants` case, `fieldModels` at the root and `signature` in a type's `sources` are the error `only allowed up to formatVersion 44`, at their path (`ignore` on a type's `sources` entry stays: data for the file-format plugins, since 22). Versions 16 to 44 still accept those keys, but nothing reads or checks a sheet any more (a missing or invalid cited sheet gives no issue, and a cited sheet counts as referenced). `calls`, `formats` and `params` by path (`colors.containerColor`) and by position (`#0`) stay: they live in `code`. New in 45: in a `variants` case, a `params` or `slots` entry with the value `null` **removes** the base's entry of that key from the resolved code (`null` in the base, below 45, or for a key the base does not declare is an error at its path). The MCP no longer carries `unmapped` or `trailing`: the agent reads the `definition`. Versions 1 to 44 are still accepted unchanged; below 45 the `null` is `only allowed with formatVersion 45`.
- `formatVersion` 46 is 45 plus the **child layout** (stage #5491, A6; the number is provisional until the closing renumbers it): `platforms[].layout` says how the library writes, on a platform, a child's own `weight`, `align`, `justify` and `span` in the slot its parent lays out (see "Child layout code (`layout`)"), and the migration step `field-to-marking` moves a field's value to the marking's own key (see "Version contract"). `layout` is outside the version contract. Versions 1 to 45 are still accepted unchanged; in an earlier version `layout` on a platform is `only allowed with formatVersion 46`, at `platforms[i].layout`, and the step is `only allowed with formatVersion 46`, at its `op`. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 47 is 46 plus the **weight fill** (stage #5622, WF4; the number is provisional until the closing renumbers it): `{weightFill}` in a `platforms[].layout` template, with `values.<layout type>.weightFill` to translate it (see "Child layout code (`layout`)"), and `property: "weightFill"` in the `field-to-marking` step (see "Version contract"). Both are outside the version contract. Versions 1 to 46 are still accepted unchanged; in an earlier version `{weightFill}` and `values.*.weightFill` are `only allowed with formatVersion 47`, at their path, and the property is `only allowed with formatVersion 47`, at its `property`. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 48 is 47 plus **`suggestions` on numbers** (stage #5789, B1; the number is provisional until the closing renumbers it): a `number` field, a `number` column of a table at any level and a `number` inner field of an object take a list of numbers (see "Suggestions on numbers"). It never restricts the value and is outside the version contract. Versions 1 to 47 are still accepted unchanged; in an earlier version the key is `only allowed with formatVersion 48`. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 49 is 48 plus the **migration steps that create markings** (delivery #5493, A1; the number is provisional until the closing renumbers it): `rows-to-children`, `fields-to-children` and `fields-to-anchor`, in `migrations` (see "Version contract"). A library update turns what used to be a table of rows, or a set of numbered fields, of a parent into **child markings** of another type, or splits a type into two markings with an anchor between them, without losing the values. Each step covers the `removed-field` break of what it consumes. Versions 1 to 48 are still accepted unchanged; in an earlier version each step is `only allowed with formatVersion 49`, at `migrations[i].steps[j].op`. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 34 is 33 plus the **nested table** (stage #4119): a `table` field's `columns` may itself contain a column of `type: "table"` (a list of row objects), up to 4 levels (the top-level table field is level 1; see "Value types"). Versions 1 to 33 are still accepted unchanged; only a specialization that declares a nested `table` column needs 34 (before it the error is `only allowed with formatVersion 34`, at `…columns[c].type`), and a column that would be level 5 is the error `spec.nestingTooDeep` (from 35 the cap is shared with objects). An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 33 is 32 plus the **component page layout** (stage #4351): `catalogPage` at the root chooses which sections the Catalog's component page shows, in what order, and which optional parts of its header show (see "The component page in the Catalog (`catalogPage`, `formatVersion` 33)"). Versions 1 to 32 are still accepted unchanged; only a specialization that declares `catalogPage` needs 33 (before it the error is `only allowed with formatVersion 33`, at `catalogPage`), and the key is outside the version contract. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 32 is 31 plus the **screen patterns** (stage #3591): `patterns` at the root lists the ready-made screens of a library, each one a pattern file of the package with a name, when it fits, when it does not, the other names people ask for it by and the container classes it is meant for (see "Screen patterns (`patterns`, `formatVersion` 32)"). Versions 1 to 31 are still accepted unchanged; only a specialization that declares `patterns` needs 32 (before it the error is `only allowed with formatVersion 32`, at `patterns`), and the key is outside the version contract. An app or MCP server from before this version reads the file as a newer version and does not apply it.
- `formatVersion` 2 is 1 plus the instantiation code (platforms and `code`: how to create an instance of each type). Import accepts versions 1 to 45; a v1 specialization is a v2 without platforms and without `code` (see "Platforms and code").
- `formatVersion` 3 is 2 plus `sources`: which elements of an external system each type corresponds to and which source property each field comes from (see "Sources (sources)").
- `formatVersion` 4 is 3 plus the **library**: the type points to a component (`component`), a document (`doc`) and examples (`examples`); the root gains `fonts`, `origins` and `migrations`; the `sources` gain `path`, `slot` and `ignore` (see "Sources (sources)", "Library: the package", "Version contract" and "Library validation"). Versions 1, 2 and 3 are still accepted unchanged: each v4 key in an earlier version is the error `only allowed with formatVersion 4`, at the exact path.
- `formatVersion` 5 is 4 plus `repo` on the platforms: the library's repository on each platform (`url`, `urlTemplate`, `ref`), which provides the link and the revision of the file of each `symbol` (see "Platforms and code"). Versions 1 to 4 are still accepted unchanged: `repo` in an earlier version is the error `only allowed with formatVersion 5`, at the exact path.
- `formatVersion` 6 is 5 plus `containers`: the list of **ready-made container sizes** that the **New container** dialog offers when the specialization is applied (see "Containers (preset sizes)"). Version 6 is additive: versions 1 to 5 are still accepted unchanged, and `containers` in an earlier version is the error `only allowed with formatVersion 6`, at the exact path. The app core has no device sizes; only **Custom** and **Selection size**.
- `formatVersion` 7 is 6 plus `floating` on the annotation type (the type whose instance is a **floating marking**, a loose comment over the canvas: see "Floating type"), `appliesTo` on the type (what the annotation applies to: marking, arrow or both: see "Where the type applies") and `ref` as a column type of `table` (a list of references as data: see "Value types"). Version 7 is additive: versions 1 to 6 are still accepted unchanged, and each key of 7 in an earlier version is the error `only allowed with formatVersion 7`, at the exact path.
- `formatVersion` 8 is 7 plus `suggestions` and `linkedRef` on a `string` field and column (a vocabulary suggested while typing, without restricting the value, and the mapped targets in the same list: see "Suggestions" and "Mapped targets in the list (`linkedRef`)"). Version 8 is additive: versions 1 to 7 are still accepted unchanged, and `suggestions` or `linkedRef` in an earlier version is the error `only allowed with formatVersion 8`, at the exact path.
- `formatVersion` 9 is 8 plus `variants` in the `code` entry: the `enum` field of the type that chooses the variant of the instantiation code, such as the `style` of a button that in Compose switches the composable (`Button`, `OutlinedButton`, `TextButton`; see "Code variants (`variants`)"). Version 9 is additive: versions 1 to 8 are still accepted unchanged, and `variants` in an earlier version is the error `only allowed with formatVersion 9`, at the exact path. Only a specialization that uses `variants` moves up to 9.
- `formatVersion` 10 is 9 plus `notices` on the type, on the field and on the `table` column: short notices that tell whoever uses the specialization that something diverges between the sources, is pending, obsolete or removed (see "Notices (notices)"). Version 10 is additive: versions 1 to 9 are still accepted unchanged, and `notices` in an earlier version is the error `only allowed with formatVersion 10`, at the exact path. Only a specialization that uses `notices` moves up to 10.
- `formatVersion` 11 is 10 plus three features, all optional: `allowedChildren` that accepts, besides type ids, a **clause** `{ layer, groups? }` that covers a whole layer or only its **groups** (`groups` on the layer and on the type: see "Children by layer and group"); `childRoles` and `childRolesLabel` on the owner type, the **roles** in which a child links to it (see "Link roles (childRoles)"); and `docRepos` at the root with the type's `doc` as an object `{ repo, path }`, the document that lives in **another repository** (see "Document in an external repository (docRepos)"). Version 11 is additive: versions 1 to 10 are still accepted unchanged, and each key of 11 in an earlier version is the error `only allowed with formatVersion 11`, at the exact path. Only a specialization that uses one of these keys moves up to 11; `doc` as text (the package file) is still valid since 4.

Supporting files:

- `docs/spec.schema.json`: JSON Schema (draft 2020-12). It validates only the **structure**; the rules between elements (unique ids, `allowedChildren` with the clauses and the `groups`, `requiresOwner`, `childRoles`, the `repo` of `docRepos`, `labelField`, `rowLabel`, compatible `default`, declared platforms, keys of `params` and `values`, `sources` only from version 3, `values` of the origins only on `enum` and with targets in the `options`, `path` and `slot` only on a system declared in `origins`, `ignore` on a system declared in `origins`, `examples` in one mode only, the `migrations` steps consistent with the types and fields) are only checked by the app's validator (`src/model/spec.ts`, which is the source of truth).
- `docs/component.schema.json`: JSON Schema of the component file (`docs/COMPONENT-FORMAT.md`).
- `examples/specs/sdui.json` (`formatVersion` 12) and `examples/specs/data-model.json` (`formatVersion` 1): complete examples.
- `examples/libraries/sdui-backend/`: the **file format with components** example (v22, 6 types; the `version` is 4, `fileFormats`, `containerClasses` and `appliesIn` are outside the version contract): the `sdui` file format (`plugins/sdui.js`, scope `container`, with the round-trip example `examples/home.sdui.json`); type `sources` (`slot`, `ignore`, `id`) and field and column `sources` (`path`, `values`) as plain data the plugin reads; and `migrations` with the six steps. It is the example of `sources` and `migrations`, and of a file format with components (see "File formats (`formatVersion` 20)"). It also declares the two container class sets of "Container classes (`formatVersion` 21)": `platform` (chosen: `android`, `ios`, `web`) and `window` (by `width`: `compact` below 600, `medium` below 840, `expanded`); the Phone size chooses `android` and the new Web desktop size (1440 × 900) chooses `web`; `sdui-sheet` is meant for `android` and `ios` and `sdui-fab` for the `compact` and `medium` windows.
- `examples/libraries/measured/`: the **measured page** example (v22, 2 types): the `dom` file format (`plugins/dom.js`, parse only, scope `container`, with the example `examples/page.measured.json`) reads the rectangle tree of a page into markings, matching each node to a type through the `sources` (system `dom`); see "File formats (`formatVersion` 20)".
- `examples/libraries/data-model/`: the **file formats** example (v20, no components): the `class` and `endpoint` types and two `fileFormats` with a `generate` and `parse` plugin each, an OpenAPI 3.0.3 YAML and a CSV of the attributes (see "File formats (`formatVersion` 20)").
- `examples/libraries/sdui-backend/`: a small library package with a file format plugin (`fileFormats`, `sources` and `migrations`; see "Library: the package"). What each example shows is in `examples/README.md`.
- `libraries/material3-compose/`: **ready-to-use** library (v49, not embedded: applied from the folder or the zip) of Material 3 for Jetpack Compose, with the composable of each type in `code` and `variants` where the variant switches the symbol; pinned to `compose.material3` 1.4.0.
- `libraries/kotlin/`: **ready-to-use** library (v40, not embedded: the person applies it from the folder or the zip) of the Kotlin declarations, with eleven class, object and interface types, each with a component and a document, and a general `conventions` document (`documents`); the properties are reference targets with the `data-field` tag. The folders of `libraries/` are in [`libraries/README.md`](../libraries/README.md).

## File format

```json
{
  "format": "mapping-spec",
  "formatVersion": 1,
  "id": "sdui",
  "name": "SDUI",
  "version": 1,
  "description": "optional",
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "input",
          "name": "Input",
          "labelField": null,
          "requiresOwner": false,
          "allowedChildren": ["onChange"],
          "fields": [
            { "key": "id", "type": "string", "required": true },
            {
              "key": "tipo",
              "type": "enum",
              "options": ["text", "email"],
              "default": "text"
            },
            {
              "key": "dado",
              "type": "ref",
              "accepts": { "tags": ["data-field"], "free": true }
            }
          ]
        }
      ]
    }
  ]
}
```

At the root: `format` (always `"mapping-spec"`), `formatVersion` (`1` to `48`), `id`, `name` and `version` (integer ≥ 1) are required; `description`, `platforms` (from version 2, with `repo` in 5), `containers` (from version 6), `docRepos` (from version 11) and, from version 4, `fonts`, `origins` (up to version 21) and `migrations` are optional, and so are `tokens` (from version 15), `fieldModels` (versions 16 to 44, accepted and never read), `design` (from version 29, see "Design rules") and `patterns` (from version 32, see "Screen patterns"), `catalogPage` (from version 33, see "The component page in the Catalog"). Each layer has `id` (unique), `name`, `color` (`#RRGGBB`) and `annotationTypes`, and, from version 11, optional `groups` (see "Children by layer and group"). Import still accepts old files with `"mapeador-spec"`.

### Annotation type

| Property          | Required | Description                                                                                                                                                                                                       |
| ----------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`              | yes      | Unique **across the whole specialization**.                                                                                                                                                                       |
| `name`            | yes      | Displayed name (e.g. "Button").                                                                                                                                                                                   |
| `description`     | no       | Help text.                                                                                                                                                                                                        |
| `labelField`      | no       | Key of a `string` field whose value is the **instance label** when the annotation's `name` is empty.                                                                                                              |
| `requiresOwner`   | no       | Default `false`. The annotation must have exactly one owner (see "Relations").                                                                                                                                    |
| `allowedChildren` | no       | The types that can be **linked** to this one: type ids and, from `formatVersion` 11, `{ layer, groups? }` clauses; from 13, also from the owner's own layer (see "Children by layer and group").                  |
| `groups`          | no       | From `formatVersion` 11. Ids of the groups of the **type's own layer** that the type belongs to (see "Children by layer and group").                                                                              |
| `childRoles`      | no       | From `formatVersion` 11. The roles in which a child links to this type (see "Link roles (childRoles)").                                                                                                           |
| `childRolesLabel` | no       | From `formatVersion` 11. The name of the role selector, with `childRoles` (default "Role").                                                                                                                       |
| `fields`          | yes      | List of fields (can be empty).                                                                                                                                                                                    |
| `code`            | no       | From `formatVersion` 2. How to create an instance of the type, per declared platform (see "Platforms and code").                                                                                                  |
| `sources`         | no       | From `formatVersion` 3. Source elements the type corresponds to (see "Sources (sources)").                                                                                                                        |
| `component`       | no       | From `formatVersion` 4. Path of the `.json` component file that draws the type (see "Library: the package").                                                                                                      |
| `fieldGroups`     | no       | From `formatVersion` 26. Named groups that fold the type's fields in the Details panel: `[{ id, name, description?, visibleWhen? }]` (see "Field groups and conditional display").                                |
| `slots`           | no       | From `formatVersion` 17. What each slot of the type's component accepts (`accepts`) and how many children it holds (`max`) (see "Slots of the type (`slots`)").                                                   |
| `doc`             | no       | From `formatVersion` 4. Path of the type's `.md` document (see "Library: the package"); in 11, also `{ repo, path }`, a document in an external repository (see "Document in an external repository (docRepos)"). |
| `notes`           | no       | From `formatVersion` 38. Path of the type's free `.md` section of the Catalog's component page (see "The free section of the component page (`notes`, `formatVersion` 38)").                                      |
| `examples`        | no       | From `formatVersion` 4. Named examples of the type: field values or the JSON of an external system.                                                                                                               |
| `floating`        | no       | From `formatVersion` 7. Default `false`. The instance is a floating marking (see "Floating type").                                                                                                                |
| `decorative`      | no       | From `formatVersion` 25. Default `false`. The instance is a decorative marking: a child like any marking, never a parent (see "Decorative type").                                                                 |
| `usage`           | no       | From `formatVersion` 30. When to use the type: `when`, `whenNot`, `aliases`, `emphasis` and `related` (see "When to use the type (`usage`, `formatVersion` 30)").                                                 |
| `styles`          | no       | From `formatVersion` 31. Named example looks of the type: `[{ name, description?, values }]` (see "Example styles (`styles`, `formatVersion` 31)").                                                               |
| `arrows`          | no       | From `formatVersion` 36. `{ line?, end? }`: how the arrows that touch the type's markings are drawn (see "Arrow look (`arrows`, `formatVersion` 36)").                                                            |
| `appliesTo`       | no       | From `formatVersion` 7. `["marking"]`, `["arrow"]` or both; default `["marking"]` (see "Where the type applies").                                                                                                 |
| `structural`      | no       | From `formatVersion` 15. Default `false`. `true`: the type groups and does not draw (no `component`); the marking does not show the name and the outline appears only on mouse hover or when selected.            |
| `notices`         | no       | From `formatVersion` 10. Notices about the type (see "Notices (notices)").                                                                                                                                        |

### Field

| Property      | Required            | Description                                                                                                                                                                                                                                                                                                             |
| ------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`         | yes                 | Key written to the JSON. `[A-Za-z0-9_]`, **cannot start with `_`** (reserved). Unique within the type.                                                                                                                                                                                                                  |
| `label`       | no                  | Displayed label (can have accents). Default: `key`.                                                                                                                                                                                                                                                                     |
| `type`        | yes                 | `string`, `number`, `date`, `enum`, `color` (from `formatVersion` 31), `icon` (from `formatVersion` 31), `person` (from `formatVersion` 39), `tagSet` (from `formatVersion` 41), `table`, `object` (from `formatVersion` 35) or `ref`.                                                                                  |
| `required`    | no                  | Default `false`. Empty is allowed on save, but the annotation becomes **incomplete**.                                                                                                                                                                                                                                   |
| `default`     | no                  | Initial value. Must be valid for the type (`#RRGGBB` for `color`; the name of an icon of the library's set for `icon`). Does not exist for `table` or `ref`.                                                                                                                                                            |
| `options`     | `enum` only         | Non-empty list of unique strings.                                                                                                                                                                                                                                                                                       |
| `linkedRef`   | `string` only       | From `formatVersion` 8. `key` of a `ref` field of the same type (or of a `ref` column of the same `table`): the mapped declarations that the `ref` accepts go into the list (see "Mapped targets in the list").                                                                                                         |
| `suggestions` | `string`, `number`  | From `formatVersion` 8, a list of texts on a `string`; from 48, a list of numbers on a `number` (see "Suggestions"); also valid on a column of `table` of those types.                                                                                                                                                  |
| `completion`  | `string` only       | From `formatVersion` 28. Completion rules: `{ "rules": [...] }`, each rule picks a list of items from the text before the cursor (see "Completion rules"); also valid on a `string` column of `table`.                                                                                                                  |
| `mentions`    | `string` only       | From `formatVersion` 39. `true` or `false` (default `false`): the text can carry @-mentions of people (see "Mentions"). Top-level fields only: on a `table` column, another field type or an earlier version it is an error. Outside the version contract.                                                              |
| `multiple`    | `person` only       | From `formatVersion` 39. `true`: the value is a list of distinct emails instead of one email. Changing it between versions is a breaking change (`field-type`).                                                                                                                                                         |
| `columns`     | `table` only        | Fields with the same structure, **only** `string`, `number`, `date`, `enum` and, from `formatVersion` 31, `color` and `icon` and, from `formatVersion` 7, `ref` (with `accepts`) and, from `formatVersion` 34, a nested `table` column (with its own `columns`; from 35 an `object` column too; up to 4 levels shared). |
| `fields`      | `object` only       | From `formatVersion` 35. The inner fields of the object (see "Object fields (`formatVersion` 35)"). Required and not empty.                                                                                                                                                                                             |
| `tags`        | no                  | Tags that make the field a **reference target** (`[a-z0-9-]+`). In `table`, each **row** becomes a target.                                                                                                                                                                                                              |
| `rowLabel`    | `table` with `tags` | Key of a `string` column that names each row as a target.                                                                                                                                                                                                                                                               |
| `accepts`     | `ref` only          | `{ "tags": [...], "free": true\|false, "annotations": [...] }`. Needs at least one tag, `free: true` or `annotations` (see "References and tags").                                                                                                                                                                      |
| `description` | no                  | Help text shown in the editor.                                                                                                                                                                                                                                                                                          |
| `sources`     | no                  | From `formatVersion` 3. Source properties of the field, including in columns; in v4, `path` on a system declared in `origins` (see "Sources (sources)").                                                                                                                                                                |
| `notices`     | no                  | From `formatVersion` 10. Notices about the field; also valid on a `table` column (see "Notices (notices)").                                                                                                                                                                                                             |
| `group`       | no                  | From `formatVersion` 26, top-level fields only (a `table` column is an error). `id` of one of the type's `fieldGroups`: the field is shown inside that group (see "Field groups and conditional display").                                                                                                              |
| `visibleWhen` | no                  | From `formatVersion` 26, top-level fields only (a `table` column is an error). `{ "<key>": value \| [values] }`: the field is shown only when the condition holds (see "Field groups and conditional display"). Not together with `required: true`.                                                                     |
| `codeOnly`    | no                  | From `formatVersion` 24, top-level fields only (a `table` column is an error). `true` marks a deliberately non-visual property: no `library.fieldOnlyInCode` or `library.fieldUnused` warning, and `library.codeOnlyDrawn` if the drawing uses it (see "Library validation"). `false` is the same as no key.            |
| `appearance`  | no                  | From `formatVersion` 31, top-level fields only (a `table` column or a `ref` field is an error). `true`: the field is part of the type's look and is **linked** in a style; `false`: it is **copied**. Without the key, the field type decides (see "Appearance fields (`appearance`, `formatVersion` 31)").             |

### Object fields (`formatVersion` 35)

An `object` field holds a nested object of inner fields: a composite property (`form` with `formId` and `fieldName`) or a polymorphic one (`variant` whose `kind` decides which other inner fields matter). It is valid at the top level, as an inner field of another object and as a `table` column, and a `table` may sit inside an object.

```json
{
  "key": "variant",
  "type": "object",
  "fields": [
    {
      "key": "kind",
      "type": "enum",
      "options": ["initial", "photo"],
      "default": "initial"
    },
    { "key": "label", "type": "string", "visibleWhen": { "kind": "initial" } },
    {
      "key": "url",
      "type": "string",
      "required": true,
      "visibleWhen": { "kind": "photo" }
    }
  ]
}
```

- **Shape.** `fields` is required and not empty; keys are unique within each object; every inner field follows the rules of its type (an inner `table` follows the column rules, an inner `object` these).
- **Depth.** Objects and tables count together: the top-level field is level 1 and each `object` or `table` below adds one, up to 4 (`NESTING_MAX_DEPTH`). A fifth level is the error `spec.nestingTooDeep` (`a field nests at most 4 levels of tables and objects; the top-level field is level 1`), at the `type` of the field that would be level 5.
- **Keys an object refuses.** `required`, `default`, `options`, `accepts`, `tags` and `rowLabel` (its inner fields carry them), each with `spec.objectKeyNotAllowed` naming the key. It takes `key`, `label`, `description`, `notices` and `sources`; at the top level also `group`, `visibleWhen`, `codeOnly` and `appearance` (an object with no `appearance` is copied by a style; `appearance: true` links it whole).
- **Keys an inner field refuses.** `group`, `codeOnly` and `appearance` (`spec.topLevelFieldOnly`: `only valid on a top-level field`). An inner field takes `visibleWhen`, `required`, `default`, `options`, `suggestions`, `completion`, `sources` and `notices` as a field of its type does. An `object` column of a table takes no `visibleWhen` itself, but its inner fields do.
- **`visibleWhen` among siblings.** On an inner field it is `{ "<sibling key>": value | [values] }`: each key is an `enum`, `string` or `number` field of the **same object**, never the field itself (a key that is not a sibling is `spec.visibleWhenUnknownSibling`). The semantics are the top-level ones.
- **`sources`.** An inner field's `sources[].path` is relative to the enclosing object's `path` in the same `system` (with no source of that system on the object, relative to the node's props, as for a top-level field); the validator checks only the shape. `find_types_by_source` returns the inner fields (`fields` under the object, `columns` under a table) that carry a source of the requested system, and `get_component` shows the `sources` of an object and of its inner fields as declared, with the inner fields nested under the object.
- **`tags`.** A simple inner field takes `tags` when only objects enclose it (no `table` on its path); inside an object that is inside a table the rows are the targets, and `tags` is refused (`spec.innerNoTags`). The object itself takes no `tags`.

### Field groups and conditional display (`formatVersion` 26)

A type with many fields can fold the ones that belong together and hide the ones that only matter for a value of another field. Both are declared in the type and change **only what the Details panel shows**:

```json
{
  "id": "label",
  "name": "Label",
  "fieldGroups": [
    {
      "id": "part1",
      "name": "Piece 1",
      "visibleWhen": { "variant": "htmlTagged" }
    }
  ],
  "fields": [
    {
      "key": "variant",
      "type": "enum",
      "options": ["plain", "htmlTagged"],
      "default": "plain"
    },
    {
      "key": "part1Effect",
      "type": "enum",
      "options": ["none", "link"],
      "group": "part1"
    },
    { "key": "part1Text", "type": "string", "group": "part1" },
    {
      "key": "part1Link",
      "type": "string",
      "group": "part1",
      "visibleWhen": { "part1Effect": ["link"] }
    }
  ]
}
```

- **`fieldGroups`** (on the type): a list of `{ id, name, description?, visibleWhen? }`. The `id` is `[a-z0-9-]+` and unique in the type; `name` is the heading shown; `description` is help text.
- **`group`** (on a top-level field): the `id` of one of the type's `fieldGroups`. The fields of a group appear together, under the group's heading; a field without `group` stays where it is. A group that no field cites is an error.
- **`visibleWhen`** (on a top-level field and on a group): `{ "<key>": value | [values] }`, non-empty. Each key is a top-level `enum`, `string` or `number` field of the **same type**, never the field itself, and a group's condition cannot cite a field of that group. A list means **any** of its values; several keys mean **all** of them. A field inside a group that has a condition is shown only when **both** conditions hold.
- **`$any` and `$style` (`formatVersion` 41).** Two keys that start with `$` are not field keys. `$any` is a non-empty list of conditions, each one an object checked like a `visibleWhen` (keys of other top-level fields, values valid for them); the condition holds when **any** item holds, and an item never holds another `$any`. `$style` is a boolean: `true` holds when the annotation has a project style (an example style linked to it), `false` when it has none. They sit beside the field keys, so `{ "kind": "link", "$any": [{ "label": "alert" }, { "$style": true }] }` means `kind` is `link` **and** (`label` is `alert` **or** the annotation has a style). Both are allowed on a top-level field and on a group, never in the `visibleWhen` of an inner field of an object (`spec.visibleWhenInnerKey`), and below 41 each is `only allowed with formatVersion 41` at `…visibleWhen.$any` or `…visibleWhen.$style`.
- **What the condition reads.** The **stored** value of the key; an absent or `null` value reads the key's `default`, and a key with no `default` matches nothing. It reads values, **not visibility**: a field that is itself hidden still has its value, so a cascade (`c` depends on `b`, which depends on `a`) lists every key that matters in each condition.
- **Circular conditions.** Fields whose conditions (their own and their group's, `$any` included) lead back to each other through the others are tied. When **none** of the tied fields would show, the conditions between them are read as met: each shows if the rest of its conditions hold (so a pair also hidden by a third field outside the circle stays hidden); when one of them shows, they all follow their conditions as written. It applies to the top level and inside objects. The validation accepts it and warns `condition-cycle`, one warning per circle, at the first field's `visibleWhen`; it never blocks.
- **What it does not do.** `required: true` on a field with `visibleWhen`, or in a group with `visibleWhen`, is an error: hiding never makes an annotation incomplete. `group` and `visibleWhen` on a `table` column are an error.
- **Inside an object (`formatVersion` 35).** An inner field's `visibleWhen` reads only the siblings of the same object. There `required: true` with `visibleWhen` is valid and means **required only while visible**: a hidden subfield is never a pending item (it is one only while its own condition, that of every enclosing object and the top-level object's own `visibleWhen` and `group` hold). `spec.visibleWhenRequired` is unchanged for top-level fields and groups.
- **The data stays.** A hidden field keeps its value in the annotation and in `mapping.json`. Validation, the MCP reads, `get_code_hints`, the drawing and the viewer **ignore** the three keys (the MCP only validates them): they never hide a value from anything but the Details panel. The one exception, from `formatVersion` 35, is the pending items: they read the conditions inside objects, so a required subfield that is hidden is not pending.
- **In the Details panel.** A group is a collapsible subheading at the position of its first field; a group whose fields are all hidden is left out. No line offers the hidden fields: whether a field shows is the specialization's call, and a hidden field shows only while it has a pending item or a change in review.

### Appearance fields (`appearance`, `formatVersion` 31)

A project can keep named **styles** of a type: a set of values of the fields that make up the type's look (a color, an icon, a size). Each field of a style is either **linked** (a later change to the style reaches every instance that uses it) or **copied** (the instance gets the value once and keeps it). The library says which, with `appearance` on a top-level field:

```json
{
  "key": "accent",
  "type": "color",
  "default": "#6750A4",
  "appearance": true
}
```

- `appearance: true` marks the field as **linked**; `false` marks it as **copied**. Without the key, the field's type decides: `enum`, `number`, `color` and `icon` are linked; `string`, `date` and `table` are copied; a `ref` never goes into a style.
- It is an error on a `ref` field (`a ref field takes no appearance: it is never part of a style`) and on a `table` column (`only valid on a field, not on a table column`). A `table` marked `appearance: true` is linked whole, rows included.
- Only from `formatVersion` 31 (before that, `only allowed with formatVersion 31`, at the path of the key). It is outside the version contract.
- One helper decides, for the app, the MCP and the tests: `isLinkedField(field)` in `src/model/specStyles.ts`.

**`color` field.** The value is the text `#RRGGBB` (`^#[0-9A-Fa-f]{6}$`; the editor writes upper case). It takes a `default` and is also valid as a `table` column type. A component reads it with `$field` wherever a color is expected (`$tokenNamed` keeps working). A value that does not match is `invalid-value`.

**`icon` field.** The value is the name of an icon of the library's set (`^[a-z0-9][a-z0-9-_]*$`, see "Icon set") or `<pack>:<name>` for an icon of a project pack (project packs come in a later stage). Its `default` can only be a library name. It is also valid as a `table` column type, and a component reads it in the `name` of an `icon` node. A name that exists nowhere draws the placeholder with the `unknown icon: <name>` warning, as an unknown name does today; it is not a pending item.

## Mentions

A `string` field with `mentions: true` (from `formatVersion` 39) holds text in which a person can be mentioned. A mention is stored as `@[<email>]`: an at sign and the person's email address in square brackets, at the start of the text or after a space or a line break (e.g. `Ask @[ana@example.org] to review`). The address is `something@something`, with no space, no second `@` and no bracket; inside a mention the address also holds no `*` or backtick and does not start or end with `_` next to the bracket or the `@` (markdown would read them as emphasis or code); two mentions are the same person when their emails are equal after normalizing (case-insensitive). The editor writes the mention, the drawing shows it as `@Name` (the address when the person is not in the project) and a library's own code reads the stored text. The same grammar is used in the messages of comments. A `person` field holds an email only. Neither locks anything: an address that is not among the project's people is kept and shown as the address.

## Value types

- `string`: text. From `formatVersion` 41 a **top-level** `string` field may carry `placeholder`: the hint shown while the field is empty, a non-empty text. It is never a value: nothing is stored, validated or drawn from it. On a `table` column or an inner field of an `object` it is `spec.topLevelOnly`, on another field type `spec.onlyStringField`, and below 41 `only allowed with formatVersion 41`.
- `number`: number, integer or decimal.
- `date`: ISO date `YYYY-MM-DD`.
- `color` (from `formatVersion` 31): text `#RRGGBB`; the editor writes upper case. From `formatVersion` 41 `swatches` (on a `color` field or column, also a column of a table or an inner field of an object) lists the palette the color picker offers first: 1 to 24 distinct `#RRGGBB` colors (compared without regard to case). It only suggests: any `#RRGGBB` is still a valid value. Errors, at the exact path: `spec.swatchesOnlyColor` (another field type), `spec.swatchesCount` (empty or over 24), `spec.notAColor` (an item that is not `#RRGGBB`), `spec.swatchesRepeated`, and below 41 `only allowed with formatVersion 41`.
- `icon` (from `formatVersion` 31): the name of an icon of the library's set, or `<pack>:<name>` for a project pack. From `formatVersion` 42 `sources[].values` maps an origin value to an icon name and `code.<platform>.values` maps an icon name to code text, as for an `enum`; an `enum` of icon names can become an `icon` with no migration, and from `formatVersion` 43 a `string` field, or an `enum` with an option that is not an icon name, becomes an `icon` with a `map-values` step whose targets are icon names (see "Version contract").
- `tagSet` (from `formatVersion` 41): a list of tags of a **tag set**, written `{ "key": "topics", "type": "tagSet", "set": "topics" }`. `set` is required, of the form `[a-z0-9][a-z0-9-]*`, and only a `tagSet` takes one (`spec.tagSetKey`); fields that cite the same set share its tags. The tags live in the project (`tags`, `docs/FORMAT.md` "Fields of v32"), not in the specialization: the value is a list of the tags' ids, unique and in the order added, `[]` or absent when empty. An id that is not a tag of the field's set stays stored and shows as the `unknown-tag` pending item. A `tagSet` is a top-level field only (on a column or an inner field it is `spec.tagSetTopLevel`), takes no `default`, `options`, `required`, `tags` or `appearance: true`, and a style never holds it. Below 41 the type and `set` are `only allowed with formatVersion 41`, at the exact path. Changing a field to or from `tagSet` is a `field-type` break.
- `person` (from `formatVersion` 39): a person's email address, `something@something` with no space, no second `@` and no bracket, stored as written and compared normalized (case-insensitive); with `multiple: true`, a list of such emails with no two equal after normalizing. Empty is `null`, `""` or, with `multiple`, `[]`. The address does not have to be among the project's people: the tool never locks. A `person` field is top-level only (a `table` column of that type is `spec.topLevelOnly`) and takes no `default`, `suggestions`, `completion`, `linkedRef`, `mentions` or `tags`; it cannot be a `labelField`, a `rowLabel` or a `visibleWhen` key.
- `enum`: one of the `options`. Booleans are `enum` (e.g. `["yes", "no"]`). **Component states:** the drawing is a still frame: no animation, animated ripple or state change by the mouse. The **appearance** of an interaction state (hover, focus, pressed, dragged) is drawable and, when the source defines it (state tokens of the design system), it comes in as an optional `enum` field of the type, outside the `code`, like disabled and selected. When listing what stays out in a plan or in Fidelity, separate motion (out) from state appearance (field).
- `table`: list of rows; each row is an object with the keys of the `columns` (plus the internal id `_id`). From `formatVersion` 34 a column may itself be a `table` (`{ key, type: "table", columns: [...], rowLabel?, label?, description?, required?, tags?, notices?, sources? }`): its cell is a list of row objects with the keys of its own `columns`, up to 4 levels (the top-level table field is level 1). `columns` is required and not empty; keys are unique within their own table; `rowLabel` names a `string` column of its own table and is required with `tags`; `required` means at least one row. `group`, `visibleWhen`, `codeOnly`, `appearance`, `default`, `options` and `accepts` are refused on it, as on any column; `string` columns at every level take `suggestions`, `linkedRef` and `completion`, and `sources` and `notices` work at every level. Rows of nested cells in `examples[].values` carry no `_id`.
  - **Custom columns** (from `formatVersion` 41): `customColumns: true` on a **top-level** `table` lets the user add, rename, retype, move and remove columns in each annotation (and in a type style); the declared `columns` are the starting set and are never changed by it. Its columns are `string` or `number` (`spec.customColumnType` otherwise). `fixed: true` on a column keeps it from being renamed, retyped or removed (it can still be moved); `fixed` is only valid on a column of a `customColumns` table (`spec.fixedNeedsCustomColumns`), and a column can be `required` only when it is also `fixed` (`spec.requiredNotFixed`). `sections: true` lets the table hold section rows, rows that title the rows after them. `customColumns` and `sections` on a nested table are `spec.customColumnsNested`, and below 41 each key is `only allowed with formatVersion 41`. None of the three takes part in `diffSpecs`.
- `object` (from `formatVersion` 35): a JSON object keyed by the inner keys of `fields`, with no `_id`; an absent or `null` object reads as one with every inner key absent. A nested `table` inside it holds rows with `_id`, unique in the top-level field's tree. `examples[].values` and `preview` take the object (tables inside without `_id`) and are checked at every level, with the full path (`variant.url`); a non-object is an error, an unknown inner key too. Its stored path is the inner keys joined by `.` (`variant.category`).
- `ref`: **strong reference** to a tuple of another annotation. The value of the field is the reference.

**Reference list: `ref` column in a `table`.** When the type needs to point to several targets (or carry data with each target), declare a `table` with a `ref` column (from `formatVersion` 7; the `accepts` is the same as that of a `ref` field). Each row is a reference and can have other columns beside it; the row has `_id`, is a reference target like any row and takes part in the library migrations (`table.column`) and in the per-row comparison of proposals. The `ref` column is **data**: it does not draw an arrow or link markings (what links one marking to another is the arrow). An empty cell is `null`; in a required column, empty is a pending item; a target that disappeared is `broken-ref`; a target that the column does not accept is `ref-not-accepted`. The type's component reads the cell by the target's label (see `repeat` in `docs/COMPONENT-FORMAT.md`).

**Removed field type: `codeRef`.** Until stage 9 there was the `codeRef` type (the place in the solution where the instance was written, per platform). It left the format: the specialization stores only what helps to **instantiate** the type (the types' `code`, with `symbol` and `path`), never where the instance ended up. An old file with a field `"type": "codeRef"` is still valid: the app's import and `validate_specialization` **read and ignore** the field (it leaves the type, along with the `params` keys of the `code` that cite it) and give a warning with the path (`ignored-field`). No new `formatVersion`; the copies in `specs/` of existing projects keep opening. The JSON Schema ([`spec.schema.json`](spec.schema.json)) describes only the current format and rejects the field. When you find one, remove it from the file.

## Suggestions

`formatVersion` 8 lets a `string` field (or a `string` column of `table`) offer a **suggested vocabulary** with `suggestions`: while typing, the person sees a list with the suggestions that match the word under the cursor and can pick one. It is meant for **open** text with recurring words, such as the type of a code property (`String`, `Int`, `List`), which also accepts `String?` and `List<Endereco>`.

**`suggestions` does not restrict the value.** Any text is still accepted: what is not in the list is not an error, warning or pending item, and a `default` does not need to be in it. For a **closed** set of values use `enum` (`options`), which locks the value.

```json
{
  "key": "type",
  "type": "string",
  "suggestions": ["String", "Int", "Boolean", "List", "Map"]
}
```

- `suggestions`: non-empty list, up to 200 items, of unique, non-empty texts with no leading or trailing space. On a `string` field or column (a `number` takes its own list, below): on `date`, `enum`, `color`, `icon`, `ref` or `table` the error is `only allowed in a string or number field or column`, at the path `…fields[n].suggestions`. In a version earlier than 8 the error is `only allowed with formatVersion 8`, at the same path (`…columns[m].suggestions` in a column).
- **Version contract:** adding, changing or removing `suggestions` is compatible and never requires a migration (see "Version contract"); a package can go from `formatVersion` 7 to 8 between versions.

### Suggestions on numbers (`formatVersion` 48)

From `formatVersion` 48 a `number` field, a `number` column of a table (at any level) and a `number` inner field of an object may list the **common values** of the field. The value is still any number: the list offers, it does not close.

```json
{ "key": "size", "type": "number", "suggestions": [12, 14, 16, 20, 24] }
```

- `suggestions` of a number: 1 to 200 finite, distinct **numbers**, offered in the order written. A text or a `$tokens` item is `suggestions of a number field are finite numbers` and a repeated number is `repeated suggestions`, at the item (`…suggestions[i]`); an empty list and more than 200 are errors at the key. A number in the list of a `string` is `suggestions of a string field are texts`, at the item.
- In a version earlier than 48 the error is `only allowed with formatVersion 48`, at the key.
- **Version contract:** as on text, adding, changing or removing the list is compatible.

### Suggestions from a group of tokens (`{ "$tokens": "<group>" }`, `formatVersion` 23)

From `formatVersion` 23 an item of `suggestions` may be `{ "$tokens": "<group>" }` in place of a text. It stands for the **text values of the tokens of that group** (the `$group` of the wrapper, see "Design tokens"), so a vocabulary kept in the library (event names, status words) is written once, in `tokens`, and read by the field.

```json
{
  "formatVersion": 23,
  "tokens": {
    "values": {
      "page-view": { "$value": "page_view", "$group": "events" },
      "click": { "$value": "click", "$group": "events" },
      "old-click": {
        "$value": "legacy_click",
        "$group": "events",
        "$notices": [{ "kind": "deprecated", "message": "use click" }]
      }
    }
  }
}
```

```json
{
  "key": "name",
  "type": "string",
  "suggestions": [{ "$tokens": "events" }, "custom"]
}
```

- **Expansion when the specialization is parsed:** the item is replaced, in place, by the text values of the group's tokens **in file order**, leaving out the tokens with a `deprecated` or `removed` notice; a text that repeats (inside the expansion or against another item) is dropped and the first one wins; the limit of 200 applies **after** the expansion. In the example the parsed `name` field carries `["page_view", "click", "custom"]`.
- The parsed specialization carries the plain list of texts, so the autocomplete of the app and the MCP read `suggestions` as before; the file on disk (and the copy in `specs/`) keeps the `$tokens` item.
- Only on a `string` field or column, and only from 23 (before that, `only allowed with formatVersion 23`, at the item path). Errors at the item path: `no token in group "x"` and `the token "<name>" of group "x" is not fixed text` (a number, a composite or a value that varies by axis).
- Still outside the version contract: the `$tokens` item and the tokens it reads never produce a difference (see "Version contract").

### Completion rules (`completion`, `formatVersion` 28)

`suggestions` offers a list that depends only on the word under the cursor. For **structured open text**, such as HTML or an expression, the right list depends on what comes before the word: after `<` the tag names, after `<a ` the attributes of `a`, after `class="` the class names. From `formatVersion` 28 a `string` field (or a `string` column of `table`) may declare `completion`: an ordered list of **rules**, each one with a pattern over the text before the cursor and the list to offer when the pattern matches.

**`completion` does not restrict the value.** Any text is still accepted, as with `suggestions`, and an agent that fills the field ignores `completion`.

```json
"completion": {
  "rules": [
    { "after": "\\sclass=\"(?:[^\"]*\\s)?(\\w*)", "items": [{ "$tokens": "css" }] },
    { "after": "<(?<tag>\\w+)[^>]*\\s(\\w*)", "itemsBy": "tag",
      "items": { "a": ["href", "target"], "*": ["class", "id"] }, "insert": "$item=\"$0\"" },
    { "after": "<(\\w*)", "items": ["div", "a", "span", "p"], "insert": "$item>$0</$item>" }
  ]
}
```

- `completion`: an object with `rules` and **no other key** (so a later key can sit beside `rules`). `rules` is a list of 1 to 32 rules (errors `cannot be empty` and `at most 32 rules`; anything else is `must be a list of rules`). A rule is `{ "after", "items", "itemsBy"?, "insert"? }`, with no other key.
- `after` (1 to 200 characters; longer is `at most 200 characters`): a pattern in a **subset of JavaScript regular expression syntax with the `u` flag**: literals, escapes, `.`, `\w \W \d \D \s \S`, `\p{…}`, classes, groups `(…)`, `(?:…)` and `(?<name>…)`, `|`, the quantifiers `*`, `+`, `?`, `{n}`, `{n,}` and `{n,m}` (greedy or lazy, with n ≤ m ≤ 100) and the assertions `^`, `$`, `\b` and `\B`. Case counts and there are no flags. A backreference, a lookahead and a lookbehind are refused (`not supported in a completion pattern: backreference`, `…: lookahead`, `…: lookbehind`, or the name of another refused construct), as is a count above 100 (`repeat count above 100`) and a pattern that does not parse (`invalid pattern: <reason>`). The pattern needs at least one capture group, for the typed text (`a rule needs a capture group for the typed text`). The matcher is linear in the length of the text, so no pattern can slow the editor down.
- **What the pattern sees.** The last **500 UTF-16 units** before the cursor (never splitting a surrogate pair), across line breaks. The match must **end at the cursor** (a trailing `$` is allowed and changes nothing). `^` is the start of the field's text and never matches when the text was cut to the last 500 units. The rules are tried **in order** and the first that matches gives the context; the later ones are not looked at.
- **The typed prefix** is the rule's **last capturing group** (an empty prefix at the cursor if the group took no part in the match). The list is filtered by the prefix as `suggestions` are: case-insensitive, texts that start with it before texts that only contain it. Picking an item replaces the text from the start of the group to the cursor.
- `items`: a list of texts and `{ "$tokens": "<group>" }` items, under the rules of `suggestions` (not empty, at most 200 after the expansion, unique, non-empty, no leading or trailing space; a `$tokens` item expands to the text values of the group in file order, leaving out deprecated and removed tokens, and a repeated text is dropped), or a **map of lists** (see `itemsBy`). The errors are the same as for `suggestions`, at the path of the item.
- `itemsBy`: the name of a **named group** of `after`, used with an `items` map. The value the group matched picks the key **by exact text**. The key `*` is the generic list. The list for a value is the list of its key followed by the `*` list (repeats dropped); a value with no key, or a group that took no part in the match, gets only the `*` list; with no `*` there is no list. The errors are `an items map needs itemsBy`, `itemsBy needs an items map` and `"<name>" is not a named group of after`.
- `insert`: the template of what a pick writes, `$item` by default. `$item` is the chosen text (it may repeat), `$0` is where the cursor ends (at most once; without it the cursor goes to the end of the inserted text) and `$$` is a literal `$`. The errors, at `…insert`, are `unknown placeholder: $<x>` (a `$` at the end of the text too, and `$item` followed by a word character, such as `$items` or `$item2`), `$0 more than once` and `insert cannot have a line break`. For example, typing `<d` with the item `div` and `"insert": "$item>$0</$item>"` writes `<div></div>` with the cursor after `<div>`.
- **Together with `suggestions` or `linkedRef`:** when a rule matches, the list comes **only** from that rule: no `suggestions`, no `linkedRef` targets and no `ref` write on confirm. When no rule matches (or there is no `completion`) the field behaves exactly as before. A rule that matches with an empty filtered list closes the list, with no fallback.
- The parsed specialization carries the expanded lists; the file and the copy in `specs/` keep what was written (`$tokens` items included).
- **In the single-line field** (the Details field, a table cell and the Catalog Playground): on every input, on Ctrl+Space, on a click on the empty field and after a pick, the editor looks for the first rule that matches at the cursor. With a rule, the list opens **even with an empty prefix** (typing `<` shows the tags), unless its only item is identical to the prefix; picking writes the rule's `insert` template (`<d` and `div` give `<div></div>` with the cursor after `<div>`) and the context is resolved again at the new cursor, so a rule with items **reopens** the list (picking `class` gives `class="|"` and shows the classes). A pick never saves: Enter on a pick also confirms only when the whole new text is the chosen text, as with `suggestions`; otherwise the next confirm (Enter with the list closed, or leaving the field) saves, and it is **one undo entry** whatever the number of picks. Enter picks while the list is open, so Esc closes a list that reopened after a pick and the next Enter saves. A list opened for an earlier caret position or value (a mouse click moved the caret, or an undo changed the text) is closed instead of applied. A read-only field shows no list. The single-line keyboard is unchanged.
- **In the multiline editor** (the Details field when the text has a line break or is long): the same rules, `suggestions` and `linkedRef` list below the textarea, at least as wide as it is. With the list open, Enter picks the active item (no line break), ↑/↓ move, Esc closes it (the next Esc reverts the draft), Tab closes it without picking (and moves the focus as usual), and ←, →, Home and End close it. The list opens by typing, by Ctrl+Space and by a click on the empty field, **never by ↑/↓**, because they move the caret. With the list closed, Enter and Shift+Enter work as before, and a key during an IME composition is ignored. The textarea keeps its `textbox` role and carries `aria-autocomplete="list"`, `aria-controls` and `aria-activedescendant`. A pick is one undo entry with the rest of the edit, as in the single-line field.
- Only on a `string` field or column: on another type the error is `only allowed in a string field or column`, at the path `…fields[n].completion`. Before `formatVersion` 28 the error is `only allowed with formatVersion 28`, at `…completion`. An app or MCP server from before this version refuses the file by its version.
- **Version contract:** adding, changing or removing `completion` is compatible and never requires a migration (see "Version contract"); `diffSpecs` sees nothing.
- `validate_specialization` and `validate_library` check it with the same code as the app; `get_specialization` returns it as written.

## Mapped targets in the list (`linkedRef`)

Also in `formatVersion` 8, a `string` field (or `string` column of `table`) can carry `linkedRef`: the `key` of a `ref` field **of the same type** (in a column, of a `ref` column **of the same `table`**). While typing, the list shows, before the `suggestions`, the already mapped declarations that this `ref` accepts, each with the name of its type beside it. The inserted text is the declaration's **name** (the value of the target's `name` field, such as `Usuario`). Choosing only replaces the word under the cursor; on confirm (Enter or leaving the field), the app writes the text **and** the sibling `ref` together, in a single undo entry (one Ctrl+Z undoes both), as long as the chosen name is still a word of the text (`List<Usuario>` works). Esc discards both. Typing the name by hand without choosing does not touch the `ref`, clearing the text does not clear the `ref` (it has its own clear button), and a `ref` already filled with another target is replaced by the choice.

The multiline editor writes the `ref` the same way: the list below the textarea shows the targets, a pick is written with the text and the sibling `ref` in a single undo entry on confirm (leaving the field, or Enter while the text has no line break), and Esc discards both.

`linkedRef` **does not restrict the value** and is independent of `suggestions`: a field can have both, only `suggestions`, only `linkedRef` or neither. In the Catalog and in review (no project or read-only) there are no targets to list.

```json
[
  {
    "key": "type",
    "type": "string",
    "linkedRef": "typeRef",
    "suggestions": ["String", "Int", "Boolean", "List", "Map"]
  },
  { "key": "typeRef", "type": "ref", "accepts": { "tags": ["kotlin-type"] } }
]
```

- `linkedRef`: only on a `string` field or column (on another type the error is `only allowed in a string field or column`) and only from `formatVersion` 8 (before that, `only allowed with formatVersion 8`, at the path `…fields[n].linkedRef` or `…columns[m].linkedRef`). The `key` must exist at the same level (the type's fields, or the columns of the same `table`) and be a `ref` field or column; otherwise the error points at the `linkedRef`.
- **Version contract:** adding, changing or removing `linkedRef` is compatible and never requires a migration (see "Version contract").

## Relations between annotations

Always within the same specialization.

- `allowedChildren`: types that can be linked (via `parentAnnotationId`) to this one. An owner can have N children, including of the same type. The children must be in **another layer** (from `formatVersion` 13, also in the owner's **same layer**: see "Children by layer and group"). Each item is the id of a type or, from `formatVersion` 11, a `{ layer, groups? }` clause that covers a layer or its groups (see "Children by layer and group").
- `requiresOwner: true`: the annotation needs exactly one owner, of a type that lists it in `allowedChildren` (by id or by the clause that covers it).
- `childRoles` (`formatVersion` 11): the roles in which a child links to the owner (see "Link roles (childRoles)").

## Children by layer and group

Up to v10, `allowedChildren` lists the children **one by one**, by id. An events layer with thirty types forces each owner to repeat the thirty ids, and a new type in the layer requires editing all the owners. `formatVersion` 11 lets an item of `allowedChildren` be, instead of the id, a **clause** `{ "layer": "<layer id>", "groups": ["<id>", …] }` (`groups` is optional), and lets the layer declare **groups** (`layers[].groups`) that its types belong to (`annotationTypes[].groups`).

```json
{
  "formatVersion": 11,
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "allowedChildren": [{ "layer": "eventos" }],
          "fields": []
        },
        {
          "id": "card",
          "name": "Card",
          "allowedChildren": [{ "layer": "eventos", "groups": ["navegacao"] }, "submit"],
          "fields": []
        }
      ]
    },
    {
      "id": "eventos",
      "name": "Events",
      "color": "#E53935",
      "groups": [
        { "id": "navegacao", "name": "Navigation" },
        {
          "id": "dados",
          "name": "Data",
          "description": "Events that read or write data."
        }
      ],
      "annotationTypes": [
        {
          "id": "navigate",
          "name": "Navigate",
          "groups": ["navegacao"],
          "requiresOwner": true,
          "fields": [{ "key": "destino", "type": "string", "required": true }]
        },
        {
          "id": "back",
          "name": "Back",
          "groups": ["navegacao"],
          "requiresOwner": true,
          "fields": []
        },
        {
          "id": "submit",
          "name": "Submit",
          "groups": ["dados"],
          "requiresOwner": true,
          "fields": []
        }
      ]
    }
  ]
}
```

- **The clause.** Without `groups`, it covers **all the types of the layer** (the Button above accepts every event, including ones added later). With `groups`, it covers the types of the layer that are in **any** of the listed groups (the Card accepts `navigate` and `back`, plus the `submit` cited by id). The clause only has `layer` and `groups`; any other property is an error, and so is `groups: []` (for the whole layer, omit `groups`).
- **The resolved set.** The types an owner accepts as children are the **union of the items, in their order**; within a clause, the types come in the layer's order; a type that appears more than once stays in the **first** position. A text id is still a single type, in another layer, as before. Every read of "who can be a child of whom" (the owner's editor, link validation, `requiresOwner`) uses this same set.
- **The groups.** `layers[].groups` is a list of `{ id, name, description? }`: `id` non-empty and unique **within the layer**, `name` non-empty, `description` optional. The order of the list is the order of the headers with which the app presents the types. `annotationTypes[].groups` is the non-empty, duplicate-free list of ids of groups of the **type's own layer** that the type belongs to; a type can be in several groups, and a type without `groups` only gets in through a whole-layer clause or through its own id. A group is just a grouping: it does not change what the type is or where it lives.
- **Another layer, as always (up to 12).** The clause's `layer` must exist and, up to `formatVersion` 12, **cannot be the owner's own layer** (the error is the usual one: `children must be in another layer`); a `group` must exist **in the clause's layer**. Version 13 changes only this rule (see below).
- **`requiresOwner`** is checked against the resolved set: the type must be in the set of some owner, whether by id, by whole layer or by group. The owner must be **another** type: if the only type that lists it is itself (in `formatVersion` 13, which accepts children of the own layer), no annotation could be the owner and the error is `"t" requires an owner, but no other type accepts it as a child (only itself lists it in allowedChildren)`, at the path `…annotationTypes[n].requiresOwner`.
- **Warnings** (`specWarnings`; they do not block): `allowedChildren` with 20 ids or more **as text** warns `N types listed one by one; a { layer, groups } clause covers the layer or the groups` (with 19, it does not); a declared group that no type uses also warns.
- **Outside the version contract:** adding, changing or removing `groups`, and replacing a list of ids with a clause, is compatible and never requires a migration (see "Version contract"). `diffSpecs` produces no difference for `allowedChildren`, as today, nor for `groups`.
- Only from `formatVersion` 11: the clause, `layers[n].groups` and `annotationTypes[m].groups` in an earlier version are the error `only allowed with formatVersion 11`, at the exact path (`layers[0].annotationTypes[0].allowedChildren[0]`, `layers[1].groups`, `layers[1].annotationTypes[0].groups`).

### Children of the layer itself (`formatVersion` 13)

Some types chain **in the same layer**: an event that triggers another (the `send-http-request` call has the Success result and the Failure result, and each one triggers a next event of the same events layer). Up to 12, this forced duplicating the layer or creating fields on the type (`chainedAfter`, `trigger`). `formatVersion` 13 lets `allowedChildren` accept the owner's own layer: the **clause** `{ "layer": "<the type's own layer>" }` (with or without `groups`) and the **id of a type in the same layer**, **including the type's own id**.

```json
{
  "formatVersion": 13,
  "layers": [
    {
      "id": "eventos",
      "name": "Events",
      "color": "#E53935",
      "annotationTypes": [
        {
          "id": "click",
          "name": "Click",
          "allowedChildren": ["send-http-request"],
          "fields": []
        },
        {
          "id": "send-http-request",
          "name": "Send HTTP request",
          "requiresOwner": true,
          "allowedChildren": [{ "layer": "eventos" }],
          "childRoles": [
            { "id": "success", "name": "Success" },
            { "id": "failure", "name": "Failure" }
          ],
          "fields": [{ "key": "url", "type": "string", "required": true }]
        }
      ]
    }
  ]
}
```

In the project, the link tree looks like this (event `e1` owns three children, each in its own role, in the same layer as `Click`):

```text
Click
└── e1  send-http-request          (role: click, in the button's Click)
    ├── e2  send-http-request      (role: success)
    ├── e4  send-http-request      (role: success)
    └── e3  send-http-request      (role: failure)
```

- **What changes in the project.** The **typed** annotation can have an owner in the **same layer** when the owner's type accepts its type (by id or by the own-layer clause); the **free** annotation still only has an owner in **another layer** (the `mapping.json` schema v15 describes the rule). An owner in another layer is still valid as before.
- **No cycle.** The chain of owners never returns to an annotation already visited: a type that accepts itself allows `e1` to own `e2`, but `e2` cannot own `e1`, nor can an annotation own itself (`invalid-annotation-parent`).
- **`requiresOwner`** is checked against the resolved set, also with the owner's own layer: the `send-http-request` above only exists linked to a `Click` or to another `send-http-request`.
- **The "when" is a role.** To chain, the child links to the previous event in a `childRoles` of the owner type (Success, Failure), instead of a `chainedAfter` or `trigger` field on the child (see "Link roles (childRoles)").
- Only from `formatVersion` 13: in an earlier version, the own-layer clause is the error `layer "eventos" is the type's own; children must be in another layer` (at the path `….allowedChildren[k].layer`) and the id of a type in the same layer is `type "x" is in the same layer; children must be in another layer`.

## Roles on the link (childRoles)

An owner sometimes links the same child type at **different points** of itself: the Button has a click event and a press event, and both are of type `navigate`. When the child needs to say **at which point of the owner it links**, that is a **role**, not a field of the child nor a type id (when only the link point changes, do not create a type per trigger, such as `onClick` and `onHold`, nor a `trigger` field on each event). `formatVersion` 11 declares the roles on the **owner**, with `childRoles`, and a name for the selector, with `childRolesLabel`.

```json
{
  "id": "button",
  "name": "Button",
  "allowedChildren": [{ "layer": "eventos" }],
  "childRolesLabel": "Trigger",
  "childRoles": [
    { "id": "click", "name": "Click" },
    { "id": "hold", "name": "Press", "description": "Long press on the button." }
  ],
  "fields": []
}
```

- `childRoles`: **non-empty** list of `{ id, name, description? }`, with `id` non-empty and **unique within the type** and `name` non-empty. The role belongs to the **link** between the owner and the child, not to the child: the same child type can occupy different roles in the same owner (one `navigate` on click, another on press) and in different owners.
- `childRoles` is only valid on a type **with `allowedChildren`** (without children there is no link to carry a role): otherwise it is an error.
- `childRolesLabel`: non-empty text, the name the app uses for the role selector ("Trigger", "Slot", "Position"). Only valid with `childRoles` (otherwise it is an error). Without it, the app uses **Papel** (pt-BR) and **Role** (en-US).
- **In the version contract (every version with roles, from `formatVersion` 11 on; the step that covers the breaking change is from `formatVersion` 12):** the role's `id` is data that annotations store (`parentRole`). **Removing** a role from a type, or giving `childRoles` to a type that had none, is **breaking** and requires a `rename-role`, `remove-role` or `set-role` step in `migrations`; **adding** a role to a type that already had roles is additive (see "Version contract"). The role's `name` and `description`, the order of the `childRoles` and the `childRolesLabel` remain outside the contract.
- Only from `formatVersion` 11 (in an earlier version the error is `only allowed with formatVersion 11`, at the path `layers[0].annotationTypes[0].childRoles` or `….childRolesLabel`). The role migration steps (`rename-role`, `remove-role` and `set-role`) are from `formatVersion` 12.

## Document in an external repository (docRepos)

Up to v10, a type's `doc` is an `.md` file **inside the package**. When the component's documentation lives in the design system's or the contract's repository, and not in the specialization folder, copying it into the package creates a second source that goes stale. `formatVersion` 11 declares the document repositories (`docRepos`) at the root and lets the type's `doc` point to a file in one of them.

```json
{
  "docRepos": [
    {
      "id": "design-docs",
      "url": "https://gitlab.empresa.com/grupo/design-docs",
      "urlTemplate": "https://gitlab.empresa.com/grupo/design-docs/-/blob/main/{path}",
      "ref": "main"
    }
  ],
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "doc": { "repo": "design-docs", "path": "components/button.md" },
          "allowedChildren": [{ "layer": "eventos" }],
          "childRolesLabel": "Trigger",
          "childRoles": [
            { "id": "click", "name": "Click" },
            { "id": "hold", "name": "Press" }
          ],
          "fields": []
        }
      ]
    },
    {
      "id": "eventos",
      "name": "Events",
      "color": "#E53935",
      "groups": [{ "id": "navegacao", "name": "Navigation" }],
      "annotationTypes": [
        {
          "id": "navigate",
          "name": "Navigate",
          "groups": ["navegacao"],
          "requiresOwner": true,
          "fields": [{ "key": "destino", "type": "string", "required": true }]
        }
      ]
    }
  ]
}
```

- `docRepos`: list of `{ id, url, urlTemplate?, ref? }`, with the **same rules as a platform's `repo`** (see "Platforms and code"): `url` required, `http://` or `https://`, no spaces; `urlTemplate` optional, `http(s)://` and with `{path}`; `ref` optional, non-empty text, informational; any other property is rejected. `id` in the format `[a-z0-9-]+` (that of the platform id) and **unique** in the list.
- `doc` in **two ways**: **text** (`"docs/button.md"`) is the package's `.md` file, as since v4; an **object** `{ "repo": "<docRepos id>", "path": "<path>" }` is a file in the declared repository. The `repo` must exist in `docRepos`, and the object has no other property.
- `path` follows the rules of `code`'s `path`: relative to the repository root, `/` as the separator, no `.`, `..` or leading `/`. In addition it ends in **`.md`** and **has no `#`** (the anchor inside the document is not part of the file path).
- **The package does not carry the document.** The `doc` object does not count as a cited package file: a specialization whose only cited files are external documents is valid as a **standalone file** (see "Library: the package"), and level 1 of package validation does not check the external document (the app does not download it; whoever reads it reaches it through the repository).
- **Outside the version contract:** adding, changing or removing `docRepos`, and switching the `doc` between text and object, is compatible and never requires a migration (see "Version contract"); `diffSpecs` produces no difference.
- **Warning** (`specWarnings`; it does not block): a `docRepos` repository that no `doc` uses, neither a type's nor a library document's (see "Library documents (`formatVersion` 21)").
- Only from `formatVersion` 11 (in an earlier version the error is `only allowed with formatVersion 11`, at the path `docRepos` or `layers[0].annotationTypes[0].doc`, the latter when the `doc` is an object).

## References and tags

A `ref` field points to a **target**. Valid targets are:

- tuples of **free** annotations, if `accepts.free` is `true`;
- fields of typed annotations (any applied specialization) whose `tags` contains some tag of `accepts.tags`; in a `table` with `tags`, each row is a target, named by the `rowLabel` column (from `formatVersion` 34 also the rows of a nested `table` column that declares `tags`, named by its own `rowLabel`);
- from `formatVersion` 35, a simple field inside objects only (no `table` on its path) that declares `tags`: the target is a `FieldRef` whose `key` is the dotted path (`{ annotationId, key: "form.fieldName" }`);
- the **whole annotation** of one of the types in `accepts.annotations` (from `formatVersion` 14).

**`accepts.annotations` (`formatVersion` 14).** Non-empty list of items with the syntax of `allowedChildren`: the id of a type or a clause `{ "layer": "<id>", "groups": ["<id>", …] }` (without `groups`, it covers all the types of the layer), all from the **same specialization**, and the resolver is the same (`resolveTypeItems`). The type's own layer is valid. With `annotations`, the reference points to the annotation, not to a field of it; it can come together with `tags` and `free`. Errors, with the texts of `allowedChildren`: `layer "x" does not exist in the specialization`, `group "g" does not exist in layer "c"` and `type "t" does not exist in the specialization`; `annotations: []` is an error (`cannot be empty`); before 14 it is `only allowed with formatVersion 14`, at the path `layers[i].annotationTypes[j].fields[k].accepts.annotations` (and `….columns[m].accepts.annotations` in a column).

```json
{
  "key": "item",
  "type": "ref",
  "required": true,
  "accepts": { "annotations": [{ "layer": "componentes" }] }
}
```

Recommended tag (reuse it in new specializations): **`data-field`** — attribute of a data model (class, entity, DTO).

## Platforms and code

A type's `code` says how to create an instance of it on each platform: `symbol` is what is called, `path` is the file that defines it, `params` and `values` say how to pass the fields, `notes` gives guidance. The agent reads the file to learn the signature and writes the call in the solution. The mapping stores nothing about the solution: it does not know where it is or what was written in it, and the `code` is not the code generated for an annotation.

**Naming and structure rules (information, never a block).** A field `key` is the target platform's own name for the parameter, and its `label` is that same name; a slot's content takes the slot name when it has one kind of content and the slot plus the inner composable when it has more; an argument of a nested call is the outer parameter plus the inner name (`horizontalArrangementSpacedBy`). To choose between a table, a slot and a composition, ask who assembles the parts in the real code: whoever uses the component (lambda, children, slot) → a slot with child markings; fixed parts the component always draws → a composition (a `component` node with no marking of its own); a data list with a closed set of shapes → a `table` with `repeat`. A library's field may carry a platform's accessibility name (`contentDescription` in a Compose library); only the core keeps those names out (#1081 decision 3).

A **platform** is a code target where the agent writes the solution: the Android app, the iOS app, the BFF that generates the JSON of an SDUI screen. `formatVersion` 2 declares the platforms and the types' `code`; 5 adds the `repo`, the library's repository on that platform. `formatVersion` 1 is still valid: it is 2 without platforms and without `code`. The app core is generic; platforms, languages and instantiation code come in only through these properties.

| Property    | Where                      | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `platforms` | root (optional)            | List of `{ id, name, language, repo? }`: the code targets where the agent writes the solution. `id` in the format `[a-z0-9-]+` and unique in the specialization; `name` is displayed; `language` is informational (it tells the agent which language to write the call in).                                                                                                                                                                                                          |
| `repo`      | `platforms` entry (v5)     | Optional, only in `formatVersion` 5. The library's repository on that platform, where the files cited in the `path`s are: `{ url, urlTemplate?, ref? }` (below). Without it, the agent only reaches the file through the local clone that the project reports.                                                                                                                                                                                                                       |
| `layout`    | `platforms` entry (v46)    | Optional, only from `formatVersion` 46. How the library writes a child's own layout keys on that platform (see "Child layout code (`layout`)").                                                                                                                                                                                                                                                                                                                                      |
| `code`      | annotation type (optional) | Object keyed by **declared platform id**: how to create an instance of the type on each one. Each entry has the properties below.                                                                                                                                                                                                                                                                                                                                                    |
| `symbol`    | `code` entry (required)    | What is called to create an instance of the type on that platform: a composable, a view, a class, the BFF function that generates the component's JSON. The agent writes the call to this symbol.                                                                                                                                                                                                                                                                                    |
| `path`      | `code` entry (optional)    | The file that defines the `symbol`, **relative to the root of the platform's `repo`** (`/` as the separator, no `.`, `..`, leading `/` or drive letter, no line). The agent reads it to learn the signature before writing the call; without `path`, the `symbol` locates.                                                                                                                                                                                                           |
| `params`    | `code` entry (optional)    | The name each field of the type is passed under in the call: key of a field of the type → parameter name. Fields not in `params` are not passed.                                                                                                                                                                                                                                                                                                                                     |
| `values`    | `code` entry (optional)    | How each `enum` value is written in code: key of an `enum` field → (value in the mapping → text in code). From `formatVersion` 42 also an `icon` field: the key is an icon name (`add`, `<pack>:<name>`) and a key that is not one is an error at its path. A value without a translation is passed as is. From `formatVersion` 43 a translation may be `null`: that value is written as **no argument** (the parameter is left out of the call, and the library's default applies). |
| `rows`      | `code` entry (optional)    | From `formatVersion` 42. What creates each **row of a `table` field**: key of a top-level `table` field → a row code (see "Row code (`rows`)"). Without it, `get_code_hints` passes the rows as plain objects.                                                                                                                                                                                                                                                                       |
| `notes`     | `code` entry (optional)    | Free guidance for the agent writing the call: what to pass beyond the fields, order, cautions.                                                                                                                                                                                                                                                                                                                                                                                       |
| `variants`  | `code` entry (optional)    | From `formatVersion` 9. An `enum` field of the type chooses the code variant, which replaces `symbol`, `path` and `notes` and adds to `params` and `values` (see "Code variants").                                                                                                                                                                                                                                                                                                   |
| `slots`     | `code` entry (optional)    | From `formatVersion` 17. Slot id → name of the parameter that receives it (`{ "navigationIcon": "navigation" }`); without an entry, the parameter is the slot's own `id` (see "Slots of the type (`slots`)").                                                                                                                                                                                                                                                                        |

A platform's `repo` has three properties:

| Property      | Required | Description                                                                                                                                                                                                                                                                                                                 |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`         | yes      | Address of the library's repository on that platform (`http://` or `https://`, no spaces).                                                                                                                                                                                                                                  |
| `urlTemplate` | no       | Template for the address of **one file**, with `{path}` (e.g. `https://github.com/org/app-android/blob/v3/{path}`). It suits GitHub, GitLab, Bitbucket or an internal server. A `{line}` is accepted and dropped from the link, because the `path` has no line. Without it, the app and the MCP server do not build a link. |
| `ref`         | no       | The revision (tag, branch or commit) of the library that the `code` corresponds to. Informational: the app and the MCP server show it, but do not use it to build the link (whoever wants it in the link writes it in the `urlTemplate`). Non-empty text.                                                                   |

- **How the agent reaches the file.** Through the address: the `urlTemplate` of the platform's `repo`, in the specialization that owns the type, with `{path}` replaced by the `path` (each segment encoded, the `/` kept). The app shows the "Definition" row in the typed annotation's Details with this link right after the specialization is applied, and the MCP server returns the address. Or through the local clone: the project can store where the library is cloned (`platformRepos[<platform>].localPath`, a local overlay; see [`FORMAT.md`](FORMAT.md), "Fields of v11"), and the file's local path is the `localPath` plus the `path`.
- Platforms with the **same `id`** in different specializations are the same code target (the project stores a single local clone for them). Each specialization declares the `repo` of its own library, and they can differ: a type's link uses the `repo` of its specialization.
- `code` is only valid in specializations that declare `platforms`. The ids cited in `code` must exist in `platforms`, and the keys of `params` and `values` must be fields of the type.

### Child layout code (`layout`)

A marking can carry its own place in the slot of its parent: `align`, `justify`, `weight` and `span`. From `formatVersion` 46 a `platforms` entry declares once, in `layout`, how its library writes them in code, so `get_code_hints` can give the line next to the call. `layout` is an object keyed by the **layout type of the parent's slot** (`row`, `column`, `grid`, `none`). Each entry maps a marking key to a code template that cites `{weight}`, `{align}`, `{justify}`, `{span}` or `{place}` (the pair `<align>-<justify>`, for a box's two-axis alignment) and, from `formatVersion` 47, `{weightFill}`. An optional `values` translates a value per layout type and placeholder. The Compose example:

```json
"platforms": [
  {
    "id": "compose",
    "name": "Compose",
    "language": "kotlin",
    "layout": {
      "row": { "weight": "Modifier.weight({weight}f{weightFill})", "align": "Modifier.align(Alignment.{align})" },
      "column": { "weight": "Modifier.weight({weight}f{weightFill})", "align": "Modifier.align(Alignment.{align})" },
      "none": { "align": "Modifier.align(Alignment.{place})" },
      "grid": { "span": "GridItemSpan({span})" },
      "values": {
        "row": {
          "align": { "start": "Top", "center": "CenterVertically", "end": "Bottom" },
          "weightFill": { "true": "", "false": ", fill = false" }
        },
        "column": {
          "align": { "start": "Start", "center": "CenterHorizontally", "end": "End" },
          "weightFill": { "true": "", "false": ", fill = false" }
        },
        "none": { "place": { "start-start": "TopStart", "center-center": "Center", "end-end": "BottomEnd" } }
      }
    }
  }
]
```

- A template that names a key the marking does not set writes nothing (`{place}` needs both `align` and `justify`), and a value with no translation is passed as it is, as `code.values` does.
- **`{weightFill}` (v47, stage #5622, WF4).** The weight's second parameter, as Compose's `fill` of `Modifier.weight(w, fill)`: any template of an entry may cite it, and it writes `true` or `false`, the marking's `weightFill` or `true` when the marking has none. It is not a key of an entry (it has no line of its own: a `weightFill` entry key is the unknown-key error); `values.<layout type>.weightFill` translates it with the keys `"true"` and `"false"` only (any other key is an error at its path), and an empty translation writes nothing in its place. The example above writes `Modifier.weight(1f, fill = false)` for a `row` child with `weight: 1` and `weightFill: false`, and `Modifier.weight(2f)` for `weight: 2` alone. Without `values`, `Modifier.weight({weight}f, fill = {weightFill})` writes `fill = true` for a marking without the key. Before 47, `{weightFill}` and `values.*.weightFill` are `only allowed with formatVersion 47`, at their path.
- **Checks (level 1).** An unknown layout type (`unknown layout type "<key>"`) or key (`unknown layout key "<key>"`) and a placeholder outside the six (`unknown placeholder "<name>"`) are errors at their path (`platforms[i].layout.row.weight`). A template is non-empty text. Before 46 the key is `only allowed with formatVersion 46`, at `platforms[i].layout`. It is outside the version contract.
- `get_code_hints` gives each tree node `layout: { parent, align?, justify?, weight?, span?, code? }`: the layout type of the parent's slot (`none` when the slot declares none), the keys the marking sets and `code`, the lines the platform's `layout` writes for them. A marking whose parent lays nothing out has no `layout`.

### Row code (`rows`)

A `table` field is often a list of objects in the library's code (`items = listOf(TabMetadata(title = "Home", icon = IconToken.IC_ADD))`) or a key/value map. From `formatVersion` 42 a `code` entry (and each `variants` case) declares it in `rows`, one entry per top-level `table` field: `"rows": { "items": <row code> }`. A row code is **one of**:

- a **constructor**: `{ "symbol", "path"?, "params"?, "values"?, "formats"? }`. `symbol` is what is called once per row; `path` follows `code.path`; `params` is column key → parameter name (only the columns listed are passed); `values` translates an `enum` or `icon` column (`{ "icon": { "add": "IconToken.IC_ADD" } }`, the keys checked like a field's `values`); `formats` is column key → template with `{value}` (`{value}.dp`);
- a **map**: `{ "map": { "key": "<column>", "value": "<column>" } }`, two different columns of the table, optionally with `values` and `formats`. `symbol`, `path` and `params` are for a constructor and are an error beside `map`.

The field still needs its `params` entry: it names the argument that receives the rows (`"params": { "items": "items" }`); `rows` changes only what is passed. `params`, `values` and `formats` cite columns of **that** table (`"nope" is not a column of "items"`), `values` only on an `enum` or `icon` column, and a key of `rows` that is not a `table` field of the type is `"<key>" is not a table field`. A `variants` case adds or replaces `rows` per table key, as it does `params`. Before 42, `rows` is `only allowed with formatVersion 42` at `…code.<platform>.rows` (or `…variants.cases.<value>.rows`). `get_code_hints` turns the rows into calls or the map (see [`MCP.md`](MCP.md) and [`AGENT-GUIDE.md`](AGENT-GUIDE.md)); a file format plugin reads `rows` from the `specialization` of its input.

- A platform on which some type has a `path` and which does not declare `repo` produces a specialization **warning** (`path-without-repo`), not an error: the file is cited, but the agent does not know which repository to look for it in. The MCP server's use of `code` (`get_code_hints`, `find_by_code`) is in [`AGENT-GUIDE.md`](AGENT-GUIDE.md).

```json
{
  "format": "mapping-spec",
  "formatVersion": 5,
  "id": "sdui",
  "name": "SDUI",
  "version": 3,
  "platforms": [
    {
      "id": "android",
      "name": "Android",
      "language": "kotlin",
      "repo": {
        "url": "https://github.com/org/app-android",
        "urlTemplate": "https://github.com/org/app-android/blob/v3/{path}",
        "ref": "v3"
      }
    },
    {
      "id": "bff",
      "name": "BFF",
      "language": "kotlin",
      "repo": {
        "url": "https://github.com/org/bff",
        "urlTemplate": "https://github.com/org/bff/blob/v3/{path}",
        "ref": "v3"
      }
    }
  ],
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "fields": [
            {
              "key": "id",
              "type": "string",
              "required": true
            },
            {
              "key": "estilo",
              "type": "enum",
              "options": ["primary", "secondary"],
              "default": "primary"
            }
          ],
          "code": {
            "android": {
              "symbol": "com.app.ds.DSButton",
              "path": "app/src/main/java/com/app/ds/DSButton.kt",
              "params": {
                "id": "testId",
                "estilo": "style"
              },
              "values": {
                "estilo": {
                  "primary": "ButtonStyle.Primary",
                  "secondary": "ButtonStyle.Secondary"
                }
              },
              "notes": "Call the DSButton composable; the id goes in testId."
            },
            "bff": {
              "symbol": "com.app.bff.sdui.button",
              "path": "src/main/kotlin/com/app/bff/sdui/Components.kt",
              "params": {
                "id": "id",
                "estilo": "variant"
              },
              "notes": "The function returns the component node in the screen JSON."
            }
          }
        }
      ]
    }
  ]
}
```

- `android.symbol` is the composable that is called to create a Button; `android.path` is the file that defines it, and the agent reads it to see the signature before writing the call.
- `bff` is a platform like the others: the `symbol` is the **Kotlin function that generates the JSON node** of the Button (`com.app.bff.sdui.button`), with its file in `path`, and not the name of the node (`"button"`) that appears in the JSON.
- `params` says the name of the parameter that receives each field (`estilo` goes in `style` on Android and in `variant` on the BFF); `values` says how the value `primary` is written on Android (`ButtonStyle.Primary`).
- Each platform declares its library's `repo`; the `path` files are relative to the root of that repository.

### Code variants (`variants`)

On some platforms the variant of a component changes **what is called**, not a parameter: in Compose, the filled button is `Button`, the outlined one is `OutlinedButton` and the text one is `TextButton`. `formatVersion` 9 lets a platform's `code` entry declare `variants`: an `enum` field of the type chooses, by the value the annotation has, what changes in the `code`.

| Property         | Where                   | Description                                                                                                                                                                    |
| ---------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `variants`       | `code` entry (optional) | From `formatVersion` 9. `{ field, cases }`: the field that chooses the variant and what changes for each of its values.                                                        |
| `variants.field` | required                | The `key` of an `enum` field of the type, at the top level. A `table` column does not count.                                                                                   |
| `variants.cases` | required                | Object of field value (one of its `options`) → case, with at least one case. The case has `symbol`, `path`, `params`, `values` and `notes`, all optional, and cannot be empty. |

**How the case combines with the base** (the `code` entry without `variants`):

- The case's `symbol`, `path` and `notes` **replace** those of the base (only the ones the case declares; the rest comes from the base).
- The case's `params`, `values` and `slots` **add to** those of the base, key by key: the case adds or replaces the entry for that key (in `values`, the case's translation for a field replaces the base's for that field). From `formatVersion` 45 a case's `params` or `slots` entry with the value `null` **removes** the base's entry of that key from the resolved code (the case's composable does not take that parameter). `null` is an error in the base (its values are text), below 45 (`only allowed with formatVersion 45`) and for a key the base does not declare (`null only removes a key the base declares`), each at the path of the entry.
- When the annotation has a value in the field, that value chooses the case. Without a value, the field's `default` applies; without `default`, the base. A value without a case also uses the base.
- **One level only.** One field chooses the variant and the case has no `variants`. Two dimensions (for example, style and size) become an `enum` that joins them (`filled-large`) or two types, like the FAB and the Extended FAB in Compose.
- The resolved result never carries `variants`: the MCP server (`get_code_hints`, `get_marking`, `get_annotation`, `find_by_code`) and the Details' "Definition" show the code **already resolved** for the annotation's variant; `get_specialization`, `get_component` (the raw `code` comes with `include: ["code"]`) and the Catalog show the raw JSON (the Catalog also lists the variant → symbol table). The usage detail is in [`AGENT-GUIDE.md`](AGENT-GUIDE.md).

```json
{
  "id": "button",
  "name": "Button",
  "fields": [
    { "key": "label", "type": "string", "required": true },
    { "key": "enabled", "type": "enum", "options": ["true", "false"], "default": "true" },
    {
      "key": "style",
      "type": "enum",
      "options": ["filled", "outlined", "text", "tonal"],
      "default": "filled"
    }
  ],
  "code": {
    "compose": {
      "symbol": "androidx.compose.material3.Button",
      "path": "compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Button.kt",
      "params": { "enabled": "enabled" },
      "notes": "content = { Text(label) }",
      "variants": {
        "field": "style",
        "cases": {
          "outlined": { "symbol": "androidx.compose.material3.OutlinedButton" },
          "text": { "symbol": "androidx.compose.material3.TextButton" },
          "tonal": {
            "symbol": "androidx.compose.material3.FilledTonalButton",
            "notes": "content = { Text(label) }; the color comes from the tonal theme."
          }
        }
      }
    }
  }
}
```

An annotation with `style = outlined` is instantiated with `OutlinedButton` (the `path` and the `params` are those of the base, because the case only replaced the `symbol`); one with `style = filled` (the `default`, with no case) uses `Button`. The specialization must declare `formatVersion: 9` and the `compose` platform in `platforms`.

**Validation rules:** `variants` only from `formatVersion` 9 (`only allowed with formatVersion 9`, at the path `…code.<platform>.variants`); `field` required, the `key` of an `enum` field of the type (`"x" is not a field of the type` or `"x" must be an enum field of the type`, at the path `…variants.field`); `cases` with at least one case (`declare at least one case`); each key of `cases` one of the field's `options` (`"v" is not in the options of "field"`, at the path `…variants.cases.<v>`); an empty case is an error (`empty case: declare symbol, path, params, values or notes`); the case's `params` and `values` follow the rules of the base's (keys of fields of the type; `values` only for an `enum` field and only with its options); the case's `path`, the same rule as the base's `path`; any other property in `variants` or in the case is rejected.

## Calls, formats and parameter paths

`formatVersion` 16 lets a type's `code` write a call that is more than a flat list of named arguments: a parameter filled by a **factory** (`calls`), a value written through a template (`formats`) and a target that is a path or a position (`params`). They live in the `code` entry and in each `variants` case, and they stay valid in every version from 16 on.

The following keys are valid **only from `formatVersion` 16**; in an earlier version each one is the error `only allowed with formatVersion 16`, at the exact path (`…code.compose.calls`).

| Key       | Where                            | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `calls`   | `code` entry and `variants` case | Parameter that is filled by a **factory**: `{ "<parameter>": "<factory symbol>" }` (`{ "colors": "androidx.compose.material3.ButtonDefaults.buttonColors" }`). The type's fields reach it by path in `params`.                                                                                                                                                                                                                                                         |
| `formats` | `code` entry and `variants` case | How a field's value is written: `{ "<field key>": "<template with {value}>" }`, such as `{ "width": "{value}.dp" }` (the value `16` comes out as `16.dp`). The template must contain `{value}`; the key is that of a field of the type. From `formatVersion` 43 a `color` field's template may use `{hex}` instead: the color without `#`, in upper case (`Color(0xFF{hex})` writes `Color(0xFF6750A4)` for `#6750A4`); a value that is not `#RRGGBB` is passed as is. |

**Removed in 45: the signature sheet.** Versions 16 to 44 also accept `signature` and `ignore` (in a `code` entry and in a `variants` case), `fieldModels` at the root and `signature` in a type's `sources`; from 45 each is the error `only allowed up to formatVersion 44`, at its path. In 16 to 44 nothing reads the sheet any more: a missing or invalid cited sheet gives no issue and a cited sheet counts as referenced. The agent reads the parameters in the `definition` file of the `code`. `ignore` on a type's `sources` entry is a different key: it stays, as data for the file-format plugins.

### Target in `params`

In a `formatVersion` 16 or later specialization, the value of `code.<platform>.params` has three forms:

- **name** (`text`): the parameter of the same name, as always;
- **path** (`colors.containerColor`): the `containerColor` argument of the `calls.colors` factory. The first segment must be in `calls` (otherwise, the error `"colors" is not in calls`, at the path of the field in `params`);
- **positional** (`#0`): the unnamed argument at position 0, Swift's external label `_` parameter (`Text("…")`).

A path also reaches a **state holder's parameter**: with `calls.state` declared, `"direction": "state.initialValue"` is a valid target (`rememberXState(initialValue = …)`).

Before 16 the value is opaque text (parameter name, JSON field name…) and nothing changes: `.` and `#0` are not interpreted.

### `variants`: what the case replaces and what it adds

In a `variants` case, `params`, `values`, `calls` and `formats` **add up**, key by key, and the case's `calls` replaces the base's for the same parameter. From `formatVersion` 45 a `params` or `slots` entry with the value `null` removes the base's entry of that key: in Material 3, `card` with `composable = ElevatedCard` declares `"borderWidth": null` and `"borderColor": null` in `params`, and the resolved code of `ElevatedCard` has no border argument, which that composable does not take; `Card` keeps them. The field's value stays in the annotation's `values`. The `code` that the MCP returns already comes out resolved by the case, without the removed entries.

### Example

```json
{
  "formatVersion": 45,
  "platforms": [{ "id": "compose", "name": "Compose", "language": "kotlin" }],
  "layers": [
    {
      "id": "ui",
      "name": "UI",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "fields": [
            { "key": "title", "type": "string" },
            { "key": "containerColor", "type": "string" },
            { "key": "width", "type": "number" }
          ],
          "code": {
            "compose": {
              "symbol": "androidx.compose.material3.Button",
              "path": "compose/material3/Button.kt",
              "calls": {
                "colors": "androidx.compose.material3.ButtonDefaults.buttonColors"
              },
              "formats": { "width": "{value}.dp" },
              "params": {
                "title": "#0",
                "containerColor": "colors.containerColor",
                "width": "width"
              }
            }
          }
        }
      ]
    }
  ]
}
```

(The example shows only the keys of `code`; a complete specialization has `format`, `id`, `name` and `version`.)

### Validation

Validation errors, always with the path:

- `only allowed with formatVersion 16`: `calls`, `formats` or a path or positional in `params`, in an earlier version;
- `only allowed up to formatVersion 44`: `signature` or `ignore` in a `code` entry or a `variants` case, `fieldModels` at the root, `signature` in a type's `sources`, from 45;
- `formats` with a key that is not a field of the type; template without `{value}`; from `formatVersion` 43, `{hex}` is accepted in place of `{value}` and only on a `color` field (on another type, `spec.formatHexNotColor`);
- path in `params` whose first segment is not in `calls`: `"<x>" is not in calls`;
- `null` in a case's `params` or `slots`: `only allowed with formatVersion 45` below 45, `null only removes a key the base declares` for a key the base lacks; in the base `code` entry it is refused (its values are text).

In `validate_library` (which reads the package files), in addition: **warning** `no frame or component node of the library offers "<name>"` (level 2, at `inherit.<key>` of the component file): an `inherit` value that no `frame` or `component` node of the library offers in its `provide`; a slot's `provide` does not count. The field still falls back to its default.

## Slots of the type (`slots`)

A component can have several `slot` nodes, each with its own `id` (`docs/COMPONENT-FORMAT.md`). From `formatVersion` 17 the type says, per slot, **what goes in it**:

```json
{
  "id": "bar",
  "name": "Bar",
  "component": "components/bar.json",
  "fields": [{ "key": "title", "type": "string" }],
  "slots": [
    { "id": "navigationIcon", "name": "Navigation", "accepts": ["pin"], "max": 1 },
    { "id": "actions", "accepts": ["pin", { "layer": "content", "groups": ["texts"] }] },
    { "id": "content", "accepts": [{ "layer": "content", "except": ["scroll"] }] }
  ],
  "code": {
    "compose": {
      "symbol": "androidx.compose.material3.TopAppBar",
      "slots": { "navigationIcon": "navigation" }
    }
  }
}
```

| Key       | Where                            | Description                                                                                                                                                                                                                                                                                                                  |
| --------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slots`   | type                             | List of `{ id, name?, description?, accepts?, max? }`, one entry per slot of the component, unique `id`. A slot that is not listed accepts every type and has no `max`.                                                                                                                                                      |
| `id`      | `slots` entry (required)         | The `id` of a `slot` node of the component: `[a-z][a-zA-Z0-9_-]*`. The only slot of a component that has no `id` cannot be declared.                                                                                                                                                                                         |
| `name`    | `slots` entry                    | Name shown for the slot; without it, the slot's literal `label` and then its `id`.                                                                                                                                                                                                                                           |
| `accepts` | `slots` entry                    | Type ids and `{ layer, groups?, except? }` clauses, resolved like `allowedChildren` (an id of the own layer is allowed; a clause covers the types of the layer, or of its groups, minus its `except`). Not empty; without the key the slot accepts any type.                                                                 |
| `except`  | `accepts` clause (from 26)       | Ids of types that the clause covers (its layer and, with `groups`, one of its groups) and leaves out: `{ "layer": "actions", "except": ["scroll"] }` is the layer minus `scroll`. Not empty, with no repeated id. Only a slot's `accepts` clause takes it: `allowedChildren` and `accepts.annotations` still refuse the key. |
| `max`     | `slots` entry                    | How many children the slot holds: an integer ≥ 1; without the key, no limit.                                                                                                                                                                                                                                                 |
| `slots`   | `code` entry and `variants` case | Slot id → name of the parameter (or lambda) that receives the slot's children. Without an entry the parameter is the slot's `id`. The case's entries are added to the base's, key by key; from `formatVersion` 45 an entry with the value `null` removes the base's entry of that key. Outside the version contract.         |

**What the declaration does.** A child marking is in the slot **stored** in the project (`markings[].slot`, set along with its parent when it is dropped, created or placed through the MCP), whatever its rectangle; a child with no stored slot (a project from before the field, or a parent with a single slot) is in the slot its rectangle falls in, and a stored slot the component does not have gives the pending item `slot-missing` and goes by geometry. The type of the child only chooses among the slots that the geometry already gives (for a child with no stored slot): the slot that accepts the type explicitly comes first, then the ones without `accepts`. `max` makes a slot full: a new child created without geometry goes to the next slot that accepts it. `get_code_hints` puts each child inside the right parameter; a field argument with the same parameter name as a filled slot is left out, so the parameter is written once (see [`MCP.md`](MCP.md)).

**`except` (`formatVersion` 26).** A clause takes a whole layer (or some of its groups) minus the types it lists, which keeps a slot from taking the type itself or a few others: `{ "layer": "actions", "except": ["lazy-vertical-scroll"] }`. It is resolved item by item: the clause's type ids minus its `except`, and a type that **another item of the same `accepts` list** names (a type id, or another clause) is still accepted. A child of an excluded type in that slot is the existing `slot-not-accepted` pending item, and the slot is skipped when the type is placed without geometry; `get_marking` and `get_component` list `accepts` already without the excluded type. It checks the slot's **direct child** only, not a descendant.

**Validation.**

- `slots` and `code.<platform>.slots` only from `formatVersion` 17 (before that, `only allowed with formatVersion 17`, at the exact path of the key);
- `id` follows the pattern above and is unique in the type; `accepts` is not empty and its items are existing type ids or clauses with an existing layer and groups (the `allowedChildren` errors); `max` is an integer ≥ 1;
- `except` only from `formatVersion` 26 (before that, `only allowed with formatVersion 26`, at the path `…slots[s].accepts[a].except`); a non-empty list of unique ids (a repeated id is `id "<id>" repeated`), each one a type that the clause covers, otherwise `the type "<id>" is not covered by this clause`, at `…accepts[a].except[e]` (a type that does not exist, one of another layer and, with `groups`, one outside those groups all give it); `except` in `allowedChildren` or in `accepts.annotations` is still `unknown property: "except"`;
- in the package (`validate_library`): each `id` of `slots` and each key of `code.<platform>.slots` (and of the `variants` cases) must be a slot of the type's component, otherwise the error `slot does not exist in the component: <id>` at the `id` or at the key; a component whose slots have no `id` gives `slots: the component has no slot with an id`; a type without a `component` is not checked;
- from `formatVersion` 45, a `code.<platform>.slots` entry with the value `null` in a `variants` case removes the base's entry of that key, and `null` anywhere else is the error of "Calls, formats and parameter paths"; no sheet is read or checked.

## Accessibility (`accessibility`)

From `formatVersion` 18 the specialization says, per type, **what a person using assistive technology needs**: the role of the element, where its accessible name comes from and how large its touch area must be. The audit (below) reads it; nothing here changes how the annotation is drawn or saved.

```json
{
  "accessibility": { "touchTarget": { "width": 48, "height": 48, "mode": "expanded" } },
  "layers": [
    {
      "id": "ui",
      "name": "UI",
      "color": "#2563EB",
      "annotationTypes": [
        {
          "id": "icon-button",
          "name": "Icon button",
          "fields": [
            { "key": "label", "name": "Label", "type": "string" },
            { "key": "icon", "name": "Icon", "type": "string" }
          ],
          "accessibility": {
            "role": "button",
            "label": { "fields": ["label"] }
          }
        },
        {
          "id": "top-bar",
          "name": "Top bar",
          "fields": [
            { "key": "title", "name": "Title", "type": "string" },
            { "key": "navigationIcon", "name": "Navigation icon", "type": "string" },
            {
              "key": "navigationIconDescription",
              "name": "Navigation icon description",
              "type": "string"
            }
          ],
          "accessibility": {
            "role": "heading",
            "label": { "fields": ["title"] },
            "parts": [
              {
                "id": "navigation",
                "name": "Navigation icon",
                "when": "navigationIcon",
                "label": { "fields": ["navigationIconDescription"] }
              }
            ]
          }
        }
      ]
    }
  ]
}
```

**Keys.**

- **At the root:** `accessibility: { touchTarget? }`, the default touch target of every type that has an interactive `role` and does not declare its own.
- **On the type:** `accessibility: { role?, label?, touchTarget?, parts?, variants? }`. Every key is optional. `variants` is from `formatVersion` 21 (see "Role and label per case").
- `accessibility` is **outside the version contract**: adding, changing or removing it never produces a difference or a migration step. Without `accessibility` in the specialization the audit is empty.

### `role`

One of `button`, `link`, `checkbox`, `radio`, `switch`, `slider`, `textbox`, `searchbox`, `tab`, `menuitem`, `option`, `image`, `heading`, `dialog`, `navigation`, `progressbar` and `none`. The first eleven are the **interactive** ones (a person acts on them); `image`, `heading`, `dialog`, `navigation` and `progressbar` describe the element without being a control, and `none` says the element is decorative. A type without `role`, or with `none`, is **not audited by itself** (neither label nor touch target), but **its `parts` are audited all the same**.

The names are the WAI-ARIA ones, a neutral vocabulary. Each platform has its own name for the same idea; this table is documentation only, the format never reads it:

| `role`                 | Compose (`Role` / `semantics`)        | SwiftUI (`accessibilityAddTraits`)      | HTML (`role`)                   | Flutter (`Semantics`)                       |
| ---------------------- | ------------------------------------- | --------------------------------------- | ------------------------------- | ------------------------------------------- |
| `button`               | `Role.Button`                         | `.isButton`                             | `button`                        | `button: true`                              |
| `link`                 | `Role.Button` with a click label      | `.isLink`                               | `link`                          | `link: true`                                |
| `checkbox`             | `Role.Checkbox`                       | `.isButton` with the toggle value       | `checkbox`                      | `checked: <bool>`                           |
| `radio`                | `Role.RadioButton`                    | `.isButton` with the selected value     | `radio`                         | `inMutuallyExclusiveGroup: true`, `checked` |
| `switch`               | `Role.Switch`                         | `Toggle` (the toggle trait is implicit) | `switch`                        | `toggled: <bool>`                           |
| `slider`               | `Role.Slider`, `progressBarRangeInfo` | `.isAdjustable` (`Slider`)              | `slider`                        | `slider: true`                              |
| `textbox`, `searchbox` | `editableText`, `Role` not needed     | `TextField`, `.isSearchField`           | `textbox`, `searchbox`          | `textField: true`                           |
| `tab`                  | `Role.Tab`                            | `.isButton` with the selected value     | `tab`                           | `selected: <bool>`, `button: true`          |
| `menuitem`, `option`   | `Role.DropdownList`, `selectable`     | `.isButton`                             | `menuitem`, `option`            | `button: true`, `selected`                  |
| `image`                | `Role.Image`                          | `.isImage`                              | `img`                           | `image: true`                               |
| `heading`              | `heading()`                           | `.isHeader`                             | `heading`                       | `header: true`                              |
| `dialog`               | `paneTitle`                           | `.isModal`                              | `dialog`                        | `scopesRoute: true`, `namesRoute: true`     |
| `navigation`           | `isTraversalGroup`                    | (a container, no trait)                 | `navigation`                    | (a container, no flag)                      |
| `progressbar`          | `progressBarRangeInfo`                | `ProgressView`                          | `progressbar`                   | `value`                                     |
| `none`                 | `clearAndSetSemantics {}`             | `.accessibilityHidden(true)`            | `presentation` or `aria-hidden` | `ExcludeSemantics`                          |

### `label`

`label: { fields: [<key>, …], required? }`. The **first field with a value** gives the accessible name (the text a screen reader speaks). Each key is a `string` or `enum` field of the type. `required` defaults to `true` for an interactive `role` and to `false` otherwise.

A `label` on a type **without** `role`, or with `none`, is valid but has no effect (the audit does not read the type itself, and `get_component` does not report it): `validate_specialization` and `validate_library` return the warning `label-without-role` at `…accessibility.label`.

An interactive `role` **without** `label` is valid: there is no label audit, only the touch target audit. The name then comes from code (a `slider` whose name is the label next to it, a button whose text is its content). After an import from the platform, the author links `label` to the field that the import filled from the platform's accessibility parameter (`contentDescription` in Compose, `accessibilityLabel` in SwiftUI, `aria-label` in HTML, `semanticLabel` or `Semantics.label` in Flutter): those names appear only here and in the skill, never in the core.

### `parts`

A **part** is something inside the type that has its own accessible name and is not an annotation of its own: an icon that comes by field, an item of a table. `parts: [{ id, name?, when, label?, role? }]`:

- `id` is unique in the type; `name` defaults to the `id` and is what the pending item shows; `role` defaults to `button`.
- `when` says **when the part exists**: a field key (the part exists when the field has a value), the name of a `table` field (one part **per row**) or `<table>.<column>` (one part per row in which the column has a value). A `when` that is neither a field nor a table, or a table or column that does not exist, is an error.
- `label.fields` of a part: for a part that depends on a field, field keys (`string` or `enum`); for a table part, `<table>.<column>` **of the same table** (a column of another table is the error `fields of another table`). By the rule above, `required` defaults to `true` for an interactive part role.
- A part has **no `touchTarget`**: the key is an error (`a part has no touch target`), because a part has no rectangle of its own. The type's marking is the only rectangle.
- **Parts are audited whatever the type's `role`**: a `top-bar` with `role: "heading"` or no `role` at all still has its navigation icon checked.
- **A child in a slot is audited by its own type.** When the type has slots, a part whose `when` field is inactive because a child filled the slot (`inactiveFields` in the drawing, see `docs/COMPONENT-FORMAT.md`) is **skipped**: the icon-button that is the child is audited by its own `accessibility`, not by the part. Without a drawing for the marking, no part is skipped.

### `touchTarget`

`touchTarget: { width, height, mode?, spacing? }`, with `width` and `height` greater than 0, in **component units** (the same units as `size` and `minSize` of the component). At the root it is the default; on a type it **replaces** the root's, and `false` turns the type's touch audit off. It only applies to a type with an interactive `role` (on another `role`, or without one, it is an error).

`mode` says what the number means:

- `visual` (default): the **marked rectangle** is the touch area, so it must be at least the minimum.
- `expanded`: the platform grows the touch area up to the minimum by itself (for example Compose's `minimumInteractiveComponentSize`), so a smaller drawing is fine and the size audit **skips the type**. The overlap audit (below) still reads it: it compares the area the platform grows (the rectangle grown to the minimum, around its center) with the neighbors'.

From `formatVersion` 27, `spacing` (a boolean) switches on the **spacing exception of WCAG 2.5.8**: with `spacing: true`, an undersized `visual` target (below the minimum on an axis, with the 1 px tolerance) still passes when a **circle** centered on its rectangle, with the side of the minimum as its diameter (`ceil(side × density)` image pixels), touches no neighbor: another marking's touch area (the grown area if it is `expanded`, the rectangle if it is `visual`) or the circle of another undersized `visual` target. A hit counts only when it is more than 1 px deep. `spacing: false` is the same as no key, and the type's own `touchTarget` replaces the root's whole, its `spacing` included. The audit reads the key (see "The audit"). The errors are all at the path `…touchTarget.spacing`:

- before `formatVersion` 27: `only allowed with formatVersion 27` (even for `false`);
- not a boolean: `must be true or false`;
- `spacing: true` with `mode: "expanded"`: `spacing: only valid with mode "visual"`;
- `spacing: true` with a `width` different from the `height`: `spacing: needs width equal to height` (the circle needs a square minimum).

Example minimums, which live **only in the documentation and in the skill**, never in the core:

| Platform or rule | `touchTarget`                                                      |
| ---------------- | ------------------------------------------------------------------ |
| Android          | `{ "width": 48, "height": 48, "mode": "expanded" }`                |
| iOS              | `{ "width": 44, "height": 44, "mode": "visual" }`                  |
| Web, WCAG 2.2 AA | `{ "width": 24, "height": 24, "mode": "visual", "spacing": true }` |

**Density.** The minimum is in units and the rectangle is in image pixels, so the audit converts: minimum in pixels = `ceil(width × density)` by `ceil(height × density)`, where `density` is the container's effective density (`add_container` and `update_container` set it; a marking inside another container uses that container's). A 108 × 120 px button in a 3x container is 36 × 40 units; against 44 × 44 the minimum is 132 × 132 px. The audit tolerates **1 px per axis**, like the slot tolerance. A marking whose owner is an **arrow** has no rectangle: only its label is audited, never its touch target.

### Role and label per case (`variants`)

Some components change their **role** or their **accessible name** with an `enum` field: a chip is a `button` when it is an assist chip and a `checkbox` when it is a filter or an input chip; a segmented control is a `radio` group with a single choice and `checkbox` items with several. `variants` is the same mechanism as `code.variants` ("Code variants (`variants`)"), applied to `accessibility`. From `formatVersion` 21, `accessibility: { …, variants: { field, cases } }`:

- `field`: the `key` of an `enum` field of the type, at the top level (a `table` column does not count).
- `cases`: an object of field value (one of its `options`) → case, with at least one case. A case has `role`, `label` or both; an empty case is an error.

```json
{
  "id": "chip",
  "name": "Chip",
  "fields": [
    { "key": "label", "name": "Label", "type": "string" },
    {
      "key": "kind",
      "name": "Kind",
      "type": "enum",
      "options": ["assist", "filter", "input"],
      "default": "assist"
    }
  ],
  "accessibility": {
    "role": "button",
    "label": { "fields": ["label"] },
    "touchTarget": { "width": 48, "height": 48, "mode": "expanded" },
    "variants": {
      "field": "kind",
      "cases": {
        "filter": { "role": "checkbox" },
        "input": { "role": "checkbox" }
      }
    }
  }
}
```

**Resolution, per marking.**

- The annotation's value of `field` chooses the case; with no value, the field's `default`; with neither, or with a value that has no case, the **base** (the `accessibility` entry without `variants`) applies.
- The case **replaces** `role` and/or `label` (the whole `label`, never field by field); what the case does not declare stays from the base. In the example, an `assist` chip is a `button` and a `filter` chip is a `checkbox`, both named by `label`.
- `label.required` defaults by the **resolved** role: required for an interactive role, optional otherwise. A `filter` chip with no label is therefore pending as a `checkbox` with a required label (`accessible-label-missing`), the same as a `button`.
- `touchTarget` and `parts` **stay from the base**: a case cannot declare them. The touch target is audited only when the **resolved** role is interactive.
- The audit, the Incomplete count, the Details, `get_code_hints` (its `accessibility.role` and `label`) and the `audit` and `issues` of the MCP reads follow the case. `get_component`, and the type in `get_marking` and `get_annotation`, carry `accessibility.variants` with **each case resolved**: the effective role, the label with `required` filled and the `touchTarget` when the role is interactive.
- **One level only**, as in `code.variants`: two dimensions become an `enum` that joins them.
- Warning `label-without-role` also applies to a case whose resolved role is absent or `none` and that declares a `label`, at `…accessibility.variants.cases.<option>.label`.
- Outside the version contract: adding, changing or removing `variants` produces no `diffSpecs` difference and needs no migration; the `version` does not rise.

**Validation rules** (errors at `…accessibility.variants`): `only allowed with formatVersion 21` before 21; `"x" is not a field of the type` and `"x" must be an enum field of the type` at `field`; `declare at least one case` when `cases` is empty; `"v" is not in the options of "field"` at the case; `empty case: declare role or label`; `role "x" is invalid; use …` for a role off the list; a `label` field that is not a field of the type or not `string` or `enum`; any other key in `variants` or in a case, `touchTarget` and `parts` included, is `unknown key: <key>`.

### The audit

The audit is a pure function of the project and the specialization (`accessibilityAudit`, `src/model/accessibility.ts`) and gives three different things:

- **Pending item `accessible-label-missing`**: a type or a part with `label.required` whose `label.fields` are all empty (for a table part, in its row). It is a normal pending item (it counts in Incomplete, lists the part by `name` and, for a table, the row number from 1). Text: "Missing accessible label: <field label>" for the type, "Missing accessible label in part <name>" for a field part and "Missing accessible label in part <name>, row <n>" for a table part.
- **Warning `touch-target-small`**: a type with an interactive `role` and a `visual` touch target whose marked rectangle is below the minimum. It is **not** a pending item and **does not count in Incomplete**: it is a design finding, with the actual size, the minimum in units, the minimum in pixels and the density (up to 3 decimals, no trailing zeros, for example 2.625). The text never names a platform unit. With the **spacing** (`touchTarget.spacing: true`, `formatVersion` 27, mode `visual`, square minimum), an undersized `visual` target **passes** when the circle of the minimum's diameter, centered on its rectangle, is clear: it has no `touch-target-small` then. When a neighbor blocks the circle, the finding is the usual one (same numbers) and also **names the first blocker** (`spacing: { other }`, the annotation and its marking), picked by the project order of the other marking and then by the annotation order. A blocker is any other participant (an annotation of an interactive role with a touch target, on a different marking in the same space, neither inside the other; arrows and `touchTarget: false` take no part): its touch area (the grown area when `expanded`, the rectangle when `visual`, so a full-size `visual` neighbor blocks too) or the circle of another undersized `visual` participant, whether or not its own specialization has `spacing`. A hit counts only when more than **1 px deep** (circle against rectangle: radius minus distance; two circles: the radii sum minus the distance between centers). Without `spacing` nothing changes.
- **Warning `touch-target-overlap`** (stage #1998): the touch area of an interactive annotation overlaps the touch area of another interactive annotation, so a tap near the border can hit the wrong one. It compares **two markings in the same space** (the same container, or both on the canvas), **neither inside the other** (a parent and its child, at any depth, are never compared), where **at least one** of the two is `expanded`: the `expanded` area is the rectangle grown to the minimum around its center (never shrunk), the `visual` one is the rectangle. Two `visual` areas are not reported here, because two rectangles that already overlap are a drawing matter, not a touch one. The intersection must be more than **1 px on each axis** (the same tolerance as the size check). An arrow has no rectangle, and a type with `touchTarget: false`, a non-interactive role or no `touchTarget` takes no part. Like `touch-target-small` it is **not** a pending item and **does not count in Incomplete**. There is **one finding per annotation of the pair**, each naming the other one, with the intersection in units and in pixels and the density; the order is `touch-target-small` first, then the overlaps by the project order of the other marking.

## Containers (ready-made sizes)

`formatVersion` 6 lets the specialization offer **preset container sizes**: the canvas's top-level object (an app screen, a panel, a card) created without a file, with just a size and a background color. In the **New container** dialog, the **Preset size** list brings **Custom** and **Selection size** (from the core; the latter is the selected marking's rectangle and is disabled without a selection) and, below, the `containers` of each applied specialization, grouped by its name. Device sizes (phone, tablet, desktop) are domain-specific: they come from the specialization, not from the core. The repository's Material 3 library brings Phone 360 × 800, Large phone 412 × 915, Tablet 800 × 1280 and Desktop 1440 × 900.

```json
{
  "formatVersion": 6,
  "containers": [
    { "id": "phone", "name": "Phone", "width": 360, "height": 800 },
    {
      "id": "tablet",
      "name": "Tablet",
      "width": 800,
      "height": 1280,
      "background": "#FAFAFA"
    }
  ]
}
```

At the root, optional; list of objects with:

- `containers`: the list. Choosing a size fills in the dialog's width, height and background color; the person can still edit them before creating. The agent reads the list in `get_specialization` (`containers` field) and uses it for the sizes in `add_container`.
- `id`: required; in the format `[a-z0-9-]+` and unique in the specialization.
- `name`: required, non-empty; it is the option's text in the list.
- `width` and `height`: required; integers from 1 to 20000 (pixels).
- `background`: optional; `#RRGGBB` color or, from `formatVersion` 23, `{ "$token": "<name>" }`, the name of a token **of the same specialization** whose value is a **color** (`{ "id": "tablet", "name": "Tablet", "width": 800, "height": 1280, "background": { "$token": "surface" } }`). Without it, the container is born white (`#FFFFFF`). `get_specialization` returns the preset as written, and the agent passes it as it is to `add_container`: the container stores the token and follows the drawing mode (see `docs/FORMAT.md`, "Fields of v24"); in the **New container** dialog the **Background color** field is filled with the token's color in the project's drawing mode, as a fixed color. Errors, at `containers.<i>.background`: `only allowed with formatVersion 23` (below 23), `the token "x" does not exist in the specialization tokens`, `the token "x" is a number, but a color is expected here` (also `is a font family` and `is a composite`) and `invalid background; use #RRGGBB or { "$token": "name" } with a token name` for any other value.

Version 5 is still accepted: a specialization without `containers` only appears in the list with **Custom** and **Selection size**. The list is outside the version contract (adding, changing or removing sizes is never breaking and never requires a migration).

### Container classes (`formatVersion` 21)

`formatVersion` 21 adds **container classes**: named **sets** of classes that the library declares at the root with `containerClasses`, and that a type can be restricted to with `appliesIn` (see "What the type applies to"). The library names the sets and the classes (a window size class, a platform, a form factor): the format knows no breakpoint and no platform.

- A set with `by` (`"width"` or `"height"`) is **computed** from the container's size in **units**: its size in pixels divided by its density (`density` of the container). Every class but the last has `below` (a number above 0, in units, strictly increasing along the list), and the class is the first whose `below` is greater than that number, otherwise the last. A container 1080 px wide at density 3 is 360 units wide: `compact`, with `below: 600`. A container exactly on a `below` falls in the next class. The class is never stored.
- A set without `by` is **chosen** per container (a platform, for example), and a ready-made size can carry the choice with `classes`.

```json
{
  "formatVersion": 21,
  "containerClasses": [
    {
      "id": "platform",
      "name": "Platform",
      "classes": [
        { "id": "android", "name": "Android" },
        { "id": "ios", "name": "iOS" },
        { "id": "web", "name": "Web" }
      ]
    },
    {
      "id": "window",
      "name": "Window",
      "by": "width",
      "classes": [
        { "id": "compact", "name": "Compact", "below": 600 },
        { "id": "medium", "name": "Medium", "below": 840 },
        { "id": "expanded", "name": "Expanded" }
      ]
    }
  ],
  "containers": [
    {
      "id": "phone",
      "name": "Phone",
      "width": 412,
      "height": 917,
      "classes": { "platform": "android" }
    }
  ]
}
```

- `containerClasses`: at the root, optional, `formatVersion` 21 only. A list of sets `{ id, name, by?, classes }`. `id` is in the format `[a-z0-9-]+` and unique in the specialization; `width` and `height` are reserved (error `reserved name: width and height are read by $container.width and $container.height`, at `containerClasses[i].id`); `name` is non-empty text. `by` is `"width"` or `"height"`. `classes` is a non-empty list of `{ id, name, below? }`, with `id` in the format `[a-z0-9-]+` and unique in the set and `name` non-empty. In a computed set every class but the last has `below`; the errors sit at the class (`containerClasses[i].classes[j]`): `below is required in every class but the last`, `the last class has no below`, `below must increase along the list`. In a chosen set `below` is the error `below only in a set with by`, at `…classes[j].below`. Any other key is `unknown key: <key>`.
- `classes` on a ready-made size: optional, `formatVersion` 21 only. The choice the size carries, `{ "<set>": "<class>" }`, only for **chosen** sets of the same specialization. Errors at `containers[i].classes.<set>`: `the set "x" does not exist`, `the set "x" is computed by width: it is not chosen` (or `height`), `"c" is not a class of "x"`. The **New container** dialog creates the container with that choice; `add_container` does not read ready-made sizes (the agent passes `classes` itself).
- A set is read by the types and the components **of its own specialization**: the set of another specialization has its own thresholds and classes. A component's `$container.<set>` and a type's `appliesIn` read their own specialization's set, while the stored choice of a chosen set is shared by every specialization that declares the id as chosen.
- `containerClasses`, `classes` on a ready-made size and `appliesIn` are outside the version contract (they produce no `diffSpecs` difference and need no migration). Through the model API, `computedClassOf(set, units)` gives the class of a computed set for a size in units.

## Floating type

`formatVersion` 7 lets an annotation type be **floating** (`floating: true`). The instance of a floating type is a **floating marking**: a loose comment, like a sticky note, that lives only on the canvas (`containerId` null, `rect` in canvas units) and stays **outside containment** in both directions: it is never the child of a container or of a marking and is never a parent. It is drawn above everything, including over photos even with **Show components over photos** turned off, and dragging it moves only it: nothing carries it and it carries nothing. **Add** (Palette button) always creates on the canvas, at the center of the view (**Add to canvas**); dragging from the Palette drops it where it lands. The relation to a screen or an element is an arrow, not containment.

Use `floating` only for what is a comment or loose annotation that does not belong to a screen (a note, a message, a business rule); never for interface components, which belong to the screen where they are.

```json
{
  "formatVersion": 7,
  "layers": [
    {
      "id": "notes",
      "name": "Notes",
      "color": "#F5C400",
      "annotationTypes": [
        {
          "id": "note",
          "name": "Note",
          "floating": true,
          "fields": [
            { "key": "text", "label": "Text", "type": "string", "required": true }
          ]
        }
      ]
    }
  ]
}
```

- `floating`: boolean, optional; the default is `false`. Only from `formatVersion` 7 (in an earlier version the error is `only allowed with formatVersion 7`, at the path `layers[0].annotationTypes[0].floating`).
- The repository's **notes** library (`libraries/notes/`: **Notes** layer, the floating type `note` with `title`, `text`, `tags`, `rows` (key/value by default, or its own columns and section rows), `details` and `color` (a component in the sticky-note style; since version 6 the note holds the table that was a type of its own), and the plain-text type `text`, which is **not floating**: it is born on the canvas or inside a container, by geometry; since version 7 also the **decorative** types `frame` (Frame, with an optional fill), `bracket` (Bracket) and `line` (Line), see "Decorative type") is an ordinary package, embedded in the app and **applied by default**: the new project is born with it, and a project opened from a schema earlier than 13 gets it on opening. It is removed through **Specializations › Remove**, like any other, and does not come back.
- `string` fields of the type accept multiple lines in the interface (the editor opens in multi-line mode when the text has a line break or exceeds 60 characters, or with Shift+Enter; while the text has no line break, Enter saves and Shift+Enter breaks the line).

### Arrow look (`arrows`, `formatVersion` 36)

`formatVersion` 36 lets an annotation type say how the **arrows that touch its markings** are drawn, with `arrows` on the type. An arrow has no type of its own that draws it; this gives a library a visual vocabulary for relations (a dashed arrow for "may open", a dot for "belongs to") without a field on every arrow.

```json
{
  "id": "note",
  "name": "Note",
  "floating": true,
  "arrows": { "line": "dashed", "end": "dot" }
}
```

- `arrows`: object, optional; at least one key, only these: `line` is `"solid"` (today's look) or `"dashed"`; `start` (the marker at the `from` end, from `formatVersion` 40, default `"none"`) and `end` (the marker at the `to` end, default `"arrow"`) take the same markers: `"none"`, `"arrow"` (today's filled head), `"open-arrow"` (two strokes), `"hollow-triangle"`, `"diamond"` (filled), `"hollow-diamond"` and `"dot"` (a filled circle); `color` and `variants` are below. A missing key keeps today's value, so `{ "line": "dashed" }` is a dashed arrow with a head. Of the markers, `"arrow"`, `"dot"` and `"none"` are valid from 36; the others, `start`, `color` and `variants` are `formatVersion` 40.
- **`color` (`formatVersion` 40).** `"#RRGGBB"` or `{ "$token": "<name>" }`, a color token of the type's own specialization (a name only: no `alpha` or `over`). A missing token is `the token "x" does not exist in the specialization tokens` and a token of another kind is `the token "x" is a … but a color is expected here`. A token is read in the arrow's drawing mode: the container's when both ends are in it (so a container that pins `dark` draws its arrows dark), the project's mode otherwise. Without `color` the arrow keeps the canvas's own arrow color.
- **`variants` (`formatVersion` 40).** `{ "field", "cases" }`, with the rules of `code.variants`: `field` is the `key` of a top-level `enum` field of the type, `cases` maps an option of that field to a case with at least one of `line`, `start`, `end` and `color` (an empty case is `empty case: declare line, start, end or color`; `variants` inside a case is `unknown key: variants`). A case replaces the keys it declares and the rest comes from the base. The annotation's value picks the case; with no value, the field's `default`; with neither, or with a value that has no case, the base.
- **Which annotation decides.** The first source that declares `arrows` decides: the arrow's **own** annotations (in project order), then the `from` marking's, then the `to` marking's; if none has, today's look (a solid line with a head). The deciding annotation gives the **whole** look, with its `variants` case already chosen by that annotation's own field; a key it does not declare takes the default (`line` `solid`, `start` `none`, `end` `arrow`, no color), and keys are never merged across annotations: a Relation annotation on an arrow from a note wins over the note's dashed look. The look is read from the annotations when the arrow is drawn: the project file stores nothing new, and changing the type's `arrows` changes every arrow that follows it.
- **Drawing.** `dashed` draws the body with 6 screen pixels on and 4 off, whatever the zoom. `dot` draws a filled circle at the `to` end instead of the head, the same size the head has on screen, with the same halo. `none` draws no head. The proposed view, the perspectives and the review draw the same.
- **Short arrows.** An arrow short enough to be drawn as a plain stroke (the canvas's level-of-detail threshold, where it has no head) has no dot and no halo either, whatever its `end`; the dot comes back when the markings move apart.
- On a type that applies to markings, from `formatVersion` 36 (in an earlier version the error is `only allowed with formatVersion 36`, at the path `layers[0].annotationTypes[0].arrows`): the look of the arrows that leave or reach its markings. On a type that applies to arrows (arrow-only or both), from `formatVersion` 40 (below it, `only allowed with formatVersion 40`, at the same path): the look of each arrow that carries an annotation of the type. A `["marking", "arrow"]` type has both meanings, each for its own annotations. The label of an arrow is its own `name`: no key for it.
- `arrows` is outside the version contract: adding, changing or removing it does not need a migration.

## Decorative type

`formatVersion` 25 lets an annotation type be **decorative** (`decorative: true`). The instance of a decorative type is a **decorative marking**: it draws something in its own space (inside a container, in the container's pixels and moving with it, or on the canvas), takes part in containment as a **child** like any marking and is **never a parent**, neither of a marking nor of a container. A frame around a grid of samples does not swallow them: clicking a sample selects the sample, and clicking the empty part of the frame selects the frame.

A marking **created** from a decorative type (the Palette's Add, dragging from it, or a batch that creates the marking together with an annotation of the type) is born decorative and **at the back**, first among its siblings, so it is drawn below them; after that the Order in Details changes it like any marking. Adding an annotation of the type to an **existing** marking does not change its flag, the same as `floating`. A decorative type **without a component** is valid: it gives a bare outlined marking.

A decorative type **with a `component`** gives a **materialized** marking (its nature comes from the specialization alone): its parent is **stored**, chosen when it is dropped, created or placed through the MCP, and no geometry changes it afterwards. A decorative type **without** a component gives an observation marking, whose parent comes from the geometry (among observation markings). Either way it is never a parent.

Use `decorative` for the frames, brackets and divider lines of a documentation page; never for interface components, which contain what they hold.

```json
{
  "formatVersion": 25,
  "layers": [
    {
      "id": "notes",
      "name": "Notes",
      "color": "#F5C400",
      "annotationTypes": [
        {
          "id": "frame",
          "name": "Frame",
          "decorative": true,
          "component": "components/frame.json",
          "fields": [{ "key": "color", "label": "Color", "type": "string" }]
        }
      ]
    }
  ]
}
```

- `decorative`: boolean, optional; the default is `false`. Only from `formatVersion` 25 (in an earlier version the error is `only allowed with formatVersion 25`, at the path `layers[0].annotationTypes[0].decorative`).
- It is an error together with `floating: true` (`a decorative type cannot also be floating`), together with `structural: true` (`a decorative type cannot also be structural`) and on an arrow-only type (`an arrow-only type cannot have decorative`), all at the `decorative` path.
- `decorative` is outside the version contract: adding or removing it does not need a migration.

## What the type applies to

`formatVersion` 7 says what an annotation applies to with `appliesTo` on the type: `"marking"` (a marking, the default), `"arrow"` (an **arrow**, which links two markings and can have annotations per layer, like a marking) or both. The annotations panel offers, for the selected marking, only the types that apply to markings and, for the arrow, only those that apply to arrows. An **arrow-only** type (`appliesTo: ["arrow"]`) has no `component` or `floating`: the arrow has no component drawing; from `formatVersion` 40 it may declare `arrows` (the look of each arrow that carries its annotation; see "Arrow look"). Source and target restrictions per type (for example, "only links a Screen marking to a Button") are outside the format.

```json
{
  "id": "deep-link",
  "name": "Deep link",
  "appliesTo": ["arrow"],
  "fields": [{ "key": "uri", "label": "URI", "type": "string", "required": true }]
}
```

- `appliesTo`: list of `"marking"` and/or `"arrow"`, optional; non-empty and duplicate-free. Only from `formatVersion` 7 (in an earlier version the error is `only allowed with formatVersion 7`, at the path `layers[0].annotationTypes[0].appliesTo`).
- Through the model API, `typeAppliesTo(type, 'marking' | 'arrow')` answers whether the type applies to the item.

### Container classes a type is meant for (`appliesIn`, `formatVersion` 21)

`formatVersion` 21 restricts a type to **container classes** with `appliesIn` on the type (see "Container classes (`formatVersion` 21)"): the classes the type is meant for, so that a bottom sheet is not placed in a web window or a floating button in an expanded one. A marking whose container has a class in a listed set must have one of the listed classes (**any of the listed ones inside a set, all the sets together**). A marking with no class in that set (a marking on the canvas, a floating one, or one in a container with no choice in a chosen set) is not checked, and neither is an annotation on an arrow. A marking outside the listed classes is flagged as a pending item.

```json
{
  "id": "sheet",
  "name": "Sheet",
  "appliesIn": { "platform": ["android", "ios"] },
  "fields": [{ "key": "title", "label": "Title", "type": "string" }]
}
```

- `appliesIn`: `{ "<set>": ["<class>", …] }`, optional, a non-empty object, `formatVersion` 21 only (in an earlier version the error is `only allowed with formatVersion 21`, at the path `layers[0].annotationTypes[0].appliesIn`). Each key is a set of the **same specialization**; each list is non-empty, without repetition, of classes of that set. Errors at the path `…appliesIn.<set>`: `the set "x" does not exist`, `"c" is not a class of "x"`, `cannot be empty`, `repeated values`.
- A type that does not apply to markings in a container (`appliesTo: ["arrow"]`) or a `floating` type cannot have it: `appliesIn only on a type that applies to markings in a container`, at `…appliesIn`.

**The "floating that points" pattern.** A data table (fired events, properties) that describes an element of a screen is a **floating** type whose component draws the table (`repeat`, see `docs/COMPONENT-FORMAT.md`). It sits beside the screen and is linked to the element (a button) by an **arrow**; the data lives in the floating table's annotation, and whoever reads the mapping reaches it through the arrows leaving the element. If the relation itself has data (the deep link that the transition opens, the event that it fires), it is a type applied to the arrow. The **notes** library brings the generic **Table** (title and key/value rows) for this, without a specialization.

```json
{
  "id": "tabela-eventos",
  "name": "Events table",
  "floating": true,
  "component": "components/tabela-eventos.json",
  "fields": [
    {
      "key": "eventos",
      "type": "table",
      "columns": [
        { "key": "evento", "type": "string" },
        { "key": "tela", "type": "ref", "accepts": { "tags": ["screen"] } }
      ]
    }
  ]
}
```

### When to use the type (`usage`, `formatVersion` 30)

`formatVersion` 30 lets any annotation type, with or without a `component`, say **when to use it** with `usage`: what the type is for, when another type is the right one, the other names people ask for it by, how prominent an instance is and which types are confused with it. `get_component` and the app's Catalog (with its search) read it next to the id, the name and the description.

```json
{
  "id": "button",
  "name": "Button",
  "usage": {
    "when": "An action the person takes on the screen. The primary variant is the main action of a view: one per view.",
    "whenNot": "To go to another place inside a text, use a link.",
    "aliases": ["action", "call to action"],
    "emphasis": {
      "field": "variant",
      "high": ["primary"],
      "medium": ["secondary"],
      "low": ["ghost"]
    },
    "related": ["floating-action", "icon-button", "link"]
  },
  "fields": [
    {
      "key": "variant",
      "label": "Variant",
      "type": "enum",
      "options": ["primary", "secondary", "ghost"]
    }
  ]
}
```

- `usage`: an object, optional, strict (`unknown property: "<k>"`), with **at least one** of five optional keys (`{}` is `cannot be empty`). Only from `formatVersion` 30 (in an earlier version the error is `only allowed with formatVersion 30`, at the path `layers[0].annotationTypes[0].usage`).
- `when`: one text of 1 to 400 characters: what the type is for and when to choose it. `whenNot`: one text of 1 to 400 characters: when another type is the right one. Errors: `cannot be empty` and `at most 400 characters`.
- `aliases`: 1 to 16 texts of 1 to 48 characters, the other names people ask for the type by. They are distinct after trimming and folding case and accents (`alias "<a>" repeated`, at the repeated item). Errors: `cannot be empty; remove the key or list at least one item` (an empty list), `at most 16 aliases`, and, per item, `cannot be empty` and `at most 48 characters`.
- `emphasis`: how prominent an instance of the type is, in one of two forms. A level (`"high"`, `"medium"` or `"low"`) says that **the type itself** has that emphasis, such as a floating main action. An object `{ "field": "<key>", "high"?: [...], "medium"?: [...], "low"?: [...] }` says that a top-level `enum` field of the type carries it, and each level lists the options of the field that give it; it needs at least one level and an option appears in one place only. Errors: `must be "high", "medium" or "low", or an object with "field"`; `required` (at `emphasis.field`); `the type "<t>" has no enum field "<k>"`; `an emphasis by field needs high, medium or low`; `cannot be empty; remove the key or list at least one item` (an empty level); `the field "<k>" has no option "<o>"`; `the option "<o>" is already in "<level>"`.
- `related`: 1 to 12 distinct ids of types of the same specialization, in any layer and never the type itself: the types people confuse with this one or use next to it. Errors: `cannot be empty; remove the key or list at least one item`, `at most 12 related types`, `type "<t>" does not exist in the specialization`, `a type cannot be related to itself` and `repeated values`.
- What the Catalog's search for a type reads from each key: the text of `when` and `whenNot` is matched against the question; `aliases` are extra names, matched like the id and the name; `emphasis` says how prominent an instance is (used to tell the main action from the secondary ones, by `high`, `medium` or `low`, or by the value of the field); `related` lists the types that are confused with this one or used next to it, shown beside a match.
- The app's Catalog shows `usage` on the component page, in a "When to use" block under the header (with the type's inferred or declared profile), and its search reads it.
- `usage` is optional: what reads it (`get_component`, the Catalog) works without it and says what it inferred. A type without `usage` is never an error and never a warning.
- It is **outside the version contract**: adding, changing or removing `usage` is never a break and needs no migration (`diffSpecs` reports nothing). An app or MCP server from before this version reads the file as a newer version and does not apply it.

### Example styles (`styles`, `formatVersion` 31)

`styles` on an annotation type lists named example looks of the type, as documentation and as an offer to whoever builds a screen; a style never enters a project by itself.

```json
{
  "id": "button",
  "name": "Button",
  "fields": [
    { "key": "label", "type": "string" },
    { "key": "accent", "type": "color", "default": "#6750A4" },
    { "key": "leading", "type": "icon" }
  ],
  "styles": [
    {
      "name": "Primary",
      "description": "The main action of a screen.",
      "values": { "accent": "#6750A4", "leading": "check" }
    },
    { "name": "Quiet", "values": { "accent": "#79747E" } }
  ]
}
```

- `styles`: a non-empty list of `{ name, description?, values }`. `name` is non-empty and unique in the type, ignoring case. `description` is help text.
- `values` holds only fields of the type, never a `ref` field. Each value is valid for its field, as in `examples`: a `table` row has no `_id`, a `color` is `#RRGGBB`, an `icon` is a name. A style can leave fields out.
- Only from `formatVersion` 31 (before that, `only allowed with formatVersion 31`, at `layers[i].annotationTypes[j].styles`). It is outside the version contract.
- At library level 3, an `icon` value that is not in the library's set is a warning, like an `enum` option read by an `icon` node (see "Library validation").
- **The type's document.** A library that documents its styles does it in a "Styles" section of the type's `doc`, one line per style with its name and when to use it. This is a convention, not a format key: the `spec-author` skill writes it and nothing validates it.

## Notices (notices)

`formatVersion` 10 lets the specialization **warn** about a type, a field, or a `table` column with `notices`: a list of short notices, written by whoever generates the specialization, so that the people using it know there is something to consider there. It is the place to record that two sources **disagree** (the contract says one thing and the code another), that something is **pending** in one of them, became **deprecated**, or was **removed** from the contract. The person sees the notice in the app next to the type, the field, or the column; the agent reads it when instantiating the type.

```json
{
  "id": "alert",
  "name": "Alert",
  "notices": [
    {
      "kind": "pending",
      "message": "The contract accepts avatarVariant; the BFF SDK does not have it yet.",
      "since": "2026-11-04",
      "ref": "cross/sdui/all/pe-core/base/plugins/alert.md"
    }
  ],
  "fields": [
    {
      "key": "legacyStyle",
      "type": "string",
      "notices": [{ "kind": "deprecated", "message": "Use variant." }]
    }
  ]
}
```

Each notice is a strict object:

| Property  | Required | Description                                                                          |
| --------- | -------- | ------------------------------------------------------------------------------------ |
| `kind`    | yes      | One of `pending`, `deprecated`, `diverges`, or `removed` (table below).              |
| `message` | yes      | What the person needs to know. Non-empty text that is not only whitespace.           |
| `since`   | no       | Since when the notice applies: a real date in the `YYYY-MM-DD` format.               |
| `ref`     | no       | Where the notice comes from, free non-empty text (the contract page, the code file). |

The four `kind` values have a **fixed severity**, in the order `removed` > `deprecated` = `diverges` > `pending`; the list is shown in the order `removed`, `deprecated`, `diverges`, `pending` and, within the same `kind`, in file order.

| `kind`       | Label (pt-BR / en-US) | Means                                                                                                                                                                     |
| ------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `removed`    | Removido / Removed    | Left the contract and must not be used.                                                                                                                                   |
| `deprecated` | Obsoleto / Deprecated | Deprecated; the `message` says what to use instead.                                                                                                                       |
| `diverges`   | Diverge / Diverges    | The sources disagree; the `message` says on what.                                                                                                                         |
| `pending`    | Pendente / Pending    | One source already has it and the other does not yet; the name of the platform or source opens the `message`, as in `compose: …` (the app core carries no platform name). |

- `notices`: a list (it may be empty) on the type (`layers[n].annotationTypes[m].notices`), on the field (`…fields[k].notices`), and on the `table` column (`…fields[k].columns[j].notices`). Two notices with the same `kind` and the same `message` in the list are the error `repeated notice`, at the path of the second one. A `kind` outside the four, an empty or whitespace-only `message`, a `since` that is not a real date, an empty `ref`, and any other property are errors. In a version earlier than 10 the error is `only allowed with formatVersion 10`, at the exact path.
- **The notice only informs.** No notice, not even `removed`, prevents importing the specialization, applying it, creating an annotation of the type, or accepting a proposal that uses it. The notice is also not a pending item: the **Incomplete** window and the problem codes of the annotations do not change. The Catalog page shows the type's, the field's and the column's notices whether or not any annotation uses them; the **badge** (the Catalog list, the Palette and the type picker) carries only the type's own notices, and a field's or column's notice shows only on its row of the Catalog page, so a type whose notices are all on fields or columns has no badge; the annotation Details and the proposal review show none; the **Notices: N** count of the status bar does not include library notices (it counts only accessibility warnings).
- **Outside the version contract:** adding, changing, or removing `notices` is compatible and never requires a migration (see "Version contract"). `diffSpecs` ignores `notices` and produces no difference, so whoever generates the specialization rewrites all the notices from its source (the same `ref`; see "Fidelity notices and notice sources"), and the notice disappears by itself when the difference between the sources disappears. Updating the specialization only because of notices shows no impact.

### Fidelity notices and notice sources

`notices` also record **fidelity**: where the design or behavior of a library approximates the platform. This subsection applies to any library and platform.

**Three outcomes for a difference from the original.** Before the criterion below: (1) when the format can draw or express the difference, the library does it the same way and writes no notice; (2) when it cannot, the author asks the person: _accept the difference_ (a `diverges` notice whose `ref` cites the decision: who decided, when, and where it is recorded) or _a limitation of Mapping_ (the person registers the request and the notice is `pending`, citing it); (3) a `diverges` notice is never written without a cited decision, and one already in a library without it is a question at the next review. A visual field the format cannot draw is `codeOnly: true` and asked as in (2); accepted, it has no notice (the component document records the decision), and a limitation gives a `pending` citing the request; never a permanent notice. This is information for the author: no validator rule checks the citation (the `ref` is free text).

**Criterion.** A divergence in **design** or **behavior** between the library and the platform becomes a notice when it **changes a decision** of whoever marks (how to crop, which type or field to choose, what to expect from the design) or of whoever writes the code (which parameter to pass, which composable or view to swap, what to check on screen). The rest stays **only in the doc** of the component: interactive states that the static design does not show (pressed, focus, hover), literal values instead of tokens, subpixel differences, and the reference of the files used. A parameter that is not a field is not a matter for this rule: it belongs to the signature importer.

- **Example that becomes a notice:** `compose: the children of a slot have no weight; mark the real width of each one`. **Example that stays in the doc:** `without the pressed state`.
- **`ref`:** the path, inside the package, of the document that describes the difference, normally the type's `doc` (`docs/<type>.md`).
- **`kind`:** `diverges`. Use `pending` only when the limit has a **registered request** (an issue, a library ticket), cited in the `message`.
- **Platform prefix (rule):** the `message` of a notice tied to a platform or to a source **starts with its id and a colon** (`compose: …`). `notices` has no platform field and the core does not filter by text: whoever reads it (the person or the agent) ignores the notice whose prefix belongs to another platform.

**Two sources of notices**, told apart by the `ref`:

| Source             | `ref`                                                | Who writes it                                                                                                                                                                        |
| ------------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Tool-generated** | The input file of the tool that produces the notice. | The tool **rewrites all** the notices with that `ref` on every run and does not touch the others.                                                                                    |
| **Hand-curated**   | Any other `ref`, such as the type's doc.             | The author (or the `spec-author` skill), when writing or reviewing the doc. The tool never deletes it; it only goes away when the author reviews the doc and the difference is gone. |

- Nobody hand-writes a notice with a tool's `ref`: it would disappear on the tool's next run.
- A fidelity notice does not repeat what a tool-generated `pending` already says.
- **Accessibility audit:** the `accessible-label-missing` pending item and the `touch-target-small` and `touch-target-overlap` warnings come from the `accessibility` keys of the type, not from `notices`; a fidelity notice does not repeat them (see "Accessibility (`accessibility`)").

**How the app shows the two (no new control):** accessibility warnings are read in the Details of the selected item (the status bar counts them as **Notices: N**) and library notices on the Catalog page, so the `kind` of a library notice (`diverges`, `pending`) is not filtered anywhere.

- **The source shows on the Catalog page:** `Source: <ref>`, on the type's notice (`NoticeBlock`, under the type's description) and on the field's and the column's (`NoticeLine`, in the **Description** cell of the properties table). The annotation's Details carry no notices; the Catalog page is where the source is.

## Sources (sources)

`formatVersion` 3 says which elements of an **external system** (a design tool, another component catalog…) each type corresponds to and which source property each field comes from. This is what an import agent uses to know which component becomes which type, without deducing it from the name. The core does not interpret `system` or the names: it only validates the structure and returns the data to whoever asks for it.

```json
{
  "id": "button",
  "name": "Button",
  "sources": [{ "system": "design-tool", "id": "3f2a9c", "name": "DS/Button" }],
  "fields": [
    {
      "key": "estilo",
      "type": "enum",
      "options": ["primary", "secondary", "text"],
      "sources": [
        {
          "system": "design-tool",
          "name": "Style",
          "values": { "Primary": "primary", "Secondary": "secondary", "Text": "text" }
        }
      ]
    },
    {
      "key": "texto",
      "type": "string",
      "sources": [{ "system": "design-tool", "name": "Label" }]
    }
  ]
}
```

| Property  | Where                                                                        | Description                                                                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sources` | annotation type (optional)                                                   | List of `{ system, id?, name? }`, each with at least `id` or `name`. A type can correspond to several elements (e.g., old and new variants of the same component).                                                          |
| `sources` | field, `table` column or inner field of an `object`, at any level (optional) | List of `{ system, name, values? }`: the source property of the value.                                                                                                                                                      |
| `values`  | source of a field (optional)                                                 | On `enum` fields: source value → one of the `options` (the targets must exist in `options`). From `formatVersion` 42 also on `icon` fields: source value → an icon name (a target that is not one is an error at its path). |

- `system`, `id`, and `name` are non-empty text; comparisons are exact (case matters).
- `sources` only exists from `formatVersion` 3: in versions 1 and 2 the file is rejected with the version message, instead of ignoring the sources.
- From `formatVersion` 35 an inner field of an `object` takes `sources` like any field. Its `path` is relative to the enclosing object's `path` in the same `system` (with no source of that system on the object, relative to the node's props, as for a top-level field); the core checks only the shape. `find_types_by_source` and `get_component` return the inner fields nested under the object (see "Object fields").
- In TypeScript code, `findTypesBySource(specs, system, { id?, name? })` (in `src/model/`) returns the types that correspond to a source element: the ones that match by `id` first, then the ones that match only by `name`. Each result carries `executable` (the `system` is in that specialization's `origins`), and `isExecutableSystem(spec, system)` says the same for a system: whoever builds a response reads the `path` of the fields only where it exists. The search never matches by `path`.

### Executable source (`formatVersion` 4 to 21)

From `formatVersion` 22 `origins` is refused (`only allowed up to formatVersion 21`) and no system is executable: the plugin of a file format (`fileFormats`, see "File formats (`formatVersion` 20)") reads and writes the external document, and `sources` are plain data. In 22 `path` (on a field or column source), `slot` and `ignore` (on a type source) are valid for any `system`; the core checks only the shape (`path` with valid syntax and no `[*]`, `slot` against the component's slots at the package level, `ignore` with no repeats), and a field or column source needs `name` or `path`. The rest of this section is `formatVersion` 4 to 21.

v4 lets a source be **executable**: the specialization declares in `origins` how to read the JSON of an external system (that of an SDUI backend, for example) and turn it into a screen of components. The core executes the **declaration**, which is data; the code that comes with the specialization (a `fileFormats` plugin) only ever runs isolated, with no access to the disk, the network or the project (see "File formats (`formatVersion` 20)"); `system` is still just a name. A system is executable when its `system` appears in `origins`. This changes what `sources` ask for:

| Property | Where                                                                   | Description                                                                                                                                                                                           |
| -------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`   | `sources` of a field or column                                          | The path of the value inside the `props` of the external node (`a.b[0].c`; no `[*]`). **Required** for a system declared in `origins`; **forbidden** for the others.                                  |
| `name`   | `sources` of a field or column                                          | Only the **name** of the source property (display). Optional for an executable system; required for the others, as in v3. It is never read as a path: a name with `.` or `[` is not misinterpreted.   |
| `name`   | `sources` of the type                                                   | For an executable system it is the **name of the external type** (the `node.type` key of the node): it is how the node becomes the type. The `id` does not take part in the translation.              |
| `slot`   | `sources` of the type (executable system only)                          | Name of the component's `slot` node that receives the children of the external node (non-empty; the library validator checks that the component has that slot).                                       |
| `ignore` | `sources` of the type (executable system, v4 to 21; any system from 22) | Props that the external node carries and the design does not use (non-empty texts, no repeats). A prop that is neither a field path nor in `ignore` produces the notice `unknown property in <name>`. |

```json
{
  "id": "card",
  "name": "Card",
  "component": "components/card.json",
  "sources": [
    {
      "system": "sdui",
      "name": "Card",
      "slot": "actions",
      "ignore": ["contentDescription"]
    }
  ],
  "fields": [
    {
      "key": "headline",
      "type": "string",
      "required": true,
      "sources": [{ "system": "sdui", "path": "headline" }]
    },
    {
      "key": "variant",
      "type": "enum",
      "options": ["elevated", "filled", "outlined"],
      "default": "elevated",
      "sources": [{ "system": "sdui", "path": "style", "name": "Style" }]
    }
  ]
}
```

The declaration is the root `origins` key: a list, one entry per system (unique `system`). It is **strict**: an unknown key is a problem, with the path (`origins[0].screen.roots[1].path: …`).

**Measured source (`kind: "measured"`, v15 to 21).** For a screen that already exists and can be measured (a web page open in a browser, the view hierarchy of an app), the source does not read a backend document: the MCP receives the tree `{ type, id?, classes?, rect: { x, y, width, height }, props?, children? }` in the `import_measured` op and creates one marking per node. The `sources` of the types and fields match as follows: on the type, the node's `id` against the source's `id`, then each class against the `name`, then the `type` against the `name`; on the field, the source's `path` is read in the node's `props` (with `values` for `enum`). Belonging comes from the geometry, not from the tree. Example: `{ "system": "dom", "kind": "measured" }`; library in `examples/libraries/measured/`. From `formatVersion` 22 there is no `origins`, so no measured source: a measured screen goes through the plugin of a file format and the MCP `import_format` op, and `import_measured` stays for specializations up to 21.

| Property    | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `system`    | Required. The name of the system (the same `system` as in the `sources`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `name`      | Display text, optional.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `node`      | Required. `{ type, props, children }`: the names of the keys of the external node that hold the type, the props, and the children. All three are required in this version.                                                                                                                                                                                                                                                                                                                                                                                                      |
| `screen`    | Required. Where the screen values live: `width` and `height` (required; without them there is no screen), `id`, `name`, `background`, `direction`, and `roots` (at least one root). Each value is a **literal** or `{ path, values?, default? }`, except `direction`, which only accepts the literal. `background` also accepts, from `formatVersion` 23, `{ "$token": "<name>" }` of a **color** token of the same specialization as the whole value, as an entry of `values` and as `default` (see "Background token" below the example).                                     |
| `direction` | In `screen`, optional: the reading direction of the screen, `ltr` (default) or `rtl`. Only the literal (`"direction": "rtl"`): unlike the other screen values, it does not accept `{ path, values?, default? }`, and any other text is an error. In `rtl` the rows, the grids, the logical anchors (`top-start`, `start`, `bottom-start`, `top-end`, `end`, `bottom-end`), the default `font.align`, and the `mirror` nodes are mirrored; `padding` stays physical. See [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md), "Reading direction".                                      |
| `roots`     | In `screen`. List of `{ path, anchor?, margin?, scrim? }`: `path` is the path of the root in the document (`[*]` makes each element become a root; a root that does not exist is ignored, with no notice); `anchor` is one of the nine screen anchors (`top-start`, `top`, `top-end`, `start`, `center`, `end`, `bottom-start`, `bottom`, `bottom-end`), literal or a path relative to the root node; `margin` is the distance from the edges in px; `scrim` is the `id` of a type drawn beneath the root (the backdrop of a modal). Without `anchor` the root enters the flow. |
| `kind`      | `tree` (default: the JSON of a backend, read by `node` and `screen`) or `measured` (`formatVersion` 15: a tree of measured rectangles, imported by the MCP `import_measured` op). The `measured` source accepts only `system`, `kind`, `name`, and `booleans`; `node`, `screen`, and `examples` are errors.                                                                                                                                                                                                                                                                     |
| `booleans`  | `{ "true": text, "false": text }`: how a JSON boolean becomes text in fields without their own `values` (e.g., `yes`/`no`).                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `examples`  | List of `{ name, file }`: example screens (the JSON of a whole screen) of the system; `name` non-empty and unique in the source, `file` a `.json` package path.                                                                                                                                                                                                                                                                                                                                                                                                                 |

```json
{
  "origins": [
    {
      "system": "sdui",
      "node": { "type": "type", "props": "props", "children": "children" },
      "screen": {
        "id": { "path": "screen.id" },
        "width": { "path": "screen.device.width" },
        "height": { "path": "screen.device.height" },
        "background": {
          "path": "screen.background",
          "values": { "surface": "#FEF7FF" },
          "default": "#FFFFFF"
        },
        "roots": [
          { "path": "content" },
          { "path": "bottomBar", "anchor": "bottom" },
          {
            "path": "floating[*]",
            "anchor": { "path": "anchor" },
            "margin": { "path": "margin" }
          },
          { "path": "modal", "anchor": "bottom", "scrim": "sdui-scrim" }
        ]
      },
      "booleans": { "true": "yes", "false": "no" },
      "examples": [{ "name": "Settings", "file": "examples/settings.sdui.json" }]
    }
  ]
}
```

**Background token (`formatVersion` 23, and 15 for the origin).** `screen.background` can name a color token instead of a literal: `"background": { "$token": "surface" }`, or `{ "path": "screen.background", "values": { "surface": { "$token": "surface" }, "dim": "#202020" }, "default": { "$token": "surface" } }`. The token must exist in the same specialization with a **color** value; the errors are those of a container preset, at the path (`origins[0].screen.background`, `….values.surface`, `….default`): `the token "x" does not exist in the specialization tokens`, `the token "x" is a number, but a color is expected here`. The screen resolves it in the **drawing's selection** (the viewer follows its `drawingMode`, a string or a map; the Catalog and the library validator's drawing proof use the selection of the components), and a color with alpha is composited over white (`transparent`/`none` become white), so the screen's `background` is always a `#RRGGBB`. **A decision outside the stage plan:** `origins` only exist up to `formatVersion` 21, so the token in an origin's `screen.background` is accepted from **`formatVersion` 15** (the version that introduced `tokens`; `ORIGIN_BACKGROUND_TOKEN_VERSION` in `src/model/spec.ts`), and below 15 the error is `only allowed with formatVersion 15`; the container preset's token needs 23.

How the design is computed (`fill`/`hug` sizes, screen anchors, engine notices) is in [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md). **Known limits**: one slot per component; props only inside `props` (there is no source with the props on the node itself); lists in the external JSON that become numbered fields (`items[0].label` becomes `label1`) are fragile, and a table field in their place is a future evolution; only the external → screen direction (there is no output from the screen to the external system).

## Library: the package

With v4, a specialization is a **library**: a **package**, which is the **specialization folder**, with everything it cites. The specialization file sits at the root of the folder.

```
sdui-backend/
  sdui-backend.spec.json       the specialization (formatVersion 9)
  components/sdui-button.json  one file per component (mapping-component)
  docs/sdui-button.md          the type's markdown document
  plugins/sdui.js              the plugin of a file format (fileFormats)
  examples/home.sdui.json      an example file of the format
  fonts/Roboto-Regular.woff2   the design fonts (optional)
```

The folder names (`components/`, `docs/`, `examples/`, `fonts/`) are a convention; what counts is the cited path. **Every path cited** by the specialization is relative to its file, with `/`, **without `..`**, without a leading `/`, and without a drive letter (the same rule as the `path` of `code`), and ends with the expected extension. When reading the library (components, fonts, icons, and `componentPaths`), a `..` that leaves the package folder is a library problem, `path outside the library: <ref>`, at the path of whoever cites it (`<type>`, `fonts[i]`, or `icons`), and is no longer silently discarded. A root of `origins[].screen.roots` with `margin` and without `anchor` is an error: `margin is only valid with anchor` (path `…roots[i].margin`):

| Key                                             | Where             | Extension                                |
| ----------------------------------------------- | ----------------- | ---------------------------------------- |
| `component`                                     | annotation type   | `.json` (one component)                  |
| `doc` (text)                                    | annotation type   | `.md`                                    |
| `notes`                                         | annotation type   | `.md` (the free section of the page)     |
| `documents[].doc` (text)                        | root              | `.md` (a library document)               |
| `examples[].file`                               | annotation type   | `.json` (the node of an external system) |
| `origins[].examples[].file`                     | source (up to 21) | `.json` (a whole screen)                 |
| `fonts[].file`                                  | root              | `.ttf`, `.otf`, `.woff`, or `.woff2`     |
| image cited by a component `image` node's `src` | component file    | `.png`, `.jpg`, `.jpeg` or `.webp`       |
| `fileFormats[].plugin`                          | file format       | `.js` (the plugin)                       |
| `fileFormats[].examples[].file`                 | file format       | any extension (a text in the format)     |
| `fileFormats[].examples[].input`                | file format       | `.json` (a projection)                   |

The images are not cited by the specialization but by a component's `image` node (`src`, component `formatVersion` 4): each cited image is a package file (PNG, JPEG or WebP, up to 1 MB and 2048 px each, 8 MB in all) and is copied with the package; the specialization format does not change. See [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md#image-remote-image-formatversion-3).

The format of the component file is in [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md). The new v4 keys:

| Property     | Where           | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `component`  | annotation type | The component file that draws the type. Optional: a type without a component stays valid, it just has no design.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `doc`        | annotation type | The type's markdown document (when to use, variants, usage examples). In `formatVersion` 11 it can also be `{ repo, path }`, a document in an external repository, which is **not** part of the package (see "Document in an external repository (docRepos)").                                                                                                                                                                                                                                                                                                                                                 |
| `examples`   | annotation type | List of examples. `name` (non-empty and unique in the type) and an optional `description`, plus **one** of two modes: `values` (values of the type's fields; an `object` field takes an object and a `table` inside it rows without `_id`, checked at every level with the full path, from `formatVersion` 35) or `system` with `file` (the JSON of **one node** of an external system declared in `origins`: a component, not a screen; up to `formatVersion` 21, refused from 22).                                                                                                                           |
| `values`     | example         | Key of a field of the type itself (a column does not count) → value. `null` is always accepted; `string` asks for text, `date` asks for a valid `YYYY-MM-DD`, `number` asks for a finite number, and `enum` asks for one of the `options`. A `table` field accepts **only the list of rows**, in the format of the component's `preview`: column → text, number, or `null` objects, each cell checked against the column's type (`_id` and a key that is not a column are errors; a `ref` column only accepts `null`; the empty list is valid), and the `ref` field does **not** accept a value in an example. |
| `fonts`      | root            | List of `{ family, file, weight?, style? }`. `family` non-empty; `weight` is an integer from 100 to 1000 or a range `"100 900"` (two integers, the first smaller); `style` is `normal` (default) or `italic`. The `family` + `weight` + `style` triple cannot repeat.                                                                                                                                                                                                                                                                                                                                          |
| `origins`    | root            | Up to `formatVersion` 21: the declaration of the executable source (see "Sources"). Refused from 22 (`only allowed up to formatVersion 21`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `migrations` | root            | The version contract (see "Version contract").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

```json
{
  "id": "button",
  "name": "Button",
  "labelField": "label",
  "component": "components/button.json",
  "doc": "docs/button.md",
  "fields": [
    { "key": "label", "type": "string", "required": true },
    {
      "key": "variant",
      "type": "enum",
      "options": ["filled", "tonal", "outlined"],
      "default": "filled"
    }
  ],
  "examples": [
    { "name": "Filled", "values": { "label": "Save", "variant": "filled" } },
    {
      "name": "Outlined",
      "description": "Button with a border.",
      "values": { "label": "Cancel", "variant": "outlined" }
    }
  ]
}
```

**Fonts.** The file of a declared font may be missing from the package (fonts have licenses and weight; the example package does not carry the `.ttf` files). The missing font **warns** and the design falls back to the system font; the package stays valid.

**Applying to a project.** Applying a library **copies the whole folder** to `specs/<id>/` (the copy of a v1 to v3 specialization is still the file `specs/<id>.json`). In the app, **Specializations** accepts the folder (`showDirectoryPicker`, Chrome/Edge) or a zip of the package (with or without a single root folder), checks the three levels, and shows errors (they block) and warnings (they let you apply); **Update from folder…/zip…** passes the applied version as `previous` to the version contract (a break without a migration is an error) and rewrites the folder, and **Remove** deletes it. A v4 or v5 specialization that **cites no file of the package** (no type with `component`, text `doc`, or `examples`, and no `fonts`, `origins`, or `icons` at the root; `migrations` does not count, nor does the v11 object `doc`, which is a document in an external repository) is valid as a standalone file, like v1 to v3: the app applies and updates it with the `.json` and the copy is `specs/<id>.json`. A v4 or v5 `.json` that cites files of the package is **rejected** in the app: it asks for the folder (or the zip). When the project is opened, the level 1 and 2 problems of the copy go to the problem report (**Settings** › **About** › **Copy**, `library` lines). The MCP server tools and the skill that writes the package are also part of B2.

**Built-in package.** `libraries/notes/` (version 14: the Notes layer, the floating type `note` with the card component (type and theme, kind chip, formatted text, table and links), the plain-text type `text`, not floating, and the decorative types `frame`, `bracket` and `line`; twelve files: the specialization, the icon set, five components and five documents) is an ordinary package that the app ships inside the build and **applies by default** to a new project and to an open project of a schema earlier than 13 (see "Floating type"). For the rest of the cycle it is a library like the others: the copy goes to `specs/notes/` and the person can remove it. A project whose library is still the former `notas` (Portuguese names) is updated to `notes` on opening (see [`FORMAT.md`](FORMAT.md)).

**Example package.** `libraries/material3-compose/` (`formatVersion` 49) is Material Design 3 (baseline, light and dark theme) for Jetpack Compose, ready to use: a specialization with fifty types, each with `component`, `doc`, and one to three examples, the components, the container sizes, the `tokens` in the `light` and `dark` modes, the icon set in `icons/`, and Roboto in `fonts/`. The file format with components (`fileFormats`, `sources`, `migrations`, and the example screen `examples/home.sdui.json`, an SDUI screen without rectangles, read by the plugin) is in `examples/libraries/sdui-backend/`. The tests use a frozen copy of an old package, in `tests/fixtures/material3/` (it is not a distributed example).

### File formats (`formatVersion` 20)

`fileFormats` (at the root) declares the **file formats** that the specialization knows how to read and write, each one handled by a **plugin**: a `.js` file of the package. A format is cited as `<specId>/<formatId>` (for example `data-model/openapi`). A specialization with a non-empty `fileFormats` is a package: the `.js` is a text file of the package, read by the app and by the MCP server and copied with the package to `specs/<id>/`.

```json
{
  "fileFormats": [
    {
      "id": "openapi",
      "name": "OpenAPI",
      "extension": "yaml",
      "plugin": "formats/openapi.js",
      "contract": 1,
      "scope": "project",
      "description": "Reads and writes the schemas of an OpenAPI document.",
      "examples": [
        {
          "name": "Pets",
          "file": "examples/pets.openapi.yaml",
          "input": "examples/pets.input.json"
        }
      ]
    }
  ]
}
```

| Property      | Description                                                                                                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | `[a-z0-9][a-z0-9-]*`, unique in the specialization.                                                                                                                                                                                             |
| `name`        | Non-empty text.                                                                                                                                                                                                                                 |
| `extension`   | `[a-z0-9]+`: lowercase, without the dot.                                                                                                                                                                                                        |
| `plugin`      | Package path of the plugin, ending in `.js` (the package path rule: `..` is an error). At most 1 MiB; a larger file is a level 1 library validator error at `fileFormats[i].plugin`.                                                            |
| `contract`    | Required. Only `1`.                                                                                                                                                                                                                             |
| `scope`       | Optional. `project` (default: the plugin sees the whole project), `container` (it sees one container) or, from `formatVersion` 37, `marking` (it sees one marking and its descendants).                                                         |
| `description` | Optional text.                                                                                                                                                                                                                                  |
| `examples`    | Optional list of `{ name, file, input? }`. `name` is non-empty and unique in the format; `file` is a package path to a text in the format; `input` (optional) is a package path to a `.json` projection, for a plugin that only has `generate`. |

The object is strict: another key is the error `unknown key: <key>`, at its exact path. The files (plugin, examples and `input`) must exist in the package (level 1 of the library validator).

**Outside the version contract**, like `code` and `sources`: `diffSpecs` ignores it, so adding, changing or removing a format needs no `version` raise and no migration.

The contract between Mapping and the plugin (the script shape, `generate` and `parse`, the projection the plugin receives, the result it may return, the limits and the errors) is in [`PLUGIN-FORMAT.md`](PLUGIN-FORMAT.md), which the MCP server also publishes as the resource `mapping-docs://PLUGIN-FORMAT.md`.

**The plugin only ever runs isolated.** It sees only its input, returns text or operations (which become a proposal for the person to review), has no disk, network or storage, and has a time limit. The MCP server runs it (`export_format`, the `import_format` operation of the batch and the examples of `validate_library`, see "Library validation"); the app runs it in a sandbox (see "Library validation" and PLUGIN-FORMAT.md): on **Export in a format** and **Import from a format**, on the format checks of a package, and on the Catalog's **File formats** page; never when a project opens.

### Library documents (`formatVersion` 21)

A library has general rules that belong to no single type: naming conventions, a glossary, composition rules. Hanging them on some type's `doc`, or leaving an unreferenced `.md` in the folder (a `validate_library` warning), hides them from the agents and from the person. `formatVersion` 21 declares them at the root, in `documents`:

```json
{
  "docRepos": [{ "id": "handbook", "url": "https://example.com/team/handbook" }],
  "documents": [
    { "id": "conventions", "name": "Event conventions", "doc": "docs/conventions.md" },
    {
      "id": "glossary",
      "name": "Glossary",
      "doc": { "repo": "handbook", "path": "docs/glossary.md" }
    }
  ]
}
```

- `documents`: a **non-empty** list of strict `{ id, name, doc, topics? }`. `id` follows `[a-z0-9-]+` and is **unique** in the specialization; `name` is non-empty text (it is what the Catalog lists); the library names its documents, the format gives no fixed set.
- `doc` follows **the type's `doc` rules**: text (`"docs/conventions.md"`) is a `.md` file of the package, and an object `{ "repo": "<docRepos id>", "path": "<path>" }` is a file in a declared repository (same `path` rules: relative, `/`, no `.`, `..`, leading `/` or `#`, ending in `.md`). The errors sit at `documents[i].doc` (and `documents[i].doc.repo` for a repository that is not in `docRepos`).
- **A text document is a cited package file:** level 1 of the package validation checks it (`file not found: docs/conventions.md`, at `documents[i].doc`), a `.md` that a document cites is no longer "unreferenced", and it makes the specialization a **package** (`usesPackageFiles`): a standalone `.json` cannot carry one, like a type's text `doc`. A `{ repo, path }` document is not a package file and is not read at level 1 (`validate_library` with `docClones` checks it like a type's external document).
- **A `{ repo, path }` document counts as a use of its `docRepos` repository:** no `unused-doc-repo` warning when only a document cites it.
- `topics` (from `formatVersion` 29): optional; a list of **at least one** distinct design topic id among `spacing`, `alignment`, `hierarchy`, `typography`, `color`, `layout`, `components`, `forms`, `states`, `navigation`, `content` and `accessibility`. It says which topics of the design guidance the document covers, so the guidance can point to it. The errors are at `documents[i].topics`: `unknown topic "<t>"`, `topic "<t>" repeated` and `cannot be empty`; before 29, `only allowed with formatVersion 29`.
- **Outside the version contract:** adding, changing or removing a document is compatible and never requires a migration; `diffSpecs` produces no difference.
- **Who reads them:** `get_specialization` already returns `documents`; the MCP tool `get_library_document` reads one by `id` (the text, or the link and a `hint` for an external one without a clone); the app lists them under **Documents** in the Catalog (home screen and the project's **Catalog** window). A markdown link `mapping://<type>` in a document opens the type; there is no link to another document.
- Only from `formatVersion` 21 (in an earlier version the error is `only allowed with formatVersion 21`, at the path `documents`).

### Screen patterns (`patterns`, `formatVersion` 32)

A library can ship **screen patterns**: ready-made screens built from its own types, each one a file of the package with example values. `formatVersion` 32 lists them at the root, in `patterns`, so a tool can find the pattern that fits a request by what it says about itself. Each entry cites its pattern file and, optionally, a document:

```json
{
  "formatVersion": 32,
  "patterns": [
    {
      "id": "team-list",
      "name": "Team list",
      "description": "A screen that lists the people of a team, one row each, with a way to open one of them.",
      "when": "A screen that shows the people of a team and lets the person open one of them.",
      "whenNot": "To edit one person, use a form; for a table of figures, use a data table.",
      "aliases": ["people list", "members"],
      "file": "patterns/ui-team-list.json",
      "doc": "patterns/ui-team-list.md",
      "appliesIn": { "window": ["compact", "medium"] }
    }
  ]
}
```

The entry is a strict object (`unknown property: "<k>"`):

| Key           | Required | What it is, and what the tools of this stage read from it                                                                                                                                                        |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | yes      | `[a-z0-9-]+`, unique in the list. With the library id it names the pattern (`ui/team-list`), which is how the tools of this stage cite it.                                                                       |
| `name`        | yes      | Text. What the tools of this stage list.                                                                                                                                                                         |
| `description` | no       | Text. What the pattern is.                                                                                                                                                                                       |
| `when`        | no       | Text of 1 to 400 characters: when the pattern fits. Read by people and agents; nothing ranks by it.                                                                                                              |
| `whenNot`     | no       | Text of 1 to 400 characters: when it does not fit (and, usually, what does).                                                                                                                                     |
| `aliases`     | no       | 1 to 16 texts of 1 to 48 characters, the other names people ask for the pattern by, with the rules of `usage.aliases` (distinct after trimming and folding case and accents).                                    |
| `file`        | yes      | The pattern file: a `.json` path inside the package. Two entries cannot name the same file.                                                                                                                      |
| `doc`         | no       | A `.md` path inside the package. The `{ repo, path }` form of a type's `doc` is not accepted.                                                                                                                    |
| `appliesIn`   | no       | `{ "<set>": ["<class>", …] }`: the container classes the pattern is meant for, with the shape and the checks of a type's `appliesIn` (see "What the type applies to") minus the rule about where a type applies. |

- `patterns`: a list of **1 to 50** entries (`[]` is `cannot be empty; remove the key or list at least one item`; more than 50 is `at most 50 patterns`). Only from `formatVersion` 32 (in an earlier version the error is `only allowed with formatVersion 32`, at the path `patterns`). A file of 32 without the key reads as before.
- **`patterns` is optional: a library without it is valid and every tool works without it.** A library without it is never an error and never a warning.
- **The files are cited package files:** level 1 of the package validation checks each `file` and `doc` (`file not found: patterns/ui-team-list.json`, at `patterns[i].file` or `patterns[i].doc`), they are read as text, an empty `.md` is the warning `empty document`, and a file that an entry cites is no longer "file not referenced by the specialization". Level 1 then reads the pattern file itself (see "The pattern file" below). A specialization with `patterns` is a package, not an isolated file.
- **Outside the version contract:** the key is kept as written and written back unchanged; adding, changing or removing an entry is compatible and never requires a migration (`diffSpecs` produces no difference).
- **Older apps and MCP servers:** one from before 32 reads the file as a newer version and does not apply it, as with every version raise.
- **Who reads them:** the tools of this stage. The app validates (with the same checks as `validate_library`), keeps the key and the files and shows them in the Catalog (a "Screen patterns" group in the list and a page per pattern with its drawings; "New screen" creates a screen from one, stage #3658); `validate_library` and `validate_specialization` count the entries in `patterns` in their `spec` block.

#### The pattern file

A pattern file is a JSON object with a `tree` and, optionally, `states`:

```json
{
  "tree": {
    "type": "ui/screen",
    "children": [
      { "type": "ui/app-bar", "values": { "title": "Team" } },
      { "type": "ui/button", "values": { "label": "Invite member" } }
    ]
  },
  "states": [
    {
      "id": "empty",
      "name": "No members yet",
      "tree": { "type": "ui/screen", "children": [{ "type": "ui/button" }] }
    }
  ]
}
```

- **`tree`** (required) is a screen built from the library's own types: the same node `create_tree` takes, with the keys, the limits (1,000 nodes, 32 levels) and the node paths of `docs/TREE-FORMAT.md`. Each node has a `type`, and may have `values` (example content, the same values a marking's annotation takes), `name`, `slot` (the parent's slot that receives it) and `children`. It carries **no geometry**: the size comes from the type and the position from the parent's slot.
- **No aliases.** `as` and `annotationAs` are refused (`a pattern stores no alias`, at `<node>.as` or `<node>.annotationAs`): a pattern is copied into a project by a tool, and an alias is a name a batch uses to point at a marking it creates, which the tool decides.
- **Only the library's own types.** `type` is written plain (`screen`) or with the library id (`ui/screen`); a type of another specialization is `a pattern uses only the types of its own specialization`, and a type that does not exist is `type "<id>" does not exist in the specialization`. Both are at `<node>.type`. A type with no `component` has no place in a screen (`the type "<id>" has no component`).
- **`states`** (optional) lists other trees of the same screen: an empty list, a loading screen, an error. A list of **1 to 12** states (`must be a list of states`, `at most 12 states`), each an object with an `id` (`[a-z0-9-]+`, unique in the list), an optional `name` and its `tree`, checked exactly like the main one. Write only the states the origin of the library actually shows.
- **Every problem at once, and each file apart.** A file with several problems reports all of them, and a broken pattern file never hides the problems of the others.

The checks, by node (level 2 of the package validation; each problem has the pattern file as its `file` and the node path as its `path`):

| Check                       | Severity | Where, and the text                                                                                                                                                                         |
| --------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shape of the file           | error    | Level 1: `must be an object`, `required` at `tree`, `unknown property: "<k>"`, the node keys of `docs/TREE-FORMAT.md`, the states list.                                                     |
| Type                        | error    | `<node>.type`: does not exist, belongs to another specialization, has no component.                                                                                                         |
| Values                      | error    | `<node>.values.<field>`: the field does not exist or the value is not one the field takes (the checks of an example's values). An empty value `""` counts as empty, as it does in creation. |
| Root slot                   | error    | `tree.slot` and `states[i].tree.slot`: `the root of a pattern has no slot`.                                                                                                                 |
| Unknown slot                | error    | `<node>.slot`: `the type "<id>" has no slot "<slot>"`.                                                                                                                                      |
| Children with no slot       | error    | `<node>.children`: `the type "<id>" has no slot for children`.                                                                                                                              |
| A slot that does not accept | warning  | `<node>`: `no slot of "<id>" accepts "<child>"`.                                                                                                                                            |
| A slot that is full         | warning  | `<node>`: `the slot "<slot>" of "<id>" takes at most <max>`, once per slot.                                                                                                                 |

A pattern file never refuses what creation accepts: the two warnings are the cases where creation takes the node but puts it in a place the library did not mean.

The example is `ui`'s `team-list` (`tests/fixtures/screen-libraries/ui/patterns/ui-team-list.json`): its `tree` is what `get_tree` reads from a fixture screen, and its `empty`, `loading` and `error` states come from the other screens of the fixture. The proof by creation of the stage creates every pattern of `ui` with `create_tree` and compares it with the fixture.

### The component page in the Catalog (`catalogPage`, `formatVersion` 33)

The Catalog shows a **component page** for each type: a header and up to six sections. `formatVersion` 33 lets the library choose which sections the page shows, in what order, and which optional parts of the header show, with one key at the root, `catalogPage`. From `formatVersion` 38 the page also has a seventh, free section, `notes`, and a title for it (see "The free section of the component page (`notes`, `formatVersion` 38)"):

```json
{
  "formatVersion": 33,
  "catalogPage": {
    "sections": ["gallery", "doc", "props", "playground"],
    "header": ["notices"]
  }
}
```

`catalogPage` is a strict object (`unknown property: "<k>"`) with at least one of its keys, all optional (`{}` is `cannot be empty`); from `formatVersion` 38 the keys are `sections`, `header` and `notesTitle`:

| Key        | What it is                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sections` | A list of **one or more distinct** section ids from `doc` (Document), `props` (Properties), `code` (Code), `sources` (Sources), `gallery` (Gallery) and `playground` (Playground) and, from `formatVersion` 38, `notes` (the free section). The list's order is the page's order, and a section left out does not show. Absent: all of them, in this order: `doc`, `notes` (38 on), `props`, `code`, `sources`, `gallery`, `playground`. |
| `header`   | A list of distinct header parts (it may be empty) from `id` (the line with the type id and the layer), `description` (the type's description) and `notices` (the type's notices). A listed part shows; the parts keep a fixed order (`id`, `description`, `notices`), whatever the list's order. Absent: all three show. `[]` shows none of them.                                                                                        |

- **Always shown:** the type name, the container mark, the Add button ("Add to container" / "Add to canvas") and the "component did not load" error.
- **An empty section never shows, in every library, with or without the key.** A section is empty when: `doc`: the type has no document (a document in an external repository is never empty); `props`: no field; `code`: no `code` entry; `sources`: no source group; `gallery`: no component and no example; `playground`: no component; `notes` (38 on): no `notes` file, a missing one or a blank one. The page shows no empty-state text. A gallery whose images fail to draw is not empty.
- **Errors**, each at its path and with no warning in any case: `catalogPage` with `formatVersion` below 33 (`only allowed with formatVersion 33`); `catalogPage` not an object (`must be an object`); `sections` or `header` not a list (`must be a list of section ids`, `must be a list of header parts`); `sections: []` (`cannot be empty; remove the key or list at least one item`); an item that is not text (`must be text`); an unknown id (`section "<id>" is invalid; use doc, notes, props, code, sources, gallery or playground`, where `notes` is listed only from `formatVersion` 38 on, `header part "<p>" is invalid; use id, description or notices`); a repeated id (`section "<id>" repeated`, `header part "<p>" repeated`, at the repeat).
- **A section left out is allowed** even when a type declares its data (`code` left out in a library whose types have `code`): the data stays in the file and in the MCP reads (`get_component`, `get_specialization`); only the Catalog page hides it. There is no warning for it.
- **Root only:** one list for every type; there is no per-type list.
- **Room for later sections:** each list item is checked on its own, and the ids live in one table with the first `formatVersion` that accepts each, so a later version can add an id (with its own `only allowed with formatVersion <N>` at `catalogPage.sections[i]`) or accept an object item next to the plain ids. In 33 an object item is `must be text`.
- **Outside the version contract:** the key is kept as written and written back unchanged; adding, changing or removing it is compatible and never requires a migration (`diffSpecs` produces no difference).
- **Older apps and MCP servers:** one from before 33 reads the file as a newer version and does not apply it, as with every version raise.
- **Who reads it:** the Catalog page of the app (`catalogPageLayout`). The Palette, the Details panel, the MCP drawings (`render_catalog`), the embeddable viewer and the MCP reads do not change what they show. `validate_specialization`, `validate_library` and the app's import check it with the same code.

### The free section of the component page (`notes`, `formatVersion` 38)

A type's **document** (`doc`) says what the type is and how to use it. From `formatVersion` 38 a type can also carry a **free section**: one more `.md` file of the package, `notes`, that the Catalog's component page shows as its own section next to the document. Use it for what does not fit the document's fixed place: a usage guide, do and don't pairs, a checklist before shipping, the key numbers of the component, links to related screens.

```json
{
  "formatVersion": 38,
  "catalogPage": { "sections": ["notes", "doc"], "notesTitle": "Usage guide" },
  "layers": [
    {
      "id": "ui",
      "name": "UI",
      "annotationTypes": [
        {
          "id": "card",
          "name": "Card",
          "doc": "docs/card.md",
          "notes": "notes/card.md",
          "fields": []
        }
      ]
    }
  ]
}
```

- **`notes` on the type:** optional, one text path of a `.md` file of the package, with the rules of the text `doc` (no `..`, no leading `/`, no drive letter, `.md` extension). An object (`{ repo, path }`) is not accepted: the free section is always a package file. Below `formatVersion` 38 the key is `only allowed with formatVersion 38`, at the type's `notes`.
- **The `notes` section id and `notesTitle`:** `notes` is accepted in `catalogPage.sections` from 38 (below it, `only allowed with formatVersion 38` at `catalogPage.sections[k]`). `notesTitle` is a text of 1 to 40 characters after trimming, at `catalogPage.notesTitle` (errors `must be text`, `cannot be empty` and `at most 40 characters`; below 38, `only allowed with formatVersion 38`); `{ "notesTitle": "…" }` alone is a valid `catalogPage`. With no `notesTitle` the free section shows **no heading**, and a `notesTitle` while `sections` leaves `notes` out is allowed, with no warning.
- **Where it shows:** right after the document by default (`doc`, `notes`, `props`, …), or where `sections` puts it. It is hidden, like every empty section, when the type has no `notes`, the file is missing or the file is blank.
- **Package checks:** `validate_library` gives `file not found` at the type's `notes` for a missing file, counts the file as referenced (no "unreferenced file" warning) and warns `library.emptyDoc` for an empty one, as it does for `doc`.
- **Outside the version contract:** `notes` and `notesTitle` are kept as written and written back unchanged; adding, changing or removing them never requires a migration (`diffSpecs` produces no difference).
- **The MCP:** `get_component` returns `notesPath` and `notes` (the text, or `null` when the file is missing or over 1 MiB, with a hint and, for the size, `notesTooLarge: true`) for a type with `notes`, and neither key for a type without it; `get_specialization` returns `notes` and `catalogPage.notesTitle` as written.

**What the file can hold.** The file is markdown, and the Catalog draws a few extra blocks in it (the same blocks work in a type's `doc` and in a library document). Everything else is plain markdown. Anything the reader does not know shows as it is written, never as an error.

| Block        | How to write it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Front matter | The first line is exactly `---` and another `---` comes within the next 40 lines, with at least one `key: value` line between them (or nothing but blank lines; a paragraph between two `---` stays in the text). Lines are `key: value`: `tags` (`[a, b]` or `a, b`; up to 12 distinct texts of up to 40 characters), `status` and `updated` (one text of up to 40 characters each). Other keys are ignored; every value is plain text. A YAML list under `tags:` is not read: write `tags: [a, b]`. |
| Callout      | A top-level quote whose first paragraph starts with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`, `[!DO]` or `[!DONT]` (any letter case). The marker is removed and the rest of the quote is the callout. An unknown kind stays a plain quote.                                                                                                                                                                                                                                     |
| Do and don't | A `[!DO]` callout directly followed by a `[!DONT]` one (or the reverse), with only blank lines between them, shows side by side, in the order written. A third callout starts a new pair; any other block between them keeps them apart.                                                                                                                                                                                                                                                              |
| Checklist    | A list item that starts with `[ ] `, `[x] ` or `[X] ` is a check box, empty or ticked. It works at every depth, inside a callout too.                                                                                                                                                                                                                                                                                                                                                                 |
| Key numbers  | A code block whose language is `facts`: one card per line, `label \| value` or `label \| value \| hint` (`\|` is a literal bar). Up to 24 cards; a block with a bad line (1 or more than 3 cells, an empty label or value) stays a code block, so the mistake shows.                                                                                                                                                                                                                                  |
| Link cards   | A top-level list (ordered or not) whose every item is exactly one link to a Mapping item or to an external address, with nothing else around it, shows as cards. A list with any other item stays a list.                                                                                                                                                                                                                                                                                             |

Callouts, pairs, key numbers and link cards are read only at the top level of the file (a callout inside a list stays a quote). Links keep the usual rule: only `mapping://` references, anchors and `http(s)` addresses become links, with no raw HTML and no images.

````markdown
---
status: stable
tags: [layout, content]
updated: 2026-12
---

> [!NOTE]
> The card groups one idea; keep it to a title, a body and one action.

> [!DO]
> Keep the title to one line.

> [!DONT]
> Put two primary actions in one card.

```facts
Min width | 160 px
Max lines | 3 | Of the body text
```

- [x] Title is under 40 characters
- [ ] Action has a verb

- [Button](mapping://demo/a/button)
- [Design guide](https://example.com/cards)
````

The `validate_library` warnings about the blocks come with the library validation (see "Library validation").

### Design rules (`formatVersion` 29)

A library knows things about the look of its own screens that no generic rule can know: which values make its spacing scale, how wide the margin of a screen is, which text sizes are roles, which buttons are the primary action, and which generic rule of the design guide does not apply to it. `formatVersion` 29 declares them in one section at the root, `design`, which the design guidance tool reads (`get_design_guidance`) together with the generic rules of the MCP:

```json
{
  "design": {
    "spacing": {
      "scale": { "$tokens": "space" },
      "screenMargin": {
        "by": "window",
        "values": {
          "compact": { "$token": "space-16" },
          "medium": { "$token": "space-16" },
          "expanded": { "$token": "space-24" }
        }
      }
    },
    "typography": { "roles": { "$tokens": "type" } },
    "actions": {
      "primary": [
        { "type": "button", "where": { "variant": "primary" } },
        { "type": "floating-action" }
      ]
    },
    "rules": [
      {
        "id": "lib.list-gap",
        "topic": "spacing",
        "text": "The members of a list are 8 apart and the sections around it are 24 apart.",
        "why": "The space inside a group stays smaller than the space between groups."
      },
      {
        "overrides": "typography.max-sizes",
        "params": { "max": 5 },
        "reason": "An overview screen adds a display size to the four of a regular screen."
      },
      {
        "overrides": "alignment.center-short-only",
        "off": true,
        "reason": "An empty state centers its whole block, whatever its length."
      }
    ]
  }
}
```

`topics` on an entry of `documents` (see "Library documents") says which design topics the document covers:

```json
{
  "documents": [
    {
      "id": "conventions",
      "name": "Conventions",
      "doc": "guides/ui-conventions.md",
      "topics": ["spacing", "layout", "components"]
    },
    {
      "id": "content",
      "name": "Content",
      "doc": "guides/ui-content.md",
      "topics": ["content"]
    }
  ]
}
```

The reference file is `tests/fixtures/screen-libraries/ui/ui.spec.json` (`ui`, a neutral made-up library). The section is **kept as written**: the `$tokens` and `$token` references stay unresolved in the file and are resolved against `tokens` only when the guidance reads them. Every object is strict (`unknown key: <key>`), `design` cannot be empty (`cannot be empty`) and carries at least one of the four keys:

- **`spacing.scale`**: `{ "$tokens": "<group>" }` (the tokens whose `$group` is the group, in file order, leaving out the `deprecated` and `removed` ones; each must be a number) or a list of **at least two** items, each a number greater than 0 or `{ "$token": "<name>" }` (a number token).
- **`spacing.screenMargin`**: a number of 0 or more, `{ "$token": "<name>" }`, or `{ "by": "<container class set id>", "values": { "<class id>": <number or $token> } }`: the margin per class of one of the `containerClasses` sets, with **at least one** class (a class left out uses the neutral default).
- **`typography.roles`**: `{ "$tokens": "<group>" }` or a list of **at least one** token name; a role is a composite token with a number `size` field, or a number token.
- **`actions.primary`**: a list of **at least one** `{ "type": "<type id>", "where"? }`. `where` is `{ "<enum field key>": "<option>" | ["<option>", ...] }`: every key must match, a list means any of its options, and the keys are top-level `enum` fields of the type.
- **`rules`**: a list of **at least one** entry, of two kinds:
  - **A library's own rule**, `{ id, topic, text, severity?, why? }`: `id` is `lib.` plus `[a-z0-9][a-z0-9-]*` and unique in the list; `topic` is one of the twelve (`spacing`, `alignment`, `hierarchy`, `typography`, `color`, `layout`, `components`, `forms`, `states`, `navigation`, `content`, `accessibility`); `text` has 1 to 500 characters; `severity` is `must` or `should` (the default is `should`); `why` is optional text.
  - **A change to a generic rule**, `{ overrides, reason, off?, params?, check? }`: `overrides` is the id of a generic rule, **at most once** in the list; `reason` is required, 1 to 500 characters; at least one of `off`, `params` or `check`. `off` is only `true` and excludes the other two (the rule is turned off for this library). `params` is an object of at least one `<name>: <number of 0 or more>` that **replaces** those parameters of the rule (looser and stricter are both valid). `check` is only `false`: the rule stays as guidance, and the library asks the design audit not to check it (the audit itself is a later stage; today the key is validated and kept).

**Nothing blocks.** A library may change or turn off any rule, with a reason; a `must` rule is changed like any other. The `reason` is what the guidance shows next to the rule, so the person who reads it knows why this library differs.

**Two warnings, never errors.** The catalog of generic rules grows with the MCP version, so an older app or server must still open a file written for a newer catalog. A change that names a rule or a parameter the catalog does not have is therefore a valid file with a warning, shown by `validate_specialization` and `validate_library` with no code of its own: `design-unknown-rule`, at `design.rules[i].overrides` (`the design guide has no rule "<id>"`), and `design-unknown-param`, at `design.rules[i].params.<name>` (`the rule "<id>" has no parameter "<name>"`). An entry with either warning is ignored by the design guidance tool.

- Only from `formatVersion` 29 (before it the error is `only allowed with formatVersion 29`, at the path `design`). **An app or MCP server from before this version reads the file as a newer version and does not apply it.**
- **Outside the version contract:** adding, changing or removing `design`, or `topics` on a document, is compatible and never requires a migration; `diffSpecs` produces no difference.
- The errors, with their paths under `design`, are listed in "Validation rules".

### Inline text formats (`inlineFormats`, `formatVersion` 40)

A library that draws text marked up with its own tags (custom HTML, BBCode, a tag DSL of a server-driven UI) declares, at the root, one or more **inline text formats**: a declarative table that maps each tag to a run style, an inline icon or a piece of literal text, plus the delimiters and the entity decoding of its syntax. This key only declares and validates the formats; a component draws a text through one of them in a later step of the same delivery. `inlineFormats` is a non-empty list of strict objects, each with `id`, `tags` and, optionally, `name`, `delimiters` and `entities`.

An HTML-like format (the default delimiters are `<` and `>`):

```json
"inlineFormats": [
  {
    "id": "html",
    "name": "Tagged text",
    "entities": true,
    "tags": {
      "b": { "style": { "weight": 700 } },
      "i": { "style": { "italic": true } },
      "font": { "style": { "color": { "$field": "color" } } },
      "br": { "before": "\n" },
      "li": { "before": "• ", "after": "\n" },
      "img": { "icon": { "icon": { "$field": "name" } } },
      "script": { "hide": true }
    }
  }
]
```

A BBCode-like format (the delimiters are `[` and `]`):

```json
"inlineFormats": [
  {
    "id": "bbcode",
    "delimiters": ["[", "]"],
    "tags": {
      "b": { "style": { "weight": 700 } },
      "color": { "style": { "color": { "$field": "value" } } },
      "quote": { "before": "“", "after": "”" }
    }
  }
]
```

- **`id`:** `[a-z0-9][a-z0-9-]*`, unique in the list (`inline format "<id>" repeated`, at the `id` of the second one). **`name`:** optional, non-empty text, for the docs and the reads.
- **`delimiters`:** two distinct single characters, neither a letter, a digit, `/`, `=`, a quote nor whitespace; default `["<", ">"]`. **`entities`:** a boolean, default `false`; with `true`, the text and the attribute values decode `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&nbsp;`, `&#<n>;` and `&#x<h>;`, and any other `&…;` stays as written.
- **`tags`:** a non-empty object; each key is a tag name `[a-z][a-z0-9_-]*` (lowercase; the text is matched case-insensitively). A tag entry has any of these keys, or `icon` alone:
  - `style`: a style object with the keys of a text run except `text` (`weight`, `italic`, `family`, `size`, `color`, `decoration`, `decorationStyle`, `background`, `radius`, `padding`, `baselineShift`), each a literal or an expression, checked as a run's style is;
  - `before` and `after`: text expressions drawn before and after the content, in the tag's style;
  - `hide`: `true` only; the content, nested tags included, is not drawn;
  - `icon`: an icon run (`icon` required, `color`, `size`, `baselineShift`) drawn in place of the tag. With any other key it is the error `icon goes alone in a tag`, at the tag.
  - `{}` is valid: a known tag with no effect.
- **What a tag reads:** only **that tag's attributes**, through `$field`, `$has`, `$eq` and `$switch` (an attribute the tag does not carry is empty), and tokens (`$token`, `$tokenNamed`), never the type's fields, so one format serves every type. `$index`, `$lines`, `$var`, `$provided`, `$style.name`, `$container.*` and `$anchor.*` in a tag are the error `not available in an inline format: <name>`.
- **Errors**, each at its exact path: `inlineFormats` below 40 (`only allowed with formatVersion 40`, at `inlineFormats`); not a list (`must be a list of inline formats`); an empty list (`cannot be an empty list`); an unknown key in a format, a tag or a style (`unknown key: <key>`); a bad id; bad delimiters; `entities` that is not a boolean; empty `tags` (`cannot be empty`); a tag name outside the pattern; `hide` other than `true` (`must be true`).
- **Outside the version contract:** the formats are kept as written; adding, changing or removing one never requires a migration or a `version` raise (`diffSpecs` produces no difference).

## Design tokens

`tokens` (`formatVersion` 15, optional, at the root) holds the library's named **design values**: colors, radii, spacings, and font families. Format 4 components read each value with `{ "$token": "name" }` (see `docs/COMPONENT-FORMAT.md`), instead of repeating the literal in each node. Changing the value in a single place changes the whole design. A number token is also valid in `sizing.width`/`sizing.height`, in each item of a `padding` list and in `font.letterSpacing` (px); a percent `letterSpacing` text is not a token kind.

For color, `{ "$token": "scrim", "alpha": 0.32 }` multiplies the alpha of the token's color (the opacity without duplicating the token in the specialization; `alpha` is a number from 0 to 1 or a number `$token`). The token is also valid in `shadow.x`/`y`/`blur`, in each item of `cornerRadius` and `stroke.dash`, and in `stroke.offset` (see `docs/COMPONENT-FORMAT.md`).

```json
{
  "formatVersion": 15,
  "tokens": {
    "modes": ["light", "dark"],
    "values": {
      "primary": { "light": "#6750A4", "dark": "#D0BCFF" },
      "on-primary": { "light": "#FFFFFF", "dark": "#381E72" },
      "radius-md": 12,
      "space-4": 16,
      "font-sans": "Roboto, sans-serif"
    }
  }
}
```

- `modes`: a **non-empty** list of distinct names in the format `[a-z0-9][a-z0-9-]*`. The convention is `["light", "dark"]`.
- `values`: the token name (`[a-z0-9][a-z0-9-]*`) points to a value, which is **text** (a `#rrggbb` color, `rgba(…)`, or a font family) or a **number** (radius, spacing, size, weight).
- A **simple** value applies in all modes (`"radius-md": 12`). A **per-mode** value is an object with **all** the modes of `modes` (and only them) and all of the **same type**: mixing a color in one mode and a number in the other is an error.
- **Built-in:** `font-sans` and `font-mono` (font families) exist in every library, even without `tokens`, and are the stacks `"Mapping Sans", sans-serif` and `"Mapping Mono", monospace`, the embedded faces that the app, the viewer (unless its `fonts` option overrides them) and the MCP all draw with. The specialization can redefine them in `values`, and its definition wins over the host's. Text without `font.family` uses `font-sans`.
- **Keys of `tokens`:** only `modes` and `values` exist. Any other key is a validation error, at its path: `tokens.<chave>: chave desconhecida: <chave>`. Since `tokens` was already read by the validator, a library that carried an extra key and passed before is now rejected (the `formatVersion` is still 15).
- **Drawing mode:** the design follows the mode of the project and of the container (`drawingMode`, see `docs/FORMAT.md`); with no mode chosen, it uses the **first** of `modes`, and an undeclared mode falls back to the first, without a notice. A component's `frame` or `component` node can **pin an axis** for its own drawing with `drawingMode` (`docs/COMPONENT-FORMAT.md`, "Pinned drawing mode"), so the same semantic token resolves in another mode inside it.
- Validation errors, with the path in `tokens`: `only allowed with formatVersion 15`, a name outside the pattern, empty `modes` or with a repeated name, a per-mode value missing some mode (or with a mode that does not exist in `modes`), and values of different types across modes. In `validate_library` (level 2), a `$token` with a nonexistent name is `the token "x" does not exist in the specialization tokens` and with the wrong type is `the token "primary" is a color, but a number is expected here`.

### Named values (`formatVersion` 23)

From `formatVersion` 23, `tokens` is a system of named values: several independent mode **axes**, values that point to other values (**aliases**), values with named fields (**composites**) and **metadata** per token. The format stays generic: it gives the mechanisms and the library gives the names and the meaning. Everything below is only valid from 23 (the 15 to 22 rules above are unchanged), and a library of 15 to 22 moves to 23 without changes.

```json
{
  "formatVersion": 23,
  "tokens": {
    "axes": { "theme": ["light", "dark"], "contrast": ["standard", "high"] },
    "values": {
      "blue-600": "#1A73E8",
      "blue-200": "#AECBFA",
      "ink": { "$axis": "theme", "light": "#1F1F1F", "dark": "#F2F2F2" },
      "primary": {
        "$axis": "theme",
        "light": { "$token": "blue-600" },
        "dark": { "$token": "blue-200" }
      },
      "primary-muted": { "$token": "primary", "alpha": 0.38 },
      "title": {
        "size": 22,
        "lineHeight": 28,
        "weight": 500,
        "family": { "$token": "font-sans" }
      },
      "heading": { "$token": "title.size" },
      "page-view": { "$value": "page_view", "$group": "events" }
    }
  }
}
```

- **Axes (`axes`):** an object axis name → a **non-empty** list of distinct entry names, both in the format `[a-z0-9][a-z0-9-]*`; the **first** entry is the default of the axis. `modes: [...]` is the same as `axes: { "mode": [...] }`; `modes` and `axes` together are an error (`use modes or axes, not both`, at `tokens.axes`). `axes` is only valid from 23 (before: `only allowed with formatVersion 23`, at `tokens.axes`). In 23 neither `modes` nor `axes` is required: without them no value may vary. An axis with an empty list, a repeated entry or a name outside the pattern is an error at its path.
- **Selection:** the drawing chooses **one entry per axis**; an axis it does not choose, or an entry the axis does not declare, uses the axis default, with no warning (as with `modes` today).
- **Per-axis value (`$axis`):** `{ "$axis": "<axis>", "<entry>": <value>, … }` with **all** the entries of that axis and only them (`missing the mode dark`, `mode not declared in modes: sepia`, at the token). A branch is any value (a literal, an alias, a composite, or another `$axis` of a **different** axis: the same axis nested again is `the axis "theme" is already used by an enclosing value`); an axis that `axes` does not declare is `the axis "x" is not declared`. All the branches have the **same kind** (`the branches of a value must have the same kind`), and the branches of a composite have the same fields (`the branches of a composite must have the same fields`). With `modes`, `{ "$axis": "mode", … }` and the legacy per-mode object below are both accepted.
- **Alias (`{ "$token": "name" }`):** the same syntax the components use, anywhere a value goes in `values`: a whole entry, a branch of a per-axis value or a field of a composite. In a color it also takes `alpha` (a number from 0 to 1 or a number `$token`) and `over` (a color or the name of a color token), with the meaning they have in a component (`{ "$token": "on-surface", "alpha": 0.38 }` is a derived token). It may read one field of a composite (`{ "$token": "title.size" }`) and the built-ins `font-sans` and `font-mono`. An alias is **always resolved in the reader's selection**: it follows light and dark by itself and never pins an entry of another axis. Errors, at the path of the position inside `tokens.values.<name>`: `the token "x" does not exist in the specialization tokens`; `token cycle: a → b → a` (at the token that closes the cycle, `a → a` included); `alpha is only valid on a color $token` and `over is only valid in a color $token`; `alpha must be a number from 0 to 1 or a number $token`; `the token "title" is a composite; read one field (title.<field>)` (a whole composite where a scalar is expected); `the token "x" has no field "y"`.
- **Composite value:** a plain object of named fields, as `title` above. Field names follow `[a-z][a-zA-Z0-9]*` (so they can match component keys such as `lineHeight`), there is at least one field, and each field is a literal (text or number), an alias to a scalar or a per-axis value of those; a composite inside a composite is `a composite cannot contain another composite`. The kind of each field is inferred like a token's (color, number, family). A field is read as `name.field`, one scalar at a time. Errors: `invalid field name; use [a-z][a-zA-Z0-9]*`, `a composite needs at least one field`, `must be text, a number, an alias, a composite or a per-axis value` (any other value, such as `true`).
- **Legacy per-mode object:** in a library that declares `modes` (not `axes`), a plain object whose keys are **exactly** the `modes` is the per-mode value of 15 to 22, so a library of 15 to 22 moves to 23 unchanged. It is the only case where a plain object is not a composite (any other plain object is a composite, with its field rules).
- **Metadata (`$value` wrapper):** an entry may be `{ "$value": <value>, "$description": "<text>", "$group": "<name>", "$notices": [ … ] }`. `$value` is required (`required`, at `…$value`); `$description` is text; `$group` follows `[a-z0-9][a-z0-9-]*` (`invalid group; use [a-z0-9][a-z0-9-]*`) and names a group that `$tokens` in `suggestions` can read; `$notices` is the notice list of `formatVersion` 10 (same kinds, fields and errors, `repeated notice` included, see "Notices (notices)"). Another key starting with `$` is `unknown key: <key>`. The wrapper only exists at entry level: inside a branch or a field it is `a $value wrapper is only allowed on a whole token`. The metadata informs agents and people reading the library; it does not change the resolved value.
- **Compatibility:** an older app or MCP reads a 23 library as a newer version and does not draw it (it never misreads the new forms as old ones).
- **A color token read outside components (`formatVersion` 23):** besides the components, two places read a color token by name: a container preset's `containers[].background` (`{ "$token": "surface" }`) and an origin's `screen.background` (see "Containers (ready-made sizes)" and "Sources (sources)"). They take the name only (no `alpha`/`over`), the token must be a color (a number, a font family or a composite is `the token "x" is a … but a color is expected here`), and the same name in a project's container background (`docs/FORMAT.md`) is resolved in the **first applied specialization** that declares it as a color.
- Still outside the version contract: `tokens` in all its forms (see "Version contract").

### DTCG documents: import and export

A design system often already exists as a DTCG (Design Tokens Community Group) document. The `plan_tokens_import` tool (`docs/MCP.md`) turns DTCG documents into the `tokens` of a specialization of `formatVersion` 23 or more; it writes nothing and returns the whole specialization with only `tokens` changed, plus a report of everything it renamed, left out or merged. The rule is pure (`src/model/dtcg/`); a `tokens` that holds DTCG written by hand is refused with a hint that names the tool: `tokens.color: unknown key: color; this looks like a DTCG document: convert it with plan_tokens_import` (the same suffix on `unknown key: $type` inside a `$value` wrapper). The way back is the `export_tokens` tool (below).

**What maps to what.** The reader accepts DTCG 2025.10 and the draft forms still common in exports.

| DTCG                                                                                          | `tokens` value                                                                                     |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `color`: the `srgb` object (`components` and `alpha`, or its `hex`) or a draft string         | `#rrggbb`, or `#rrggbbaa` below full alpha                                                         |
| `dimension`: `{ value, unit }` or a draft `"16px"`                                            | a number in px; `rem` is multiplied by 16 and noted in the report                                  |
| `number`                                                                                      | a number                                                                                           |
| `fontWeight`: a number from 1 to 1000 or a name of the DTCG table (`thin` 100 to `black` 900) | a number                                                                                           |
| `fontFamily`: a name or a list                                                                | a CSS stack: a name with a space in quotes, joined with `, `                                       |
| `typography`                                                                                  | a composite with the fields of a `font`: `family`, `size`, `weight`, `lineHeight`, `letterSpacing` |
| `shadow` (one object)                                                                         | a composite `{ color, x, y, blur, spread }`                                                        |
| an alias `"{a.b}"` or `{ "$ref": "#/a/b" }` to a token or to a field of a composite           | `{ "$token": "name" }` or `{ "$token": "name.field" }`                                             |
| `$description`                                                                                | the token's `$description`                                                                         |
| a group's path                                                                                | the token's `$group` (the parent path joined with `-`)                                             |

A group's `$type` is inherited by its tokens, `$root` is the group's own token (named by the group's path; an alias `{color.accent.$root}` points to it) and `$extends` is followed (the group's own tokens win; a cycle is dropped, and so is an `$extends` that names one of the group's own ancestors). `$extensions`, `$deprecated` and a group's `$description` are ignored and counted in `report.ignored`.

**What is dropped, and why.** Each dropped token is listed in `report.dropped` with its path and a fixed reason: a list of shadows, a shadow with `inset: true`, a `duration`, `cubicBezier`, `strokeStyle`, `border`, `transition` or `gradient`, an unknown `$type`, a color in a space with no `hex`, a dimension in another unit, and a token with no `$type` (its own or inherited) whose value does not show its type (a color string, a number, a `{ value, unit }` or an alias show it). An alias to a dropped token is dropped too. The result also goes through the specialization's own check; a token it refuses is dropped with the check's message, and the check runs again until it passes, so the returned `spec` never carries a token problem.

**Names.** A name is normalized to the format's pattern (`[a-z0-9][a-z0-9-]*`): camelCase is split with `-`, letters are lowercased, any other character becomes `-` and repeated `-` collapse. With `names: "leaf"` (the default) a token is named by its own key when that key is unique in the import, and by the joined path (`color-brand-primary`) for every token whose key repeats; with `names: "path"` it is always the joined path. A name that differs from the token's key is listed in `report.renamed`; a name already taken in the import gets `-2`, `-3`, and is listed too.

**Axes.** The documents without `axis` are the base, merged in order (a later one overrides, reported in `report.overridden`). The documents of one `axis` are its entries, in order: a token whose values differ across the entries becomes `{ "$axis": "<axis>", "<entry>": … }`, one whose entries all agree a plain value, and a token missing from an entry takes the base value (with none, it is dropped as `missing in entry <entry>`). A token in both the base and an axis takes the axis. An axis the library already declares must receive exactly its entries; a new axis is added to `axes` in the documents' order, so its first entry is the default; a library with `modes` that receives an axis other than `mode` has `modes` rewritten as `axes: { "mode": [...] }` (the same meaning, `report.axes.rewritten`). A token found in the documents of two different axes keeps the first axis (reported). Two documents with the same `axis` and `entry` are an error.

**Merging.** The imported tokens are added; one whose name already exists is replaced (`report.replaced`); the library's other tokens stay (`report.kept` counts them). A replacement that would break a token the library already has (a `{ "$token": "heading.size" }` whose `heading` the import turns into a number) is dropped, with a reason that names the library's token, and the library's own token stays. Nothing is deleted, and nothing outside `tokens` (nor `formatVersion` or `version`) changes.

**Export.** The `export_tokens` tool (`docs/MCP.md`) gives the library's `tokens` back as DTCG 2025.10 documents, one per entry of an axis (named `<specId>.<entry>.tokens.json`) or one at a selection of the other axes (`<specId>.tokens.json`). It writes nothing; the agent saves the files. The rule is pure (`src/model/dtcg/exportTokens.ts`) and is the inverse of the import: what each kind of value becomes is below.

| `tokens` value                                                            | DTCG                                                                                                                 |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| a color (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `hsl()`, `transparent`) | `color`: the `srgb` object with `components` from 0 to 1 (4 decimals), `alpha` when it is not 1 and the opaque `hex` |
| `none`                                                                    | `color` fully transparent (alpha 0), reported                                                                        |
| a number                                                                  | `number`, never `dimension` (the library keeps no unit)                                                              |
| any other text (what is not a color is a font family)                     | `fontFamily`: the name, or a list of names for a stack                                                               |
| a composite with exactly the five `font` fields                           | `typography`: `fontSize` and `letterSpacing` as `{ value, unit: "px" }`, `fontWeight`, `lineHeight` as a number      |
| a composite with exactly the five `shadow` fields                         | `shadow`: `offsetX`, `offsetY`, `blur` and `spread` as px dimensions                                                 |
| any other composite                                                       | a group named after the token with one token per field, reported                                                     |
| `$description`                                                            | the token's `$description` (a group gets it for a composite that becomes a group)                                    |
| `$group`                                                                  | the group of that name (one level; `color-brand` is one group), the token keyed by its **whole** name                |
| `$notices`                                                                | left out, reported                                                                                                   |
| a whole-token alias `{ "$token": "name" }`                                | `"{group.name}"` (`"{name}"` when the target has no `$group`)                                                        |
| a per-axis value of the exported axis                                     | that entry's branch, in the entry's file                                                                             |

A `lineHeight` up to 3 is a multiple and goes as it is; above 3 it is px in this format, so it is divided by the font size (4 decimals) and reported; with a size of 0 it stays px, also reported. A composite field that is an alias to a color or a font family stays an alias; one to a number is written as the value, because a `number` token cannot back a dimension or a weight field of the standard.

**What is resolved or left out.** `report.resolved` lists, by name, the values written in another form than the library has them: an alias with `alpha` or `over` (a derived color, written as its color), an alias to a field of a composite (`title.size`), an alias to a built-in (`font-sans`, `font-mono`) the library does not redefine, an alias to a number inside a composite, a `none` color, a `lineHeight` divided by the size, a composite that became a group, and each other axis a token varies on (`axis:<name>`, once: it is resolved at the selection in every file). `report.leftOut` lists what the documents do not have: `$notices`, a value the standard cannot hold (a color form that is not a color, a font family with no name) and a name that collides with a group of the same name. An alias stays an alias only when its target is in the same document: when the target was left out, the alias is written as its value and reported in `resolved`. A color channel or alpha outside 0 to 1 is clamped, like the `hex`. A library with no tokens gives one empty document (one per entry when `axis` is given) and says so in `report.notes`; a library below `formatVersion` 23 also gets a note that `plan_tokens_import` needs 23 to read the files back.

**Round trip.** For a library whose tokens use only literals, whole-token aliases, per-axis values on one axis, `$description` and `$group`, exporting with that axis and importing the files again (the same axis, `names: "leaf"`) into a library with no `tokens` gives the same `values` and `axes`. The limits: a color comes back as lower-case hex (`#FFFFFF` is `#ffffff`), a font stack comes back in the importer's quoting (only a name with a space is quoted), a token whose entries agree comes back as a plain value, and everything in `report.resolved` and `report.leftOut` (a derived color, a field alias, a composite that became a group, `$notices`) does not return as it was.

## Icon set

`icons` (`formatVersion` 15, optional, at the root) is the path of **one** `.json` file of the package, relative to the specialization file (like `component`, `doc`, and `fonts[].file`: no `.`, `..`, or drive, with `/`). The file holds the library's icons; the `icon` node of format 4 components (`docs/COMPONENT-FORMAT.md`) picks one by name. This replaces the `$switch` that repeated all the paths inside each component that shows an icon chosen by the person.

```json
{
  "format": "mapping-icons",
  "formatVersion": 3,
  "viewBox": [24, 24],
  "icons": {
    "check": {
      "paths": [
        {
          "d": "M5 12l5 5L20 7",
          "stroke": true,
          "width": 2,
          "cap": "round",
          "join": "round"
        }
      ]
    },
    "arrow-forward": {
      "mirror": true,
      "paths": [{ "d": "M4 12h14m-6-6l6 6l-6 6", "stroke": true, "width": 2 }]
    },
    "dot": {
      "viewBox": [10, 10],
      "paths": [{ "d": "M5 1a4 4 0 1 0 0 8a4 4 0 1 0 0-8z", "fill": true }]
    },
    "ring": {
      "paths": [
        {
          "d": "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12z",
          "fillRule": "evenodd"
        }
      ]
    }
  }
}
```

- **Chosen by a field.** From `formatVersion` 31 an `icon` field of a type holds the name of one of these icons (or `<pack>:<name>` for an icon of a project pack, which comes later) and the `icon` node of the component reads it (`name: "$field"`). The field's `default` can only be a name of this set.
- `format` is `mapping-icons` and `formatVersion` is `1`, `2`, `3` or `4` (`2` is `1` plus the per-icon `mirror`; `3` is `2` plus the per-path `fillRule`; `4` is `3` plus the gradient `fill` and the icon `clip`; any other is the error `formatVersion: must be 1, 2, 3 or 4`). `1` and `2` are still accepted unchanged. `viewBox` (positive `[width, height]`) is required and applies to all the icons that do not carry their own.
- `mirror` (`formatVersion` 2 of the file, per icon, default `false`): the icon **flips horizontally** when the reading direction is `rtl` (an arrow, a chevron, an "undo"; not a clock or a camera). Whoever mirrors is marked once, here, and every component benefits; the `icon` node can override it with its own `mirror` (see [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md), "Reading direction"). `mirror` in a `formatVersion` 1 file is the error `only allowed with formatVersion 2`, and a value that is not a boolean, `expected true or false`.
- `icons`: the icon name (`^[a-z0-9][a-z0-9-_]*$`; `Check` is an error) points to `{ viewBox?, mirror?, clip?, paths }`. `paths` is a **non-empty** list of `{ d, fill?, stroke?, width?, cap?, join?, fillRule? }`: `d` is the SVG data; `fill` and `stroke` are `true` (the color of the `icon` node), `false` (nothing), or a color of their own; `width` is the stroke width in `viewBox` units (default 1); `cap` (`butt`, `round`, `square`) and `join` (`miter`, `round`, `bevel`) as in the component's `stroke`. A path with neither `fill` nor `stroke` is filled with the node's color; with `stroke` and without `fill`, only the stroke appears.
- `fillRule` (`formatVersion` 3 of the file, per path, `nonzero` by default or `evenodd`): the rule that decides which points of a self-overlapping or nested path are inside the fill, as in SVG's `fill-rule`. With `evenodd` the inner shapes of a path (the hole of a ring, a self-intersecting star's middle) are cut out; with `nonzero` they are filled when drawn in the same direction. It applies to the fill only: the stroke does not change. The app, the viewer and the MCP's `render_marking` draw it the same way. `fillRule` in a `formatVersion` 1 or 2 file is the error `only allowed with formatVersion 3`, at the path `icons.<name>.paths[i].fillRule`, and a value other than `nonzero` or `evenodd` is `expected one of: nonzero, evenodd`. design tools and Android export many icons as `evenodd`: write the rule instead of rewriting the winding of each subpath.
- Gradient `fill` (`formatVersion` 4 of the file, per path): instead of `true`, `false` or a color, `fill` may be a gradient object with literal colors (no expressions): `{ "type": "linear", "angle": <deg>, "stops": [...] }` or `{ "type": "linear", "from": [x, y], "to": [x, y], "stops": [...] }` (`from` and `to` in `viewBox` units; `angle` or `from` and `to`, not both), `{ "type": "radial", "center"?: [fx, fy], "radius"?: <n>, "stops": [...] }` (`center` in fractions 0 to 1 of the box, `radius` in `viewBox` units, half the smaller side by default; always a circle) and `{ "type": "angular", "center"?: [fx, fy], "angle"?: <deg>, "stops": [...] }`. `stops` has at least 2 `{ offset, color }` (`offset` from 0 to 1, `color` text). The gradient box is the `viewBox` of the icon (its own, otherwise the set's), and `angle` follows the component gradient (0 degrees left to right, 90 top to bottom). The `color` of the `icon` node does not tint a gradient path (`fill: true` and the default still take it). The `stroke` stays `true`, `false` or a color; a gradient there is an error. Errors: `expected angle or from and to`, `use angle or from and to, not both`, `expected two finite numbers`, `expected at least 2 stops`, `expected a number between 0 and 1`, `unknown key: <key>`; a stop color that is not a format color is the warning `iconsFile.colorUnknown` at `…fill.stops[i].color`.
- `clip` (`formatVersion` 4 of the file, per icon): `{ "d": "<path data>", "fillRule"?: "nonzero" | "evenodd" }` in `viewBox` units; it clips every path of the icon, fill and stroke. A gradient or `clip` in a `formatVersion` 1 to 3 file is the error `only allowed with formatVersion 4`, at the path of the key (`icons.<name>.paths[i].fill`, `icons.<name>.clip`). The package `examples/libraries/library-gaps/` shows both.
- An app or MCP before the version that brought the gradient and the `clip` refuses a `formatVersion` 4 file (`formatVersion: must be 1, 2 or 3`) at level 1: update the MCP before opening such a library.
- An app or MCP before the version that brought `fillRule` refuses a `formatVersion` 3 file (`formatVersion: must be 1 or 2`) at level 1, so it never draws the holes filled: update the MCP before opening such a library (see [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md), "Known limits").
- The file is part of the package: the app copies it with the folder (`specs/<id>/`), the specialization that declares `icons` is not valid as a standalone file, and the file pointed to is not an "unreferenced file".
- **Library validation.** Level 1: the file exists (`file not found: <path>`, at the specialization's `icons` path) and is a valid `mapping-icons` (each error with the path inside the file, e.g., `icons.Check: invalid name; use [a-z0-9][a-z0-9-_]*`). A path `fill` or `stroke` text that is not a color of the format (`hsl()`, `rgb()`, hex, `none` and `transparent` are; `red` is not) is the warning `iconsFile.colorUnknown` at its path (`icons.dot.paths[0].fill: not a color of the format: "red" (use #rrggbb, rgb(), hsl(), transparent or none)`); the file stays valid and the app and the viewer still draw the name, but the MCP PNG does not paint it. Level 2: every **literal** name of an `icon` node exists in the set (`the icon "cloud" does not exist in the icon set (icons/set.json)`, at the path of the `name`); without a declared `icons` the literal is an error (`the icon "check" cannot be checked: the specialization does not declare icons`). Level 3: an `enum` field read by the `name` of an `icon` node with an `option` that is not in the set produces a warning (`the option "cloud" of the field "icon" is not in the icon set; the drawing falls back to the placeholder`), and the design check warns `unknown icon: <name>`.

## Version contract

`version` (integer ≥ 1) is the **package version**. Bumping a library's version is a decision that can break the projects that applied it; the contract says what is safe and what requires a declared migration. Two versions of the same package are compared by `diffSpecs(previous, new)` (in `src/model/specVersions.ts`, a pure function) and each difference is **additive** or **breaking**. Type, field, and option are identified by `id`, `key`, and text, never by position; the columns of a `table` count as fields of the type.

**Additive** (only adds; updating loses nothing):

- a new type, a new **optional** field (column included), a new `enum` option;
- a new **role** (`childRoles`) on a type that already had roles (`added-role`: existing annotations keep the role they had);
- a new `component`, `doc`, example, or font, or another component file for the type;
- changing the **design** (the component's template) without changing the fields.

**Breaking** (and only this): removing or renaming a **type**, a **field** (or column), or an **`enum` option**; making a field **required**, including a new field that is born required (existing values become incomplete); changing a field's `type`.

**Role breaks** (comparing the type by the same `id`; applies to every version that has roles, from 11 on):

- `removed-role`: a `childRoles` role that is gone, including a type that loses all of them. Annotations store the role's `id` in `parentRole`, and that `id` ceases to exist.
- `roles-required`: a type that had no `childRoles` and now has them. The children that were already linked are left without a role, and now the owner asks for one.

A v11 that removes a role is rejected until it moves up to `formatVersion` 12 with the step that covers it. **Renamed owner:** when the type was renamed (`rename-type`), the roles are **not** compared between the old and the new type; a role that annotations use and that does not exist in the new type becomes `unknown-role` when migrating, and the author can declare `rename-role` with the new `id`, **after** the `rename-type`.

`formatVersion` 29 is 28 plus the `design` section at the root and `topics` on a library document (see "Design rules"): neither takes part in the comparison, so adding, changing or removing them never requires a migration.

`formatVersion` 30 is 29 plus `usage` on an annotation type (see "When to use the type"): it does not take part in the comparison, so adding, changing or removing it never requires a migration.

`formatVersion` 31 is 30 plus the `color` and `icon` field types, `appearance` on a field and `styles` on an annotation type (see "Appearance fields" and "Example styles"): `appearance` and `styles` do not take part in the comparison, so adding, changing or removing them never requires a migration. Changing a field to or from `color` or `icon` is a **field type change**, breaking like any other, covered by a `fill-field` step (or by `remove-field` plus `add-field`); a `map-values` step covers an `enum` that became a `color` (41), and from 42 an `enum` of icon names that becomes an `icon` needs no step at all (see 42 below).

`formatVersion` 35 is 34 plus the **object field** (see "Value types"): an inner field of an `object` takes part in the comparison like any field, at its dotted path (`variant.category`, `items.price.amount`), and a migration step reaches it by that same path (see "Migration paths" below). A field that turns into an `object`, or an `object` that turns into anything else, is a type change like any other (`field-type`, a break, covered by `fill-field`, or by `remove-field` plus `add-field`); a removed inner field is a `removed-field` named by its path, and the loss report of an update names the value by that path (and by the `rowId` inside a table).

`formatVersion` 36 is 34 plus `arrows` on an annotation type (see "Arrow look"; the keys of 40 included): it does not take part in the comparison, so adding, changing or removing it never requires a migration.

`formatVersion` 38 is 37 plus the **free section of the component page** (see "The free section of the component page (`notes`, `formatVersion` 38)"): `notes` on a type, the `notes` section id and `catalogPage.notesTitle` do not take part in the comparison, so adding, changing or removing them never requires a migration.

`formatVersion` 41 is 40 plus the field resources of stage #5100: `placeholder`, `swatches`, `$any` and `$style` do not take part in the comparison, so adding, changing or removing them never requires a migration. The one change to the contract is that a field that becomes a `color` (`field-type`, a break) is now also covered by a `map-values` step on that field: the field of the step is a `color` and every target is a `#RRGGBB` (`spec.notAColor` otherwise); only an `enum` that became a `color` is covered, and the step is refused below 41 (`map-values` needs an `enum` field there). The step rewrites the value in annotations and in the project's style values, and an old value that is not in `values` stays stored and becomes a pending item (`unknown-option`), as for an `enum`.

`formatVersion` 42 is 41 plus `values` on an `icon` field and `code.<platform>.rows` (stage #5128): `sources[].values`, `code.<platform>.values` and `code.<platform>.rows` do not take part in the comparison. The one change to the contract is the **lossless `enum` → `icon` change**: a field or `table` column that goes from `enum` to `icon` is the additive change `enum-to-icon` (not the breaking `field-type`) when the new version's `formatVersion` is at least 42 and every option of the old `enum` is a valid icon name (`check`, `<pack>:<name>`). No migration step is needed: the stored values stay as they are and an empty one stays empty (a `fill-field` the author writes anyway still runs as before), and the old `code.values` and `sources[].values` keyed by those options stay valid. At level 2 of `validate_library`, each old option outside the new icon set is a warning (`library.iconEnumOptionMissing`, at the field's `type`). Below 42, or with an option that is not an icon name, the change stays `field-type` (breaking).

`formatVersion` 43 is 42 plus the generic format resources (delivery #5319): `null` translations in `code.<platform>.values`, `{hex}` in `formats` and the one-argument-per-parameter rule do not take part in the comparison. The one change to the contract is that a field or `table` column that goes from `string`, or from an `enum` with an option that is not an icon name, to `icon` is covered by a `map-values` step (the targets are icon names): the breaking `field-type` change is then migrated with no loss, and a stored value that no key maps stays as it is (it is reported as `invalid-value`, never as a loss). Below 43 such a step is `only allowed with formatVersion 43`, at the step's `field`.

`formatVersion` 39 is 38 plus the `person` field type and `mentions` (see "Value types" and "Mentions"): `mentions` does not take part in the comparison; a new optional `person` field is an additive change (`added-field`), and a field that becomes `person` from another type, or changes `multiple`, is a breaking `field-type` change, covered only by a `fill-field` step (the value changes shape and no step converts it).

`formatVersion` 34 is 33 plus the **nested table** (see "Value types"): a nested `table` column takes part in the comparison like any column, at its own path. A migration step reaches a nested column by its **dotted path** (`variations.options.state`; see "Migration paths" below).

`formatVersion` 33 is 32 plus the **component page layout** (see "The component page in the Catalog"): `catalogPage` at the root does not take part in the comparison, so adding, changing or removing it never requires a migration.

`formatVersion` 32 is 31 plus the **screen patterns** (see "Screen patterns"): `patterns` at the root does not take part in the comparison, so adding, changing or removing an entry never requires a migration.

**Outside the contract**, on purpose: `inlineFormats` at the root (`formatVersion` 40; they say how a marked-up text is drawn, not something a project depends on), `arrows` on a type (`formatVersion` 36, and its `start`, `color` and `variants` and the arrow-only types of 40; it says how the arrows that touch the type's markings are drawn, not something a project depends on), `catalogPage` at the root (`formatVersion` 33; it says how the Catalog page lays out a type, not something a project depends on), `patterns` at the root (`formatVersion` 32; they list the screens a library offers, not something a project depends on), `appearance` on a field and `styles` on a type (`formatVersion` 31; they say how the type is styled, not something a project depends on), `usage` on a type (`formatVersion` 30; it says when to use the type, it is not something a project depends on), `design` at the root and `topics` on a document (`formatVersion` 29; the design guidance is advice for whoever builds a screen, not something a project depends on), `completion` (`formatVersion` 28), `touchTarget.spacing` (`formatVersion` 27, like the rest of `accessibility`), `except` in a slot's `accepts` clause (`formatVersion` 26), `fieldGroups` on the type, `group` and `visibleWhen` on a field (`formatVersion` 26; they change only what the Details panel shows, so `diffSpecs` sees nothing), `decorative` on the type (`formatVersion` 25), `tokens` (`formatVersion` 15 and, from 23, the axes, aliases, composites and metadata) and the `{ "$tokens": "<group>" }` items of `suggestions` (`formatVersion` 23), `accessibility.variants` (`formatVersion` 21), `containerClasses`, `classes` on a ready-made size and `appliesIn` (`formatVersion` 21), `fileFormats` (`formatVersion` 20, the plugins and their examples), `accessibility` (`formatVersion` 18, at the root and on the type), `slots` of the type and `code.<platform>.slots` (`formatVersion` 17), `calls`, `formats`, and the paths and positionals in `params` (`formatVersion` 16), and the sheet keys `fieldModels`, `signature` and `ignore` (16 to 44, never read), layers, `labelField`, `allowedChildren` (including the `{ layer, groups }` clause and, in 13, the children of the layer itself), `requiresOwner`, `description`, `tags`, `code`, `platforms`, `containers`, `sources`, `suggestions`, `linkedRef`, `notices`, `codeOnly` (`formatVersion` 24), `accepts.annotations`, `groups` (of the layer and of the type), the `name` and `description` of a role, the order of `childRoles`, `childRolesLabel` and `docRepos`, switching the `doc` between text and object, and removing a `component`, a `doc`, an example, or a font. None of this produces a difference. A rename is indistinguishable from remove + add; whoever renames **declares** it in a `rename-*` step, and that is what sets it apart from a removal.

### `migrations`

Every break needs an entry in `migrations` at the root of the new version. Each entry links two versions of the package and carries **declarative steps**:

```json
{
  "migrations": [
    {
      "from": 1,
      "to": 2,
      "steps": [
        { "op": "rename-field", "type": "button", "from": "texto", "to": "label" },
        {
          "op": "map-values",
          "type": "button",
          "field": "variant",
          "values": { "primary": "filled" }
        },
        { "op": "fill-field", "type": "button", "field": "size", "default": "md" },
        { "op": "rename-type", "from": "chip", "to": "tag" },
        { "op": "remove-field", "type": "tag", "field": "legacy" },
        { "op": "remove-type", "type": "badge", "mode": "convert" }
      ]
    }
  ]
}
```

`from` is an integer ≥ 1; `to` is greater than `from` and does not exceed `version`; `steps` is not empty; no `from` repeats. The seventeen steps and the break each one covers (`rename-role`, `remove-role` and `set-role`, for roles, are from `formatVersion` 12; `copy-field`, from 19; `add-field`, from 24; `custom-columns` and `section-rows`, from 41; `field-to-marking`, from 46; `rows-to-children`, `fields-to-children` and `fields-to-anchor`, from 47):

| Step (`op`)          | Keys                                                                      | Covers the break                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rename-type`        | `from`, `to`                                                              | removed type (`from` is the type that left; `to` exists in the new version).                                                                                                                                                                                                                                                                                           |
| `remove-type`        | `type`, `mode`                                                            | removed type. `mode` (`convert` or `delete`) says the destination of the type's annotations.                                                                                                                                                                                                                                                                           |
| `rename-field`       | `type`, `from`, `to`                                                      | removed field (`from` is the one that left; `to` exists in the type).                                                                                                                                                                                                                                                                                                  |
| `remove-field`       | `type`, `field`                                                           | removed field (the type still exists).                                                                                                                                                                                                                                                                                                                                 |
| `map-values`         | `type`, `field`, `values`                                                 | removed `enum` option: each key of `values` is an old option and the target is a current `option`; from 41 also an `enum` that became a `color`: the targets are `#RRGGBB`; from 43 also a `string` or an `enum` that became an `icon`: the targets are icon names (`check`, `<pack>:<name>`); a target that is not one is `spec.mapValuesNotIcon` at `values.<from>`. |
| `fill-field`         | `type`, `field`, `default`                                                | field that became required, new required field, **or** changed `type`: the `default` (text or number, valid for the field's type) goes in its place; with a changed `type` the old values are discarded.                                                                                                                                                               |
| `rename-role`        | `type`, `from`, `to`                                                      | `removed-role`: renamed role (`type` is the **owner** type; `from` is the role that left; `to` exists in the type). If `to` already existed in the previous version, the two roles **merge**.                                                                                                                                                                          |
| `remove-role`        | `type`, `role`, `mode`                                                    | `removed-role`: removed role (the type may even have no `childRoles` left). `mode` (`clear` or `unlink`) says the destination of the children that used the role.                                                                                                                                                                                                      |
| `set-role`           | `type`, `role`, `childType?`                                              | `roles-required`: type that started having `childRoles`. Gives the role `role` to the owner's children **without a role** (only to those of type `childType`, when present).                                                                                                                                                                                           |
| `copy-field`         | `type`, `from`, `to`, `when?`                                             | none: it covers no break (`missingMigrations` and `migrationFor` ignore it). It copies `from` into `to` on the annotations of `type` (only those that match `when`), for an additive update that splits a field.                                                                                                                                                       |
| `add-field`          | `type`, `field`                                                           | none: it covers no break and moves no value. It says that `field` (a key or a table path such as `table.column`) exists again in this version after an earlier `remove-field` of it, so each version is checked with its own fields.                                                                                                                                   |
| `custom-columns`     | `type`, `field`, `columns`                                                | `removed-field` of each listed column (`field.column`): the table is now `customColumns`, and the data of those columns moves to the annotation's own columns (v41).                                                                                                                                                                                                   |
| `field-to-marking`   | `type`, `field`, `property`, `values?`                                    | `removed-field` of `field`: its value moves to the marking's own `property` (v46; `weightFill` from v47).                                                                                                                                                                                                                                                              |
| `rows-to-children`   | `type`, `field`, `slot`, `childType`, `columns`, `parentFields?`, `when?` | `removed-field` of the table `field` and of each `parentFields` key: each row becomes a child marking of `childType` in the parent's `slot` (v47).                                                                                                                                                                                                                     |
| `fields-to-children` | `type`, `slot`, `childType`, `groups`                                     | `removed-field` of every field in `groups`: each group with a filled field becomes a child marking of `childType` (v47).                                                                                                                                                                                                                                               |
| `fields-to-anchor`   | `type`, `childType`, `fields`, `anchor`, `when?`                          | `removed-field` of each key of `fields`: a new marking of `childType` takes the source's place and the fields, and the source is anchored to it (v47).                                                                                                                                                                                                                 |
| `section-rows`       | `type`, `field`, `column`, `prefix`                                       | none: it covers no break. The rows whose `column` cell starts with `prefix` and have no other cell become section rows (v41).                                                                                                                                                                                                                                          |

- **`copy-field` (v19).** `{ "op": "copy-field", "type": "chip", "from": "leadingIcon", "to": "avatarIcon", "when": { "variant": "avatar" } }` copies `from` into `to` on the annotations of `type` and leaves `from` with its value. Typical case: a library update splits one field into two (the avatar variant of a chip moves its icon to a new field, while the old field still draws in the default variant); a `rename-field` would take the value away from the old field and a `fill-field` only writes a constant. It follows the rule of `set-role` and `fill-field`: it **fills in and never overwrites**, and it never produces a loss (see "Migration execution").
  - **`from` and `to`:** both top-level fields, or both columns of the **same** table (same path up to the last dot, at any level: `variations.options.a` to `variations.options.b`; the copy goes row by row, in each row of that table). `to` exists in the type in this version. `from` may not exist in this version, so the author can copy and then declare a `remove-field` for it. Any other combination (a field and a column, columns of different tables, a `table` field on either side, `from` equal to `to`) is an error at the step's `to` (or `from`, for a `table` field).
  - **`when`** (optional): an object with one or more keys, and **all** of them must match. Each key is the `key` of a **top-level** field of the type (never `table.column`, also when the step copies a column); each value is text, a number, or a non-empty list of them (any one matches). It compares with the annotation's value at that point of the chain: text exactly, a number by value, an `enum` by the option's text; an empty or missing value never matches. Operators other than equality do not exist. A `table`, `object` or `ref` field cannot be tested. In an `enum` field, each value is one of its `options`.
  - **Contract:** `copy-field` covers **no break**: `missingMigrations` and `migrationFor` do not change. An entry may carry only `copy-field` steps for an additive update (the new field is optional); the impact stays additive, and the dialog lists the steps.
  - **Level 2 (comparison with the previous version):** a `from` that was not a field (or column) of the type in the previous version is the warning `the field "<key>" of the type "<type>" did not exist in version <n>`, as in `rename-field`.
- **`add-field` (v24).** `{ "op": "add-field", "type": "brand-badge", "field": "tint" }` says that `field` exists in `type` at the `to` of its entry. A field cannot be removed and come back inside the same file without it: with `1 → 2` `remove-field tint` and `2 → 3` `add-field tint`, version 3 has `tint` again, but the `tint` of version 1 meant something else, and a project that jumps from 1 to 3 must not keep those values. The step moves no value and covers no break (`missingMigrations` and `migrationFor` ignore it); the `remove-field` of the earlier entry is what clears the old values, so that step (or a `rename-field` from the field) also covers the `field-type`, `field-required` and `removed-option` breaks of the field that comes back.
  - **Each version has its own fields.** The checker rebuilds the types of every version of the chain from the file, going backwards: the types of version `to` are those of the entry that starts at `to`, undone from the types after it (`remove-field` puts the field back, `add-field` takes it out). A `remove-field` of `tint` in `1 → 2` is valid while a later `add-field` of `tint` brings it back in `2 → 3`; without the `add-field` the same file is the error `the field "tint" still exists in the type`. A chain that stops early, a broken chain or a `to` beyond the `version` use the types of the file, as before.
  - **Order.** A `remove-field` of `X` followed by an `add-field` of `X` in the **same** entry is valid (read as "cleared and added again"); an `add-field` placed **before** the `remove-field` does not excuse it.
  - **`type` and `field`:** `type` is a type of this version and `field` is a field of it or a `table.column` (a column of a `table` also stores data); `add-field` of a field that is not in the type at that point is an error at the step's `field`.
  - **Level 2 (comparison with the previous version):** an `add-field` of a field (or column) that the previous version already had, with no earlier `remove-field` of it in the same entry, is the warning `library.fieldAlreadyInVersion`, at `migrations[i].steps[j].field`: nothing came back, so the step says nothing.
- **`field-to-marking` (v45, stage #5491, A6).** `{ "op": "field-to-marking", "type": "chip", "field": "weight", "property": "weight" }` writes, for each annotation of `type` that has a value in `field`, that value to the annotation's **marking** `property` (`weight` and `span` from a number, `align` and `justify` from an `enum` option through `values`, e.g. `{ "top": "start", "middle": "center" }`, and, from `formatVersion` 47, `weightFill` from a `boolean` value as it is or from an `enum` option through `values` with the targets `"true"` and `"false"`) and takes it off the annotation. It **fills in and never overwrites**: a marking that already has the key keeps it, and the value is then a `removed-field` loss when it differs. It covers the `removed-field` break of `field`, as `remove-field` does, and runs in `runLibraryMigrations`.
- **`rows-to-children` (v49, delivery #5493, A1).** `{ "op": "rows-to-children", "type": "navigation-bar", "field": "items", "slot": "items", "childType": "navigation-bar-item", "columns": { "label": "label", "icon": "icon" }, "parentFields": { "alwaysShowLabel": "alwaysShowLabel" } }` creates, for each annotation of `type` whose marking draws a component (and that matches `when`, the `copy-field` syntax, on the parent's top-level fields) and whose table `field` has rows, one **child marking** per data row, in row order and after the slot's existing children: a new marking whose parent is the annotation's marking, with the step's `slot` (not stored when the type declares only one slot), the parent's space and page, a provisional rectangle inside the parent's (the layout places it) and `needsReview` false, and an annotation of `childType` in the project layer that holds that type, with the row's cells under the keys `columns` maps and each `parentFields` value of the parent copied in. The table and the `parentFields` leave the parent. A non-empty cell of a column that is not in `columns` is a `removed-field` loss with the row's `_id`, a `ref` to a row is rewritten to the new annotation, and section rows make no child. The type styles lose the consumed keys (a loss when non-empty). The report gains `markings` (the markings created). It covers the `removed-field` break of the table and of each `parentFields` key, and runs in `runLibraryMigrations` (the store and the MCP batch then lay the new markings out). In the three steps, a linked field that the parent stores empty and takes from a type style counts with the style's value (in `when`, the groups and the copied or moved fields), and the ids of the new markings come from the parent annotation, the step and the row or group, so the same upgrade of the same project (a restore of an older commit raises it again) gives the same ids.
- **`fields-to-children` (v49).** `{ "op": "fields-to-children", "type": "top-app-bar", "slot": "actions", "childType": "icon-button", "groups": [ { "actionIcon1": "icon", "actionIcon1Description": "contentDescription" }, { "actionIcon2": "icon", "actionIcon2Description": "contentDescription" } ] }` makes, for each annotation of `type`, one child marking per group with at least one non-empty field, in group order and in the same way as `rows-to-children`, and takes those fields off the parent. It covers the `removed-field` break of every field in `groups`.
- **`fields-to-anchor` (v49).** `{ "op": "fields-to-anchor", "type": "dropdown-menu", "childType": "text-field", "fields": { "label": "label" }, "anchor": { "side": "bottom", "align": "start" } }` creates, for each matching annotation, a marking of `childType` that takes the source marking's parent, slot and place among its siblings, with the listed fields moved to it; the source marking leaves its parent (loose in its space, like a popup at window level) and is anchored to the new one with `anchor`. It covers the `removed-field` break of each key of `fields`.
- **Common to the three (v49).** Checked at their path: `type` and `childType` exist in this version and `childType` draws a component; the consumed fields no longer exist in `type`; `slot` is a slot of `type` that accepts `childType` (when the type declares its slots); each target is a top-level field of `childType`; `when` names top-level fields: of this version, consumed by the step itself, or deleted by a later `remove-field` of the same entry. Order inside one entry: the steps that create markings first (they read the old keys), then the renames, `map-values`, `remove-field` and `fill-field`.
  - **Checks (level 1).** Only from `formatVersion` 46 (`only allowed with formatVersion 46`, at `op`). `type` is a type of this version and `field` no longer exists in it. `property` is one of `weight`, `align`, `justify`, `span` or (from 47: `only allowed with formatVersion 47`, at `property`) `weightFill`; `values` only on `align`, `justify` and `weightFill`, and each target is `start`, `center`, `end` or `stretch` (for `weightFill`: `true` or `false`; an error at `values.<from>`).
- **`custom-columns` and `section-rows` (v41, stage #5100).** A library version that turns a `table` field into a `customColumns` one (and, with `sections: true`, lets it hold section rows) says what happens to the data of the old columns:

```json
{
  "from": 11,
  "to": 12,
  "steps": [
    {
      "op": "custom-columns",
      "type": "note",
      "field": "rows",
      "columns": ["type", { "key": "required", "type": "boolean", "true": "yes" }]
    },
    {
      "op": "section-rows",
      "type": "note",
      "field": "rows",
      "column": "key",
      "prefix": "## "
    }
  ]
}
```

- **`custom-columns`.** `columns` lists one or more columns that the previous version's table had and this version's no longer has; each item is the column's `key`, or `{ "key", "type": "boolean", "true": "<text>" }`. Each annotation and each style of `type` whose rows have a value in a listed column gets `columns[field]`: the table's new declared columns, then the listed columns that have data, **in the step's order**. The cells keep their key as the column's id and nothing is lost: the column is named by the old column's `label` (else its `key`) and is `number` for an old `number` column, `string` for any other (an `enum` becomes text); a boolean item is a boolean column, where a cell equal to `true`'s text becomes `true`, any other filled cell `false` and an empty cell is dropped. An annotation with no data in the listed columns gets no entry (it follows the style, else the declared columns). The step **covers the `removed-field` break of each column it lists** (`field.column`), so the library validator and `missingMigrations` accept the removal; it covers nothing else.
- **`section-rows`.** The row whose `column` cell starts with `prefix` and whose other cells are all empty becomes a section row `{ "_id", "_section": "<the rest, trimmed>" }`; a row with another cell filled, or with nothing after the prefix, stays a data row, so nothing is lost. It rewrites style rows too and covers no break.
- **Checks (level 1).** Both steps are only allowed from `formatVersion` 41 (`only allowed with formatVersion 41`, at `op`). `field` is a **top-level** `table` of this version: with `customColumns: true` for `custom-columns` (`spec.migrationNotCustomColumns`), with `sections: true` for `section-rows` (`spec.migrationNotSections`; `spec.migrationFieldTopLevel` for a dotted path). No listed column exists in the new table (the old side), and none is listed twice (`spec.migrationColumnRepeated`); the `column` of `section-rows` is a column of the new table. `columns` is not empty and `prefix` is not empty. Both report their counts like the other steps: `annotations` is the number of annotations and styles that changed and `values` the boolean cells (`custom-columns`) or the rows (`section-rows`) that were rewritten; neither causes a loss.

- **Roles (v12).** In the three role steps, `type` is the type of the **owner** (the one with `childRoles`), identified by the `id` it has **at that point of the chain**: after a `rename-type` of the owner, the new id. `rename-role` and `set-role` only fill in or swap the role and never remove a child; `set-role` **fills in and never overwrites** (a child that already has a role stays as it is). The `childType` of `set-role` can be an old id when the step comes **before** the child's `rename-type`. Coverage: a `removed-role` of a role `r` of type `T` is covered by `rename-role` with `type: T, from: r` or by `remove-role` with `type: T, role: r`; `roles-required` of `T` is covered by any `set-role` with `type: T` (the children that no step reaches are left with the `missing-role` pending item). A v11 specialization only declares these steps after moving up to 12.
- The field key of a step (`field`, `from`, `to`) is the field's `key` **or** a dotted path through tables and objects (`table.column`, `table.sub.column`, `variant.category`, `items.price.amount`, up to 4 levels counting tables and objects together; see "Migration paths"): the column of a `table` and the inner field of an `object` also store data, so changing one (removing it, changing its `type`, making it required) is a break and is covered by the same step.
- The file is checked on its own (validator level 1): the **new side** of the step exists in the version (`rename-type.to` is a type here; the `to`/`field` field exists in the type (in `copy-field`, `to` exists and `from` may not, and the keys of `when` are fields of the type); the `map-values` targets are in the `options` of an `enum` field; the `default` of `fill-field` is valid for the field) and the **old side** no longer exists (`rename-type.from` and `remove-type.type` are not types of this version; `rename-field.from` and `remove-field.field` are not fields of the type). That the old side existed in the previous version is checked when two versions are compared. In the role steps: `rename-role.type` is a type of this version **with** `childRoles`, `to` is a role of it and `from` is not; `remove-role.type` is a type of this version (it may no longer have `childRoles`), `role` is not a role of it, and `mode` is `clear` or `unlink`; `set-role.type` has `childRoles`, `role` is a role of it, and `childType`, when present, only has its id format checked (a type that does not exist is a no-op). In the comparison (level 2) a `rename-role.from` or `remove-role.role` that was not a role of the type in the previous version (considering the owner's `rename-type`) is a **warning**.
- The **chain** is the route from the version the project applied up to the new `version` (`migrationRoute`; `migrationChain` is its entries). At each version the entry that starts there is taken; **a version with no entry is skipped** (stage #4555): the walk goes on to the entry with the smallest `from` past it, or to the new `version` when none is left, and each skipped run (`{ from, to }`) is reported as `skipped`. An entry that starts before the version the walk is at (one that straddles the applied version) is never taken, and with a repeated `from` the first wins. There is no route (every break is left without coverage) only when the applied version is past the new one, or a taken entry does not advance or goes past the new `version`. `missingMigrations(previous, new)` returns the breaks of `diffSpecs(previous, new)` that no step of the route covers, and it is the proof for the skipped versions: the library's earlier versions are not available, so what they changed is checked against the **applied copy**. A break they brought that no later step covers is refused (`spec-missing-migrations`); one that a later step covers is accepted. There is no opt-in key and no `formatVersion` for this rule: it holds for every library, and for `updateSpecialization`, the update impact, `runLibraryMigrations`, the library validator's level 2 (with `previous`) and the restore proposal's raise. An empty list means the contract is fulfilled, and `migrationFor` says which step covers a break. The validator's per-version field rebuild (level 1) and the `migrationReferences` warnings are unchanged.
- The library validator (level 2) uses the contract when it receives the previous version: each break without a step becomes an **error**, and so does a `version` that did not grow.

### Migration execution

When **updating** an applied library (`updateSpecialization`, in the app and in the MCP), the app runs the `from → to` chain over the project's annotations (`runLibraryMigrations`, in `src/model/libraryMigrations.ts`, pure and without browser APIs) and only then swaps the applied copy, the layers, and the version. It is all a single operation: in the app, **Undo** gives back the `specs/<id>/` folder and the data together.

- **Chaining.** The route starts at the version the project applied and takes the entries up to the new `version`, skipping each run of versions with no entry (see "The chain" above); the steps run in order, and each one operates on the result of the previous one (the type is what the annotation has **at that point**, after the earlier renames). Only the specialization's own annotations are touched. The steps after a gap run even without the applied copy (nothing is compared then). No route (the applied version is past the new one) or no entry after the applied version: nothing runs. A step that finds nothing is a no-op.
- **Loss × pending item.** **Loss** is a **non-empty** value that the step erased or overwrote: it appears highlighted in the dialog before updating. A **pending item** is data that the migration cannot fix and leaves as it is: after updating it shows up in **Incomplete**, without erasing anything.

| Step           | What it does to the data                                                                                                                                                                                                                                                                                                                                                                                           | Loss                                                                                      | Pending item                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `rename-type`  | Swaps the `typeId` of the type's annotations. The layer does **not** change.                                                                                                                                                                                                                                                                                                                                       | no                                                                                        | `layer-mismatch` if the new type's layer is another one                                                                   |
| `remove-type`  | `convert`: the annotation becomes **free** (the values become key-value pairs, the link stays). `delete`: deletes the annotation **and those linked to it** (also of other types and free ones).                                                                                                                                                                                                                   | only with `delete`: each deleted annotation                                               | `layer-mismatch` with `convert` (it stays in the layer)                                                                   |
| `rename-field` | Moves the value from `from` to `to`; on a top-level field it also rewrites the references (`ref`) in the whole project that point to the field or to a row of its table. Between different shapes (field × column, or different tables) there is no way to move: the value of `from` is erased.                                                                                                                    | `to` already had a value (overwritten) or the shape does not allow moving                 | no                                                                                                                        |
| `remove-field` | Erases the key from `values` (or the column, in each row). An empty value does not count as a loss.                                                                                                                                                                                                                                                                                                                | non-empty value                                                                           | no                                                                                                                        |
| `map-values`   | Swaps the old `enum` value for the target in `values`.                                                                                                                                                                                                                                                                                                                                                             | no                                                                                        | `unknown-option` for a value that is neither in `values` nor in the current options                                       |
| `fill-field`   | An **empty or missing** value gets the `default`, except on a linked field the annotation's style sets (it follows the style). A value that is **worth nothing** in the field's type (`invalid-value`, like text in a field that became a number) is swapped for the `default`. The field's type is the one of the version the project goes to, also when a later step of the chain renames the field or its type. | only the value swapped because of `invalid-value`                                         | `unknown-option` (value outside the options) stays as it is                                                               |
| `rename-role`  | Swaps the `parentRole` of the owner's children that used the role `from` for `to`. If `to` already existed in the previous version, the two roles merge.                                                                                                                                                                                                                                                           | no                                                                                        | no                                                                                                                        |
| `remove-role`  | `clear`: the child stays linked to the owner and is left without a role (`parentRole: null`). `unlink`: the child is unlinked (`parentAnnotationId: null` and `parentRole: null`) and keeps existing.                                                                                                                                                                                                              | `clear`: `cleared-role` (the role that was in the value). `unlink`: `unlinked` (the link) | `clear`: `missing-role` if the owner still has roles. `unlink`: `missing-owner` when the child's type has `requiresOwner` |
| `set-role`     | Gives the role `role` to the owner's children that **have no role**; with `childType`, only to those of that type. Fills in and never overwrites.                                                                                                                                                                                                                                                                  | no (never produces a loss)                                                                | no                                                                                                                        |

The field key of a step is the `key` or a dotted path through tables and objects (`table.column`, `table.sub.column`, `variant.category`, `items.price.amount`, up to 4 levels counting tables and objects together); the step applies to the field wherever the path leads: to each row of a table on the way, and to the object's own value in place.

**Migration paths (`formatVersion` 34 and 35).** A path has the top-level field first, then one `table` or `object` per extra level, then the field the step changes: `variations` (a field), `variations.name` (a column of level 1), `variations.options.state` (a column of the nested table `options`, level 2), `variant.category` (an inner field of the object `variant`), `items.price.amount` (an inner field of the `price` object column of a table) or `filters.chips.label` (a column of a table inside an object), and so on up to the 4-level cap (at most 5 parts). The step walks what is stored, level by level: a list is a table (the step applies to each of its rows, the `_id` kept) and an object is entered as it is (an absent or `null` object has nothing to change). `rename-field` keeps the field in its own holder: `from` and `to` share the path up to the last dot (`variant.category` → `variant.group`; moving a field into another object or table is `spec.renameFieldAcross` when an object is on either path, and, between table columns, is accepted but moves nothing: the `from` values are dropped and reported as lost). `copy-field` needs both fields in the same row scope (no table on either path, or the same tables: `form.x` → `meta.z` copies, `form.x` → `rows.a` does not) and never takes a `table` or an `object` as `from` or `to` (`spec.copyFieldTable`, `spec.copyFieldObject`); `rename-field` of an `object` itself renames the whole value. The loss report names the value by its path and, inside a table, by the `rowId` of its innermost row (`variations.options.state`, row `r_…`; `items.price.tiers.from`, row of `tiers`). A path with more than 4 levels is the error `spec.fieldRefTooDeep` (`"<path>" is deeper than 4 levels of tables and objects`), a part that is neither a `table` nor an `object` is `spec.notContainerOfType`, and a part that is not a column or inner field of the previous one is `spec.notColumnOfTable` or `spec.notFieldOfObject`. In the version contract an inner field is compared by its path like any other, so removing, retyping or requiring `variant.category` is a break covered by the same steps. `ref` cells of table rows keep the top-level field as their `key`, so renaming a column rewrites no reference; a `ref` to a tagged subfield (`{ annotationId, key: "form.fieldName" }`) is rewritten when a step renames the subfield, or the object that holds it (`form` → `contact` makes `contact.fieldName`), wherever the `ref` is stored.

**Role steps (v12).** The owner's **children** are the annotations whose `parentAnnotationId` points to an annotation of the specialization whose type, at that point of the chain, is the step's `type`; the child can be of any type, of another specialization, or free. Invariant: a non-null `parentRole` requires a non-null `parentAnnotationId`. In the per-step report, `annotations` counts the changed children and `unlinked` counts the unlinks.

**What is rejected.** With a v4 or v5 specialization and the applied copy available, `updateSpecialization` **rejects** a version with a break without a step that covers it (`spec-missing-migrations`, and in the app the **Update** button is disabled): nothing is changed. Versions 1 to 3 have no `migrations` and are **not rejected**: the update proceeds as it used to (values that stop being valid become pending items). Without the applied copy, nothing is compared.

**What the impact reports.** `specializationUpdateImpact` (in `src/model/specializations.ts`) returns `changes`, `breaking`, `missingMigrations`, `migrations`, and `comparable` and, with the simulated execution over the project, `additive` (no break: the data stays as it is), `refused` (break without a migration), `steps` (the per-step report: annotations, values, converted, deleted, references, and unlinked), `losses` (each value, annotation, or link that the update erases: includes `cleared role` and `link removed`), and `pending` (what becomes a pending item). The update dialog shows this: "Additive update: the data stays as it is.", or **Migration steps** with the counts, the losses highlighted ("This update deletes N value(s) and M annotation(s).", with "and K link(s)" at the end when there is an undone link), and the pending items ("N pending item(s) remain"). After updating with pending items, the **Incomplete** window opens by itself.

### Examples

The excerpts are what changes in the specialization file (`version` and `migrations`); the rest of the file (layers, types, components) follows normal v4.

**(a) Additive evolution, v1 → v2.** A new component and a new optional field: no break, so **no** `migrations`. The project data stays as it is.

```json
{
  "formatVersion": 4,
  "id": "loja",
  "version": 2,
  "layers": [
    {
      "id": "telas",
      "annotationTypes": [
        {
          "id": "botao",
          "component": "components/botao.json",
          "fields": [
            { "key": "texto", "type": "string", "required": true },
            { "key": "nota", "type": "string", "required": false }
          ]
        },
        { "id": "cartao", "component": "components/cartao.json", "fields": [] }
      ]
    }
  ]
}
```

(`nota` and the `cartao` type are new in v2; `texto` already existed.)

**(b) Renaming a field, v2 → v3.** The `botao` field `texto` is now called `rotulo`. Without the step, v3 would be a rejected break.

```json
{
  "version": 3,
  "migrations": [
    {
      "from": 2,
      "to": 3,
      "steps": [
        { "op": "rename-field", "type": "botao", "from": "texto", "to": "rotulo" }
      ]
    }
  ]
}
```

On a `botao` annotation, the `values` changes like this (the other keys stay; a `ref` that pointed to `texto` now points to `rotulo`):

```json
{
  "antes": { "texto": "Sign up", "nota": "primary" },
  "depois": { "rotulo": "Sign up", "nota": "primary" }
}
```

**(c) Chain of two entries, applied to a project on v1.** v3 carries both entries (v1 → v2 and v2 → v3) and the update runs both in order:

```json
{
  "version": 3,
  "migrations": [
    {
      "from": 1,
      "to": 2,
      "steps": [{ "op": "rename-type", "from": "chip", "to": "etiqueta" }]
    },
    {
      "from": 2,
      "to": 3,
      "steps": [
        { "op": "fill-field", "type": "etiqueta", "field": "tamanho", "default": "md" },
        {
          "op": "map-values",
          "type": "etiqueta",
          "field": "estilo",
          "values": { "primary": "filled" }
        }
      ]
    }
  ]
}
```

Before (project on v1) and after (v3), for a `chip` annotation:

```json
{
  "antes": { "typeId": "chip", "values": { "estilo": "primary" } },
  "depois": { "typeId": "etiqueta", "values": { "estilo": "filled", "tamanho": "md" } }
}
```

An annotation with `"estilo": "outline"` (which is neither in `values` nor in the v3 options) keeps the value and becomes the `unknown-option` pending item, which opens in **Incomplete**. If the project were already on v2, only the second entry would run; if the v1 → v2 entry were missing, nothing would run and the update would be rejected.

**(d) Removing a type: `convert` and `delete`.** The `selo` type leaves in v2. Both forms cover the break; the difference is the destination of the annotations.

```json
{
  "version": 2,
  "migrations": [
    {
      "from": 1,
      "to": 2,
      "steps": [{ "op": "remove-type", "type": "selo", "mode": "convert" }]
    }
  ]
}
```

With `convert`, the `selo` annotation becomes **free**: `{ "texto": "New" }` becomes the pair `texto` = `New`. Nothing is lost (the dialog shows "1 converted"); the annotation stays in the layer it was in, and if the layer belongs to the specialization it goes into **Incomplete** (`layer-mismatch`).

```json
{
  "version": 2,
  "migrations": [
    {
      "from": 1,
      "to": 2,
      "steps": [{ "op": "remove-type", "type": "selo", "mode": "delete" }]
    }
  ]
}
```

With `delete`, the `selo` annotation is **deleted, and so are those linked to it**. That is a loss: before updating, the dialog warns, highlighted, "This update deletes 0 value(s) and 2 annotation(s)." (one per deleted annotation, with the list of which marking and which name), and **Undo** brings everything back.

**(e) Roles (`formatVersion` 12).** In v3 of the `loja` specialization, `button` renamed the role `tap` to `click` and no longer has the role `legado`, and `card`, which had no roles, now has the role `abrir`. Without the three steps, v3 would be rejected (`removed-role` and `roles-required`). This is a complete file, because `formatVersion` 12 is the one that accepts the steps:

```json
{
  "format": "mapping-spec",
  "formatVersion": 12,
  "id": "loja",
  "name": "Store",
  "version": 3,
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "allowedChildren": [{ "layer": "eventos" }],
          "childRoles": [
            { "id": "click", "name": "Click" },
            { "id": "hold", "name": "Hold" }
          ],
          "fields": []
        },
        {
          "id": "card",
          "name": "Card",
          "allowedChildren": [{ "layer": "eventos" }],
          "childRoles": [{ "id": "abrir", "name": "Open" }],
          "fields": []
        }
      ]
    },
    {
      "id": "eventos",
      "name": "Events",
      "color": "#43A047",
      "annotationTypes": [
        { "id": "navigate", "name": "Navigate", "requiresOwner": true, "fields": [] }
      ]
    }
  ],
  "migrations": [
    {
      "from": 2,
      "to": 3,
      "steps": [
        { "op": "rename-role", "type": "button", "from": "tap", "to": "click" },
        { "op": "remove-role", "type": "button", "role": "legado", "mode": "clear" },
        { "op": "set-role", "type": "card", "role": "abrir", "childType": "navigate" }
      ]
    }
  ]
}
```

On a project on v2, the update changes only the children's link (`parentRole`), never the child itself:

```json
{
  "antes": [
    { "typeId": "navigate", "parentAnnotationId": "<button>", "parentRole": "tap" },
    { "typeId": "navigate", "parentAnnotationId": "<button>", "parentRole": "legado" },
    { "typeId": "navigate", "parentAnnotationId": "<card>", "parentRole": null }
  ],
  "depois": [
    { "typeId": "navigate", "parentAnnotationId": "<button>", "parentRole": "click" },
    { "typeId": "navigate", "parentAnnotationId": "<button>", "parentRole": null },
    { "typeId": "navigate", "parentAnnotationId": "<card>", "parentRole": "abrir" }
  ]
}
```

- `rename-role` swaps `tap` for `click` with no loss or pending item. If `click` already existed in v2, the children of both roles would end up occupying the same one: that is how two roles **merge**.
- `remove-role` with `clear` keeps the child linked and erases the role: that is a **loss** (`cleared-role`, the `legado` that was in the value, shown highlighted in the dialog) and, since `button` still has roles, the child ends up in **Incomplete** (`missing-role`) until the person chooses one. With `unlink`, the child would be unlinked from `button` (loss `unlinked`) and, since `navigate` has `requiresOwner`, it would be left pending an owner (`missing-owner`).
- `set-role` gives `abrir` only to the `navigate` children of `card` that **had no role**; a child that already had a role stays as it is, and the step never produces a loss. The `childType` can be the child's **old** id when the step comes before its `rename-type`: giving the role **before** the rename is what preserves the information of a type that is going to be renamed.

## Library validation

`validateLibrary` (in `src/model/library.ts`) validates a package that has **already been read**: it receives the list of files (`{ path, text? }` for `.json` and `.md`, `{ path, binary: true }` for a present font), the path of the specialization (without it, it looks for the single file with `"format": "mapping-spec"`), optionally the previous version (`previous`, which turns on the version contract), and how far to go (`level`, default 3). It is pure: it reads neither disk nor network.

**An error prevents use, a warning allows use.** Each problem is `{ file, path, message, severity }` (`severity` is `error` or `warning`; `file` is the problem's file and `path` the path inside it, both can be empty):

```json
{
  "file": "sdui-backend.spec.json",
  "path": "layers[0].annotationTypes[2].component",
  "message": "file not found: components/sdui-fab.json",
  "severity": "error"
}
```

The report carries `ok` (no errors at all), `issues` (all of them, in level order), `errors`, `warnings`, the `spec` read, and a `summary` (level reached and counts of types, components, documents, examples, and fonts). The levels run in order and each one only runs if the previous one left what it needs: without a readable specialization there is no level 2; an invalid component does not prevent the others from going through levels 2 and 3.

1. **Each file in isolation, strict.** The specialization (`parseSpec`; the warnings from `specWarnings`), each cited component (`parseComponent`, with the path inside the file), each document (an empty `.md` warns), and the icons file (`parseIconsFile`; its warnings, such as `iconsFile.colorUnknown`, come out here at the icons file's path; a component's `component.colorUnknown` warning does too). A cited file that is not in the package is an **error** (`file not found`); a `.json` or `.md` in the package that nobody cites is a **warning** (`file not referenced by the specialization`). A component's package image (`image` node `src`, component format 4) is checked here too, at the node's path in the component file (errors): `file not found: <path>`, `image is not PNG, JPEG or WebP: <path>`, `image larger than 1 MB: <path>`, `image larger than 2048 px: <path> (<w>×<h>)` and, at the package, `the package images exceed 8 MB`; without bytes (a reader that only knows the file exists) only existence and extension are checked. An image file that no component cites does not count and does not warn.
2. **Coherence between files.** The `slot` declared in the type's `sources` exists in the component (error); every field the design uses exists in the type (**error**: the design cannot find the value); a `preview` field that the type does not have, a type field that the design does not use (unless it is `codeOnly`, `formatVersion` 24, which silences it: a field the `code` uses warns `the field "<key>" of the type "<id>" is used only by the code; draw it in <path>, or mark it codeOnly if it does not change the look` (`library.fieldOnlyInCode`: the drawing must show what a visual field changes), at every `formatVersion`, and a field neither drawn nor coded warns `the field "<key>" of the type "<id>" is not used by the drawing of the component <path>` (`library.fieldUnused`); the other warning is, for a `codeOnly` field that the design does use, `the field "<key>" of the type "<id>" is marked codeOnly but the drawing of the component <path> uses it`), and two types with the same component file are **warnings**; each `component` node of a component (format 4) names a type of the specialization with a component that has no slot and no `screen`, gives only fields of that type, gives every required field, an `enum` literal that is an option, a `{ "$field" }` of a table field for a `table` field and no `ref` field, and does not close a cycle (errors, at the node's path: `the type "<id>" does not exist in the specialization`, `the type "<id>" has no component`, `the component of the type "<id>" has a slot and cannot be drawn by a component node`, `the component of the type "<id>" draws in screen pixels and cannot be drawn by a component node`, `the type "<id>" has no field "<key>"`, `required field missing in values: <key>`, `"<value>" is not an option of the field "<key>"`, `the table field "<key>" only accepts { "$field": … } of a table field`, `the ref field "<key>" cannot be given in values` and `component cycle: a → b → a`; with an `id` by expression (instance swap) every candidate gets those errors, and the new ones are `the id of a component node must resolve to a known list of types: a literal, $field of an enum field, or $switch/$if with literal results`, `no type this node can draw has the field "<key>"` and `required field of "<id>" missing in values: <key>`; see `COMPONENT-FORMAT.md`, "`component`"); a `polyline` node (component format 4) reads its `field` as a `table` of the type (`library.polylineNotTable`: `the polyline draws the rows of "<key>", which is a <type> field of the type "<id>", not a table`, at `…field`) and its `x` and `y` as columns of that table or fields of the type (`library.repeatRowUnknownColumn`, at the key that reads it), like a `repeat`'s rows; the table field counts as used; a `$join` expression (component format 4) reads its `field` as a `table` of the type (`library.joinNotTable`: `the $join joins the rows of "<key>", which is a <type> field of the type "<id>", not a table`, at `…$join.field`) and its `template` as columns of that table or fields of the type (`library.repeatRowUnknownColumn`), and the table field counts as used, its columns not being undeclared fields; the component's root `inherit` (format 4) names only fields of its type that are not `table` or `ref` fields (errors, at `inherit.<key>` of the component file: `the type "<id>" has no field "<key>"` and `the field "<key>" is a table or ref field and cannot inherit`; `inherit` does not relax `required field missing in values: <key>`; see `COMPONENT-FORMAT.md`, "Provided values (`provide`, `$provided` and `inherit`, `formatVersion` 4)"); the external-system example files exist and are JSON (error when not); the `scrim` of the roots is a type of the specialization (error); the file of each font exists (**warning** when missing: the design uses the system font); and, with `previous`, the version contract (error for a break without a step and for a `version` that did not grow; warning for a step that cites something that did not exist in the previous version). A `drawingMode` pin (component `formatVersion` 4) is checked at `<node>.drawingMode.<axis>` of the component file, with three errors: `the axis "<axis>" is not declared in the specialization tokens` (a library with no `tokens` declares no axis), `the axis "<axis>" has no entry "<entry>"` (once for each candidate entry) and, on a `component` node, `the drawing mode of a component node must resolve to a known list of entries: a literal, $field of an enum field, or $switch/$if with literal results`.
3. **Design check.** Each component is instantiated with the `preview` values (or the fields' defaults) and with **each values example**, at the `size` (the `minSize` is not drawn): each engine notice becomes a package warning with `(aproximado)` at the end, because here the text is measured **approximately** (the real measurement is the browser's). A failure to draw is an error. Each external-system example (the type's, `system` + `file`, and each screen of `origins[].examples`) goes through the source declaration: an error in the result is an error, and unknown property and the source's other warnings are warnings. The list of notices is in [`COMPONENT-FORMAT.md`](COMPONENT-FORMAT.md), "Engine notices". An example's `$field` value or a `preview` value that is a package image path missing from the package gives the warning `package image not found: <path>`; the drawing shows the placeholder.

**Inline formats (level 2, `formatVersion` 40).** The `format` of a `markup` run item is a literal id the specialization declares in `inlineFormats`; one that is not declared is the error `unknown inline format: <id>`, at `<template path>.runs[i].format` of the component (through frames, `repeat` templates and `slot` fallbacks). The literal `icon` of a tag of a format (`inlineFormats[i].tags.<name>.icon.icon`) exists in the icon set, like an `icon` node's name: an unknown name is the same error as there (`the icon "<name>" does not exist in the icon set (<path>)`), at that path of the specialization; a `$field` icon is read at drawing time and not checked. Every load of the library (the app's catalog, `loadLibrary` and the MCP server) attaches the declared formats to each component, inner `component` nodes included, so a `markup` item draws its tags in the app, in `render_marking` and in the viewer.

**Malformed Catalog markdown blocks (level 1, `formatVersion` 38 and earlier alike).** Each package `.md` the specialization cites (a type's `doc`, a type's `notes`, a text `documents[i].doc`; a `{ repo, path }` document is not read) goes through `lintCatalogMarkdown` (`src/model/catalogMarkdownLint.ts`), a line scan that reads the kinds and limits of `src/model/catalogMarkdown.ts`, the reader of the Catalog page, so the two agree: a text that warns renders the fallback (a plain quote or a code block) and every block the reader accepts warns nothing. Each finding is a **warning at the `.md` file** (empty `path`), never an error, so `valid` stays true. The text starts with `line <n>:` (1-based, counted in the whole file, front matter included):

| Case                                                                   | Warning                                                                                     |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| front matter with no closing `---` within 40 lines                     | `the front matter is not closed with ---` (line 1)                                          |
| a front matter key other than `tags`, `status`, `updated`              | `unknown front matter key "<k>"; use tags, status or updated`                               |
| more than 12 tags, or a tag over 40 characters                         | `at most 12 tags of up to 40 characters`                                                    |
| a `status` or `updated` value over 40 characters                       | `at most 40 characters`                                                                     |
| `tags:` followed by YAML list lines (` - a`)                           | `a tags list is not read; write the tags as tags: [a, b] or tags: a, b`                     |
| a top-level quote whose first line is `[!X]` with an unknown kind      | `unknown callout "[!<X>]"; use NOTE, TIP, IMPORTANT, WARNING, CAUTION, DO or DONT`          |
| a known marker glued to the text, as `> [!WARNING]Do not`              | `put a space after "[!WARNING]"; without it the quote shows as plain text`                  |
| a `facts` line with 1 or more than 3 cells, or an empty label or value | `a facts line needs label \| value \| hint (the hint is optional); the block shows as code` |
| a `facts` block with more than 24 lines                                | `at most 24 facts; the block shows as code` (at the opening fence)                          |

A first line that starts with `---` but is not exactly `---` is no front matter and warns nothing, and the inside of a fenced block other than `facts` is skipped. A file gives at most 20 warnings; the 21st is `… and <k> more`. The distributed packages (`libraries/`, `examples/libraries/`) give none (`tests/examples/libraryMarkdownWarnings.test.ts`).

**Nested `repeat` (component `formatVersion` 4).** At level 2 a `repeat` inside a `repeat`'s `template` is checked at every level: its `field` must be a `table` column of an enclosing row (the innermost first) or a top-level `table` field (`library.repeatNotTable`, also for a `field` that exists nowhere), a key cited in a nested `template` must be a column of the innermost table, of an outer one or a field of the type (`library.repeatRowUnknownColumn`, naming the table path, such as `variations.options`), and a field read at any depth counts as used (`library.fieldUnused` applies to top-level fields only). A `component` node inside a `repeat` may feed a `table` field of the inner component from a `table` column of the current row. The `preview` rows (and the `examples[].values` rows) accept a list for a nested `table` column and are checked at every level, a warning for an unknown nested column naming the whole path (`variations[1].options[2].link`, 1-based like the `broken reference` warnings); at level 3 the drawing proof draws every level, and an image value (`library.imageValueMissing`) of a nested row names its full path.

**Object fields (`formatVersion` 35).** At level 2 a dotted `$field`, `$has`, `$eq` or `$switch` of a component (`variant.kind`) must name a path that exists in the type, an inner key of an `object` field at each step: a path that does not is a **warning** at the node's path naming it. An `object` field counts as used when any of its paths is read, so `library.fieldUnused` does not report one read only through `variant.label`. `preview` and `examples[].values` take the object (the tables inside have rows with no `_id`), checked at every level with the full path, and the drawing proof at level 3 draws the preview and the examples with their objects. A component with no dotted path gives exactly the errors and warnings it gave before.

**Icons by field (`formatVersion` 31).** At level 3 an `icon` field whose `default` is not in the library's icon set, and an `icon` value in an example style of a type that is not in the set, are **warnings** (same check as an `enum` option read by an `icon` node; `<pack>:<name>` is not checked here). A type without `icon` fields is never touched.

**Screen patterns (`formatVersion` 32).** At level 1 each `patterns[i].file` and `patterns[i].doc` must be in the package (`file not found: <path>`, at `patterns[i].file` or `patterns[i].doc`) and be read as text (`the file content was not read (expected the text)`); an empty `doc` is the warning `empty document`. The cited files are referenced. The pattern file is then read: level 1 checks its shape (`must be an object`, the missing `tree`, the keys of each node, the states list) and level 2 checks each node against the library's types, fields and slots, with the errors and the two warnings of "The pattern file". A library without `patterns` is untouched.

**File formats (`formatVersion` 20).** The MCP's `validate_library` goes on to run the plugins of `fileFormats`, in two steps that come after the three levels above (their problems are errors, at the path of the format):

- **Level 2 — the plugin loads and defines a function.** The plugin (a classic script) is loaded in the isolated executor; a plugin that throws on load, or that defines neither `generate` nor `parse`, is an error at `fileFormats[i]`.
- **Level 3 — the examples.** Each example runs on an **empty in-memory project** with the specialization applied. A format with both functions does a **round trip**: `parse(text, empty input)`, the operations (the allowed subset, checked like a plugin result) applied to the project, the projection of that project, `generate`, and the text compared with the example file (line endings normalized to LF, one final newline ignored). A format with only `parse` must apply the operations without error; one with only `generate` needs `input` in the example (`{ name, input, file }`) and `generate(input)` must equal `file`. A mismatch is an error at `fileFormats[i].examples[j]` that cites the first differing line (`line 2: the file has "…" and generate gives "…"`); a plugin failure (`plugin-failed`, `plugin-timeout`, `plugin-limit`, `plugin-output-invalid`) or an operation the model refuses is an error at the same path with its code. With scope `container`, the example starts without a target: `parse` creates the container and the projection that `generate` receives targets the first container of the result. With scope `marking`, `parse` runs the same way, with no target; `generate` then receives the projection of the first marking with no parent that holds an annotation of the specialization (`target.marking`), so the example file must be the text of that marking and its descendants only; a `parse` that creates no such marking is the error `plugin-output-invalid: parse created no marking to generate from`.

The summary of `validate_library` counts `fileFormats` when the specialization declares some. `validateLibrary` of the model (`src/model/library.ts`) only checks that the plugin, the examples and the `input` files exist at level 1; the two steps above are `formatCheckIssues` (`src/model/formatChecks.ts`), which takes the executor as a parameter: QuickJS in the MCP (`mcp/pluginRunner.ts`), the sandbox in the app (`src/app/formatRunner.ts`). Both give the same problems, at the same paths, with the same messages.

**In the app** the format checks run on an explicit action and never when a project opens: when a package is **applied or updated** in Specializations (an error blocks the apply and the project does not change; a warning lets it apply), and when a library is **opened from the home screen** (the Catalog's validation line counts them with the others). The Catalog's **File formats** item (after the layers, only when the specialization declares formats) shows each format's name, extension, scope, description and which of `generate` and `parse` it defines, and draws each example that `parse` reads as the screens it builds: the text goes through `parse`, the operations are applied to an empty in-memory project with the specialization, and each container with component markings is drawn as a frame with every instance at its rectangle; a failure shows its code and message instead of the drawing, and a format whose types have no component says "Nothing to draw". An example whose file is not `.json`, `.md` or `.js` has no text in the Catalog (the Catalog only reads those), so it shows no drawing there.

The entry points — **the application** (**Specializations**, when applying or updating a package) and **the MCP server** (`validate_library`) — call the **same function** and show the same report; the `spec-author` skill runs it through `validate_library`.

The packages `libraries/material3-compose/` and `examples/libraries/sdui-backend/` pass the validator with **zero errors and zero warnings** (`tests/model/material3ComposeLibrary.test.ts` and `tests/examples/sduiBackendLibrary.test.ts` pin the result). The design check draws each case (the preview, or the defaults, and each values example) once per mode, at its **materialized size**: a `hug` axis measured by the case's values, an axis that reads a `number` field at the case's value (else `size`), and the fixed and `fill` axes at `size`; a `hug` axis therefore gives no `content larger than the box` for a long example. The `minSize` is not drawn, because the warning on it would only serve whoever writes the component. A `sizing` axis whose `$field` names a field that is not a `number` field of the type warns `the axis cannot be resized` (`library.sizingField`).

## Validation rules

Error messages carry the path, e.g.: `layers[1].annotationTypes[0].fields[2].type: "numero" is invalid; use "string", "number", "date", "enum", "color", "icon", "table" or "ref"`.

- `format`, `formatVersion` (1 to 48), `id`, `name`, and `version` are required; `version` is an integer ≥ 1;
- **v41, `placeholder`, `swatches`, `$any` and `$style`:** each only from `formatVersion` 41 (before that, `only allowed with formatVersion 41`, at the path of the key: `…fields[f].placeholder`, `…fields[f].swatches`, `…visibleWhen.$any`, `…visibleWhen.$style`, on a field and on a group); `placeholder` only on a top-level `string` field (`spec.topLevelOnly` on a column or an inner field, `spec.onlyStringField` on another type) and not empty (`cannot be empty`); `swatches` only on a `color` field or column (`spec.swatchesOnlyColor`), 1 to 24 items (`spec.swatchesCount`), each `#RRGGBB` (`spec.notAColor`) and none repeated without regard to case (`spec.swatchesRepeated`); `$any` a non-empty list of conditions (`spec.visibleWhenAnyList`), each one an object checked like a `visibleWhen`, none holding another `$any` (`spec.visibleWhenAnyNested`); `$style` a boolean (`spec.visibleWhenStyleBoolean`); neither in the `visibleWhen` of an inner field of an object (`spec.visibleWhenInnerKey`); a `map-values` step into a `color` field needs `#RRGGBB` targets (`spec.notAColor`, at `values.<old>`);
- **v42, `code.<platform>.rows`:** from `formatVersion` 42 (before that, `only allowed with formatVersion 42` at `…code.<platform>.rows` and `…variants.cases.<value>.rows`). Each key is a top-level `table` field (`"<key>" is not a table field`); a row code has exactly one of `symbol` and `map` (`declare exactly one of symbol or map`); `params`, `values` and `formats` cite columns of that table (`"<key>" is not a column of "<table>"`); `values` only on an `enum` or `icon` column (`"<key>" must be an enum or icon column of the table`, and the keys as a field's `values`); `formats` need `{value}`; `map.key` and `map.value` are two different columns (`the key and value columns of a map must be two different columns`); `params` and `path` beside `map` are `only allowed with symbol, not with map`; `path` follows `code.path`;
- **v42, `values` on an `icon` field:** from `formatVersion` 42 `sources[].values` on an `icon` field or column and `code.<platform>.values` (base and `variants` cases) on an `icon` field are valid (before that, `only allowed in enum fields` at `…sources[i].values` and `must be an enum field of the type` at `…code.<platform>.values.<field>`); a `sources` target or a `code` key that is not an icon name (`must be an icon name or <pack>:<name>`) is an error at its path; at level 2 of `validate_library`, a target or a key outside the library's icon set is a warning (`library.iconSourceValueMissing`, `library.iconCodeValueMissing`), as an `icon` `default` outside the set is;
- **v43, generic format resources:** from `formatVersion` 43 (before that, `only allowed with formatVersion 43`): a `map-values` step into an `icon` field (at the step's `field`; a target that is not an icon name is `spec.mapValuesNotIcon` at `values.<from>`); a `null` translation in `code.<platform>.values` and its `variants` cases (at `code.<platform>.values.<field>.<value>`; the `rows` values stay non-null); `{hex}` in `code.<platform>.formats` (at the field, only on a `color` field, `spec.formatHexNotColor` otherwise; a template needs `{value}` or, on a `color` field, `{hex}`).
- **v44, layer `icon`:** from `formatVersion` 44 (before that, `only allowed with formatVersion 44`, at `layers[i].icon`): `icon` on a layer is the name of an icon of the specialization's own set (`a-z`, `0-9`, `-`, `_`; no `<pack>:` prefix). `validate_library` reports a name the set does not have, or a specialization with no `icons`, as an error at `layers[i].icon`.
- **v46, child layout:** from `formatVersion` 46 (before that, `only allowed with formatVersion 46`): `layout` on a platform (at `platforms[i].layout`; an unknown layout type or key or a placeholder outside `weight`, `align`, `justify`, `span` and `place` is an error at its path) and the `field-to-marking` step (at `op`; `type` exists, `field` left the type, `values` only on `align`, `justify` and `weightFill` with targets `start`, `center`, `end` or `stretch` (`true` or `false` for `weightFill`)).
- **v47, weight fill:** from `formatVersion` 47 (before that, `only allowed with formatVersion 47`): `{weightFill}` in a `layout` template (at its path), `values.<layout type>.weightFill` (only the keys `true` and `false`) and `property: "weightFill"` in `field-to-marking` (at `property`).
- **v48, `suggestions` on numbers:** from `formatVersion` 48 (before that, `only allowed with formatVersion 48`, at `…suggestions`): on a `number` field, column (at any level) or inner field of an object, 1 to 200 finite, distinct numbers; anything else in the list is `suggestions of a number field are finite numbers` and a repeat `repeated suggestions`, at the item; it does not restrict the value;
- **v49, steps that create markings:** from `formatVersion` 49 (before that, `only allowed with formatVersion 49`, at `migrations[i].steps[j].op`): `rows-to-children`, `fields-to-children` and `fields-to-anchor`; strict keys per step; `type` and `childType` are types of this version and `childType` has a `component` (at `childType`); the consumed `field`, `parentFields` and group or `fields` keys no longer exist in `type` (at their path); `slot` is a declared slot of `type` that accepts `childType` (at `slot`; only checked when the type declares `slots`); each target is a top-level field of `childType`; `when` keys are fields of `type` or consumed by the step; each step covers the `removed-field` break of what it consumes.
- **v39, `person` and `mentions`:** `person` and `mentions` need `formatVersion` 39 (below it, `only allowed with formatVersion 39`, at the key); `person` is top-level only; `multiple` is only for `person`; `mentions` is only for a top-level `string` field; a `person` field takes no `default`, `suggestions`, `completion`, `linkedRef`, `mentions` or `tags`; a `mentions` field whose `completion` rule matches `@` at the start of the word gets the warning `mentions-completion` (the editor's own @-popup and the rule would compete); an example's `person` value must be a valid email (or list of emails).
- layer ids are unique; type ids are unique across the whole specialization; `key` is unique in the type and in the columns; no `key` starting with `_`;
- `allowedChildren` only references existing types **in another layer** (from `formatVersion` 13, also in the owner's own layer, including the type itself);
- every type with `requiresOwner: true` appears in the `allowedChildren` of some **other** type (in v11, in the **resolved** set of children of some owner: by id, by whole layer, or by group); a type that only lists itself does not satisfy this (`nenhum outro tipo o aceita como filho`);
- `default` compatible with the type (and present in `options` for `enum`); `ref` without `default`;
- `columns` only with simple types or, in `formatVersion` 7, `ref` (with `accepts`); a `table` inside a `table` is only allowed from `formatVersion` 34 (before it, `only allowed with formatVersion 34`, at `…columns[c].type`) and up to 4 levels: a column that would be level 5 is the error `spec.nestingTooDeep` (`a field nests at most 4 levels of tables and objects; the top-level field is level 1`), at its `…columns[c].type`; the `codeRef` column type keeps `spec.columnTypeNotAllowed`; `rowLabel` is required in a `table` with `tags` and must point to a `string` column;
- **v35, `object`:** only from `formatVersion` 35 (before that, `only allowed with formatVersion 35`, at its `type`); `fields` required and not empty (`spec.objectFieldsRequired`); keys unique per object; `required`, `default`, `options`, `accepts`, `tags` and `rowLabel` refused on the object (`spec.objectKeyNotAllowed`); `group`, `codeOnly` and `appearance` refused on an inner field (`spec.topLevelFieldOnly`); an inner `visibleWhen` cites only same-object siblings that are `enum`, `string` or `number`, never itself (`spec.visibleWhenUnknownSibling`); inner `required` with `visibleWhen` is valid; objects and tables nest at most 4 levels together (`spec.nestingTooDeep`, at the `type` of the level-5 field); `examples[].values` are checked at every level;
- a migration step's field path (`field`, `from`, `to`) is a field `key` or a dotted path through tables and objects (`table.column`, `table.sub.column`, `variant.category`, `items.price.amount`); every part before the last is a `table` or an `object` of the previous one, and the path has at most 4 levels counting both: a longer one is the error `spec.fieldRefTooDeep` (`"<path>" is deeper than 4 levels of tables and objects`), at the step's `field`, `from` or `to`; a part that is neither is `spec.notContainerOfType`, and a missing member is `spec.notColumnOfTable` or `spec.notFieldOfObject`; a `rename-field` that goes through an object keeps the field in its own holder (same path up to the last dot, `spec.renameFieldAcross`); a `copy-field` needs both fields in the same row scope (no table on either path, or the same tables; `spec.copyFieldMixed`) and neither a `table` nor an `object` (`spec.copyFieldTable`, `spec.copyFieldObject`);
- `labelField` points to a `string` field of the type;
- `accepts` with at least one tag, `free: true`, or `annotations`; tags in the format `[a-z0-9-]+`;
- **v14, `accepts.annotations`:** only from `formatVersion` 14 (before that, `only allowed with formatVersion 14`, at the path `…accepts.annotations` of the field or column); a non-empty list of type ids or `{ layer, groups }` clauses of the same specialization; a nonexistent layer, group, or type are the `allowedChildren` errors;
- **v15, `structural`:** only from `formatVersion` 15 (before that, `only allowed with formatVersion 15`, at the path `…annotationTypes[n].structural`); boolean; `true` with a `component` on the same type is an error;
- **v15, `origins[].kind`:** only from `formatVersion` 15 (before that, `only allowed with formatVersion 15`, at the path `origins[n].kind`); `tree` (default) or `measured`; `measured` accepts only `system`, `kind`, `name`, and `booleans` (`node`, `screen`, and `examples` are errors, with the path).
- **v15, `tokens`:** only from `formatVersion` 15 (before that, `only allowed with formatVersion 15`, at the path `tokens`); `modes` a non-empty list of distinct names `[a-z0-9][a-z0-9-]*` (required up to 22); a token name in the same pattern; in 15 to 22 each value is text or a number, simple or with all the modes (and only them) of the same type (23 adds more forms, see the rule below and "Design tokens");
- **v23, named values in `tokens`:** `axes`, aliases, composites, per-axis values and the `$value` wrapper only from `formatVersion` 23 (before that, `tokens.axes` is `only allowed with formatVersion 23` and `modes` stays required: `must be a list with at least one mode`, at `tokens.modes`); `modes` and `axes` together are `use modes or axes, not both` (at `tokens.axes`); `axes` entries as in the rules of `modes` (`must be a list with at least one mode`, `mode "light" repeated`, `invalid mode; use [a-z0-9][a-z0-9-]*`, `invalid name; use [a-z0-9][a-z0-9-]*` for the axis, at its path); a per-axis value with the messages `the axis "x" is not declared`, `the axis "x" is already used by an enclosing value`, `missing the mode <entries>`, `mode not declared in modes: <entries>`, `the branches of a value must have the same kind` and `the branches of a composite must have the same fields`; an alias with `the token "x" does not exist in the specialization tokens`, `token cycle: a → b → a`, `the token "t" is a composite; read one field (t.<field>)`, `the token "x" has no field "y"`, `alpha is only valid on a color $token`, `over is only valid in a color $token`, `alpha must be a number from 0 to 1 or a number $token` and `over must be a color or the name of a color token`; a composite with `invalid field name; use [a-z][a-zA-Z0-9]*`, `a composite needs at least one field` and `a composite cannot contain another composite`; any other value is `must be text, a number, an alias, a composite or a per-axis value`; the wrapper with `required` (at `…$value`), `invalid group; use [a-z0-9][a-z0-9-]*`, `must be text` (`$description`), the notice rules of `formatVersion` 10 at `…$notices`, `unknown key: <key>` and `a $value wrapper is only allowed on a whole token` (see "Design tokens");
- **v27, `touchTarget.spacing`:** only from `formatVersion` 27 (before that, `only allowed with formatVersion 27`, at the path `accessibility.touchTarget.spacing` of the root or `…annotationTypes[n].accessibility.touchTarget.spacing`, even for `false`); a value that is not a boolean is `must be true or false`; `spacing: true` with `mode: "expanded"` is `spacing: only valid with mode "visual"`; `spacing: true` with a `width` different from the `height` is `spacing: needs width equal to height`; all at the exact path of the key, and all checked by the app validator.
- **v30, `usage`:** only from `formatVersion` 30 (before that, `only allowed with formatVersion 30`, at the path `layers[i].annotationTypes[j].usage`). Errors under `usage`: `cannot be empty` (`{}`) and `unknown property: "<k>"`; `when` and `whenNot`: `cannot be empty` and `at most 400 characters`; `aliases`: `cannot be empty; remove the key or list at least one item`, `at most 16 aliases`, item `cannot be empty` and `at most 48 characters`, `alias "<a>" repeated`; `emphasis`: `must be "high", "medium" or "low", or an object with "field"`, `required` (at `emphasis.field`), `the type "<t>" has no enum field "<k>"`, `an emphasis by field needs high, medium or low`, an empty level `cannot be empty; remove the key or list at least one item`, `the field "<k>" has no option "<o>"` and `the option "<o>" is already in "<level>"`; `related`: `cannot be empty; remove the key or list at least one item`, `at most 12 related types`, `type "<t>" does not exist in the specialization`, `a type cannot be related to itself` and `repeated values`. A type without `usage` is never an error and never a warning. All of it is checked by the app validator.
- **v31, `color`, `icon`, `appearance` and `styles`:** a field or column of type `color` or `icon`, `appearance` and `styles` only from `formatVersion` 31 (before that, `only allowed with formatVersion 31`, at the path of the `type`, of `appearance` or of `styles`). A `color` `default` that is not `#RRGGBB` is invalid; an `icon` `default` is a name of the set (`[a-z0-9][a-z0-9-_]*`), never `<pack>:<name>`. `appearance` is a boolean (`must be true or false`), `a ref field takes no appearance: it is never part of a style` on a `ref` field and `only valid on a field, not on a table column` on a column. `styles`: `must be a list of styles`, `must be an object` for a style, `unknown property: "<k>"` for a key other than `name`, `description` and `values`, a `name` that is `required`, `cannot be empty` or `the style "<n>" is repeated` (ignoring case), `values` that is `required` or `must be an object`, `"<key>" is not a field of the type`, `a "ref" field takes no value in a style`, and, for each value, the errors of the field's own value (`invalid-value`; a `table` row with `_id` included). All of it is checked by the app validator and by `validate_specialization`.
- **v38, `notes` and `notesTitle`:** `notes` on a type only from `formatVersion` 38 (before that, `only allowed with formatVersion 38`, at the exact path `layers[i].annotationTypes[j].notes`), a text package path of a `.md` file with the errors of the text `doc` (an object `{ repo, path }` has the error of a value that is not text); in a package, `file not found` at the type's `notes` for a missing file and the warning `library.emptyDoc` for an empty one. The `notes` id in `catalogPage.sections` and `catalogPage.notesTitle` are also only from 38 (`only allowed with formatVersion 38`, at `catalogPage.sections[k]` and at `catalogPage.notesTitle`); the invalid-id text lists `notes` only from 38; `notesTitle` is text of 1 to 40 characters after trimming (`must be text`, `cannot be empty`, `at most 40 characters`). No warning in any case.
- **v33, `catalogPage`:** only from `formatVersion` 33 (before that, `only allowed with formatVersion 33`, at the path `catalogPage`). An object (`must be an object`), **not empty** (`cannot be empty`), strict (`unknown property: "<k>"`; the keys are `sections` and `header`, plus `notesTitle` from 38 on). `sections`: `must be a list of section ids`, `cannot be empty; remove the key or list at least one item` for `[]`, per item `must be text`, `section "<id>" is invalid; use doc, notes, props, code, sources, gallery or playground` (`notes` is listed only from `formatVersion` 38 on) and `section "<id>" repeated` (at the repeat). `header`: `must be a list of header parts` (`[]` is valid), per item `must be text`, `header part "<p>" is invalid; use id, description or notices` and `header part "<p>" repeated` (at the repeat). No warning in any case. All of it is checked by the app validator, by `validate_specialization` and by `validate_library`.
- **v32, `patterns`:** only from `formatVersion` 32 (before that, `only allowed with formatVersion 32`, at the path `patterns`, even for an empty list). A list (`must be a list of patterns`), **not empty** (`cannot be empty; remove the key or list at least one item`) and of at most 50 entries (`at most 50 patterns`); each entry an object (`must be an object`), strict (`unknown property: "<k>"`). `id`: `required`, text (`must be text`), `[a-z0-9-]+` (`invalid id; use [a-z0-9-]+`) and unique (`id "<id>" repeated`, at the second entry). `name`: `required`, text, `cannot be empty`. `description`: text that is not empty. `when` and `whenNot`: text that is not empty, `at most 400 characters`. `aliases`: `must be a list of texts`, `cannot be empty; remove the key or list at least one item` for `[]`, `at most 16 aliases`, per item `cannot be empty` and `at most 48 characters`, and `alias "<a>" repeated` (ignoring case and accents). `file`: `required`, a `.json` package path (the errors of any package path: invalid path, `invalid extension: expected .json`), and `file "<path>" is already the file of the pattern "<id>"` at the second entry that names it. `doc`: a `.md` package path. `appliesIn`: the errors of a type's `appliesIn` (`must be an object`, `cannot be empty`, an unknown set or class), without the rule about where a type applies. Package level 1 (`validate_library`): `file not found: <path>` at `patterns[i].file` or `.doc`, and the warning `empty document` for an empty `doc`. The pattern file's content (level 1 shape and level 2 checks by node) is described in "The pattern file"; its errors are `validate_library`'s and the app's, never `validate_specialization`'s, which does not read the package. All of it is checked by the app validator and by `validate_specialization`.
- **v29, `design` and `topics`:** only from `formatVersion` 29 (before that, `only allowed with formatVersion 29`, at the path `design` and at `documents[i].topics`). `design` is strict at every level (`unknown key: <key>`), cannot be empty (`cannot be empty`) and carries at least one of `spacing`, `typography`, `actions` and `rules`. Errors under `design`: `the token group "<g>" has no token`; `the token "<x>" of the group "<g>" is not a number`; `the token "<x>" does not exist in the specialization tokens`; `the token "<x>" is a <kind>, but a number is expected here`; `must be a number greater than 0` (a scale item) and `must be a number of 0 or more` (a margin); `the container class set "<s>" is not declared`, at `…screenMargin.by`, and `the set "<s>" has no class "<c>"`, at `…screenMargin.values`; `is not a type role (a composite with a number size, or a number)`, at `…typography.roles`; `the type "<t>" does not exist`, `the type "<t>" has no enum field "<k>"` and `the field "<k>" has no option "<o>"`, at `…actions.primary[i]`; in `rules[i]`: `invalid rule id; use lib.[a-z0-9][a-z0-9-]*`, `id "<id>" repeated`, `unknown topic "<t>"`, `the rule "<id>" is already changed by another entry` (at `overrides`), `required` (the `reason`), `a change needs off, params or check`, `off excludes params and check`, `must be true` (`off`) and `must be false` (`check`). On `documents[i].topics`: `unknown topic "<t>"`, `topic "<t>" repeated` and `cannot be empty`. Two **warnings** (the file stays valid): `design-unknown-rule` and `design-unknown-param` (see "Design rules"). All of it is checked by the app validator.
- **v28, `completion`:** only from `formatVersion` 28 (before that, `only allowed with formatVersion 28`, at the path `…fields[k].completion`) and only on a `string` field or column (`only allowed in a string field or column`). `completion` is an object with only `rules` and `rules` a list (`must be a list of rules`) of 1 to 32 rules (`cannot be empty`, `at most 32 rules`); a rule has only `after`, `items`, `itemsBy` and `insert`. `after` is 1 to 200 characters (`at most 200 characters`) and a pattern of the supported subset: `not supported in a completion pattern: backreference|lookahead|lookbehind|<construct>`, `invalid pattern: <reason>`, `repeat count above 100`, and `a rule needs a capture group for the typed text`, all at `…rules[r].after`. `items` is a list of texts and `$tokens` items under the rules of `suggestions` (`cannot be empty`, `at most 200 suggestions`, repeats, edge spaces, `no token in group "x"`) or a map of lists (`must be a list of texts or an object of lists`); `an items map needs itemsBy` at `…rules[r].items`, `itemsBy needs an items map` and `"<name>" is not a named group of after` at `…rules[r].itemsBy`; `insert` errors at `…rules[r].insert`: `unknown placeholder: $<x>`, `$0 more than once` and `insert cannot have a line break`. All of it is checked by the app validator.
- **v26, `except` in a slot's `accepts` clause:** only from `formatVersion` 26 (before that, `only allowed with formatVersion 26`, at the path `layers[i].annotationTypes[j].slots[s].accepts[a].except`); a non-empty list of unique type ids, each one covered by the clause (its layer and, with `groups`, one of its groups), otherwise `the type "<id>" is not covered by this clause` at `…except[e]`; the clauses of `allowedChildren` and `accepts.annotations` stay strict.
- **v26, `fieldGroups`, `group` and `visibleWhen`:** only from `formatVersion` 26 (before that, `only allowed with formatVersion 26`, at the path `…fieldGroups`, `…fields[k].group` or `…fields[k].visibleWhen`); `group` and `visibleWhen` only on a top-level field (on a `table` column the error is `only valid on a field, not on a table column`, at `…columns[c].group` or `…columns[c].visibleWhen`); a `fieldGroups` item takes `id` (`[a-z0-9-]+`, otherwise `invalid field group id; use [a-z0-9-]+`, and unique in the type, a repeated id is an error at `…fieldGroups[i].id`), `name`, `description` and `visibleWhen`; a `group` that is not declared is `the field group "<id>" is not declared in fieldGroups` at `…fields[k].group`, and a group that no field cites is `the field group "<id>" has no field` at `…fieldGroups[i].id`; `visibleWhen` is a non-empty object whose keys are top-level `enum`, `string` or `number` fields of the type (`the field "<key>" does not exist in the type`, or `visibleWhen only cites enum, string or number fields: "<key>" is <type>`, at `…visibleWhen.<key>`; an item of a list at `…<key>[i]`), never the field itself (`a field's visibleWhen cannot cite the field itself`) and, in a group, never a field of that group (`a group's visibleWhen cannot cite a field of the group: <key>`, at `…fieldGroups[i].visibleWhen.<key>`); `required: true` on a field with `visibleWhen` or in a group with `visibleWhen` is `a required field cannot be hidden: remove required or visibleWhen`, at `…fields[k].required`.
- **v40, `inlineFormats`:** only from `formatVersion` 40 (before that, `only allowed with formatVersion 40`, at the path `inlineFormats`). A non-empty list of strict objects (`must be a list of inline formats`, `cannot be an empty list`, `unknown key: <key>` at the key); `id` text `[a-z0-9][a-z0-9-]*` and unique (`inline format "<id>" repeated`); `name` non-empty text; `delimiters` two distinct single characters that are not letters, digits, `/`, `=`, quotes or whitespace; `entities` a boolean; `tags` a non-empty object of tag names `[a-z][a-z0-9_-]*`, each an object with only `style`, `before`, `after`, `hide` and `icon`. `style` follows the run style checks (the keys of a run but `text`), `icon` the icon run checks, `before` and `after` are text expressions, `hide` is `true`; `icon` with any other key is `icon goes alone in a tag`; `$index`, `$lines`, `$var`, `$provided`, `$style.name`, `$container.*` and `$anchor.*` are `not available in an inline format: <name>`. Kept as written and outside the version contract.
- **v36 and v40, `arrows` on the type:** on a marking type only from `formatVersion` 36 and on a type that applies to arrows only from 40 (before that, `only allowed with formatVersion 36` or `40`, at the path `layers[i].annotationTypes[j].arrows`, even for an empty object); an object (`must be an object with "line", "start", "end", "color" and/or "variants"`) with at least one key (`cannot be empty; declare "line", "start", "end", "color" or "variants"`), only those (any other key is `unknown key: <key>`, at the key); `line` is `solid` or `dashed`; `start` and `end` are `none`, `arrow`, `open-arrow`, `hollow-triangle`, `diamond`, `hollow-diamond` or `dot`, each error at its own path; below 40, `start`, `color`, `variants` and the markers past `arrow`, `dot` and `none` are `only allowed with formatVersion 40`, at their own path; `color` is `#RRGGBB` or `{ "$token": "<name>" }` with a color token of the specialization; `variants.field` is a top-level `enum` field of the type, each case is an option of it with at least one of `line`, `start`, `end` and `color`, and there is at least one case.
- **v25, `decorative` on the type:** only from `formatVersion` 25 (before that, `only allowed with formatVersion 25`, at the path `layers[i].annotationTypes[j].decorative`); a boolean; `true` together with `floating: true`, together with `structural: true` or on an arrow-only type is an error at the same `decorative` path.
- **v24, `codeOnly` on a field:** only from `formatVersion` 24 (before that, `only allowed with formatVersion 24`, at the path `…fields[i].codeOnly`); a boolean (any other value is an error at its path); on a `table` column the error `only valid on a field, not on a table column`, at `…columns[j].codeOnly`.
- **v24, `add-field` step in `migrations`:** only from `formatVersion` 24 (in an earlier version the error is `only allowed with formatVersion 24`, at the path `migrations[i].steps[j].op`); strict keys `type` and `field`; `type` is a type of this version and `field` is a field or a `table.column` of it **at the version where the entry ends**; each version is checked with its own fields, rebuilt backwards from the file (the invalid-`op` message lists `"add-field"`); a `remove-field` of a field that a later `add-field` brings back is valid, and so is a `remove-field` followed by an `add-field` of the same field in the same entry; the warning `library.fieldAlreadyInVersion` is at level 2 (see "Version contract").
- **v23, `{ "$tokens": "<group>" }` in `suggestions`:** only from `formatVersion` 23 (before that, `only allowed with formatVersion 23`, at the item path `…suggestions[i]`); only on a `string` field or column; `no token in group "x"` and `the token "<name>" of group "x" is not fixed text`, at the item path; the item expands when the specialization is parsed, and the list that results (repeated texts dropped, the first wins) follows the rules of `suggestions` below, up to 200 items (see "Suggestions");
- **v16:** `calls` and `formats` (in `code` and in `variants` cases) and a path or positional in `params` only from `formatVersion` 16 (before that, `only allowed with formatVersion 16`, at the path of the key); `format` and template have `{value}`; the first segment of a path in `params` is in `calls`; see "Calls, formats and parameter paths". `signature` and `ignore` (in `code` and in a case), `fieldModels` and `signature` in `sources` are accepted from 16 to 44 and never read; from 45 they are `only allowed up to formatVersion 44`;
- **v45, `null` in a case:** a `params` or `slots` entry with the value `null` is allowed only in a `variants` case, from `formatVersion` 45 (before that, `only allowed with formatVersion 45`) and only for a key the base declares (`null only removes a key the base declares`), each at the path of the entry; the entry removes the base's one from the resolved code;
- **v17:** `slots` (on the type) and `slots` (in `code` and in the `variants` cases) only from `formatVersion` 17 (before that, `only allowed with formatVersion 17`, at the path of the key); the `id` of a slot follows `[a-z][a-zA-Z0-9_-]*` and is unique in the type; `accepts` is not empty and uses the `allowedChildren` syntax and errors; `max` is an integer ≥ 1; the slot against the component and the parameter against the sheet belong to `validate_library`; see "Slots of the type (`slots`)";
- **v18, `accessibility`:** only from `formatVersion` 18 (before that, `only allowed with formatVersion 18`, at the path `accessibility` of the root or `…annotationTypes[n].accessibility`, and at the exact path of any key inside it); `role` is one of the listed roles (`role "x" is invalid; use …`, at `….accessibility.role`); `touchTarget` `{ width, height, mode? }` with `width` and `height` greater than 0 and `mode` `visual` or `expanded`, and on a type `false` turns the audit off; `touchTarget` on a type needs an interactive `role` (`touchTarget: only valid with an interactive role`); `label.fields` is a non-empty list of `string` or `enum` fields of the type (`label: field does not exist: <key>`, `label: field <key> must be string or enum`, at `….label.fields[i]`); `parts[n].id` is unique in the type; `parts[n].when` is a field, a `table` field or `<table>.<column>` that exists (otherwise an error); the `label.fields` of a table part are `<table>.<column>` of the same table (`fields of another table`); `parts[n].touchTarget` is an error (`a part has no touch target`); see "Accessibility (`accessibility`)";
- `platforms`: `id` in the format `[a-z0-9-]+` and unique, `name` required, `language` and `repo` optional; `platforms` and `code` from `formatVersion` 2;
- **v5, `repo`:** only in `formatVersion` 5, inside an entry of `platforms` (in an earlier version the error is `only allowed with formatVersion 5`, at the path `platforms[0].repo`); `url` required, starting with `http://` or `https://`, no spaces; `urlTemplate` optional, also `http(s)://` and with `{path}`; `ref` optional, non-empty text; any other property in `repo` is rejected;
- **v11, children by layer and group:** only from `formatVersion` 11 (in an earlier version the error is `only allowed with formatVersion 11`, at the path `…annotationTypes[n].allowedChildren[k]` for the clause, `layers[n].groups`, and `…annotationTypes[m].groups`); each item of `allowedChildren` is a type id or a strict `{ layer, groups? }` clause (another property is an error, and so is `groups: []`); errors: a `layer` that is not a layer of the specialization, a `layer` that is the owner's own layer (`children must be in another layer`), and a nonexistent group in the clause's layer; `requiresOwner` is checked against the resolved set; `layers[n].groups`: `id` non-empty and unique in the layer, `name` non-empty; `annotationTypes[m].groups`: a non-empty list, without repeats, only of groups of the layer itself (a group that does not exist in the layer is an error); **warnings:** 20 or more ids as text in the same `allowedChildren` (`N types listed one by one; a { layer, groups } clause covers the layer or the groups`; with 19, no) and a declared group that no type uses (see "Children by layer and group");
- **v13, children in the layer itself:** the `{ layer }` clause of the type's own layer and the id of a type in the same layer (including the type itself) are only accepted from `formatVersion` 13; in an earlier version the errors are `layer "x" is the type's own layer; children must be in another layer` (at the path `…allowedChildren[k].layer`) and `type "x" is in the same layer; children must be in another layer`; the rest of the `allowedChildren` rules (nonexistent layer and groups, `requiresOwner` in the resolved set) does not change (see "Children by layer and group");
- **v21, `containerClasses`, `classes` on a ready-made size and `appliesIn`:** only from `formatVersion` 21 (in an earlier version the error is `only allowed with formatVersion 21`, at the path of each key); a set has a unique `id` in the format `[a-z0-9-]+` that is never `width` or `height`, a non-empty `name` and a non-empty list of classes with `id` unique in the set; `by` is `"width"` or `"height"`; in a computed set (with `by`) every class but the last has `below`, a number above 0 that increases along the list (the error is at the class: `below is required in every class but the last`, `the last class has no below`, `below must increase along the list`), and in a chosen set `below` is the error `below only in a set with by`; `classes` on a ready-made size names a chosen set of the specialization and one of its classes; `appliesIn` is a non-empty object whose keys are sets of the specialization and whose values are non-empty lists, without repetition, of classes of that set (at `…appliesIn.<set>`), and only on a type that applies to markings and is not `floating`; any other key in a set or a class is `unknown key: <key>`.
- **v21, `accessibility.variants`:** only from `formatVersion` 21 (in an earlier version the error is `only allowed with formatVersion 21`, at `…accessibility.variants`); `field` is an `enum` field of the type at the top level (`"x" is not a field of the type`, `"x" must be an enum field of the type`); `cases` has at least one case (`declare at least one case`) and each key is one of the field's options (`"v" is not in the options of "field"`); a case declares `role`, `label` or both (`empty case: declare role or label`); `role` is on the list (`role "x" is invalid; use …`); the `label.fields` of a case are `string` or `enum` fields of the type; any other key, `touchTarget` and `parts` included, is `unknown key: <key>`; the warning `label-without-role` also covers a case whose resolved role is absent or `none` and that declares a `label`; see "Role and label per case (`variants`)";
- **v22, plain `sources`:** `origins` at the root is refused (`only allowed up to formatVersion 21`, at `origins`) and so are `system` and `file` on a type example (same message, at the key); `path` on a field or column source is valid for any `system`, with valid syntax and no `[*]`; `slot` on a type source is valid for any `system` (the library validator still checks that the component has that slot); `ignore` on a type source is valid for any `system`, with no repeats; a field or column source needs `name` or `path`; `isExecutableSystem` is false for every system. Versions 1 to 21 keep the rules above, `origins` and `import_measured` included;
- **v21, `documents`:** only from `formatVersion` 21 (in an earlier version the error is `only allowed with formatVersion 21`, at the path `documents`); a non-empty list of strict `{ id, name, doc }` (another key is an error, at its exact path); `id` in the format `[a-z0-9-]+` and unique (`id "x" repeated`, at `documents[i].id`); `name` non-empty; `doc` with the rules of the type's `doc` (a package `.md`, or `{ repo, path }` with a `repo` declared in `docRepos`: `repository "x" is not declared in docRepos`, at `documents[i].doc.repo`); a text `doc` is a cited package file (`file not found` at level 1 of the package validation) and a `{ repo, path }` one counts as a use of its repository (see "Library documents (`formatVersion` 21)");
- **v20, `fileFormats`:** only from `formatVersion` 20 (in an earlier version the error is `only allowed with formatVersion 20`, at the path `fileFormats`); a list of strict objects (another key is `unknown key: <key>`, at its exact path); `id` is `[a-z0-9][a-z0-9-]*` and unique, `name` is non-empty, `extension` is `[a-z0-9]+`, `plugin` is a package path ending in `.js`, `contract` is required and only `1`, `scope` is `project`, `container` or `marking` (`marking` only from `formatVersion` 37: before it the error is `only allowed with formatVersion 37`, at `fileFormats[i].scope`; any other value is `invalid scope; use "project", "container" or "marking"`); each example has a non-empty `name`, unique in the format, a `file` that is a package path and an optional `input` that is a `.json` package path; level 1 of the library validator checks that the plugin, the example files and the `input` exist in the package and that the plugin has at most 1 MiB (error at `fileFormats[i].plugin`); nothing here runs a plugin (see "File formats (`formatVersion` 20)");
- **v19, `copy-field` step in `migrations`:** only from `formatVersion` 19 (in an earlier version the error is `only allowed with formatVersion 19`, at the path `migrations[i].steps[j].op`); strict keys `type`, `from`, `to` and `when?`; `type` is a type of this version and `to` is a field (or column) of it; `from` may not exist; `from` and `to` are both fields or both columns of the same table, never a `table` field and never the same (at `…steps[j].to`, or `…steps[j].from` for a `table` field); `when` is not empty, each key is a top-level field of the type that is not a `table` or `ref`, each value is text, a number or a non-empty list of them, and in an `enum` field each value is one of the options (at `…steps[j].when.<key>`); warning: a `from` that was not a field of the type in the previous version;
- **v12, role steps in `migrations`:** `rename-role`, `remove-role`, and `set-role` only from `formatVersion` 12 (in a version from 4 to 11 the error is `only allowed with formatVersion 12`, at the path `migrations[i].steps[j].op`); the message of an invalid `op` lists the nine steps; strict keys (`rename-role`: `type`, `from`, `to`; `remove-role`: `type`, `role`, `mode`; `set-role`: `type`, `role`, optional `childType`); `rename-role`: `type` is a type of this version with `childRoles`, `to` is a role of it and `from` is not; `remove-role`: `type` is a type of this version (it may no longer have `childRoles`), `role` is not a role of it, and `mode` is `clear` or `unlink`; `set-role`: `type` has `childRoles`, `role` is a role of it, and `childType`, if present, only has its id format checked (a nonexistent type is a no-op); **warning** (level 2, with the previous version): `rename-role.from` or `remove-role.role` that was not a role of the type in that version, considering the owner's `rename-type`; contract: `removed-role`, `roles-required`, and `added-role` (see "Version contract");
- **v11, `childRoles` and `childRolesLabel`:** only from `formatVersion` 11 (`only allowed with formatVersion 11`, at the path `…annotationTypes[n].childRoles` or `….childRolesLabel`); `childRoles` non-empty, of strict `{ id, name, description? }`, with `id` non-empty and unique in the type and `name` non-empty; only on a type with `allowedChildren` (otherwise it is an error); `childRolesLabel` non-empty text and only with `childRoles` (otherwise it is an error); without it the app uses "Papel" / "Role" (see "Link roles (childRoles)");
- **v11, `docRepos` and object `doc`:** only from `formatVersion` 11 (`only allowed with formatVersion 11`, at the path `docRepos` or `…annotationTypes[n].doc`); `docRepos[n]` with the rules of the platform `repo` (`url` required `http(s)://` without spaces, `urlTemplate` optional with `{path}`, `ref` optional non-empty, no other property), `id` in the format `[a-z0-9-]+` and unique in the list (a repeated id and a `urlTemplate` without `{path}` are errors); object `doc` `{ repo, path }` strict: `repo` must be in `docRepos`, `path` relative (no `.`, `..`, or leading `/`), ending in `.md` and without `#`; the text `doc` stays valid from v4 on; **warning:** a `docRepos` repository that no `doc` uses (see "Document in an external repository (docRepos)");
- **v10, `notices`:** only from `formatVersion` 10 (in an earlier version the error is `only allowed with formatVersion 10`, at the path `…annotationTypes[n].notices`, `…fields[n].notices`, or `…columns[m].notices`); a list (it may be empty) of strict objects with `kind` (`pending`, `deprecated`, `diverges`, or `removed`) and `message` (non-empty and not only spaces) required, `since` (a real `YYYY-MM-DD` date) and `ref` (non-empty text) optional; two notices with the same `kind` and the same `message` in the list are the error `repeated notice`, at the path of the second; any other property is rejected; the notice only informs (see "Notices");
- **v9, `variants`:** only from `formatVersion` 9 (in an earlier version the error is `only allowed with formatVersion 9`, at the path `…code.<platform>.variants`); `field` is the `key` of an `enum` field of the type (top level); `cases` non-empty, with keys in the field's `options` and non-empty cases; `params` and `values` of the cases like those of the base; one level only (the case has no `variants`); any other property is rejected (see "Code variants");
- **v8, `suggestions`:** only from `formatVersion` 8 (in an earlier version the error is `only allowed with formatVersion 8`, at the path `…fields[n].suggestions` or `…columns[m].suggestions`); only on a `string` field or column (from 48 also on a `number`, with its own list: see v48); a non-empty list, up to 200 items, of unique, non-empty texts without leading or trailing spaces; it does not restrict the value, and the `default` can be outside the list;
- **v8, `linkedRef`:** only from `formatVersion` 8 (in an earlier version the error is `only allowed with formatVersion 8`, at the path `…fields[n].linkedRef` or `…columns[m].linkedRef`); only on a `string` field or column; the `key` must be that of a `ref` field of the same type (on a column, of a `ref` column of the same `table`); it does not restrict the value and is independent of `suggestions`;
- **v7, `floating`, `appliesTo`, and `ref` column:** only from `formatVersion` 7 (in an earlier version the error is `only allowed with formatVersion 7`, at the exact path: `…annotationTypes[n].floating`, `…annotationTypes[n].appliesTo`, `…fields[n].columns[m].type`); `floating` boolean; `appliesTo` non-empty, without repeats, only with `marking` and `arrow`, and a type that does not apply to markings (only `arrow`) cannot have `component` or `floating`;
- **v6, `containers`:** only from `formatVersion` 6 (in an earlier version the error is `only allowed with formatVersion 6`, at the path `containers`); `id` in the format `[a-z0-9-]+` and unique in the list; `name` non-empty; `width` and `height` integers from 1 to 20000; `background` optional in the format `#RRGGBB` or, from `formatVersion` 23, `{ "$token": "<name>" }` (a token of the same specialization with a color value; below 23 the error is `only allowed with formatVersion 23`, at `containers.<i>.background`; `the token "x" does not exist in the specialization tokens`, `the token "x" is a number, but a color is expected here`, with the same text for a font family or a composite); any other property is rejected;
- `sources` from `formatVersion` 3; a type source with `system` and at least `id` or `name`; a field source with `system` and `name` (or `path`: in v4 to 21 for a system in `origins`, in 22 for any system, a source needing `name` or `path`); `values` only on `enum` fields and with targets that exist in `options`;
- **v4, new keys:** `fonts`, `origins` (up to 21), `migrations` (root), `component`, `doc`, and `examples` (type) only from `formatVersion` 4: in an earlier version the error is `only allowed with formatVersion 4`, at the path of the key;
- **v4, package paths:** `component` and `examples[].file` with a `.json` extension, `doc` (text) with `.md`, `fonts[].file` with `.ttf`, `.otf`, `.woff`, or `.woff2`, and `origins[].examples[].file` with `.json`; all relative, normalized, with `/`, without `.`, `..`, a leading `/`, or a drive;
- **v4, `fonts`:** `family` non-empty; `weight` an integer from 100 to 1000 or a range `"100 900"` (the first number smaller); `style` `normal` or `italic`; the `family` + `weight` + `style` triple does not repeat;
- **v4, `examples`:** `name` non-empty and unique in the type; either `values` or `system` with `file`, never both modes and never neither; the keys of `values` are fields of the type, with value `null` or compatible with the type (the `table` field accepts only the list of rows, each row an object column → value with the keys being columns of the table and each cell compatible with the column (from `formatVersion` 34 a nested `table` cell is a list of rows without `_id`, checked at every level with the full path, e.g. `examples[0].values.variations[1].options[0].state`: unknown column, wrong cell type, a non-list nested cell, or a `ref` cell, which examples refuse), and the `ref` column only `null`, without changing the `formatVersion`: an app or MCP prior to the epic rejects the library with today's message; the `ref` field does not accept a value); `system` must be in `origins` (up to 21; from 22 `system` and `file` on an example are refused: `only allowed up to formatVersion 21`, at the key);
- **v4 to 21, `sources`:** `path` only for a system declared in `origins` (and required for it), with valid syntax (`a.b[0].c`) and without `[*]`; outside `origins`, `name` is required and `path` is forbidden; `slot` only for a system declared in `origins`; `ignore` only for a system declared in `origins` (`only allowed in a system declared in origins`), and `ignore` without repeats;
- **v15 to 21, `$token` in `origins[].screen.background`:** only from `formatVersion` **15** (below, `only allowed with formatVersion 15`, at the path); it may be the whole value, an entry of `values` or `default`, and names a color token of the same specialization (the errors of the `containers` rule above, at the path);
- **v4 to 21, `origins`:** checked by `parseOrigins`, strict: unique `system`, `node` with `type`, `props`, and `children`, `screen` with `width`, `height`, and at least one root, valid paths and anchors, `booleans` with `true` and `false`, `examples` with unique `name` and `.json` `file`;
- **v4, `migrations`:** `from` an integer ≥ 1 and unique, `to` greater than `from` and at most `version`, `steps` non-empty, known `op`, and strict keys per step; the new side of each step exists in this version and the old side no longer exists (see "Version contract");
- `code` only in specializations that declare `platforms`; the `code` ids must exist in `platforms`;
- `symbol` required in each `code` entry; `path`, if present, non-empty and relative to the root of the platform's `repo` (normalized, with `/`, without `.`, `..`, a leading `/`, or a drive); keys of `params` and `values` must be fields of the type; `values` only for `enum` fields, with keys that exist in `options`;
- `color` in the format `#RRGGBB`;
- unknown properties are rejected (a field's `platforms` only existed on the removed type `codeRef`);
- a field of the removed type `codeRef` (outside `columns`) is not an error: it is read, ignored, and becomes a warning (see "Value types").

**Validate before importing.** The app's import and the MCP server use the same validation (`parseSpecText`, in `src/model/`). The server's `validate_specialization` tool (a `path` inside the roots or the JSON `text`) returns exactly these errors, with the path, without applying to any project, and also warns about what does not prevent the import but is usually an oversight: a declared platform that is not used (`unused-platform`), a type without `code` in a specialization with platforms (`type-without-code`: no platform says how to create an instance of it; an arrow-only type has none, since nothing instantiates it), a platform in which some type has `path` and that does not declare `repo` (`path-without-repo`), the old `format` (`mapeador-spec`), and the field of the removed type `codeRef`, ignored (`ignored-field`). The app's import shows the warning about the ignored fields.

## Annotated example: SDUI

```json
{
  "format": "mapping-spec",
  "formatVersion": 5,
  "id": "sdui",
  "name": "SDUI",
  "version": 3,
  "platforms": [
    {
      "id": "android",
      "name": "Android",
      "language": "kotlin",
      "repo": {
        "url": "https://github.com/org/app-android",
        "urlTemplate": "https://github.com/org/app-android/blob/v3/{path}",
        "ref": "v3"
      }
    },
    {
      "id": "bff",
      "name": "BFF",
      "language": "kotlin",
      "repo": {
        "url": "https://github.com/org/bff",
        "urlTemplate": "https://github.com/org/bff/blob/v3/{path}",
        "ref": "v3"
      }
    }
  ],
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "allowedChildren": ["onClick"],
          "fields": [
            {
              "key": "id",
              "type": "string",
              "required": true
            },
            {
              "key": "estilo",
              "type": "enum",
              "options": ["primary", "secondary"],
              "default": "primary"
            }
          ],
          "code": {
            "android": {
              "symbol": "com.app.ds.DSButton",
              "path": "app/src/main/java/com/app/ds/DSButton.kt",
              "params": {
                "id": "testId",
                "estilo": "style"
              },
              "values": {
                "estilo": {
                  "primary": "ButtonStyle.Primary",
                  "secondary": "ButtonStyle.Secondary"
                }
              }
            },
            "bff": {
              "symbol": "com.app.bff.sdui.button",
              "path": "src/main/kotlin/com/app/bff/sdui/Components.kt",
              "params": {
                "id": "id",
                "estilo": "variant"
              },
              "notes": "The function returns the component node in the screen JSON."
            }
          }
        },
        {
          "id": "input",
          "name": "Input",
          "fields": [
            {
              "key": "id",
              "type": "string",
              "required": true
            },
            {
              "key": "dado",
              "type": "ref",
              "accepts": {
                "tags": ["data-field"],
                "free": true
              }
            }
          ],
          "code": {
            "android": {
              "symbol": "com.app.ds.DSTextField",
              "path": "app/src/main/java/com/app/ds/DSTextField.kt",
              "params": {
                "id": "testId"
              }
            },
            "bff": {
              "symbol": "com.app.bff.sdui.input",
              "path": "src/main/kotlin/com/app/bff/sdui/Components.kt",
              "params": {
                "id": "id"
              },
              "notes": "The function returns the component node in the screen JSON."
            }
          }
        }
      ]
    },
    {
      "id": "eventos",
      "name": "Events",
      "color": "#FB8C00",
      "annotationTypes": [
        {
          "id": "onClick",
          "name": "onClick",
          "requiresOwner": true,
          "fields": [
            {
              "key": "acao",
              "type": "enum",
              "options": ["navigate", "submit"],
              "required": true
            }
          ],
          "code": {
            "android": {
              "symbol": "com.app.ds.OnClick",
              "path": "app/src/main/java/com/app/ds/OnClick.kt",
              "params": {
                "acao": "action"
              }
            },
            "bff": {
              "symbol": "com.app.bff.sdui.onClick",
              "path": "src/main/kotlin/com/app/bff/sdui/Events.kt",
              "params": {
                "acao": "action"
              },
              "notes": "The function returns the event node in the screen JSON."
            }
          }
        }
      ]
    }
  ]
}
```

- Two layers: Components and Events, each with its own types.
- `Button`: `id` is required (without it the annotation is incomplete) and `estilo` comes as `primary` by default (`default`).
- `Button` lists `onClick` in `allowedChildren`, and `onClick` has `requiresOwner`: an `onClick` only exists attached to a `Button`.
- `Input.dado` is a `ref`: it accepts attributes with the `data-field` tag (e.g., the attribute rows of Class, of the Data Model) and also free-annotation tuples.
- `platforms` declares the two code targets in which the agent writes the solution, `android` and `bff`, each with the `repo` of its library (`url`, the `urlTemplate` of a file's link, and the `ref` the `code` corresponds to).
- `code` says how to create an instance of each type: on `android`, the `symbol` is the composable to call (`com.app.ds.DSButton`) and the `path` is the file that defines it, relative to the `repo` root; on `bff`, the `symbol` is the Kotlin function that generates the JSON node (`com.app.bff.sdui.button`), not the name of the node. The agent reads the file to see the signature and writes the call.
- `params` says by what name the field is passed (`estilo` goes in `style` on Android and in `variant` on the BFF) and `values` how the `enum` value is written in code (`primary` becomes `ButtonStyle.Primary`); `notes` guides (the BFF function returns the component node in the screen JSON).

## Complete examples

- [`examples/specs/sdui.json`](../examples/specs/sdui.json) (`formatVersion` 12): `string`, `number`, `enum`, `table`, and `ref`; `required`, `default`, `label`, `description`; `allowedChildren` and `requiresOwner`; reference by tag (`dado`) that also accepts free tuples; platforms `android`, `ios`, and `bff` (the Kotlin function that generates the JSON), each with the `repo` of its library, `code` on all component and event types, and the Screens layer with the `Screen` (without `code`).
- [`examples/specs/data-model.json`](../examples/specs/data-model.json) (`formatVersion` 1, no platforms): `date`, `labelField`, `table` with the `data-field` tag and `rowLabel` (each attribute becomes a reference target).
