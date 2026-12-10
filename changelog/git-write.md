# Local git from the app — [Não lançado] (épico `epic/git-write`, PR #4872, MCP 0.120.1, schema v30 unchanged)

## Adicionado

- History: a strip on top of the History window shows the current branch (or the detached commit) and its short hash, with **Refresh** (moved here from the window header), **New branch…** and **Merge branch…**.
- **New branch…** creates a branch git sees, at the current commit or at another commit of the History, with its reflog; by default it also switches to it (only `HEAD` changes: the files and the index stay as they are). The name is checked with git's rules, and each refusal says which rule it breaks. The first write asks for write permission on the repository folder.

- **Commit…** on the Uncommitted changes row (where the app can write): the dialog asks for the message and the author (prefilled from the repository's git config, then the last author used, then your profile), lists the files the commit takes (the project's first, the ones staged outside collapsed) and commits to the current branch with its reflog line. It stages the project folder as `git add` would (tracked changes and deletions, and new files under `mapping.json`, `images/`, `specs/`, `icons/`, `proposals/`, `comments/` and `people/`, minus what `.gitignore` ignores), and also takes what you staged in the terminal. It runs no hooks and does not sign. It refuses, with what to do, on a detached `HEAD`, a merge in progress, unmerged entries, a path that is not UTF-8, a missing index, a locked file or a branch that moved.
- **Merge branch…** (where the app can write): choose a local or remote-tracking branch (filter by name; each row shows the author, when, how many commits it is ahead, whether it touches the project, and is disabled when already merged) and the dialog previews the merge: the common base, how many changes come in directly, how many conflicts you would decide in the project, the files outside the project that come in the commit and whether the terminal would fast-forward. It refuses, with what to do, on a detached `HEAD`, a merge in progress, uncommitted changes or untracked files the merge would touch, and the locked or unsupported repository states. **Prepare merge** writes the merge to disk like `git merge --no-commit` (see the merge in progress below).
- A merge the app cannot prepare (unrelated histories, several best bases, a shallow clone, a conflict outside the project or on a file/folder or mode, different or unreadable projects) opens **Merge in the terminal**: the reasons, then the steps (`git merge`, resolve in your editor, come back to the app, `git add` and `git commit`), each command with a Copy button. Nothing is written by the dialog.
- **Commit…** now carries the commit icon.
- Uncommitted changes says "N files" when only files changed (a file staged outside the project, a deleted image), and its counter now follows the commit's files.

- **Merge in progress**: **Prepare merge** now writes the merge to disk, as `git merge --no-commit` does (the files the merge brings in, the index and `MERGE_HEAD`), and creates a merge proposal for the conflicts in the project. The History shows the merge in progress with a badge on the strip, a notice and a status bar item; **Not now** leaves it for later.
- **Apply and commit…** commits the merge with two parents and its reflog line, once the merge proposal is no longer open.
- **Discard merge** runs `git merge --abort` for a merge the app started: the index, the files and the merge state go back to HEAD, and the merge proposal is removed. A merge started in the terminal is not discarded from the app.
- Test script **R107 — Local git from the app: branch, commit and merge** (21 steps, with its own visual pass) in `docs/TESTING.md` and block 2 of the cloud round: the strip, **New branch…**, **Commit…**, the merge list, a merge with and without conflicts, **Apply and commit…**, **Discard merge**, the terminal dialog and pt-BR, checking `git fsck --strict`, `git status`, `git log --graph` and `git ls-files -u` in the shell after every write.

## Alterado

- Ceiling of `dist/index.html` rose 32 KiB, from 3768320 to 3801088, by the budget rule; above the limits, `bug` #4895 for the owner to review.
- Ceiling of `dist/index.html` rose 32 KiB, from 3801088 to 3833856, by the budget rule; above the limits, `bug` #4901 for the owner to review.
- Ceiling of `dist/index.html` rose 48 KiB, from 3833856 to 3883008, by the budget rule; above the limits, `bug` #4903 for the owner to review.
- Ceiling of `dist/index.html` rose 32 KiB, from 3883008 to 3915776, by the budget rule; above the limits, `bug` #4917 for the owner to review.
- R84 now says the History view only reads the repository and the strip's actions write it (R107); R84.3 reads the strip, and its visual pass has the strip with **Refresh**, **New branch…** and **Merge branch…**.
