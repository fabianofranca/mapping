# A canceled MCP snapshot no longer blocks the next ones — [Não lançado] (épico `epic/snapshot-orphan-draft`, PR #0, MCP unchanged, schema v27)

## Corrigido

- **`snapshot-publish` of `mcp-prerelease.yml` recovers from a canceled run (for whoever drives the flow, #2905):** a push that canceled the run in the middle of `gh release create` left a draft `mcp-snapshot-pr<N>` with no tag, and every later push of the PR failed with `Reference does not exist (HTTP 422)` until someone deleted the draft by hand. The step now deletes a draft release that has no tag before publishing, so the snapshot is created again.
