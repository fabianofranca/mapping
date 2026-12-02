# Run independent phases of a stage in parallel — [Não lançado] (épico `epic/parallel-phases`, PR #3578, MCP unchanged, schema v29 unchanged)

## Alterado

- Stage workflow: phases of a stage that do not depend on each other can run in parallel (#3536).
- Queue panel (`painel.py`): the `fases=` item of a ficha takes an optional fourth part with its After codes, `REGENERATED` lists the generated files two phases may share, `phase-plan` checks a stage's phase graph and `start --phase-slots` sets the phase slots (PP1, #3537).
