# MCP: other batches plan while a proposal creates a page and a container — [Não lançado] (épico `epic/mcp-page-missing-reserve`, PR #3276, MCP 0.76.1, schema v26 unchanged)

## Corrigido

- While a proposal was open that creates a page and a container on it, every other batch (`plan_changes`, `propose_changes`) failed with `invariantIssues: page-missing`. Other batches now plan and propose normally (#3004).
