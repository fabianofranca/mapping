# Update an existing subtree — [Não lançado] (épico `epic/subtree-update`)

## Pendências

- **Import from a format dialog** (`src/app/FormatImportDialog.tsx`): a `marking` format shows a "Marking" `Select` (`MarkingSelect`, `src/app/formatDialogParts.tsx`) with two options, "None (the plugin creates what it reads)" and the selected marking, which is the default. It sits where the "Target" container `Select` sits for a `container` format. No new token, icon or control: it is the existing `Select` from `src/ui/controls/` (stage #3609, B3, decision 27).
