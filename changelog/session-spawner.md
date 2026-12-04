# Queue: a session-spawner skill so every coordinator and supervisor switch is born at lineage 1/8 — [Não lançado] (épico `epic/session-spawner`, PR #4016, MCP unchanged, schema v29 unchanged)

## Alterado

- For whoever drives the flow: `painel.py role <folder> spawner <id> [link=<url>]` registers the session spawner like the other roles (`n` + 1, `previous`, an id already registered changes nothing), and `painel.py roles` prints it as the third line, after `supervisor` (`spawner <n>: <id> (<link>)`, or `spawner —`); the `roles --sessao` verdicts do not change (phase SP1 of #4010).
