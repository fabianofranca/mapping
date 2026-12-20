# Integrated delivery: M3 review gaps — [Não lançado] (épico `epic/m3-review-gaps`, PR #5575, MCP 0.136.0, schema v33)

## Adicionado

- (to be filled by the phases)

## Removido

- **The signature import and its extractor (D1, #5525, stage #5492).** The `plan_signature_import` tool leaves `tools/list` (with the importer `planSignatureImport` of `src/model/signatures/` and the error codes only it raised: `signature-invalid`, `type-not-found`, `platform-not-declared`, `signature-mismatch` and `variant-not-found`), and the extractor `mapping-signature.mjs` (the `signature/` folder, `build:signature`) leaves the build and the Release: `mcp-release.yml` and `mcp-prerelease.yml` no longer build, smoke-test or publish it. The workspace's `setup.sh` downloads no extractor and deletes a leftover `tools/mapping-signature.mjs` (and its `.sha256`), printing `Extractor: removed`. The validator still reads the existing signature sheets (they leave in D2). The guide ("Importing signature parameters"), the `spec-author` skill (step 6a), `docs/MCP.md`, `docs/SPEC-FORMAT.md` and `docs/ARCHITECTURE.md` stop describing the import; the test script R26 leaves `docs/TESTING.md` (and block 1 of the full round) together with the extractor lines of R21, R40, R65, R79 and R90 and R69.11.

## Alterado

- **`spec-author`: a difference from the original is drawn or asked (E1, #5528, stage #5492).** The skill ("11. Notices", "Delivery", "Frequent pitfalls") and `docs/SPEC-FORMAT.md` ("Fidelity notices and notice sources") give the three outcomes: draw what the format allows, with no notice; ask the person (accept, or a limitation of Mapping) when it does not; never write a `diverges` without a cited decision. A visual field the format cannot draw is `codeOnly` plus the question, never a permanent notice. The delivery summary lists the questions asked, the answers and each notice with its decision. Information only: no validator rule.

- `audit_container` and the batch's `design`: the instance drawn alone now sits on the library's surface of each drawing mode (its `surface` token, else `background`; Material 3: `#FEF7FF` light, `#141218` dark) instead of white; white stays only when the library declares neither or the container has no library. A screen on the library's `surface`/`background` keeps none of the default-color contrast findings; a screen on a literal background (for example a `#FFFFFF` Material 3 screen, which does not follow the dark mode) now keeps the ones the white copy hid by accident (R133.23: three default spacers on `#FFFFFF` now show one `contrast-low` item in `dark`). The copy also leaves out an enum field named `color` whose options are the library's color tokens (the Material 3 token enum), so a color the agent picked stays its own finding. A project with no library (the full example) is unchanged. The cost does not change.
