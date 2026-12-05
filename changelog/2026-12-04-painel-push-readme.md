# Queue panel: `painel.py push` renders the store README whenever it pushes state — 2026-12-04 (épico `epic/painel-push-readme`, PR #4113, MCP unchanged, schema v29 unchanged)

## Alterado

- For whoever drives the flow: `painel.py push <store>` now renders `<store>/README.md` from `<store>/state` (the same text `render-md <store>/state --out <store>/README.md` writes, with `config/queue.json` when present) and stages it with the push, whenever the pushed paths include `state` (the default paths do) and the store has a `state/` folder; a render error stops the push before anything is written or committed, a push without `state` (for example `--paths handoffs/supervisor.md`) does not render, and a rebase conflict only in the rendered README is solved by rendering it again from the merged state. The "Panel" lifecycle of `implementar-fila` no longer asks for a `render-md` step before a push; `render-md` stays for previews and `--tower` (#4073).
