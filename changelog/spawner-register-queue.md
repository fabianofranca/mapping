# The session spawner registers with the queue it serves — [Não lançado] (épico `epic/spawner-register-queue`, PR #<n>, MCP unchanged, schema v30 unchanged)

## Alterado

- `session-spawner` takes `fila=<key>` (`/session-spawner fila=<key>`, the plain sentence `… with these arguments: fila=<key>`, or the key in plain words in the first message): "Registration" resolves it with `painel.py queues <store> --key <key>`, reads `roles` on that queue's folder and registers with that queue's coordinator; without it the default queue is served, as before. A key that does not resolve ends with `no queue <key>`.
- A spawner serves only the queue it registered with: a `SPAWN` whose `fila=` names another queue (or has none while it serves a non-default one) gets `SPAWN recusado: fila`, and the successor's message always carries that queue's `fila=`. `docs/FLOW.md` ("Queue supervision") and the skill's description show the new form.
