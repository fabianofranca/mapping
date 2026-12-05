# Restore a version from git as a proposal, and read a project at a commit in the MCP — [Não lançado] (épico `epic/git-restore`, PR #4082, MCP 0.102.0, schema v29 unchanged)

## Adicionado

- Restoring a version from git as a proposal: the app can now turn a commit into an ordinary proposal that takes the open project back to it. The proposal `restore-<hash>` lands in `proposals/` with the commit's images and library packages that the project lacks, and you review it (Both, Before, After) and apply what you accept, in one write; nothing in the project changes until then. A library that was older at the commit is migrated to the current version, never rolled back, and an image that cannot be read (a Git LFS file this clone does not have) is listed in the description instead of stopping the restore. The History view's button comes in the next phase.
