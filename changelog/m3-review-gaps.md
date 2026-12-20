# Integrated delivery: M3 review gaps — [Não lançado] (épico `epic/m3-review-gaps`, PR #5575, MCP 0.136.0, schema v33)

## Adicionado

- (to be filled by the phases)

## Removido

- **The signature import and its extractor (D1, #5525, stage #5492).** The `plan_signature_import` tool leaves `tools/list` (with the importer `planSignatureImport` of `src/model/signatures/` and the error codes only it raised: `signature-invalid`, `type-not-found`, `platform-not-declared`, `signature-mismatch` and `variant-not-found`), and the extractor `mapping-signature.mjs` (the `signature/` folder, `build:signature`) leaves the build and the Release: `mcp-release.yml` and `mcp-prerelease.yml` no longer build, smoke-test or publish it. The workspace's `setup.sh` downloads no extractor and deletes a leftover `tools/mapping-signature.mjs` (and its `.sha256`), printing `Extractor: removed`. The validator still reads the existing signature sheets (they leave in D2). The guide ("Importing signature parameters"), the `spec-author` skill (step 6a), `docs/MCP.md`, `docs/SPEC-FORMAT.md` and `docs/ARCHITECTURE.md` stop describing the import; the test script R26 leaves `docs/TESTING.md` (and block 1 of the full round) together with the extractor lines of R21, R40, R65, R79 and R90 and R69.11.
