# Empty values of migrated fields — [Não lançado] (épico `epic/migration-empty-values`, PR #0, MCP 0.74.1, schema v26, unchanged)

## Corrigido

- Applying a proposal that updates a library no longer leaves the empty values of the removed or renamed fields as `unknown-field` pending items: after **Apply accepted**, the key of a field that a `remove-field` or `rename-field` step took out of the type leaves `values` in every annotation, including the ones where the field was empty, and the app's result matches what `plan_changes` predicted (#3160).
