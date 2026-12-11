# Switch and delete branches in the History window — [Não lançado] (épico `epic/git-branches`, PR #5103, MCP 0.125.0 (no MCP change), schema v30 unchanged)

## Adicionado

- Switching to an existing branch from the app (History window and status bar, picker coming in a later phase of the epic): the whole working tree moves as `git switch` does, the project reopens from the folder with a fresh undo history, and a notice says what changed in the project ("2 created, 1 changed") with the branch you left. With uncommitted changes the app asks first: commit, take them along (only when the target does not change the same files) or discard them. A target without the project closes it with a notice; a remote-only branch becomes a local branch that tracks it; leaving a detached `HEAD` that holds commits no branch reaches offers to keep them in a new branch.
