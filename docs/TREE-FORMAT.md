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

## What a tree creates

The project a valid tree leaves equals the one left by this list of `create_marking` operations, in pre-order (a node before its children, the children in the order of `children`):

- the root: a `create_marking` with the type, the values, the name and its position: `container` and `at`, or `inside` and the root's `slot`;
- each other node: a `create_marking` with `inside` its parent, its `slot` and no `rect`.

So the parents, the slots, the order among siblings, the values, the names, the layers and the notes are those of `create_marking`: the model creates each node through the same rule, so the equality holds by construction.

- **A tree with a problem creates nothing:** the project comes back as it was and no alias is defined for the tree.
- **Pending items are not problems.** A slot that does not take the child's type or is full, a required field left empty and a component that overflows are the same pending items as for `create_marking`.

## Problems

A tree is checked in two passes, and either way a tree with a problem leaves the project as it found it.

1. **The first pass** checks every node without creating anything: the shape, the type, the simple values, the slots and the aliases (the rows of a table and the references between nodes are checked as the node is created, in the second pass). It uses the model's own checks, so it never refuses what `create_marking` accepts.
2. **The second pass** creates the nodes. It goes on past a node the model refuses: that node's subtree is skipped and its siblings continue, so every refusal of one run comes at once.

Every problem has the node path (`node`), the code the same problem has in `create_marking` and a message. No new error code exists. A problem about the operation's own arguments (`container`, `inside`, `at`, the limits) has no `node`.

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

## Limits

- A tree has at most **1,000 nodes** and **32 levels** (the root is the first).
- Over a limit is the operation's `invalid-arguments`, with the count and the limit, and nothing of that tree is created. A tree over both limits lists both.
- A tree counts as one operation in the operation limits of a batch.
- The trees of **one batch** have together at most **5,000 nodes** in `plan_changes` and in the renders and previews, and at most **1,000 nodes** in `propose_changes` and `revise_proposal`. The operation that goes over gets `invalid-arguments` with the count and the limit, and nothing of it is created. A valid `plan_changes` whose trees add up to more than 1,000 nodes has a `hint` that says `propose_changes` takes at most 1,000 and that the batch must be split.
- To build more than a tree holds, split it into trees of its own, each with `inside` the marking that receives it.

## Compatibility

The tree carries no version number, as the tree of `import_measured` does not: it is an argument of the MCP, so the MCP version governs it. Keys are only added, and an unknown key is refused, so an older server refuses a tree with a newer key instead of dropping the key in silence. A file read as a tree holds the root node itself, with no wrapper.

A stage that needs a new key adds it here, in the table of "The node".
