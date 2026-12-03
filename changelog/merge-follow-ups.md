# Merge follow-ups: merge model gaps, library contents read from git, reviewable changes, ours/theirs review — [Não lançado] (épico `epic/merge-follow-ups`, PR #3831, MCP 0.94.0 (minor), schema v29 unchanged)

## Alterado

- The `dist/index.html` ceiling went up 16 KiB, from 3096576 to 3112960, by the budget rule; above the limits, `bug` #3852 for the owner to review.
- Records opened with the epic; each phase adds its own item.
- The review of a merge proposal speaks of Ours and Theirs: the views, Take theirs / Keep ours, and What changes shows base, ours and theirs.

## Corrigido

- A git merge of a project whose components sit in slots no longer stops: the merge driver reads each branch's library from git.
