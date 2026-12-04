# History refresh and LFS notice reading — [Não lançado] (épico `epic/history-refresh`, PR #4050, MCP unchanged, schema v29 unchanged)

## Adicionado

- The History window follows the repository: a new commit, a branch switch or a `git gc` repack is picked up when the window opens, when the browser window regains focus and on the new **Refresh** button in the window header, without closing the open view. The error state now offers **Try again**.

## Alterado

- Opening a commit or a comparison in the History no longer reads every image to find Git LFS pointers: the notice reads only the trees and the blobs of 1 KB or less.
