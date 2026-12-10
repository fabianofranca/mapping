# dist/index.html growth measured by CI — [Não lançado] (épico `epic/dist-measure-only`, PR #5000, MCP 0.121.0, schema v30)

## Alterado

- CI now measures `dist/index.html` against the PR's base: the `dist/index.html size` step writes the size, the base's size and the growth to the job summary (`scripts/ci/distSize.mjs`) and warns, never fails, above 100 KiB of growth.
