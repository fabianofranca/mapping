# A format an agent maps to on its own — 2026-12-03 (épico `epic/format-discovery`, stage #3088, PR #3898, MCP 0.95.0, schema v29 unchanged; MCP minor, schema unchanged)

Provisional version: `0.95.0` (the next free minor over `main` `0.93.0` and the open epics, `merge-follow-ups` at `0.94.0`); the closing sets the final one.

## Adicionado

- The discovery measurement harness (`scripts/testing/discovery-bench/`, #3821): `prepare`, `run`, `collect`, `review`, `report` and `compare` over four fixed cases (a tag, a list row, a toolbar, a chip group) given to a fresh agent that holds a design stand-in server and the Mapping server under test; the grade is `valid`, `fidelity` and where it got stuck. `--mcp <file>` measures another build and `--dry-run` runs the whole pipeline in `npm test` with no model. The rule of the stages (P4) and "Discovery measurement (on demand)" in `docs/TESTING.md`.
