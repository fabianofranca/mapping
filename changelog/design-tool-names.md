# Design-tool names out of the core, the docs and the examples — [Não lançado] (épico `epic/design-tool-names`, PR #4932, MCP 0.120.1, schema v30 unchanged)

## Adicionado

- Workflow: the design-tool guard test (`tests/tooling/designToolGuard.test.ts`, exceptions in `tests/tooling/designToolAllowlist.ts`) fails on a design tool's name outside the signature extractor's places, with file and line (DT4).

## Alterado

- The MCP tool descriptions (`propose_changes`, `find_by_source`, `find_types_by_source`, `import_icons`, `plan_signature_import`), the comments of the core, the format docs (`FORMAT.md`, `SPEC-FORMAT.md`, `COMPONENT-FORMAT.md`, `PROPOSAL-FORMAT.md`, `ARCHITECTURE.md`), the README and the Help page use neutral design-tool names and example values (`design-tool`, `Design file: Store v3 › Checkout`); no behavior changes (DT1).
- The `sdui-backend` example's design source is now `design-tool` (library `version` stays 4), the `drawing-keys` icon `icon-figma-evenodd` is `icon-evenodd-export` (fixture renamed), and the proposal example is "Checkout from the design" (id `checkout-design`, origin `Design file: Store v3 › Checkout`; zip regenerated); the test scripts R4, R6.8b, R10.10, R39 and R102.11 follow (DT3).
- The agent guide, the `spec-author` skill, `docs/MCP.md` (outside the extractor's own lines) and the signature docs (`SIGNATURE-FORMAT.md`, `signature.schema.json`) use neutral design-tool names; the extractor's reader keeps its name on its command line (DT2).
