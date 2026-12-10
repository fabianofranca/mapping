# Mentions seen state and batch names — [Não lançado] (épico `epic/mentions-seen-names`, PR #4907, MCP 0.120.1, schema v30 unchanged)

## Adicionado

## Corrigido

- For those who write through the MCP: a batch (`plan_changes`, `propose_changes`) and the intent tree (`get_tree`) now measure a note's `mentions` text with the people's names (a `@Ana` counts as the name, not as the stored mention), so a component that `hug`s its note gets the same size, minimum, placement and slot in the batch as in the app, and no false `size-differs` appears.
