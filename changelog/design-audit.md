# Design audit — [Não lançado] (épico `epic/design-audit`, PR #4156, MCP 0.102.0 (minor, provisional; specialization formatVersion, component format, app and viewer unchanged), schema v29 unchanged)

## Adicionado

- The design audit's pure model in `src/model/design/audit/`: the finding and skip types, the check list `DESIGN_CHECKS` of twelve codes, each tied to its design rule id, the library of a container and its rule changes, sibling sets and gaps, the texts of a drawing, the accessibility adapter over `accessibilityAudit`, and `auditContainer`. No tool exposes it yet. `spacing.consistent` and `alignment.near-miss` gain the parameters `maxDifference = 4` and `minOffset = 1`.
