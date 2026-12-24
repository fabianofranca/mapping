# Mirror containers — [Não lançado] (épico `epic/mirror-containers`, PR #5906, MCP 0.142.0, schema v36)

## Adicionado

- Mirror containers in the format (schema 36): a container may carry `mirrorOf`, the id of the original it repeats. It takes the original's size and settings, has no image or background of its own and holds only its own markings; an inconsistent mirror is reported and repaired without deleting data. An older app opens a project of the new schema read-only.

## Alterado

- `npm run perf:canvas` and `npm run perf:app` take `--copias <k>`: the first k screens duplicated beside their originals, with their markings and annotations.
