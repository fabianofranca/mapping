# Quota view and git fixes — [Não lançado] (épico `epic/quota-view-git-fixes`, PR #5271, MCP unchanged, schema v32 unchanged)

## Alterado

- Provisional entry: each phase adds its item here.

## Corrigido

- **Switch branch** and **Delete branch…** no longer fail halfway when the browser refuses to write `.git/config`: a branch that exists only on a remote, and a branch that has a `[branch]` section in `.git/config`, are refused up front with the terminal command that does it (`git switch --track <remote>/<name>`, `git branch -D <name>`); nothing is written. Branches without a section switch, delete and **Undo** as before.
