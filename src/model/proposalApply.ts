import { followOriginals, hasMirrors } from './mirrorIndex';
import { isMirror } from './mirrorInvariants';
import {
  invalidChildLayoutKey,
  type ChildLayoutKey,
  type ChildLayoutPatch,
} from './childLayout';
import type { PeopleLookup } from './mentions';
import { COLUMNS_FIELD_PREFIX, columnsWithField } from './proposalColumns';
import { componentMinSize, type ComponentCatalog } from './componentCatalog';
import { isSameAspect, rescaledMirrorSpace, scaleRect } from './containers';
import { pruneLoneVariantGroups, variantGroupsOf } from './containerVariants';
import { withoutDensity } from './density';
import { snapPlacement } from './geometry';
import { setProjectDirection } from './direction';
import { setProjectDrawingMode } from './drawingMode';
import { creationParents } from './creationRule';
import { clearArrowRoutes, settleHierarchy } from './hierarchySettle';
import { materializedIds, natureChanges } from './nature';
import { reconcilePerspectives } from './perspectiveReconcile';
import {
  PERSPECTIVE_ISSUES,
  applyPerspectiveChanges,
  perspectiveIssueChanges,
  wrapperIds,
} from './proposalPerspectives';
import {
  STYLE_LINK_ISSUES,
  annotationWithStyle,
  decodeIconPack,
  decodeStyle,
  isProposalIconPackFile,
  packWithField,
  styleIssueChanges,
  styleWithField,
  withoutNullStyle,
  type ProposalIconPackFile,
} from './proposalStyles';
import { setIconPacks } from './iconPacks';
import { layerWithIcon, layerWithSpec } from './proposalLayerIcons';
import { decodeTag, tagWithField, withTagList } from './proposalTags';
import { withStyles } from './styles';
import { anchorsOfChanges, placeCreatedMarkings } from './proposalOrder';
import { validateProject, type InvariantCode } from './invariants';
import { packageDirOf } from './libraryPackage';
import {
  ENTRIES_FIELD_PREFIX,
  PROPOSAL_STRUCTURE_FORMAT_VERSION,
  VALUES_FIELD_PREFIX,
  proposalImagePath,
  proposalIconPackPath,
  proposalPackageDir,
  type Change,
  type ChangeEntity,
  type Proposal,
  type ProposalPerson,
} from './proposal';
import { proposalIndex } from './proposalReview';
import { isRecord } from './refs';
import type { Spec, SpecAnnotationType } from './spec';
import { expandTokenCompletion } from './specCompletion';
import { expandTokenSuggestions } from './specSuggestions';
import { fieldOf, findTypeInSpec } from './specLookup';
import { updateById } from './project';
import { projectIndex } from './projectIndex';
import { renamedInChange, type RenamedName } from './renamedNames';
import type {
  Annotation,
  AnnotationTypeRef,
  Arrow,
  Entry,
  ExternalSource,
  JsonValue,
  Layer,
  LayerSpecRef,
  Marking,
  Page,
  Placement,
  DocRepo,
  PlatformRepo,
  Project,
  ProjectContainer,
  ReadingDirection,
  ProjectSpecialization,
  ProjectIconPack,
  Rect,
  Style,
  Tag,
  TypedValues,
} from './types';

// Applying a proposal (stage 4): the current project plus the accepted changes become the
// new project, without the model operations: the review is the decision (the lock does not
// prevent it, and stays on), and the result goes through the invariants of `validateProject`.
// The changes arrive validated by `parseProposal` (or assembled by `buildProposal`).

export type PatchProblemCode = 'entity-missing' | 'entity-exists' | 'field-mismatch';

/**
 * A change that could not be applied: a change to an entity that no longer exists
 * (`entity-missing`), creation of an id that already exists (`entity-exists`) or a field that
 * does not fit the current entity (`field-mismatch`, e.g. `values.*` on an annotation that became
 * free, or `values.<key>` with a new value on a key that is not a field of the type, like the
 * code field removed in stage 9 in an old proposal). Clearing (`to: null`) a key outside the
 * type is not a conflict: the key leaves `values`.
 */
export interface PatchProblem {
  readonly code: PatchProblemCode;
  readonly changeId: string;
}

/**
 * The `project` entity (formatVersion 6): the drawing mode (`null` = no mode pinned) and, in
 * formatVersion 8, the reading direction (absent or `null` = no direction pinned).
 */
interface ProjectModeEntity {
  readonly drawingMode: Readonly<Record<string, string>> | null;
  readonly direction?: ReadingDirection | null;
}

type Entity =
  | ProjectSpecialization
  | PlatformRepo
  | DocRepo
  | ProjectModeEntity
  | Layer
  | Page
  | ProjectContainer
  | Marking
  | Arrow
  | Annotation
  | Style
  | Tag
  | ProjectIconPack;

/** Order of application: creations and changes from top to bottom, removals from bottom to top. */
const UPSERT_PHASE: Record<ChangeEntity, number> = {
  specialization: 0,
  platformRepo: 1,
  docRepo: 2,
  project: 3,
  // Packs and styles exist before the annotations that cite them.
  iconPack: 4,
  style: 5,
  // Tags exist before the annotations that hold them.
  tag: 5.5,
  layer: 6,
  page: 7,
  image: 8,
  marking: 9,
  arrow: 10,
  annotation: 11,
  // Perspective changes are skipped in the loop: they apply after the reconciliation (`applyPerspectiveChanges`).
  perspective: 12,
};
const REMOVE_PHASE: Record<ChangeEntity, number> = {
  // Skipped in the loop, like the upserts.
  perspective: 9,
  annotation: 10,
  arrow: 11,
  marking: 12,
  image: 13,
  page: 14,
  layer: 15,
  // A style or pack leaves after the annotations that stopped using it.
  style: 16,
  // A tag leaves after the annotations that stopped holding it.
  tag: 16.5,
  iconPack: 17,
  project: 18,
  specialization: 19,
  platformRepo: 20,
  docRepo: 21,
};

/**
 * The arrow of a creation: what the proposal carries, with the format's defaults and `points`
 * always empty (the route belongs to the person only and never comes from a proposal; a `points`
 * in the value is discarded).
 */
function decodeArrow(value: JsonValue): Arrow {
  const v = isRecord(value) ? value : {};
  const side = (x: JsonValue | undefined): Arrow['fromSide'] =>
    x === 'top' || x === 'right' || x === 'bottom' || x === 'left' ? x : null;
  return {
    id: v.id as string,
    from: v.from as string,
    to: v.to as string,
    fromSide: side(v.fromSide),
    toSide: side(v.toSide),
    points: [],
    style: v.style === 'straight' || v.style === 'elbow' ? v.style : 'curve',
    name: typeof v.name === 'string' ? v.name : null,
    locked: v.locked === true,
  };
}

/** The proposal carries the list as written; the project holds the parsed one (`$tokens` expanded, in `suggestions` and in `completion`). */
function parsedSpec(raw: JsonValue | undefined): Spec | null {
  return raw
    ? expandTokenCompletion(expandTokenSuggestions(raw as unknown as Spec))
    : null;
}

/**
 * The creation value of a container: an empty `variantGroup` reads as no group, like the load, and the key
 * is never kept (a proposal edited by hand can carry one).
 */
function decodeImage(value: Readonly<Record<string, JsonValue>>): Entity {
  if (value.variantGroup !== '') return value as unknown as Entity;
  const { variantGroup, ...rest } = value;
  void variantGroup;
  return rest as unknown as Entity;
}

/** The creation value of an annotation: no `parentRole` counts as none (before v14), and a `null` style is never kept. */
function decodeAnnotation(value: Readonly<Record<string, JsonValue>>): Entity {
  const kept = withoutNullStyle(value);
  const withRole = 'parentRole' in kept ? kept : { ...kept, parentRole: null };
  return withRole as unknown as Entity;
}

/** A record's entity with the defaults of a proposal written before the field existed. */
function decodeRecord(
  entity: ChangeEntity,
  value: Readonly<Record<string, JsonValue>>,
): Entity {
  if (entity === 'annotation') return decodeAnnotation(value);
  // Schema v25: a marking without `decorative` (a proposal from before it) reads as `false`.
  if (entity === 'marking' && !('decorative' in value)) {
    return { ...value, decorative: false } as unknown as Entity;
  }
  if (entity === 'image') return decodeImage(value);
  return value as unknown as Entity;
}

function decode(entity: ChangeEntity, value: JsonValue): Entity {
  if (entity === 'arrow') return decodeArrow(value);
  if (entity === 'style') return decodeStyle(value);
  if (entity === 'iconPack') return decodeIconPack(value);
  if (entity === 'tag') return decodeTag(value);
  if (entity === 'specialization' && isRecord(value)) {
    return {
      id: value.id as string,
      version: value.version as number,
      file: value.file as string,
      spec: parsedSpec(value.spec),
    };
  }
  return isRecord(value) ? decodeRecord(entity, value) : (value as unknown as Entity);
}

/**
 * Pages (v21): what a proposal creates without a `pageId` (one from before formatVersion 10, or on the
 * first page) goes to the first page, and a marking that a `space` swap takes to the canvas keeps the
 * page it was on (its container's). A marking inside a container has none (`pageId: null`); the settle
 * that follows moves the page along with the space.
 */
function assignPages(
  p: Project,
  containers: Map<string, ProjectContainer>,
  markings: Map<string, Marking>,
): void {
  const first = p.pages[0]?.id ?? '';
  for (const [id, c] of containers) {
    if (!c.pageId) containers.set(id, { ...c, pageId: first });
  }
  const { pageOf } = projectIndex(p);
  for (const [id, m] of markings) {
    if (m.containerId !== null) {
      if (m.pageId !== null) markings.set(id, { ...m, pageId: null });
    } else if (!m.pageId) {
      markings.set(id, { ...m, pageId: pageOf.get(id) ?? first });
    }
  }
}

/**
 * `false` if the key is not a field of the annotation's type, in the specialization as it is in
 * the project being assembled. A type that cannot be resolved (specialization missing or without
 * a copy) does not decide: `true`, and the value becomes pending like any other.
 */
function typeHasField(
  specializations: ReadonlyMap<string, Entity>,
  type: AnnotationTypeRef | null,
  key: string,
): boolean {
  if (type === null) return true;
  const spec = (specializations.get(type.specId) as ProjectSpecialization | undefined)
    ?.spec;
  const resolved = spec ? findTypeInSpec(spec, type.typeId) : null;
  return resolved === null || fieldOf(resolved.type, key) !== null;
}

const NO_KEYS: ReadonlySet<string> = new Set();

/** The annotation type in the copy's spec; `null` if the copy or the type is not there. */
function typeInCopy(copy: Entity | undefined, typeId: string): SpecAnnotationType | null {
  const spec = (copy as ProjectSpecialization | undefined)?.spec;
  return (spec && findTypeInSpec(spec, typeId)?.type) || null;
}

/**
 * The field keys the old copy's type has and the new copy's type no longer has. Empty when the
 * patch leaves the copy as it was, creates or removes it, or when the type does not resolve in
 * one of the two copies (a renamed or removed type: its `type` change carries the whole `values`).
 */
function removedFieldKeys(
  before: ReadonlyMap<string, ProjectSpecialization>,
  after: ReadonlyMap<string, Entity>,
  ref: AnnotationTypeRef,
): ReadonlySet<string> {
  const old = before.get(ref.specId);
  const now = after.get(ref.specId);
  if (old === undefined || now === undefined || old === now) return NO_KEYS;
  const oldType = typeInCopy(old, ref.typeId);
  const newType = typeInCopy(now, ref.typeId);
  if (oldType === null || newType === null) return NO_KEYS;
  return new Set(
    oldType.fields.filter((f) => fieldOf(newType, f.key) === null).map((f) => f.key),
  );
}

/**
 * The empty (`null`) value of a field the update removed or renamed leaves `values`. The proposal
 * has no change for it (`values.<key>` absent is `null`, so `null` → `null` is no change), and the
 * model's `updateSpecialization` drops the key, so `plan_changes` predicts a project without it.
 * Runs once after the change loop, against the specializations as the patch leaves them, so it
 * does not depend on the order in which the changes (or two applies) reach the annotation. A value
 * with content leaves only through its own `values.<key>` change (`withField`); a key that was
 * already orphan before the update (not a field of the type in the old copy) stays. Each type is
 * resolved once per `specId/typeId`.
 */
function dropEmptyRemovedFields(
  p: Project,
  changes: readonly Change[],
  specializations: ReadonlyMap<string, Entity>,
  annotations: Map<string, Entity>,
): void {
  if (!changes.some((c) => c.entity === 'specialization' && c.kind === 'update')) return;
  const before = new Map(p.specializations.map((s) => [s.id, s]));
  const removed = new Map<string, ReadonlySet<string>>();
  for (const [id, entity] of annotations) {
    const a = entity as Annotation;
    if (a.type === null || a.values === null) continue;
    const typeKey = `${a.type.specId}/${a.type.typeId}`;
    let keys = removed.get(typeKey);
    if (keys === undefined) {
      keys = removedFieldKeys(before, specializations, a.type);
      removed.set(typeKey, keys);
    }
    if (keys.size === 0) continue;
    const entries = Object.entries(a.values);
    const kept = entries.filter(([key, value]) => value !== null || !keys.has(key));
    if (kept.length < entries.length) {
      annotations.set(id, { ...a, values: Object.fromEntries(kept) as TypedValues });
    }
  }
}

/**
 * File swap in the same proposal: `needsReview` does not become a change, so the marking whose
 * `rect` is not the pure rescale (it grew up to the minimum) or whose aspect changed gets it here,
 * as `replaceContainer` does in the app.
 */
function flagResized(
  p: Project,
  containers: ReadonlyMap<string, Entity>,
  before: Marking,
  after: Marking,
): Marking {
  const swap = fileSwap(p, containers, before.containerId);
  if (swap === null || after.needsReview) return after;
  const { old, now } = swap;
  const plain =
    isSameAspect(old, now) && sameRect(scaleRect(before.rect, old, now), after.rect);
  return plain ? after : { ...after, needsReview: true };
}

/**
 * The file swap behind the space `id`: of the container, or of its original for a mirror (which has no file of
 * its own and takes the original's size). `null` when the file is the same.
 */
function fileSwap(
  p: Project,
  containers: ReadonlyMap<string, Entity>,
  id: string | null,
): { readonly old: ProjectContainer; readonly now: ProjectContainer } | null {
  if (id === null) return null;
  const index = projectIndex(p).containers;
  const sourceId = index.get(id)?.mirrorOf ?? id;
  const old = index.get(sourceId);
  const now = containers.get(sourceId) as ProjectContainer | undefined;
  return old && now && old.file !== now.file ? { old, now } : null;
}

/**
 * The mirrors resized by the follow, because their original's file was swapped and the proposal has no `size`
 * change for a mirror: their markings the proposal left as they were are converted to the new pixels (with the
 * waypoints between them, in `perspectives` too), and the mirror keeps its displayed width, or the placement
 * the proposal gave it.
 */
function followSwappedFiles(
  p: Project,
  draft: Project,
  { catalog, people }: PatchOptions,
): Project {
  if (!hasMirrors(draft)) return draft;
  const before = projectIndex(p);
  const { containers, markingsBySpace } = projectIndex(draft);
  const minSizeOf =
    catalog && ((id: string) => componentMinSize(draft, catalog, id, undefined, people));
  let next = draft;
  for (const c of draft.containers) {
    const swap = isMirror(c) ? fileSwap(p, containers, c.id) : null;
    if (swap === null || !before.containers.has(c.id) || sameSize(c, swap.now)) continue;
    const unchanged = (markingsBySpace.get(c.id) ?? []).filter((m) => {
      const old = before.markings.get(m.id);
      return old !== undefined && sameRect(old.rect, m.rect);
    });
    const ids = new Set(unchanged.map((m) => m.id));
    const resized = rescaledMirrorSpace(next, c.id, swap.now, ids, minSizeOf);
    next = keepProposedPlacement(resized, before.containers.get(c.id)!, c);
  }
  return next;
}

/** A placement the proposal changed already counts the new size: it is not scaled a second time. */
function keepProposedPlacement(
  resized: Project,
  old: ProjectContainer,
  proposed: ProjectContainer,
): Project {
  const { x, y, scale } = proposed.placement;
  const was = old.placement;
  if (x === was.x && y === was.y && scale === was.scale) return resized;
  return {
    ...resized,
    containers: updateById(resized.containers, proposed.id, (c) => ({
      ...c,
      placement: proposed.placement,
    })),
  };
}

function sameSize(a: ProjectContainer, b: ProjectContainer): boolean {
  return a.width === b.width && a.height === b.height;
}

function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** The marking with the stored parent (and slot) of a `parent` change; a slot only comes with its parent. */
function withParent(m: Marking, to: Readonly<Record<string, JsonValue>>): Marking {
  const { slot, ...rest } = m;
  void slot;
  const parentId = typeof to.parentId === 'string' ? to.parentId : null;
  return {
    ...rest,
    parentId,
    ...(parentId !== null && typeof to.slot === 'string' ? { slot: to.slot } : {}),
  };
}

/** The entity with the change's field applied; `null` if the field does not fit it. */
function withField(
  entity: ChangeEntity,
  current: Entity,
  c: Change,
  specializations: ReadonlyMap<string, Entity>,
): Entity | null {
  const field = c.field ?? '';
  const to = c.to;
  switch (entity) {
    case 'image': {
      const i = current as ProjectContainer;
      // A container without a file does not swap files; color and size only exist on it.
      const noFile = i.file === null;
      if (noFile && field === 'file') return null;
      if (!noFile && (field === 'background' || field === 'size')) return null;
      if (field === 'size' && isRecord(to)) {
        return { ...i, width: to.width as number, height: to.height as number };
      }
      if (field === 'file' && isRecord(to)) {
        return {
          ...i,
          file: to.file as string,
          width: to.width as number,
          height: to.height as number,
        };
      }
      if (field === 'density') {
        // `null` goes back to 1: the key leaves (the file only keeps the declared density).
        if (to === null || to === 1) return withoutDensity(i);
        return { ...i, density: to as number };
      }
      if (field === 'classes') {
        // `null` (or an empty map) removes the choice: the key leaves.
        const { classes, ...rest } = i;
        void classes;
        return isRecord(to) && Object.keys(to).length > 0
          ? { ...rest, classes: to as unknown as Readonly<Record<string, string>> }
          : rest;
      }
      if (field === 'variantGroup') {
        // `null` leaves the group: the key leaves (the file never keeps `null`).
        const { variantGroup, ...rest } = i;
        void variantGroup;
        return typeof to === 'string' ? { ...rest, variantGroup: to } : rest;
      }
      if (field === 'placement')
        return { ...i, placement: snapPlacement(to as unknown as Placement) };
      // Page swap: the page and the placement on it, together.
      if (field === 'page' && isRecord(to)) {
        return {
          ...i,
          pageId: to.pageId as string,
          placement: snapPlacement(to.position as unknown as Placement),
        };
      }
      if (field === 'source')
        return { ...i, source: to as unknown as ExternalSource | null };
      return { ...i, [field]: to };
    }
    case 'marking': {
      const m = current as Marking;
      if (field === 'rect') return { ...m, rect: to as unknown as Rect };
      // Space swap: the container (or the canvas) and the `rect` in it, together.
      if (field === 'space' && isRecord(to)) {
        return {
          ...m,
          containerId: (to.containerId ?? null) as string | null,
          rect: to.rect as unknown as Rect,
        };
      }
      // Page swap: the page and the `rect` on it, together; a marking that was inside a container
      // leaves it (the change is only proposed for a marking that ends on the canvas).
      if (field === 'page' && isRecord(to)) {
        return {
          ...m,
          containerId: null,
          pageId: to.pageId as string,
          rect: to.position as unknown as Rect,
        };
      }
      if (field === 'source')
        return { ...m, source: to as unknown as ExternalSource | null };
      // The stored parent (formatVersion 15): `{ parentId, slot? }`; the settle drops an invalid one.
      if (field === 'parent') return isRecord(to) ? withParent(m, to) : null;
      // The child's own layout (formatVersion 23): `null` clears the key, so nothing is stored for an unset one.
      if (
        field === 'align' ||
        field === 'justify' ||
        field === 'weight' ||
        field === 'weightFill' ||
        field === 'span'
      ) {
        return withChildLayoutField(m, field, to);
      }
      return { ...m, [field]: to };
    }
    case 'page': {
      const g = current as Page;
      return field === 'name' && typeof to === 'string' ? { ...g, name: to } : null;
    }
    case 'layer': {
      const l = current as Layer;
      if (field === 'spec') return layerWithSpec(l, to as unknown as LayerSpecRef | null);
      if (field === 'icon') return layerWithIcon(l, to);
      return { ...l, [field]: to };
    }
    case 'arrow':
      // The arrow is only created and removed (none of its fields is proposed): it does not fit.
      return null;
    case 'perspective':
      // Applied apart, after the reconciliation (`applyPerspectiveChanges`), never through the maps.
      return null;
    case 'style':
      return styleWithField(current as Style, field, to);
    case 'iconPack':
      return packWithField(current as ProjectIconPack, field, to);
    case 'tag':
      return tagWithField(current as Tag, field, to);
    case 'annotation': {
      const a = current as Annotation;
      if (field === 'type' && isRecord(to)) {
        const type = (to.type ?? null) as unknown as AnnotationTypeRef | null;
        // A style belongs to one type (v30): a new type leaves it, a same-type rewrite keeps it.
        const sameType =
          type !== null &&
          a.type !== null &&
          type.specId === a.type.specId &&
          type.typeId === a.type.typeId;
        const { style: _style, ...rest } = a;
        void _style;
        return {
          ...(sameType ? a : rest),
          type,
          values: (to.values ?? null) as TypedValues | null,
          entries: (to.entries ?? []) as unknown as Entry[],
        };
      }
      if (field.startsWith(VALUES_FIELD_PREFIX)) {
        if (a.values === null) return null;
        const key = field.slice(VALUES_FIELD_PREFIX.length);
        if (!typeHasField(specializations, a.type, key)) {
          // Clearing (`to: null`) a key the type no longer has only drops the orphan value (e.g.
          // the field left in a `remove-field`/`rename-field` migration of the same proposal): the
          // key leaves `values`. With a new value, a key outside the type does not fit. The empty
          // value of such a key has no change at all: `dropEmptyRemovedFields` drops it.
          if (to !== null) return null;
          const rest = Object.fromEntries(
            Object.entries(a.values).filter(([k]) => k !== key),
          ) as TypedValues;
          return { ...a, values: rest };
        }
        return { ...a, values: { ...a.values, [key]: to } };
      }
      if (field.startsWith(ENTRIES_FIELD_PREFIX)) {
        if (a.type !== null) return null;
        const entryId = field.slice(ENTRIES_FIELD_PREFIX.length);
        if (!isRecord(to))
          return { ...a, entries: a.entries.filter((e) => e.id !== entryId) };
        const entry: Entry = {
          id: entryId,
          key: to.key as string,
          value: to.value as string,
        };
        const exists = a.entries.some((e) => e.id === entryId);
        return {
          ...a,
          entries: exists
            ? a.entries.map((e) => (e.id === entryId ? entry : e))
            : [...a.entries, entry],
        };
      }
      if (field === 'style') return annotationWithStyle(a, to);
      if (field.startsWith(COLUMNS_FIELD_PREFIX)) {
        const columns = columnsWithField(a.columns, field, to);
        if (columns === null) return null;
        const { columns: _old, ...rest } = a;
        void _old;
        return columns === undefined ? rest : { ...rest, columns };
      }
      return { ...a, [field]: to };
    }
    case 'specialization':
    case 'platformRepo':
    case 'docRepo':
    case 'project':
      return decode(entity, to);
  }
}

/**
 * Applies the marking `position`s by group of siblings (same space and same parent, already
 * settled), all together (stage #549, decision 4): takes the repositioned ones out of the group and
 * puts them back in ascending order of `to`, each at index `to` among the siblings, clamped to the
 * valid range. The siblings take the same slots of the array (like `reorderMarking`). A single
 * change gives the same as `reorderMarking`; two for the same marking, the last one wins.
 */
function placeAmongSiblings(markings: Marking[], changes: readonly Change[]): void {
  const byGroup = new Map<string, Change[]>();
  const byId = new Map(markings.map((m) => [m.id, m]));
  // The siblings of each group and the slots they occupy, in a single pass.
  const slotsOf = new Map<string, number[]>();
  markings.forEach((m, slot) => {
    const key = siblingKey(m);
    const slots = slotsOf.get(key);
    if (slots) slots.push(slot);
    else slotsOf.set(key, [slot]);
  });
  for (const c of changes) {
    const m = byId.get(c.entityId);
    if (!m) continue;
    const key = siblingKey(m);
    const list = byGroup.get(key);
    if (list) list.push(c);
    else byGroup.set(key, [c]);
  }
  for (const [key, group] of byGroup) {
    placeGroup(markings, group, byId, slotsOf.get(key) ?? []);
  }
}

const siblingKey = (m: Marking) => `${m.containerId ?? ''}|${m.parentId ?? ''}`;

function placeGroup(
  markings: Marking[],
  group: readonly Change[],
  byId: ReadonlyMap<string, Marking>,
  slots: readonly number[],
): void {
  // Two changes for the same marking: the last one wins, as when applying one by one; without it
  // it would enter twice and another sibling would drop out of the array.
  const latest = new Map(group.map((c) => [c.entityId, c]));
  const siblings = slots.map((slot) => markings[slot] as Marking);
  const order = siblings.filter((m) => !latest.has(m.id));
  for (const c of [...latest.values()].sort(
    (a, b) => (a.to as number) - (b.to as number),
  )) {
    order.splice(
      Math.min(c.to as number, order.length),
      0,
      byId.get(c.entityId) as Marking,
    );
  }
  slots.forEach((slot, i) => {
    markings[slot] = order[i] as Marking;
  });
}

/**
 * The list with each repositioned item at its proposed index, in ascending order of `to`. An item
 * that the same proposal removes is not repositioned (`splice(-1, 1)` would drop another).
 */
function placeByPosition<T extends { readonly id: string }>(
  list: T[],
  changes: readonly Change[],
): T[] {
  for (const c of [...changes].sort((a, b) => (a.to as number) - (b.to as number))) {
    const from = list.findIndex((item) => item.id === c.entityId);
    if (from < 0) continue;
    const [item] = list.splice(from, 1);
    if (item) list.splice(Math.min(c.to as number, list.length), 0, item);
  }
  return list;
}

/**
 * The markings that changed space (a container, or the canvas) or page, between `before` and
 * `after`: the waypoints of their arrows live in the space of both ends (and the proposal never
 * carries a route), so those arrows go back to the default route.
 */
function markingsThatMoved(before: Project, after: Project): Set<string> {
  const old = projectIndex(before);
  const now = projectIndex(after);
  const moved = new Set<string>();
  for (const m of after.markings) {
    const was = old.markings.get(m.id);
    if (!was) continue;
    if (
      was.containerId !== m.containerId ||
      old.pageOf.get(m.id) !== now.pageOf.get(m.id)
    ) {
      moved.add(m.id);
    }
  }
  return moved;
}

const hasDirection = (v: unknown): boolean =>
  typeof v === 'object' && v !== null && 'direction' in v;

/**
 * The project change of a proposal that predates direction (no `direction` in `from` or in
 * `to`) does not mention it: the current direction stays. With `direction` in `from`, its absence
 * in `to` is the removal (`projectValue` does not write the field without a direction).
 */
function keepProjectDirection(c: Change, current: Entity, next: Entity): Entity {
  if (hasDirection(c.from) || hasDirection(c.to)) return next;
  return { ...next, direction: (current as ProjectModeEntity).direction ?? null };
}

/**
 * The project with the styles and icon packs the maps hold, only when a change touches them (the lists keep
 * their identity otherwise, and an empty one leaves the key absent).
 */
function withStyleEntities(
  project: Project,
  changes: readonly Change[],
  maps: Readonly<Record<ChangeEntity, ReadonlyMap<string, Entity>>>,
): Project {
  let next = project;
  if (changes.some((c) => c.entity === 'style')) {
    next = withStyles(next, [...maps.style.values()] as Style[]);
  }
  if (changes.some((c) => c.entity === 'iconPack')) {
    next = setIconPacks(next, [...maps.iconPack.values()] as ProjectIconPack[]);
  }
  if (changes.some((c) => c.entity === 'tag')) {
    next = withTagList(next, [...maps.tag.values()] as Tag[]);
  }
  return next;
}

export interface PatchResult {
  readonly project: Project;
  readonly problems: readonly PatchProblem[];
}

/** How a proposal is applied beyond its changes. */
export interface PatchOptions {
  /**
   * Apply the creation rule (stage #3087, decision 7) to the materialized markings the proposal creates, as a
   * proposal at 14 or earlier means it: the parent is the one the geometry gives, once, whatever the value says. Absent: the stored `parentId` and `slot` are applied as they come (formatVersion 15).
   */
  readonly creationRule?: boolean;
  /**
   * The components the project's specializations draw (stage #2335). With it, the settle keeps a component's size
   * in units when it moves it to a space with another `density × scale`; without it no marking counts as a
   * component and the size on screen is kept, as before.
   */
  readonly catalog?: ComponentCatalog;
  /** The names the drawing reads (stage #4752): the settle measures a component with them, as the layout does. */
  readonly people?: PeopleLookup;
}

/** The catalog an entry point of the proposal flow reads to tell which markings draw a component. */
export interface CatalogOptions {
  readonly catalog?: ComponentCatalog;
  /** The names the drawing reads (stage #4752): the settles measure a component with them. */
  readonly people?: PeopleLookup;
}

/** The patch options of a proposal: before formatVersion 15 the creation rule decides the parent. */
export function patchOptionsOf(
  p: Pick<Proposal, 'formatVersion' | 'creationRule'>,
): PatchOptions {
  return p.formatVersion < PROPOSAL_STRUCTURE_FORMAT_VERSION || p.creationRule === true
    ? { creationRule: true }
    : {};
}

/** The patch options of a proposal, with the catalog the caller has (absent: the settle knows no component). */
function patchOptionsWith(
  p: Pick<Proposal, 'formatVersion' | 'creationRule'>,
  options: CatalogOptions,
): PatchOptions {
  return options.catalog === undefined
    ? patchOptionsOf(p)
    : {
        ...patchOptionsOf(p),
        catalog: options.catalog,
        ...(options.people && { people: options.people }),
      };
}

/**
 * The materialized markings a proposal before formatVersion 15 creates: their parent is the geometry's
 * (creation rule), as it was when the geometry decided every parent. A marking that already exists keeps the
 * parent it has: only the `parent` change of formatVersion 15 can move it.
 */
function creationRuleIds(
  draft: Project,
  changes: readonly Change[],
  markings: readonly Marking[],
): ReadonlySet<string> {
  const solid = materializedIds({ ...draft, markings: [...markings] });
  return new Set(
    changes
      .filter((c) => c.entity === 'marking' && c.kind === 'create')
      .map((c) => c.entityId)
      .filter((id) => solid.has(id)),
  );
}

/** The marking loose: its stored parent and slot are for the creation rule to choose again. */
function loose(m: Marking): Marking {
  const { slot, ...rest } = m;
  void slot;
  return { ...rest, parentId: null };
}

/** The settled markings with the parent the geometry gives each of `ids` (no slot is stored: it reads by geometry). */
function ruleParents(settled: Project, ids: ReadonlySet<string>): Marking[] {
  const parents = creationParents(settled, ids);
  return settled.markings.map((m) =>
    ids.has(m.id) && (parents.get(m.id) ?? null) !== m.parentId
      ? { ...m, parentId: parents.get(m.id) ?? null }
      : m,
  );
}

/**
 * Applies `changes` to the project, without validating the result: creations go to the end of
 * the lists (a marking before the `insertBefore` anchor, if it has one and it is in the list),
 * removals of an absent entity do nothing, the repositioned layers go to the proposed index (in
 * ascending order), and the repositioned markings of the same group of siblings, all together
 * (`placeAmongSiblings`). What could not be applied comes back in `problems` and stays out.
 * Touching a marking or container settles ownership (`settleHierarchy`) before the positions: the
 * parent of an observation marking always comes from the geometry, and that of a materialized one is the
 * stored one the proposal carries (`options.creationRule`: the geometry's, for a proposal before
 * formatVersion 15), and the siblings are those of the space and parent already settled. The created arrow enters with `points: []`, and the
 * arrow that already existed loses its waypoints if an end changes space. The key of a field the
 * updated specialization removed or renamed leaves `values` by two paths: the cleared value of a
 * `values.<key>` change (`withField`, which drops the orphan key) and the empty one, which has no
 * change (`dropEmptyRemovedFields`, once after the change loop).
 */
export function patchProject(
  p: Project,
  changes: readonly Change[],
  options: PatchOptions = {},
): PatchResult {
  const maps: Record<ChangeEntity, Map<string, Entity>> = {
    specialization: new Map(p.specializations.map((s) => [s.id, s])),
    platformRepo: new Map(Object.entries(p.platformRepos)),
    docRepo: new Map(Object.entries(p.docRepos)),
    project: new Map([
      ['project', { drawingMode: p.drawingMode ?? null, direction: p.direction ?? null }],
    ]),
    layer: new Map(p.layers.map((l) => [l.id, l])),
    page: new Map(p.pages.map((g) => [g.id, g])),
    image: new Map(p.containers.map((i) => [i.id, i])),
    marking: new Map(p.markings.map((m) => [m.id, m])),
    arrow: new Map(p.arrows.map((a) => [a.id, a])),
    annotation: new Map(p.annotations.map((a) => [a.id, a])),
    // Placeholder: the perspective changes apply after the reconciliation.
    perspective: new Map(),
    style: new Map((p.styles ?? []).map((s) => [s.id, s])),
    iconPack: new Map((p.iconPacks ?? []).map((x) => [x.id, x])),
    tag: new Map((p.tags ?? []).map((t) => [t.id, t])),
  };
  const problems: PatchProblem[] = [];
  const positions: Change[] = [];
  const pagePositions: Change[] = [];
  const markingPositions: Change[] = [];
  const phase = (c: Change) =>
    c.kind === 'remove' ? REMOVE_PHASE[c.entity] : UPSERT_PHASE[c.entity];
  const ordered = changes
    .map((c, i) => ({ c, i }))
    .sort((a, b) => phase(a.c) - phase(b.c) || a.i - b.i)
    .map(({ c }) => c);

  for (const c of ordered) {
    if (c.entity === 'perspective') continue;
    const map = maps[c.entity];
    if (c.kind === 'create') {
      if (map.has(c.entityId)) problems.push({ code: 'entity-exists', changeId: c.id });
      else map.set(c.entityId, decode(c.entity, c.to));
    } else if (c.kind === 'remove') {
      map.delete(c.entityId);
    } else if (c.field === 'position') {
      if (!map.has(c.entityId)) problems.push({ code: 'entity-missing', changeId: c.id });
      else if (c.entity === 'layer') positions.push(c);
      else if (c.entity === 'page') pagePositions.push(c);
      else if (c.entity === 'marking') markingPositions.push(c);
      else problems.push({ code: 'field-mismatch', changeId: c.id });
    } else {
      const current = map.get(c.entityId);
      let next = current && withField(c.entity, current, c, maps.specialization);
      if (next && c.entity === 'marking' && c.field === 'rect') {
        next = flagResized(p, maps.image, current as Marking, next as Marking);
      }
      if (!current) problems.push({ code: 'entity-missing', changeId: c.id });
      else if (!next) problems.push({ code: 'field-mismatch', changeId: c.id });
      else
        map.set(
          c.entityId,
          c.entity === 'project' ? keepProjectDirection(c, current, next) : next,
        );
    }
  }

  dropEmptyRemovedFields(p, ordered, maps.specialization, maps.annotation);
  assignPages(
    p,
    maps.image as Map<string, ProjectContainer>,
    maps.marking as Map<string, Marking>,
  );

  const layers = placeByPosition([...maps.layer.values()] as Layer[], positions);
  const pages = placeByPosition([...maps.page.values()] as Page[], pagePositions);

  let markings = placeCreatedMarkings(
    [...maps.marking.values()] as Marking[],
    anchorsOfChanges(ordered, new Set(p.markings.map((m) => m.id))),
  );
  let arrows = [...maps.arrow.values()] as Arrow[];
  const annotations = [...maps.annotation.values()] as Annotation[];
  const specializations = [...maps.specialization.values()] as ProjectSpecialization[];
  // The nature of a marking is read from the annotations and specializations of the result, which the
  // proposal may create: the settle keeps the stored parent of what is materialized there.
  const draft = { ...p, annotations, specializations };
  // A mirror follows its original as the proposal leaves it (v36): there are no extra changes for it.
  const swapped = followSwappedFiles(
    p,
    {
      ...draft,
      containers: [...maps.image.values()] as ProjectContainer[],
      markings,
      arrows,
    },
    options,
  );
  let { containers } = followOriginals(swapped);
  markings = [...swapped.markings];
  arrows = [...swapped.arrows];
  // An annotation that gives or takes a component type changes the nature, and with it who decides the parent.
  const natureMoved = natureChanges(p, draft).size > 0;
  if (
    natureMoved ||
    changes.some((c) => c.entity === 'marking' || c.entity === 'image')
  ) {
    const legacy = options.creationRule
      ? creationRuleIds(draft, changes, markings)
      : null;
    if (legacy !== null)
      markings = markings.map((m) => (legacy.has(m.id) ? loose(m) : m));
    // The perspectives are reconciled only once, at the end, with the final project (below).
    const toSettle = {
      ...draft,
      perspectives: [],
      arrivals: [],
      containers,
      markings,
      arrows,
    };
    // The patched specializations and annotations are in `toSettle`, so a marking the proposal creates with its
    // typed annotation counts as a component; the minimum is read in the space the marking comes from.
    const { catalog, people } = options;
    const settled = settleHierarchy(
      toSettle,
      catalog && {
        minSizeOf: (id) => componentMinSize(toSettle, catalog, id, undefined, people),
      },
    );
    markings = [...settled.markings];
    if (legacy !== null) markings = ruleParents(settled, legacy);
    containers = [...settled.containers];
    arrows = [...settled.arrows];
    // An end that changed space (by the proposal's `space` or by the settle) takes the arrow
    // back to the default route: the `points` stay in the space of both ends.
    const interim = { ...p, containers, markings, arrows };
    arrows = [...clearArrowRoutes(interim, markingsThatMoved(p, interim)).arrows];
  }
  // A copy: the array is shared with the projects built above, whose indexes derive from each other by identity.
  if (markingPositions.length > 0) {
    markings = [...markings];
    placeAmongSiblings(markings, markingPositions);
  }

  const projectEntity = maps.project.get('project') as ProjectModeEntity | undefined;
  const assembled: Project = withStyleEntities(
    {
      ...p,
      specializations,
      platformRepos: Object.fromEntries(maps.platformRepo) as Record<
        string,
        PlatformRepo
      >,
      docRepos: Object.fromEntries(maps.docRepo) as Record<string, DocRepo>,
      layers,
      pages,
      containers,
      markings,
      arrows,
      annotations,
      // The waypoints of a mirror the follow resized are in its new pixels.
      perspectives: swapped.perspectives,
    },
    changes,
    maps,
  );
  // A removed container leaves no group of one behind (decision 4 of #2034); the rest is kept as accepted.
  const removed = new Set(
    changes
      .filter((c) => c.kind === 'remove' && c.entity === 'image')
      .map((c) => c.entityId),
  );
  const pruned = pruneLoneVariantGroups(assembled, variantGroupsOf(p, removed));
  const project = setProjectDirection(
    setProjectDrawingMode(pruned, projectEntity?.drawingMode ?? null),
    projectEntity?.direction ?? null,
  );
  const perspectives = applyPerspectiveChanges(
    reconcilePerspectives(p, project),
    changes,
  );
  return {
    project: perspectives.project,
    problems: [...problems, ...perspectives.problems],
  };
}

// ---------------------------------------------------------------------------
// Validation of the accepted set

export type ProposalIssueCode =
  | InvariantCode
  | PatchProblemCode
  /** An anchor of the current project that a page change in the accepted set would release (the two markings end on different pages). */
  | 'page-anchor-crossing'
  /** Layer or typed annotation of a specialization that would not stay applied. */
  | 'missing-specialization'
  /** The proposal is neither open nor superseded: nothing else can be applied. */
  | 'proposal-closed';

/**
 * A problem that blocks "Apply accepted". `changeIds`: the accepted changes involved
 * (rejecting one of them resolves it); `related`: the changes without a decision on the same
 * entities (accepting one of them may resolve it, e.g. the missing parent's position).
 */
export interface ProposalIssue {
  /** In a `field-mismatch`: the old name the change writes (stage #5789, decision 26). */
  readonly renamed?: RenamedName;
  readonly code: ProposalIssueCode;
  /** Entity with the problem (in an invariant's, the `id` of the `InvariantIssue`). */
  readonly id: string;
  readonly otherId?: string;
  readonly changeIds: readonly string[];
  readonly related: readonly string[];
}

/** Changes that "Apply accepted" carries out: accepted and not yet applied. */
export function acceptedPending(p: Proposal): Change[] {
  return p.changes.filter(isAcceptedPending(p)).map(withEditedValue(p));
}

/** The change as it applies: with the merge review's edited `value` (formatVersion 21) in place of its `to`. */
export function withEditedValue(p: Proposal): (c: Change) => Change {
  return (c) => {
    const value = p.decisions[c.id]?.value;
    return value === undefined ? c : { ...c, to: value };
  };
}

/** The filter of the accepted changes not yet applied (also used by `acceptedPendingIds`). */
export function isAcceptedPending(p: Proposal): (c: Change) => boolean {
  return (c) =>
    p.decisions[c.id]?.state === 'accepted' && !Object.hasOwn(p.applied, c.id);
}

/** Layers and typed annotations that cite a specialization that is not in the project. */
function specializationIssues(p: Project): { id: string; otherId: string }[] {
  const applied = new Set(p.specializations.map((s) => s.id));
  const out: { id: string; otherId: string }[] = [];
  for (const l of p.layers) {
    if (l.spec && !applied.has(l.spec.specId))
      out.push({ id: l.id, otherId: l.spec.specId });
  }
  for (const a of p.annotations) {
    if (a.type && !applied.has(a.type.specId))
      out.push({ id: a.id, otherId: a.type.specId });
  }
  return out;
}

/**
 * Invariants that a partial acceptance of a group that changes page can break: an arrow with its ends
 * on two pages, a parent on another page. They are never one change's fault: they come from the page
 * changes of the group's members, so the two exits (`changeIds`, reject one of those; `related`,
 * accept the rest of the group) are the `page` changes of the entities the problem cites.
 */
const PAGE_ISSUES: ReadonlySet<string> = new Set([
  'arrow-cross-page',
  'page-parent-mismatch',
  'page-anchor-crossing',
]);

const isPageChange = (c: Change): boolean => c.field === 'page';

/**
 * The entities whose page change settles a page problem: the ones it cites and, for an arrow, its
 * two ends, each with its container (a marking inside a container goes with the container's page).
 */
function pageIssueIds(
  project: Project,
  issue: { readonly id: string; readonly otherId?: string | undefined },
): string[] {
  const index = projectIndex(project);
  const arrow = index.arrows.get(issue.id);
  const cited = arrow ? [arrow.from, arrow.to] : [issue.id, issue.otherId];
  return cited.flatMap((id) => {
    const container = id === undefined ? undefined : index.markings.get(id)?.containerId;
    return [id ?? '', container ?? ''];
  });
}

/**
 * Anchors of the current project that the accepted set releases through a page change: the settle
 * sets `anchor: null` because the marking and its target end on different pages, and no accepted
 * change touches that marking's `anchor`. `id` is the anchored marking, `otherId` its target.
 */
function anchorsReleasedByPages(
  project: Project,
  result: Project,
  pending: readonly Change[],
): { id: string; otherId: string }[] {
  if (pending.length === 0) return [];
  const after = projectIndex(result);
  const out: { id: string; otherId: string }[] = [];
  for (const [id, to] of meantAnchors(project, pending)) {
    const kept = after.markings.get(id);
    // A deleted marking or target is not a page problem; an anchor that survived is fine.
    if (kept === undefined || kept.anchor != null || !after.markings.has(to)) continue;
    if (after.pageOf.get(id) !== after.pageOf.get(to)) out.push({ id, otherId: to });
  }
  return out;
}

/** The anchor target each marking is meant to have once the accepted set applies: an accepted `anchor` change decides (`null` removes it), else the current one. */
function meantAnchors(project: Project, pending: readonly Change[]): Map<string, string> {
  const meant = new Map<string, string>();
  for (const m of project.markings) if (m.anchor) meant.set(m.id, m.anchor.to);
  for (const c of pending) {
    if (c.entity !== 'marking') continue;
    const target = anchorTargetOf(c);
    if (target === undefined) continue;
    if (target === null) meant.delete(c.entityId);
    else meant.set(c.entityId, target);
  }
  return meant;
}

/** The anchor target a marking change decides: a string, `null` to remove it, `undefined` if it says nothing about it. A creation carries its anchor inside the whole value. */
function anchorTargetOf(c: Change): string | null | undefined {
  if (c.kind === 'create') {
    const anchor = isRecord(c.to) ? c.to.anchor : undefined;
    return isRecord(anchor) && typeof anchor.to === 'string' ? anchor.to : undefined;
  }
  if (c.field !== 'anchor') return undefined;
  return isRecord(c.to) && typeof c.to.to === 'string' ? c.to.to : null;
}

export interface AcceptedValidation {
  readonly ok: boolean;
  /** The changes that would be applied. */
  readonly changeIds: readonly string[];
  readonly issues: readonly ProposalIssue[];
  /** The project with them applied (even if invalid, for the review to show). */
  readonly project: Project;
}

interface Outcome {
  readonly project: Project;
  readonly problems: readonly PatchProblem[];
  /** Invariant problems of the result that the current project did not have yet. */
  readonly fresh: ReturnType<typeof validateProject>;
  /** Specializations cited and missing in the result that the current project did not have yet. */
  readonly freshSpecs: ReturnType<typeof specializationIssues>;
  /** Anchors that a page change in the accepted set would release (`anchorsReleasedByPages`). */
  readonly freshAnchors: ReturnType<typeof anchorsReleasedByPages>;
}

let lastOutcome: {
  project: Project;
  pending: readonly Change[];
  creationRule: boolean;
  catalog: ComponentCatalog | undefined;
  people: PeopleLookup | undefined;
  outcome: Outcome;
} | null = null;

/**
 * Applies the pending ones and validates the result against the current project. Each review
 * decision revalidates, but the current project and the accepted changes are almost always the
 * same (accepting or rejecting another change, undoing a note): the last computation is kept by
 * identity of the project and of the changes (the project is immutable), and `validateProject`
 * does not run again.
 */
function validateOutcome(
  project: Project,
  pending: readonly Change[],
  options: PatchOptions,
): Outcome {
  const last = lastOutcome;
  if (
    last &&
    last.project === project &&
    last.creationRule === (options.creationRule === true) &&
    last.catalog === options.catalog &&
    last.people === options.people &&
    last.pending.length === pending.length &&
    last.pending.every((c, i) => c === pending[i])
  ) {
    return last.outcome;
  }
  // Nothing to apply: the same project (the store does not create an undo entry).
  const { project: result, problems } =
    pending.length === 0
      ? { project, problems: [] }
      : patchProject(project, pending, options);
  const key = (code: string, id: string, otherId?: string) =>
    `${code}|${id}|${otherId ?? ''}`;
  const before = new Set(
    validateProject(project).map((i) => key(i.code, i.id, i.otherId)),
  );
  const fresh = validateProject(result).filter(
    (i) => !before.has(key(i.code, i.id, i.otherId)),
  );
  const specBefore = new Set(
    specializationIssues(project).map((i) =>
      key('missing-specialization', i.id, i.otherId),
    ),
  );
  const freshSpecs = specializationIssues(result).filter(
    (i) => !specBefore.has(key('missing-specialization', i.id, i.otherId)),
  );
  const freshAnchors = anchorsReleasedByPages(project, result, pending);
  const outcome = { project: result, problems, fresh, freshSpecs, freshAnchors };
  lastOutcome = {
    project,
    pending,
    creationRule: options.creationRule === true,
    catalog: options.catalog,
    people: options.people,
    outcome,
  };
  return outcome;
}

/** The accepted changes that write an old name: applying them would lose what they ask, in silence. */
function renamedIssues(
  project: Project,
  changes: readonly Change[],
  pending: readonly Change[],
): ProposalIssue[] {
  return pending.flatMap((c): ProposalIssue[] => {
    const renamed = renamedInChange(project, changes, c);
    return renamed
      ? [
          {
            code: 'field-mismatch',
            id: c.entityId,
            changeIds: [c.id],
            related: [],
            renamed,
          },
        ]
      : [];
  });
}

/**
 * Applies the pending accepted changes to a copy and validates it: model invariants, cited
 * specializations and changes that could not be applied. Only new problems count (the ones the
 * current project already had do not block).
 */
export function validateAccepted(
  project: Project,
  p: Proposal,
  options: CatalogOptions = {},
): AcceptedValidation {
  const pending = acceptedPending(p);
  const changeIds = pending.map((c) => c.id);
  if (p.status !== 'open' && p.status !== 'superseded') {
    return {
      ok: pending.length === 0,
      changeIds,
      issues:
        pending.length === 0
          ? []
          : [{ code: 'proposal-closed', id: p.id, changeIds, related: [] }],
      project,
    };
  }
  const {
    project: result,
    problems,
    fresh,
    freshSpecs,
    freshAnchors,
  } = validateOutcome(project, pending, patchOptionsWith(p, options));
  const byEntity = new Map<string, Change[]>();
  for (const c of p.changes) {
    if (Object.hasOwn(p.applied, c.id)) continue;
    const list = byEntity.get(c.entityId);
    if (list) list.push(c);
    else byEntity.set(c.entityId, [c]);
  }
  const accepted = new Set(changeIds);
  const involved = (
    ids: readonly (string | undefined)[],
    keep: (c: Change) => boolean = () => true,
  ) => {
    const changes = ids
      .flatMap((id) => (id === undefined ? [] : (byEntity.get(id) ?? [])))
      .filter(keep);
    return {
      changeIds: changes.filter((c) => accepted.has(c.id)).map((c) => c.id),
      related: changes.filter((c) => p.decisions[c.id] === undefined).map((c) => c.id),
    };
  };

  const unapplied = p.changes.filter((c) => !Object.hasOwn(p.applied, c.id));
  const issueChanges = (issue: { code: string; id: string; otherId?: string }) => {
    if (PAGE_ISSUES.has(issue.code))
      return involved(pageIssueIds(result, issue), isPageChange);
    if (STYLE_LINK_ISSUES.has(issue.code)) {
      return styleIssueChanges(
        issue,
        unapplied,
        (c) => p.decisions[c.id] !== undefined,
        (c) => accepted.has(c.id),
      );
    }
    if (!PERSPECTIVE_ISSUES.has(issue.code)) return involved([issue.id, issue.otherId]);
    return perspectiveIssueChanges(
      issue,
      unapplied,
      (c) => p.decisions[c.id] !== undefined,
      (c) => accepted.has(c.id),
      issue.code === 'perspective-root-not-root'
        ? wrapperIds(result, issue.otherId ?? '')
        : [],
    );
  };
  const issues: ProposalIssue[] = renamedIssues(project, p.changes, pending);
  const reported = new Set(issues.flatMap((i) => i.changeIds));
  const changesById = proposalIndex(p).changes;
  for (const problem of problems) {
    if (reported.has(problem.changeId)) continue;
    const change = changesById.get(problem.changeId);
    issues.push({
      code: problem.code,
      id: change?.entityId ?? problem.changeId,
      changeIds: [problem.changeId],
      related: [],
    });
  }
  for (const issue of fresh) {
    issues.push({
      code: issue.code,
      id: issue.id,
      ...(issue.otherId === undefined ? {} : { otherId: issue.otherId }),
      ...issueChanges(issue),
    });
  }
  for (const issue of freshAnchors) {
    issues.push({
      code: 'page-anchor-crossing',
      ...issue,
      ...involved(pageIssueIds(result, issue), isPageChange),
    });
  }
  for (const issue of freshSpecs) {
    issues.push({
      code: 'missing-specialization',
      ...issue,
      ...involved([issue.id, issue.otherId]),
    });
  }
  return { ok: issues.length === 0, changeIds, issues, project: result };
}

// ---------------------------------------------------------------------------
// Apply accepted

/** Image file to move from `proposals/<id>/…` to its final place. */
export interface ProposalFileMove {
  readonly from: string;
  readonly to: string;
}

/**
 * Library package of a specialization applied now: the `specs/` folder that the change
 * brings (`dir`), where the files wait in the proposal (`from`, copied and not
 * moved) and the specialization (`to.spec`, the source of truth of its file).
 */
export interface ProposalPackage {
  readonly specId: string;
  readonly version: number;
  /** `specs/<pasta>`. */
  readonly dir: string;
  /** `proposals/<id>/specs/<pasta>`. */
  readonly from: string;
  readonly spec: Spec | null;
  /** Path of the specialization's file (`to.file`). */
  readonly file: string;
}

export type ApplyAcceptedResult =
  | {
      readonly ok: true;
      readonly project: Project;
      /** The proposal with `applied` (and the `status`, if everything was decided) updated. */
      readonly proposal: Proposal;
      /** The changes carried out, in the proposal's order. */
      readonly applied: readonly Change[];
      /** New or swapped images to move to `images/`. */
      readonly files: readonly ProposalFileMove[];
      /** Library packages of the specializations created or updated, to copy to `specs/`. */
      readonly packages: readonly ProposalPackage[];
      /** Files of the icon packs created, to move from `proposals/<id>/icons/` to `icons/`. */
      readonly iconPacks: readonly ProposalIconPackFile[];
    }
  | { readonly ok: false; readonly issues: readonly ProposalIssue[] };

/**
 * "Apply accepted": carries out only the accepted changes not yet applied (one undo entry
 * for the caller). What has no decision stays pending; a new application later
 * carries out what is accepted in the meantime. When nothing is left without a decision or
 * accepted without being applied, the open proposal becomes `applied`. Blocked (`ok: false`) if
 * the accepted set would leave the project invalid.
 */
export function applyAccepted(
  project: Project,
  p: Proposal,
  at: string,
  options: CatalogOptions = {},
  by?: ProposalPerson,
): ApplyAcceptedResult {
  const validation = validateAccepted(project, p, options);
  if (!validation.ok) return { ok: false, issues: validation.issues };
  const ids = new Set(validation.changeIds);
  const applied = p.changes.filter((c) => ids.has(c.id));
  const appliedMap = { ...p.applied };
  for (const c of applied) appliedMap[c.id] = by === undefined ? { at } : { at, by };
  const done = p.changes.every(
    (c) =>
      p.decisions[c.id] !== undefined &&
      (p.decisions[c.id]?.state === 'rejected' || Object.hasOwn(appliedMap, c.id)),
  );
  const files: ProposalFileMove[] = [];
  for (const c of applied) {
    if (c.entity !== 'image' || !isRecord(c.to)) continue;
    if (c.kind === 'create' || (c.kind === 'update' && c.field === 'file')) {
      const file = c.to.file;
      if (typeof file === 'string')
        files.push({ from: proposalImagePath(p.id, file), to: file });
    }
  }
  const packages: ProposalPackage[] = [];
  for (const c of applied) {
    if (c.entity !== 'specialization' || c.kind === 'remove' || !isRecord(c.to)) continue;
    const { file, version, id: specId } = c.to;
    if (typeof file !== 'string' || typeof version !== 'number') continue;
    const dir = packageDirOf(file);
    if (dir === null || typeof specId !== 'string') continue;
    packages.push({
      specId,
      version,
      dir,
      from: proposalPackageDir(p.id, dir),
      spec: (c.to.spec ?? null) as unknown as Spec | null,
      file,
    });
  }
  const iconPacks = iconPackFilesOf(p.id, applied);
  return {
    ok: true,
    project: validation.project,
    proposal: {
      ...p,
      applied: appliedMap,
      status: p.status === 'open' && done ? 'applied' : p.status,
    },
    applied,
    files,
    packages,
    iconPacks,
  };
}

/** The files of the icon packs the applied changes create (an `icons.<name>` update never moves a file). */
function iconPackFilesOf(
  proposalId: string,
  applied: readonly Change[],
): ProposalIconPackFile[] {
  const out: ProposalIconPackFile[] = [];
  for (const c of applied) {
    if (c.entity !== 'iconPack' || c.kind !== 'create' || !isRecord(c.to)) continue;
    const file = c.to.file;
    if (typeof file !== 'string' || !isProposalIconPackFile(file)) continue;
    out.push({ id: c.entityId, file, from: proposalIconPackPath(proposalId, file) });
  }
  return out;
}

/**
 * The "as it would be" project (the Proposed view): the current one plus the changes not
 * rejected and not yet applied, without validating. What does not fit stays out (`problems`).
 */
export function previewProject(
  project: Project,
  p: Proposal,
  options: CatalogOptions = {},
): PatchResult {
  return patchProject(
    project,
    p.changes
      .filter(
        (c) => p.decisions[c.id]?.state !== 'rejected' && !Object.hasOwn(p.applied, c.id),
      )
      .map(withEditedValue(p)),
    patchOptionsWith(p, options),
  );
}

/** The marking with one of its own layout keys set, or removed on `null`; `null` (the field does not fit) on a bad value. */
function withChildLayoutField(
  m: Marking,
  field: ChildLayoutKey,
  to: JsonValue,
): Marking | null {
  if (to === null) {
    const { [field]: removed, ...rest } = m;
    void removed;
    return rest as Marking;
  }
  const patch: ChildLayoutPatch = { [field]: to } as ChildLayoutPatch;
  if (invalidChildLayoutKey(patch) !== undefined) return null;
  return { ...m, [field]: to };
}
