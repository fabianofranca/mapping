import { area } from './geometry';
import { isRecord } from './isRecord';
import { projectIndex } from './projectIndex';
import type { Change, Proposal } from './proposal';
import type { Marking, Project, Rect } from './types';

// The replacement pairs of a proposal (stage #3206, RV7, decisions 11 and 13): a live removal of a
// marking and a live creation of another one that overlap in the same space are one replacement,
// reviewed with one decision. The rule is geometry only (the proposal format does not change), pure
// and free of browser APIs: the MCP server in Node reads it too.

/** A removed marking and the marking created in its place, with every change of both items. */
export interface ReplacementPair {
  /** The marking the proposal removes (its id in the committed project). */
  readonly removed: string;
  /** The marking the proposal creates. */
  readonly created: string;
  readonly removeChangeId: string;
  readonly createChangeId: string;
  /** The not applied changes of both items (marking and annotations), in proposal order. */
  readonly changeIds: readonly string[];
}

export interface ReplacementPairs {
  readonly pairs: readonly ReplacementPair[];
  /** The pair a marking belongs to, by the id of either side. */
  readonly of: ReadonlyMap<string, ReplacementPair>;
}

/** The pair "reads" of the card: undecided, accepted, kept, or the sides differ. */
export type ReplacementState = 'undecided' | 'accepted' | 'kept' | 'separate';

/** A pair whose creation is accepted and whose removal is rejected, with the new one inside the old one. */
export interface ReplacementWarning {
  readonly pair: ReplacementPair;
  /** The created marking, which becomes a child of the kept one. */
  readonly newId: string;
  /** The marking whose removal was rejected. */
  readonly oldId: string;
}

const NO_PAIRS: ReplacementPairs = { pairs: [], of: new Map() };

/** Where a marking lives and how big it is: its space and rectangle. */
interface Placed {
  readonly id: string;
  readonly changeId: string;
  readonly index: number;
  readonly space: string;
  readonly rect: Rect;
}

const asRect = (value: unknown): Rect | null => {
  if (!isRecord(value)) return null;
  const { x, y, width, height } = value;
  return typeof x === 'number' &&
    typeof y === 'number' &&
    typeof width === 'number' &&
    typeof height === 'number'
    ? { x, y, width, height }
    : null;
};

/** The space key: the container, or the canvas page (`null` container). */
const spaceKey = (containerId: unknown, pageId: unknown): string =>
  typeof containerId === 'string'
    ? `c:${containerId}`
    : `p:${typeof pageId === 'string' ? pageId : ''}`;

/** Area of the intersection of two rectangles (0 when they only touch or do not meet). */
function intersection(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

const isLive = (p: Proposal, c: Change): boolean => !Object.hasOwn(p.applied, c.id);

/** The not applied changes of a kind on markings: removal or creation, in proposal order. */
function markingChanges(p: Proposal, kind: 'create' | 'remove'): Change[] {
  return p.changes.filter(
    (c) => c.entity === 'marking' && c.kind === kind && isLive(p, c),
  );
}

/** What a change carries about a marking (`from` of a removal, `to` of a creation), when it is an object. */
type Carried = Record<string, unknown> | null;

const rectOf = (marking: Marking | undefined, data: Carried): Rect | null =>
  marking?.rect ?? asRect(data?.rect);

const parentOf = (marking: Marking | undefined, data: Carried): unknown =>
  marking ? marking.parentId : data?.parentId;

const spaceOf = (marking: Marking | undefined, data: Carried): string =>
  marking
    ? spaceKey(marking.containerId, marking.pageId)
    : spaceKey(data?.containerId, data?.pageId);

/**
 * Where a removal or creation puts a marking, from the project that has it (else as the change
 * carries it); `null` when it has no rectangle or lives inside another marking of the same kind
 * (`sameKind`: only the outermost ones pair).
 */
function placed(
  change: Change,
  index: number,
  marking: Marking | undefined,
  data: Carried,
  sameKind: ReadonlySet<string>,
): Placed | null {
  const rect = rectOf(marking, data);
  if (!rect) return null;
  const parentId = parentOf(marking, data);
  if (typeof parentId === 'string' && sameKind.has(parentId)) return null;
  return {
    id: change.entityId,
    changeId: change.id,
    index,
    space: spaceOf(marking, data),
    rect,
  };
}

/** The removed markings that no other removal of the proposal takes along: the outermost ones. */
function outermostRemovals(p: Proposal, current: Project): Placed[] {
  const removals = markingChanges(p, 'remove');
  const removedIds = new Set(removals.map((c) => c.entityId));
  const markings = projectIndex(current).markings;
  const result: Placed[] = [];
  removals.forEach((c, i) => {
    const found = placed(
      c,
      i,
      markings.get(c.entityId),
      isRecord(c.from) ? c.from : null,
      removedIds,
    );
    if (found) result.push(found);
  });
  return result;
}

/** The created markings (as in the preview, else as the change carries them) that are not inside another created one. */
function outermostCreations(p: Proposal, preview: Project | null): Placed[] {
  const creations = markingChanges(p, 'create');
  const createdIds = new Set(creations.map((c) => c.entityId));
  const markings = preview ? projectIndex(preview).markings : null;
  const result: Placed[] = [];
  creations.forEach((c, i) => {
    const found = placed(
      c,
      i,
      markings?.get(c.entityId),
      isRecord(c.to) ? c.to : null,
      createdIds,
    );
    if (found) result.push(found);
  });
  return result;
}

interface Candidate {
  readonly removed: Placed;
  readonly created: Placed;
  readonly overlap: number;
}

/** The candidate pairs: the same space and an intersection of at least half of the smaller area. */
function candidates(
  removals: readonly Placed[],
  creations: readonly Placed[],
): Candidate[] {
  const found: Candidate[] = [];
  for (const removed of removals) {
    for (const created of creations) {
      if (removed.space !== created.space) continue;
      const overlap = intersection(removed.rect, created.rect);
      const smaller = Math.min(area(removed.rect), area(created.rect));
      if (overlap > 0 && overlap * 2 >= smaller)
        found.push({ removed, created, overlap });
    }
  }
  return found;
}

/** The not applied changes of markings and annotations by marking id, with their place in the proposal (one pass). */
function changesByMarking(p: Proposal): Map<string, { id: string; at: number }[]> {
  const byMarking = new Map<string, { id: string; at: number }[]>();
  p.changes.forEach((c, at) => {
    if (!isLive(p, c) || (c.entity !== 'marking' && c.entity !== 'annotation')) return;
    if (c.markingId == null) return;
    const list = byMarking.get(c.markingId) ?? [];
    list.push({ id: c.id, at });
    byMarking.set(c.markingId, list);
  });
  return byMarking;
}

/** Every not applied change of the two markings (and of their annotations), in proposal order. */
function changesOfBoth(
  byMarking: ReadonlyMap<string, readonly { id: string; at: number }[]>,
  removed: string,
  created: string,
): string[] {
  return [...(byMarking.get(removed) ?? []), ...(byMarking.get(created) ?? [])]
    .sort((a, b) => a.at - b.at)
    .map((c) => c.id);
}

/**
 * The replacement pairs of `p` (decision 11): a live removal of a marking whose parent is not removed
 * by the proposal, with a live creation whose parent in the preview is not created by it, in the same
 * space, when their intersection is at least half of the smaller area. One to one, by the larger
 * intersection (ties: the order of the changes). The decisions do not change the pairs; an applied
 * change leaves its pair. `current` is the committed project, `preview` the "how it would look"
 * with every live change (the decisions ignored); without it the creation is read as the change carries it.
 */
export function replacementPairs(
  p: Proposal,
  current: Project,
  preview: Project | null,
): ReplacementPairs {
  const removals = outermostRemovals(p, current);
  const creations = outermostCreations(p, preview);
  if (removals.length === 0 || creations.length === 0) return NO_PAIRS;
  const ordered = candidates(removals, creations).sort(
    (a, b) =>
      b.overlap - a.overlap ||
      a.removed.index - b.removed.index ||
      a.created.index - b.created.index,
  );
  const byMarking = changesByMarking(p);
  const takenRemoved = new Set<string>();
  const takenCreated = new Set<string>();
  const pairs: ReplacementPair[] = [];
  for (const { removed, created } of ordered) {
    if (takenRemoved.has(removed.id) || takenCreated.has(created.id)) continue;
    takenRemoved.add(removed.id);
    takenCreated.add(created.id);
    pairs.push({
      removed: removed.id,
      created: created.id,
      removeChangeId: removed.changeId,
      createChangeId: created.changeId,
      changeIds: changesOfBoth(byMarking, removed.id, created.id),
    });
  }
  if (pairs.length === 0) return NO_PAIRS;
  const of = new Map<string, ReplacementPair>();
  for (const pair of pairs) {
    of.set(pair.removed, pair);
    of.set(pair.created, pair);
  }
  return { pairs, of };
}

/**
 * What the pair's card reads: every change of both items accepted (`accepted`), every one rejected
 * (`kept`), none decided (`undecided`), or anything else (`separate`: the sides differ).
 */
export function replacementState(p: Proposal, pair: ReplacementPair): ReplacementState {
  const states = pair.changeIds.map((id) => p.decisions[id]?.state ?? null);
  if (states.every((s) => s === null)) return 'undecided';
  if (states.every((s) => s === 'accepted')) return 'accepted';
  if (states.every((s) => s === 'rejected')) return 'kept';
  return 'separate';
}

/** Whether `ancestorId` is in the parent chain of `id` in `project`. */
function isInside(project: Project, id: string, ancestorId: string): boolean {
  const markings = projectIndex(project).markings;
  const seen = new Set<string>();
  let parentId = markings.get(id)?.parentId ?? null;
  while (parentId !== null && !seen.has(parentId)) {
    if (parentId === ancestorId) return true;
    seen.add(parentId);
    parentId = markings.get(parentId)?.parentId ?? null;
  }
  return false;
}

/**
 * The warnings before Apply (decision 13): each pair whose creation is accepted and whose removal is
 * rejected, when the new marking ends inside the old one (the old one is in its ancestor chain) in
 * `accepted`, the project the accepted set gives. A warning never blocks.
 */
export function replacementWarnings(
  pairs: ReplacementPairs,
  p: Proposal,
  accepted: Project,
): readonly ReplacementWarning[] {
  const warnings: ReplacementWarning[] = [];
  for (const pair of pairs.pairs) {
    if (p.decisions[pair.createChangeId]?.state !== 'accepted') continue;
    if (p.decisions[pair.removeChangeId]?.state !== 'rejected') continue;
    if (!isInside(accepted, pair.created, pair.removed)) continue;
    warnings.push({ pair, newId: pair.created, oldId: pair.removed });
  }
  return warnings;
}
