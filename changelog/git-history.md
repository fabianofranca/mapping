# Visual project history from git — [Não lançado] (épico `epic/git-history`, stage #3219, PR #3703, MCP unchanged, schema v29 unchanged)

## Adicionado

- Reading the history from git: the app can now read a project's git history without writing anything. It lists the commits that changed the project folder (newest first, 50 at a time, up to the edge of a shallow clone), opens any commit's project, or a pair of commits, from a storage that refuses every write, reads images kept in Git LFS when the clone has them, and remembers the repository folder you connect for a project whose `.git` lives above it. The History window that shows all this comes in the next phases.
