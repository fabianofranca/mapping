# Creation at scale in the MCP (blind slot creations, plain creations, linear create_tree) — 2026-12-05 (épico `epic/creation-at-scale`, PR #4071, MCP 0.102.1, schema v29 unchanged)

## Adicionado

- Tester script R75 (creation at scale: growth of slot, plain and `create_tree` creations, and the 10,000-marking load), and `--name <folder>` in `scripts/testing/library-update-project.mjs` (up to 50 containers) to generate that large project.

## Alterado

- The plan line of a marking created inside a component's slot cites only its size, read once the batch is laid out, and its "did not fit" warning is decided there too.

## Corrigido

- Plain markings created through the MCP in a project with many materialized markings no longer slow down with the project.
- Large batches of creations inside one component no longer grow with the square of the tree.
- Creations inside one component, plain creations in a project with many materialized markings, and `create_tree` stay within the growth budget (250 to 1,000 under 6×): a slot's siblings are read once per creation and a plain creation no longer waits for a layout flush.
