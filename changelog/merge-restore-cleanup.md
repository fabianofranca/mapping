# Review bar keeps a committed merge proposal's folder — [Não lançado] (épico `epic/merge-restore-cleanup`, PR #5642, MCP 0.135.4, schema v33)

## Corrigido

- The review bar no longer concludes (and deletes the committed folder of) a reviewed merge proposal that is not open during a merge started from the terminal.
- A merge review that ends while the repository folder cannot be read now shows a notice with the button to connect it; once connected, the proposal's folder is removed if it is not committed.
