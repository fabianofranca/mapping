# Review bar keeps a committed merge proposal's folder — [Não lançado] (épico `epic/merge-restore-cleanup`, PR #5642, MCP 0.135.4, schema v33)

## Corrigido

- The review bar no longer concludes (and deletes the committed folder of) a reviewed merge proposal that is not open during a merge started from the terminal.
- A merge review that ends while the repository folder cannot be read now shows a notice with the button to connect it; once connected, the proposal's folder is removed if it is not committed.
- The History window's merge notice hides **Review merge** once the merge proposal's folder is gone (after Conclude merge… and a canceled commit dialog), so it can no longer raise an error from there.
- "Restore this version" is off, with a tooltip, while a proposal is under review, and a restore that finishes after you switched project no longer opens its review in the new project.
- The merge notice over the canvas, when no merge is in progress, now says "This merge is no longer in progress." and offers **Review** and **Discard**; Discard asks first and removes the proposal's folder (git shows the removal).
- Discard merge now shows the "Merge discarded" notice after the project reopens (it was lost with the editor that closed).

## Alterado

- A "Restore this version" proposal no longer shows in the Proposals window, its counts or the fresh badge, and its folder is removed when its review ends (kept if committed).
- After a restore review ends applied, a notice over the canvas says "Version <hash> restored. Its changes are not committed yet." with **Commit…**, which opens the commit dialog, and a dismiss button.
- An open restore proposal that is not under review now shows "Restore of <hash> waiting for review" over the canvas, with **Review** and **Discard** (Discard asks first and removes the proposal's folder).
