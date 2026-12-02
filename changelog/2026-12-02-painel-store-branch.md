# `painel.py pull` and `push` stay on the store branch — 2026-12-02 (épico `epic/painel-store-branch`, PR #3521, MCP unchanged, schema v29 unchanged)

## Alterado

- `painel.py pull` and `painel.py push` put the queue store checkout on `<branch>` (created from `<remote>/<branch>` when missing) before acting, so a cloud session's `ccr-*` branch no longer fills with `main`'s commits and is never pushed. They refuse, with a clear error, when the checkout is on another branch with tracked changes outside the paths being pushed; `tests/tooling/queueGitStore.test.ts` covers both cases.
