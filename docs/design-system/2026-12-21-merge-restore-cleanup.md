# Review bar keeps a committed merge proposal's folder — 2026-12-21 (épico `epic/merge-restore-cleanup`)

## Pendências

- `ConnectToConcludeNotice` (`src/ui/review/ConnectToConcludeNotice.tsx`, phase B2): a `Notice` (`tone="info"`, `size="sm"`, `merge` icon) in the canvas's start corner, with one primary `Button` ("Allow reading the repository" or "Connect repository…"); it shows while a merge review ended without the repository readable. It uses existing tokens only; to be placed in the design system with the other canvas notices.
- **Merge review notice, no merge in progress** (C1, #5634): a variant of the notice over the canvas (`MergeReviewNotice`) with the text "This merge is no longer in progress.", **Review** (primary) and **Discard** (secondary), and its confirmation, an alert `Dialog` with Cancel (focused) and a danger **Discard**. Pending item for the design system's notice page.
- **Restored notice and waiting restore notice** (E2, #5637): two `Notice`s (`tone="info"`, `size="sm"`, `history` icon) in the canvas's start corner. `RestoredNotice` ("Version <hash> restored. Its changes are not committed yet.") has a primary **Commit…** `Button` and the notice's dismiss; `RestoreReviewNotice` ("Restore of <hash> waiting for review") has a primary **Review** and a secondary **Discard** with the same alert-dialog confirmation as the merge notice. Existing tokens only; pending items for the design system's notice page.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-21: version 180. Written to the `Notice` guide (`components/Notice/README.md`), a new "merge and restore notices over the canvas" paragraph covering `ConnectToConcludeNotice`, `MergeReviewNotice` (with its alert-dialog confirmation), `RestoredNotice` and `RestoreReviewNotice`. All three pending items recorded; text only, no token, no preview, no DS file deleted. The index was read right before and its `lastChange` filled in.

## Ficou sem gravar

None.
