# Replace the retired GitHub MCP references in the delivery workflow with gh api — [Não lançado] (épico `epic/portable-flow`, PR #3855, MCP unchanged, schema v29 unchanged)

## Alterado

- Records opened with the epic; each phase adds its own item.
- For whoever drives the flow (#3365, GH1): `docs/FLOW.md`, `docs/TESTING-NUVEM.md` and the context hook no longer cite the retired GitHub MCP. Each call is its `gh api` REST form (issue search, squash or merge of a PR, check runs, `mergeable_state`, the Actions runs of a branch or merge commit, the release by tag); the PR gate recognizes only `Bash` forms of opening a PR and `.claude/settings.json` matches `Bash` only. `tests/tooling/retiredGithubMcp.test.ts` keeps `mcp__github__`, "GitHub MCP" and the GitHub MCP tool names out of `docs/`, `.agents/`, `.claude/`, `scripts/`, `examples/workspace/`, `AGENTS.md` and `README.md`.
