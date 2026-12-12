import {
  containerClassIn,
  type SpecContainerClass,
  type SpecContainerClassSet,
} from './containerClasses';
import { findById } from './project';
import { countRows } from './tableColumns';
import { memoByProject, projectIndex } from './projectIndex';
import {
  acceptContextOf,
  isTargetAccepted,
  parseRefValue,
  resolveRef,
  tableRows,
} from './refs';
import {
  fieldOf,
  isAllowedOwner,
  ownerRolesOf,
  specLayerOf,
  typeOfAnnotation,
  type ResolvedType,
} from './specLookup';
import { resolvedValues, styleOf } from './styleResolve';
import { isRecord } from './isRecord';
import { unknownTagIds } from './tags';
import { conditionHolds, shownAt } from './specFieldDisplay';
import { checkSimpleValue, isEmptyValue } from './typed';
import {
  typeAppliesTo,
  type SpecColumn,
  type SpecField,
  type SpecObjectField,
  type SpecRefAccepts,
  type SpecTableColumn,
} from './spec';
import {
  SECTION_KEY,
  cellFits,
  tableColumnsOf,
  type ResolvedColumn,
} from './tableColumns';
import type { TableShape } from './tableTree';
import type { Annotation, JsonValue, Project, TableRow } from './types';

// Issues ("incomplete", docs/ARCHITECTURE.md, "Specializations in the project and typed annotations"):
// computed from the project and the specializations, never stored. Saving incomplete is always
// allowed.

export type AnnotationIssueCode =
  /** Empty required field (including a required column in a row). */
  | 'required-empty'
  /** Value incompatible with the field's type. */
  | 'invalid-value'
  /** `enum` value outside the `options`. */
  | 'unknown-option'
  /** Key that does not exist in the type. */
  | 'unknown-field'
  /** A cell of a custom column that does not fit the column's type (v32); the value stays stored. */
  | 'column-type'
  /** A tag id of a `tagSet` value that is not a tag of the field's set (v32); the id stays stored. */
  | 'unknown-tag'
  /** The type (or the specialization) no longer exists. */
  | 'unknown-type'
  /** Typed outside its type's layer, or free in a specialization layer. */
  | 'layer-mismatch'
  /** Type with `requiresOwner` and no owner. */
  | 'missing-owner'
  /** Owner whose type does not list this one in `allowedChildren`. */
  | 'owner-not-allowed'
  /** The owner has `childRoles` and this annotation has no role (v14). */
  | 'missing-role'
  /** The role does not exist on the owner (or the owner has no `childRoles`) (v14). */
  | 'unknown-role'
  /** The type no longer applies to the owner (marking or arrow) after an update. */
  | 'type-not-applicable'
  /**
   * The marking's container has a class outside the type's `appliesIn` (stage #1901, decisions 7 and 9):
   * one item per failing set, with `set`, `class` and `allowed`.
   */
  | 'outside-container-class'
  /** The reference's target no longer exists. */
  | 'broken-ref'
  /** The target exists but is not accepted by the field (lost its label, stopped being free). */
  | 'ref-not-accepted'
  /**
   * The component that draws the marking does not fit in the box (Library stage). The model does
   * not produce it: whoever has the drawing (`src/store/derived.ts`) adds it to the issues.
   */
  | 'component-overflow'
  /**
   * The materialized marking's stored size is not what its tree's layout gives (stage #3136, decision 20): an old
   * project, or a file edited by hand. The model does not produce it: `sizeDifferences` (`materializedLayout.ts`) finds
   * it, and whoever has the catalog and the text measurer (`src/store/derived.ts`, the MCP) adds it to the issues.
   */
  | 'size-differs'
  /**
   * The child marking's slot does not accept its type (stage #1080, decision 10). The model does not
   * produce it: it is born in the drawing cache, which knows which slot each child is in.
   */
  | 'slot-not-accepted'
  /** The child is beyond the `max` of its slot (the same origin as `slot-not-accepted`). */
  | 'slot-full'
  /** The child is in a slot hidden by its `visible`: it stays in the slot and in the code, and is not drawn (#1978). */
  | 'slot-hidden'
  /**
   * The child stores a slot (`Marking.slot`) that its parent's component does not have (a library update renamed it,
   * or the parent has no slot): the child is drawn where the geometry puts it (stage #3087, decision 11).
   */
  | 'slot-missing'
  /**
   * The accessible label is empty (stage #1126, `accessibility.label.required`), on the type or on a
   * part. Not produced by `projectIssues`: `accessibilityAudit` (`accessibility.ts`) does.
   */
  | 'accessible-label-missing';

export interface AnnotationIssue {
  readonly code: AnnotationIssueCode;
  /** Field involved. */
  readonly key?: string;
  /** Table row involved (the `_id`). */
  readonly rowId?: string;
  /** Table column involved. */
  readonly column?: string;
  /** `slot-not-accepted`, `slot-full`, `slot-hidden` and `slot-missing`: the slot of the owner that the child is in (with `slot-missing`, the stored one the owner lacks). */
  readonly slot?: { readonly id: string; readonly name: string };
  /** `slot-not-accepted`, `slot-full`, `slot-hidden` and `slot-missing`: the name of the owner's type (the one that has the slot). */
  readonly owner?: string;
  /** `slot-full`: the number of children the slot takes. */
  readonly max?: number;
  /** `outside-container-class`: the set that fails (`id` and name). */
  readonly set?: { readonly id: string; readonly name: string };
  /** `outside-container-class`: the class the container has in that set. */
  readonly class?: { readonly id: string; readonly name: string };
  /** `outside-container-class`: the classes the type is meant for, in the set's order. */
  readonly allowed?: readonly { readonly id: string; readonly name: string }[];
  /** `accessible-label-missing` of a part: the part (`id` and its name, `id` by default). */
  readonly part?: { readonly id: string; readonly name: string };
}

/** Issue of a reference (`ref` field or `ref` column cell); `null` if it is fine. */
function refProblem(
  p: Project,
  a: Annotation,
  accepts: SpecRefAccepts,
  value: JsonValue,
): 'invalid-value' | 'broken-ref' | 'ref-not-accepted' | null {
  const ref = parseRefValue(value);
  if (!ref) return 'invalid-value';
  const target = resolveRef(p, ref);
  if (!target) return 'broken-ref';
  return ref.annotationId === a.id ||
    !isTargetAccepted(target, accepts, acceptContextOf(p, a.id))
    ? 'ref-not-accepted'
    : null;
}

/**
 * `outside-container-class` (decision 7): for each set the type lists in `appliesIn`, in which the
 * marking's container has a class, that class must be in the list. A canvas marking, a floating one
 * and an annotation on an arrow are not checked; a set with no class (a chosen set with no choice)
 * checks nothing.
 */
function containerClassIssues(
  p: Project,
  a: Annotation,
  resolved: ResolvedType,
): AnnotationIssue[] {
  const { appliesIn } = resolved.type;
  if (appliesIn === undefined) return [];
  const index = projectIndex(p);
  const marking = index.markings.get(a.markingId);
  const container =
    marking === undefined || marking.floating || marking.containerId === null
      ? undefined
      : index.containers.get(marking.containerId);
  if (container === undefined) return [];
  const sets = resolved.spec.containerClasses ?? [];
  return Object.entries(appliesIn).flatMap(([setId, allowedIds]) => {
    const set = sets.find((x) => x.id === setId);
    const found = set && containerClassIn(p, container, set);
    return set && found && !allowedIds.includes(found.id)
      ? [outsideItem(set, found, allowedIds)]
      : [];
  });
}

/** The `outside-container-class` item of one set: the class the container has and the ones allowed. */
function outsideItem(
  set: SpecContainerClassSet,
  found: SpecContainerClass,
  allowedIds: readonly string[],
): AnnotationIssue {
  return {
    code: 'outside-container-class',
    set: { id: set.id, name: set.name },
    class: { id: found.id, name: found.name },
    allowed: set.classes
      .filter((c) => allowedIds.includes(c.id))
      .map((c) => ({ id: c.id, name: c.name })),
  };
}

/** `unknown-field` items of the columns of a table row that its table does not declare. */
function unknownColumns(
  key: string,
  table: TableShape,
  row: Readonly<Record<string, JsonValue>>,
  rowId: string,
): AnnotationIssue[] {
  return Object.keys(row)
    .filter((col) => col !== '_id' && !table.columns.some((c) => c.key === col))
    .map((col) => ({ code: 'unknown-field', key, rowId, column: col }));
}

/**
 * The issues of the rows of a `customColumns` table (v32, decisions 14 and 15): a cell is read against the resolved
 * column that has its id. A value under an id that is not a current column is `unknown-field` (it stays stored; not
 * reported on a row that comes from the style), a cell that does not fit its column's type is `column-type`, an empty
 * `required` (fixed) column is `required-empty`. A section row is valid only in a `sections` table, with a title that
 * is not empty and trimmed, and has no cells.
 */
function customRowIssues(
  p: Project,
  a: Annotation,
  key: string,
  table: SpecTableColumn,
  value: JsonValue | undefined,
  fromStyle: boolean,
): AnnotationIssue[] {
  const columns = tableColumnsOf(p, a, key).columns;
  return tableRows(value).flatMap((row) =>
    row[SECTION_KEY] !== undefined
      ? sectionRowIssues(key, table, row, fromStyle)
      : dataRowIssues(key, columns, row, fromStyle),
  );
}

/** The issues of a section row: its title, and a cell it should not have. */
function sectionRowIssues(
  key: string,
  table: SpecTableColumn,
  row: TableRow,
  fromStyle: boolean,
): AnnotationIssue[] {
  const title = row[SECTION_KEY];
  const bad =
    table.sections !== true ||
    typeof title !== 'string' ||
    title.trim() === '' ||
    title !== title.trim();
  const issues: AnnotationIssue[] = bad
    ? [{ code: 'invalid-value', key, rowId: row._id, column: SECTION_KEY }]
    : [];
  if (!fromStyle) {
    for (const cell of Object.keys(row)) {
      if (cell !== '_id' && cell !== SECTION_KEY) {
        issues.push({ code: 'unknown-field', key, rowId: row._id, column: cell });
      }
    }
  }
  return issues;
}

/** The issues of a data row of a custom-columns table: unknown ids, required cells and cells of the wrong type. */
function dataRowIssues(
  key: string,
  columns: readonly ResolvedColumn[],
  row: TableRow,
  fromStyle: boolean,
): AnnotationIssue[] {
  const issues = fromStyle ? [] : unknownCells(key, columns, row);
  for (const col of columns) {
    const cell = row[col.id];
    const at = { key, rowId: row._id, column: col.id };
    if (cell === undefined || isEmptyValue(cell)) {
      if (col.required) issues.push({ code: 'required-empty', ...at });
    } else if (!cellFits(cell, col.type)) {
      issues.push({ code: 'column-type', ...at });
    }
  }
  return issues;
}

/** `unknown-field` items of the cells of a custom-columns row under an id that is not a current column. */
function unknownCells(
  key: string,
  columns: readonly { readonly id: string }[],
  row: TableRow,
): AnnotationIssue[] {
  return Object.keys(row)
    .filter((cell) => cell !== '_id' && !columns.some((c) => c.id === cell))
    .map((column) => ({ code: 'unknown-field', key, rowId: row._id, column }));
}

/** An empty nested table: no value, `null` or no rows (a nested cell is a list, so `''` is not empty but invalid). */
function emptyNested(cell: JsonValue | undefined): boolean {
  return (
    cell === undefined || cell === null || (Array.isArray(cell) && cell.length === 0)
  );
}

/** Issues of one cell of a row, besides a nested table's (`nestedCellIssues`). */
function cellIssue(
  p: Project,
  a: Annotation,
  key: string,
  row: TableRow,
  col: Exclude<SpecColumn, { type: 'table' | 'object' }>,
): AnnotationIssue[] {
  const cell = row[col.key];
  if (cell === undefined || isEmptyValue(cell)) {
    return col.required
      ? [{ code: 'required-empty', key, rowId: row._id, column: col.key }]
      : [];
  }
  const problem =
    col.type === 'ref'
      ? refProblem(p, a, col.accepts, cell)
      : checkSimpleValue(col, cell);
  return problem ? [{ code: problem, key, rowId: row._id, column: col.key }] : [];
}

/**
 * Issues of a nested table cell (`formatVersion` 34): an empty required one is `required-empty` on the row that holds
 * it; a cell that is not a list, or a list with an item that is not a row, is `invalid-value` there; the rows of the
 * cell are then checked like the field's own.
 */
function nestedCellIssues(
  p: Project,
  a: Annotation,
  key: string,
  row: TableRow,
  col: Extract<SpecColumn, { type: 'table' }>,
  fromStyle: boolean,
): AnnotationIssue[] {
  const at = { key, rowId: row._id, column: col.key };
  return tableValueIssues(p, a, key, col, row[col.key], at, fromStyle, true);
}

/**
 * Issues of one table value (a nested cell, or a table inside an object) at the place `at`: an empty required one is
 * `required-empty` (only while `shown`), a value that is not a list, or a list with an item that is not a row, is
 * `invalid-value`, and the rows are then checked like the field's own. A hidden table keeps its rows without being
 * asked to be complete: its rows report no `required-empty`.
 */
function tableValueIssues(
  p: Project,
  a: Annotation,
  key: string,
  col: Extract<SpecColumn, { type: 'table' }>,
  cell: JsonValue | undefined,
  at: Pick<AnnotationIssue, 'key' | 'rowId' | 'column'>,
  fromStyle: boolean,
  shown: boolean,
): AnnotationIssue[] {
  if (emptyNested(cell))
    return col.required && shown ? [{ code: 'required-empty', ...at }] : [];
  if (!Array.isArray(cell)) return [{ code: 'invalid-value', ...at }];
  const all = tableRowIssues(p, a, key, col, cell, fromStyle);
  const rows = shown ? all : all.filter((i) => i.code !== 'required-empty');
  return tableRows(cell).length === cell.length
    ? rows
    : [{ code: 'invalid-value', ...at }, ...rows];
}

/** Where an issue inside an object lands, from the path of the field (the keys from the holder down). */
type Where = (
  path: readonly string[],
) => Pick<AnnotationIssue, 'key' | 'rowId' | 'column'>;

/** What the issues of an object value share. */
interface ObjectScope {
  readonly p: Project;
  readonly a: Annotation;
  /** The top-level field's key: the one a row's issue names. */
  readonly key: string;
  readonly fromStyle: boolean;
  readonly where: Where;
}

/**
 * Issues of an object value (decisions 10 and 13 of #4557): absent or `null` reads as `{}` (its required subfields
 * are pending); a value that is not an object is `invalid-value` at the path; a key the object does not declare is
 * `unknown-field` at its path (not on a value that comes from the style); each subfield is then checked by its type.
 * A required subfield is pending only while `shown` (its own `visibleWhen` and every enclosing one hold); an invalid
 * value is reported even while hidden.
 */
function objectIssues(
  scope: ObjectScope,
  field: SpecObjectField,
  value: JsonValue | undefined,
  path: readonly string[],
  shown: boolean,
): AnnotationIssue[] {
  if (value !== undefined && value !== null && !isRecord(value)) {
    return [{ code: 'invalid-value', ...scope.where(path) }];
  }
  const record = isRecord(value) ? value : {};
  const issues: AnnotationIssue[] = [];
  if (!scope.fromStyle) {
    for (const k of Object.keys(record)) {
      if (!field.fields.some((f) => f.key === k)) {
        issues.push({ code: 'unknown-field', ...scope.where([...path, k]) });
      }
    }
  }
  for (const inner of field.fields) {
    const innerShown = shown && conditionHolds(inner.visibleWhen, record, field.fields);
    issues.push(
      ...subfieldIssues(
        scope,
        inner,
        record[inner.key],
        [...path, inner.key],
        innerShown,
      ),
    );
  }
  return issues;
}

/** Issues of one subfield of an object, by its type. */
function subfieldIssues(
  scope: ObjectScope,
  inner: SpecField,
  value: JsonValue | undefined,
  path: readonly string[],
  shown: boolean,
): AnnotationIssue[] {
  const { p, a, key, fromStyle, where } = scope;
  if (inner.type === 'object') return objectIssues(scope, inner, value, path, shown);
  if (inner.type === 'table') {
    return tableValueIssues(p, a, key, inner, value, where(path), fromStyle, shown);
  }
  if (value === undefined || isEmptyValue(value)) {
    return inner.required && shown ? [{ code: 'required-empty', ...where(path) }] : [];
  }
  const problem =
    inner.type === 'ref'
      ? refProblem(p, a, inner.accepts, value)
      : checkSimpleValue(inner, value);
  return problem ? [{ code: problem, ...where(path) }] : [];
}

/**
 * Issues of the rows of one table (the field's own, or a nested column's) and, depth first, of its nested tables'
 * rows. An issue names the top-level field (`key`), the `_id` of the row it is about, at any level, and its column.
 * A row that comes from the style is not the annotation's to fix: no unknown column is reported on it.
 */
function tableRowIssues(
  p: Project,
  a: Annotation,
  key: string,
  table: TableShape,
  value: JsonValue | undefined,
  fromStyle: boolean,
): AnnotationIssue[] {
  const issues: AnnotationIssue[] = [];
  for (const row of tableRows(value)) {
    if (!fromStyle) issues.push(...unknownColumns(key, table, row, row._id));
    for (const col of table.columns) {
      if (col.type === 'table') {
        issues.push(...nestedCellIssues(p, a, key, row, col, fromStyle));
      } else if (col.type === 'object') {
        const where: Where = (path) => ({ key, rowId: row._id, column: path.join('.') });
        const scope = { p, a, key, fromStyle, where };
        issues.push(...objectIssues(scope, col, row[col.key], [col.key], true));
      } else {
        issues.push(...cellIssue(p, a, key, row, col));
      }
    }
  }
  return issues;
}

function annotationIssues(p: Project, a: Annotation): AnnotationIssue[] {
  const issues: AnnotationIssue[] = [];
  const index = projectIndex(p);
  const layer = index.layers.get(a.layerId);

  if (!a.type || !a.values) {
    if (layer?.spec) issues.push({ code: 'layer-mismatch' });
    return issues;
  }

  const resolved = typeOfAnnotation(p, a);
  if (!resolved) return [{ code: 'unknown-type' }];
  const { type } = resolved;
  const stored = a.values;
  // What the fields mean: a linked field that follows its style is filled by it (decision 22).
  const meanings = resolvedValues(p, a, type);

  if (!layer || !layer.spec || layer.spec.specId !== a.type.specId) {
    issues.push({ code: 'layer-mismatch' });
  } else if (specLayerOf(p, layer)?.id !== resolved.layer.id) {
    issues.push({ code: 'layer-mismatch' });
  }

  if (!typeAppliesTo(type, index.arrows.has(a.markingId) ? 'arrow' : 'marking')) {
    issues.push({ code: 'type-not-applicable' });
  }
  issues.push(...containerClassIssues(p, a, resolved));

  for (const key of Object.keys(stored)) {
    if (!fieldOf(type, key)) issues.push({ code: 'unknown-field', key });
  }

  // The values the conditions of a top-level object read (what each field means), built on first use.
  let shownBase: Record<string, JsonValue | undefined> | undefined;
  const shownValues = () =>
    (shownBase ??= Object.fromEntries(
      Object.entries(meanings).map(([k, m]) => [k, m.value]),
    ));
  const where: Where = (path) => ({ key: path.join('.') });

  for (const field of type.fields) {
    const { key } = field;
    const value: JsonValue | undefined = meanings[key]?.value;
    if (field.type === 'table') {
      if (value !== undefined && value !== null && !Array.isArray(value)) {
        issues.push({ code: 'invalid-value', key });
        continue;
      }
      const rows = Array.isArray(value) ? value : [];
      if (countRows(rows).rows === 0 && field.required)
        issues.push({ code: 'required-empty', key });
      if (tableRows(value).length !== rows.length)
        issues.push({ code: 'invalid-value', key });
      const fromStyle = meanings[key]?.from === 'style';
      issues.push(
        ...(field.customColumns === true
          ? customRowIssues(p, a, key, field, value, fromStyle)
          : tableRowIssues(p, a, key, field, value, fromStyle)),
      );
      continue;
    }
    if (field.type === 'object') {
      const shown = shownAt(type, [key], shownValues(), styleOf(p, a) !== undefined);
      const scope = { p, a, key, fromStyle: meanings[key]?.from === 'style', where };
      issues.push(...objectIssues(scope, field, value, [key], shown));
      continue;
    }
    if (value === undefined || isEmptyValue(value, field)) {
      if (field.required) issues.push({ code: 'required-empty', key });
      continue;
    }
    if (field.type === 'ref') {
      const problem = refProblem(p, a, field.accepts, value);
      if (problem) issues.push({ code: problem, key });
      continue;
    }
    const problem = checkSimpleValue(field, value);
    if (problem) issues.push({ code: problem, key });
    else if (field.type === 'tagSet' && unknownTagIds(p, field.set, value).length > 0) {
      issues.push({ code: 'unknown-tag', key });
    }
  }

  if (a.parentAnnotationId === null) {
    if (type.requiresOwner) issues.push({ code: 'missing-owner' });
  } else {
    const owner = index.annotations.get(a.parentAnnotationId);
    // An owner of a nonexistent type already shows up as an issue on itself.
    const ownerUnknown = owner?.type != null && typeOfAnnotation(p, owner) === null;
    if (owner && !ownerUnknown && !isAllowedOwner(p, a.type, owner)) {
      issues.push({ code: 'owner-not-allowed' });
    }
    if (owner && !ownerUnknown) issues.push(...roleIssues(p, a, owner));
  }
  return issues;
}

/**
 * Role issues (v14): an owner with `childRoles` and a child with no role (`missing-role`); a role
 * the owner does not offer, including an owner with no `childRoles` (`unknown-role`). A free
 * owner or one of an unknown type does not generate a role issue.
 */
function roleIssues(p: Project, a: Annotation, owner: Annotation): AnnotationIssue[] {
  if (owner.type === null) return [];
  const offered = ownerRolesOf(p, owner);
  if (a.parentRole === null) return offered ? [{ code: 'missing-role' }] : [];
  const known = offered?.roles.some((r) => r.id === a.parentRole) ?? false;
  return known ? [] : [{ code: 'unknown-role' }];
}

/** Issues of the annotation; empty = complete. */
export function getAnnotationIssues(p: Project, annotationId: string): AnnotationIssue[] {
  const issues = projectIssues(p).get(findById(p.annotations, annotationId).id);
  return issues ? [...issues] : [];
}

/**
 * Issues of the project, computed once per project version (the same map
 * for the same version). Read-only.
 */
export const projectIssues: (
  p: Project,
) => ReadonlyMap<string, readonly AnnotationIssue[]> = memoByProject((p) => {
  const result = new Map<string, readonly AnnotationIssue[]>();
  for (const a of p.annotations) {
    const issues = annotationIssues(p, a);
    if (issues.length > 0) result.set(a.id, issues);
  }
  return result;
});
