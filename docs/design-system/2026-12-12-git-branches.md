# Switch and delete branches in the History window — 2026-12-12 (épico `epic/git-branches`)

## Pendências

- `BranchPicker` (popover with filter, Local and Remote sections, rows with ahead/behind and merged badge, ⋯ menu), built from `Popover` and `ActionMenu`.
- The switch dialogs (`SwitchFlow`: uncommitted changes with a radio group of three choices, missing project, detached `HEAD`, refusal with a terminal command and Copy) and `BranchNotice` (Back to the previous branch).
- The strip's branch button and `data-switch-progress` line, and the status bar's branch item (`data-status-branch`). No new icon.
- `DeleteBranchDialog` (`DeleteFlow`): the plain confirmation (Cancel focused) and the danger notice (commits, tip hash with Copy, **Delete anyway** checkbox enabling the danger **Delete** button), both with the `git push` command in a `Command` block; and the deleted notice with **Undo** (`BranchNotice`). Built from `Dialog`, `Button`, `Choice`, `Banner`; no new icon.
- BR6 added no component: the test script R123 (`docs/TESTING.md`) has the visual pass of the picker, the switch and delete dialogs and the two notices, at 1280×720 and 900×720 in both themes; the findings of that pass, if any, land here.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-12: version 173 (one publish, index last, `lastChange` filled; no DS file deleted). Four new components, each with a guide and a preview: `BranchPicker` (popover with filter, Local and Remote sections, rows with ahead/behind and a "merged" badge, ⋯ menu built from `Popover` and `ActionMenu`, every disabled-item state with its reason), `SwitchFlow` (uncommitted changes with the three choices and their reasons, missing project, detached `HEAD`, refusal with the command and Copy, failure with Try again), `BranchNotice` (switched with Back, project missing, deleted with Undo and the Undo failure) and `DeleteBranchDialog` (plain and danger variants, `Command` block, tip hash with Copy, the **Delete anyway** checkbox, refusal and failures). Updated `HistoryBranchBar` (the name is now the `ghost` `sm` button that opens the picker, the `data-switch-progress` line, new previews) and `StatusBar` (the `data-status-branch` item, in six states). No new icon, token or control. Contrast, computed from `tokens.json` in the light and dark themes: text 16.56 / 13.56; secondary text 6.00 / 6.39 (4.85 / 4.95 on `color-selection`); `color-danger` 5.62 / 7.16, all above 4.5:1. Nothing was checked in a browser: the previews are static HTML built from the JSX and the CSS of `src/ui/history/*` and `src/theme/panels.css`, checked only for balanced tags; they were not seen rendered in either theme.

## Ficou sem gravar

- The visual pass of R123 (1280×720 and 900×720, both themes) and its findings. Motivo: the pass belongs to the tester and was not run by the closing; the new previews were not seen rendered.
- The classes `.branch-*`, `.switch-*`, `.history-switch-progress` and `.merge-command` in the artifact's `components/bundle.css`. Motivo: the previews declare them inline, as the `MergeBranchDialog` and `HistoryBranchBar` ones already did; editing `bundle.css` changes every DS preview and was not asked for.
- The component map and count in `docs/DESIGN-SYSTEM.md` (the artifact now has 84 components with a guide, version 173). Motivo: the map lists none of the neighboring dialogs of the History window either; adding these four alone would make it inconsistent, and it is a docs change outside the closing's two sections.
