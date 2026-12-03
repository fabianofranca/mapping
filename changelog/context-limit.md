# Session switch by an absolute context limit — [Não lançado] (épico `epic/context-limit`, PR #3673, MCP unchanged, schema v29 unchanged)

## Alterado

- The queue's session switch uses an absolute context limit instead of a percentage of `max_tokens` (#3635).
- `contextUsage.mjs --threshold <n>` prints `limit=<min(teto, n − 80000)>`, compares `acima=` with it and writes the limit file the coordinator's context hook reads; the hook warns the coordinator at the limit minus 30 thousand (320 thousand with no limit file, as before) and its notice says "above the limit" (#3651).
