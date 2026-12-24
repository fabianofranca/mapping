# Mirror containers — [Não lançado] (épico `epic/mirror-containers`, PR #5906, MCP 0.142.0, schema v36)

## Adicionado

- Mirror containers in the format (schema 36): a container may carry `mirrorOf`, the id of the original it repeats. It takes the original's size and settings, has no image or background of its own and holds only its own markings; an inconsistent mirror is reported and repaired without deleting data. An older app opens a project of the new schema read-only.
- The canvas draws a mirror: the original's image or background and component drawings, live, under the mirror's own markings; a tap on the mirrored content selects the mirror, and a mirror without a name is titled "Mirror of <original>". The image export draws the composed screen.
- Proposing a mirror: `add_container` takes `mirrorOf` (the original, with only `name`, `source`, `page`, `beside` or `center` of its own). A proposal that creates or removes one is written at proposal `formatVersion` 25, the review shows "Mirror of: <name>", and a proposal that removes an original lists the removal of its mirrors.

## Alterado

- `npm run perf:canvas` and `npm run perf:app` take `--copias <k>`: the first k screens duplicated beside their originals, with their markings and annotations, and `--espelhos <k>` puts a mirror beside each of the first k screens, to compare the two.
