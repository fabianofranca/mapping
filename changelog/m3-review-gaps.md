# Integrated delivery: M3 review gaps — [Não lançado] (épico `epic/m3-review-gaps`, PR #5575, MCP 0.136.0, schema v33)

## Adicionado

- **`null` removes a base entry in a `variants` case (D2, #5526, stage #5492; specialization `formatVersion` 45).** In a case, a `params` or `slots` entry with the value `null` removes the base's entry of that key from the resolved code, so a case can drop a parameter or slot the base declares. `null` below 45, or for a key the base does not declare, is an error at its path (`spec.nullNeedsBaseKey`).

## Alterado

- **Specialization `formatVersion` 45 (D2).** `SPEC_FORMAT_VERSION` goes from 44 to 45: from 45, `signature` and `ignore` in a `code` entry and in a `variants` case, `fieldModels` at the root and `signature` in a type's `sources` are the error `only allowed up to formatVersion 44`. Versions 1 to 44 are accepted unchanged, and 16 to 44 accept those keys without reading them. `calls`, `formats` and `params` by path or position stay in `code`. The test fixtures move to 45.

## Removido

- **The signature import and its extractor (D1, #5525, stage #5492).** The `plan_signature_import` tool leaves `tools/list` (with the importer `planSignatureImport` of `src/model/signatures/` and the error codes only it raised: `signature-invalid`, `type-not-found`, `platform-not-declared`, `signature-mismatch` and `variant-not-found`), and the extractor `mapping-signature.mjs` (the `signature/` folder, `build:signature`) leaves the build and the Release: `mcp-release.yml` and `mcp-prerelease.yml` no longer build, smoke-test or publish it. The workspace's `setup.sh` downloads no extractor and deletes a leftover `tools/mapping-signature.mjs` (and its `.sha256`), printing `Extractor: removed`. The validator still reads the existing signature sheets (they leave in D2). The guide ("Importing signature parameters"), the `spec-author` skill (step 6a), `docs/MCP.md`, `docs/SPEC-FORMAT.md` and `docs/ARCHITECTURE.md` stop describing the import; the test script R26 leaves `docs/TESTING.md` (and block 1 of the full round) together with the extractor lines of R21, R40, R65, R79 and R90 and R69.11.

- **The signature sheets (D2, #5526).** The validator, `resolveCode`, the library validator (a cited sheet only counts as referenced), the package reader, `docs/SIGNATURE-FORMAT.md` and `docs/signature.schema.json` no longer read or describe a sheet. `get_code_hints`, `get_component`, `get_marking`, `get_annotation` and `find_by_code` carry no `unmapped`, `trailing`, `signature` or `ignore`: the agent reads the parameters no field links in the `definition` of the symbol. The warnings that compared `code.slots`, `ignore` and `params` with a sheet (parameter outside the signature, unknown `ignore` name) leave with it. The `spec-author` skill, `docs/SPEC-FORMAT.md`, `docs/AGENT-GUIDE.md`, `docs/MCP.md` and the specialization help stop describing sheets; the design-tool guard has no exception left.
