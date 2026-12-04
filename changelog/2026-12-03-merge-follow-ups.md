# Merge follow-ups: merge model gaps, library contents read from git, reviewable changes, ours/theirs review — 2026-12-03 (épico `epic/merge-follow-ups`, PR #3831, MCP 0.97.0 (minor), schema v29 unchanged)

## Alterado

- The `dist/index.html` ceiling went up 16 KiB, from 3096576 to 3112960, by the budget rule; above the limits, `bug` #3852 for the owner to review.
- The `dist/index.html` ceiling went up 16 KiB, from 3145728 to 3162112, by the budget rule; above the limits, `bug` #3908 for the owner to review.
- Records opened with the epic; each phase adds its own item.
- The review of a merge proposal speaks of Ours and Theirs: the views, Take theirs / Keep ours, and What changes shows base, ours and theirs.

## Adicionado

- The merge test script now covers a git merge with a replaced screen image and an updated library, with a ready-made fixture repository the tester builds in one command.
- A git merge where both branches replaced a screen image or updated a library puts it in the merge proposal, with theirs' files waiting in `proposals/<id>/`: you decide it in the app.
- A merge proposal shows a Merge tag in the list, what stayed as ours, how many markings a library change affects, and, at the end, the `git add` that finishes the merge.

## Corrigido

- A merge no longer lets a component created under a component the other side removed slip through: it now asks, and brings the removed parent back with it.
- A merge no longer half-applies the removal of a library when the other side added something using it: the detached layers and lost types now come to review too.
- A merge where the other side only renamed the project now says it merged one change.
- A merge proposal that comes from a fallback can now be accepted whole: what was removed comes back with its notes.
- A git merge of a project whose components sit in slots no longer stops: the merge driver reads each branch's library from git.
