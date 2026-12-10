# Local git from the app — [Não lançado] (épico `epic/git-write`, PR #4872, MCP 0.120.1, schema v30 unchanged)

## Adicionado

- History: a strip on top of the History window shows the current branch (or the detached commit) and its short hash, with **Refresh** (moved here from the window header), **New branch…** and **Merge branch…** (disabled until the merge arrives).
- **New branch…** creates a branch git sees, at the current commit or at another commit of the History, with its reflog; by default it also switches to it (only `HEAD` changes: the files and the index stay as they are). The name is checked with git's rules, and each refusal says which rule it breaks. The first write asks for write permission on the repository folder.

- **Commit…** on the Uncommitted changes row (where the app can write): the dialog asks for the message and the author (prefilled from the repository's git config, then the last author used, then your profile), lists the files the commit takes (the project's first, the ones staged outside collapsed) and commits to the current branch with its reflog line. It stages the project folder as `git add` would (tracked changes and deletions, and new files under `mapping.json`, `images/`, `specs/`, `icons/`, `proposals/`, `comments/` and `people/`, minus what `.gitignore` ignores), and also takes what you staged in the terminal. It runs no hooks and does not sign. It refuses, with what to do, on a detached `HEAD`, a merge in progress, unmerged entries, a path that is not UTF-8, a missing index, a locked file or a branch that moved.
- Uncommitted changes says "N files" when only files changed (a file staged outside the project, a deleted image), and its counter now follows the commit's files.

## Alterado

- Ceiling of `dist/index.html` rose 32 KiB, from 3768320 to 3801088, by the budget rule; above the limits, `bug` #4895 for the owner to review.
- Ceiling of `dist/index.html` rose 32 KiB, from 3801088 to 3833856, by the budget rule; above the limits, `bug` #4901 for the owner to review.
