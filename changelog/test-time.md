# CI test time — the product shards split and load timeouts (A), the queue tooling tests on a forked harness in their own CI job (B): integrated delivery of #4717 and #4768 — [Não lançado] (épico `epic/test-time`, PR #4779, MCP unchanged, schema v30 unchanged)

## Alterado

- Stage in progress (#4717, with #4768): CI test time — the product shards split and load timeouts (A), the queue tooling tests on a forked harness in their own CI job (B): integrated delivery of #4717 and #4768. The entries of each phase are added as the phases land.
- Every `painel.py` test file (68 files of `tests/tooling`) now runs the panel through the forked-worker harness; 5 files keep a real process (B2, #4775).
