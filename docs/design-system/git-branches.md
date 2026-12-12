# Switch and delete branches in the History window — [Não lançado] (épico `epic/git-branches`)

## Pendências

- `BranchPicker` (popover with filter, Local and Remote sections, rows with ahead/behind and merged badge, ⋯ menu), built from `Popover` and `ActionMenu`.
- The switch dialogs (`SwitchFlow`: uncommitted changes with a radio group of three choices, missing project, detached `HEAD`, refusal with a terminal command and Copy) and `BranchNotice` (Back to the previous branch).
- The strip's branch button and `data-switch-progress` line, and the status bar's branch item (`data-status-branch`). No new icon.
- `DeleteBranchDialog` (`DeleteFlow`): the plain confirmation (Cancel focused) and the danger notice (commits, tip hash with Copy, **Delete anyway** checkbox enabling the danger **Delete** button), both with the `git push` command in a `Command` block; and the deleted notice with **Undo** (`BranchNotice`). Built from `Dialog`, `Button`, `Choice`, `Banner`; no new icon.
- BR6 added no component: the test script R123 (`docs/TESTING.md`) has the visual pass of the picker, the switch and delete dialogs and the two notices, at 1280×720 and 900×720 in both themes; the findings of that pass, if any, land here.
