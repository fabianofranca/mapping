# History refresh and LFS notice reading — [Não lançado] (épico `epic/history-refresh`, PR #4050, MCP unchanged, schema v29 unchanged)

## Adicionado

- Records opened with the epic; each phase adds its own item.

## Alterado

- Opening a commit or a comparison in the History no longer reads every image to find Git LFS pointers: the notice reads only the trees and the blobs of 1 KB or less.
