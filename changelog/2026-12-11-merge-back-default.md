# Queue: merge-back by default — 2026-12-11 (épico `epic/merge-back-default`, PR #5132, MCP 0.125.0 (no MCP change), schema v30 unchanged)

## Alterado

- The queue coordinator starts every run with `painel.py start … --merge-back`: a file shared with a started stage no longer holds a stage. When a stage reaches `main`, the coordinator brings `main` into the started epics that share a file with it (the sync session `SM<k>`). Only a real dependency (`**Depende de:**`), the owner's `hold`, an incomplete ficha, the slots, the quota holds, the schema rule and the exclusive stage still hold a stage. The file hold (`--file-hold`) runs only when the owner orders it in the queue chat, recorded as a queue rule.
