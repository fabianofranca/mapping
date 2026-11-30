# Proposals over perspectives — [Não lançado]

## Adicionado

- Proposals carry perspective changes: creating, deleting and renaming a "For everyone" perspective, and sending, removing and moving roots in it, each one accepted or rejected on its own in the review. They are written at the new proposal `formatVersion` 17, only when the proposal has such a change; an older file with the `perspective` entity is refused with `perspectives only exist in formatVersion 17 or later`.

## Alterado

- Teto do `dist/index.html` subiu 16 KiB, de 2867200 para 2883584, pela regra do orçamento; acima dos limites, `bug` #3336 para o dono revisar
