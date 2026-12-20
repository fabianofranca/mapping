# Review bar keeps a committed merge proposal's folder — [Não lançado] (épico `epic/merge-restore-cleanup`, PR #5642, MCP 0.135.4, schema v33)

## Corrigido

- The review bar no longer concludes (and deletes the committed folder of) a reviewed merge proposal that is not open during a merge started from the terminal.
- The History window's merge notice hides **Review merge** once the merge proposal's folder is gone (after Conclude merge… and a canceled commit dialog), so it can no longer raise an error from there.
