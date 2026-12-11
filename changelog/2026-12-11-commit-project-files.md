# App commit includes the project .gitignore and shared.json — 2026-12-11 (épico `epic/commit-project-files`, PR #5055, MCP 0.125.0 (no MCP change), schema v30 unchanged)

## Corrigido

- The app's commit now includes the project's `.gitignore` and `shared.json`, so a fresh project is no longer left with an untracked `.gitignore`; temporary files (`.<name>.<x>.tmp`, `<name>.crswap`) stay out. A project whose `.gitignore` was never committed shows it under Uncommitted changes.
