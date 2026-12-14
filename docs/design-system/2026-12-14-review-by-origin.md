# Review by origin — 2026-12-14 (épico `epic/review-by-origin`)

## Pendências

- RV2 replaces the kind icon of a History change row with the text badge; until then the "New" badge is a text tag beside it (RV1).
- RV2: the change row (title, text badge **Novo / Alterado / Removido**, trailing chevron that rotates, hover background, inline Before/After) is new and needs a Design System entry.
- RV3: the changed field (warning background, left bar on the value cell, chevron toggle in the label column) and its previous-value panel ("Before" struck, decision in an agent proposal) are new and need a Design System entry.
- RV4: the **Only changed** filter and the **Show previous / Hide previous** button above the fields of a changed item, the "New" / "Removed" badge beside a pair or field, and the Table window's changed cell (warning background, previous value on click), new row badge and struck removed row are new and need a Design System entry.
- RV5: the mini canvas side control (`Segmented` Before | After) above one zoomable box with the zoom − / + and fit icon buttons in its top corner is new and needs a Design System entry.
- RV6: the **Ours | Theirs** control (`Segmented`, per field and in the item header), the merge bar (counts, All ours / All theirs, Conclude merge…, Discard merge), the state badges and Conflicts group of the Changes window and the project notice "Merge with N conflicts to review" are new and need a Design System entry.
- RV7: the **Edit** third side of the Ours | Theirs control, the inline editor of a conflict (Base / Ours / Theirs list above a `TextField`, Save and Cancel) and the **Edited** badge are new and need a Design System entry.
- RV8: the **Only conflicts | All** filter (`Segmented`, the disabled **All** with its tooltip without History) above the Changes window, the read-only **Coming in directly (N)** group of entry rows, and the Merge branch dialog's two actions for a merge with no conflict (**Review first** primary, **Merge directly** secondary, in place of **Prepare merge**) are new and need a Design System entry.
- RV9 and RV10: no new pending item (no new component; RV10 only adds the test script).

## Sincronização

Gravado no artefato **Mapping** on 2026-12-14: version 174 (`1797270294-88e6`). Eight component entries were added as README-only guides (no preview, in pt-BR like the rest of the artifact), one per pending item above: `ChangeBadge` (RV2 badge), `ChangeEntryRow` (RV2 row), `ChangedField` (RV3), `ChangedOnlyControls` (RV4: Only changed, Show previous, pair and field badges, Table window cell), `ReviewMiniCanvas` (RV5), `MergeSide` (RV6 and RV7: Ours | Theirs | Edit, the editor, the Edited badge), `MergeBar` (RV6: merge bar, state badges, Conflicts group, project notice) and `ChangesFilter` (RV8: Only conflicts | All, Coming in directly, the Merge branch dialog's two actions). No token or icon was added. The RV2 kind-icon replacement note of the first pending item is covered by `ChangeBadge`; the older `ChangeKind` and `ChangeMark` entries were not edited. RV9 and RV10 had no pending item.

## Ficou sem gravar

- **Previews of the eight new entries** (RV2 to RV8): live `preview.html` cards and the contrast check of the new badges and bars in both themes. Motivo: the closing wrote the README of each entry from the code and the CSS only; a faithful preview needs the guide's rendering of each state (decision, merge, filter) and was left to the next DS pass rather than approximated.
- **Existing entries to update for the review by origin** (`ReviewHeader`, `ReviewRow`, `ChangePopover`, `ImageCompare`, `WhatChanges`, `OtherChanges`, `MergeBranchDialog`, `Revisao.md`): they still describe the earlier popover, kind-icon and "What changes" layout. Motivo: rewriting them touches live shared pages that people edit and needs the board-by-board comparison of the tester's R132; the new entries above carry the new behavior meanwhile.
