# Review bar keeps a committed merge proposal's folder — [Não lançado] (épico `epic/merge-restore-cleanup`, PR #5642, MCP 0.135.4, schema v33)

## Corrigido

- The review bar no longer concludes (and deletes the committed folder of) a reviewed merge proposal that is not open during a merge started from the terminal.
- "Restore this version" is off, with a tooltip, while a proposal is under review, and a restore that finishes after you switched project no longer opens its review in the new project.
