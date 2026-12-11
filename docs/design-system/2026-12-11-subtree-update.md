# Update an existing subtree — 2026-12-11 (épico `epic/subtree-update`)

## Pendências

- **Import from a format dialog** (`src/app/FormatImportDialog.tsx`): a `marking` format shows a "Marking" `Select` (`MarkingSelect`, `src/app/formatDialogParts.tsx`) with two options, "None (the plugin creates what it reads)" and the selected marking, which is the default. It sits where the "Target" container `Select` sits for a `container` format. No new token, icon or control: it is the existing `Select` from `src/ui/controls/` (stage #3609, B3, decision 27).
- The other phases of #3609 (`update_tree`, `get_tree` `nodeRefs`, the validator's re-read warning, the combined batch and the two cloud scripts) change no component, token or icon.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-11: version 1796963384-ca69 (slug 837f91c6-aabd-477f-b7e4-7ad32bd6bb7e). The new "Marking selector" bullet (in the artifact's own language) in the ConfirmDialogs README (the import dialog has no component of its own in the artifact) and two static preview cards of the dialog (a marking selected, nothing selected). The previews were not opened in a browser.

## Ficou sem gravar

- A visual check of the two new preview cards in a browser, and of the dialog with the new selector at 1280×720 and 900×720 in both themes. Motivo: the session that wrote the artifact could not render it, and the cloud script R115 (step 12) checks the real dialog, not the preview cards.
