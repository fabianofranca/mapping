# Update an existing subtree — [Não lançado] (épico `epic/subtree-update`, PR #4965, MCP 0.122.0, schema v30 unchanged)


## Adicionado

- A new batch operation `update_tree` applies an edited intent tree to the subtree it was read from: a node with the new node key `ref` updates that instance and keeps its ids, conversations and code links, a node without `ref` creates one, and a member no node cites is removed with its descendants; the report gains `treeUpdates` (#3609, A2).
- `import_format` takes `marking`: a format of scope `marking` reads a file into one marking, `parse` gets that marking's subtree and updates what it matches in place (the proposal shows updates), creates what is new and never deletes; the step description and the `imports` entry name the target (stage #3609, workstream B1). The fixture `tests/fixtures/marking-import` is the input of B2 to B4.
- The validator re-reads a `marking` format's example into its own marking after the round trip passes (`validate_library` and the app's package validation): a `parse` that does not match `input.target` gives a warning at `fileFormats[i].examples[j]` and the library stays valid; `reportWithFormatChecks` now puts warning issues in `warnings` without turning `ok` false (stage #3609, workstream B2).
- `get_tree` takes `nodeRefs`: each node of `tree` carries `ref`, the reference of its instance, so the tree read is `update_tree`'s input; a test pins the unchanged round trip and the edited one on both shared libraries, and the test script R114 runs it in the cloud round (#3609, A3).
