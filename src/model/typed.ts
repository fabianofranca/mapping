import { requireAnnotationOwner } from './arrows';
import { fail } from './errors';
import { annotationWithLinked, checkRole } from './links';
import { findById, moveItem, normalizeOptionalName, updateById } from './project';
import { annotationOf, projectIndex } from './projectIndex';
import { applyNatureChanges, type NatureOptions } from './structure';
import { sameFieldValue } from './specStyles';
import {
  DEFAULT_LABEL_TEXTS,
  isRecord,
  isRefAccepted,
  parseRefValue,
  refLabel,
  instanceLabel,
  tableRows,
  type LabelTexts,
} from './refs';
import { findTableRow, replaceSiblings, type TableShape } from './tableTree';
import {
  typeAppliesTo,
  type SpecAnnotationType,
  type SpecColumn,
  type SpecField,
  type SpecRefAccepts,
  type SpecSimpleColumn,
} from './spec';
import {
  childTypeIds,
  fieldOf,
  findSpecType,
  isAllowedOwner,
  projectLayerFor,
  typeOfAnnotation,
  type ResolvedType,
  ownerRolesOf,
} from './specLookup';
import type {
  Annotation,
  AnnotationTypeRef,
  Entry,
  JsonValue,
  Layer,
  Project,
  TableRow,
  TypedValues,
} from './types';

// Typed annotations: creation with defaults, value editing, table rows,
// links with `allowedChildren`/`requiresOwner` and conversion to a free annotation. See
// docs/SPEC-FORMAT.md and docs/ARCHITECTURE.md, "Specializations in the project and typed annotations".

import { checkSimpleValue, isEmptyFieldValue, isEmptyValue } from './fieldValues';
import {
  resolvedPlain,
  styleLinkedValue,
  styleOf,
  valuesWithStyle,
} from './styleResolve';

export {
  checkSimpleValue,
  isEmptyFieldValue,
  isEmptyValue,
  type ValueProblem,
} from './fieldValues';

/** Initial value of the field: the `default`, `[]` for `table` and `null` for the rest. */
export function defaultFieldValue(field: SpecField): JsonValue {
  if (field.type === 'table') return [];
  if (field.type === 'ref') return null;
  return field.default ?? null;
}

/** Initial values of an annotation of the type: all the fields, in the type's order. */
export function defaultValues(type: SpecAnnotationType): TypedValues {
  return Object.fromEntries(type.fields.map((f) => [f.key, defaultFieldValue(f)]));
}

/** Initial value of a cell: the column's `default`; `null` in a `ref` column and with no default. */
export function defaultColumnValue(column: SpecColumn): JsonValue {
  if (column.type === 'table') return []; // a nested table (`formatVersion` 34) starts with no rows
  return column.type === 'ref' ? null : (column.default ?? null);
}

function newRow(columns: readonly SpecColumn[], rowId: string): TableRow {
  return {
    _id: rowId,
    ...Object.fromEntries(columns.map((c) => [c.key, defaultColumnValue(c)])),
  };
}

/** Possible owners for a new annotation of the type on the marking (same marking). */
export function validTypedOwners(
  p: Project,
  markingId: string,
  type: AnnotationTypeRef,
): Annotation[] {
  return (projectIndex(p).annotationsByMarking.get(markingId) ?? []).filter((a) =>
    isAllowedOwner(p, type, a),
  );
}

export interface ChildType {
  readonly type: AnnotationTypeRef;
  readonly definition: SpecAnnotationType;
  /** Project layer where the child is created (the child type's). */
  readonly layer: Layer | null;
}

/** Types that can be linked to the annotation ("+ onClick", "+ onHold"… buttons). */
export function childTypesOf(p: Project, annotationId: string): ChildType[] {
  const owner = annotationOf(p, annotationId);
  const resolved = typeOfAnnotation(p, owner);
  if (!resolved || !owner.type) return [];
  const specId = owner.type.specId;
  const result: ChildType[] = [];
  for (const typeId of childTypeIds(resolved.spec, resolved.type.id)) {
    const child = findSpecType(p, { specId, typeId });
    if (!child) continue;
    result.push({
      type: { specId, typeId },
      definition: child.type,
      layer: projectLayerFor(p, specId, child.layer.id),
    });
  }
  return result;
}

/** Type of the typed annotation; fails if it is free or the type no longer exists. */
function requireType(p: Project, a: Annotation): ResolvedType {
  if (!a.type || !a.values) fail('not-typed', a.id);
  return (
    typeOfAnnotation(p, a) ?? fail('unknown-type', `${a.type.specId}/${a.type.typeId}`)
  );
}

export interface NewTypedAnnotationArgs {
  readonly id: string;
  readonly markingId: string;
  readonly layerId: string;
  readonly type: AnnotationTypeRef;
  readonly name?: string | null;
  /** Owner (required when the type has `requiresOwner`). */
  readonly parentAnnotationId?: string | null;
  /** Role in the owner (id of a `childRoles` of the owner's type); only with an owner. */
  readonly parentRole?: string | null;
  /**
   * Id of a style of the type (v30): the annotation is created using it: the linked fields it sets are stored empty,
   * the copied ones take its values and the rest take their defaults (decision 16).
   */
  readonly style?: string;
  /** Id of a new table row copied from the style (default: a random UUID). */
  readonly newRowId?: () => string;
}

/** The values of a new annotation: the defaults, with the style's on top when it is created using one (decision 16). */
function initialValues(
  p: Project,
  type: SpecAnnotationType,
  args: NewTypedAnnotationArgs,
): TypedValues {
  const defaults = defaultValues(type);
  if (args.style === undefined) return defaults;
  const style =
    projectIndex(p).styles.get(args.style) ?? fail('unknown-style', args.style);
  if (style.type.specId !== args.type.specId || style.type.typeId !== args.type.typeId) {
    fail('style-type-mismatch', args.style);
  }
  return valuesWithStyle(
    defaults,
    type,
    style,
    args.newRowId ?? (() => crypto.randomUUID()),
    false,
  );
}

/**
 * Creates the typed annotation with the fields' `default`s. A type that declares a component makes the marking
 * materialized: it takes once the parent the geometry gives (the creation rule, `applyNatureChanges`).
 */
export function addTypedAnnotation(
  p: Project,
  args: NewTypedAnnotationArgs,
  options?: NatureOptions,
): Project {
  return applyNatureChanges(p, withTypedAnnotation(p, args), options);
}

/**
 * The project with the typed annotation added and nothing else: no nature pass, no settle. For a throwaway
 * project that only reads values (the placement's defaults), never for one that is kept.
 */
export function withTypedAnnotation(p: Project, args: NewTypedAnnotationArgs): Project {
  if (projectIndex(p).annotations.has(args.id)) fail('duplicate-id', args.id);
  requireAnnotationOwner(p, args.markingId);
  const layer = findById(p.layers, args.layerId);
  const resolved =
    findSpecType(p, args.type) ??
    fail('unknown-type', `${args.type.specId}/${args.type.typeId}`);
  if (
    layer.spec?.specId !== args.type.specId ||
    layer.spec.layerId !== resolved.layer.id
  ) {
    fail('type-not-in-layer', args.type.typeId);
  }
  const ownerKind = projectIndex(p).arrows.has(args.markingId) ? 'arrow' : 'marking';
  if (!typeAppliesTo(resolved.type, ownerKind)) {
    fail('type-not-applicable', `${args.type.specId}/${args.type.typeId}`);
  }
  const ownerId = args.parentAnnotationId ?? null;
  if (ownerId === null) {
    if (resolved.type.requiresOwner) fail('owner-required', args.type.typeId);
  } else {
    const owner = annotationOf(p, ownerId);
    if (owner.markingId !== args.markingId || !isAllowedOwner(p, args.type, owner)) {
      fail('invalid-annotation-parent', ownerId);
    }
  }
  const role = args.parentRole ?? null;
  if (role !== null) {
    const owner = ownerId === null ? null : annotationOf(p, ownerId);
    checkRole(owner && ownerRolesOf(p, owner), role, ownerId !== null);
  }
  const annotation: Annotation = {
    id: args.id,
    markingId: args.markingId,
    layerId: args.layerId,
    name: normalizeOptionalName(args.name ?? null),
    parentAnnotationId: ownerId,
    parentRole: role,
    type: { specId: args.type.specId, typeId: args.type.typeId },
    values: initialValues(p, resolved.type, args),
    entries: [],
    ...(args.style === undefined ? {} : { style: args.style }),
  };
  return { ...p, annotations: [...p.annotations, annotation] };
}

function updateValues(
  p: Project,
  annotationId: string,
  update: (
    values: TypedValues,
    type: SpecAnnotationType,
    a: Annotation,
    resolved: ResolvedType,
  ) => TypedValues,
): Project {
  return {
    ...p,
    annotations: updateById(p.annotations, annotationId, (a) => {
      const resolved = requireType(p, a);
      return { ...a, values: update(a.values ?? {}, resolved.type, a, resolved) };
    }),
  };
}

/** Normalizes (empty text → `null`) and validates the value of a simple field. */
function checkedSimple(field: SpecSimpleColumn, value: JsonValue): JsonValue {
  if (isEmptyFieldValue(field, value)) return null;
  const problem = checkSimpleValue(field, value);
  if (problem) fail(problem, field.key);
  return value;
}

/**
 * Value of a reference (`ref` field or `ref` column cell): `null` clears; otherwise it must be an
 * existing reference, other than the annotation itself, accepted by `accepts`.
 */
function checkedRef(
  p: Project,
  annotationId: string,
  accepts: SpecRefAccepts,
  key: string,
  value: JsonValue,
): JsonValue {
  if (isEmptyValue(value)) return null;
  const ref = parseRefValue(value) ?? fail('invalid-value', key);
  if (ref.annotationId === annotationId) fail('self-ref', key);
  if (!isRefAccepted(p, annotationId, accepts, ref)) fail('ref-not-accepted', key);
  return { ...ref };
}

/**
 * Sets the value of a simple or `ref` field (`null` clears). `table` uses the row operations.
 * The reference must exist and be accepted by the field. A key that is not a field of the type
 * fails with `unknown-field`.
 */
export function setFieldValue(
  p: Project,
  annotationId: string,
  key: string,
  value: JsonValue,
): Project {
  return setFieldValues(p, annotationId, { [key]: value });
}

/** Already validated value of a simple or `ref` field of the type (`table` and an unknown key fail). */
function fieldValueOf(
  p: Project,
  type: SpecAnnotationType,
  annotationId: string,
  key: string,
  value: JsonValue,
): JsonValue {
  const field = fieldOf(type, key) ?? fail('unknown-field', key);
  if (field.type === 'table') fail('invalid-value', key);
  return field.type === 'ref'
    ? checkedRef(p, annotationId, field.accepts, key, value)
    : checkedSimple(field, value);
}

/**
 * A linked field edited to the very value its style gives is stored empty, which keeps the link (decision 18);
 * any other value is stored as it is.
 */
function followStyle(
  p: Project,
  a: Annotation,
  type: SpecAnnotationType,
  key: string,
  value: JsonValue,
): JsonValue {
  const style = styleOf(p, a);
  const field = fieldOf(type, key);
  if (style === undefined || !field) return value;
  const given = styleLinkedValue(style, field);
  return given !== undefined && sameFieldValue(field, given, value) ? null : value;
}

/**
 * Sets several fields at once (a single project update, one undo entry), with the same rules as
 * `setFieldValue` for each value. If any fails, nothing is written.
 */
export function setFieldValues(
  p: Project,
  annotationId: string,
  values: Readonly<Record<string, JsonValue>>,
): Project {
  return updateValues(p, annotationId, (current, type, a) => {
    const next: Record<string, JsonValue> = { ...current };
    for (const [key, value] of Object.entries(values)) {
      next[key] = followStyle(p, a, type, key, fieldValueOf(p, type, a.id, key, value));
    }
    return next;
  });
}

function tableField(type: SpecAnnotationType, key: string) {
  const field = fieldOf(type, key) ?? fail('unknown-field', key);
  if (field.type !== 'table') fail('invalid-value', key);
  return field;
}

/** Items of the table value (keeps invalid items, so as not to lose data). */
function rawRows(values: TypedValues, key: string): readonly JsonValue[] {
  const value = values[key];
  return Array.isArray(value) ? value : [];
}

/** The sub-table a new row goes to: the row `rowId` of the field's tree and its `table` column `column`. */
export interface RowParent {
  readonly rowId: string;
  readonly column: string;
}

/**
 * Adds a row (with the columns' `default`s) at the end of the table: the field's own, or, with a `parent`, the
 * `table` column of that row, at any level (`formatVersion` 34). The `_id` is unique in the whole tree of the field.
 */
export function addTableRow(
  p: Project,
  annotationId: string,
  key: string,
  rowId: string,
  parent?: RowParent,
): Project {
  return updateValues(p, annotationId, (values, type) => {
    const field = tableField(type, key);
    const rows = rawRows(values, key);
    if (findTableRow(rows, field, rowId)) fail('duplicate-id', rowId);
    if (parent === undefined) {
      return { ...values, [key]: [...rows, newRow(field.columns, rowId)] };
    }
    const holder =
      findTableRow(rows, field, parent.rowId) ?? fail('not-found', parent.rowId);
    const column =
      holder.table?.columns.find((c) => c.key === parent.column) ??
      fail('unknown-field', parent.column);
    if (column.type !== 'table') fail('invalid-value', parent.column);
    const grown = replaceSiblings(rows, field, parent.rowId, (siblings, at) =>
      siblings.map((r, i) =>
        i === at && isRecord(r)
          ? {
              ...r,
              [column.key]: [...rawCell(r[column.key]), newRow(column.columns, rowId)],
            }
          : r,
      ),
    );
    return { ...values, [key]: grown ?? fail('not-found', parent.rowId) };
  });
}

/** Items of a nested table's cell (an absent or invalid cell has none). */
function rawCell(value: JsonValue | undefined): readonly JsonValue[] {
  return Array.isArray(value) ? value : [];
}

/** Sets a cell of the row `rowId` (`null` clears). */
export function setTableCell(
  p: Project,
  annotationId: string,
  key: string,
  rowId: string,
  column: string,
  value: JsonValue,
): Project {
  return setTableCells(p, annotationId, key, rowId, { [column]: value });
}

/**
 * Sets several cells of the row `rowId`, at any level of the field's tree, at once (a single project update), with the
 * same rules as `setTableCell` for each value, checked against the columns of the row's own table. If any fails,
 * nothing is written. A nested `table` cell is not set here: its rows go through the row operations.
 */
export function setTableCells(
  p: Project,
  annotationId: string,
  key: string,
  rowId: string,
  cells: Readonly<Record<string, JsonValue>>,
): Project {
  return updateValues(p, annotationId, (values, type, a) => {
    const field = tableField(type, key);
    const rows = rawRows(values, key);
    const table: TableShape =
      findTableRow(rows, field, rowId)?.table ?? fail('not-found', rowId);
    const checked: Record<string, JsonValue> = {};
    for (const [column, value] of Object.entries(cells)) {
      const col =
        table.columns.find((c) => c.key === column) ?? fail('unknown-field', column);
      if (col.type === 'table') fail('invalid-value', column);
      checked[column] =
        col.type === 'ref'
          ? checkedRef(p, a.id, col.accepts, column, value)
          : checkedSimple(col, value);
    }
    const next = replaceSiblings(rows, field, rowId, (siblings, at) =>
      siblings.map((r, i) => (i === at && isRecord(r) ? { ...r, ...checked } : r)),
    );
    return { ...values, [key]: next ?? fail('not-found', rowId) };
  });
}

/** Removes the row `rowId`, at any level of the field's tree, with its sub-rows. */
export function removeTableRow(
  p: Project,
  annotationId: string,
  key: string,
  rowId: string,
): Project {
  return updateValues(p, annotationId, (values, type) => {
    const field = tableField(type, key);
    const next = replaceSiblings(rawRows(values, key), field, rowId, (siblings, at) =>
      siblings.filter((_, i) => i !== at),
    );
    return { ...values, [key]: next ?? fail('not-found', rowId) };
  });
}

/** Reorders the row `rowId` to the position `toIndex` of its own table (a row never changes table). */
export function moveTableRow(
  p: Project,
  annotationId: string,
  key: string,
  rowId: string,
  toIndex: number,
): Project {
  return updateValues(p, annotationId, (values, type) => {
    const field = tableField(type, key);
    const next = replaceSiblings(rawRows(values, key), field, rowId, (siblings, at) =>
      moveItem(siblings, at, toIndex),
    );
    return { ...values, [key]: next ?? fail('not-found', rowId) };
  });
}

// ---------------------------------------------------------------------------
// Conversion to a free annotation

export interface ConvertOptions extends NatureOptions {
  readonly newId?: () => string;
  readonly texts?: LabelTexts;
}

export function valueText(value: JsonValue): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  // A `multiple` person field stores a list of emails: read as `a@x.org, b@x.org`, not as JSON.
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) {
    return value.join(', ');
  }
  return JSON.stringify(value);
}

/**
 * The pairs of a table's rows: `prefix[1].column` per filled cell, a nested table's rows under their own row
 * (`variations[1].options[2].value`). `table` is `null` when the type is unknown: the cells are then read as they come.
 */
function tablePairs(
  p: Project,
  prefix: string,
  value: JsonValue,
  table: TableShape | null,
  texts: LabelTexts,
): { key: string; value: string }[] {
  const pairs: { key: string; value: string }[] = [];
  tableRows(value).forEach((row, i) => {
    const keys =
      table?.columns.map((c) => c.key) ?? Object.keys(row).filter((k) => k !== '_id');
    for (const col of keys) {
      const cell = row[col];
      if (cell === undefined || isEmptyValue(cell)) continue;
      const column = table?.columns.find((c) => c.key === col);
      pairs.push(
        ...cellPairs(
          p,
          `${prefix}[${i + 1}].${col}`,
          cell,
          column,
          table === null,
          texts,
        ),
      );
    }
  });
  return pairs;
}

/** The pair of a filled cell (or the pairs of a nested table's rows); `unknown` when the type's columns are gone. */
function cellPairs(
  p: Project,
  at: string,
  cell: JsonValue,
  column: SpecColumn | undefined,
  unknown: boolean,
  texts: LabelTexts,
): { key: string; value: string }[] {
  if (Array.isArray(cell) && (column?.type === 'table' || unknown)) {
    return tablePairs(p, at, cell, column?.type === 'table' ? column : null, texts);
  }
  return [{ key: at, value: cellText(p, cell, column?.type === 'ref', unknown, texts) }];
}

/** Text of a simple or `ref` cell: `→ User.name` in a `ref` column (or, with no type, in the reference format), like the field. */
function cellText(
  p: Project,
  cell: JsonValue,
  isRef: boolean,
  unknown: boolean,
  texts: LabelTexts,
): string {
  const ref = isRef || unknown ? parseRefValue(cell) : null;
  if (ref) return `→ ${refLabel(p, ref, texts)}`;
  return isRef ? `→ ${texts.broken}` : valueText(cell);
}

/**
 * Pairs equivalent to the typed annotation's values (docs/ARCHITECTURE.md, "Specializations in the
 * project and typed annotations"): in field order; `number` and `date` as text; empties omitted;
 * `table` flattened as `parameters[1].name`; `ref` as `→ User.name`. Keys outside the type come last.
 */
export function typedValuesToPairs(
  p: Project,
  a: Annotation,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
): { key: string; value: string }[] {
  const values = a.values ?? {};
  const type = typeOfAnnotation(p, a)?.type;
  const fields = new Map<string, SpecField>(type?.fields.map((f) => [f.key, f]) ?? []);
  const keys = [
    ...(type?.fields.map((f) => f.key) ?? []),
    ...Object.keys(values).filter((k) => !fields.has(k)),
  ];
  const pairs: { key: string; value: string }[] = [];
  for (const key of keys) {
    const value = values[key];
    const field = fields.get(key);
    if (
      value === undefined ||
      (field ? isEmptyFieldValue(field, value) : isEmptyValue(value))
    ) {
      continue;
    }
    const ref = field?.type === 'ref' || !field ? parseRefValue(value) : null;
    if (ref || field?.type === 'ref') {
      pairs.push({ key, value: `→ ${ref ? refLabel(p, ref, texts) : texts.broken}` });
    } else if (Array.isArray(value) && field?.type !== 'person') {
      pairs.push(
        ...tablePairs(p, key, value, field?.type === 'table' ? field : null, texts),
      );
    } else {
      pairs.push({ key, value: valueText(value) });
    }
  }
  return pairs;
}

/**
 * Free version of the typed annotation: pairs from the values, empty `name`
 * filled with the instance label or the type name; link kept.
 */
export function freeVersionOf(
  p: Project,
  a: Annotation,
  options: ConvertOptions = {},
): Annotation {
  if (!a.type) return a;
  const newId = options.newId ?? (() => crypto.randomUUID());
  // The pairs say what the annotation meant, so a value that came from its style is written too (v30).
  const type = typeOfAnnotation(p, a)?.type;
  const meant =
    a.style !== undefined && type !== undefined
      ? { ...a, values: { ...a.values, ...resolvedPlain(p, a, type) } }
      : a;
  const entries: Entry[] = typedValuesToPairs(p, meant, options.texts).map((pair) => ({
    id: newId(),
    ...pair,
  }));
  const { style: _style, ...rest } = a;
  void _style;
  return {
    ...rest,
    name: a.name ?? instanceLabel(p, a) ?? typeOfAnnotation(p, a)?.type.name ?? null,
    type: null,
    values: null,
    entries,
  };
}

/** Converts the typed annotation to a free one (e.g. type removed in an update). */
export function convertAnnotationToFree(
  p: Project,
  annotationId: string,
  options: ConvertOptions = {},
): Project {
  const a = annotationOf(p, annotationId);
  if (!a.type) fail('not-typed', annotationId);
  const converted = freeVersionOf(p, a, options);
  return applyNatureChanges(
    p,
    {
      ...p,
      annotations: p.annotations.map((x) => (x.id === annotationId ? converted : x)),
    },
    options,
  );
}

/** Ids of the specialization's typed annotations plus those linked to them. */
export function annotationsOfSpec(p: Project, specId: string): Set<string> {
  const ids = new Set<string>();
  const layerIds = new Set(
    p.layers.filter((l) => l.spec?.specId === specId).map((l) => l.id),
  );
  for (const a of p.annotations) {
    if (a.type?.specId !== specId && !layerIds.has(a.layerId)) continue;
    if (ids.has(a.id)) continue; // already came in another one's subtree

    for (const id of annotationWithLinked(p, a.id)) ids.add(id);
  }
  return ids;
}
