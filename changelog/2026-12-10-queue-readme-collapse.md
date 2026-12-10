# Queue store README: collapsed sections — 2026-12-10 (épico `epic/queue-readme-collapse`, PR #4911, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Alterado

- The queue store README (`painel.py render-md`, single-queue and multi-queue, and the Control Tower) keeps only the header bullets, `Needs Owner Attention` and the `Active & Waiting Queue` table open. `Rules in Force (N)`, `Canaries (N)`, `Recent Log (N)`, `Owner Commands` and the store's `Reservations (N)` are now each in their own `<details>` with the blank lines GitHub needs to render the tables and lists; `Completed (N)` is unchanged (#4886).
