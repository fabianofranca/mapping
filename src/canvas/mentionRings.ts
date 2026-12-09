import { projectIndex, type MarkingVisibility, type Project } from '../model';

// Which markings get a mention ring (stage #4149, MN7, decision 24): the markings of the drawn project (so only the
// page in view, never an arrow) that the inbox says have a new item, visible, in the Current view. Pure; the controller
// keeps the result in a `computed`, so pan and zoom never recompute it.

const NONE: readonly string[] = [];

export function mentionRingMarkings(
  project: Project | null,
  withNewItem: ReadonlySet<string>,
  visibility: ReadonlyMap<string, MarkingVisibility>,
  proposed: boolean,
): readonly string[] {
  if (project === null || proposed || withNewItem.size === 0) return NONE;
  const { markings } = projectIndex(project);
  const ids: string[] = [];
  for (const id of withNewItem) {
    if (markings.has(id) && visibility.get(id) !== 'hidden') ids.push(id);
  }
  if (ids.length === 0) return NONE;
  // Project order, so the same project gives the same list.
  const order = new Map(project.markings.map((m, i) => [m.id, i]));
  return ids.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}
