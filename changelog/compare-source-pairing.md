# compareProposals pairs each new change once — [Não lançado] (épico `epic/compare-source-pairing`, PR #3667, MCP 0.89.1, schema v29 unchanged)

MCP patch, schema unchanged, proposal formatVersion unchanged.

## Corrigido

- When a proposal is superseded, a change of the new proposal now counts for at most one change of the old one, so a second creation with the same `source` shows as "missing in the new one" (app) and counts as `missing` in `inNewProposal` (MCP), instead of being paired again.
