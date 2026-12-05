# Restore a version from git as a proposal, and read a project at a commit in the MCP — [Não lançado] (épico `epic/git-restore`, PR #4082, MCP 0.102.0, schema v29 unchanged)

## Adicionado

- MCP 0.102.0: `get_project_at(project, commit, { page?, compare?, limit?, offset? })` reads a project as it was at a git commit: the `get_project` summary with every schema migration (`migratedFrom`, `readOnly`) plus the commit (`hash`, `short`, `subject`, `author`, `date`), and, with `compare` (`"current"` or another revision), the readable list of changes (the rows of `get_proposal` without a review state, with `counts`, `limit`, `offset`, `truncated`, `nextOffset`). Items are read as they were at that commit; an item's detail, images and package files stay with `git show`. New error codes: `git-unavailable`, `not-a-repository`, `commit-not-found`, `project-not-in-commit`. `docs/AGENT-GUIDE.md` gets the subsection "A project at a commit".
