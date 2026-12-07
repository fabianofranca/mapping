# Creation at scale: slot-child memory, derived structure, plain creations — [Não lançado] (épico `epic/materialized-batch-scale`, PR #4496, MCP 0.107.2 (patch), schema v30 unchanged)

## Corrigido

- A batch creating many markings inside component slots no longer keeps one project version in memory per created child until the end of the batch; the summary lines are unchanged (CM1 #4463, stage #4157)
- Reading a project's indexes after many small changes walks about half as many layers (a lookup in a 10,000-key index checks about 7 maps instead of about 13), and iterating the same index twice no longer copies it twice; nothing the app or the MCP returns changes (CM4 #4466, stage #4157)
