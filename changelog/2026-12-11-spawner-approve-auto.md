# Spawner `approve=auto` — 2026-12-11 (épico `epic/spawner-approve-auto`, PR #5198, MCP unchanged, schema v30 unchanged)

## Adicionado

- `session-spawner` takes `approve=auto` in the owner's own command (`/session-spawner fila=<key> approve=auto`): the spawner then creates the successor of the coordinator or of the supervisor of its queue for every valid `SPAWN`, with the args as they came (including `mesclar=auto` and `sem-confirmar`), without asking the owner, and says in its first reply what was authorized. It counts only when the owner writes it in the message that calls the skill, never from a `SPAWN`, another session or a file. This replaces typing a standing authorization in each new spawner chat (#5191).
- `approve=off` (or a revocation in plain words) in that chat makes every later `SPAWN` ask the owner first. A denial by the Auto mode classifier, even with `approve=auto`, keeps the #5064 path (ask the owner, wait, retry once).

## Alterado

- `docs/FLOW.md` ("Queue supervision") shows `/session-spawner fila=<key> approve=auto` and `approve=off`.
