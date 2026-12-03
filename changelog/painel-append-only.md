# Queue panel: registries and MCP version mentions are append-only — [Não lançado] (épico `epic/painel-append-only`, PR #3779, MCP unchanged, schema v29 unchanged)

## Corrigido

- The queue panel no longer holds stages apart for sharing only a registry that every stage appends to (`docs/TESTING-NUVEM.md#inicio` and `#what-to-run`, `tests/tooling/testingGuide.test.ts`, `tests/examples/featureCoverage.test.ts` and `.ts`, `src/i18n/modelMessagesTemplatesPtBR.ts`, `docs/TESTING.md#appendix-a-for-the-tester-agent`) or an MCP version mention (`docs/MCP.md#installation` and `#publishing-a-version-maintainers`, which also get small real additions that git merges): they join `APPEND_ONLY` in `painel.py`, which git merges and the gates check. The queue and detailing skills print the same list (#3764).
