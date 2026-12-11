# The fast-track size cap does not count `tests/tooling/**` — 2026-12-11 (épico `epic/fast-track-cap-tests`, PR #5077, MCP unchanged, schema v30 unchanged)

For those who run the delivery workflow (the owner and the agents).

## Alterado

- The fast track (`/via-rapida`) size cap of 80 lines inserted plus removed no longer counts `tests/tooling/**`, besides `changelog/` and `docs/design-system/`: the failing-first tests of a small change to a script or a hook stop being the reason it is refused. The tests are still required where the skill or `docs/PROCESS.md` asks for them (#5073).
