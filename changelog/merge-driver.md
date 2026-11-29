# Merge of mapping.json by entity — [Não lançado] (épico `epic/merge-driver`, MCP minor (provisional 0.76.0), schema v27 unchanged, proposal formatVersion next free)

## Adicionado

- `mergeProjects(base, ours, theirs)` in the model (`src/model/projectMerge.ts`, pure, Node and browser): the three-way merge of two versions of a project that left the same base. It merges by entity and field what does not conflict and returns the real conflicts as the changes of a proposal (theirs' changes as computed from the base, with ours kept at those points). It is the base of the git merge driver of this epic; nothing in the app or the MCP calls it yet.
  - A conflict is the same field changed to different values on both sides, an entity one side removed and the other changed, a creation that depends on something the other side removed, or a reorder of the same layers, pages or siblings on both sides. Everything else merges.
  - What ours removed and theirs changed comes back as the creation of theirs' whole entity and its annotations, and what ours changed and theirs removed as theirs' removal, so accepting a change always gives a valid project.
  - Perspectives, arrival marks, the project name and the own fields of an arrow are merged whole per entity; what both sides changed differently stays as ours, listed in `kept`, as do conflicts on specializations, repositories and a container's image file.
  - The result is checked with `validateProject`; if the automatic merge would break an invariant that ours does not already break, the project stays ours and every change of theirs goes to the proposal (`fallback`).
  - `revision` is the larger of the two plus one and `updatedAt` the later one.
