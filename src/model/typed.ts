import { requireAnnotationOwner } from './arrows';
import { fail, ModelError } from './errors';
import { annotationWithLinked, checkRole } from './links';
import { findById, moveItem, normalizeOptionalName, updateById } from './project';
import { annotationOf, projectIndex } from './projectIndex';
import { applyNatureChanges, type NatureOptions } from './structure';
import { sameFieldValue } from './specStyles';
import { conditionHolds } from './specFieldDisplay';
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
import { columnAtPath, getIn, pathText, setIn, toPath } from './objectPath';
import {
  findTableRow,
  replaceSiblings,
  visitTableTree,
  type TableShape,
} from './tableTree';
import {
  typeAppliesTo,
  type SpecAnnotationType,
  type SpecColumn,
  type SpecField,
  type SpecObjectField,
  type SpecRefAccepts,
  type SpecSimpleColumn,
  type SpecTableColumn,
} from './spec';
import {
  childTypeIds,
  fieldOf,
  findSpecType,
  isAllowedOwner,
  projectLayerFor,
  typeOfAnnotation,
  unknownFieldAmong,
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

import { checkSimpleValue, isEmptyValue } from './fieldValues';
import { iconValueHint, iconValueMessage } from './iconValueHint';
import { tagSetText } from './tags';
import {
  isEmptyStored,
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

/**
 * Initial value of a field or column: the `default`, `[]` for `table`, an object built from the inner defaults for
 * `object` (`{}` when none has one, a nested table with no rows) and `null` for the rest.
 */
function initialValue(field: SpecColumn): JsonValue {
  if (field.type === 'table') return []; // a nested table (`formatVersion` 34) starts with no rows
  if (field.type === 'object') {
    return Object.fromEntries(field.fields.map((f) => [f.key, initialValue(f)]));
  }
  return field.type === 'ref' ? null : (field.default ?? null);
}

/** Initial value of the field: the `default`, `[]` for `table`, the inner defaults for `object` and `null` for the rest. */
export function defaultFieldValue(field: SpecField): JsonValue {
  return initialValue(field);
}

/** Initial values of an annotation of the type: all the fields, in the type's order. */
export function defaultValues(type: SpecAnnotationType): TypedValues {
  return Object.fromEntries(type.fields.map((f) => [f.key, defaultFieldValue(f)]));
}

/** Initial value of a cell: the column's `default`; `null` in a `ref` column and with no default. */
export function defaultColumnValue(column: SpecColumn): JsonValue {
  return initialValue(column);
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
  return { ...p, annotations: [...p.annotations, typedAnnotation(p, args)] };
}

/**
 * The new typed annotation with its checks (layer, type, owner, role) and no id or marking check: the part of
 * `withTypedAnnotation` that does not look for the annotation or its marking in `p`. A caller that builds one project
 * with it (the placement's scratch annotation) is the one that knows the id is free and the marking exists.
 */
export function typedAnnotation(p: Project, args: NewTypedAnnotationArgs): Annotation {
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
  return annotation;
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

/** Normalizes (empty text → `null`) and validates the value of a simple field; `at` names it in the failure. */
function checkedSimple(
  field: SpecSimpleColumn,
  value: JsonValue,
  at: string = field.key,
): JsonValue {
  if (isEmptyValue(value, field)) return null;
  const problem = checkSimpleValue(field, value);
  if (problem === 'invalid-value' && field.type === 'icon') {
    const hint = iconValueHint(value, undefined);
    fail('invalid-value', iconValueMessage(at, value, hint), { key: at, value, ...hint });
  }
  if (problem) fail(problem, at);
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

/** The rows of a table written inside a whole object: each a record with a text `_id`, its cells checked like a cell's. */
function checkedRows(
  p: Project,
  annotationId: string,
  table: SpecTableColumn,
  at: string,
  value: JsonValue,
): JsonValue {
  if (value === null) return [];
  if (!Array.isArray(value)) return fail('invalid-value', at);
  return value.map((row) => {
    if (!isRecord(row) || typeof row._id !== 'string') return fail('invalid-value', at);
    const cells: Record<string, JsonValue> = { _id: row._id };
    for (const [column, cell] of Object.entries(row)) {
      if (column === '_id') continue;
      const col =
        table.columns.find((c) => c.key === column) ??
        unknownFieldAmong(`${at}.${column}`, table.columns);
      cells[column] =
        col.type === 'table'
          ? checkedRows(p, annotationId, col, `${at}.${column}`, cell)
          : checkedLeaf(p, annotationId, col, `${at}.${column}`, cell);
    }
    return cells;
  });
}

/**
 * A whole object written at once: `null` clears; otherwise a record whose every key is an inner field, each value
 * checked as it would be written alone (an inner table takes its rows). Absent keys stay absent.
 */
function checkedObject(
  p: Project,
  annotationId: string,
  field: SpecObjectField,
  at: string,
  value: JsonValue,
): JsonValue {
  if (value === null) return null;
  if (!isRecord(value)) return fail('invalid-value', at);
  const written: Record<string, JsonValue> = {};
  for (const [key, inner] of Object.entries(value)) {
    const where = `${at}.${key}`;
    const column =
      field.fields.find((f) => f.key === key) ?? unknownFieldAmong(where, field.fields);
    written[key] =
      column.type === 'table'
        ? checkedRows(p, annotationId, column, where, inner)
        : checkedLeaf(p, annotationId, column, where, inner);
  }
  return written;
}

/** The value of a field or column that is not a table (a table is edited by its rows), checked against it. */
function checkedLeaf(
  p: Project,
  annotationId: string,
  field: SpecColumn,
  at: string,
  value: JsonValue,
): JsonValue {
  if (field.type === 'table') return fail('invalid-value', at);
  if (field.type === 'object') return checkedObject(p, annotationId, field, at, value);
  return field.type === 'ref'
    ? checkedRef(p, annotationId, field.accepts, at, value)
    : checkedSimple(field, value, at);
}

/**
 * Sets the value of a simple, `ref` or `object` field, at a path through objects (`null` clears). `table` uses the
 * row operations. The reference must exist and be accepted by the field. A key that is not a field of the type
 * (or of the object) fails with `unknown-field`. A key and a one-key list are the same, as a dotted text and its
 * keys are.
 */
export function setFieldValue(
  p: Project,
  annotationId: string,
  path: string | readonly string[],
  value: JsonValue,
): Project {
  return setFieldValues(p, annotationId, { [pathText(toPath(path))]: value });
}

/**
 * Already validated value at `path` (the keys of a top-level field and, below it, of the objects) of the type: a
 * `table` and an unknown key fail, and so does a step through a field that is not an object.
 */
function fieldValueOf(
  p: Project,
  type: SpecAnnotationType,
  annotationId: string,
  path: readonly string[],
  value: JsonValue,
): JsonValue {
  const [head = '', ...rest] = path;
  let field: SpecColumn = fieldOf(type, head) ?? unknownFieldAmong(head, type.fields);
  const at = pathText(path);
  for (const key of rest) {
    if (field.type !== 'object') fail('invalid-value', at);
    field =
      field.fields.find((f) => f.key === key) ?? unknownFieldAmong(at, field.fields);
  }
  return checkedLeaf(p, annotationId, field, at, value);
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
 * The top-level object after a write below it: when the field follows a style and stores nothing, the style's object is
 * the base, so the other subfields keep the style's values; the result stored empty when it equals the style's.
 */
function writtenInside(
  p: Project,
  a: Annotation,
  type: SpecAnnotationType,
  current: Readonly<Record<string, JsonValue>>,
  path: readonly string[],
  checked: JsonValue,
): JsonValue {
  const [head = '', ...rest] = path;
  const style = styleOf(p, a);
  const field = fieldOf(type, head);
  const given = style && field ? styleLinkedValue(style, field) : undefined;
  if (field === null || given === undefined) return setIn(current[head], rest, checked);
  const base = isEmptyStored(current[head], field) ? given : current[head];
  const written = setIn(base, rest, checked);
  return sameFieldValue(field, given, written) ? null : written;
}

/** Fails with `duplicate-id` when a row `_id` repeats in the tree of the top-level field (a whole object may hold rows). */
function assertUniqueRowIds(value: JsonValue | undefined, field: SpecColumn): void {
  if (field.type !== 'object') return;
  const seen = new Set<string>();
  visitTableTree(value, field, ({ row }) => {
    if (seen.has(row._id)) fail('duplicate-id', row._id);
    seen.add(row._id);
  });
}

/**
 * Sets several fields at once (a single project update, one undo entry), with the same rules as
 * `setFieldValue` for each value; a key may be a dotted path through objects (`variant.label`). If any fails,
 * nothing is written.
 */
export function setFieldValues(
  p: Project,
  annotationId: string,
  values: Readonly<Record<string, JsonValue>>,
): Project {
  return updateValues(p, annotationId, (current, type, a) => {
    const next: Record<string, JsonValue> = { ...current };
    for (const [key, value] of Object.entries(values)) {
      writeFieldValue(p, a, type, next, key, value);
    }
    return next;
  });
}

/** Checks `value` for the field at `key` and writes it into `next` (the annotation's values being built). */
function writeFieldValue(
  p: Project,
  a: Annotation,
  type: SpecAnnotationType,
  next: Record<string, JsonValue>,
  key: string,
  value: JsonValue,
): void {
  const path = toPath(key);
  const checked = fieldValueOf(p, type, a.id, path, value);
  const head = path[0] ?? key;
  next[head] =
    path.length === 1
      ? followStyle(p, a, type, head, checked)
      : writtenInside(p, a, type, next, path, checked);
  const top = fieldOf(type, head);
  if (top) assertUniqueRowIds(next[head], top);
}

/**
 * The values of `annotation` (an annotation of `p`) after each `[key, value]` is set in order, one at a time with the
 * rules of `setFieldValue`, and a value the field refuses (a `ModelError`) left out. The same values as a chain of
 * `setFieldValue` calls that skips the refused ones, with no project version in between (the placement's defaults).
 */
export function acceptedFieldValues(
  p: Project,
  annotation: Annotation,
  entries: Iterable<readonly [string, JsonValue]>,
): TypedValues {
  const type = requireType(p, annotation).type;
  let current: Record<string, JsonValue> = { ...annotation.values };
  for (const [key, value] of entries) {
    const trial = { ...current };
    try {
      writeFieldValue(p, annotation, type, trial, key, value);
      current = trial;
    } catch (error) {
      if (!(error instanceof ModelError)) throw error;
    }
  }
  return current;
}

/** The top-level field a row operation works in: a `table`, or an `object` that holds tables (the key's first step). */
function rowRoot(
  type: SpecAnnotationType,
  key: string,
): SpecField & { type: 'table' | 'object' } {
  const head = toPath(key)[0] ?? key;
  const field = fieldOf(type, head) ?? unknownFieldAmong(head, type.fields);
  if (field.type !== 'table' && field.type !== 'object') fail('invalid-value', head);
  return field;
}

/** Items of a table's list (keeps invalid items, so as not to lose data). */
function rawCell(value: JsonValue | undefined): readonly JsonValue[] {
  return Array.isArray(value) ? value : [];
}

/** The row's table after it grows by `row` at `path` below `holder` (a row, or the top-level object). */
function withRowAt(
  holder: JsonValue | undefined,
  path: readonly string[],
  row: TableRow,
): JsonValue {
  return setIn(holder, path, [...rawCell(getIn(holder, path)), row]);
}

/** The sub-table a new row goes to: the row `rowId` of the field's tree and its `table` column `column`. */
export interface RowParent {
  readonly rowId: string;
  /** The column of that row, as a dotted path when an object is in between (`price.tiers`). */
  readonly column: string;
}

/** The value of a field after a row is added to the table at `path` (the field's own, or one inside objects). */
function withTopRow(
  stored: JsonValue | undefined,
  root: Extract<SpecColumn, { type: 'table' | 'object' }>,
  path: readonly string[],
  key: string,
  rowId: string,
): JsonValue {
  const table = columnAtPath([root], path) ?? fail('unknown-field', key);
  if (table.type !== 'table') fail('invalid-value', key);
  const inside = path.slice(1);
  const row = newRow(table.columns, rowId);
  return inside.length === 0 ? [...rawCell(stored), row] : withRowAt(stored, inside, row);
}

/** The value of a field after a row is added to the `table` column of one of its rows (at any level). */
function withSubRow(
  stored: JsonValue | undefined,
  root: Extract<SpecColumn, { type: 'table' | 'object' }>,
  parent: RowParent,
  rowId: string,
): JsonValue {
  const holder =
    findTableRow(stored, root, parent.rowId) ?? fail('not-found', parent.rowId);
  const columnPath = toPath(parent.column);
  const column =
    columnAtPath(holder.table?.columns ?? [], columnPath) ??
    fail('unknown-field', parent.column);
  if (column.type !== 'table') fail('invalid-value', parent.column);
  const grown = replaceSiblings(stored, root, parent.rowId, (siblings, at) =>
    siblings.map((r, i) =>
      i === at && isRecord(r)
        ? withRowAt(r, columnPath, newRow(column.columns, rowId))
        : r,
    ),
  );
  return grown ?? fail('not-found', parent.rowId);
}

/**
 * Adds a row (with the columns' `default`s) at the end of the table: the field's own (`key`, or a dotted path to a
 * table inside objects, `filters.chips`), or, with a `parent`, the `table` column of that row, at any level
 * (`formatVersion` 34). The `_id` is unique in the whole tree of the top-level field.
 */
export function addTableRow(
  p: Project,
  annotationId: string,
  key: string,
  rowId: string,
  parent?: RowParent,
): Project {
  return updateValues(p, annotationId, (values, type) => {
    const path = toPath(key);
    const head = path[0] ?? key;
    const root = rowRoot(type, head);
    const stored = values[head];
    if (findTableRow(stored, root, rowId)) fail('duplicate-id', rowId);
    const grown =
      parent === undefined
        ? withTopRow(stored, root, path, key, rowId)
        : withSubRow(stored, root, parent, rowId);
    return { ...values, [head]: grown };
  });
}

/** Sets a cell of the row `rowId` (`null` clears); `column` may be a path into an object cell (`price.amount`). */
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
 * same rules as `setTableCell` for each value, checked against the columns of the row's own table. A cell key may be
 * a dotted path into an object cell. If any fails, nothing is written. A nested `table` cell is not set here: its
 * rows go through the row operations.
 */
export function setTableCells(
  p: Project,
  annotationId: string,
  key: string,
  rowId: string,
  cells: Readonly<Record<string, JsonValue>>,
): Project {
  return updateValues(p, annotationId, (values, type, a) => {
    const root = rowRoot(type, key);
    const head = toPath(key)[0] ?? key;
    const stored = values[head];
    const table: TableShape =
      findTableRow(stored, root, rowId)?.table ?? fail('not-found', rowId);
    const checked: [readonly string[], JsonValue][] = [];
    for (const [column, value] of Object.entries(cells)) {
      const path = toPath(column);
      const col = columnAtPath(table.columns, path) ?? fail('unknown-field', column);
      checked.push([path, checkedLeaf(p, a.id, col, column, value)]);
    }
    const next = replaceSiblings(stored, root, rowId, (siblings, at) =>
      siblings.map((r, i) =>
        i === at && isRecord(r)
          ? checked.reduce<JsonValue>((row, [path, cell]) => setIn(row, path, cell), r)
          : r,
      ),
    );
    const written = next ?? fail('not-found', rowId);
    assertUniqueRowIds(written, root);
    return { ...values, [head]: written };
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
    const root = rowRoot(type, key);
    const head = toPath(key)[0] ?? key;
    const next = replaceSiblings(values[head], root, rowId, (siblings, at) =>
      siblings.filter((_, i) => i !== at),
    );
    return { ...values, [head]: next ?? fail('not-found', rowId) };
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
    const root = rowRoot(type, key);
    const head = toPath(key)[0] ?? key;
    const next = replaceSiblings(values[head], root, rowId, (siblings, at) =>
      moveItem(siblings, at, toIndex),
    );
    return { ...values, [head]: next ?? fail('not-found', rowId) };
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
      const column = table?.columns.find((c) => c.key === col);
      if (cell === undefined || isEmptyValue(cell, column)) continue;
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

/** The column as a table shape, `null` when it is not a `table` column. */
function tableShapeOf(column: SpecColumn | undefined): TableShape | null {
  return column?.type === 'table' ? column : null;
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
    return tablePairs(p, at, cell, tableShapeOf(column), texts);
  }
  if (column?.type === 'object' && isRecord(cell))
    return objectPairs(p, at, cell, column, texts);
  return [{ key: at, value: cellText(p, cell, column?.type === 'ref', unknown, texts) }];
}

/**
 * The pairs of an object value: one per filled subfield at its dotted key (`variant.label`), a table inside as its
 * rows (`filters.chips[1].label`), a `ref` as `→ label`, a nested object by the same rule. The subfields come in the
 * object's order, then the keys it does not declare; a subfield that does not show (its `visibleWhen`, or the
 * object's, did not hold) is not part of what the annotation meant.
 */
function objectPairs(
  p: Project,
  at: string,
  value: Readonly<Record<string, JsonValue>>,
  object: { readonly fields: readonly SpecField[] },
  texts: LabelTexts,
): { key: string; value: string }[] {
  const declared = new Map(object.fields.map((f) => [f.key, f]));
  const keys = [
    ...declared.keys(),
    ...Object.keys(value).filter((k) => !declared.has(k)),
  ];
  const pairs: { key: string; value: string }[] = [];
  for (const key of keys) {
    const inner = value[key];
    const field = declared.get(key);
    if (inner === undefined || isEmptyValue(inner, field)) continue;
    if (field && !conditionHolds(field.visibleWhen, value, object.fields)) continue;
    pairs.push(...cellPairs(p, `${at}.${key}`, inner, field, field === undefined, texts));
  }
  return pairs;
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
    if (value === undefined || isEmptyValue(value, field)) continue;
    const ref = field?.type === 'ref' || !field ? parseRefValue(value) : null;
    if (field?.type === 'object' && isRecord(value)) {
      pairs.push(...objectPairs(p, key, value, field, texts));
    } else if (ref || field?.type === 'ref') {
      pairs.push({ key, value: `→ ${ref ? refLabel(p, ref, texts) : texts.broken}` });
    } else if (field?.type === 'tagSet') {
      pairs.push({ key, value: tagSetText(p, field.set, value) });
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
  const { style: _style, columns: _columns, ...rest } = a;
  void _style;
  void _columns;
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
