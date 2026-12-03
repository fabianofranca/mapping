import { projectIndex } from './projectIndex';
import type { Project, ProjectContainer, Marking } from './types';
import type { Proposal } from './proposal';

// What a proposal still removes, for the review's Tree in the Both view (stage #3206, RV4,
// decision 7): the live removed markings and containers are not in the "how it would look", but the
// Tree lists them struck, in their place. Pure functions over the project and the proposal.

/** The ids of what the proposal removes and that is neither rejected nor applied. */
export interface LiveRemovals {
  readonly markings: ReadonlySet<string>;
  readonly containers: ReadonlySet<string>;
}

/** Removed items that the Tree draws struck, as `marking:<id>` and `image:<id>` (the Tree's key kinds). */
export type RemovedKeys = ReadonlySet<string>;

export interface ProjectWithRemoved {
  /** The shown project with the live removed items added (the shown one itself if none is). */
  readonly project: Project;
  /** Which items of `project` are the removed ones: `marking:<id>` and `image:<id>`. */
  readonly removed: RemovedKeys;
}

const NONE: RemovedKeys = new Set();
const NO_REMOVALS: LiveRemovals = { markings: new Set(), containers: new Set() };

/** The live removals of `p`: a `remove` change of a marking or a container, not rejected, not applied. */
export function liveRemovals(p: Proposal): LiveRemovals {
  const markings = new Set<string>();
  const containers = new Set<string>();
  for (const c of p.changes) {
    if (c.kind !== 'remove') continue;
    if (p.decisions[c.id]?.state === 'rejected' || Object.hasOwn(p.applied, c.id)) {
      continue;
    }
    if (c.entity === 'marking') markings.add(c.entityId);
    else if (c.entity === 'image') containers.add(c.entityId);
  }
  return markings.size === 0 && containers.size === 0
    ? NO_REMOVALS
    : { markings, containers };
}

/**
 * The shown project ("how it would look") with the live removed items read from `before` (the
 * committed project, cut the same way as `shown`) added back, each in its place:
 *
 * - a removed marking keeps its committed parent when that parent is in the result (shown or removed
 *   too), otherwise it joins the roots of its container (or of the canvas), after the others;
 * - a removed container joins the top-level containers, after the others, unless its parent marking
 *   is in the result;
 * - a removed marking whose container is in neither is left out.
 */
export function withRemovedItems(
  shown: Project,
  before: Project,
  removals: LiveRemovals,
): ProjectWithRemoved {
  const inShown = projectIndex(shown);
  const containers = before.containers.filter(
    (c) => removals.containers.has(c.id) && !inShown.containers.has(c.id),
  );
  const containerIds = new Set([
    ...inShown.containers.keys(),
    ...containers.map((c) => c.id),
  ]);
  const markings = before.markings.filter(
    (m) =>
      removals.markings.has(m.id) &&
      !inShown.markings.has(m.id) &&
      (m.containerId === null || containerIds.has(m.containerId)),
  );
  if (containers.length === 0 && markings.length === 0)
    return { project: shown, removed: NONE };
  const markingIds = new Set([...inShown.markings.keys(), ...markings.map((m) => m.id)]);
  const parentOrNull = (parentId: string | null): string | null =>
    parentId !== null && markingIds.has(parentId) ? parentId : null;
  const removed = new Set<string>();
  const addedContainers = containers.map((c): ProjectContainer => {
    removed.add(`image:${c.id}`);
    return { ...c, parentId: parentOrNull(c.parentId) };
  });
  const addedMarkings = markings.map((m): Marking => {
    removed.add(`marking:${m.id}`);
    return { ...m, parentId: parentOrNull(m.parentId) };
  });
  // Their annotations come along: the Tree names a typed marking without a name by its type.
  const added = new Set(markings.map((m) => m.id));
  const annotations = before.annotations.filter((a) => added.has(a.markingId));
  return {
    project: {
      ...shown,
      containers: [...shown.containers, ...addedContainers],
      markings: [...shown.markings, ...addedMarkings],
      annotations: [...shown.annotations, ...annotations],
    },
    removed,
  };
}
