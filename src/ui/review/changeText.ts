import { t, type TranslationKey } from '../../i18n';
import {
  ENTRIES_FIELD_PREFIX,
  VALUES_FIELD_PREFIX,
  containerClassSets,
  fieldLabel,
  INSTANCE_LABEL_MAX,
  componentTypeName,
  fieldOf,
  findSpecType,
  isRecord,
  parseRefValue,
  perspectiveItemRoot,
  projectIndex,
  proposalIndex,
  refLabel,
  roleNameOf,
  type Annotation,
  type Change,
  type JsonValue,
  type Project,
  type Proposal,
  type ReviewTarget,
  tagSetLabel,
} from '../../model';
import { jsonEqual } from '../../model/proposalValues';
import { formatDensity } from '../density';
import { imageLabel, markingLabel } from '../labels';
import { annotationTitleShown, labelTexts } from '../typedText';
import { joinParts } from './format';
import {
  annotationStyleValueText,
  iconPackName,
  styleChangeText,
  styleName,
  styleOrPackName,
  styleTitleIsEnough,
} from './styleText';

// Texts of the changes in review (titles, before/after values and the one-line
// summary). Presentation only: what each change is comes from the model (`Change`) and the values,
// from the proposal. The names of the cited entities are looked up in the current project, then in the
// "as it would be" and, last, in the change's own `from`/`to`.

/** Current project and the "as it would be", where the names come from. */
export interface ReviewNames {
  readonly current: Project;
  readonly preview: Project | null;
  readonly proposal: Proposal;
}

/** A piece of a value; `strong` highlights what changes (e.g. the `y` of a position). */
export interface ValuePart {
  readonly text: string;
  readonly strong?: boolean;
}

function lookup<T>(
  names: ReviewNames,
  get: (p: Project) => T | undefined,
): T | undefined {
  return get(names.current) ?? (names.preview ? get(names.preview) : undefined);
}

/** The entity as a record (on creation the `to`, on removal the `from`). */
function entityRecord(c: Change): Record<string, JsonValue> | null {
  const value = c.kind === 'remove' ? c.from : c.to;
  return isRecord(value) ? value : null;
}

const text = (v: JsonValue | undefined): string | null =>
  typeof v === 'string' && v !== '' ? v : null;

/** The drawing mode (a map axis → entry) as `theme: dark, contrast: high`; `null` when there is none. */
function modeText(v: JsonValue | undefined): string | null {
  if (!isRecord(v) || Object.keys(v).length === 0) return text(v);
  return Object.entries(v)
    .map(([axis, entry]) => `${axis}: ${String(entry)}`)
    .join(', ');
}

interface EntityLookup {
  /** The first change of each entity (by id). */
  readonly firstOf: ReadonlyMap<string, Change>;
  /** The whole-entity change (creation or removal: `field` null), by id. */
  readonly wholeOf: ReadonlyMap<string, Change>;
  /** The annotation creations of each marking (by `to.markingId`), in proposal order. */
  readonly annotationCreationsOf: ReadonlyMap<string, readonly Change[]>;
}

const lookups = new WeakMap<readonly Change[], EntityLookup>();

/** Adds `c` to the per-marking index when it creates an annotation. */
function indexAnnotationCreation(index: Map<string, Change[]>, c: Change): void {
  if (c.entity !== 'annotation' || c.kind !== 'create') return;
  const markingId = entityRecord(c)?.markingId;
  if (typeof markingId !== 'string') return;
  const list = index.get(markingId);
  if (list) list.push(c);
  else index.set(markingId, [c]);
}

/** Indexes of the changes by entity id, built once per list (no `find` per row). */
function entityLookup(names: ReviewNames): EntityLookup {
  const changes = names.proposal.changes;
  const cached = lookups.get(changes);
  if (cached) return cached;
  const firstOf = new Map<string, Change>();
  const wholeOf = new Map<string, Change>();
  const annotationCreationsOf = new Map<string, Change[]>();
  for (const c of changes) {
    if (!firstOf.has(c.entityId)) firstOf.set(c.entityId, c);
    if (c.field === null && !wholeOf.has(c.entityId)) wholeOf.set(c.entityId, c);
    indexAnnotationCreation(annotationCreationsOf, c);
  }
  const built = { firstOf, wholeOf, annotationCreationsOf };
  lookups.set(changes, built);
  return built;
}

/** The whole-entity change if it is of the given `entity`. */
function wholeChange(names: ReviewNames, entity: Change['entity'], id: string) {
  const c = entityLookup(names).wholeOf.get(id);
  return c?.entity === entity ? c : undefined;
}

/**
 * Name of an arrow: its `name`, otherwise "Origin → Destination" (the ends by the names of the
 * markings). `null` if the arrow is neither in the project nor in a creation or removal of the proposal.
 */
function arrowName(names: ReviewNames, id: string): string | null {
  let source: { readonly name: string | null; from: string; to: string } | null =
    lookup(names, (p) => projectIndex(p).arrows.get(id)) ?? null;
  if (!source) {
    const c = wholeChange(names, 'arrow', id);
    const record = c && entityRecord(c);
    if (record && typeof record.from === 'string' && typeof record.to === 'string') {
      source = { name: text(record.name), from: record.from, to: record.to };
    }
  }
  if (!source) return null;
  return (
    source.name ??
    t('review.arrow.label', {
      from: markingName(names, source.from),
      to: markingName(names, source.to),
    })
  );
}

/** The label of marking `id` in the first project that has it. */
function foundLabel(
  order: readonly (Project | null | undefined)[],
  id: string,
): string | null {
  for (const p of order) {
    const found = p ? projectIndex(p).markings.get(id) : undefined;
    if (found && p) return markingLabel(p, found);
  }
  return null;
}

/** Name of the review item: the marking, or the arrow (the ids share the space, ME4). */
export function markingName(
  names: ReviewNames,
  id: string,
  /** `after`: the name the item has in the result (the preview) comes first, so a rename reads new. */
  prefer: 'current' | 'after' = 'current',
): string {
  // The label uses the project where the marking was found (the type comes from its annotations).
  const label = foundLabel(
    prefer === 'after' ? [names.preview, names.current] : [names.current, names.preview],
    id,
  );
  if (label !== null) return label;
  const arrow = arrowName(names, id);
  if (arrow !== null) return arrow;
  const created = wholeChange(names, 'marking', id);
  const name = created && text(entityRecord(created)?.name);
  return name || proposedInstanceName(names, id) || t('marking.unnamed');
}

/** The `labelField` text a proposed component annotation stores, trimmed and cut like `annotationInstanceLabel`. */
function proposedLabel(
  names: ReviewNames,
  record: Record<string, JsonValue>,
  ref: { readonly specId: string; readonly typeId: string },
): string | null {
  const key = lookup(names, (p) => findSpecType(p, ref))?.type.labelField;
  const values = isRecord(record.values) ? record.values : null;
  const value = key && values ? values[key] : null;
  const label = typeof value === 'string' ? value.trim() : '';
  if (label === '') return null;
  return label.length > INSTANCE_LABEL_MAX
    ? `${label.slice(0, INSTANCE_LABEL_MAX - 1)}…`
    : label;
}

/**
 * Name of an unnamed marking from the proposal's own annotation creations (a rejected creation is in no
 * project): "Type · label", or the type alone, as `markingLabel`; `null` with no component type.
 */
function proposedInstanceName(
  names: ReviewNames,
  markingId: string,
  /** Only this annotation creation (the annotation row); default: the first one that names. */
  annotationId?: string,
): string | null {
  for (const c of entityLookup(names).annotationCreationsOf.get(markingId) ?? []) {
    if (annotationId !== undefined && c.entityId !== annotationId) continue;
    const name = creationInstanceName(names, entityRecord(c));
    if (name !== null) return name;
  }
  return null;
}

/** "Type · label" of one annotation creation's record; `null` when it has no known component type. */
function creationInstanceName(
  names: ReviewNames,
  record: Record<string, JsonValue> | null | undefined,
): string | null {
  const raw = record?.type;
  if (!record || !isRecord(raw)) return null;
  const { specId, typeId } = raw;
  if (typeof specId !== 'string' || typeof typeId !== 'string') return null;
  const ref = { specId, typeId };
  const type = lookup(names, (p) => componentTypeName(p, ref) ?? undefined);
  if (type === undefined) return null;
  const label = proposedLabel(names, record, ref);
  return label === null ? type : t('marking.instanceLabel', { type, label });
}

/** Container without a file created by the proposal (image without a file): its default name. */
function backgroundName(
  record: Record<string, JsonValue> | null | undefined,
): string | null {
  if (!record) return null;
  // A mirror has no file or background of its own: unnamed, it reads as the app shows it.
  const bare =
    Boolean(record.mirrorOf) ||
    (record.file === null &&
      (typeof record.background === 'string' || isRecord(record.background)));
  return bare ? t('image.containerUntitled') : null;
}

export function imageName(names: ReviewNames, id: string): string {
  const found = lookup(names, (p) => projectIndex(p).containers.get(id));
  if (found) return imageLabel(found);
  const c = wholeChange(names, 'image', id);
  if (c) {
    const record = entityRecord(c);
    const name = text(record?.name) ?? text(record?.file) ?? backgroundName(record);
    if (name) return name;
  }
  return id;
}

function layerName(names: ReviewNames, id: string): string {
  const found = lookup(names, (p) => projectIndex(p).layers.get(id));
  if (found) return found.name;
  // A rejected creation is in neither project: the name comes from the creation itself.
  const created = wholeChange(names, 'layer', id);
  return (created && text(entityRecord(created)?.name)) || id;
}

function annotationName(names: ReviewNames, id: string): string {
  const inPreview = names.preview && projectIndex(names.preview).annotations.get(id);
  const inCurrent = projectIndex(names.current).annotations.get(id);
  const found: Annotation | undefined = inPreview || inCurrent || undefined;
  if (found) {
    const project = inPreview ? (names.preview ?? names.current) : names.current;
    return annotationTitleShown(project, found) ?? t('annotation.unnamed');
  }
  const c = wholeChange(names, 'annotation', id);
  if (c) {
    const record = entityRecord(c);
    const name = text(record?.name);
    if (name) return name;
    const type = record?.type;
    if (isRecord(type) && typeof type.typeId === 'string') {
      // A rejected creation is in no project: it reads like its marking (`<Type> · <label>`, decisions 2 and 3 of #5499).
      return (
        proposedInstanceName(
          names,
          typeof record?.markingId === 'string' ? record.markingId : '',
          c.entityId,
        ) ?? typeName(names, type.specId, type.typeId)
      );
    }
  }
  return t('annotation.unnamed');
}

/**
 * Name of the role of an annotation's link ("Click"): by the type of its owner in the preview and,
 * otherwise, in the current project (the owner can change in the same proposal); the id if neither offers it.
 */
function roleName(names: ReviewNames, annotationId: string, roleId: string): string {
  for (const p of [names.preview, names.current]) {
    const index = p ? projectIndex(p) : null;
    const parentId = index?.annotations.get(annotationId)?.parentAnnotationId;
    const owner = parentId ? index?.annotations.get(parentId) : undefined;
    if (p && owner) {
      const name = roleNameOf(p, owner, roleId);
      if (name !== roleId) return name;
    }
  }
  return roleId;
}

/**
 * Name of the type ("Button"), with the same casing as the list and Details: from the project's
 * specialization, otherwise from the one the proposal itself applies (new import); lastly, the id.
 */
function typeName(
  names: ReviewNames,
  specId: JsonValue | undefined,
  typeId: string,
): string {
  if (typeof specId !== 'string') return typeId;
  const found = lookup(names, (p) => findSpecType(p, { specId, typeId })?.type.name);
  if (found) return found;
  for (const c of names.proposal.changes) {
    if (c.entity !== 'specialization' || c.entityId !== specId) continue;
    const record = entityRecord(c);
    const spec = record && isRecord(record.spec) ? record.spec : null;
    const layers = spec && Array.isArray(spec.layers) ? spec.layers : [];
    for (const layer of layers) {
      const types =
        isRecord(layer) && Array.isArray(layer.annotationTypes)
          ? layer.annotationTypes
          : [];
      for (const type of types) {
        if (isRecord(type) && type.id === typeId) return text(type.name) ?? typeId;
      }
    }
  }
  return typeId;
}

function specName(names: ReviewNames, c: Change): string {
  const record = isRecord(c.to) ? c.to : isRecord(c.from) ? c.from : null;
  const spec = record && isRecord(record.spec) ? record.spec : null;
  return text(spec?.name) ?? c.entityId;
}

/**
 * Name of a page. `preview` picks the project "as it would be" first (what a row says about where an
 * item will be), otherwise the current one (what the change replaces). A page that only the proposal
 * creates or removes is read from its change; `null` if it is nowhere.
 */
export function pageName(
  names: ReviewNames,
  id: string,
  preview: boolean,
): string | null {
  const projects = preview
    ? [names.preview, names.current]
    : [names.current, names.preview];
  for (const p of projects) {
    const found = p?.pages.find((g) => g.id === id);
    if (found) return found.name;
  }
  const c = entityLookup(names).wholeOf.get(id);
  const record = c?.entity === 'page' ? entityRecord(c) : null;
  return text(record?.name);
}

/** Id of the page that a `{ pageId, … }` value of a page change (or of a created root) cites. */
function pageIdOf(value: JsonValue | undefined): string | null {
  return isRecord(value) ? text(value.pageId) : null;
}

/**
 * The page a change's row tells: where the item it changes will be (the project "as it would be"),
 * falling back to where it is now and then to the `pageId` the change carries. `null` for changes
 * with no item (the Project group) and for the page change itself, whose summary is "origin →
 * destination".
 */
export function changePageName(names: ReviewNames, c: Change): string | null {
  const itemId = c.markingId ?? c.imageId;
  if (itemId === null || c.field === 'page') return null;
  for (const p of [names.preview, names.current]) {
    const id = p ? projectIndex(p).pageOf.get(itemId) : undefined;
    if (id !== undefined) return pageName(names, id, true);
  }
  const id = pageIdOf(c.to) ?? pageIdOf(c.from);
  return id === null ? null : pageName(names, id, true);
}

/** Does the review tell pages at all: more than one page, or a proposal that changes pages. */
export function tellsPages(names: ReviewNames): boolean {
  return (
    names.current.pages.length > 1 ||
    (names.preview?.pages.length ?? 0) > 1 ||
    names.proposal.changes.some((c) => c.entity === 'page' || c.field === 'page')
  );
}

/** Name of a review level (proposal, Project, Canvas, image or item). */
export function targetName(names: ReviewNames, target: ReviewTarget): string {
  switch (target.level) {
    case 'proposal':
      return names.proposal.title;
    case 'project':
      return t('review.level.project');
    case 'canvas':
      return t('review.level.canvas');
    case 'image':
      return target.id === null ? '' : imageName(names, target.id);
    case 'item':
      return target.id === null ? '' : markingName(names, target.id);
    case 'change': {
      const c =
        target.id === null
          ? undefined
          : proposalIndex(names.proposal).changes.get(target.id);
      return c ? changeTitle(names, c) : '';
    }
  }
}

const FIELD_KEYS: Readonly<Record<string, TranslationKey>> = {
  'marking.name': 'review.field.name',
  'marking.rect': 'review.field.rect',
  'marking.space': 'review.field.space',
  'marking.floating': 'review.field.floating',
  'marking.decorative': 'review.field.decorative',
  'marking.containerId': 'review.field.image',
  'marking.locked': 'review.field.locked',
  'marking.source': 'review.field.source',
  'marking.position': 'review.field.position',
  'marking.anchor': 'review.field.anchor',
  'marking.parent': 'review.field.parent',
  'marking.align': 'review.field.align',
  'marking.justify': 'review.field.justify',
  'marking.weight': 'review.field.weight',
  'marking.weightFill': 'review.field.weightFill',
  'marking.span': 'review.field.span',
  'image.name': 'review.field.name',
  'image.file': 'review.field.file',
  'image.background': 'review.field.background',
  'image.size': 'review.field.size',
  'image.placement': 'review.field.placement',
  'image.markingColor': 'review.field.markingColor',
  'image.locked': 'review.field.locked',
  'image.source': 'review.field.source',
  'image.drawingMode': 'review.field.drawingMode',
  'image.density': 'review.field.density',
  'image.direction': 'review.field.direction',
  'image.classes': 'review.field.classes',
  'image.variantGroup': 'review.field.variantGroup',
  'page.name': 'review.field.name',
  'page.position': 'review.field.position',
  'marking.page': 'review.field.page',
  'image.page': 'review.field.page',
  'project.drawingMode': 'review.field.drawingMode',
  'project.direction': 'review.field.direction',
  'annotation.name': 'review.field.annotationName',
  'annotation.parentAnnotationId': 'review.field.owner',
  'annotation.parentRole': 'review.field.role',
  'annotation.markingId': 'review.field.marking',
  'annotation.layerId': 'review.field.layer',
  'annotation.style': 'review.field.style',
  'annotation.type': 'review.field.type',
  'layer.name': 'review.field.name',
  'layer.color': 'review.field.color',
  'layer.icon': 'review.field.icon',
  'layer.spec': 'review.field.spec',
  'layer.position': 'review.field.position',
};

const ENTITY_KEYS = {
  specialization: 'review.entity.specialization',
  platformRepo: 'review.entity.platformRepo',
  docRepo: 'review.entity.docRepo',
  layer: 'review.entity.layer',
  image: 'review.entity.image',
  marking: 'review.entity.marking',
  arrow: 'review.entity.arrow',
  annotation: 'review.entity.annotation',
  page: 'review.entity.page',
  project: 'review.entity.project',
  perspective: 'review.entity.perspective',
  style: 'review.entity.style',
  iconPack: 'review.entity.iconPack',
  tag: 'review.entity.tag',
} as const satisfies Record<Change['entity'], TranslationKey>;

/** The entity type in full ("Layer"). */
export function entityLabel(entity: Change['entity']): string {
  return t(ENTITY_KEYS[entity]);
}

/** The type of the entity that the proposal cites with that id (by the first change on it). */
export function entityKindOf(names: ReviewNames, id: string): Change['entity'] | null {
  return entityLookup(names).firstOf.get(id)?.entity ?? null;
}

/**
 * Name of an entity cited only by id (the problems of the accepted set): looked up in the
 * preview and in the current project (marking, image, layer, annotation, page, perspective, specialization) and, lastly,
 * in the record of its creation or removal in the proposal. `null` if it is nowhere:
 * the target no longer exists.
 */
export function entityName(names: ReviewNames, id: string): string | null {
  for (const p of names.preview ? [names.preview, names.current] : [names.current]) {
    const index = projectIndex(p);
    if (index.markings.has(id)) return markingName(names, id);
    if (index.arrows.has(id)) return arrowName(names, id);
    if (index.containers.has(id)) return imageName(names, id);
    if (index.layers.has(id)) return layerName(names, id);
    if (index.annotations.has(id)) return annotationName(names, id);
    const named =
      p.pages.find((g) => g.id === id) ?? p.perspectives.find((x) => x.id === id);
    if (named) return named.name;
    const styled = styleOrPackName(p, id);
    if (styled !== null) return styled;
    // Without the copy in `specs/` (`spec: null`), the name may be in the proposal itself.
    const spec = index.specializations.get(id)?.spec;
    if (spec) return spec.name;
  }
  const c = entityLookup(names).wholeOf.get(id);
  if (c) {
    const record = entityRecord(c);
    if (c.entity === 'annotation') return annotationName(names, id);
    if (c.entity === 'arrow') return arrowName(names, id);
    if (c.entity === 'specialization') {
      const name = text(record && isRecord(record.spec) ? record.spec.name : undefined);
      if (name) return name;
    } else if (c.entity !== 'platformRepo' && c.entity !== 'docRepo') {
      const name = text(record?.name) ?? unnamedWholeName(names, c, record);
      if (name) return name;
    }
  }
  return null;
}

/** What a whole change with no `name` is called: an image by its file, a marking by its instance. */
function unnamedWholeName(
  names: ReviewNames,
  c: Change,
  record: Record<string, JsonValue> | null,
): string | null {
  if (c.entity === 'marking') return proposedInstanceName(names, c.entityId);
  return c.entity === 'image' ? (text(record?.file) ?? backgroundName(record)) : null;
}

/** Label of a field of an entity (`marking` + `rect` → "Position"); the key when there is no label. */
export function entityFieldLabel(entity: Change['entity'], key: string): string {
  const label = FIELD_KEYS[`${entity}.${key}`];
  return label ? t(label) : key;
}

/** Name of a typed field (the field's label in the specialization, otherwise the key). */
export function valueFieldLabel(names: ReviewNames, c: Change, key: string): string {
  const project = names.preview ?? names.current;
  const a =
    projectIndex(project).annotations.get(c.entityId) ??
    projectIndex(names.current).annotations.get(c.entityId);
  const type = a?.type ? findSpecType(project, a.type) : null;
  const field = type ? fieldOf(type.type, key) : null;
  return field ? fieldLabel(field) : key;
}

/** Name of the change's object when it is an item or a page (no spec, repository or layer). */
function itemSubject(
  names: ReviewNames,
  entity: 'image' | 'marking' | 'arrow' | 'page' | 'project' | 'style' | 'iconPack',
  id: string,
): string | null {
  switch (entity) {
    case 'image':
      return imageName(names, id);
    case 'marking':
      return markingName(names, id);
    case 'arrow':
      return arrowName(names, id);
    case 'page':
      return pageName(names, id, true);
    case 'style':
      return styleName(names, id);
    case 'iconPack':
      return iconPackName(names, id);
    case 'project':
      return null;
  }
}

/** Name of a perspective: the one in the project, else the one a creation or removal carries, else its id. */
function perspectiveName(names: ReviewNames, id: string): string {
  const found = lookup(names, (p) => p.perspectives.find((x) => x.id === id));
  if (found) return found.name;
  for (const c of names.proposal.changes) {
    if (c.entity !== 'perspective' || c.entityId !== id || c.kind === 'update') continue;
    const name = text(entityRecord(c)?.name);
    if (name !== null) return name;
  }
  return id;
}

/** A coordinate of a perspective position, as a whole number in the text (decision 16). */
function coord(value: JsonValue | undefined, key: 'x' | 'y'): number {
  const n = isRecord(value ?? null) ? (value as Record<string, JsonValue>)[key] : 0;
  return typeof n === 'number' ? Math.round(n) : 0;
}

/** Name of the perspective a perspective change is about; `null` for any other change. */
export function changePerspectiveName(names: ReviewNames, c: Change): string | null {
  return c.entity === 'perspective' ? perspectiveName(names, c.entityId) : null;
}

/** The title of the changes that tell it all: the six perspective texts and the style and icon pack ones (#4147). */
function wholeTitleText(names: ReviewNames, c: Change): string | null {
  return perspectiveChangeText(names, c) ?? styleChangeText(names, c);
}

/** The text of a perspective change (stage #2802, decision 16); `null` when it is not one of the six. */
function perspectiveChangeText(names: ReviewNames, c: Change): string | null {
  if (c.entity !== 'perspective') return null;
  const name = perspectiveName(names, c.entityId);
  if (c.kind === 'create') return t('review.perspective.created', { name });
  if (c.kind === 'remove') return t('review.perspective.removed', { name });
  if (c.field === 'name') {
    return t('review.perspective.renamed', {
      from: text(c.from) ?? '',
      to: text(c.to) ?? '',
    });
  }
  if (perspectiveItemRoot(c.field) === null) return null;
  if (c.to === null) return t('review.perspective.leaves', { name });
  const x = coord(c.to, 'x');
  const y = coord(c.to, 'y');
  if (c.from === null) return t('review.perspective.enters', { name, x, y });
  return t('review.perspective.moved', {
    name,
    fromX: coord(c.from, 'x'),
    fromY: coord(c.from, 'y'),
    toX: x,
    toY: y,
  });
}

/** The tag set shown by its field's label ("Tags"), never by its id (D22); the id only when no field cites it. */
function tagSetName(names: ReviewNames, set: string | null): string | null {
  if (set === null) return null;
  return tagSetLabel(names.preview ?? names.current, set);
}

/** A tag's name: the whole value a creation or removal carries (an update names no object, the title says the field). */
function tagSubject(c: Change): string | null {
  const whole = c.kind === 'create' ? c.to : c.kind === 'remove' ? c.from : null;
  return isRecord(whole) ? text(whole.name) : null;
}

/** Name of the change's object, for the titles ("Annotation onClick", "Layer Events"). */
function subjectName(names: ReviewNames, c: Change): string | null {
  switch (c.entity) {
    case 'annotation':
      return annotationName(names, c.entityId);
    case 'layer':
      return layerName(names, c.entityId);
    case 'specialization':
      return specName(names, c);
    case 'platformRepo':
    case 'docRepo':
      return c.entityId;
    case 'perspective':
      return perspectiveName(names, c.entityId);
    case 'tag':
      return tagSubject(c);
    default:
      return itemSubject(names, c.entity, c.entityId);
  }
}

/** Title of a change ("Position", "Annotation onClick created", "style"). */
export function changeTitle(names: ReviewNames, c: Change): string {
  const wholeText = wholeTitleText(names, c);
  if (wholeText !== null) return wholeText;
  const entity = t(ENTITY_KEYS[c.entity]);
  const subject = subjectName(names, c);
  // "Repository" is masculine in Portuguese: "criado", "removido", "atualizado".
  const form =
    c.entity === 'platformRepo' || c.entity === 'docRepo' ? 'titleMasc' : 'title';
  if (c.kind === 'create') {
    return t(`review.${form}.created`, { entity, name: subject ?? '' }).trim();
  }
  if (c.kind === 'remove') {
    return t(`review.${form}.removed`, { entity, name: subject ?? '' }).trim();
  }
  if (c.field === null)
    return t(`review.${form}.updated`, { entity, name: subject ?? '' });
  const field = c.field;
  let label: string;
  if (field.startsWith(VALUES_FIELD_PREFIX)) {
    label = valueFieldLabel(names, c, field.slice(VALUES_FIELD_PREFIX.length));
  } else if (field.startsWith(ENTRIES_FIELD_PREFIX)) {
    const entry = [c.to, c.from].find(isRecord);
    label = text(entry?.key) ?? t('review.field.entry');
  } else {
    const key = FIELD_KEYS[`${c.entity}.${field}`];
    label = key ? t(key) : field;
  }
  // In annotations, the field comes with the annotation's name ("style · Button").
  return c.entity === 'annotation' && subject ? `${label} · ${subject}` : label;
}

// ---------------------------------------------------------------------------
// Values

function rectParts(value: JsonValue, other: JsonValue | undefined): ValuePart[] | null {
  if (!isRecord(value)) return null;
  const keys = ['x', 'y', 'width', 'height'] as const;
  if (!keys.every((k) => typeof value[k] === 'number')) return null;
  const labels = {
    x: t('review.rect.x'),
    y: t('review.rect.y'),
    width: t('review.rect.width'),
    height: t('review.rect.height'),
  };
  const parts: ValuePart[] = [];
  keys.forEach((k, i) => {
    if (i > 0) parts.push({ text: ' · ' });
    const changed = isRecord(other) && other[k] !== value[k];
    parts.push({ text: `${labels[k]} ${String(value[k])}`, strong: changed });
  });
  return parts;
}

/** Marking's space: the container (or Canvas) and the `rect` in it, "Home screen · X 10 · …". */
function spaceParts(names: ReviewNames, value: JsonValue): ValuePart[] {
  if (!isRecord(value)) return [{ text: compact(value) }];
  const space =
    typeof value.containerId === 'string'
      ? imageName(names, value.containerId)
      : t('review.level.canvas');
  const rect = rectParts(value.rect ?? null, undefined);
  return [{ text: space }, ...(rect ? [{ text: ' · ' }, ...rect] : [])];
}

function placementParts(
  value: JsonValue,
  other: JsonValue | undefined,
): ValuePart[] | null {
  if (!isRecord(value)) return null;
  const keys = ['x', 'y', 'scale'] as const;
  if (!keys.every((k) => typeof value[k] === 'number')) return null;
  const parts: ValuePart[] = [];
  keys.forEach((k, i) => {
    if (i > 0) parts.push({ text: ' · ' });
    const changed = isRecord(other) && other[k] !== value[k];
    const n = value[k] as number;
    const shown =
      k === 'scale' ? String(Math.round(n * 1000) / 1000) : String(Math.round(n));
    parts.push({ text: `${t(`review.placement.${k}`)} ${shown}`, strong: changed });
  });
  return parts;
}

/** Text of a cell or of a `ref` field: the target's label; otherwise the value as text. */
function cellText(names: ReviewNames, value: JsonValue): string {
  if (typeof value === 'string') return value;
  const ref = parseRefValue(value);
  if (ref) return refLabel(names.preview ?? names.current, ref, labelTexts());
  return JSON.stringify(value);
}

/** The rows of a table (`values.<field>` with a list of records), as text. */
export function tableLines(
  names: ReviewNames,
  value: JsonValue | undefined,
): { id: string; text: string }[] | null {
  if (!Array.isArray(value)) return null;
  return value.map((row, i) => {
    if (!isRecord(row)) return { id: String(i), text: String(row) };
    const id = typeof row._id === 'string' ? row._id : String(i);
    const cells = Object.entries(row)
      .filter(([k, v]) => k !== '_id' && v !== null && v !== '')
      .map(([k, v]) => `${k}: ${cellText(names, v)}`);
    return { id, text: cells.join(' · ') };
  });
}

/** The paths of the inner values that differ between two objects (all of `value` without an `other`). */
function differingLeaves(
  value: { readonly [key: string]: JsonValue },
  other: JsonValue | undefined,
  prefix: string,
): { readonly path: string; readonly value: JsonValue }[] {
  const keys = new Set(Object.keys(value));
  if (isRecord(other)) for (const key of Object.keys(other)) keys.add(key);
  return [...keys].flatMap((key) => {
    const own = value[key] ?? null;
    const theirs = isRecord(other) ? (other[key] ?? null) : undefined;
    if (theirs !== undefined && jsonEqual(own, theirs)) return [];
    const path = `${prefix}${key}`;
    return isRecord(own) && !parseRefValue(own)
      ? differingLeaves(own, theirs, `${path}.`)
      : [{ path, value: own }];
  });
}

/** An object value as "url: a.png · meta.note: b", only what differs from `other`. */
function objectValueText(
  names: ReviewNames,
  value: { readonly [key: string]: JsonValue },
  other: JsonValue | undefined,
): string {
  return differingLeaves(value, other, '')
    .map((leaf) => {
      const ref = parseRefValue(leaf.value);
      const shown = ref ? cellText(names, leaf.value) : compact(leaf.value);
      return `${leaf.path}: ${shown}`;
    })
    .join(' · ');
}

/** Value of `values.<field>`: table by its rows, `ref` by the target's label, an object by what differs; otherwise `null`. */
function typedValueParts(
  names: ReviewNames,
  value: JsonValue,
  other: JsonValue | undefined,
): ValuePart[] | null {
  const lines = tableLines(names, value);
  if (lines) return [{ text: lines.map((l) => l.text).join('\n') || compact(value) }];
  if (parseRefValue(value)) return [{ text: cellText(names, value) }];
  if (!isRecord(value)) return null;
  const shown = objectValueText(names, value, other);
  return shown === '' ? null : [{ text: shown }];
}

/** Compact text of any JSON value (what has no shape of its own). */
function compact(value: JsonValue): string {
  if (value === null) return t('review.value.empty');
  if (typeof value === 'boolean')
    return t(value ? 'review.value.yes' : 'review.value.no');
  if (typeof value === 'string') return value === '' ? t('review.value.empty') : value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return t('review.value.items', { count: value.length });
  const json = JSON.stringify(value);
  return json.length > 80 ? `${json.slice(0, 79)}…` : json;
}

/** The stored parent (formatVersion 15): "<name> · <slot>", or "None" when the marking is loose. */
function parentText(names: ReviewNames, value: JsonValue): string {
  if (!isRecord(value) || typeof value.parentId !== 'string') {
    return t('review.value.parentNone');
  }
  const name = markingName(names, value.parentId);
  return typeof value.slot === 'string'
    ? t('review.value.parent', { name, slot: value.slot })
    : name;
}

/** A marking's anchor: "above/start of Button" (what was not said is "default") and the offset, if any. */
function anchorText(names: ReviewNames, value: JsonValue): string {
  if (!isRecord(value) || typeof value.to !== 'string') return compact(value);
  const word = (kind: 'side' | 'align', v: JsonValue | undefined): string =>
    typeof v === 'string'
      ? t(`review.value.anchor.${kind}.${v}` as TranslationKey)
      : t('review.value.anchor.default');
  const summary = t('review.value.anchor', {
    side: word('side', value.side),
    align: word('align', value.align),
    name: markingName(names, value.to),
  });
  const { offset } = value;
  return isRecord(offset)
    ? t('review.value.anchor.offset', {
        summary,
        main: String(offset.main),
        cross: String(offset.cross),
      })
    : summary;
}

/** The page of a page change's value ("Page 2"); the id when the page is nowhere. */
function pageValueText(
  names: ReviewNames,
  value: Record<string, JsonValue>,
  destination: boolean,
): string {
  const id = text(value.pageId) ?? '';
  return pageName(names, id, destination) ?? id;
}

/** Text of a reading direction; `null` (absent) is "Follows the project" in the container and `ltr` in the project. */
function directionText(entity: Change['entity'], value: JsonValue): string {
  if (value === 'ltr' || value === 'rtl') return t(`review.value.direction.${value}`);
  return t(entity === 'image' ? 'direction.followProject' : 'review.value.direction.ltr');
}

/**
 * The container's chosen classes as "Platform: Android, Window: Expanded": the set and class names come
 * from the applied specializations (the project "as it would be" first); an id nobody declares shows as
 * it is. No choice (`null`) is the empty value.
 */
function classesText(names: ReviewNames, value: JsonValue): string {
  if (!isRecord(value) || Object.keys(value).length === 0) return t('review.value.empty');
  const sets = [
    ...(names.preview ? containerClassSets(names.preview) : []),
    ...containerClassSets(names.current),
  ];
  return Object.entries(value)
    .map(([setId, classId]) => {
      const set = sets.find((s) => s.id === setId);
      const found = set?.classes.find((c) => c.id === classId);
      return `${set?.name ?? setId}: ${found?.name ?? String(classId)}`;
    })
    .join(', ');
}

/** The ids of the containers other than `exceptId` that are in `group` in the project. */
function groupMembersIn(p: Project | null, group: string, exceptId: string): string[] {
  return (p ? (projectIndex(p).variantGroups.get(group) ?? []) : [])
    .filter((m) => m.id !== exceptId)
    .map((m) => m.id);
}

/** The container a change of the proposal puts in `group` (a `variantGroup` change, or a created container with it). */
function proposedMemberOf(other: Change, group: string, exceptId: string): string | null {
  if (
    other.entity !== 'image' ||
    other.kind === 'remove' ||
    other.entityId === exceptId
  ) {
    return null;
  }
  const value =
    other.field === 'variantGroup' ? other.to : entityRecord(other)?.variantGroup;
  return group !== '' && value === group ? other.entityId : null;
}

/** Does this change of the proposal take the container out of `group` (another group, none, or removed)? */
function leavesGroup(other: Change, group: string): boolean {
  if (other.entity !== 'image') return false;
  if (other.kind === 'remove') return true;
  return other.field === 'variantGroup' && other.to !== group;
}

/**
 * Who is in `group` after the proposal, besides `exceptId`: the "as it would be" project (the current one
 * when there is no preview) plus the containers the proposal's own changes put in it, minus the ones its
 * changes take out. Only the changes that are not rejected and not applied count (an applied one is
 * already in the current project).
 */
function groupMembersAfter(
  names: ReviewNames,
  group: string,
  exceptId: string,
): Set<string> {
  const ids = new Set(groupMembersIn(names.preview ?? names.current, group, exceptId));
  const { decisions, applied } = names.proposal;
  for (const other of names.proposal.changes) {
    // The same filter as `previewProject`: a rejected change is not carried out and an applied one already is.
    if (decisions[other.id]?.state === 'rejected' || Object.hasOwn(applied, other.id)) {
      continue;
    }
    const joined = proposedMemberOf(other, group, exceptId);
    if (joined !== null) ids.add(joined);
    else if (leavesGroup(other, group)) ids.delete(other.entityId);
  }
  return ids;
}

/**
 * The variant group of a container as "Variant of: Compact, Expanded": the names of the OTHER containers
 * in it, never the id. The old value lists the group as the current project has it; the new one, as it
 * would be after the proposal (a container linked or created in the same proposal joins; one it unlinks
 * or removes is gone). No group (`null`), or nobody else in it, is "No variants".
 */
function variantGroupText(names: ReviewNames, c: Change, value: JsonValue): string {
  if (typeof value !== 'string') return t('review.value.variantNone');
  const ids =
    value === c.to
      ? groupMembersAfter(names, value, c.entityId)
      : new Set(groupMembersIn(names.current, value, c.entityId));
  if (ids.size === 0) return t('review.value.variantNone');
  return t('review.value.variantOf', {
    names: [...ids].map((id) => imageName(names, id)).join(', '),
  });
}

/**
 * "Variant of: …" for a container created already linked (`add_container` with `variantOf`), so the review
 * shows the link before it is accepted. Empty for a removal, or for a container with no other in its group.
 */
function createdVariantText(
  names: ReviewNames,
  c: Change,
  value: Record<string, JsonValue>,
): string {
  const group = value.variantGroup;
  if (c.kind !== 'create' || typeof group !== 'string' || group === '') return '';
  const ids = groupMembersAfter(names, group, c.entityId);
  return ids.size === 0 ? '' : variantGroupText(names, { ...c, to: group }, group);
}

/** "Mirror of: …" on a created mirror (decision 20 of #5513); nothing on any other container. */
function createdMirrorText(
  names: ReviewNames,
  c: Change,
  value: Record<string, JsonValue>,
): string {
  const original = text(value.mirrorOf);
  if (c.kind !== 'create' || !original) return '';
  return t('review.value.mirrorOf', { name: imageName(names, original) });
}

/** The `project` entity: the drawing mode and, when pinned, "Direction: …". */
function projectSummary(value: Record<string, JsonValue>): string {
  const parts = [
    modeText(value.drawingMode),
    value.direction == null
      ? null
      : `${t('review.field.direction')}: ${directionText('project', value.direction)}`,
  ].filter((part) => part !== null && part !== '');
  return parts.length > 0 ? parts.join(' · ') : t('review.value.empty');
}

/** Summary of a whole entity (creation or removal). */
function entitySummary(names: ReviewNames, c: Change, value: JsonValue): string {
  if (!isRecord(value)) return compact(value);
  switch (c.entity) {
    case 'marking': {
      const rect = rectParts(value.rect ?? null, undefined);
      const name =
        text(value.name) ??
        markingName(names, c.entityId, c.kind === 'remove' ? 'current' : 'after');
      const where = value.containerId === null ? ` · ${t('review.level.canvas')}` : '';
      return rect
        ? `${name} · ${rect.map((p) => p.text).join('')}${where}`
        : name + where;
    }
    case 'image': {
      const name = text(value.name) ?? text(value.file) ?? backgroundName(value) ?? '';
      const size =
        typeof value.width === 'number' && typeof value.height === 'number'
          ? t('image.dimensions', { width: value.width, height: value.height })
          : '';
      return [
        name,
        size,
        createdVariantText(names, c, value),
        createdMirrorText(names, c, value),
      ]
        .filter(Boolean)
        .join(' · ');
    }
    case 'arrow':
      return arrowName(names, c.entityId) ?? '';
    case 'annotation': {
      const layer =
        typeof value.layerId === 'string' ? layerName(names, value.layerId) : '';
      return [annotationName(names, c.entityId), layer].filter(Boolean).join(' · ');
    }
    case 'layer':
      return [text(value.name), text(value.color)].filter(Boolean).join(' · ');
    case 'page':
      return text(value.name) ?? c.entityId;
    case 'specialization': {
      const version = typeof value.version === 'number' ? `v${value.version}` : '';
      return [specName(names, c), version].filter(Boolean).join(' ');
    }
    case 'platformRepo':
    case 'docRepo':
      return text(value.localPath) ?? c.entityId;
    case 'project':
      return projectSummary(value);
    case 'perspective':
      return perspectiveName(names, c.entityId);
    case 'style':
      return styleName(names, c.entityId);
    case 'iconPack':
      return iconPackName(names, c.entityId);
    case 'tag':
      return [text(value.name), tagSetName(names, text(value.set))]
        .filter(Boolean)
        .join(' · ');
  }
}

/**
 * Value of one side of the change, in parts (what changes highlighted). `other`: the value of the
 * other side, to highlight only the position number that changes.
 */
export function valueParts(
  names: ReviewNames,
  c: Change,
  value: JsonValue | undefined,
  other?: JsonValue,
): ValuePart[] {
  if (value === undefined) return [{ text: t('review.value.missing') }];
  if (c.field === null || c.kind !== 'update') {
    return [{ text: entitySummary(names, c, value) }];
  }
  const field = c.field;
  if (field === 'rect') return rectParts(value, other) ?? [{ text: compact(value) }];
  if (field === 'space') return spaceParts(names, value);
  if (field === 'placement')
    return placementParts(value, other) ?? [{ text: compact(value) }];
  // Density (v19): absent (`null`) is 1, and the number follows the language (2.5 in pt-BR).
  if (field === 'density') {
    return [{ text: formatDensity(typeof value === 'number' ? value : 1) }];
  }
  if (field === 'background' && isRecord(value)) {
    return [
      { text: t('review.value.backgroundToken', { name: text(value.$token) ?? '' }) },
    ];
  }
  if (field === 'drawingMode' && value !== null) return [{ text: modeText(value) ?? '' }];
  if (field === 'direction') return [{ text: directionText(c.entity, value) }];
  if (field === 'classes') return [{ text: classesText(names, value) }];
  if (field === 'variantGroup') return [{ text: variantGroupText(names, c, value) }];
  if (field === 'page' && isRecord(value))
    return [{ text: pageValueText(names, value, value === c.to) }];
  if (field === 'anchor' && value !== null) return [{ text: anchorText(names, value) }];
  if (field === 'parent') return [{ text: parentText(names, value) }];
  if (value === null) return [{ text: t('review.value.empty') }];
  if (field.startsWith(VALUES_FIELD_PREFIX)) {
    const typedParts = typedValueParts(names, value, other);
    if (typedParts) return typedParts;
  }
  if (field === 'style' && c.entity === 'annotation') {
    const named = annotationStyleValueText(names, value);
    if (named !== null) return [{ text: named }];
  }
  if (field === 'markingId' && typeof value === 'string') {
    return [{ text: markingName(names, value) }];
  }
  if (field === 'containerId' && typeof value === 'string') {
    return [{ text: imageName(names, value) }];
  }
  if (field === 'layerId' && typeof value === 'string') {
    return [{ text: layerName(names, value) }];
  }
  if (field === 'parentAnnotationId' && typeof value === 'string') {
    return [{ text: annotationName(names, value) }];
  }
  if (field === 'parentRole' && typeof value === 'string') {
    return [{ text: roleName(names, c.entityId, value) }];
  }
  if (field === 'size' && isRecord(value)) {
    if (typeof value.width === 'number' && typeof value.height === 'number') {
      return [
        { text: t('image.dimensions', { width: value.width, height: value.height }) },
      ];
    }
  }
  if (field === 'file' && isRecord(value)) {
    const size =
      typeof value.width === 'number' && typeof value.height === 'number'
        ? ` (${t('image.dimensions', { width: value.width, height: value.height })})`
        : '';
    return [{ text: `${text(value.file) ?? ''}${size}` }];
  }
  if (field === 'source' && isRecord(value)) {
    return [{ text: `${text(value.system) ?? ''}: ${text(value.id) ?? ''}` }];
  }
  if (field === 'type' && isRecord(value)) {
    const type = isRecord(value.type) ? text(value.type.typeId) : null;
    return [{ text: type ?? t('review.value.free') }];
  }
  if (field === 'spec' && isRecord(value)) {
    return [{ text: text(value.specId) ?? compact(value) }];
  }
  if (field === 'position' && typeof value === 'number') {
    return [{ text: t('review.value.position', { n: value + 1 }) }];
  }
  if (field.startsWith(ENTRIES_FIELD_PREFIX) && isRecord(value)) {
    return [{ text: `${text(value.key) ?? ''}: ${text(value.value) ?? ''}` }];
  }
  return [{ text: compact(value) }];
}

/** The running text of the parts of a value. */
export const partsText = (parts: readonly ValuePart[]) =>
  parts.map((p) => p.text).join('');

/** One-line summary of the change: "y 476 → 532", "primary → secondary", "new". */
export function changeSummary(names: ReviewNames, c: Change): string {
  // The title of a perspective, style or icon pack change already says it all (a style value keeps its summary).
  if (wholeTitleText(names, c) !== null && styleTitleIsEnough(c)) return '';
  if (c.kind === 'create') return partsText(valueParts(names, c, c.to));
  if (c.kind === 'remove') return partsText(valueParts(names, c, c.from));
  const from = valueParts(names, c, c.from, c.to);
  const to = valueParts(names, c, c.to, c.from);
  // For the position, only the numbers that change.
  const strongFrom = from.filter((p) => p.strong);
  const strongTo = to.filter((p) => p.strong);
  if (strongFrom.length > 0 && strongTo.length === strongFrom.length) {
    return `${strongFrom.map((p) => p.text).join(' · ')} → ${strongTo
      .map((p) => p.text.replace(/^\S+ /, ''))
      .join(' · ')}`;
  }
  return `${partsText(from)} → ${partsText(to)}`;
}

/**
 * Readable summary of a change that the agent withdrew from the proposal. It is no longer in
 * `proposal.changes`, so it is put back into the names only to resolve the type and the target.
 */
export function droppedChangeSummary(names: ReviewNames, c: Change): string {
  const withChange: ReviewNames = {
    ...names,
    proposal: { ...names.proposal, changes: [...names.proposal.changes, c] },
  };
  return joinParts([changeTitle(withChange, c), changeSummary(withChange, c)]);
}
