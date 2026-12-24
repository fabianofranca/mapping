# Core model

The whole Mapping model on one page, in generic terms, with the format's own word next to each and where its detail is. Read this first, then open only the section you need. It is served as the resource `mapping-docs://MODEL.md`, before every other resource. Examples use the made-up library `ui/`.

## The project

- **Project:** a folder with `mapping.json` and the images. The server reads it; you never write it. To change it you send a **proposal** (`propose_changes`) that the person reviews in the app. `mapping-docs://AGENT-GUIDE.md` "Changing a project: proposals for review".
- **Container:** the top-level object of the canvas: a name, a size, a position and a content that is an image file or a background color. References write it `mapping://<project>/i/<code>`. A container may **mirror** another (`mirrorOf`, schema v36): it shows the original's image or background and markings, takes its size and settings, and holds only its own markings on top. `mapping-docs://FORMAT.md` "Fields of v12 (container)" and "Fields of v36 (mirror containers)".
- **Marking:** a rectangle inside a container, in pixels of that container (never of the window), or on the canvas, in canvas units (a canvas marking has no container). A marking can sit inside another: an **observation** marking takes its parent from the geometry; a **materialized** one (an instance, see below) has a stored parent. An **arrow** is a marking that points from one marking to another. `mapping-docs://FORMAT.md` "Fields of v13 (containment)".
- **Authorship:** a marking and an arrow may carry `created` and `edited` (`{ by?: { name, email }, at }`, schema v31), written only by the app's store; `get_marking` reads them and the MCP never writes them. `mapping-docs://AGENT-GUIDE.md` "Concepts that matter".
- **Tags:** the project may carry `tags` (schema v32), the tags of its tag sets, each `{ id, set, name, color, icon?, description? }`; a `tagSet` field of a type (`set` names the set) holds a list of tag ids, and an id that is no tag of the set stays stored as the `unknown-tag` pending item. A style never holds a `tagSet`. `mapping-docs://FORMAT.md` "Tags (`tags`, v32)".
- **Custom columns:** an annotation or a style may carry `columns` (schema v32): the user's own columns of a `customColumns` table field, each `{ id, name, type }` with `type` `string`, `number` or `boolean`; a table with `sections` may also hold section rows (`{ _id, _section }`). `mapping-docs://FORMAT.md` "Fields of v32".
- **Layer:** a table of annotations of one domain. A free layer holds free-form annotations and lives only while it has some, and it may carry an `icon` (schema v33) that makes it a marker; a specialization layer holds typed ones. `mapping-docs://AGENT-GUIDE.md` "Concepts that matter".
- **Annotation:** the data on a marking, one per layer: free-form key-value pairs, or the typed values of an annotation type. Fields that point to other data are `ref`. `mapping-docs://FORMAT.md` "References (`ref`)".
- **Style:** a named set of values of one annotation type's own fields, kept in the project (`styles` in `get_project`), never in the library. An annotation that uses it follows the style for its **linked** fields until it stores a value of its own (an override), and a **copied** field (a starting text, starting table rows) is written once when the annotation gets the style. The project can also hold **icon packs**. `mapping-docs://AGENT-GUIDE.md` "Styles and settings".
- **Proposal:** the batch of changes you send for review, `mapping://<project>/p/<code>`. Check it with `plan_changes` first; fix it with `revise_proposal` while nothing is applied. `mapping-docs://AGENT-GUIDE.md` "The tools at a glance".

## Component, instance, property, variant, slot

A **specialization** declares annotation types. A type that has a `component` is drawn by that file: a tree of neutral shapes whose attributes read the type's fields. Example: the type `ui/button` has `"component": "components/button.json"`.

| Generic term | The format's word                                      | What it is                                                                                                                                                                                                                                                                                                                                                                                                                       | Detail                                                                                                                                                                                                               |
| ------------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Component    | a type with a `component`                              | The reusable drawing and its fields                                                                                                                                                                                                                                                                                                                                                                                              | `mapping-docs://COMPONENT-FORMAT.md` "What a component is"                                                                                                                                                           |
| Instance     | a **materialized** marking                             | One use of the component in a container; its size comes from the drawing, so you give a position and values, never a `rect` size (to resize it, edit the `number` field its `sizing` reads, listed in `sizeFields`). A plain observation marking is not an instance                                                                                                                                                              | `mapping-docs://AGENT-GUIDE.md` "Assembling a container with components" and, for the size, `mapping-docs://AGENT-GUIDE.md` "Concepts that matter"                                                                   |
| Property     | a field of the type                                    | `string`, `number`, `date`, `enum`, `table` or `ref`; an `enum` has its `options`                                                                                                                                                                                                                                                                                                                                                | `mapping-docs://SPEC-FORMAT.md` "Field"                                                                                                                                                                              |
| Variant      | an `enum` field that the template reads with `$switch` | A `ui/button` with `variant: "filled"` or `"outlined"` is one component with two looks. `accessibility.variants` says the role and label per case, and `code.variants` the code per case. Not to be confused with `variantGroup` (written by the `variantOf` argument of the batch), which links containers that are the same screen in another size or state, `mapping-docs://FORMAT.md` "Fields of v26 (variants of a screen)" | `mapping-docs://COMPONENT-FORMAT.md` "Expressions and conditions"; per case, `mapping-docs://SPEC-FORMAT.md` "Role and label per case (`variants`)" and `mapping-docs://SPEC-FORMAT.md` "Code variants (`variants`)" |
| Slot         | a `slot` node, and `slots` on the type                 | The space where child markings go. The type says what each slot `accepts` and its `max`                                                                                                                                                                                                                                                                                                                                          | `mapping-docs://SPEC-FORMAT.md` "Slots of the type (`slots`)"                                                                                                                                                        |

A slot has an `id` when a component has several; default content is its `fallback`. `mapping-docs://COMPONENT-FORMAT.md` "Several slots and default content".

## Token and mode

A **token** is a named value (a color, a size, a font family), written `{ "$token": "primary" }` where a literal would go, so one change in `tokens` changes every use. The format's word is `tokens` at the root of the specialization.

- **Mode:** a token can have a different value per entry of an **axis**: `axes: { "theme": ["light", "dark"] }`, with the first entry as the default. The project and each container choose one entry per axis with `drawingMode`, and a frame can pin it again inside a drawing. `mapping-docs://SPEC-FORMAT.md` "Design tokens" and `mapping-docs://FORMAT.md` "Fields of v24 (drawing mode axes and background token)".
- A token can be an **alias** of another, a **composite** (named fields), and can carry a `$group` name. `mapping-docs://SPEC-FORMAT.md` "Named values (`formatVersion` 23)".
- **From and to the standard format (DTCG):** `plan_tokens_import` turns DTCG documents into `tokens` and writes nothing; `export_tokens` gives the `tokens` back as DTCG documents. `mapping-docs://SPEC-FORMAT.md` "DTCG documents: import and export".
- Using a token in a drawing: `mapping-docs://COMPONENT-FORMAT.md` "Design tokens". Pinning the mode: `mapping-docs://COMPONENT-FORMAT.md` "Pinned drawing mode".

## Layout

A frame arranges its children with `layout`. The names follow the common flex-and-grid vocabulary; `mapping-docs://COMPONENT-FORMAT.md` "Equivalents in other vocabularies" says what each key is called elsewhere and which foreign names the validator redirects.

| Key        | Where      | Meaning                                                                                                                                                                                    |
| ---------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type`     | `layout`   | `row` or `column` (flex, one direction), `grid`, or `none` (the default: children overlap, each at the top-left or where `align` and `justify` put it, unless its `anchors` say otherwise) |
| `gap`      | `layout`   | Space between items                                                                                                                                                                        |
| `padding`  | `layout`   | Space inside the frame                                                                                                                                                                     |
| `align`    | `layout`   | Alignment across the flow                                                                                                                                                                  |
| `justify`  | `layout`   | Distribution along the flow                                                                                                                                                                |
| `wrap`     | `layout`   | `none` (default), `wrap` or `wrap-reverse`, in a `row` or `column`: items continue on a new line, spaced by `lineGap`                                                                      |
| `lineGap`  | `layout`   | Space between the lines of a wrapping flow                                                                                                                                                 |
| `columns`  | `layout`   | Number of columns of a `grid`; its `rows`, `minColumnWidth` and `span` on a child are in the section "Layouts" below                                                                       |
| `width`    | `node`     | A number (px), `"hug"` (fit the content), `"fill"` (take the free space), `"NN%"`, and `"min-content"` or `"max-content"`                                                                  |
| `height`   | `node`     | The same values as `width`                                                                                                                                                                 |
| `minWidth` | `node`     | A lower limit (with `maxWidth`, `minHeight`, `maxHeight`), applied after `hug` and `fill`                                                                                                  |
| `sizing`   | `instance` | The component's size rule at the file root: a `width` and a `height` rule (px, `fill` or `hug`), next to the initial `size` and the floor `minSize`                                        |
| `anchors`  | `node`     | Edges and centers against the parent; they apply in a `none` frame                                                                                                                         |
| `position` | `node`     | `"absolute"` takes the node out of a `row`, `column` or `grid` flow, placed by its `anchors`                                                                                               |

Details: `mapping-docs://COMPONENT-FORMAT.md` "Layouts: `none`, `row`, `column` and `grid`", `mapping-docs://COMPONENT-FORMAT.md` "Sizing" (the instance and the nodes, and the limits), `mapping-docs://COMPONENT-FORMAT.md` "Anchors (`layout: none`)" and `mapping-docs://COMPONENT-FORMAT.md` "Out of the flow".

## How validation helps

Every check names the **exact path** of the problem, such as `template.layout.justify`, and the message says what is wrong. Run it before you send anything: `validate_library` for a package, `validate_specialization` for one file, `plan_changes` for a batch of project changes. A fix you cannot guess comes with a hint:

- A key or value from another vocabulary is still an error, and the message names the format's own: `unknown key: justifyContent; this format uses layout.justify`, or `; this format writes "flex-start" as start`.
- DTCG pasted into `tokens` says `this looks like a DTCG document: convert it with plan_tokens_import`.
- A plain unknown key says only `unknown key: <key>`: read the section of the key's object.

`mapping-docs://COMPONENT-FORMAT.md` "Validation" lists the component codes; `mapping-docs://AGENT-GUIDE.md` "Errors" lists the server's.

## Where the details are

The resources are whole documents; to read only the part a topic needs, call the `read_doc` tool (`doc` is the file name, such as `AGENT-GUIDE.md`): without `section` it answers the index of the `##` and `###` headings with each slug and its bytes, and with `section` (a slug or a title) that heading with its subsections, in at most 60,000 bytes. The sections below are the titles `read_doc` takes.

| Topic                                        | Resource and section                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| What each tool gives                         | `mapping-docs://AGENT-GUIDE.md` "The tools at a glance"                |
| Building a screen from a request or an image | `mapping-docs://AGENT-GUIDE.md` "Building a screen"                    |
| Writing a library                            | `mapping-docs://AGENT-GUIDE.md` "Writing a library"                    |
| Importing tokens from DTCG                   | `mapping-docs://AGENT-GUIDE.md` "Importing design tokens (DTCG)"       |
| The fields of `mapping.json`                 | `mapping-docs://FORMAT.md` "Field reference"                           |
| Arrows                                       | `mapping-docs://FORMAT.md` "Fields of v13 (arrows)"                    |
| Perspectives                                 | `mapping-docs://FORMAT.md` "Fields of v16 (perspectives)"              |
| Pending items of an annotation               | `mapping-docs://AGENT-GUIDE.md` "Reading an annotation"                |
| Annotation types and fields                  | `mapping-docs://SPEC-FORMAT.md` "Field"                                |
| Validating a library                         | `mapping-docs://SPEC-FORMAT.md` "Library validation"                   |
| The slot node                                | `mapping-docs://COMPONENT-FORMAT.md` "`slot`"                          |
| Role and label per case                      | `mapping-docs://SPEC-FORMAT.md` "Role and label per case (`variants`)" |
| Code per case                                | `mapping-docs://SPEC-FORMAT.md` "Code variants (`variants`)"           |
| Comments anchored to items                   | `mapping-docs://COMMENT-FORMAT.md` "Anchors"                           |
| The design rules                             | `mapping-docs://DESIGN-GUIDE.md`                                       |
| Any section of a large document, by slug     | `read_doc({ doc, section })`; its index is `read_doc({ doc })`         |
