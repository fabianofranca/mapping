# Update an existing subtree — 2026-12-11 (épico `epic/subtree-update`)

## Pendências

- **Import from a format dialog** (`src/app/FormatImportDialog.tsx`): a `marking` format shows a "Marking" `Select` (`MarkingSelect`, `src/app/formatDialogParts.tsx`) with two options, "None (the plugin creates what it reads)" and the selected marking, which is the default. It sits where the "Target" container `Select` sits for a `container` format. No new token, icon or control: it is the existing `Select` from `src/ui/controls/` (stage #3609, B3, decision 27).
- **Marking selector in the import dialog (guide and preview):** the Mapping DS artifact's guide and preview of `FormatImportDialog` still show only the "Target" container selector. They need the second state for a `marking` format: the "Marking" `Select` with its two options ("None (the plugin creates what it reads)" and the selected marking) and the review's update rows. No new component, token or icon is involved.
- The other phases of #3609 (`update_tree`, `get_tree` `nodeRefs`, the validator's re-read warning, the combined batch and the two cloud scripts) change no component, token or icon.

## Sincronização

No recording by the agent: the Mapping DS artifact was not edited in this closing. The only pending item is the guide and preview of the "Marking" selector above.

## Ficou sem gravar

- The "Marking" selector in the guide and preview of `FormatImportDialog` of the Mapping DS artifact. Motivo: the closing session works on the repository and does not edit the artifact; the item stays for the next session that syncs the design system.
- A visual check of the dialog with the new selector at 1280×720 and 900×720 in both themes. Motivo: the check belongs to the cloud script R115 (step 12), which passed in the tester round on commit a5ee3ca; no preview was rendered here.
