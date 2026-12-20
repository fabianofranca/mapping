# Integrated delivery: M3 review gaps — [Não lançado] (épico `epic/m3-review-gaps`, PR #5575, MCP 0.136.0, schema v33)

## Adicionado

- **A1 — `$ln`, `$log` and `anchor.offset` by expression** (component `formatVersion` 4, no raise). `{ "$ln": a }` (natural logarithm) and `{ "$log": [a, base] }` are two new numeric operations; `a ≤ 0`, `base ≤ 0` or `base = 1` give no value. `anchor.offset.main` and `.cross` of the component root take a number or a numeric expression, evaluated with the instance's values (an empty result counts as 0), read the same by the drawing, Snap and a new instance (the MCP batch uses the creation's values). An older app or MCP refuses the new keys at their path.

## Removido

- **The signature import and its extractor (D1, #5525, stage #5492).** The `plan_signature_import` tool leaves `tools/list` (with the importer `planSignatureImport` of `src/model/signatures/` and the error codes only it raised: `signature-invalid`, `type-not-found`, `platform-not-declared`, `signature-mismatch` and `variant-not-found`), and the extractor `mapping-signature.mjs` (the `signature/` folder, `build:signature`) leaves the build and the Release: `mcp-release.yml` and `mcp-prerelease.yml` no longer build, smoke-test or publish it. The workspace's `setup.sh` downloads no extractor and deletes a leftover `tools/mapping-signature.mjs` (and its `.sha256`), printing `Extractor: removed`. The validator still reads the existing signature sheets (they leave in D2). The guide ("Importing signature parameters"), the `spec-author` skill (step 6a), `docs/MCP.md`, `docs/SPEC-FORMAT.md` and `docs/ARCHITECTURE.md` stop describing the import; the test script R26 leaves `docs/TESTING.md` (and block 1 of the full round) together with the extractor lines of R21, R40, R65, R79 and R90 and R69.11.

## Alterado

- **`spec-author`: a difference from the original is drawn or asked (E1, #5528, stage #5492).** The skill ("11. Notices", "Delivery", "Frequent pitfalls") and `docs/SPEC-FORMAT.md` ("Fidelity notices and notice sources") give the three outcomes: draw what the format allows, with no notice; ask the person (accept, or a limitation of Mapping) when it does not; never write a `diverges` without a cited decision. A visual field the format cannot draw is `codeOnly` plus the question, never a permanent notice. The delivery summary lists the questions asked, the answers and each notice with its decision. Information only: no validator rule.
