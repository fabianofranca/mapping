# Spawn messages open with words, and a classifier denial asks the owner — [Não lançado] (épico `epic/spawn-plain-prompts`, PR #5081, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Corrigido

- Every spawn message in the skills (coordinator and supervisor successors, the fast-track row, the detailing session) opens with `Run the repository skill <name> (.agents/skills/<name>/SKILL.md) with these arguments: <args>`, because `create_session` refuses a prompt that starts with `/`. The four receiving skills accept that form in "Arguments", and the context hook recognizes it as the coordinator's prompt (#5064).
- A denial of `create_session` by the Auto mode classifier no longer ends the spawn without the owner: the spawner, the coordinator and the supervisor ask in their chat, retry once after the answer and never reword the prompt (#5064).
