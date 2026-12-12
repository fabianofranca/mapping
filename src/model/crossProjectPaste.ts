import { fail, type ModelErrorCode } from './errors';
import { isRecord } from './isRecord';
import { addLayer } from './layers';
import { projectIndex, typeKey } from './projectIndex';
import { parseRefValue } from './refs';
import type { SpecAnnotationType, SpecColumn } from './spec';
import { findSpecType, getSpec } from './specLookup';
import type { CopyIconPack, CopySnapshot, CopySpecRef } from './copySnapshot';
import type {
  Annotation,
  Layer,
  JsonValue,
  Project,
  RefValue,
  Style,
  TypedValues,
} from './types';

// Paste into another project (stage #3869, decisions 4 to 8): what the copy uses, what the target must have, and the
// maps from the copy's layers, styles and references to the target's. Pure: no browser API, no file.

// ---------------------------------------------------------------------------------------
// Walking typed values

/** Called for each `ref` or `icon` value the type's fields reach; returns the value to keep. */
type Leaf = (field: SpecColumn, value: JsonValue) => JsonValue;

interface Walk {
  readonly leaf: Leaf;
  /** Applied to a value whose key no field of the type declares (a type that changed between versions). */
  readonly loose?: (value: JsonValue) => JsonValue;
}

function walkValue(field: SpecColumn, value: JsonValue, walk: Walk): JsonValue {
  if (field.type === 'icon' || field.type === 'ref') return walk.leaf(field, value);
  if (field.type === 'table' && Array.isArray(value)) {
    return value.map((row) =>
      isRecord(row) ? walkRecord(field.columns, row, walk) : row,
    );
  }
  if (field.type === 'object' && isRecord(value)) {
    return walkRecord(field.fields, value, walk);
  }
  return value;
}

function walkRecord(
  fields: readonly SpecColumn[],
  record: { readonly [key: string]: JsonValue },
  walk: Walk,
): { [key: string]: JsonValue } {
  const entries = Object.entries(record).map(([key, value]) => {
    const field = fields.find((f) => f.key === key);
    if (field) return [key, walkValue(field, value, walk)] as const;
    return [key, walk.loose ? walk.loose(value) : value] as const;
  });
  return Object.fromEntries(entries);
}

// ---------------------------------------------------------------------------------------
// What the copy uses (decision 4)

/** The `<pack>:` prefix of an icon value of a project pack; `null` for a library icon name or anything else. */
function packOf(value: JsonValue): string | null {
  if (typeof value !== 'string') return null;
  const at = value.indexOf(':');
  return at > 0 ? value.slice(0, at) : null;
}

/** The specializations the copy's typed annotations, spec layers and styles use, as the source project holds them. */
export function specsUsed(
  p: Project,
  annotations: readonly Annotation[],
  layers: readonly Layer[],
  styles: readonly Style[],
): CopySpecRef[] {
  const used = new Set<string>([
    ...annotations.flatMap((a) => (a.type === null ? [] : [a.type.specId])),
    ...layers.flatMap((l) => (l.spec === null ? [] : [l.spec.specId])),
    ...styles.map((s) => s.type.specId),
  ]);
  return p.specializations
    .filter((s) => used.has(s.id))
    .map((s) => ({ id: s.id, name: s.spec?.name ?? s.id, version: s.version }));
}

/** The project icon packs that an `icon` value of the annotations or styles cites as `<pack>:<name>`. */
export function iconPacksUsed(
  p: Project,
  annotations: readonly Annotation[],
  styles: readonly Style[],
): CopyIconPack[] {
  const cited = new Set<string>();
  const leaf: Leaf = (field, value) => {
    const pack = field.type === 'icon' ? packOf(value) : null;
    if (pack !== null) cited.add(pack);
    return value;
  };
  const scan = (type: Parameters<typeof findSpecType>[1], values: TypedValues | null) => {
    const found = findSpecType(p, type);
    if (found !== null && values !== null)
      walkRecord(found.type.fields, values, { leaf });
  };
  for (const a of annotations) if (a.type !== null) scan(a.type, a.values);
  for (const s of styles) scan(s.type, s.values);
  return (p.iconPacks ?? [])
    .filter((pack) => cited.has(pack.id))
    .map((pack) => ({ id: pack.id, name: pack.name }));
}

// ---------------------------------------------------------------------------------------
// What the target must have (decision 5)

/** The first thing the target lacks, with the names the toast needs. */
export type CrossProjectNeed =
  | { readonly code: 'spec-missing'; readonly spec: string }
  | { readonly code: 'type-missing'; readonly spec: string; readonly item: string }
  | { readonly code: 'icon-pack-missing'; readonly pack: string }
  | { readonly code: 'style-missing'; readonly style: string; readonly type: string };

const same = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The target's project layer of a specialization layer, or `null`. */
function specLayerIn(p: Project, specId: string, layerId: string): Layer | null {
  if (!projectIndex(p).specLayers.has(typeKey(specId, layerId))) return null;
  return (
    p.layers.find((l) => l.spec?.specId === specId && l.spec.layerId === layerId) ?? null
  );
}

/** The style a copied style becomes in the target (decision 7): same id and type, else same type and name. */
export function matchedStyle(p: Project, style: Style): Style | null {
  const byId = projectIndex(p).styles.get(style.id);
  const sameType = (s: Style): boolean =>
    s.type.specId === style.type.specId && s.type.typeId === style.type.typeId;
  if (byId !== undefined && sameType(byId)) return byId;
  return (p.styles ?? []).find((s) => sameType(s) && same(s.name, style.name)) ?? null;
}

const specName = (snapshot: CopySnapshot, specId: string): string =>
  snapshot.specs.find((s) => s.id === specId)?.name ?? specId;

/** The specialization ids the copy uses: the snapshot's list, then any other its annotations, layers and styles name. */
function specIdsOf(snapshot: CopySnapshot): string[] {
  return [
    ...new Set([
      ...snapshot.specs.map((s) => s.id),
      ...snapshot.annotations.flatMap((a) => (a.type === null ? [] : [a.type.specId])),
      ...snapshot.layers.flatMap((l) => (l.spec === null ? [] : [l.spec.specId])),
      ...snapshot.styles.map((s) => s.type.specId),
    ]),
  ];
}

function missingSpec(p: Project, snapshot: CopySnapshot): CrossProjectNeed | null {
  const id = specIdsOf(snapshot).find((specId) => getSpec(p, specId) === null);
  return id === undefined ? null : { code: 'spec-missing', spec: specName(snapshot, id) };
}

function missingType(p: Project, snapshot: CopySnapshot): CrossProjectNeed | null {
  for (const a of snapshot.annotations) {
    if (a.type === null || findSpecType(p, a.type) !== null) continue;
    return {
      code: 'type-missing',
      spec: specName(snapshot, a.type.specId),
      item: a.type.typeId,
    };
  }
  for (const l of snapshot.layers) {
    if (l.spec === null || specLayerIn(p, l.spec.specId, l.spec.layerId) !== null)
      continue;
    return {
      code: 'type-missing',
      spec: specName(snapshot, l.spec.specId),
      item: l.name,
    };
  }
  return null;
}

function missingPack(p: Project, snapshot: CopySnapshot): CrossProjectNeed | null {
  const have = new Set((p.iconPacks ?? []).map((pack) => pack.id));
  const pack = snapshot.iconPacks.find((c) => !have.has(c.id));
  return pack === undefined ? null : { code: 'icon-pack-missing', pack: pack.name };
}

function missingStyle(p: Project, snapshot: CopySnapshot): CrossProjectNeed | null {
  const used = new Set(snapshot.annotations.flatMap((a) => (a.style ? [a.style] : [])));
  for (const style of snapshot.styles) {
    if (!used.has(style.id) || matchedStyle(p, style) !== null) continue;
    const type = findSpecType(p, style.type)?.type.name ?? style.type.typeId;
    return { code: 'style-missing', style: style.name, type };
  }
  return null;
}

/**
 * What the target project lacks to take the copy, or `null` (decision 5). The first missing item, in this order: a
 * specialization, a type (then a spec layer) of the target's version, an icon pack, a type style. Nothing is applied,
 * created or changed here: the person does it, then pastes again.
 */
export function crossProjectNeeds(
  p: Project,
  snapshot: CopySnapshot,
): CrossProjectNeed | null {
  return (
    missingSpec(p, snapshot) ??
    missingType(p, snapshot) ??
    missingPack(p, snapshot) ??
    missingStyle(p, snapshot)
  );
}

/** Refuses the paste for `need`, with the need as the error's data. */
export function failNeed(need: CrossProjectNeed): never {
  const { code, ...data } = need;
  return fail(code as ModelErrorCode, undefined, data);
}

// ---------------------------------------------------------------------------------------
// Layers (decision 6) and styles (decision 7)

/** The target with the copy's missing free layers created, and where each copied layer lands. */
export interface MappedLayers {
  readonly project: Project;
  /** Copied layer id → the target's layer id. */
  readonly map: ReadonlyMap<string, string>;
}

function freeLayerFor(p: Project, layer: Layer): Layer | null {
  const free = p.layers.filter((l) => l.spec === null);
  return (
    free.find((l) => l.id === layer.id) ??
    free.find((l) => same(l.name, layer.name)) ??
    null
  );
}

/**
 * A spec layer maps to the target's layer of the same `spec`. A free layer maps to the target's free layer with its
 * id, else the first with its name (ignoring case and the spaces at the ends), else a new one with its name and color:
 * its id when no layer of the target has it, otherwise a new one.
 */
export function mappedLayers(
  p: Project,
  snapshot: CopySnapshot,
  newId: () => string,
): MappedLayers {
  let next = p;
  const map = new Map<string, string>();
  for (const layer of snapshot.layers) {
    const found =
      layer.spec === null
        ? freeLayerFor(next, layer)
        : specLayerIn(next, layer.spec.specId, layer.spec.layerId);
    if (found !== null) {
      map.set(layer.id, found.id);
      continue;
    }
    if (layer.spec !== null) fail('type-missing', layer.name);
    const id = next.layers.some((l) => l.id === layer.id) ? newId() : layer.id;
    next = addLayer(next, { id, name: layer.name, color: layer.color });
    map.set(layer.id, id);
  }
  return { project: next, map };
}

/** Copied style id → the target's style id (decision 7); a style with no match is left out (`style-missing`). */
export function mappedStyles(
  p: Project,
  snapshot: CopySnapshot,
): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const style of snapshot.styles) {
    const found = matchedStyle(p, style);
    if (found !== null) map.set(style.id, found.id);
  }
  return map;
}

// ---------------------------------------------------------------------------------------
// References (decision 8)

/** The old-to-new ids of the copy: annotations by id, entries and rows by `pairKey(annotation, item)` (old ids). */
export interface CopyMaps {
  readonly annotations: ReadonlyMap<string, string>;
  readonly entries: ReadonlyMap<string, string>;
  readonly rows: ReadonlyMap<string, string>;
}

/** The key of an entry or a row in `CopyMaps`: it lives in one annotation. */
export const pairKey = (annotationId: string, itemId: string): string =>
  `${annotationId}\u0000${itemId}`;

/** A reference inside the copy points to the copy. */
function copiedRef(ref: RefValue, to: string, maps: CopyMaps): JsonValue {
  if ('entryId' in ref) {
    const entry = maps.entries.get(pairKey(ref.annotationId, ref.entryId));
    return entry === undefined ? null : { annotationId: to, entryId: entry };
  }
  if ('rowId' in ref) {
    const row = maps.rows.get(pairKey(ref.annotationId, ref.rowId));
    return row === undefined ? null : { annotationId: to, key: ref.key, rowId: row };
  }
  return 'key' in ref ? { annotationId: to, key: ref.key } : { annotationId: to };
}

/**
 * Where a reference points after the paste: to the copy when it pointed inside the copy; kept when it points outside
 * and the target has the annotation (a copy of the same project); otherwise cleared (`null`).
 */
function remappedRef(p: Project, value: JsonValue, maps: CopyMaps): JsonValue {
  const ref = parseRefValue(value);
  if (ref === null) return value;
  const to = maps.annotations.get(ref.annotationId);
  if (to !== undefined) return copiedRef(ref, to, maps);
  return projectIndex(p).annotations.has(ref.annotationId) ? value : null;
}

/** Any value in the reference shape, wherever it is (a field the target's type does not declare). */
function looseRemap(p: Project, value: JsonValue, maps: CopyMaps): JsonValue {
  if (parseRefValue(value) !== null) return remappedRef(p, value, maps);
  if (Array.isArray(value)) return value.map((v) => looseRemap(p, v, maps));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, looseRemap(p, v, maps)]),
  );
}

/**
 * The values of a copied annotation with its references remapped (decision 8): `ref` fields, `table` cells and
 * nested `object` values. `type` is the annotation's type in the target (`null` when it has none: every reference
 * shape counts). The target `p` decides which outside references survive.
 */
export function remappedValues(
  p: Project,
  type: SpecAnnotationType | null,
  values: TypedValues,
  maps: CopyMaps,
): TypedValues {
  const leaf: Leaf = (field, value) =>
    field.type === 'ref' ? remappedRef(p, value, maps) : value;
  return walkRecord(type?.fields ?? [], values, {
    leaf,
    loose: (value) => looseRemap(p, value, maps),
  });
}
