# Creation at scale: slot-child memory, derived structure, plain creations — [Não lançado] (épico `epic/materialized-batch-scale`, PR #4496, MCP 0.107.2 (patch), schema v30 unchanged)

## Corrigido

- A batch creating many markings inside component slots no longer keeps one project version in memory per created child until the end of the batch; the summary lines are unchanged (CM1 #4463, stage #4157)
- Reading a project's indexes after many small changes walks about half as many layers (a lookup in a 10,000-key index checks about 7 maps instead of about 13), and iterating the same index twice no longer copies it twice; nothing the app or the MCP returns changes (CM4 #4466, stage #4157)
- A batch that creates materialized markings `inside` component slots no longer builds the stored structure over every materialized marking at each creation: the structure derives from the previous version across the grown materialized set (1,000 creations in 40 Boxes of a project of 10,000 materialized markings: 24.7 s to 8.5 s; the R75.13 batch in process: 172 s to 59 s on the same machine).
- A batch of plain creations in a project of many materialized markings no longer scans every marking to check that a new id is free, and the settle scan looks up the materialized set only for what passes the geometry test (CM3 #4465, stage #4157)
- A layout error of a deferred flush names the first operation since the last flush that changed the project in `index` and, when a later operation ran the flush, that operation in the new `flushedAt` (CM6 #4468, stage #4157)
- Closing a project or opening another one in the app releases the model's recent-version rings, so a closed project's marking list no longer stays in memory until other projects push it out; the MCP is unchanged (CM5 #4467, stage #4157)
- The `update_specialization` budget of the MCP batch now asserts that no tree was laid out (the project's markings are the very array of the ones before) and keeps its time ratio as a loose 4× guard; the round script R75 compares the plain creations with a twin project of plain markings (`--plain`) at 2×, checks the growth inside one Box against the first call (under 6×), aims the batch of 4,040 creations at 30 s and gains R75.14, the same batch under a 1 GB heap (CM7 #4469, stage #4157)

## Alterado

- `scripts/testing/library-update-project.mjs` accepts `--plain`, which writes the same containers and markings as plain creations with no annotation, for R75.11's twin project; the MCP and the app are unchanged (CM7 #4469, stage #4157)
