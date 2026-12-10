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

## Corrigido

- The review of a merge proposal: while the app's merge is in progress the "Proposal applied" line points to **Commit merge…** in the History window (the terminal `git add .` and `git commit` only as an alternative); once the merge is committed, in the app or in the terminal, the line goes away, and an open merge proposal whose merge was concluded says "This merge is already concluded: the proposal no longer applies" and cannot be applied.
- Test scripts: R107.12 no longer conflicts (the remote branch adds `REMOTE.md` instead of editing the README); R107.6, R107.14, R107.15, R107.18 and R107.21 match what the app shows; `cloud-up.sh` runs `npm ci` before its first `cloud.mjs` call, and the permission helper knows the button of Chrome's save-changes bubble, in pt-BR and en-US.

- **Prepare merge** that fails on a write (for example the browser refusing a file handle with a `SecurityError`) now puts everything back: the working files, the index, `ORIG_HEAD`, `MERGE_MSG` and `MERGE_MODE` are as they were and no `MERGE_HEAD` is left, so trying again works; the write permission is also asked on the folder handle the writer uses.
- Commit dialog: it refuses with "The branch moved; nothing was committed" when `HEAD` moved after the dialog was opened, instead of committing on top of the new `HEAD`.
- Merge branch: "N commits ahead" is 0 ("already merged") for branches already contained in the current branch when the commits share a timestamp, and every count equals `git rev-list --count`; the Local list no longer shows the current branch.
- Committing from the app no longer writes files marked with `git add -N` (intent-to-add) outside the project into the commit as empty blobs; they stay intent-to-add in the index, as with `git commit`, and an empty `-N` file inside the project is staged like `git add`.
- Staging applies `core.autocrlf` and the `text`, `eol` and `crlf` attributes like `git add` (CRLF becomes LF in the blob, and files that only differ by line endings are not listed as changed); `core.safecrlf=true` on a file it would convert, and the `ident` attribute, are refused with a clear message.
- Files that only a global ignore file would exclude (`.DS_Store`, `Thumbs.db`, `desktop.ini`, `._*`) are no longer committed by accident when new; files already tracked are kept.
- History: the "Uncommitted changes" row is no longer selectable, and no longer opens an empty comparison, when only files outside the project changed; **Commit…** stays available.
- History: Uncommitted changes appear in a repository with no commits yet (an unborn branch), with everything listed as new, so a first commit is possible.
- The "Merge in progress" status item and the review's **Apply and commit…** button show right after reopening a project, without opening the History window.
- Branch updates by the app take `HEAD.lock` before reading `HEAD`, so a terminal `git checkout` at the same moment can no longer make the app skip the `logs/HEAD` reflog line.
- The messages for a merge not started by the app, or one already in progress, tell the person to run `git status` before `git merge --abort` (the app cannot refresh the index stats, so the abort could fail with "not uptodate").
- Test scripts: R107.7 (a commit does not change the revision), R107.9 (restore the README first), R65.4 (the current `schemaVersion`), R84.2 and R84.15 (the container is **Sign up**, and the delete is confirmed).
