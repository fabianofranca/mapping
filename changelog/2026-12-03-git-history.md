# Visual project history from git — 2026-12-03 (épico `epic/git-history`, stage #3219, PR #3703, MCP unchanged, schema v29 unchanged)

## Adicionado

- Reading the history from git: the app can now read a project's git history without writing anything. It lists the commits that changed the project folder (newest first, 50 at a time, up to the edge of a shallow clone), opens any commit's project, or a pair of commits, from a storage that refuses every write, reads images kept in Git LFS when the clone has them, and remembers the repository folder you connect for a project whose `.git` lives above it. The History window that shows all this comes in the next phases.
- The History view's session and the diff in the review: a commit opens as a read-only session that writes nothing (not to the repository, the project folder or this browser's memory), and two commits, or a commit's changes, or Uncommitted changes, open as a review of a synthetic proposal at Both in which nothing can be decided. The open project keeps saving behind it and comes back as it was. The History window that opens them comes in the next phase.
- The History window: a bottom tab (folder projects, in a browser that can read git) that lists the commits that changed the project folder with their author, date, short hash and a summary such as "1 created, 1 changed", with Uncommitted changes on top and Load more. Click a commit to see the project as it was, read-only; Ctrl/⌘+click a second one to compare them; the row menu has "Changes in this commit". **Connect repository…** and **Allow reading the repository** handle a repository above the project folder. The History bar says what you are viewing or comparing and **Back to the project** returns to the open project, which kept saving all along; Edit stays disabled in a past version. The comparison is the review of proposals with no way to accept, reject or note anything.

## Alterado

- **Test script R84 (GH5):** "Project history from git" (14 steps with its own visual pass) joins the manual guide and the cloud round, in block 5; nothing in the app changes.

- **`dist/index.html` ceiling (GH4):** the ceiling rose 64 KiB, from 3014656 to 3080192, by the budget rule; above the limits, `bug` #3730 for the owner to review.
- The `dist/index.html` ceiling went up 16 KiB, from 3,080,192 to 3,096,576, by the budget rule; above the limits, `bug` #3741 for the owner to review.

## Corrigido

- **History view (closing review):** a failed open no longer leaves the row stuck (it could not be selected again), the Uncommitted changes view no longer reopens when more rows load (its time is taken once, at the click), a late page load of a previous connection no longer clears the guard of the current one, and the project cache is keyed by the project folder's tree, so a change beside `mapping.json` (the spec copies) is not shown as "No changes".
