# Quota view and git fixes — [Não lançado] (épico `epic/quota-view-git-fixes`, PR #5271, MCP unchanged, schema v32 unchanged)

## Alterado

- Provisional entry: each phase adds its item here.

## Corrigido

- **Switch branch** and **Delete branch…** no longer fail halfway when the browser refuses to write `.git/config`: a branch that exists only on a remote, and a branch that has a `[branch]` section in `.git/config`, are refused up front with the terminal command that does it (`git switch --track <remote>/<name>`, `git branch -D <name>`); nothing is written. Branches without a section switch, delete and **Undo** as before.
- The Tree row padlocks (image, marking and arrow) are Edit-only: in View they are disabled with "Available in Edit" and a click changes nothing; in a locked or read-only project they keep their old wording.
- Queue panel (`painel.py`, #4514, A1): every quota time (`quota:`, `quota wake-up:`, `quota hold:`, `vagas:`, `quota pauses:`, `notify owner:`) is in GMT-3, with its date when it is not today; a `seven_day` (or other non-`five_hour`) `allowed_warning` no longer holds new stages unless `quota_stage_hold: true` is set in `config/queue.json`; the store README shows a "Waiting for the 5-hour window" line.
- Queue panel (`painel.py`, #4635, B1): a usage-limit reading by an earlier coordinator no longer holds the queue after the account changes. Each reading records the coordinator that made it; once the registered coordinator has read some type, the types read by another one show `(stale: read … GMT-3)` in `quota:` and hold nothing, send no `notify owner:` and serve no wake-up.
- **Discard merge** puts the project's `mapping.json` back from `HEAD`'s blob byte for byte, `revision` included, so `git status` is clean and `git diff HEAD` is empty after it: the session is suspended while `.git` and the working tree are written and the project reopens with an empty undo history. A busy session (a gesture in progress or a save in error) refuses with "Finish the edit in progress, then discard the merge again" and leaves `.git` and the working tree as they were (#4937).
