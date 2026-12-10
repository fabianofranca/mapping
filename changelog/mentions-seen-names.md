# Mentions seen state and batch names — [Não lançado] (épico `epic/mentions-seen-names`, PR #4907, MCP 0.120.0, schema v30 unchanged)

## Adicionado

## Corrigido

- "Mentions to you": what you saw is kept when the project closes and opens again, and an item is new again only when it changes after it was seen. A `mentions` text carries a signature, so a changed text is new again while an unchanged text, an assignment that stays and an item that leaves and comes back are not; an item the list stops showing keeps its entry, and the 1000-item limit drops the least recently found first (#4752).
