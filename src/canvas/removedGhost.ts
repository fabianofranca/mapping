// What leaves, drawn faded in the review's Both view (stage #3206, RV2, decision 4): the live
// removed containers (their image or background) and the component drawings of the live removed
// markings, both read from the committed project, since the "how it would look" no longer has
// them. Pure function over the review marks and the committed project; the renderer draws it.
import { hasMirrors, projectIndex, type ComponentDrawings, type Project } from '../model';
import type { RemovedGhost } from './frame';
import type { ReviewCanvas } from './reviewMarks';

/**
 * The faded content of Both, or `null` in the other views and when nothing leaves. The markings of a
 * removed container are not drawn (the container's frame and struck name say it all).
 * `drawings` is the drawings of `committed`.
 */
export function removedGhostOf(
  review: ReviewCanvas,
  committed: Project,
  drawings: ComponentDrawings,
): RemovedGhost | null {
  if (review.view !== 'both' || review.removed.length === 0) return null;
  const containerIds = new Set(
    review.removed.filter((s) => s.entity === 'image').map((s) => s.id),
  );
  const markingIds = drawnMarkingIds(review, committed, containerIds);
  const removedDrawings: ComponentDrawings = new Map(
    [...drawings].filter(([id]) => markingIds.has(id)),
  );
  if (containerIds.size === 0 && removedDrawings.size === 0) return null;
  return {
    // Only the removed containers: the project is the committed one without markings.
    project: {
      ...committed,
      containers: committed.containers.filter((c) => containerIds.has(c.id)),
      markings: [],
    },
    drawings: removedDrawings,
    ...mirrorsAmong(committed, containerIds),
  };
}

/** A removed mirror shows its original's image or background, read from the committed project. */
function mirrorsAmong(
  committed: Project,
  removed: ReadonlySet<string>,
): Pick<RemovedGhost, 'mirrors' | 'originals'> {
  if (!hasMirrors(committed)) return {};
  const mirrors = new Map(
    committed.containers.flatMap((c) =>
      c.mirrorOf != null && removed.has(c.id) ? [[c.id, c.mirrorOf] as const] : [],
    ),
  );
  return mirrors.size === 0 ? {} : { mirrors, originals: committed };
}

/** Ids of the removed markings whose faded drawing shows: those not inside a removed container. */
function drawnMarkingIds(
  review: ReviewCanvas,
  committed: Project,
  removedContainers: ReadonlySet<string>,
): ReadonlySet<string> {
  const { markings } = projectIndex(committed);
  const ids = new Set<string>();
  for (const shape of review.removed) {
    if (shape.entity !== 'marking') continue;
    const container = markings.get(shape.id)?.containerId;
    if (container === undefined) continue;
    if (container === null || !removedContainers.has(container)) ids.add(shape.id);
  }
  return ids;
}
