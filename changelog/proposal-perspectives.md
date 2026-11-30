# Proposals over perspectives — [Não lançado] (épico `epic/proposal-perspectives`, PR #3340, MCP 0.80.0, schema v27)

## Adicionado

- Proposals carry perspective changes: creating, deleting and renaming a "For everyone" perspective, and sending, removing and moving roots in it, each one accepted or rejected on its own in the review. They are written at the new proposal `formatVersion` 17, only when the proposal has such a change; an older file with the `perspective` entity is refused with `perspectives only exist in formatVersion 17 or later`.

## Alterado

- The `dist/index.html` ceiling went up 16 KiB, from 2867200 to 2883584, under the budget rule; `bug` #3336 asks the owner to review the size
