# Local git from the app — [Não lançado] (épico `epic/git-write`, PR #4872, MCP 0.120.1, schema v30 unchanged)

## Adicionado

- History: a strip on top of the History window shows the current branch (or the detached commit) and its short hash, with **Refresh** (moved here from the window header), **New branch…** and **Merge branch…** (disabled until the merge arrives).
- **New branch…** creates a branch git sees, at the current commit or at another commit of the History, with its reflog; by default it also switches to it (only `HEAD` changes: the files and the index stay as they are). The name is checked with git's rules, and each refusal says which rule it breaks. The first write asks for write permission on the repository folder.

## Alterado

- Ceiling of `dist/index.html` rose 32 KiB, from 3768320 to 3801088, by the budget rule; above the limits, `bug` #4895 for the owner to review.
