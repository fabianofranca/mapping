# Cancel of library package validation — [Não lançado] (épico `epic/library-validation-cancel`, PR #4501, MCP 0.107.3 (patch), schema v30 unchanged)

## Corrigido

- MCP 0.107.3 (patch): a cancelled `validate_library`, `plan_library_update`, `render_catalog` or library operation in a batch (`apply_specialization` or `update_specialization` in `plan_changes`, `propose_changes` or `revise_proposal`) now stops between the steps of the library validation (within ~50 ms plus the step in progress) instead of waiting for the whole validation (~9–10 s on a large design-system library); the next call answers at once. A cancelled validation stores no report, and the results of a call that is not cancelled do not change.
