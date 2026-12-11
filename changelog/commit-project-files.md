# App commit includes the project .gitignore and shared.json — [Não lançado] (épico `epic/commit-project-files`, PR #5055, MCP 0.124.0 (no MCP change), schema v30 unchanged)

- Stage in progress (#5053): the commit from the app stages the project's own `.gitignore` and `shared.json`. The entries of each phase are added as the phases land.

## Corrigido

- The app's commit now includes the project's `.gitignore` and `shared.json`, so a fresh project is no longer left with an untracked `.gitignore`; temporary files (`.<name>.<x>.tmp`, `<name>.crswap`) stay out. A project whose `.gitignore` was never committed shows it under Uncommitted changes.
