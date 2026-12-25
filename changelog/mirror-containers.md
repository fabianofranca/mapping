# Mirror containers — [Não lançado] (épico `epic/mirror-containers`, PR #5906, MCP 0.144.0, schema v36)

## Adicionado

- Mirror containers in the format (schema 36): a container may carry `mirrorOf`, the id of the original it repeats. It takes the original's size and settings, has no image or background of its own and holds only its own markings; an inconsistent mirror is reported and repaired without deleting data. An older app opens a project of the new schema read-only.
- The canvas draws a mirror: the original's image or background and component drawings, live, under the mirror's own markings; a tap on the mirrored content selects the mirror, and a mirror without a name is titled "Mirror of <original>". The image export draws the composed screen.
- MCP reads and drawing of a mirror: `get_container`, `get_project`, `get_tree`, `list_markings` and `get_code_hints` say which container it mirrors (`mirrorOf`; `mirrors` on an original), and `get_marking_image`, `get_container_file`, `render_*` show the mirror composed with its original; `audit_container` measures only the mirror's own markings, over the original's background.
- Proposing a mirror: `add_container` takes `mirrorOf` (the original, with only `name`, `source`, `page`, `beside` or `center` of its own). A proposal that creates or removes one is written at proposal `formatVersion` 25, the review shows "Mirror of: <name>", and a proposal that removes an original lists the removal of its mirrors.
- Material 3 (Compose): the `scrim` type, the film at 32% of the scrim color that dims the screen behind a modal, marked over a mirror of the base screen; its notes say where the scrim lives in Compose.
- "Create mirror" in a container's menu (Marking tree and canvas), beside Duplicate: the mirror is born to the right of the original with its scale, selected, in one undo entry; on a mirror it mirrors the same original.
- A "Mirror" section in the Details: a mirror says what it mirrors and goes to the original, an original lists its mirrors. On a mirror the settings it takes from the original read "Follows the original", size, background and variant linking are not offered, and its Marking tree row carries the mirror icon. The delete dialogs (container, selection and page) say which mirrors and markings go away.

## Alterado

- `npm run perf:canvas` and `npm run perf:app` take `--copias <k>`: the first k screens duplicated beside their originals, with their markings and annotations, and `--espelhos <k>` puts a mirror beside each of the first k screens, to compare the two.

## Corrigido

- In the proposal review's "Both" view, the empty-canvas notice no longer covers the containers the proposal removes.
