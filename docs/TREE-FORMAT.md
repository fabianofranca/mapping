# Intent tree format

An **intent tree** describes a screen by what it is made of, not by where things go: each node is an annotation type of an applied library, its values and its children, with no geometry. The model creates every node as an instance of the type's component, exactly as a list of `create_marking` operations would, and the library's layout decides the sizes and the positions.

A tree is an argument of the MCP, not a file the app reads: it carries no version number, and the MCP version governs it (see "Compatibility"). Everything on this page is generic: the examples use the types of a library called `ui`, but any library with components works the same way, and a tree can mix the types of several applied libraries.

## The node

A tree is its root node. A node is an object with these keys and no others:

| Key            | Value          | Meaning                                                                                                                                                                                                                                                                                                                                          |
| -------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type`         | text, required | The annotation type, as in `create_marking`'s `annotation.type`: `specId/typeId`, a `typeId` or the type's name. It must have a component.                                                                                                                                                                                                       |
| `values`       | object         | The type's fields, as in `create_marking`'s `annotation.values`: simple values, table rows and references as `{ "annotation": "$alias", "key": "…" }`. A field left out is born as in `create_marking`. An empty value (`null`, or `""` in a simple field) is accepted and leaves the field empty; a table field takes `null` or a list of rows. |
| `name`         | text or `null` | The marking's name.                                                                                                                                                                                                                                                                                                                              |
| `slot`         | text           | The `id` of the parent's slot that receives this node. On the root it applies only when the tree goes `inside` a component with slots.                                                                                                                                                                                                           |
| `as`           | text, `$name`  | The alias of the marking.                                                                                                                                                                                                                                                                                                                        |
| `annotationAs` | text, `$name`  | The alias of the annotation.                                                                                                                                                                                                                                                                                                                     |
| `children`     | list of nodes  | The children, in order. An empty list is the same as none.                                                                                                                                                                                                                                                                                       |
| `ref`          | text           | The reference of an existing instance, in any form the batch's marking items take (reference, code, id or `$alias`). It is valid only in `update_tree`, where it says which instance the node updates. In `create_tree` it is `invalid-arguments` at that node: "`ref` names an existing instance: use update_tree to change it".                |

Only a type whose component has a slot takes `children` (a column, a row, a screen). A `slot` names one of the parent's slots; without it the child goes to the first slot of the parent that takes its type and is not full, as in `create_marking` with `inside`.

```json
{
  "type": "ui/screen",
  "as": "$root",
  "children": [
    { "type": "ui/app-bar", "slot": "top", "values": { "title": "Team" } },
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
        { "type": "ui/button", "values": { "label": "Invite member" } }
      ]
    }
  ]
}
```

A key a node does not have is a problem of that node. The message of `rect` says that a tree carries no geometry: the size comes from the type and the position from the parent's slot. Only the root has a start point, the operation's `at`.

**The node path** names a node in every message: `tree` is the root and `tree.children[1].children[0]` is the first child of the root's second child.

## The operation

A tree is the argument of one batch operation, `create_tree`, accepted by `plan_changes`, `propose_changes`, `revise_proposal` and the render and perspective previews. It creates the whole tree in one operation, with the place of its root:

| Argument    | Value                           | Meaning                                                                                                                                                                                                         |
| ----------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `container` | reference, id or `$alias`       | The container that receives the tree. Exactly one of `container` and `inside`: both, or neither, is `invalid-arguments`, with no `node`.                                                                        |
| `inside`    | reference, id or `$alias`       | The marking that receives the root: an observation marking, or a component with a slot.                                                                                                                         |
| `at`        | `{ "x", "y" }`, optional        | The root's top-left corner, in container pixels (see "Where the root goes").                                                                                                                                    |
| `tree`      | the root node, an inline object | The tree itself (see "The node"). Exactly one of `tree` and `file`.                                                                                                                                             |
| `file`      | path to a `.json` file          | A `.json` inside the roots or the scratch folder, holding the root node itself. Not a `.json`, or invalid JSON, is `invalid-arguments`; a path outside the roots gets the path errors, as in `import_measured`. |

The operation takes no other key: `as`, `rect`, `near`, `anchor`, `page` and `source` are refused by the schema, as any other key is.

```json
{
  "op": "create_tree",
  "container": "$screen",
  "at": { "x": 0, "y": 0 },
  "tree": {
    "type": "ui/screen",
    "as": "$root",
    "children": [
      { "type": "ui/app-bar", "slot": "top", "values": { "title": "Team" } },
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
          { "type": "ui/button", "values": { "label": "Invite member" } }
        ]
      }
    ]
  }
}
```

Here `$screen` is the `as` of an earlier `add_container` in the batch.

- **Where the root goes.** With `container`, the root starts at `at` (`{ "x", "y" }`, container pixels), by default the container's corner `{ "x": 0, "y": 0 }`, so a root with a `fill` axis takes the room to the container's far edge. With `inside` an observation marking, `at` is optional: without it the root is born centered in the target. With `inside` a component with a slot, `at` is ignored: the slot's layout decides, and the report has an `ignored-argument` warning with `node: "tree"`.
- **The root asks for no size,** so it gets no note about an ignored one.
- **Aliases.** A node's `as` and `annotationAs` become aliases of the batch once the node is created: a later node of the tree and the later operations of the batch can cite them. A node cannot cite an alias declared further on (`unknown-alias`). An alias is a name like `$name` (letters, digits, `_` and `-`), free in the batch and in the tree. When a tree fails, every alias it declares (`as` and `annotationAs`) is unavailable: a later operation that cites one gets `alias-unavailable`.
- **The report.** The batch's report of a tree has:
  - `created`: one entry per marking and per annotation of the tree, with `op`, `kind`, `ref`, `parent`, `container`, `alias` and `node`;
  - `issues.new`: an entry of an annotation the tree created gains `op` and `node`; pending items (`slot-full`, `slot-not-accepted`, `required-empty`) stay pending items, not errors;
  - `warnings`: an entry that comes from a node (an ignored `at`, a child that did not fit) gains `node`;
  - `summary`: one line per tree, `Create the tree "<container or parent path> › <root name or type name>" (<n> instances, <l> levels)`, with no rectangle.
- **Errors.** Each problem of a tree is one entry of the batch's `errors`: `{ index, op: "create_tree", node, code, message, … }`, with the details of the problem spread in (for example `detail.slots`, the parent's slots, for a `slot` the parent lacks; `key` for a field or an option). The `node` is the path of the node; an entry about the operation's own arguments has none.
- **Layout and cancellation.** `create_tree` is not on the batch layout's blind list: the pending trees are laid out before it runs, because a root placed by `container` reads geometry. Nothing is laid out between the nodes of the tree; the whole tree is laid out once, at the next flush. Its creation is cancellable between nodes, and a cancelled request creates nothing.
- **The "did not fit" note.** A list of `create_marking` operations can give "the marking did not fit in the slot of X: enlarge the component", because the list is laid out between its operations. A tree does not give that note for a node that fits after the final layout; a slot that is really full still gives its `slot-full` pending item.
- **Proposals.** A proposal stores the operation as it stores any other: an inline tree whole, a `file` by its path. The review reads the changes, not the operations.

### Updating a tree (`update_tree`)

`update_tree` applies an edited tree to the subtree it was read from, so the instances that stay keep their identity: their marking and annotation ids, conversations, code links, references from other annotations and place in the review. It is accepted by `plan_changes`, `propose_changes`, `revise_proposal` and the render and perspective previews, and it takes `marking`, and `tree` or `file`, and no other key (`container`, `inside`, `at`, `as` and `rect` are refused by the schema).

```json
{
  "op": "update_tree",
  "marking": "mapping://screens/m/3f2a9c1e",
  "tree": {
    "ref": "mapping://screens/m/3f2a9c1e",
    "type": "ui/screen",
    "children": [
      {
        "ref": "mapping://screens/m/7b01d4aa",
        "type": "ui/app-bar",
        "values": { "title": "Members" }
      },
      { "type": "ui/button", "values": { "label": "Invite member" } }
    ]
  }
}
```

- **`marking`** is the root of the subtree: a **materialized** marking (an instance of a type with a component), in any form the batch's marking items take. An observation marking is `invalid-arguments` (the message says that `get_tree` of it lists the roots inside it), and an arrow is refused as `update_marking` refuses it. **One subtree per operation:** a screen with several trees takes one `update_tree` per root (`get_tree` of the container gives each `root`).
- **`tree` or `file`**, exactly one, with `create_tree`'s rules (a `file` is a `.json` inside the roots or the scratch folder, holding the root node).
- **The match.** The members of the subtree are the root and every materialized descendant that `get_tree` of the root puts in its tree. A node with `ref` updates that member. A node without `ref` creates a new instance as `create_tree` creates a non-root node. A member that no node cites is **removed** with its descendants, as `delete_marking` removes them. What `get_tree` leaves out (`omitted`: observation markings, children outside a slot and their subtrees) is never removed for not being cited: it goes only with a removed ancestor, and the report counts it.
- **The node is the whole instance.** A matched instance takes what its node says, read the way `get_tree` writes it. A field the node leaves out takes the value a creation would give, so a tree read back and sent unchanged changes nothing; a field whose new value equals the resolved one is not written, so a linked style field stored empty stays empty and linked. A node without `name` clears the name. A table whose rows equal the stored ones (cells compared without `_id`, in order) is left as it is; otherwise a row at an index the stored table also has keeps its `_id`, so a reference to the second row still points at the second row, rows past the stored count are new and stored rows past the node's count are removed. A reference value resolves as in `create_tree`.
- **What a matched instance keeps beyond its node:** its marking id and the id of the annotation that draws it, its conversations, its code links, its other annotations, the properties of the `properties` omission (`source`, `anchor`, `locked`, `needsReview`, `decorative`, the annotation's name) and its omitted children, which stay under it.
- **The type does not change.** A node whose `type` resolves to another type than its instance's is `invalid-arguments` at that node ("a matched instance keeps its type; drop `ref` to create a new instance (the old one is then removed)").
- **Parents, slots and order.** A matched instance's parent is its parent node's marking, and its slot is the node's `slot` or, without one, the slot a creation would pick. A member under another parent node moves there with its descendants, with the stored parent and slot, as `update_marking` with `parent` and `slot` does, and an inversion (a member moved under one of its former descendants) is applied, not refused. Siblings follow the order of `children`, slot by slot. The root keeps its stored parent and its place in the container; its `slot` may name another slot of that same parent, and a `slot` on a root with no stored parent is `invalid-arguments`. A **locked** instance that would move is `locked` at its node; values and names of a locked instance still change, since the lock is on the geometry.
- **Aliases.** `as` and `annotationAs` on a matched node become aliases of the existing marking and annotation; on a new node they work as in `create_tree`. A failed update defines none: `alias-unavailable` for the later operations.
- **Layout and cancellation.** Like `create_tree`, it is not on the layout's blind list: the pending trees are laid out before it, and the subtree is laid out once at the next flush. It can be cancelled between nodes, and a cancelled update changes nothing.
- **The report.**
  - `summary`: `Update the tree "<container or parent path> › <root name or type name>" (<u> updated, <c> created, <r> removed, <k> unchanged)`, where `<r>` counts the topmost removed members;
  - `created`: the new nodes' entries, as `create_tree`'s (with `op`, `node` and `alias`);
  - `treeUpdates` (only when the batch has an `update_tree`): one entry per operation, `{ op, root, updated: [{ ref, node, changed }], removed: [{ ref, name, type, descendants, omitted }], unchanged }`. `changed` lists `values.<key>` per field, `name`, `slot`, `parent` and `position`; `removed` lists the topmost removed members, `descendants` counts what went with each one and `omitted` counts the omitted items among them;
  - `warnings`, `issues.new` and the pending items of a node carry its `node`, as for `create_tree`.
- **Two equalities** hold, and the tests pin them on both shared screen libraries. `update_tree` of a subtree with the tree `get_tree` read with each node's `ref` changes nothing (`computeChanges` is empty, and the summary says 0 updated, 0 created, 0 removed); and every member a node cites keeps its marking and annotation ids.
- **Proposals.** The operation is stored as `create_tree` is: an inline tree whole, a `file` by its path. The review reads the changes, which `computeChanges` takes by id, so each kept instance is an `update` (and a `position` when its place among siblings changed), never a removal plus a creation.

## What a tree creates

The project a valid tree leaves equals the one left by this list of `create_marking` operations, in pre-order (a node before its children, the children in the order of `children`):

- the root: a `create_marking` with the type, the values, the name and its position: `container` and `at`, or `inside` and the root's `slot`;
- each other node: a `create_marking` with `inside` its parent, its `slot` and no `rect`.

So the parents, the slots, the order among siblings, the values, the names, the layers and the notes are those of `create_marking`: the model creates each node through the same rule, so the equality holds by construction.

- **A tree with a problem creates nothing:** the project comes back as it was and no alias is defined for the tree.
- **Pending items are not problems.** A slot that does not take the child's type or is full, a required field left empty and a component that overflows are the same pending items as for `create_marking`.

## Reading a tree

`get_tree` is the way back of `create_tree`: it reads the materialized trees of a screen and gives each one as the `create_tree` entry that creates it again, so a tree that was read can be edited and written back. It is read-only and takes `ref`, `project?`, `refs?` and the preview arguments of `get_perspective` (`proposal?`, `operations?`, `operationsFile?`).

- **What `ref` names.** A container: every tree in it, in the order of the markings. A materialized marking: the subtree rooted at it, whether or not it is the root of its tree. An observation marking: the trees whose root is inside it. A marking on the canvas is `canvas-marking` (a tree lives in a container) and an arrow is `arrow`.
- **The response.** `container` (the container the target is in) and `trees`, one entry per tree: `root` (the root marking), `container`, `nodes`, `tree`, `omitted`, and:
  - `at`: the root's top-left corner, for a root with no stored parent, or one inside an observation marking;
  - `inside`: the marking that holds the root, for a root or subtree whose stored parent is a marking;
  - `refs` (only with `refs: true`): each node path (`tree`, `tree.children[0]`) mapped to its marking's reference, to change an instance with the other operations;
  - `nodeRefs: true` writes `ref` on each node of `tree` instead: the reference of its marking, taken from the entry's node paths (so the tree carries it and no map is needed; `refs: true` still adds its map). The tree read with `nodeRefs` is `update_tree`'s input, and a read without it stays `create_tree`'s (decision 8 of #3609). It works in a preview too (`operations`, `proposal`);
  - `omittedMore`: how many omissions the cap of 50 left out (see "What a tree does not carry");
  - `warning`: a tree above 1,000 nodes or 32 levels comes whole (a screen built with several trees `inside` one another can be bigger or deeper than one tree holds), with a warning that it must be split to be created again.
- **The tree is valid input.** `tree` uses only the keys of "The node" and never carries aliases: a node has its `type`, and `name`, `values`, `slot` and `children` only when there is something to say. A node with no value to list has no `values` key, and a node without a name has no `name`. The children come in the stored order among siblings.
- **`slot`.** A child carries `slot` only when its parent has more than one slot and the placement a creation uses would not pick the child's own slot (the first slot that takes the child's type and still has room, counting the siblings before it). That is the smallest form that creates the same placement, so a tree written without `slot` reads back without it. The root of a subtree read from inside a parent with several slots always carries its `slot`, because there is no earlier sibling to count.
- **`values` are the smallest set that creates the same instance.** A field appears only when a creation without it would give another value: a creation gives a field its `default`, or the component's `preview` for a required field without a `default`, or leaves it empty. The creation and the reader share one function for "the values an instance is born with" (`bornValues`, `src/model/componentMarkings.ts`), so they cannot drift. A stored empty value that a creation would fill appears as `null`. A table comes as its rows without `_id`. A reference comes as `{ "annotation": "<mapping:// reference>", "key"?, "row"?, "entry"? }` of its stored target.
- **Preview.** With `operations` or `operationsFile` the tree is read as the batch would leave it, with `proposal` as an open proposal would, and with both, the batch over the proposal (the rules of `get_perspective`). `ref` may be the `$alias` of a container or marking the batch creates; the response carries `preview` (and `alias`, `provisional: true`), an invalid batch is `invalid-batch`, and nothing is written.
- **Round trip.** For every tree `get_tree` returns with an empty `omitted`, the `create_tree` of its entry in an empty container of the same size is valid, gives every node the same rectangle, and `get_tree` of the result returns the same `tree`.

## What a tree does not carry

`get_tree` says what it leaves out instead of dropping it in silence: each entry's `omitted` lists `{ reason, ref, node?, keys? }` (`ref` is the marking; `node` the tree node it is attached to, when there is one), at most 50, then `omittedMore` counts the rest.

| `reason`       | What it is                                                                                                                                                                                                                                           | In the tree?                   |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `observation`  | An observation marking under a member of the tree (it needs a `rect`).                                                                                                                                                                               | No.                            |
| `outside-slot` | A materialized child that is in no slot of its parent: the parent's component has no slot, or the stored slot does not exist. Its rectangle places it.                                                                                               | No, nor its subtree.           |
| `position`     | A child of a plain `none` slot, which keeps an offset of its own.                                                                                                                                                                                    | Yes, without the offset.       |
| `annotations`  | The marking has other annotations besides the one that draws it.                                                                                                                                                                                     | The node, without them.        |
| `properties`   | The marking has a `source`, an `anchor`, a lock, a "needs review" mark, a `decorative` that differs from its type's, or its annotation has a name (`keys` lists which: `source`, `anchor`, `locked`, `needsReview`, `decorative`, `annotationName`). | The node, without them.        |
| `reference`    | A reference value points at an annotation of this same tree: a copy would still point at the original (`keys` lists the fields).                                                                                                                     | Yes, pointing at the original. |

Arrows and conversations are not part of a marking and are not listed.

## Problems

A tree is checked in two passes, and either way a tree with a problem leaves the project as it found it.

1. **The first pass** checks every node without creating anything: the shape, the type, the simple values, the slots and the aliases (the rows of a table and the references between nodes are checked as the node is created, in the second pass). It uses the model's own checks, so it never refuses what `create_marking` accepts.
2. **The second pass** creates the nodes. It goes on past a node the model refuses: that node's subtree is skipped and its siblings continue, so every refusal of one run comes at once.

Every problem has the node path (`node`), the code the same problem has in `create_marking` and a message. An `unknown-field` also has `fields`, the names the type accepts. No new error code exists. A problem about the operation's own arguments (`container`, `inside`, `at`, the limits) has no `node`.

| Problem                                                                                                                                                                            | Code                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| A node that is not an object, an unknown key (`rect` included), a key of the wrong type, `children` that is not a list                                                             | `invalid-arguments`                                |
| A `type` that no applied library has, or that more than one has                                                                                                                    | `unknown-type`, `ambiguous-type`                   |
| A type without a component, or whose component the catalog lacks: the message says to create that marking with `create_marking` and a `rect`                                       | `invalid-arguments`                                |
| A field the type does not have, a value of the wrong kind, an option outside the field's `options` (each with `key`)                                                               | `unknown-field`, `invalid-value`, `unknown-option` |
| A `slot` the parent does not have (`detail.slots` lists the parent's), or a `slot` on a root without `inside`                                                                      | `invalid-arguments`                                |
| `children` on a node whose component has no slot: one problem, at the parent, with the number of children                                                                          | `invalid-parent`                                   |
| A malformed alias, or one repeated in the tree or already used in the batch                                                                                                        | `invalid-alias`, `duplicate-alias`                 |
| Whatever the model refuses when it creates the node (a reference value that does not resolve, an `inside` target that cannot hold the root, a `slot` under an observation marking) | the code and message of `create_marking`           |

At most 100 problems are listed per tree. Past that, one last `invalid-arguments` problem says how many were left out (`omitted`): fix these and run it again.

### Problems of an update

`update_tree` has the two passes of the creation and every problem of `create_tree`'s first pass, on every node (shape, type, values, slots, aliases). Its own problems, each at its node and with no new code:

| Problem                                                                                                      | Code                |
| ------------------------------------------------------------------------------------------------------------ | ------------------- |
| A `ref` that does not resolve                                                                                | `not-found`         |
| A `ref` outside the members (an instance of another tree, an omitted observation marking, the root's parent) | `invalid-arguments` |
| The same `ref` on two nodes (at the second)                                                                  | `invalid-arguments` |
| A root `ref` other than `marking` (at `tree`)                                                                | `invalid-arguments` |
| A node whose `type` differs from its instance's                                                              | `invalid-arguments` |
| A matched instance that would move while locked                                                              | `locked`            |
| `marking` that is not a materialized marking, or `tree` and `file` both or neither (no `node`)               | `invalid-arguments` |

The second pass goes on past a node the model refuses, as `create_tree`'s does. An operation with a problem changes nothing, and its aliases become unavailable (`alias-unavailable`) for the later operations. At most 100 problems are listed per tree.

## Limits

- A tree has at most **1,000 nodes** and **32 levels** (the root is the first).
- Over a limit is the operation's `invalid-arguments`, with the count and the limit, and nothing of that tree is created. A tree over both limits lists both.
- A tree counts as one operation in the operation limits of a batch.
- The trees of **one batch** have together at most **5,000 nodes** in `plan_changes` and in the renders and previews, and at most **1,000 nodes** in `propose_changes` and `revise_proposal`. The operation that goes over gets `invalid-arguments` with the count and the limit, and nothing of it is created. A valid `plan_changes` whose trees add up to more than 1,000 nodes has a `hint` that says `propose_changes` takes at most 1,000 and that the batch must be split.
- `update_tree` has the same limits, and every node of the update counts in the batch's budget of nodes, matched or new.
- To build more than a tree holds, split it into trees of its own, each with `inside` the marking that receives it.
- To build **more than 1,000 nodes in all as one proposal**, send it in parts: the limit is per call, so `propose_changes` takes the first part and each `revise_proposal` adds another (at most 1,000 nodes each), planned beforehand with `plan_changes` and `proposal`, which starts from the proposal's whole proposed state and cites the earlier parts' items by their final references. A valid `plan_changes` over a proposal whose trees add up to more than 1,000 nodes has a `hint` that says `revise_proposal` takes at most 1,000 per call.

## Role trees

A **role tree** is the input of the MCP tool `translate_roles` (stage #3591): a tree whose nodes say what each part is, not which type draws it. The tool translates it, for the libraries in scope, into an intent tree that `create_tree` takes. A role tree is not stored anywhere and not read by the app, and it carries no version number; the server has no list of kinds of screen: what a node names is what the libraries are asked for. The tool's arguments and errors are in `docs/MCP.md`, "Role trees (`translate_roles`)".

### The node of a role tree

A node has these keys, and any other key is a problem of that node:

| Key         | Value                                                                                      | Meaning                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `role`      | An accessibility role, except `none` (the roles of `docs/SPEC-FORMAT.md`, "Accessibility") | What the part is to the user.                                                                                             |
| `kind`      | A component kind (the vocabulary of `docs/MCP.md`, "Component search")                     | What the part is in the layout (`screen`, `list`, `list-item`, `row`…).                                                   |
| `emphasis`  | `high`, `medium` or `low`                                                                  | The emphasis wanted. It orders the candidates and never excludes one.                                                     |
| `query`     | Text, 1 to 200 characters                                                                  | Words that order the candidates, read like the `query` of `search_components`.                                            |
| `otherwise` | 1 to 3 alternatives, each `{ role?, kind?, emphasis?, query? }` or `{ type }`              | What to use, in order, when no type fits the node. The only way a substitute enters the answer.                           |
| `type`      | A type of a library in scope, `<specId>/<typeId>` or a bare id                             | A type the caller already chose. It excludes `role`, `kind`, `emphasis`, `query` and `otherwise`, and may carry `values`. |
| `values`    | An object                                                                                  | Only with `type`: copied to the result as written (`create_tree` checks them).                                            |
| `name`      | Text                                                                                       | The marking's name, copied to the result.                                                                                 |
| `children`  | A list of nodes                                                                            | The children, in order.                                                                                                   |

A node has `type`, or at least one of `role` and `kind` (with both, the type must have both). A role node has no `values` (the caller does not know the fields of the type yet), and no node has a `slot` (the translation places the child) or any geometry. The limits are the tree's own: 1,000 nodes and 32 levels.

### The steps of the translation

Node by node, from the root down, in code that is pure and deterministic (`src/model/roleTree/`): the same input gives the same answer.

1. **The candidates** are the types with a component, of the libraries in scope, whose profile (the one `search_components` reads) has the node's `role` and `kind`, and that `containerClasses` does not leave out. The parent's library comes first, then the others in the applied order; inside a library, the file order.
2. **`emphasis` and `query` order, they never exclude.** The types whose profile has the wanted emphasis level come first, then the ones the `query` scores higher.
3. **The fit.** A node with children needs a type whose component has a slot. Under a translated parent, the type must be accepted by a slot of the parent that is not full.
4. **The first candidate that fits is the node's type.** The node of the result is `{ type: "<specId>/<typeId>", values?, slot?, name?, children? }`: `values` holds the option of the wanted emphasis level when the profile reads emphasis from a field, and `slot` is given when the parent's component has more than one slot.
5. **No candidate fits:** each alternative of `otherwise` goes through steps 1 to 4, in order. The first that fits gives the node, and the answer marks it as a substitute (`substituteFor`).
6. **Still nothing:** the node goes to `unmapped` and leaves the tree. Its children are translated as children of the nearest translated ancestor, and the children of an unmapped root become roots, so the answer may hold more than one tree.

A `type` node is kept when a library in scope has that type with a component (`source: "given"`) and it passes the fit of step 3; otherwise it is `unmapped` with the reason `unknown-type`.

**The kind `screen`, read from the structure.** When no type of a library is `screen` by its name or its declaration, the types of that library whose component's root `sizing` is the literal `fill` on both axes and whose template has a slot count as that kind, with `source: "structure"`. It is the test the design audit uses to find the root of a screen. No other kind or role has a structural reading, and the server has no list of kinds of screen.

### The answer

| Key         | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trees`     | `[{ tree, nodes, from }]`: each `tree` is a valid `tree` of `create_tree` (only the keys of "The node"), `from` is the path of its root in the role tree.                                                                                                                                                                                                                                                                                                                         |
| `mapped`    | One entry per node kept: `node` (its path in the role tree), `to` (its path in the answer), `type`, `source` (`declared` and `inferred` say which words of the library's profile gave the role or kind, `structure` and `given` are above), `substituteFor` (what the node asked for, when an alternative of `otherwise` was used), `emphasis` (`{ asked, applied }`, `applied: false` when the type has no such level) and `alternatives` (up to two other candidates that fit). |
| `unmapped`  | One entry per node left out: `node`, `wanted`, `reason` (`no-type`, `no-slot`, `not-accepted` or `unknown-type`), `candidates` (up to three types that fit the place, each `{ type, name, why }`; it may be empty) and `childrenTo` (the path, in the answer, of the node that received its children, or `null`).                                                                                                                                                                 |
| `types`     | One entry per type used, `{ type, name, fields, slots }`, to fill the content without one read per type.                                                                                                                                                                                                                                                                                                                                                                          |
| `counts`    | `{ nodes, mapped, substituted, given, unmapped }`.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `libraries` | The libraries in scope, `[{ spec, name }]`.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `hint`      | Only when `unmapped` is not empty: `<n> node(s) had no type: see "unmapped" (candidates, and where their children went)`.                                                                                                                                                                                                                                                                                                                                                         |

The tool fills no content: the tree is a starting point, and the caller adds the `values` of each node before or after `create_tree`.

### An example

A role tree for a list screen, with no type named:

```json
{
  "kind": "screen",
  "children": [
    { "kind": "app-bar" },
    { "role": "searchbox" },
    {
      "kind": "list",
      "children": [
        { "kind": "list-item" },
        { "kind": "list-item" },
        { "kind": "list-item" }
      ]
    },
    { "role": "button", "emphasis": "high" }
  ]
}
```

On `ui` (which declares its roles, kinds and emphasis) the answer has one tree and every node mapped, 8 of 8:

```json
{
  "type": "ui/screen",
  "children": [
    { "type": "ui/app-bar", "slot": "top" },
    { "type": "ui/search-field", "slot": "content" },
    {
      "type": "ui/list",
      "slot": "content",
      "children": [
        { "type": "ui/list-item" },
        { "type": "ui/list-item" },
        { "type": "ui/list-item" }
      ]
    },
    { "type": "ui/button", "values": { "variant": "primary" }, "slot": "content" }
  ]
}
```

On a library that declares nothing (types only, read by their names) the same role tree gives the tree it can build, and the rest in `unmapped`: the root comes by `structure` (`pane`); the `searchbox` has no type (its `candidates` is empty); the `list` has none either, so its three items are placed under the nearest translated ancestor (its `childrenTo` is `trees[0].tree`) and its `candidates` lists the types with a slot that could hold it; and the button carries the option of its emphasis level:

```json
{
  "type": "blocks/pane",
  "children": [
    { "type": "blocks/header" },
    { "type": "blocks/entry" },
    { "type": "blocks/entry" },
    { "type": "blocks/entry" },
    { "type": "blocks/action", "values": { "tone": "solid" } }
  ]
}
```

with `counts` `{ nodes: 8, mapped: 6, substituted: 0, given: 0, unmapped: 2 }` and the `hint` `2 node(s) had no type: see "unmapped" (candidates, and where their children went)`. Writing `"otherwise": [{ "role": "textbox" }]` on the search node, and `"otherwise": [{ "kind": "column" }]` on the list node, gives them a substitute when a library has one, and the answer marks it with `substituteFor`.

## Compatibility

The tree carries no version number, as the tree of `import_measured` does not: it is an argument of the MCP, so the MCP version governs it. Keys are only added, and an unknown key is refused, so an older server refuses a tree with a newer key instead of dropping the key in silence. A file read as a tree holds the root node itself, with no wrapper.

A stage that needs a new key adds it here, in the table of "The node".
