# A format an agent maps to on its own — 2026-12-03 (épico `epic/format-discovery`, stage #3088, PR #3898, MCP 0.95.0, schema v29 unchanged; MCP minor, schema unchanged)

Provisional version: `0.95.0` (the next free minor over `main` `0.93.0` and the open epics, `merge-follow-ups` at `0.94.0`); the closing sets the final one.

## Adicionado

- The discovery measurement harness (`scripts/testing/discovery-bench/`, #3821): `prepare`, `run`, `collect`, `review`, `report` and `compare` over four fixed cases (a tag, a list row, a toolbar, a chip group) given to a fresh agent that holds a design stand-in server and the Mapping server under test; the grade is `valid`, `fidelity` and where it got stuck. `--mcp <file>` measures another build and `--dry-run` runs the whole pipeline in `npm test` with no model. The rule of the stages (P4) and "Discovery measurement (on demand)" in `docs/TESTING.md`.
- A table of equivalents in `docs/COMPONENT-FORMAT.md` (`### Equivalents in other vocabularies`) that maps the keys and values other vocabularies use (CSS, flexbox, mobile layout) to the ones this format writes; it is generated from `src/model/components/keyEquivalents.ts` and a test keeps the two equal.
- `plan_tokens_import` (#3818, read-only): DTCG documents (`.json` files inside the roots or inline) become the `tokens` of a library of `formatVersion` 23 or more, with the base plus one document per entry of a mode axis, `names` (`leaf` or `path`), and the whole `spec` (only `tokens` changed, key order kept) with a report of what was converted, renamed, dropped (each with its reason), replaced, kept and ignored; the new error code `dtcg-invalid` carries the path of the first problem. The reader lives in `src/model/dtcg/` and is documented in `docs/SPEC-FORMAT.md` ("DTCG documents: import and export").
- A hint for DTCG pasted into `tokens` (`spec.tokenKeyDtcg`): `unknown key: color; this looks like a DTCG document: convert it with plan_tokens_import`, also on a `$type` inside a `$value` wrapper; a plain unknown key keeps its text.

## Alterado

- The component validation names the equivalent: a key from another vocabulary now reads `unknown key: justifyContent; this format uses layout.justify` (`component.unknownKeyUse`), and a foreign value reads `…; this format writes "flex-start" as start` (`component.expectedOneOfUse` and its siblings). The same texts come out in pt-BR.
- The `dist/index.html` ceiling went up 16 KiB, from 3145728 to 3162112, by the budget rule; above the limits, ceiling `bug` #3944 for the owner to review.
