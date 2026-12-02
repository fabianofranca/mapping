# Run independent phases of a stage in parallel — [Não lançado] (épico `epic/parallel-phases`, PR #3578, MCP unchanged, schema v29 unchanged)

## Alterado

- Stage workflow: phases of a stage that do not depend on each other can run in parallel (#3536).
- Queue panel (`painel.py`): the `fases=` item of a ficha takes an optional fourth part with its After codes, `REGENERATED` lists the generated files two phases may share, `phase-plan` checks a stage's phase graph and `start --phase-slots` sets the phase slots (PP1, #3537).
- Queue panel (`painel.py`): `show`, `apply` and the lone `row` and `phase` writes print `phases to start:` within the stage and queue phase slots, `phase` and `row` refuse a phase or a stage that skips its After, and `waitChild` names the child that waits when a row has several (PP2, #3538).
- Queue panel (`painel.py` and its page): `jobs` derives one `phase` job per open or startable phase, the README Phases cell reads `<done>/<total> (open: P2, P3)`, the page marks every open phase of a row in progress as "now" and the graph node's `fase` lists every open phase (PP3, #3539).
- Stage detailing: the `detalhar-backlog` subagent message asks for the `**After:**` line on every phase, states the join rule and runs `painel.py phase-plan` before writing, and `docs/PROCESS.md` describes phases that run once their After are merged, up to the phase slots (PP4, #3540).
- Stage workflow (`docs/FLOW.md`): the orchestrator creates the epic's records in its first commit and opens the epic PR right away, runs each phase once its After are merged up to the phase slots, creates the tester only after every phase is merged, and a phase merges only a branch that contains the epic (`git merge-base --is-ancestor`, merge never rebase, new CI wait), resolving conflicts by the written rule (PP5, #3541).
