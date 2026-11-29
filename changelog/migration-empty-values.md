# Empty values of migrated fields — [Não lançado] (épico `epic/migration-empty-values`, PR #0, MCP 0.74.1, schema v26, unchanged)

## Corrigido

- Applying a proposal that updates a library no longer leaves the empty values of the removed or renamed fields as `unknown-field` pending items: after **Apply accepted**, the key of a field that a `remove-field` or `rename-field` step took out of the type leaves `values` in every annotation, including the ones where the field was empty, and the app's result matches what `plan_changes` predicted (#3160).

## Alterado

- The `e2e` job of `ci.yml` has a 10-minute timeout (it was 7): it was canceled by it on two runs of a phase PR (7.1 and 7.3 min) while the other PRs took 5.5 to 6.6 min. Raised with the owner's authorization (#3160).
