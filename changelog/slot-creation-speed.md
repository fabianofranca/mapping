# Creation at scale: slot creation speed — [Não lançado] (épico `epic/slot-creation-speed`, PR #4928, MCP 0.120.1, schema v30 unchanged)

## Adicionado

- `npm run perf:batch` times R75.13's batch over stdio (`--runs`, `--profile`, `--response`), and the stdio client lets a profiled server write its CPU profile: it closes the server's stdin and waits for it to exit (#4873).

## Corrigido

- A creation inside a named parent no longer runs the geometric creation parent for the new marking, which cost O(markings of the container) per creation (#4874).
- A creation inside a slot stages one project and settles once, instead of three times with three whole-list copies (#4875).
- The placement of a slot child reads its initial values from one scratch project instead of one project version per value, and reads the obstacles of its level from the markings of its space instead of filtering the whole project (#4876).
- A creation of a materialized marking no longer copies the whole materialized set: the set grows in layers (`layeredSet`), read through `has` and iteration (#4877).

## Alterado

- R75.13's batch (4,040 creations inside 40 Boxes of a project of 10,000 materialized markings) takes a median of 14.6 s over stdio (44.5 s to 47.1 s before the stage), and under a 1 GB heap 13.9 s; the new budget case caps 2,000 creations inside 20 new Boxes at 10 s (11.8 s on `main`, 7.3 s on the epic) (#4878).
