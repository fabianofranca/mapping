# Merge proposals, reserve and ambiguous paths (MCP) — [Não lançado] (épico `epic/proposal-edges`, PR #4063, MCP 0.99.5, schema v29 unchanged)

## Adicionado

- Records opened with the epic; each phase adds its own item.

## Corrigido

- The hints of a merge proposal (`get_proposal_review` and the `merge-proposal` refusal of `revise_proposal`) name the project folder (`git add <absolute path>`), no longer `git add mapping.json`, which left out the proposal folder.
- `propose_changes` with `supersedes` pointing at a merge proposal is refused (`merge-proposal`): it no longer closes the person's pending review.
- The merge driver says `no common base (both branches created this file); ours stays` for a `mapping.json` that both branches created, instead of "base is not valid JSON".
- The `revise_proposal` description names `operationsFile`.
- A preview's `project-mismatch` names `ref` when `ref` and `proposal` are from different projects, instead of blaming a `project` that was never sent.
- An `images-overlap` caused by an open proposal's replaced container names the container it creates (`mapping://<project>/i/<id>`), not a `~` piece, in the errors and in `invariantIssues`.
- The space a replaced container frees is read from the project on disk: after another proposal moves the deleted container, its old spot is held by the creation again and the spot it moved to is not; a creation already on disk holds no reserve.
- A relative path that two folders of the same name hold (two scratch folders called `scratch`) is refused (`ambiguous-path`, with both real paths in `candidates`) instead of taking the first.
