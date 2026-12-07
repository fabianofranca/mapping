# Creation at scale: slot-child memory, derived structure, plain creations — [Não lançado] (épico `epic/materialized-batch-scale`, PR #4496, MCP 0.107.2 (patch), schema v30 unchanged)

## Corrigido

- A batch creating many markings inside component slots no longer keeps one project version in memory per created child until the end of the batch; the summary lines are unchanged (CM1 #4463, stage #4157)
