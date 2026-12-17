---
name: screen-builder
description: Build a screen with the project's own library, review it, and propose it. Use when asked to build a screen from a written request or from a reference image (a screenshot, a mockup), to convert a screen to the project's library, or to change an existing screen.
---

# Build a screen

Turn a request or a reference into a screen made of the project's library components, check it yourself, and send it as a proposal. You never write the project: the person reviews and applies the proposal.

## When to use

- A written request: "a settings screen", "the checkout".
- A reference image (a screenshot, a mockup) to rebuild, convert to the project's library, or take as inspiration.
- A change to a screen that already exists in the project.

Do not use it to map an existing app's code or to write a library: those are other flows of the agent guide.

## The flow

Eight steps, in this order. A step that does not apply is one line in the rationale, not a silent skip. Read the guide section "Building a screen" (`mapping-docs://AGENT-GUIDE.md`, with `read_doc({ doc: "AGENT-GUIDE.md", section: "Building a screen" })`, never the whole guide) for the short form.

### 1. Understand the input

Classify it: a written request, a reference in the same library, a reference in another design system, or a change to an existing screen (`get_container`, `get_marking`, and `get_tree` to read it as the tree that creates it again).

- Ask at most three questions, only for what is missing and changes the screen: the container class or size, the main task, the real content.
- With nobody to answer, assume, and state the assumptions in the rationale.
- When the request conflicts with a rule of the checklist, `open_thread` on the item (see "Findings inform, they never block").

### 2. Read the library

- Applied library: `get_specialization` (tokens, ready-made `containers`, `containerClasses`), `list_components`, `get_library_document`.
- Library not applied yet: `list_components`, `get_component` and `get_library_document` by `path` (the library's folder, absolute or relative to a root of the server: `list_projects` lists the roots), the specialization file itself for what `get_specialization` would give (its `tokens`, `containers`, `containerClasses`), and `apply_specialization` with `file` = the folder first in the batch.
- The fields of every type in one call: `list_components({ project, fields: true })` gives each type with a component its `fields` and `slots` as short lines (`key:type`, `!` when required, `key:enum(a|b)=default`) with the repeated option lists once in `optionSets`, so you do not open the components one by one; `get_component` with `doc: false` leaves the document out when you only need the sheet.
- A document of the server in pieces: `read_doc({ doc })` answers the index of its headings (`slug`, `title`, `bytes`), and `read_doc({ doc, section })` reads one section (a bigger one answers its `subsections`, and a long one is read by `part`); use it instead of loading `AGENT-GUIDE.md` or `COMPONENT-FORMAT.md` whole.
- Several libraries: pick the one meant for screens (types with a component and slots). Ask only when two fit.
- The design guidance: `get_design_guidance({ project })` (or `{ path }` for a library not applied yet). It gives the spacing scale, the screen margin, the type roles and the primary action of each library, each with its `source` (`declared`, `tokens`, `components`, `types`, `default` or `unknown`), and the rules the library added (`lib.<name>`) or changed. Read it before planning. A value that is not `declared` was inferred by the server: use it, and say in the rationale that it is a guess and from where.

### 3. Plan in words before building

Write down, before choosing any component: the sections in reading order, the one primary action, the text hierarchy (at most three levels) and the states the screen needs. Check the plan against the rules of `get_design_guidance` (the design checklist below is the short form).

The library and the project may already hold a structure the plan can start from; these are resources, and you decide with the developer which source to use, or none:

- `list_patterns({ project, query })` lists the screen patterns the library's author wrote (or `{ path }` for a library not applied yet) and the project's own screens, ranked by the question with a `why` per entry; `containerClasses` leaves out what does not apply to the container. A pattern is the library's example of a screen, not a rule.
- `get_pattern({ project, id })` returns one pattern's tree and the tree of each state, in the form `create_tree` takes: on `ui`, `ui/team-list` and its `empty`, `loading` and `error` states.
- `translate_roles({ project, tree })` translates a tree of roles you write (each node says what the part is: `role`, `kind`, `emphasis`, `query`, or a `type`) into the library's types and returns the trees in the form `create_tree` takes, each node with its `source`, and an `unmapped` list of what it found no type for; the content is filled in the returned tree.
- `get_tree` with the `ref` of a project screen returns its tree the same way.

`list_patterns`, `get_pattern` and `translate_roles` read the library and never choose a layout, invent content or create anything; `translate_roles` fills a role the library lacks only with the `otherwise` you wrote. The guide's "Sources of structure for a screen" says what each one reads and returns.

### 4. Choose the components

For each part of the plan, ask `search_components({ project, query })` with the purpose in words ("a field to type an email"). Each match says why it matched (`why`), when to use it and when not (`when`, `whenNot`, `related`), the `values` that give what you asked and what it takes to instantiate it (`slots`, `required`, `examples`, `hasDoc`). Take the first candidate whose `when` fits and whose `whenNot` does not apply; a `role`, `kind` or `emphasis` marked `inferred` is a guess, so say so in the rationale. Then `get_component` on the ones you picked: the description, the document, the fields, the `values` examples and `appliesIn` (it leaves out the component JSON and the `code`; `include: ["component"]` brings the first, only when you need a `gap`, a `padding` or a size). When two or three candidates fit, draw them with the search's `sheet` arguments (`render_catalog`) and choose by looking. A library with no documents still gives the type names, the fields and their options: choose by those, and say in the rationale what the choice rests on.

- Prefer the type whose document says it is meant for the job.
- Never style a generic type to look like another.
- `measure_component` only to choose between two components that could do the same job.
- A search with no match (`matches: []`) is not an answer to build around: read `list_components` before you decide the library has nothing.

Later: a sheet of candidates drawn side by side will replace comparing them by reading.

### 5. Build without geometry

One tree builds the screen: describe each part by its type, its values and its children, with no rectangle, and the library's layout gives every size and position.

- `add_container` with a ready-made size from the library (its `width`, `height` and `background`, or the default of "When the library lacks something") and, when the library has tokens, a token background: `{ "$token": "surface" }`. Give it an alias with `as`.
- One `create_tree` with `container` = that alias and `tree` = the root part, the component with a slot that covers the container; each part is a node, in reading order, under the part that holds it (`children`, and `slot` when the parent has several slots and the first that takes the child is not the one you want). Pass `file` (a `.json` in the scratch folder) instead of `tree` for a large screen.
- A tree has no `rect`: do not compute positions or sizes. A tree with a problem creates nothing and the errors come all at once, each with the `node` that has it (step 6).
- Real content in every `values`, never placeholder text.
- A part that is not a component (a plain marking) goes with `create_marking`, `rect` and a `name`, after the tree. The format is in `mapping-docs://TREE-FORMAT.md`.

Example, the Team screen in `ui/…` (the container and the whole tree):

```json
[
  {
    "op": "add_container",
    "as": "$team",
    "name": "Team",
    "width": 360,
    "height": 800,
    "background": { "$token": "surface" }
  },
  {
    "op": "create_tree",
    "container": "$team",
    "tree": {
      "type": "ui/screen",
      "children": [
        { "type": "ui/app-bar", "values": { "title": "Team" } },
        {
          "type": "ui/column",
          "children": [
            { "type": "ui/search-field", "values": { "placeholder": "Search members" } },
            {
              "type": "ui/list-item",
              "values": {
                "title": "Amara Okafor",
                "subtitle": "Owner",
                "trailing": "chevron"
              }
            },
            {
              "type": "ui/list-item",
              "values": {
                "title": "Jonas Berg",
                "subtitle": "Designer",
                "trailing": "chevron"
              }
            },
            {
              "type": "ui/list-item",
              "values": {
                "title": "Lucia Torres",
                "subtitle": "Engineer",
                "trailing": "chevron"
              }
            },
            { "type": "ui/button", "values": { "label": "Invite member" } }
          ]
        }
      ]
    }
  }
]
```

**The shape of an operation.** `tools/list` names the operations only; `get_operations` lists them with one line each, and `get_operations({ ops: ["create_tree", "arrange_containers"] })` gives the schema of up to 20 of them. An `unknown-field` error lists the `fields` the type accepts: read it, fix the key and plan again.

**A flow of screens.** Lay the containers of a page out with the batch operation `arrange_containers { containers, columns, gap?, origin?, page? }` (row by row, in the order you give) instead of computing rects, and check the links between screens with `get_flow({ project, page? })` (the `nodes` and the `edges` with their ends) and `render_page({ project, page })` (the whole page as one image, with the arrows and the container names); both take `operations`, `operationsFile` or `proposal`, so you see them before anything is applied.

**A prototype in parts.** A call takes at most 1,000 operations and 1,000 tree nodes, so a bigger prototype goes in several `revise_proposal` calls: plan the next part with `plan_changes({ project, proposal, operations })`, which starts from the proposal's proposed state and cites the earlier parts' items by their final references.

### 6. Check and fix, at most three rounds

Each round:

1. `plan_changes` with the batch. Fix until there is no error and `issues.new` is empty (`component-overflow`, `slot-not-accepted`, `slot-full`, `accessible-label-missing`). Every error and every issue of the tree has the `node` that has it (`tree.children[1]`): read `errors[].node` and `issues.new[].node` and fix those nodes (an `invalid-parent` means that parent has no slot for children: pick the layout type that has one; an `unknown-field` or `unknown-option` has the `key`). The answer is compact: it has no `created`, and `aliases` maps each `as` you wrote to the reference of what it created (`ref`, with its `op` and `node`), so cite an item by its alias, and pass `detail: "full"` only when you need the `created` list or the notice list. Read the `warnings` too (`touch-target-small` and `touch-target-overlap`, each with its `rule` and `severity`, and the `node` of a child that did not fit). The plan also shows the new design findings of the containers the batch changed in its `design` key (`must` and `should` counts, the first 5 findings with the rule id, what was measured and what is expected, and a `hint`): read it after every plan. It lists only what the batch introduced, never blocks, and is absent when there is nothing new.
2. `render_container` with the same batch (`operations` or `operationsFile`, `project`, `ref` = the alias; `refs`, 2 to 12 aliases or references, draws several containers of the batch in one call, one image each), once per drawing mode the library declares (the axes of its `tokens`; `drawingMode` `{ "theme": "dark" }` pins one; a library with no tokens has one mode), and look at each image.
3. `audit_container` on the same batch (`operationsFile` or `operations`, `project`, `ref` = the container's alias). It measures the screen against the design rules and answers with the findings (each has its check, rule id, severity, the markings it is about, what was measured and what the rule expects, and a `hint`), the checks it skipped and why (`skipped`), and the modes it read (`drawingModes`: a library with a light and a dark theme has its contrast checked in both). It gives the full list, where the plan's `design` key gives the first new ones, and the contrast in every drawing mode, where the plan reads only the effective one. Read it after every `plan_changes`, never instead of it. A server without `audit_container` gives no audit: go through the checklist below by eye.
4. Go through the design checklist below for what the server does not check.

Loop on `plan_changes` and `audit_container` until no `must` finding is left unexplained and each `should` finding is fixed or explained. Fix and draw again. After the third round, propose with what is still open, listed in the rationale.

Example, the Team screen: after the batch of step 5, `audit_container({ project: "<project>", ref: "$team", operationsFile: "scratch/team.json" })`. If it answers with an `edge-crowded` finding (a field 8 units from the left edge where the screen margin is 16), move that part into the column that has the margin and call again; if it answers with a `contrast-low` finding that fails only in the dark theme, change the color token of that text, not the light one. A `should` finding you decide to keep (an intended offset, say) goes into the rationale with its rule id.

### 7. States

When the screen shows data, build its empty, loading and error states: each is a container named `<Screen> — <state>`, created with `variantOf` set to the main one (the states are linked variants of the same screen) and filled with its own `create_tree`. To start from the main screen, read it with `get_tree` (`ref` = the container; `operations` and `ref` = its `$alias` when it is only in the batch): it returns the tree as the `create_tree` entry that creates it again, so you copy it, change the nodes that differ (the list becomes an empty message, a banner appears) and create it in the new container. Read `omitted` before you copy a tree: what it lists is not in the copy. When the screen needs no state, say why in the rationale.

### 8. Propose with a rationale

`propose_changes` with a `title` and, in `description`:

- the structure chosen and why;
- the assumptions;
- the choices that were not obvious;
- what the checks found, and what was kept and why;
- what was not converted from the reference;
- what the library lacked;
- which values were inferred and from where (their `source`), and the ids of the design rules that shaped the screen (`spacing.proximity`, `lib.list-gap`);
- every finding of `design` or `audit_container` you kept, each with its rule id and the reason (the reviewer reads this list: nothing about the findings is stored in the proposal).

Pass `thread` when the request came from a conversation. Then notify the person and wait for the review (`get_proposal`, `get_proposal_review`); fix the same proposal with `revise_proposal` while nothing has been applied.

## Design checklist

The rules come from `get_design_guidance`, each with an id you can cite in the rationale. This list (version 1) stays as the fallback for a server that lacks the tool. Go through the rules in step 3 and again in step 6, where `audit_container` checks what it can. For a question while building (how much space between cards), call `get_design_guidance` with a `query` or a `topic`.

Marked **(checked)** or **(partly checked)** are the items `audit_container` checks (the code in parentheses), when the server has the tool; go through the others, and the rest of the partly checked ones, by eye.

- Spacing only from the library's tokens. **(checked: `spacing-off-scale`)**
- Related items closer together than unrelated ones. **(checked: `spacing-proximity`, `spacing-inconsistent`)**
- The same screen margin on every edge. **(partly checked: `edge-crowded` looks at the left and right edges)**
- One start edge per column. **(partly checked: `alignment-near-miss` finds edges 1 to 3 units apart)**
- Siblings do not overlap, unless one floats over the others on purpose. **(checked: `overlap`)**
- One primary action per view. **(checked: `primary-action-count`)**
- At most three text levels, and only the library's type roles. **(partly checked: `type-scale` counts the sizes against its `max`, and `text-too-small` the sizes under the minimum)**
- Text contrast of at least 4.5:1 (3:1 for large text). **(checked: `contrast-low`, in each mode of the library)**
- Non-text contrast: the border, fill or icon of an interactive control at least 3:1 against what is around it. **(checked: `contrast-parts-low`, in each mode of the library)**
- Touch targets large enough. **(checked: `touch-target-small`, `touch-target-overlap`)**
- A label on every field and on every icon-only button. **(checked: `accessible-label-missing`)**
- Every state of the data covered.
- Verbs on buttons, and sentence case.

## From a reference image

This section describes the resources you have to work from a reference image and gives tips; it prescribes no step, no order and no default strategy. You decide the strategy with the user: a faithful copy, a conversion to the project's library, or only an inspiration each ask for a different path.

Resources:

- **The reference inside the project.** `add_container` with `file` stores the image as a container, where it can be marked, cropped and compared. `density` says how many image pixels one unit has in a real capture at 2x or 3x. `beside` makes the new container be born next to another one, at the same scale. An image that stays only a file can simply be read.
- **Looking at it.** `get_container_file` returns the whole image. `get_marking_image` returns the crop of one marking (with `padding`), the whole container with the marking outlined (`mode: "context"`), or the marking with its direct children outlined and a legend (`outlineChildren`).
- **Searching the library.** `search_components` answers which types of the library play a role: `query` in words, also filtered by `role`, `kind` and `emphasis`, and each match says why it matched.
- **Seeing the candidates side by side.** `render_catalog` draws the candidates of a search (the `sheet` block of its answer), or a whole library, in numbered cells, so a cell can be named by its number; its legend says where each cell is in the image.
- **Marking an area.** A plain marking (`create_marking` with `container`, `rect` and a `name`) marks an area of the image; who contains whom comes from the geometry. A free annotation (`create_layer`, then `create_annotation` with `layer` and `entries`) keeps notes on it as pairs of key and value, with the keys you and the user choose.
- **Pointing from one marking to another.** `create_arrow` links two markings, also of two containers of the same page, with an optional `name`. `get_marking` lists the arrows that leave and reach a marking, and removing either end removes the arrow.
- **Seeing where two drawings differ.** `render_container` with `compare` draws two sides and returns the regions whose pixels differ; `compare.ref` takes another container of the same project as the other side. It is an exact pixel difference at the call's `zoom`: it says where the pixels differ, not whether the structure is the same.

Tips:

- A component screen is built with `inside`, not with rectangles traced over the pixels.
- When the reference comes from another design system, the role and the structure of each part usually say more than the color or the exact look.
- The rationale of the proposal is a good place to say what had no equivalent and what was left out.

## When the library lacks something

The server infers what the library does not declare and `get_design_guidance` gives the `source` of each value; say what you assumed, from where, and what the library could declare (`get_design_guidance({ path, draft: true })` drafts that section for the library's author). Look in this order and stop at the first that answers:

1. What the library declares.
2. Its tokens.
3. The components themselves: their `gap`, `padding` and sizes, read in `get_component` with `include: ["component"]`.
4. The neutral default.

When the job has no component and assembling does not give it (a banner with a trend line, a bar chart), a third resource sits between assembling and a plain marking with a free annotation: a small library of the project's own pieces, written with the `spec-author` skill (one type and one component file per piece), checked with `validate_library` and applied **in the same batch** (`apply_specialization` with `file` = its folder first, then `create_tree` with its pieces next to the applied library's components). A piece follows the applied library's colors and drawing mode with `{ "$tokenNamed": "primary", "default": "#1E88E5" }` (a literal token name): it is read in the piece's own library first, then in the other applied libraries in `specializations[]` order, and only in a color or font-family position. It takes no number tokens, no `alpha` and no `over`, and outside a project (the Catalog, `validate_library`) the `default` draws. The agent guide ("Changing a project: proposals for review", "The project's own pieces") has a worked example of two pieces. The design guide's last chapter, "Beyond correctness", is reading on identity, emphasis, data visualization and journeys: read it while you plan, and never take it for a rule.

Neutral defaults, version 1:

- Spacing in multiples of 4: 8 between related items, 16 as the screen margin, 24 between sections.
- A 360 x 800 container for a phone request and 1280 x 800 otherwise, with a `#FFFFFF` background.
- The three text levels by the sizes the library's text type offers.

`search_components` says in `libraries[].usage` how many types the library describes with `usage`: when it is low, the answers rest on names and descriptions, so say so in the rationale and name `usage` (when, aliases, emphasis) as what the library could declare.

`list_patterns` lists each library in `libraries` with its number of patterns. A library with `patterns: 0` carries the `hint` `this library declares no screen pattern`: the library lists none, nothing is wrong, and the screen is built from its components as before; a pattern the library could declare is a way to say what a good screen of it looks like.

In the answer of `translate_roles`, each `unmapped` entry gives the reason, up to three `candidates` that fit the place and where the children went (`childrenTo`). What to do with it is yours to decide: another role for the node, one of the candidates, composing the part from other types of the library, or asking the developer; say in the rationale what the library could not give.

No component for a job: assemble it from what the library has. When that is not possible, a plain marking with a free annotation that says what it stands for, and a conversation (`open_thread`) on it.

## Findings inform, they never block

A finding (a design rule, an `audit_container` finding, an audit warning) never stops a proposal. The playbook never refuses to build, and `audit_container` and `plan_changes` never block a proposal either.

- Fix what can be fixed.
- What you keep goes into the rationale, with the reason.
- When the request conflicts with a rule and the developer must decide (two primary actions, for example), `open_thread` on the item and carry on with the rest.
- A `must` rule you go against is handled the same way: a reason in the rationale, or a conversation, and then you carry on.
- Never refuse to build, and never drop a finding in silence.
