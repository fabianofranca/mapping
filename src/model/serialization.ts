import { validateProject, type InvariantIssue } from './invariants';
import { settleHierarchy } from './hierarchySettle';
import { isRecord } from './isRecord';
import type { AuthorStamp } from './authorship';
import {
  discardedOnMigrationTo11,
  discardedOnMigrationTo13,
  DEFAULT_PAGE_NAME,
  migrate,
  migrations as defaultMigrations,
  type DiscardedInherit,
  type DiscardedUrlTemplate,
  type Migration,
} from './migrations';
import { repairProject, type RepairResult } from './repair';
import { projectSchema } from './schema';
import { parseSpecText, type Spec } from './spec';
import {
  SCHEMA_VERSION,
  type Annotation,
  type Arrow,
  type DrawingModeMap,
  type Marking,
  type MarkingAnchor,
  type Project,
  type ProjectContainer,
  type ProjectFile,
  type ProjectSpecialization,
  type LayerIconRef,
  type Tag,
  type TableColumns,
} from './types';

/** An absent, `null` or empty drawing mode writes no key (v24). */
function isEmptyMode(mode: DrawingModeMap | null | undefined): mode is null | undefined {
  return mode == null || Object.keys(mode).length === 0;
}

/** The marking's anchor with the keys always in the same order and only the present ones. */
function canonicalAnchor(a: MarkingAnchor): MarkingAnchor {
  return {
    to: a.to,
    ...(a.side === undefined ? {} : { side: a.side }),
    ...(a.align === undefined ? {} : { align: a.align }),
    ...(a.offset === undefined
      ? {}
      : { offset: { main: a.offset.main, cross: a.offset.cross } }),
  };
}

/** The authorship stamp with the keys always in the same order (`by` then `at`, `name` then `email`). */
function canonicalStamp(s: AuthorStamp): AuthorStamp {
  return {
    ...(s.by === undefined ? {} : { by: { name: s.by.name, email: s.by.email } }),
    at: s.at,
  };
}

/** `created` then `edited`, only the present ones (v31): written last on the marking and on the arrow. */
function canonicalAuthorship(x: {
  readonly created?: AuthorStamp;
  readonly edited?: AuthorStamp;
}): { created?: AuthorStamp; edited?: AuthorStamp } {
  return {
    ...(x.created == null ? {} : { created: canonicalStamp(x.created) }),
    ...(x.edited == null ? {} : { edited: canonicalStamp(x.edited) }),
  };
}

/**
 * The marking with the keys always in the same order. `slot` is written only when set, right after `parentId`. `decorative` is written only when `true`,
 * right after `floating` (absent reads as `false`), then the child's own `align`, `justify`, `weight` (then its `weightFill`, v35) and `span` (v34, only when set), so the object is typed as the marking it reads
 * back as.
 */
function canonicalMarking(m: Marking): Marking {
  return {
    id: m.id,
    containerId: m.containerId,
    parentId: m.parentId,
    ...(m.slot === undefined ? {} : { slot: m.slot }),
    pageId: m.pageId,
    name: m.name,
    rect: { x: m.rect.x, y: m.rect.y, width: m.rect.width, height: m.rect.height },
    needsReview: m.needsReview,
    locked: m.locked,
    floating: m.floating,
    ...(m.decorative ? { decorative: true } : {}),
    ...(m.align === undefined ? {} : { align: m.align }),
    ...(m.justify === undefined ? {} : { justify: m.justify }),
    ...(m.weight === undefined ? {} : { weight: m.weight }),
    ...(m.weightFill === undefined ? {} : { weightFill: m.weightFill }),
    ...(m.span === undefined ? {} : { span: m.span }),
    source: m.source && { system: m.source.system, id: m.source.id, url: m.source.url },
    ...(m.anchor == null ? {} : { anchor: canonicalAnchor(m.anchor) }),
    ...canonicalAuthorship(m),
  } as Marking;
}

/** The optional keys of a container, in their canonical order, each written only when set. */
function containerOptionalKeys(i: ProjectContainer) {
  return {
    ...(isEmptyMode(i.drawingMode) ? {} : { drawingMode: { ...i.drawingMode } }),
    ...(i.direction == null ? {} : { direction: i.direction }),
    ...(i.density == null ? {} : { density: i.density }),
    ...(i.classes == null || Object.keys(i.classes).length === 0
      ? {}
      : { classes: { ...i.classes } }),
    ...(i.variantGroup == null ? {} : { variantGroup: i.variantGroup }),
    ...(i.mirrorOf == null ? {} : { mirrorOf: i.mirrorOf }),
  };
}

function canonicalContainer(i: ProjectContainer): ProjectContainer {
  return {
    id: i.id,
    name: i.name,
    file: i.file,
    width: i.width,
    height: i.height,
    placement: { x: i.placement.x, y: i.placement.y, scale: i.placement.scale },
    parentId: i.parentId,
    pageId: i.pageId,
    markingColor: i.markingColor,
    locked: i.locked,
    source: i.source && { system: i.source.system, id: i.source.id, url: i.source.url },
    background:
      typeof i.background === 'object' && i.background !== null
        ? { $token: i.background.$token }
        : i.background,
    ...containerOptionalKeys(i),
  };
}

function canonicalArrow(a: Arrow): Arrow {
  return {
    id: a.id,
    from: a.from,
    to: a.to,
    fromSide: a.fromSide,
    toSide: a.toSide,
    points: a.points.map((pt) => ({ x: pt.x, y: pt.y })),
    style: a.style,
    name: a.name,
    locked: a.locked,
    ...canonicalAuthorship(a),
  };
}

function canonicalAnnotation(a: Annotation): Annotation {
  return {
    id: a.id,
    markingId: a.markingId,
    layerId: a.layerId,
    name: a.name,
    parentAnnotationId: a.parentAnnotationId,
    parentRole: a.parentRole,
    type: a.type && { specId: a.type.specId, typeId: a.type.typeId },
    values: a.values,
    entries: a.entries.map((e) => ({ id: e.id, key: e.key, value: e.value })),
    // Written only when the annotation uses a style (v30); `null` is never written.
    ...(a.style === undefined ? {} : { style: a.style }),
    // Written only when the annotation has custom columns (v32).
    ...canonicalColumns(a.columns),
  };
}

/** A layer icon as written (v33): the source key first, then `name`. */
function canonicalLayerIcon(icon: LayerIconRef): LayerIconRef {
  return 'spec' in icon
    ? { spec: icon.spec, name: icon.name }
    : { pack: icon.pack, name: icon.name };
}

/** A tag as written (v32): `id`, `set`, `name`, `color`, then `icon` and `description` only when set. */
function canonicalTag(t: Tag): Tag {
  return {
    id: t.id,
    set: t.set,
    name: t.name,
    color: t.color,
    ...(t.icon === undefined ? {} : { icon: t.icon }),
    ...(t.description === undefined ? {} : { description: t.description }),
  };
}

/** The `columns` key of an annotation or a style (v32): written last, only when not empty, columns as `id`, `name`, `type`. */
function canonicalColumns(columns: TableColumns | undefined): { columns?: TableColumns } {
  if (columns === undefined) return {};
  const fields = Object.entries(columns).filter(([, list]) => list.length > 0);
  if (fields.length === 0) return {};
  return {
    columns: Object.fromEntries(
      fields.map(([key, list]) => [
        key,
        list.map((c) => ({ id: c.id, name: c.name, type: c.type })),
      ]),
    ),
  };
}

/** The four arrays that hold almost all of the file: the only ones written from per-item text. */
type LargeArrays = Pick<
  ProjectFile,
  'containers' | 'markings' | 'arrows' | 'annotations'
>;

/**
 * The object `serialize` writes, with its keys always in the same order. The four large arrays come
 * from `large`, so `serialize` can put its per-item text in their place without building their items.
 */
function fileWith(p: Project, large: LargeArrays): ProjectFile {
  return {
    schemaVersion: p.schemaVersion,
    revision: p.revision,
    app: p.app,
    coordinateSystem: p.coordinateSystem,
    project: {
      id: p.project.id,
      name: p.project.name,
      createdAt: p.project.createdAt,
      updatedAt: p.project.updatedAt,
    },
    specializations: p.specializations.map((s) => ({
      id: s.id,
      version: s.version,
      file: s.file,
    })),
    platformRepos: Object.fromEntries(
      Object.entries(p.platformRepos).map(([platform, repo]) => [
        platform,
        { localPath: repo.localPath },
      ]),
    ),
    docRepos: Object.fromEntries(
      Object.entries(p.docRepos).map(([repo, entry]) => [
        repo,
        { localPath: entry.localPath },
      ]),
    ),
    ...(isEmptyMode(p.drawingMode) ? {} : { drawingMode: { ...p.drawingMode } }),
    ...(p.direction === undefined ? {} : { direction: p.direction }),
    // Written only when not empty (v30).
    ...(p.styles === undefined || p.styles.length === 0
      ? {}
      : {
          styles: p.styles.map((s) => ({
            id: s.id,
            name: s.name,
            type: { specId: s.type.specId, typeId: s.type.typeId },
            values: s.values,
            ...canonicalColumns(s.columns),
          })),
        }),
    ...(p.iconPacks === undefined || p.iconPacks.length === 0
      ? {}
      : {
          iconPacks: p.iconPacks.map((k) => ({ id: k.id, name: k.name, file: k.file })),
        }),
    // Written only when the project has tags (v32); an empty list is never written.
    ...(p.tags === undefined || p.tags.length === 0
      ? {}
      : { tags: p.tags.map((t) => canonicalTag(t)) }),
    pages: p.pages.map((g) => ({ id: g.id, name: g.name })),
    layers: p.layers.map((l) => ({
      id: l.id,
      name: l.name,
      color: l.color,
      // v33: only a free layer's icon, only when present (`null` is never written).
      ...(l.icon === undefined ? {} : { icon: canonicalLayerIcon(l.icon) }),
      spec: l.spec && { specId: l.spec.specId, layerId: l.spec.layerId },
    })),
    containers: large.containers,
    markings: large.markings,
    arrows: large.arrows,
    perspectives: p.perspectives.map((x) => ({
      id: x.id,
      name: x.name,
      items: x.items.map((item) => ({ root: item.root, x: item.x, y: item.y })),
      // Written only when the perspective has layouts of its own (v28).
      ...(x.arrows && x.arrows.length > 0
        ? {
            arrows: x.arrows.map((e) => ({
              arrow: e.arrow,
              fromSide: e.fromSide,
              toSide: e.toSide,
              points: e.points.map((pt) => ({ x: pt.x, y: pt.y })),
              style: e.style,
            })),
          }
        : {}),
    })),
    arrivals: p.arrivals.map((a) => ({
      root: a.root,
      from: a.from,
      fromName: a.fromName,
    })),
    annotations: large.annotations,
  };
}

/**
 * The object that `serialize` stringifies: the project with the keys always in the same order and only the
 * present optional ones. `serialize(p)` is exactly `JSON.stringify(canonicalFile(p), null, 2)` and a line break;
 * the identity test (`tests/model/serializeCache.test.ts`) holds it.
 */
export function canonicalFile(p: Project): ProjectFile {
  return fileWith(p, {
    containers: p.containers.map(canonicalContainer),
    markings: p.markings.map(canonicalMarking),
    arrows: p.arrows.map(canonicalArrow),
    annotations: p.annotations.map(canonicalAnnotation),
  });
}

/**
 * Per-item text of the large arrays, keyed by the item object: the model is immutable, so an item that did not
 * change keeps its identity across versions and its text is written once. **Precondition:** an item (or a spec, for
 * `specText`) is never mutated in place after it was serialized; a mutated one would be written with its old text.
 * A change always goes through a new object. Each entry is the item's
 * `JSON.stringify(canonical, null, 2)` with every line after the first already indented for its place in the array
 * (4 spaces, the array being a key of the root object); the first line is indented by the separator of the join.
 *
 * Joining thousands of long-lived strings is itself a cost (about 2 µs each), so a save also remembers the array it
 * wrote, in blocks of `CHUNK` items with their joined text (`last`: the array, weakly held, and its blocks; only the
 * last version's blocks are kept, since a version an undo history holds must not keep a copy of the text). The next version is compared with it by pointer, item by item: a block whose items are the same objects at the
 * same positions is reused whole, and only the other blocks are joined again, from the texts of the items that did not move.
 */
interface Chunk {
  /** The text of each item of the block, in order. */
  readonly parts: readonly string[];
  /** `parts` joined with the item separator. */
  readonly text: string;
}

interface ItemCache<T extends object> {
  readonly texts: WeakMap<T, string>;
  last:
    | { readonly items: WeakRef<readonly T[]>; readonly chunks: readonly Chunk[] }
    | undefined;
}

function itemCache<T extends object>(): ItemCache<T> {
  return { texts: new WeakMap(), last: undefined };
}

const itemText = {
  containers: itemCache<ProjectContainer>(),
  markings: itemCache<Marking>(),
  arrows: itemCache<Arrow>(),
  annotations: itemCache<Annotation>(),
};

const ITEM_INDENT = '    ';
const ITEM_SEPARATOR = `,\n${ITEM_INDENT}`;
const CHUNK = 256;

/** The item's text for its place in the array: from the cache, or written now and cached. */
function textOf<T extends object>(
  item: T,
  cache: ItemCache<T>,
  canonical: (item: T) => unknown,
): string {
  let text = cache.texts.get(item);
  if (text === undefined) {
    // `replaceAll` returns a flat string; a concatenation would stay a rope that each `join` flattens again.
    text = JSON.stringify(canonical(item), null, 2).replaceAll('\n', `\n${ITEM_INDENT}`);
    cache.texts.set(item, text);
  }
  return text;
}

/** The previous version's block for `[start, end)`, when it holds the very same item objects at the same positions. */
function reusableChunk<T extends object>(
  items: readonly T[],
  start: number,
  end: number,
  before: readonly T[] | undefined,
  beforeChunks: readonly Chunk[] | undefined,
): Chunk | undefined {
  const previous = beforeChunks?.[start / CHUNK];
  if (before === undefined || previous === undefined) return undefined;
  if (previous.parts.length !== end - start) return undefined;
  for (let i = start; i < end; i++) {
    if (before[i] !== items[i]) return undefined;
  }
  return previous;
}

/** The block `[start, end)` of `items`: the previous version's when nothing in it changed, or joined again from the item texts. */
function chunkOf<T extends object>(
  items: readonly T[],
  start: number,
  end: number,
  before: readonly T[] | undefined,
  beforeChunks: readonly Chunk[] | undefined,
  cache: ItemCache<T>,
  canonical: (item: T) => unknown,
): Chunk {
  const reused = reusableChunk(items, start, end, before, beforeChunks);
  if (reused !== undefined) return reused;
  const previous = beforeChunks?.[start / CHUNK];
  const parts: string[] = new Array<string>(end - start);
  for (let i = start; i < end; i++) {
    const item = items[i] as T;
    const kept = before?.[i] === item ? previous?.parts[i - start] : undefined;
    parts[i - start] = kept ?? textOf(item, cache, canonical);
  }
  return { parts, text: parts.join(ITEM_SEPARATOR) };
}

/** The array's text as `JSON.stringify(array, null, 2)` writes it under a root key: `[]` when empty. */
function arrayText<T extends object>(
  items: readonly T[],
  cache: ItemCache<T>,
  canonical: (item: T) => unknown,
): string {
  if (items.length === 0) return '[]';
  const before = cache.last?.items.deref();
  const beforeChunks = before && cache.last?.chunks;
  const chunks: Chunk[] = [];
  for (let start = 0; start < items.length; start += CHUNK) {
    const end = Math.min(start + CHUNK, items.length);
    chunks.push(chunkOf(items, start, end, before, beforeChunks, cache, canonical));
  }
  cache.last = { items: new WeakRef(items), chunks };
  return `[\n${ITEM_INDENT}${chunks.map((c) => c.text).join(ITEM_SEPARATOR)}\n  ]`;
}

/** The text of one of the large arrays of `p`, from the per-item cache. */
function largeArrayText(p: Project, name: keyof LargeArrays): string {
  switch (name) {
    case 'containers':
      return arrayText(p.containers, itemText.containers, canonicalContainer);
    case 'markings':
      return arrayText(p.markings, itemText.markings, canonicalMarking);
    case 'arrows':
      return arrayText(p.arrows, itemText.arrows, canonicalArrow);
    case 'annotations':
      return arrayText(p.annotations, itemText.annotations, canonicalAnnotation);
  }
}

/**
 * The slot of a large array in the skeleton: a string `JSON.stringify` writes as `\u0001mapping-array:<name>`. The pattern
 * also requires the root key's own line (a line break, 2 spaces, the key): a written string never holds a line break, so
 * no value of the project can look like a slot.
 */
const SLOT = '\u0001mapping-array:';
const SLOT_PATTERN =
  /\n {2}"(containers|markings|arrows|annotations)": "\\u0001mapping-array:\1"/g;

/**
 * Produces the text of `mapping.json`: keys always in the same order, 2-space indentation and
 * a line break at the end. Serializing the result of `deserialize` produces exactly the same
 * text (lossless round-trip). The large arrays are written from per-item text (`itemText`), the rest
 * is stringified every time.
 */
export function serialize(p: Project): string {
  const slots = {
    containers: `${SLOT}containers`,
    markings: `${SLOT}markings`,
    arrows: `${SLOT}arrows`,
    annotations: `${SLOT}annotations`,
  };
  const skeleton = JSON.stringify(fileWith(p, slots as unknown as LargeArrays), null, 2);
  const text = skeleton.replace(SLOT_PATTERN, (_match, name: keyof typeof slots) => {
    return `\n  "${name}": ${largeArrayText(p, name)}`;
  });
  return `${text}\n`;
}

/** Text of each specialization, keyed by the spec object: an unchanged library keeps its identity across versions. */
const specText = new WeakMap<Spec, string>();

/** Text of `specs/<id>.json`: the specialization with 2-space indentation. */
export function serializeSpec(spec: Spec): string {
  let text = specText.get(spec);
  if (text === undefined) {
    text = `${JSON.stringify(spec, writtenSuggestions, 2)}\n`;
    specText.set(spec, text);
  }
  return text;
}

/** The keys of a parsed field or column that keep the written form of an expanded key (`$tokens` items). */
const WRITTEN_SOURCES = [
  ['suggestions', 'suggestionsSource'],
  ['completion', 'completionSource'],
] as const;

/**
 * `JSON.stringify` replacer: a field or column whose `suggestions` or `completion` came from `{ "$tokens": … }`
 * items is written with the list as it was written (`suggestionsSource`, `completionSource`), not the expanded texts.
 */
function writtenSuggestions(_key: string, value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (!WRITTEN_SOURCES.some(([, source]) => source in value)) return value;
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [name, item] of Object.entries(record)) {
    if (WRITTEN_SOURCES.some(([, source]) => source === name)) continue;
    const written = WRITTEN_SOURCES.find(([expanded]) => expanded === name);
    out[name] = written !== undefined && written[1] in record ? record[written[1]] : item;
  }
  return out;
}

/** The specialization as it is written in its file (JSON value): `$tokens` items kept, no `suggestionsSource`. */
export function writtenSpec(spec: Spec): unknown {
  return JSON.parse(serializeSpec(spec));
}

/** The project's `specs/` files (path → text), to write or export. */
export function specFiles(p: Project): Map<string, string> {
  const files = new Map<string, string>();
  for (const s of p.specializations) {
    if (s.spec) files.set(s.file, serializeSpec(s.spec));
  }
  return files;
}

/**
 * `specs/` paths cited by a not-yet-validated `mapping.json`, so that the storage can read the
 * copies before `deserialize`. Empty if it cannot be read.
 */
export function referencedSpecFiles(text: string): string[] {
  try {
    return referencedSpecFilesOf(JSON.parse(text));
  } catch {
    // It only finds out which `specs/` copies to read; invalid JSON is handled in `deserialize`.
    return [];
  }
}

/** Like `referencedSpecFiles`, for whoever already parsed the JSON (`deserializeParsed`). */
export function referencedSpecFilesOf(raw: unknown): string[] {
  const list: unknown = isRecord(raw) ? raw.specializations : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((s: unknown) =>
    isRecord(s) && typeof s.file === 'string' ? [s.file] : [],
  );
}

/** Problem with the copy of a specialization in `specs/` (does not prevent opening). */
export interface SpecFileWarning {
  readonly specId: string;
  readonly file: string;
  readonly problem: 'missing' | 'invalid' | 'id-mismatch' | 'version-mismatch';
  /** Validation errors (`path: message`), in `invalid`. */
  readonly errors?: readonly string[];
}

export type DeserializeError =
  | { readonly code: 'invalid-json' }
  | { readonly code: 'invalid-schema'; readonly details: string }
  | { readonly code: 'unsupported-version'; readonly version: unknown }
  | { readonly code: 'missing-migration'; readonly from: number }
  | { readonly code: 'invariant-violation'; readonly issues: readonly InvariantIssue[] };

export type DeserializeResult =
  | {
      readonly ok: true;
      readonly project: Project;
      /** File of a version newer than the supported one: open without allowing edits. */
      readonly readOnly: boolean;
      /** Original version, when the file went through migrations. */
      readonly migratedFrom: number | null;
      /**
       * Missing or invalid specialization copies: the project opens, and their
       * annotations show up as issues ("nonexistent type").
       */
      readonly specWarnings: readonly SpecFileWarning[];
      /**
       * `urlTemplate` of `platformRepos` that the migration to schema 11 discarded (the address of
       * the files became the specialization's); empty when there were none.
       */
      readonly discardedUrlTemplates: readonly DiscardedUrlTemplate[];
      /**
       * Annotations that had `inherit: true` and lost the inheritance in the migration to schema 13
       * (empty if there were none).
       */
      readonly discardedInherit: readonly DiscardedInherit[];
    }
  | {
      readonly ok: false;
      readonly error: DeserializeError;
      /**
       * In `invariant-violation`, the mechanical repair of the project read (`repairProject`),
       * with what the read found. Reading never writes: the app is the one that accepts the
       * repair, and the session writes the backup of the original and the repaired one on the
       * first write.
       */
      readonly repair?: RepairedLoad;
    };

/** Inconsistent project repaired on read (see `DeserializeResult`). */
export interface RepairedLoad extends RepairResult {
  readonly readOnly: boolean;
  readonly migratedFrom: number | null;
  readonly specWarnings: readonly SpecFileWarning[];
  readonly discardedUrlTemplates: readonly DiscardedUrlTemplate[];
  readonly discardedInherit: readonly DiscardedInherit[];
}

/** Attaches to `mapping.json` the content of each `specs/<id>.json`. */
function attachSpecs(
  data: ProjectFile,
  files: ReadonlyMap<string, string>,
): { project: Project; warnings: SpecFileWarning[] } {
  const warnings: SpecFileWarning[] = [];
  const specializations = data.specializations.map((ref): ProjectSpecialization => {
    const base = { id: ref.id, version: ref.version, file: ref.file };
    const warn = (problem: SpecFileWarning['problem'], errors?: readonly string[]) =>
      warnings.push({
        specId: ref.id,
        file: ref.file,
        problem,
        ...(errors ? { errors } : {}),
      });
    const text = files.get(ref.file);
    if (text === undefined) {
      warn('missing');
      return { ...base, spec: null };
    }
    const parsed = parseSpecText(text);
    if (!parsed.ok) {
      warn('invalid', parsed.errors);
      return { ...base, spec: null };
    }
    if (parsed.spec.id !== ref.id) {
      warn('id-mismatch');
      return { ...base, spec: null };
    }
    if (parsed.spec.version !== ref.version) warn('version-mismatch');
    return { ...base, spec: parsed.spec };
  });
  // The packs' icons are loaded by whoever reads the `icons/` files (the storage); the model starts them as `null`.
  const { iconPacks, ...rest } = data;
  return {
    project: {
      ...rest,
      specializations,
      ...(iconPacks === undefined
        ? {}
        : { iconPacks: iconPacks.map((pack) => ({ ...pack, icons: null })) }),
    },
    warnings,
  };
}

/**
 * Reads the text of `mapping.json`: JSON → migrations → zod schema → invariants.
 * `specs` carries the text of the specialization copies (path → text, e.g.
 * `specs/sdui.json`). A version higher than the supported one: tries to read it as the
 * current version in read-only mode.
 */
export function deserialize(
  text: string,
  registry: ReadonlyMap<number, Migration> = defaultMigrations,
  specs: ReadonlyMap<string, string> = new Map(),
  pageName: string = DEFAULT_PAGE_NAME,
): DeserializeResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: { code: 'invalid-json' } };
  }
  return deserializeParsed(raw, registry, specs, pageName);
}

/**
 * `deserialize` for already-parsed JSON (whoever read it for something else does not read it again).
 * `pageName` is the name of the page the migration to v21 (and the repair of a project without
 * pages) creates.
 */
export function deserializeParsed(
  raw: unknown,
  registry: ReadonlyMap<number, Migration> = defaultMigrations,
  specs: ReadonlyMap<string, string> = new Map(),
  pageName: string = DEFAULT_PAGE_NAME,
): DeserializeResult {
  if (!isRecord(raw)) {
    return {
      ok: false,
      error: { code: 'invalid-schema', details: 'root is not an object' },
    };
  }

  const version = raw.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: { code: 'unsupported-version', version } };
  }

  let data: Record<string, unknown> = raw;
  let migratedFrom: number | null = null;
  let discardedUrlTemplates: readonly DiscardedUrlTemplate[] = [];
  let discardedInherit: readonly DiscardedInherit[] = [];
  const readOnly = version > SCHEMA_VERSION;
  if (readOnly) {
    data = { ...raw, schemaVersion: SCHEMA_VERSION };
  } else if (version < SCHEMA_VERSION) {
    const migrated = migrate(raw, version, registry, SCHEMA_VERSION, { specs, pageName });
    if (!migrated.ok) {
      return {
        ok: false,
        error: { code: 'missing-migration', from: migrated.missingFrom },
      };
    }
    data = migrated.data;
    migratedFrom = version;
    // The discarded fields only existed in old files: a hand-edited v15 gets no warning.
    if (version <= 10) discardedUrlTemplates = discardedOnMigrationTo11(raw);
    if (version <= 12) discardedInherit = discardedOnMigrationTo13(raw);
  }

  const parsed = projectSchema.safeParse(data);
  if (!parsed.success) {
    if (readOnly) return { ok: false, error: { code: 'unsupported-version', version } };
    return {
      ok: false,
      error: { code: 'invalid-schema', details: parsed.error.message },
    };
  }
  const { project, warnings } = attachSpecs(parsed.data, specs);
  const issues = validateProject(project);
  if (issues.length > 0) {
    const repair = repairProject(project, issues, undefined, pageName);
    return {
      ok: false,
      error: { code: 'invariant-violation', issues },
      repair: {
        ...repair,
        // A repaired project that is valid is settled like a valid one (reading settles).
        project:
          repair.unrepaired.length === 0
            ? settleHierarchy(repair.project)
            : repair.project,
        readOnly,
        migratedFrom,
        specWarnings: warnings,
        discardedUrlTemplates,
        discardedInherit,
      },
    };
  }
  return {
    ok: true,
    // Reading settles the project in memory (a hand-edited `parentId` is corrected; the
    // clipped settle of every later operation assumes a settled `before`). It gives back the same
    // object when there is nothing to change, and nothing is written until an edit.
    project: settleHierarchy(project),
    readOnly,
    migratedFrom,
    specWarnings: warnings,
    discardedUrlTemplates,
    discardedInherit,
  };
}
