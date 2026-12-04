# Library update layout (`update_specialization` in a batch) — [Não lançado] (épico `epic/library-update-layout`, PR #3896, MCP 0.97.1, schema v29)

MCP patch, schema unchanged, specialization `formatVersion` 28 unchanged, component `formatVersion` 4 unchanged. Stage #3883.

## Corrigido

- Updating a library inside an MCP batch (`plan_changes`, `propose_changes`, `revise_proposal`) lays out again only the markings whose components or library-wide inputs changed, instead of every marking of the library: on a large project the update no longer costs time in proportion to the project. Measured on a project of 4,000 markings, the `prepareBatch` of an update that changes no used component went from 412 ms to 90 ms (6.1× to 1.4× the plain batch on the same project), and `plan_changes` from 600 ms to 285 ms (LU2).
