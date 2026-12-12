# Switch and delete branches in the History window — [Não lançado] (épico `epic/git-branches`, PR #5103, MCP 0.125.0 (no MCP change), schema v30 unchanged)

## Adicionado

- Switching to an existing branch from the app (a branch picker opens from the branch name in the History strip and from the status bar, with a filter, local and remote-tracking branches, ahead/behind counts, a "merged" badge and a ⋯ menu with Switch, New branch from here…, Merge into… and Copy name): the whole working tree moves as `git switch` does, the project reopens from the folder with a fresh undo history, and a notice says what changed in the project ("2 created, 1 changed") with the branch you left. With uncommitted changes the app asks first: commit, take them along (only when the target does not change the same files) or discard them. A target without the project closes it with a notice; a remote-only branch becomes a local branch that tracks it; leaving a detached `HEAD` that holds commits no branch reaches offers to keep them in a new branch.
- Deleting a branch from the app (**Delete branch…** in the branch picker's ⋯ menu): it does what `git branch -D` does (the branch, its reflog and its config section) and never touches a remote. A branch whose commits another branch reaches gets a plain confirmation; one with commits no other branch has gets a danger notice with those commits, the tip hash to copy and a **Delete anyway** checkbox. Both dialogs show the `git push <remote> --delete <name>` command, and a notice with **Undo** brings the branch back at the same tip.
- Script R123 in `docs/TESTING.md` ("Switch and delete branches from the app", 18 steps, in block 7 of the full round): a repository built with `git` in the shell (the example project in a subfolder, local branches, a bare remote with a branch that exists only there, a linked worktree, a branch with commits no other branch reaches, a branch without the project), the picker from the strip and the status bar, every switch path (plain, take along, commit first, discard, in the way, remote-only, detached, project missing, the refusals) and both delete dialogs with **Undo**, each write step checked in the shell with `git fsck --strict`, `git status --porcelain`, `git symbolic-ref -q HEAD` and `git log --graph`; the interface map names the picker, the dialogs and the notices.

## Corrigido

- Switching to a remote-only branch and deleting a branch no longer fail on Chrome's refusal to open an existing `.git/config` with `create: true` (the file is opened without `create`); the delete edits the config first, so a refused write changes nothing, and Undo drops the recreated branch if its config write throws.
- The "index.lock exists" refusal reads as the lock text, not as `(index-lock)`.
- The delete dialog lists each unique commit with its subject, not only the hash.
- A branch switch no longer shows the "newer version" banner or "Read-only" in the status bar; the status bar's branch button shrinks with an ellipsis at narrow widths.
- The dialogs opened from the branch picker return focus to the branch button.
- The review's image compare no longer draws a closed bitmap.

## Alterado

- The branch name in the History strip is a button that opens the branch picker, with a progress line while a switch writes; the status bar shows the current branch (or "Detached at …") and opens the same picker.
