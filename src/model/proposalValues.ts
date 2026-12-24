import { childLayoutOf } from './childLayout';
import { COLUMNS_FIELD_PREFIX, columnsFieldValue } from './proposalColumns';
import {
  ENTRIES_FIELD_PREFIX,
  VALUES_FIELD_PREFIX,
  type Change,
  type ChangeEntity,
} from './proposal';
import { siblingPosition } from './markings';
import { projectIndex } from './projectIndex';
import { currentPerspectiveValue, perspectiveRootRef } from './proposalPerspectives';
import {
  annotationStyleValue,
  currentIconPackValue,
  currentStyleValue,
} from './proposalStyles';
import { currentTagValue } from './proposalTags';
import { isRecord, parseRefValue } from './refs';
import { writtenSpec } from './serialization';
import type {
  Annotation,
  Arrow,
  ContainerBackground,
  JsonValue,
  Layer,
  Marking,
  Page,
  DocRepo,
  PlatformRepo,
  Project,
  ProjectContainer,
  ProjectSpecialization,
} from './types';

// Values of the changes (stage 4): the JSON form of each entity and of each field, used to
// compute the changes, check conflicts and apply. Internal use of the model.

/** A drawing mode that is not pinned: absent, `null` or an empty map (an empty map is never written). */
function modeIsAbsent(
  mode: Readonly<Record<string, string>> | null | undefined,
): boolean {
  return mode == null || Object.keys(mode).length === 0;
}

/** JSON copy (without `undefined`), with the keys in the order they are in. */
export function toJson(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as JsonValue;
}

/** Equality of JSON values, without depending on key order. */
export function jsonEqual(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => jsonEqual(item, b[i]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && jsonEqual(a[k], b[k]));
}

/** The stored background as a JSON value: `#RRGGBB`, or `{ $token }` (proposal formatVersion 12). */
function backgroundValue(background: ContainerBackground | null): JsonValue {
  return typeof background === 'object' && background !== null
    ? { $token: background.$token }
    : background;
}

/**
 * The container in a proposal. `withPage`: the value carries its `pageId` (formatVersion 10); without
 * it the value is that of before the pages, and a created one goes to the first page when applied.
 */
export function imageValue(i: ProjectContainer, withPage = false): JsonValue {
  return toJson({
    id: i.id,
    name: i.name,
    file: i.file,
    background: backgroundValue(i.background),
    width: i.width,
    height: i.height,
    placement: i.placement,
    markingColor: i.markingColor,
    locked: i.locked,
    source: i.source,
    // Only when pinned (formatVersion 6): without it the value is that of before the drawing mode.
    ...(modeIsAbsent(i.drawingMode) ? {} : { drawingMode: toJson(i.drawingMode) }),
    // Only when declared (formatVersion 7).
    ...(i.density == null ? {} : { density: i.density }),
    // Only when pinned (formatVersion 8).
    ...(i.direction == null ? {} : { direction: i.direction }),
    // Only when a class is chosen (formatVersion 11).
    ...(i.classes == null || Object.keys(i.classes).length === 0
      ? {}
      : { classes: toJson(i.classes) }),
    // Only when the container is in a variant group (formatVersion 14).
    ...(i.variantGroup == null ? {} : { variantGroup: i.variantGroup }),
    // Only on a mirror (schema v36), so that a creation keeps the link.
    ...(i.mirrorOf == null ? {} : { mirrorOf: i.mirrorOf }),
    // Only when the proposal carries pages (formatVersion 10).
    ...(withPage ? { pageId: i.pageId } : {}),
  });
}

/**
 * The marking in a proposal. `withPage`: a canvas marking carries its `pageId` (formatVersion 10); one
 * inside a container never does (its page is its container's).
 */
export function markingValue(m: Marking, withPage = false): JsonValue {
  return toJson({
    id: m.id,
    containerId: m.containerId,
    parentId: m.parentId,
    floating: m.floating,
    name: m.name,
    rect: m.rect,
    needsReview: m.needsReview,
    locked: m.locked,
    source: m.source,
    // Only when anchored (formatVersion 9): without it the value is that of before the anchor.
    ...(m.anchor == null ? {} : { anchor: m.anchor }),
    // Only when decorative (formatVersion 13): without it the value is that of before the flag.
    ...(m.decorative ? { decorative: true } : {}),
    // Only when set (formatVersion 23; `weightFill` 24): without them the value is that of before the keys.
    ...childLayoutOf(m),
    // Only in a slot of a materialized parent (formatVersion 15): without it the value is that of before it.
    ...(m.slot == null ? {} : { slot: m.slot }),
    // Only when the proposal carries pages (formatVersion 10).
    ...(withPage && m.containerId === null && m.pageId !== null
      ? { pageId: m.pageId }
      : {}),
  });
}

/**
 * The arrow in a proposal: without the route (`points`), which belongs only to the person. So a
 * route the person draws later does not make the arrow's removal conflict, and creating an
 * arrow never carries it.
 */
export function arrowValue(a: Arrow): JsonValue {
  return toJson({
    id: a.id,
    from: a.from,
    to: a.to,
    fromSide: a.fromSide,
    toSide: a.toSide,
    style: a.style,
    name: a.name,
    locked: a.locked,
  });
}

export function annotationValue(a: Annotation): JsonValue {
  return toJson({
    id: a.id,
    markingId: a.markingId,
    layerId: a.layerId,
    name: a.name,
    parentAnnotationId: a.parentAnnotationId,
    parentRole: a.parentRole,
    type: a.type,
    values: a.values,
    entries: a.entries,
    style: a.style,
    columns: a.columns,
  });
}

export function layerValue(l: Layer): JsonValue {
  return toJson({
    id: l.id,
    name: l.name,
    color: l.color,
    ...(l.icon === undefined ? {} : { icon: l.icon }),
    spec: l.spec,
  });
}

export function pageValue(g: Page): JsonValue {
  return toJson({ id: g.id, name: g.name });
}

export function specializationValue(s: ProjectSpecialization): JsonValue {
  return toJson({
    id: s.id,
    version: s.version,
    file: s.file,
    spec: s.spec ? writtenSpec(s.spec) : s.spec,
  });
}

export function docRepoValue(r: DocRepo): JsonValue {
  return toJson({ localPath: r.localPath });
}

/**
 * What of the project the proposal carries (`project` entity, formatVersion 6): the drawing mode
 * and, only when pinned (formatVersion 8), the reading direction.
 */
export function projectValue(p: Pick<Project, 'drawingMode' | 'direction'>): JsonValue {
  return {
    drawingMode: modeIsAbsent(p.drawingMode) ? null : toJson(p.drawingMode),
    ...(p.direction === undefined ? {} : { direction: p.direction }),
  };
}

export function platformRepoValue(r: PlatformRepo): JsonValue {
  return toJson({ localPath: r.localPath });
}

/**
 * Fields the review compares in each entity (those of `annotation` are the fixed ones). On the
 * marking, `space` (`{ containerId, rect }`) replaces `rect` when it changes space
 * (`markingFieldsFor`); the `parent` of a materialized marking (`{ parentId, slot? }`, formatVersion 15) is
 * compared, the `parentId` of an observation marking is derived from settling and is not.
 */
export const COMPARED_FIELDS = {
  image: [
    'name',
    'file',
    'background',
    'size',
    'placement',
    'markingColor',
    'locked',
    'source',
    'drawingMode',
    'density',
    'direction',
    'classes',
    'variantGroup',
    'page',
  ],
  marking: [
    'name',
    'space',
    'rect',
    'floating',
    'decorative',
    'locked',
    'source',
    'anchor',
    'page',
    'parent',
    'align',
    'justify',
    'weight',
    'weightFill',
    'span',
  ],
  // The arrow is only created and removed: none of its fields is compared (see `ARROW_FIELDS`).
  arrow: [],
  annotation: [
    'name',
    'parentAnnotationId',
    'parentRole',
    'markingId',
    'layerId',
    'style',
  ],
  layer: ['name', 'color', 'icon', 'spec'],
  page: ['name'],
} as const;

/**
 * Compared fields of a marking that exists before and after: a change of space is the composite
 * change `space` (the `rect` goes inside it); a change of page of a canvas marking is the composite
 * change `page` (`{ pageId, position }`, the `rect` goes inside it); without a change, `rect` is a
 * separate field. A marking that also leaves its container for the canvas of another page carries
 * only `page` (applying it also puts the marking on the canvas), so no partial acceptance is
 * incoherent. `pageBefore` is the page it was on (its container's, for a marking in a container).
 * `materialized`: the marking is materialized in the proposed project, so its stored `parent` is compared
 * (an observation marking's parent is derived).
 */
export function markingFieldsFor(
  before: Pick<Marking, 'containerId'>,
  after: Pick<Marking, 'containerId' | 'pageId'>,
  pageBefore: string | null,
  materialized = false,
): readonly string[] {
  const moved = before.containerId !== after.containerId;
  const paged = after.containerId === null && after.pageId !== pageBefore;
  return COMPARED_FIELDS.marking.filter((f) => {
    if (f === 'parent') return materialized;
    if (f === 'page') return paged;
    // A marking that leaves its container for the canvas of another page is one `page` change.
    if (f === 'space') return moved && !paged;
    return f !== 'rect' || (!moved && !paged);
  });
}

/** What a mirror takes from its original (decision 10 of #5513): never proposed for the mirror itself. */
const FOLLOWED_FIELDS: ReadonlySet<string> = new Set([
  'size',
  'density',
  'direction',
  'drawingMode',
  'classes',
]);

/**
 * Compared fields of a container that exists before and after: a change of page is the composite
 * change `page` (`{ pageId, position }`, the `placement` goes inside it), and a mirror's followed
 * settings are the original's change.
 */
export function imageFieldsFor(
  before: Pick<ProjectContainer, 'pageId' | 'mirrorOf'>,
  after: Pick<ProjectContainer, 'pageId' | 'mirrorOf'>,
): readonly string[] {
  const unused = before.pageId !== after.pageId ? 'placement' : 'page';
  const mirrored = before.mirrorOf != null && after.mirrorOf != null;
  return COMPARED_FIELDS.image.filter(
    (f) => f !== unused && !(mirrored && FOLLOWED_FIELDS.has(f)),
  );
}

export function imageField(i: ProjectContainer, field: string): JsonValue | undefined {
  switch (field) {
    case 'name':
      return i.name;
    case 'file':
      // A container without a file has no file: its size is the `size` field.
      return i.file === null
        ? undefined
        : { file: i.file, width: i.width, height: i.height };
    case 'background':
      return i.background === null ? undefined : backgroundValue(i.background);
    case 'size':
      return i.file === null ? { width: i.width, height: i.height } : undefined;
    case 'placement':
      return toJson(i.placement);
    case 'markingColor':
      return i.markingColor;
    case 'locked':
      return i.locked;
    case 'source':
      return toJson(i.source);
    case 'drawingMode':
      return modeIsAbsent(i.drawingMode) ? null : toJson(i.drawingMode);
    case 'density':
      return i.density ?? null;
    case 'direction':
      return i.direction ?? null;
    case 'classes':
      return i.classes == null || Object.keys(i.classes).length === 0
        ? null
        : toJson(i.classes);
    case 'variantGroup':
      return i.variantGroup ?? null;
    case 'page':
      return toJson({ pageId: i.pageId, position: i.placement });
    default:
      return undefined;
  }
}

/** The fields of a marking that depend only on it (not on the project): each reads its value. */
const MARKING_FIELD_READERS: Readonly<Record<string, (m: Marking) => JsonValue>> = {
  name: (m) => m.name,
  rect: (m) => toJson(m.rect),
  space: (m) => toJson({ containerId: m.containerId, rect: m.rect }),
  containerId: (m) => m.containerId,
  floating: (m) => m.floating,
  decorative: (m) => m.decorative,
  locked: (m) => m.locked,
  source: (m) => toJson(m.source),
  anchor: (m) => toJson(m.anchor ?? null),
  align: (m) => m.align ?? null,
  justify: (m) => m.justify ?? null,
  weight: (m) => m.weight ?? null,
  weightFill: (m) => m.weightFill ?? null,
  span: (m) => m.span ?? null,
  parent: (m) => parentValue(m),
};

/** The stored parent as a proposal carries it: `parentId` (`null` when loose) and, in a slot, which one. */
export function parentValue(m: Pick<Marking, 'parentId' | 'slot'>): JsonValue {
  return toJson({ parentId: m.parentId, ...(m.slot == null ? {} : { slot: m.slot }) });
}

export function markingField(
  p: Project,
  m: Marking,
  field: string,
): JsonValue | undefined {
  if (field === 'position') return siblingPosition(p, m.id).index;
  if (field === 'page') {
    const pageId = projectIndex(p).pageOf.get(m.id) ?? null;
    return pageId === null ? undefined : toJson({ pageId, position: m.rect });
  }
  return Object.hasOwn(MARKING_FIELD_READERS, field)
    ? MARKING_FIELD_READERS[field]?.(m)
    : undefined;
}

/** Value of the `type` field of an annotation: the type with the values and pairs. */
export function annotationTypeField(a: Annotation): JsonValue {
  return toJson({ type: a.type, values: a.values, entries: a.entries });
}

export function annotationField(a: Annotation, field: string): JsonValue | undefined {
  if (field.startsWith(COLUMNS_FIELD_PREFIX)) return columnsFieldValue(a, field);
  if (field.startsWith(VALUES_FIELD_PREFIX)) {
    const key = field.slice(VALUES_FIELD_PREFIX.length);
    // A missing field counts as empty (`null`), as when reading the typed ones.
    return a.values
      ? toJson(Object.hasOwn(a.values, key) ? (a.values[key] ?? null) : null)
      : undefined;
  }
  if (field.startsWith(ENTRIES_FIELD_PREFIX)) {
    const entryId = field.slice(ENTRIES_FIELD_PREFIX.length);
    if (a.type !== null) return undefined;
    const entry = a.entries.find((e) => e.id === entryId);
    return entry ? { key: entry.key, value: entry.value } : null;
  }
  switch (field) {
    case 'name':
      return a.name;
    case 'parentAnnotationId':
      return a.parentAnnotationId;
    case 'parentRole':
      return a.parentRole;
    case 'markingId':
      return a.markingId;
    case 'layerId':
      return a.layerId;
    case 'type':
      return annotationTypeField(a);
    case 'style':
      return annotationStyleValue(a);
    default:
      return undefined;
  }
}

export function layerField(p: Project, l: Layer, field: string): JsonValue | undefined {
  switch (field) {
    case 'name':
      return l.name;
    case 'color':
      return l.color;
    case 'icon':
      return l.icon === undefined ? null : toJson(l.icon);
    case 'spec':
      return toJson(l.spec);
    case 'position':
      return p.layers.indexOf(l);
    default:
      return undefined;
  }
}

export function pageField(p: Project, g: Page, field: string): JsonValue | undefined {
  switch (field) {
    case 'name':
      return g.name;
    case 'position':
      return p.pages.indexOf(g);
    default:
      return undefined;
  }
}

/**
 * The current value that corresponds to the change's `from`/`to`: the whole entity (creation,
 * removal, specialization and repository) or the field. `undefined` if the entity (or the
 * field, e.g. `values.*` on a free annotation) does not exist in the project.
 */
export function currentValue(p: Project, c: Change): JsonValue | undefined {
  const index = projectIndex(p);
  const whole = c.kind !== 'update' || c.field === null;
  switch (c.entity) {
    case 'specialization': {
      const s = index.specializations.get(c.entityId);
      return s ? specializationValue(s) : undefined;
    }
    case 'platformRepo': {
      const r = Object.hasOwn(p.platformRepos, c.entityId)
        ? p.platformRepos[c.entityId]
        : undefined;
      return r ? platformRepoValue(r) : undefined;
    }
    case 'docRepo': {
      const r = Object.hasOwn(p.docRepos, c.entityId)
        ? p.docRepos[c.entityId]
        : undefined;
      return r ? docRepoValue(r) : undefined;
    }
    case 'project':
      return projectValue(p);
    case 'layer': {
      const l = index.layers.get(c.entityId);
      if (!l) return undefined;
      return whole ? layerValue(l) : layerField(p, l, c.field ?? '');
    }
    case 'page': {
      const g = p.pages.find((page) => page.id === c.entityId);
      if (!g) return undefined;
      return whole ? pageValue(g) : pageField(p, g, c.field ?? '');
    }
    case 'image': {
      const i = index.containers.get(c.entityId);
      if (!i) return undefined;
      return whole ? imageValue(i) : imageField(i, c.field ?? '');
    }
    case 'marking': {
      const m = index.markings.get(c.entityId);
      if (!m) return undefined;
      return whole ? markingValue(m) : markingField(p, m, c.field ?? '');
    }
    case 'arrow': {
      // Only creation and removal (whole entity): there is no arrow field.
      const a = index.arrows.get(c.entityId);
      return a && whole ? arrowValue(a) : undefined;
    }
    case 'annotation': {
      const a = index.annotations.get(c.entityId);
      if (!a) return undefined;
      return whole ? annotationValue(a) : annotationField(a, c.field ?? '');
    }
    case 'perspective':
      return currentPerspectiveValue(p, c);
    case 'style':
      return currentStyleValue(p, c);
    case 'iconPack':
      return currentIconPackValue(p, c);
    case 'tag':
      return currentTagValue(p, c);
  }
}

/**
 * Key of an entity (`marking:3f2a…`) in the proposals' maps. The arrow uses the marking's key:
 * the ids share the space and the annotation cites its owner (marking or arrow) by the same
 * `markingId`, so creating the arrow and annotating it, or deleting it, link up as on a marking.
 */
export function entityKey(entity: ChangeEntity, entityId: string): string {
  return `${entity === 'arrow' ? 'marking' : entity}:${entityId}`;
}

/** Reference from one change to another entity. `strong`: the invariants require the target. */
export interface ValueRef {
  readonly key: string;
  readonly strong: boolean;
}

function str(value: JsonValue | undefined): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function field(value: JsonValue, key: string): JsonValue | undefined {
  return isRecord(value) ? value[key] : undefined;
}

/** Weak references (`ref` fields) inside the values of a typed annotation. */
function valueRefs(values: JsonValue | undefined, out: ValueRef[]): void {
  if (!isRecord(values)) return;
  for (const value of Object.values(values)) cellRefs(value, out);
}

/**
 * The references a value holds: a `ref` value itself, or the ones inside it: the `ref` cells of a table's rows (decision
 * (e)), the rows of its nested `table` cells, and the subfields of an `object` (stage #4557), at every level.
 */
function cellRefs(value: JsonValue | undefined, out: ValueRef[]): void {
  if (Array.isArray(value)) {
    for (const row of value) cellRefs(row, out);
    return;
  }
  const ref = parseRefValue(value);
  if (ref) {
    out.push({ key: entityKey('annotation', ref.annotationId), strong: false });
  } else if (isRecord(value)) {
    for (const inner of Object.values(value)) cellRefs(inner, out);
  }
}

function push(out: ValueRef[], entity: ChangeEntity, id: string | null): void {
  if (id !== null) out.push({ key: entityKey(entity, id), strong: true });
}

/** References of a whole entity (creation or removal value). */
function entityRefs(entity: ChangeEntity, value: JsonValue): ValueRef[] {
  const out: ValueRef[] = [];
  if (entity === 'marking') {
    push(out, 'image', str(field(value, 'containerId')));
    push(out, 'marking', str(field(value, 'parentId')));
    // The anchor (v20) is a strong reference: `anchor-missing` if the target does not exist.
    push(out, 'marking', str(field(field(value, 'anchor') ?? null, 'to')));
    push(out, 'page', str(field(value, 'pageId')));
  } else if (entity === 'image') {
    push(out, 'page', str(field(value, 'pageId')));
    // Strong: a created mirror requires its created original, and removing an original its mirrors.
    push(out, 'image', str(field(value, 'mirrorOf')));
  } else if (entity === 'arrow') {
    // Both endpoints are markings that must exist (invariant `arrow-endpoint-missing`).
    push(out, 'marking', str(field(value, 'from')));
    push(out, 'marking', str(field(value, 'to')));
  } else if (entity === 'annotation') {
    push(out, 'marking', str(field(value, 'markingId')));
    push(out, 'layer', str(field(value, 'layerId')));
    push(out, 'annotation', str(field(value, 'parentAnnotationId')));
    push(out, 'specialization', str(field(field(value, 'type') ?? null, 'specId')));
    // The style the annotation uses (formatVersion 18): the invariants require it (`style-missing`).
    push(out, 'style', str(field(value, 'style')));
    valueRefs(field(value, 'values'), out);
  } else if (entity === 'layer') {
    push(out, 'specialization', str(field(field(value, 'spec') ?? null, 'specId')));
  }
  return out;
}

/** References of a field's value. */
function fieldRefs(entity: ChangeEntity, name: string, value: JsonValue): ValueRef[] {
  const out: ValueRef[] = [];
  if (entity === 'marking') {
    // The `parentId` of an observation marking is derived (not a field): the space cites a container, the
    // stored `parent` (formatVersion 15) cites the marking that holds it.
    if (name === 'parent') push(out, 'marking', str(field(value, 'parentId')));
    if (name === 'containerId') push(out, 'image', str(value));
    if (name === 'space') push(out, 'image', str(field(value, 'containerId')));
    if (name === 'anchor') push(out, 'marking', str(field(value, 'to')));
    if (name === 'page') push(out, 'page', str(field(value, 'pageId')));
  } else if (entity === 'image') {
    if (name === 'page') push(out, 'page', str(field(value, 'pageId')));
  } else if (entity === 'annotation') {
    if (name === 'parentAnnotationId') push(out, 'annotation', str(value));
    if (name === 'markingId') push(out, 'marking', str(value));
    if (name === 'layerId') push(out, 'layer', str(value));
    if (name === 'style') push(out, 'style', str(value));
    if (name === 'type') {
      push(out, 'specialization', str(field(field(value, 'type') ?? null, 'specId')));
      valueRefs(field(value, 'values'), out);
    }
    if (name.startsWith(VALUES_FIELD_PREFIX)) cellRefs(value, out);
  } else if (entity === 'layer' && name === 'spec') {
    push(out, 'specialization', str(field(value, 'specId')));
  }
  return out;
}

/**
 * What an `items.<rootId>` value cites: its root, by the header (a container or a marking). The
 * whole value of a perspective (creation, removal) and a `null` (the root leaves) cite nothing.
 */
function perspectiveRefs(c: Change, value: JsonValue): ValueRef[] {
  const root = value === null ? null : perspectiveRootRef(c);
  return root === null ? [] : [{ key: entityKey(root.entity, root.id), strong: true }];
}

/** What the change's proposed state (`to`) cites. */
export function toSideRefs(c: Change): ValueRef[] {
  if (c.entity === 'perspective') return perspectiveRefs(c, c.to);
  if (c.kind === 'remove') return [];
  if (c.kind === 'create' || c.field === null) return entityRefs(c.entity, c.to);
  return fieldRefs(c.entity, c.field, c.to);
}

/** What the change's previous state (`from`) cites. */
export function fromSideRefs(c: Change): ValueRef[] {
  if (c.entity === 'perspective') return perspectiveRefs(c, c.from);
  if (c.kind === 'create') return [];
  if (c.kind === 'remove' || c.field === null) return entityRefs(c.entity, c.from);
  return fieldRefs(c.entity, c.field, c.from);
}
