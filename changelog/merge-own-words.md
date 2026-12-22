# Merge review in its own words — [Não lançado] (épico `epic/merge-own-words`, PR #5752, MCP 0.138.1, schema v34)

## Corrigido

- Stage #5731 (integrated delivery with #5732, #5733, #5734 and #5735). MCP 0.138.1 (patch, provisional until the closing). No schema or format change. The entries are below, phase by phase.
- B1 (#5739): in a merge review, the Changes window lists each change once, under Conflicts or Coming in directly, with its place on a second line; the "new conflicts" notice is at the top of the window.
- B2 (#5740): in a merge review, "Coming in directly" keeps its rows while it compares again, and the project at `HEAD` is read once per `HEAD` (#5295).
