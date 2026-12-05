# Tester API canary workflow — 2026-12-05 (épico `epic/tester-api-canary`, PR #4331, MCP unchanged, schema v29 unchanged)

Fast track #4324.

## Adicionado

- For whoever drives the flow (#4324): `.github/workflows/tester-api.yml`, a `workflow_dispatch` workflow that runs the cloud tester on a GitHub Actions runner with Claude Code billed to the `ANTHROPIC_API_KEY` secret (Haiku 5.5, effort `low` or `medium`), uploads the JSON result and posts the run's cost on the report issue. Only for the canary; the coordinator keeps creating testers on the subscription.
