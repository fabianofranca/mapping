// Review marks on the canvas (HANDOFF-PROPOSALS 4): what to draw over the "how it would
// look" project. The marks live only in Both (stage #4076): Before and After draw the project
// clean, as outside the review, and a new review mark is added in Both only. The line shape and
// the badge tell the kind; color is never the only cue. Pure function over the derived review
// state (kinds, conflicts, invalid set) and the two projects; the renderers only draw the result.
import {
  IDENTITY_PLACEMENT,
  changeImageFile,
  dominantChangeType,
  findSpecType,
  isRecord,
  pageOfItem,
  proposalImagePath,
  projectIndex,
  proposalIndex,
  type Change,
  type ChangeType,
  type JsonValue,
  type Placement,
  type Project,
  type Proposal,
  type Rect,
  type ReviewTree,
} from '../model';

/**
 * The review's canvas view (stage #3206): Both and After draw the "how it would look" project, Before
 * the current one. The review marks are drawn only in Both (what leaves faded and outlined out, what
 * comes outlined in); Before and After draw their project with no mark (stage #4076).
 */
export type ReviewView = 'both' | 'before' | 'after';

/**
 * Badge: the `removed` one sits at the bottom-end corner, inside the rectangle; every other at the
 * top-end corner (at most two per marking; decision 5).
 */
export type ReviewBadge = ChangeType | 'conflict' | 'invalid' | 'rejected';

/**
 * The marking's line (Both only): created solid in `cv-review-in` with no fill, changed double in
 * `cv-line`, invalid dashed in `cv-invalid`. A rejected creation is just the ghost.
 */
export type ReviewLine = 'created' | 'changed' | 'invalid';

export interface MarkingReviewMark {
  readonly line: ReviewLine | null;
  readonly badges: readonly ReviewBadge[];
  /**
   * The marking's new rectangle (`rect` or `space` moved or resized, live) is outlined solid in
   * `cv-review-in`, with no tint. Absent when it is not; a created marking is solid in through `line`.
   */
  readonly outlineIn?: true;
}

/** What a separately drawn rectangle is (decision 4). */
export type ReviewShapeKind =
  /** A live removed marking or container: dashed `cv-review-out`; in Both with its faded drawing. */
  | 'removed'
  /** The old rectangle of a moved or resized marking: dashed `cv-review-out`, with no drawing. */
  | 'moved'
  /** A rejected item or creation: dotted and faded, as before. */
  | 'rejected';

/** Rectangle drawn separately: the old rectangle of a moved one, a removed item or a rejected one. */
export interface ReviewShape {
  readonly key: string;
  readonly kind: ReviewShapeKind;
  /** What the shape is about: a marking or a container, and its id. */
  readonly entity: 'marking' | 'image';
  readonly id: string;
  readonly placement: Placement;
  /** In image pixels. */
  readonly rect: Rect;
  readonly name: string | null;
  readonly badges: readonly ReviewBadge[];
  /** A named mirror: its title carries the `mirror` icon, and the struck name goes after it. */
  readonly mirrorMark?: boolean;
  /** The container a marking lives in (`null`: the canvas, or an image); for the label margin (RV3). */
  readonly containerId?: string | null;
}

export interface ImageReviewMark {
  readonly line: 'created' | null;
  readonly badges: readonly ReviewBadge[];
}

/** The other side of the selected replacement pair, outlined with the secondary selection (RV7). */
export interface PartnerOutline {
  readonly id: string;
  readonly placement: Placement;
  /** In image pixels. */
  readonly rect: Rect;
}

/** The selected marking and the replacement pair it belongs to. */
export interface ReplacementSelection {
  readonly selected: string;
  readonly removed: string;
  readonly created: string;
}

export interface ReviewCanvas {
  readonly view: ReviewView;
  readonly markings: ReadonlyMap<string, MarkingReviewMark>;
  readonly images: ReadonlyMap<string, ImageReviewMark>;
  /** The old rectangle of the moved ones (dashed out) and the rejected creations (dotted); Both only. */
  readonly ghosts: readonly ReviewShape[];
  /** Removed (dashed out and struck-through name): whole markings and images; Both only. */
  readonly removed: readonly ReviewShape[];
  /** The partner of the selected side of a replacement pair (stage #3206, RV7); the selection stays single. */
  readonly partner?: PartnerOutline | null;
}

export interface ReviewMarksInput {
  readonly proposal: Proposal;
  readonly tree: ReviewTree;
  readonly types: ReadonlyMap<string, ChangeType>;
  readonly conflicts: ReadonlySet<string>;
  /** Accepted changes that make up the invalid set. */
  readonly invalid: ReadonlySet<string>;
  /** The marks are computed only for `both`; the other views get the empty result. */
  readonly view: ReviewView;
  /** Current project. */
  readonly current: Project;
  /** Drawn project (the current one or the "how it would look"). */
  readonly drawn: Project;
}

const asRect = (value: JsonValue | undefined): Rect | null => {
  if (!isRecord(value)) return null;
  const { x, y, width, height } = value;
  return typeof x === 'number' &&
    typeof y === 'number' &&
    typeof width === 'number' &&
    typeof height === 'number'
    ? { x, y, width, height }
    : null;
};

const textOf = (value: JsonValue | undefined): string | null =>
  typeof value === 'string' ? value : null;

/** Up to two badges: the alert (invalid or conflict) and the kind. */
function badgesOf(
  type: ReviewBadge | null,
  conflict: boolean,
  invalid: boolean,
): ReviewBadge[] {
  const out: ReviewBadge[] = [];
  if (invalid) out.push('invalid');
  else if (conflict) out.push('conflict');
  if (type) out.push(type);
  return out.slice(0, 2);
}

/** The placement a container creation change carries, or `null`. */
function createdPlacement(p: Proposal, imageId: string): Placement | null {
  const creation = p.changes.find(
    (c) => c.entity === 'image' && c.kind === 'create' && c.entityId === imageId,
  );
  const value = creation && isRecord(creation.to) ? creation.to.placement : null;
  if (!isRecord(value)) return null;
  const { x, y, scale } = value;
  return typeof x === 'number' && typeof y === 'number' && typeof scale === 'number'
    ? { x, y, scale }
    : null;
}

const NO_MARKINGS: ReadonlyMap<string, MarkingReviewMark> = new Map();
const NO_IMAGES: ReadonlyMap<string, ImageReviewMark> = new Map();
const NO_SHAPES: readonly ReviewShape[] = Object.freeze([]);
const CLEAN_VIEWS: Readonly<Record<'before' | 'after', ReviewCanvas>> = {
  before: {
    view: 'before',
    markings: NO_MARKINGS,
    images: NO_IMAGES,
    ghosts: NO_SHAPES,
    removed: NO_SHAPES,
  },
  after: {
    view: 'after',
    markings: NO_MARKINGS,
    images: NO_IMAGES,
    ghosts: NO_SHAPES,
    removed: NO_SHAPES,
  },
};

export function reviewMarks(input: ReviewMarksInput): ReviewCanvas {
  const { proposal: p, tree, types, conflicts, invalid, view, current, drawn } = input;
  // Before and After are clean: no outline, ghost or badge (stage #4076). The canvas still knows a
  // review is open (the result is not null).
  if (view !== 'both') return CLEAN_VIEWS[view];
  const changes = proposalIndex(p).changes;
  const currentIndex = projectIndex(current);
  const drawnIndex = projectIndex(drawn);
  const rejected = (c: Change) => p.decisions[c.id]?.state === 'rejected';
  const applied = (c: Change) => Object.hasOwn(p.applied, c.id);
  /**
   * Position of a container: in the view, in the project, or, for one that only the proposal creates
   * and the view does not have (a rejected item inside it, in the Current view), the `placement` its
   * creation carries (PG4-b).
   */
  const placementOf = (imageId: string): Placement | null =>
    drawnIndex.containers.get(imageId)?.placement ??
    currentIndex.containers.get(imageId)?.placement ??
    createdPlacement(p, imageId);
  /**
   * Name of the component type of a rejected creation with no `name` (the instance is born with
   * no name): that of the typed annotation the proposal creates for the marking, as the Tree shows.
   */
  const createdTypeName = (markingId: string): string | null => {
    for (const c of p.changes) {
      if (c.entity !== 'annotation' || c.kind !== 'create' || c.markingId !== markingId)
        continue;
      const type = isRecord(c.to) && isRecord(c.to.type) ? c.to.type : null;
      if (!type || typeof type.specId !== 'string' || typeof type.typeId !== 'string')
        continue;
      const ref = { specId: type.specId, typeId: type.typeId };
      const found = findSpecType(drawn, ref) ?? findSpecType(current, ref);
      if (found?.type.component !== undefined) return found.type.name;
    }
    return null;
  };
  /** Position in a space: the container's or, on the canvas (`null`), the identity. */
  const spacePlacement = (containerId: JsonValue | undefined): Placement | null =>
    containerId === null
      ? IDENTITY_PLACEMENT
      : typeof containerId === 'string'
        ? placementOf(containerId)
        : null;
  /** Rectangle and position of one side of `rect` or of the composite `space`
   * (`{ containerId, rect }`). */
  const sideOf = (
    change: Change,
    value: JsonValue | undefined,
    fallback: Placement | null,
  ): { readonly placement: Placement; readonly rect: Rect } | null => {
    const record = change.field === 'space' && isRecord(value) ? value : null;
    const rect = asRect(record ? record.rect : value);
    const placement = record ? spacePlacement(record.containerId) : fallback;
    return rect && placement ? { placement, rect } : null;
  };

  const markings = new Map<string, MarkingReviewMark>();
  const images = new Map<string, ImageReviewMark>();
  const ghosts: ReviewShape[] = [];
  const removed: ReviewShape[] = [];

  for (const node of tree.nodes.values()) {
    if (node.id === null || (node.level !== 'item' && node.level !== 'image')) continue;
    const id = node.id;
    const own = node.changeIds
      .map((changeId) => changes.get(changeId))
      .filter((c): c is Change => c !== undefined && !applied(c));
    if (own.length === 0) continue;
    const live = own.filter((c) => !rejected(c));
    const conflict = live.some((c) => conflicts.has(c.id));
    const isInvalid = own.some((c) => invalid.has(c.id));
    const entity = node.level === 'item' ? 'marking' : 'image';
    const self = (c: Change) => c.entity === entity && c.entityId === id;
    const create = own.find((c) => self(c) && c.kind === 'create');
    const remove = own.find((c) => self(c) && c.kind === 'remove');
    // Kind by the entity itself; what changes inside (annotations) makes "changed", and
    // "moved" only when the position is the only thing that changes (the same rule as the levels).
    const ownLive = live.filter(self);
    const ownType = dominantChangeType(
      ownLive.map((c) => types.get(c.id)).filter((x): x is ChangeType => x !== undefined),
    );
    const liveType: ChangeType | null =
      live.length === 0
        ? null
        : ownType === null || (ownType === 'moved' && ownLive.length < live.length)
          ? 'changed'
          : ownType;

    if (node.level === 'image') {
      const image = currentIndex.containers.get(id);
      if (remove && !rejected(remove) && image) {
        removed.push({
          key: `image:${id}`,
          kind: 'removed',
          entity: 'image',
          id,
          placement: image.placement,
          rect: { x: 0, y: 0, width: image.width, height: image.height },
          name: image.name ?? image.file,
          badges: badgesOf('removed', conflict, isInvalid),
          ...(image.mirrorOf != null && image.name !== null ? { mirrorMark: true } : {}),
        });
        continue;
      }
      if (create && !rejected(create)) {
        images.set(id, {
          line: 'created',
          badges: badgesOf('created', conflict, isInvalid),
        });
        continue;
      }
      if (liveType) {
        images.set(id, { line: null, badges: badgesOf(liveType, conflict, isInvalid) });
      }
      continue;
    }

    // Item (marking with everything that changed in it). Its space: the container or the canvas (`null`).
    const marking = currentIndex.markings.get(id);
    const rectChange = own.find(
      (c) =>
        self(c) && c.kind === 'update' && (c.field === 'rect' || c.field === 'space'),
    );
    const spaceId: string | null | undefined = create
      ? create.imageId
      : marking
        ? marking.containerId
        : node.changeIds.map((changeId) => changes.get(changeId)).find((c) => c)?.imageId;
    const placement = spaceId === undefined ? null : spacePlacement(spaceId);

    if (create) {
      if (!rejected(create)) {
        markings.set(id, {
          line: isInvalid ? 'invalid' : 'created',
          badges: badgesOf('created', conflict, isInvalid),
        });
      } else if (placement) {
        // Rejected creation: only the ghost (the marking does not exist in the "how it would look").
        const record = isRecord(create.to) ? create.to : null;
        const rect = asRect(record?.rect);
        if (rect) {
          ghosts.push({
            key: `rejected:${id}`,
            kind: 'rejected',
            entity: 'marking',
            id,
            placement,
            rect,
            name: textOf(record?.name) ?? createdTypeName(id),
            badges: ['rejected'],
          });
        }
      }
      continue;
    }

    if (remove) {
      const rect =
        asRect(isRecord(remove.from) ? remove.from.rect : undefined) ?? marking?.rect;
      if (!rejected(remove)) {
        if (rect && placement) {
          removed.push({
            key: `marking:${id}`,
            kind: 'removed',
            entity: 'marking',
            id,
            placement,
            rect,
            containerId: typeof spaceId === 'string' ? spaceId : null,
            name:
              marking?.name ?? textOf(isRecord(remove.from) ? remove.from.name : null),
            badges: badgesOf('removed', conflict, isInvalid),
          });
        }
        continue;
      }
      // A rejected removal leaves the marking as it is: no mark.
      continue;
    }

    // Everything rejected: the "how it would look" has no change, so nothing is marked.
    if (live.length === 0) continue;

    const line: ReviewLine | null = isInvalid
      ? 'invalid'
      : liveType === 'changed' || liveType === 'replaced'
        ? 'changed'
        : null;
    const moved = rectChange !== undefined && !rejected(rectChange);
    markings.set(id, {
      line,
      badges: badgesOf(liveType, conflict, isInvalid),
      ...(moved ? { outlineIn: true as const } : {}),
    });
    // Moved or resized: the old rectangle, dashed out, in its space, over the new look.
    if (moved) {
      const ghost = sideOf(rectChange, rectChange.from, placement);
      if (ghost) {
        ghosts.push({
          key: `moved:${id}`,
          kind: 'moved',
          entity: 'marking',
          id,
          ...ghost,
          name: null,
          badges: [],
        });
      }
    }
  }
  return { view: 'both', markings, images, ghosts, removed };
}

/**
 * The other side of the selected replacement pair: the marking where the drawn project has it
 * (the removed one in Before, the created one in Both and After) or, when it is not there, the
 * removed marking among the `removed` shapes (Both). Stays in every view as a selection cue.
 */
export function partnerOutline(
  input: {
    readonly pair: ReplacementSelection | null;
    readonly drawn: Project;
  },
  removed: readonly ReviewShape[],
): PartnerOutline | null {
  const { pair, drawn } = input;
  if (!pair) return null;
  const otherId =
    pair.selected === pair.created
      ? pair.removed
      : pair.selected === pair.removed
        ? pair.created
        : null;
  if (otherId === null) return null;
  const index = projectIndex(drawn);
  const marking = index.markings.get(otherId);
  if (marking) {
    const placement =
      marking.containerId === null
        ? IDENTITY_PLACEMENT
        : index.containers.get(marking.containerId)?.placement;
    return placement ? { id: marking.id, placement, rect: marking.rect } : null;
  }
  const shape = removed.find((r) => r.entity === 'marking' && r.id === otherId);
  return shape ? { id: shape.id, placement: shape.placement, rect: shape.rect } : null;
}

/** What leaves, cut to the open page (the Tree cuts it the same way); a single-page project is not cut. */
export function removedOnPage(
  removed: readonly ReviewShape[],
  current: Project,
  pageId: string | undefined,
): readonly ReviewShape[] {
  // A project with a single page is that page: nothing to cut.
  if (pageId === undefined || current.pages.length <= 1) return removed;
  const kept = removed.filter((shape) => pageOfItem(current, shape.id) === pageId);
  return kept.length === removed.length ? removed : kept;
}

/** Badges that stay in view when the marking is small on screen (low zoom, many marks). */
export function importantBadge(badge: ReviewBadge): boolean {
  return (
    badge === 'changed' ||
    badge === 'removed' ||
    badge === 'conflict' ||
    badge === 'invalid'
  );
}

const displayCache = new WeakMap<Project, { proposal: Proposal; project: Project }>();

/**
 * The "how it would look" ready to draw: the images new or replaced by the proposal (not yet
 * applied) point to the file waiting at `proposals/<id>/images/…`. For display
 * only; none of this goes into the project.
 */
export function proposedDisplay(preview: Project, p: Proposal): Project {
  const cached = displayCache.get(preview);
  if (cached && cached.proposal === p) return cached.project;
  const files = new Map<string, string>();
  for (const c of p.changes) {
    if (p.decisions[c.id]?.state === 'rejected' || Object.hasOwn(p.applied, c.id))
      continue;
    const file = changeImageFile(c);
    if (file !== null) files.set(c.entityId, proposalImagePath(p.id, file));
  }
  const project =
    files.size === 0
      ? preview
      : {
          ...preview,
          containers: preview.containers.map((image) => {
            const file = files.get(image.id);
            return file === undefined || image.file === file ? image : { ...image, file };
          }),
        };
  displayCache.set(preview, { proposal: p, project });
  return project;
}
