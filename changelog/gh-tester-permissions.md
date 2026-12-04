# Unattended sessions: allow tester scripts and delivery `gh api` writes — [Não lançado] (épico `epic/gh-tester-permissions`, PR #4036, MCP unchanged, schema v29 unchanged)

## Alterado

- `.claude/settings.json` now allows in `permissions.allow` the tester scripts (`node scripts/testing/cloud.mjs`, `round-guide.mjs`, `fiel.mjs` and `scripts/testing/cloud-up.sh`) and the narrowly scoped `gh api` writes of the delivery flow on this repository (issues, comments, labels, sub-issues, PR creation and edit, the rerun of failed jobs), so an unattended Auto-mode session no longer stalls on the classifier for them; the PR merge endpoint is deliberately left out
- the "Limits" paragraph of `docs/FLOW.md` lists those entries, and the tester guide no longer puts an `APOIO=` assignment in front of `cloud.mjs mark` (it would stop the allow rule from matching) (#3897)
