# Quota view and git fixes — [Não lançado] (épico `epic/quota-view-git-fixes`, PR #5271, MCP unchanged, schema v32 unchanged)

## Alterado

- Provisional entry: each phase adds its item here.

## Corrigido

- **Discard merge** puts the project's `mapping.json` back from `HEAD`'s blob byte for byte, `revision` included, so `git status` is clean and `git diff HEAD` is empty after it: the session is suspended while `.git` and the working tree are written and the project reopens with an empty undo history. A busy session (a gesture in progress or a save in error) refuses with "Finish the edit in progress, then discard the merge again" and leaves `.git` and the working tree as they were (#4937).
