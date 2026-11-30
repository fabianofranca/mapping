# Proposals over perspectives — [Não lançado] (épico `epic/proposal-perspectives`, PR #3340, MCP 0.81.0, schema v27)

## Adicionado

- Proposals carry perspective changes: creating, deleting and renaming a "For everyone" perspective, and sending, removing and moving roots in it, each one accepted or rejected on its own in the review. They are written at the new proposal `formatVersion` 17, only when the proposal has such a change; an older file with the `perspective` entity is refused with `perspectives only exist in formatVersion 17 or later`.
- The review reads perspective changes like the others: the creation, removal and rename are in the Project group and each `items` change is under its root, a perspective change shows the type created, removed, moved (a root's position) or changed, a new "only the open perspective's changes" filter narrows the list to them, the quick review refuses a proposal that carries one, a superseding proposal that recreates a perspective with another id counts as the same change, and the agent revision retires a perspective entry whose root it deleted or wrapped.
- The MCP server (0.81.0) proposes perspective changes: six batch operations (`add_perspective`, `rename_perspective`, `delete_perspective`, `send_to_perspective`, `remove_from_perspective`, `move_in_perspective`), the error codes `perspective-not-found` and `root-not-in-perspective`, the preview arguments of `get_perspective` (`operations`, `operationsFile`, `proposal`, with created roots marked `provisional`), `changes.perspectives` in `plan_changes`, and the `perspective` and root `ref` of each perspective change in `get_proposal`. A root a batch creates enters no perspective unless the batch sends it.

## Alterado

- The `dist/index.html` ceiling went up 16 KiB, from 2867200 to 2883584, under the budget rule; `bug` #3336 asks the owner to review the size
- `get_perspective` fails with `perspective-not-found` (listing the perspectives) instead of `not-found` for an unknown perspective, and the MCP server version is 0.81.0.
