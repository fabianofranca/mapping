# Update an existing subtree — [Não lançado] (épico `epic/subtree-update`, PR #4965, MCP 0.122.0, schema v30 unchanged)

## Adicionado

- A new batch operation `update_tree` applies an edited intent tree to the subtree it was read from: a node with the new node key `ref` updates that instance and keeps its ids, conversations and code links, a node without `ref` creates one, and a member no node cites is removed with its descendants; the report gains `treeUpdates` (#3609, A2).
