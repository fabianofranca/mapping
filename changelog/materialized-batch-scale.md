# Creation at scale: slot-child memory, derived structure, plain creations — [Não lançado] (épico `epic/materialized-batch-scale`, PR #4496, MCP 0.107.2 (patch), schema unchanged)

## Alterado

None yet.

## Corrigido

- A batch that creates materialized markings `inside` component slots no longer builds the stored structure over every materialized marking at each creation: the structure derives from the previous version across the grown materialized set (1,000 creations in 40 Boxes of a project of 10,000 materialized markings: 24.7 s to 8.5 s; the R75.13 batch in process: 172 s to 59 s on the same machine).
