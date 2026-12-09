import { meaningValues } from './annotationValues';
import { memoByProject, projectIndex, typeKey } from './projectIndex';
import {
  SPEC_NOTICE_KINDS,
  type SpecAnnotationType,
  type SpecColumn,
  type SpecField,
  type SpecNotice,
  type SpecNoticeKind,
} from './spec';
import { isEmptyValue } from './typed';
import type { Annotation, JsonValue, Project } from './types';

// Specialization notices (`formatVersion` 10, stage #486): `removed`, `deprecated`,
// `diverges` and `pending` on a type, field or `table` column. They only inform: they do not
// generate a pending item (`issues.ts`). Fixed severity: removed > deprecated = diverges > pending.
// Pure and with no browser APIs (reused by the MCP server).

/** Notice kinds in display order (from highest to lowest severity; tie: deprecated first). */
export const NOTICE_KINDS: readonly SpecNoticeKind[] = SPEC_NOTICE_KINDS;

/** Position of the notice kind in the display order. */
function displayOrder(kind: SpecNoticeKind): number {
  return NOTICE_KINDS.indexOf(kind);
}

/** Notice comparator: display order of the kinds (tie: file order, since the sort is stable). */
export function compareNotices(a: SpecNotice, b: SpecNotice): number {
  return displayOrder(a.kind) - displayOrder(b.kind);
}

/** Notices in display order; within the same kind, file order. Does not change the list. */
export function sortNotices(notices: readonly SpecNotice[]): SpecNotice[] {
  return [...notices].sort(compareNotices);
}

/** The type's notices, then the fields' and then the columns', in file order. */
export function typeNotices(type: SpecAnnotationType): SpecNotice[] {
  return placedTypeNotices(type).map((p) => p.notice);
}

/**
 * The highest-severity notice among the type's own (the badge of the list, the Palette and the
 * type picker); the notices of the fields and columns stay on their row of the Catalog page.
 * `null` if the type has none. Tie (including `deprecated` and `diverges`): the one that comes
 * first in the display order and, within the same kind, the first in the file.
 */
export function highestNotice(type: SpecAnnotationType): SpecNotice | null {
  return sortNotices(type.notices ?? [])[0] ?? null;
}

export type NoticeScope = 'type' | 'field' | 'column';

/** A specialization notice and the project annotations it affects. */
export interface NoticeUsage {
  readonly specId: string;
  readonly layerId: string;
  readonly typeId: string;
  readonly scope: NoticeScope;
  /** Key of the field (scope `field`) or of the table (scope `column`); inside objects, the dotted path (`variant.form.name`). */
  readonly key?: string;
  /** Key of the column (scope `column`); a column of a nested table or an object column is the dotted path (`options.value`, `price.amount`). */
  readonly column?: string;
  readonly notice: SpecNotice;
  /** Ids of the affected annotations, in project order; empty if none uses the notice. */
  readonly annotationIds: readonly string[];
}

/** Typed annotations of each type, by `typeKey`, in project order. */
function annotationsByType(p: Project): Map<string, Annotation[]> {
  const map = new Map<string, Annotation[]>();
  for (const a of p.annotations) {
    if (!a.type || !a.values) continue;
    const key = typeKey(a.type.specId, a.type.typeId);
    const list = map.get(key);
    if (list) list.push(a);
    else map.set(key, [a]);
  }
  return map;
}

/** An annotation with the values it means (its style read), for the notices to look at. */
interface Meant {
  readonly id: string;
  readonly values: Readonly<Record<string, JsonValue>>;
}

function hasValue(a: Meant, key: string): boolean {
  return hasPathValue(a.values, key.split('.'));
}

/**
 * An empty field (`isEmptyValue`) or an object whose inner values are all blank (the defaults of an `object` field:
 * `{ kind: null, form: { name: '' } }`), an inner table with no rows included: such an object is no value to a notice.
 */
function isBlank(value: JsonValue | undefined): boolean {
  if (isEmptyValue(value)) return true;
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return false;
  const inner = Object.values(value);
  return inner.every((v) => (Array.isArray(v) ? v.length === 0 : isBlank(v)));
}

/**
 * Whether the value holds something at the path: a list of rows (a table) is walked row by row, an object by
 * key, so a path goes through tables and objects alike (`options.value`, `variant.form.name`, `price.amount`).
 */
function hasPathValue(value: unknown, path: readonly string[]): boolean {
  const [first, ...rest] = path;
  if (first === undefined) return !isBlank(value as JsonValue | undefined);
  if (Array.isArray(value)) return value.some((row) => hasPathValue(row, path));
  if (typeof value !== 'object' || value === null) return false;
  return hasPathValue((value as Readonly<Record<string, unknown>>)[first], rest);
}

/** Whether the annotation holds a non-empty value at `key` (a dotted path through objects) then `column`. */
function hasColumnValue(a: Meant, key: string, column: string): boolean {
  return hasPathValue(a.values, [...key.split('.'), ...column.split('.')]);
}

function ids(list: readonly Meant[], keep: (a: Meant) => boolean): string[] {
  return list.filter(keep).map((a) => a.id);
}

interface TypeContext {
  readonly specId: string;
  readonly layerId: string;
  readonly type: SpecAnnotationType;
  readonly annotations: readonly Meant[];
}

/** A notice of the type with where it sits: the type, a field (`key`) or a `table` column. */
export interface PlacedNotice {
  readonly scope: NoticeScope;
  /** Key of the field (scope `field`) or of the table (scope `column`). */
  readonly key?: string;
  /** Key of the column (scope `column`). */
  readonly column?: string;
  readonly notice: SpecNotice;
}

/**
 * Each notice of the type with its place, in the order of `typeNotices`: the type's, then the
 * fields' and then the columns' (within each group, file order).
 */
export function placedTypeNotices(type: SpecAnnotationType): PlacedNotice[] {
  const own = (type.notices ?? []).map((notice): PlacedNotice => ({
    scope: 'type',
    notice,
  }));
  const fields: PlacedNotice[] = [];
  const columns: PlacedNotice[] = [];
  for (const field of type.fields) placeFieldNotices(field, '', fields, columns);
  return [...own, ...fields, ...columns];
}

/**
 * The notices of a top-level field and, depth first, of the inner fields of an object (`formatVersion` 35; scope
 * `field`, `key` the dotted path) and of the columns of a table inside it (scope `column`).
 */
function placeFieldNotices(
  field: SpecField,
  prefix: string,
  fields: PlacedNotice[],
  columns: PlacedNotice[],
): void {
  const key = prefix === '' ? field.key : `${prefix}.${field.key}`;
  for (const notice of field.notices ?? []) fields.push({ scope: 'field', key, notice });
  if (field.type === 'table') placeColumnNotices(field.columns, key, '', columns);
  if (field.type === 'object') {
    for (const inner of field.fields) placeFieldNotices(inner, key, fields, columns);
  }
}

/**
 * The notices of a table's columns and, depth first, of its nested tables' (`formatVersion` 34) and object
 * columns' inner fields (`formatVersion` 35); `column` is the dotted path.
 */
function placeColumnNotices(
  columns: readonly SpecColumn[],
  key: string,
  prefix: string,
  out: PlacedNotice[],
): void {
  for (const column of columns) {
    const path = prefix === '' ? column.key : `${prefix}.${column.key}`;
    for (const notice of column.notices ?? [])
      out.push({ scope: 'column', key, column: path, notice });
    if (column.type === 'table') placeColumnNotices(column.columns, key, path, out);
    if (column.type === 'object') placeColumnNotices(column.fields, key, path, out);
  }
}

/** Ids of the annotations the notice affects, by scope (see `noticeUsage`). */
function affected(placed: PlacedNotice, annotations: readonly Meant[]): string[] {
  const { scope, key, column } = placed;
  if (scope === 'type') return ids(annotations, () => true);
  if (scope === 'field') return ids(annotations, (a) => hasValue(a, key ?? ''));
  return ids(annotations, (a) => hasColumnValue(a, key ?? '', column ?? ''));
}

function typeUsages(ctx: TypeContext): NoticeUsage[] {
  const { specId, layerId, type, annotations } = ctx;
  return placedTypeNotices(type).map((placed): NoticeUsage => ({
    specId,
    layerId,
    typeId: type.id,
    ...placed,
    annotationIds: affected(placed, annotations),
  }));
}

/**
 * Each notice of the specializations loaded in the project, with the annotations it affects, in
 * file order (specialization, layer, type; within each type: notices of the type, of the fields
 * and of the columns). A type notice affects every annotation of the type; a field notice, the
 * annotation with a non-empty value in it; a column notice, the annotation with a non-empty
 * value in it in some row of the table. Free annotations and those of another type are left
 * out. Notices that no annotation uses come with an empty list (whoever displays filters).
 * Memoized by project version.
 */
export const noticeUsage: (p: Project) => readonly NoticeUsage[] = memoByProject((p) => {
  const byType = annotationsByType(p);
  const out: NoticeUsage[] = [];
  for (const { id: specId, spec } of projectIndex(p).specializations.values()) {
    if (!spec) continue;
    for (const layer of spec.layers) {
      for (const type of layer.annotationTypes) {
        const annotations = (byType.get(typeKey(specId, type.id)) ?? []).map(
          (a): Meant => ({ id: a.id, values: meaningValues(p, a) ?? {} }),
        );
        out.push(...typeUsages({ specId, layerId: layer.id, type, annotations }));
      }
    }
  }
  return out;
});
