import { isChildAlign, isChildSpan, isChildWeight } from './childLayout';
import { runChildStep, type CreatedMarking } from './libraryChildMigrations';
import { consumedKeys, isChildStep, type ChildStep } from './specMigrationChecks';
import { annotationWithLinked } from './links';
import { getIn, setIn } from './objectPath';
import { projectIndex } from './projectIndex';
import { isRecord, parseRefValue } from './refs';
import type {
  CopyFieldWhen,
  CopyFieldWhenValue,
  Spec,
  SpecColumn,
  SpecMigrationStep,
  SpecSimpleColumn,
} from './spec';
import { findTypeInSpec } from './specLookup';
import { migrationChain } from './specVersions';
import {
  checkSimpleValue,
  freeVersionOf,
  isEmptyValue,
  type ConvertOptions,
} from './typed';
import { styleLinkedValue, styleOf } from './styleResolve';
import { withStyles } from './styles';
import type {
  Annotation,
  JsonValue,
  Marking,
  Project,
  Style,
  TableColumn,
  TableColumns,
  TypedValues,
} from './types';

// Execution of the `migrations` declared by a new version of the library (Library stage, B4).
// See docs/SPEC-FORMAT.md ("Version contract"). Pure and free of browser APIs (reused by the
// MCP): it receives the project, the NEW specialization and the version the project applied, and returns the
// project with the annotations migrated plus a report per step. Whoever swaps the applied copy, the
// layers and the version is `updateSpecialization` (`specializations.ts`); here the applied
// specialization remains the old one.
//
// Rules:
// - The chain is `migrationChain(next, from)`: the `migrations` entries of the route from `from`
//   (versions without an entry are skipped, #4555), and the steps of each one in order. Each step
//   operates on the result of the previous one, and identifies the type by the annotation's CURRENT
//   `typeId` at that point (after the earlier renames). No route (`from` past `next.version`) or
//   no entry after `from`: nothing runs. Only the annotations of `next.id` are touched.
// - A step that finds nothing is a no-op: it stays in the report, with zeros.
// - A step's field key is `key` (top level) or a dotted path through tables and objects (`table.column`,
//   `variant.category`, `items.price.amount`; decisions 19 of #4119 and 22 of #4557). The walk follows the stored
//   values: a part holding a list is a table (the step applies to each row, and a loss carries that row's `_id`), a
//   part holding an object is entered as it is. `rename-field` between different holders (another object or table)
//   has no way to move the value: the `from` ones are deleted (`removed-field`).
// - A loss is a NON-empty value that the step deleted or overwrote (empty: `isEmptyValue`, and a table
//   without rows). `map-values` and `fill-field` prefer the pending item to the loss: a value outside the options
//   stays as it is (`unknown-option`); only what is worth NOTHING in the field's type (`invalid-value`)
//   is replaced by the `default` of `fill-field`, and that is a loss.
// - `rename-field` rewrites the references (`ref`) of the whole project (of any specialization) that point to the
//   field (by its dotted `key`, or by a path that starts with it: the subfields of a renamed object) or to a row of
//   its table, in the annotations of the renamed type: the format of the value is what identifies a `ref`, without
//   depending on the specialization (the applied one is still the old one). It applies to the `ref` field, to the
//   cell of a table `ref` column and to a `ref` inside an object, at any depth. `refs` counts the rewrites.
// - `remove-type` with `delete` deletes the annotation and the ones linked to it (`annotationWithLinked`),
//   including those of other types and free ones. Each deleted annotation generates a `removed-type` loss,
//   with its `typeId` (`''` if free). `annotations` counts only those of the step's type;
//   `deleted`, all the deleted ones. References that break show up in the impact's `countBrokenRefs`.
// - `remove-type` with `convert` uses `freeVersionOf` on the current project (the old specialization
//   still resolves the type; if it does not, its fallback serves). The converted annotation stays
//   in the layer it was in: if it belongs to the specialization, it becomes the `layer-mismatch` pending item.
// - `rename-type` does not change the annotation's layer (outside the contract: it becomes `layer-mismatch`).
// - Link-role steps (`rename-role`, `remove-role`, `set-role`; `type` is the OWNER's type):
//   the step's children are the annotations whose `parentAnnotationId` points to an annotation of the
//   specialization whose CURRENT `typeId` is the step's `type`. The child can be of any type, of
//   another specialization or free. `annotations` counts the changed children.
//   - `rename-role`: the child with `parentRole === from` becomes `to` (if `to` was already the role of
//     other children, they are merged); no loss.
//   - `remove-role` with `clear`: the child with the role is left without a role and stays linked (loss
//     `cleared-role`). With `unlink`: it leaves the link, without an owner and without a role (loss `unlinked`,
//     also counted in the report's `unlinked`). The loss carries the lost role in `role`.
//   - `set-role`: the child without a role (and of the `childType` type, when given; without `childType`, any
//     one, free or of another specialization) receives the role. Whoever already has a role is not touched;
//     it never generates a loss.
//   - Invariant: a non-null `parentRole` requires a non-null `parentAnnotationId`.
// - `copy-field` copies `from` into `to` (both in the same holder, row by row inside a table) only
//   where `to` is empty (`isEmptyValue`) and `from` is not, on the annotations of `type` that match `when`
//   (every key a top-level field: text exactly, a number by value, a list matches any one). `from` keeps its
//   value and a filled `to` stays. It never generates a loss; a copied value that is not valid in `to`
//   becomes a pending item (as `map-values`). `values` counts the copies, `annotations` those with one.
// - `add-field` (`formatVersion` 24) declares that a field enters, or comes back after a `remove-field`: it is a
//   no-op step in the report (all zeros) and moves no value; the earlier `remove-field` keeps clearing the old ones.
// - `custom-columns` (stage #5100) turns a table into a `customColumns` one: each annotation (and style) of `type` whose
//   rows have a value in a listed column gets `columns[field]` = the new version's declared columns, then the listed
//   columns that have data, in the step's order (name: the old column's label, else its key; type: `string`, `number`
//   for an old `number` column, `boolean` for a listed boolean). The cells keep their key as id; a boolean column's
//   cell equal to the step's text becomes true, any other filled one false, an empty one is dropped. One with no data
//   gets no entry. `annotations` counts the holders that got columns, `values` the boolean cells converted. No loss.
// - `section-rows` turns the rows whose `column` cell starts with `prefix` and whose other cells are all empty into
//   `{ _id, _section: <the rest, trimmed> }`; a row with another cell filled (or an empty title) stays a data row.
//   Styles too. `annotations` counts the holders changed, `values` the rows turned. No loss.
// - Immutable; ids untouched; the other `values` keys stay as they were.

export type MigrationLossReason =
  /** `remove-field` (or an impossible `rename-field`) deleted a non-empty value. */
  | 'removed-field'
  /** `remove-type` with `delete`: the annotation was deleted (the linked ones too). */
  | 'removed-type'
  /** `fill-field` replaced a value that is no longer valid in the field's type. */
  | 'replaced-value'
  /** `rename-field`: the destination field already had a non-empty value and was overwritten. */
  | 'overwritten-value'
  /** `remove-role` with `clear`: the child lost the role (`role`) and stays linked. */
  | 'cleared-role'
  /** `remove-role` with `unlink`: the child left the link with the owner (`role` was the role). */
  | 'unlinked';

export interface MigrationLoss {
  readonly reason: MigrationLossReason;
  readonly annotationId: string;
  readonly markingId: string;
  /** Type of the annotation at the time of the step (`''` on a deleted free linked one). */
  readonly typeId: string;
  /** Key of the field, or `table.column`. Absent in `removed-type`. */
  readonly field?: string;
  /** Row of the table, when the loss is in a cell. */
  readonly rowId?: string;
  /** The lost value. Absent in `removed-type`. */
  readonly value?: JsonValue;
  /** The role the child had, in `cleared-role` and `unlinked`. */
  readonly role?: string;
}

export interface MigrationStepReport {
  /** The `migrations` entry (versions) and the step's position in it. */
  readonly from: number;
  readonly to: number;
  readonly index: number;
  readonly step: SpecMigrationStep;
  /** Annotations of the step's type that it changed, converted or deleted (in the role steps, the changed children). */
  readonly annotations: number;
  /** Values changed (each table cell counts once). */
  readonly values: number;
  /** Annotations converted to free ones (`remove-type` with `convert`). */
  readonly converted: number;
  /** Annotations deleted (`remove-type` with `delete`), with the linked ones. */
  readonly deleted: number;
  /** References (`ref`) rewritten by `rename-field`. */
  readonly refs: number;
  /** Children that left the link with the owner (`remove-role` with `unlink`). */
  readonly unlinked: number;
  /** Markings created (`rows-to-children`, `fields-to-children`, `fields-to-anchor`). */
  readonly markings: number;
  readonly losses: readonly MigrationLoss[];
}

export interface MigrationRun {
  /** The project with the annotations migrated; the applied specialization is still the old one. */
  readonly project: Project;
  readonly steps: readonly MigrationStepReport[];
  /** All the losses, in the order of the steps. */
  readonly losses: readonly MigrationLoss[];
  /** The markings the steps created, with the parent and slot they were given (the nature pass keeps them). */
  readonly created: readonly CreatedMarking[];
}

export type StepCounts = Omit<MigrationStepReport, 'from' | 'to' | 'index' | 'step'>;
type Counts = StepCounts;

interface StepResult {
  readonly project: Project;
  readonly counts: Counts;
  /** The markings a step that creates them made. */
  readonly created?: readonly CreatedMarking[];
}

const NO_COUNTS: Counts = {
  annotations: 0,
  values: 0,
  converted: 0,
  deleted: 0,
  refs: 0,
  unlinked: 0,
  markings: 0,
  losses: [],
};

/** Empty for the purpose of losses: `isEmptyValue` or a table without rows. */
export function isNothingToLose(value: JsonValue | undefined): boolean {
  return isEmptyValue(value) || (Array.isArray(value) && value.length === 0);
}

function sameJson(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Where a step's field lives: `parents` are the keys of the tables and objects down to the field's own holder (empty
 * at the top level; `['variations', 'options']` for `variations.options.state`, `['variant']` for `variant.category`),
 * `key` the field's own.
 */
interface Target {
  readonly parents: readonly string[];
  readonly key: string;
}

function parseTarget(ref: string): Target {
  const parts = ref.split('.');
  return { parents: parts.slice(0, -1), key: parts.at(-1) ?? '' };
}

/** Text of the field in the losses: the `key` or the dotted path (`variations.options.state`). */
const targetName = (t: Target): string => [...t.parents, t.key].join('.');

/** Two targets live in the same holder (the same path up to the last dot; both at the top level counts). */
const sameHolder = (a: Target, b: Target): boolean =>
  a.parents.join('.') === b.parents.join('.');

/**
 * Applies `change` to the record that holds the field, wherever it is: `parents` walks the values (a list is a table:
 * every row is entered; an object is entered as it is; anything else ends the walk). `change` gets the record and the
 * `_id` of the innermost row it is in (undefined at the top level and in a row without a text `_id`); a record it
 * leaves as it was does not count.
 */
function inContainers(
  record: TypedValues | { readonly [key: string]: JsonValue },
  parents: readonly string[],
  change: (
    holder: { readonly [key: string]: JsonValue },
    rowId: string | undefined,
  ) => CellsResult,
  rowId?: string,
): CellsResult {
  const [head, ...rest] = parents;
  if (head === undefined) return change(record, rowId);
  const value = record[head];
  if (Array.isArray(value)) {
    let changed = 0;
    const next = value.map((row): JsonValue => {
      if (!isRecord(row)) return row;
      const id = typeof row._id === 'string' ? row._id : undefined;
      const result = inContainers(row, rest, change, id);
      if (result.changed === 0) return row;
      changed += result.changed;
      return result.values as JsonValue;
    });
    return changed === 0
      ? { values: record, changed }
      : { values: { ...record, [head]: next }, changed };
  }
  if (!isRecord(value)) return { values: record, changed: 0 };
  const result = inContainers(value, rest, change, rowId);
  return result.changed === 0
    ? { values: record, changed: 0 }
    : {
        values: { ...record, [head]: result.values as JsonValue },
        changed: result.changed,
      };
}

/** What to do with a value: nothing (`undefined`), replace or delete the key. */
type Edit = { readonly set: JsonValue } | { readonly drop: true } | undefined;

interface CellsResult {
  readonly values: TypedValues;
  readonly changed: number;
}

/**
 * Applies `edit` to the field's value (top level), to its value in an object or to each cell of the column (one per
 * row of the table; rows without a text `_id` enter with an undefined `rowId` and items that are not an object stay as
 * they are). `drop` only counts if the key existed.
 */
function editCells(
  values: TypedValues,
  target: Target,
  edit: (value: JsonValue | undefined, rowId: string | undefined) => Edit,
): CellsResult {
  return inContainers(values, target.parents, (holder, rowId) => {
    const result = applyEdit(holder, target.key, edit(holder[target.key], rowId));
    return result ?? { values: holder, changed: 0 };
  });
}

function applyEdit(
  record: { readonly [key: string]: JsonValue },
  key: string,
  edit: Edit,
): CellsResult | null {
  if (edit === undefined) return null;
  if ('drop' in edit) {
    if (!(key in record)) return null;
    return {
      values: Object.fromEntries(Object.entries(record).filter(([k]) => k !== key)),
      changed: 1,
    };
  }
  return { values: { ...record, [key]: edit.set }, changed: 1 };
}

/** Annotations of `specId` whose current type is `typeId` (the ones a step sees). */
export const isOfType = (a: Annotation, specId: string, typeId: string): boolean =>
  a.type?.specId === specId && a.type.typeId === typeId;

/** Rewrites `a.values` with `change`; an annotation without a change comes back the same. */
function withValues(a: Annotation, values: TypedValues): Annotation {
  return values === a.values ? a : { ...a, values };
}

export function lossBase(a: Annotation, typeId: string) {
  return { annotationId: a.id, markingId: a.markingId, typeId };
}

// ---------------------------------------------------------------------------
// Steps

function renameType(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'rename-type' }>,
): StepResult {
  let annotations = 0;
  const list = p.annotations.map((a) => {
    if (!a.type || !isOfType(a, specId, step.from)) return a;
    annotations++;
    return { ...a, type: { ...a.type, typeId: step.to } };
  });
  return {
    project: annotations === 0 ? p : { ...p, annotations: list },
    counts: { ...NO_COUNTS, annotations },
  };
}

function removeType(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'remove-type' }>,
  options: ConvertOptions,
): StepResult {
  const hits = p.annotations.filter((a) => isOfType(a, specId, step.type));
  if (hits.length === 0) return { project: p, counts: NO_COUNTS };
  if (step.mode === 'convert') {
    const ids = new Set(hits.map((a) => a.id));
    return {
      project: {
        ...p,
        annotations: p.annotations.map((a) =>
          ids.has(a.id) ? freeVersionOf(p, a, options) : a,
        ),
      },
      counts: { ...NO_COUNTS, annotations: hits.length, converted: hits.length },
    };
  }
  const doomed = new Set<string>();
  for (const a of hits) for (const id of annotationWithLinked(p, a.id)) doomed.add(id);
  const losses: MigrationLoss[] = [];
  for (const a of p.annotations) {
    if (!doomed.has(a.id)) continue;
    losses.push({ reason: 'removed-type', ...lossBase(a, a.type?.typeId ?? '') });
  }
  return {
    project: { ...p, annotations: p.annotations.filter((a) => !doomed.has(a.id)) },
    counts: {
      ...NO_COUNTS,
      annotations: hits.length,
      deleted: doomed.size,
      losses,
    },
  };
}

/**
 * The reference with the `key` swapped, if it points to a field or row of `ids` with `from` (or with a path below
 * `from`: a subfield of a renamed object).
 */
function rewrittenRef(
  value: JsonValue | undefined,
  ids: ReadonlySet<string>,
  from: string,
  to: string,
): JsonValue | null {
  const ref = parseRefValue(value);
  if (!ref || !('key' in ref) || !ids.has(ref.annotationId)) return null;
  if (ref.key === from) return { ...ref, key: to };
  return ref.key.startsWith(`${from}.`)
    ? { ...ref, key: `${to}${ref.key.slice(from.length)}` }
    : null;
}

/** A value with the references inside it rewritten (a reference itself, the rows of a table, an object). */
function rewriteIn(
  value: JsonValue,
  ids: ReadonlySet<string>,
  from: string,
  to: string,
): { value: JsonValue; refs: number } | null {
  const ref = rewrittenRef(value, ids, from, to);
  if (ref) return { value: ref, refs: 1 };
  if (Array.isArray(value)) {
    let refs = 0;
    const next = value.map((item): JsonValue => {
      const inner = rewriteIn(item, ids, from, to);
      if (!inner) return item;
      refs += inner.refs;
      return inner.value;
    });
    return refs === 0 ? null : { value: next, refs };
  }
  if (!isRecord(value)) return null;
  const inner = rewriteRecord(value, ids, from, to);
  return inner.refs === 0 ? null : { value: inner.values, refs: inner.refs };
}

/**
 * Rewrites the `key` of the field and row references that point to `ids`: those of the `ref` fields, of the
 * cells of `ref` columns of the tables and of the `ref` inside objects, at every level of nesting.
 */
function rewriteRecord(
  values: { readonly [key: string]: JsonValue },
  ids: ReadonlySet<string>,
  from: string,
  to: string,
): { values: { [key: string]: JsonValue }; refs: number } {
  let refs = 0;
  let next: { [key: string]: JsonValue } | null = null;
  for (const [key, value] of Object.entries(values)) {
    const inner = rewriteIn(value, ids, from, to);
    if (!inner) continue;
    next ??= { ...values };
    next[key] = inner.value;
    refs += inner.refs;
  }
  return { values: next ?? { ...values }, refs };
}

const rewriteRefs = (
  values: TypedValues,
  ids: ReadonlySet<string>,
  from: string,
  to: string,
): { values: TypedValues; refs: number } => {
  const result = rewriteRecord(values, ids, from, to);
  return result.refs === 0 ? { values, refs: 0 } : result;
};

function renameField(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'rename-field' }>,
): StepResult {
  // Renaming to the same name changes nothing (and counts neither values nor references).
  if (step.from === step.to) return { project: p, counts: NO_COUNTS };
  const from = parseTarget(step.from);
  const to = parseTarget(step.to);
  const inSameHolder = sameHolder(from, to);
  // The ids of the type's annotations, before any rewrite, to find the references.
  // Only a field that stays in its holder moves its values, so only then do the references follow it.
  const ids = new Set(
    inSameHolder
      ? p.annotations.filter((a) => isOfType(a, specId, step.type)).map((a) => a.id)
      : [],
  );
  const losses: MigrationLoss[] = [];
  let annotations = 0;
  let values = 0;
  let refs = 0;
  const list = p.annotations.map((a) => {
    let current = a;
    if (a.values && isOfType(a, specId, step.type)) {
      const base = lossBase(a, step.type);
      let result: CellsResult;
      if (inSameHolder) {
        // Reads the destination of the same row, object or top level so as not to lose what is there.
        result = renameInPlace(a.values, from, to, (loss) =>
          losses.push({ ...base, ...loss }),
        );
      } else {
        result = editCells(a.values, from, (value, rowId) => {
          if (isNothingToLose(value)) return { drop: true };
          losses.push({
            reason: 'removed-field',
            ...base,
            field: targetName(from),
            ...(rowId !== undefined ? { rowId } : {}),
            value: value as JsonValue,
          });
          return { drop: true };
        });
      }
      if (result.changed > 0) {
        annotations++;
        values += result.changed;
        current = withValues(a, result.values);
      }
    }
    if (ids.size > 0 && current.values) {
      const rewritten = rewriteRefs(current.values, ids, step.from, step.to);
      if (rewritten.refs > 0) {
        refs += rewritten.refs;
        current = withValues(current, rewritten.values);
      }
    }
    return current;
  });
  return {
    project: annotations === 0 && refs === 0 ? p : { ...p, annotations: list },
    counts: { ...NO_COUNTS, annotations, values, refs, losses },
  };
}

type LossPart = Pick<MigrationLoss, 'reason' | 'field' | 'rowId' | 'value'>;

/**
 * Renames the key at the top level or, in the same object or table, in each object or row. An empty `from` value
 * does not overwrite a filled destination (the destination stays and `from` goes out without a loss);
 * a filled destination different from a filled `from` is overwritten, with a loss.
 */
function renameInPlace(
  values: TypedValues,
  from: Target,
  to: Target,
  loss: (part: LossPart) => void,
): CellsResult {
  const toKey = to.key;
  const fromKey = from.key;
  const rename = (
    record: { readonly [key: string]: JsonValue },
    rowId: string | undefined,
  ): { [key: string]: JsonValue } | null => {
    if (!(fromKey in record)) return null;
    const { [fromKey]: moved, ...rest } = record;
    const old = rest[toKey];
    if (isNothingToLose(moved) && !isNothingToLose(old)) return rest;
    if (!isNothingToLose(old) && !sameJson(old, moved)) {
      loss({
        reason: 'overwritten-value',
        field: targetName(to),
        ...(rowId !== undefined ? { rowId } : {}),
        value: old as JsonValue,
      });
    }
    return { ...rest, [toKey]: moved as JsonValue };
  };
  return inContainers(values, from.parents, (holder, rowId) => {
    const next = rename(holder, rowId);
    return next ? { values: next, changed: 1 } : { values: holder, changed: 0 };
  });
}

function removeField(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'remove-field' }>,
): StepResult {
  const target = parseTarget(step.field);
  const losses: MigrationLoss[] = [];
  return mapAnnotations(p, specId, step.type, losses, (a) =>
    editCells(a.values ?? {}, target, (value, rowId) => {
      if (!isNothingToLose(value)) {
        losses.push({
          reason: 'removed-field',
          ...lossBase(a, step.type),
          field: targetName(target),
          ...(rowId !== undefined ? { rowId } : {}),
          value: value as JsonValue,
        });
      }
      return { drop: true };
    }),
  );
}

function mapValues(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'map-values' }>,
): StepResult {
  const target = parseTarget(step.field);
  return mapAnnotations(p, specId, step.type, [], (a) =>
    editCells(a.values ?? {}, target, (value) =>
      typeof value === 'string' &&
      Object.hasOwn(step.values, value) &&
      step.values[value] !== value
        ? { set: step.values[value] as string }
        : undefined,
    ),
  );
}

/** The field or column at `path` below `fields`, through tables and objects; `null` when a step does not exist. */
function memberAt(
  fields: readonly SpecColumn[],
  path: readonly string[],
): SpecColumn | null {
  const [key, ...rest] = path;
  const found = fields.find((f) => f.key === key);
  if (!found) return null;
  if (rest.length === 0) return found;
  if (found.type === 'table') return memberAt(found.columns, rest);
  return found.type === 'object' ? memberAt(found.fields, rest) : null;
}

/** The simple field or column `target` of the type in the new version, if it exists and is simple. */
function simpleFieldIn(
  next: Spec,
  typeId: string,
  target: Target,
): SpecSimpleColumn | null {
  const type = findTypeInSpec(next, typeId)?.type;
  if (!type) return null;
  const found = memberAt(type.fields, [...target.parents, target.key]);
  // A `table`, `ref` or `object` holds no simple value: a step on it has no simple field to check.
  return found &&
    found.type !== 'ref' &&
    found.type !== 'table' &&
    found.type !== 'object'
    ? found
    : null;
}

/** A linked field stored empty that its style sets is not empty (`resolvedValues`): filling it would override it. */
function followsStyle(
  p: Project,
  a: Annotation,
  field: SpecSimpleColumn | null,
): boolean {
  const style = field ? styleOf(p, a) : undefined;
  return !!style && !!field && styleLinkedValue(style, field) !== undefined;
}

/**
 * Where a step's field ends in the version the project goes to: the later steps of the chain can rename the type or
 * the field (or a table or object above it), and only that place has the final type to check a value against.
 */
function finalPlace(
  later: readonly SpecMigrationStep[],
  type: string,
  field: string,
): { type: string; field: string } {
  let place = { type, field };
  for (const s of later) {
    if (s.op === 'rename-type' && s.from === place.type) place = { ...place, type: s.to };
    if (s.op === 'rename-field' && s.type === place.type) {
      place = { ...place, field: renamedRef(place.field, s.from, s.to) };
    }
  }
  return place;
}

/** `ref` after `from` became `to`: itself, or a path below it. */
const renamedRef = (ref: string, from: string, to: string): string =>
  ref === from || ref.startsWith(`${from}.`) ? to + ref.slice(from.length) : ref;

function fillField(
  p: Project,
  specId: string,
  next: Spec,
  step: Extract<SpecMigrationStep, { op: 'fill-field' }>,
  later: readonly SpecMigrationStep[],
): StepResult {
  const target = parseTarget(step.field);
  const place = finalPlace(later, step.type, step.field);
  const field = simpleFieldIn(next, place.type, parseTarget(place.field));
  const losses: MigrationLoss[] = [];
  // A style sets top-level fields only: a row's or an object's cell never follows one.
  // The values and the styles still use this step's key, not the final one.
  const linked =
    field && target.parents.length === 0 ? { ...field, key: target.key } : null;
  return mapAnnotations(p, specId, step.type, losses, (a) =>
    editCells(a.values ?? {}, target, (value, rowId) => {
      if (isEmptyValue(value))
        return followsStyle(p, a, linked) ? undefined : { set: step.default };
      // Only what is worth nothing in the field's type is replaced; `unknown-option` stays pending.
      if (field && checkSimpleValue(field, value as JsonValue) === 'invalid-value') {
        losses.push({
          reason: 'replaced-value',
          ...lossBase(a, step.type),
          field: targetName(target),
          ...(rowId !== undefined ? { rowId } : {}),
          value: value as JsonValue,
        });
        return { set: step.default };
      }
      return undefined;
    }),
  );
}

function matchesWhenValue(
  stored: JsonValue | undefined,
  want: CopyFieldWhenValue,
): boolean {
  if (Array.isArray(want)) return want.some((w) => matchesWhenValue(stored, w));
  if (typeof want === 'number') {
    if (typeof stored === 'number') return stored === want;
    return typeof stored === 'string' && stored.trim() !== '' && Number(stored) === want;
  }
  return stored === want;
}

export function matchesWhen(
  values: TypedValues,
  when: CopyFieldWhen | undefined,
): boolean {
  if (!when) return true;
  return Object.entries(when).every(([key, want]) => {
    const stored = values[key];
    return !isEmptyValue(stored) && matchesWhenValue(stored, want);
  });
}

function copyCells(values: TypedValues, from: Target, to: Target): CellsResult {
  // The check keeps `copy-field` to two fields in the same row scope, so every table of both paths is in their
  // common prefix: the walk branches over the rows there, and below it there are only objects.
  let common = 0;
  while (
    common < from.parents.length &&
    common < to.parents.length &&
    from.parents[common] === to.parents[common]
  ) {
    common++;
  }
  const fromPath = [...from.parents.slice(common), from.key];
  const toPath = [...to.parents.slice(common), to.key];
  return inContainers(values, from.parents.slice(0, common), (holder) => {
    const source = getIn(holder, fromPath);
    if (isEmptyValue(source) || !isEmptyValue(getIn(holder, toPath))) {
      return { values: holder, changed: 0 };
    }
    return {
      values: setIn(holder, toPath, source as JsonValue) as TypedValues,
      changed: 1,
    };
  });
}

function copyField(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'copy-field' }>,
): StepResult {
  const from = parseTarget(step.from);
  const to = parseTarget(step.to);
  return mapAnnotations(p, specId, step.type, [], (a) => {
    const values = a.values ?? {};
    return matchesWhen(values, step.when)
      ? copyCells(values, from, to)
      : { values, changed: 0 };
  });
}

type FieldToMarkingStep = Extract<SpecMigrationStep, { op: 'field-to-marking' }>;

/** What the field's value is as the marking's `property`, or `undefined` when it is not one of its set. */
function markingPropertyValue(
  step: FieldToMarkingStep,
  value: JsonValue | undefined,
): string | number | boolean | undefined {
  if (step.property === 'weight') return isChildWeight(value) ? value : undefined;
  if (step.property === 'span') return isChildSpan(value) ? value : undefined;
  if (step.property === 'weightFill') return weightFillValue(step, value);
  if (typeof value !== 'string') return undefined;
  const mapped = step.values?.[value] ?? value;
  return isChildAlign(mapped) ? mapped : undefined;
}

/** A `boolean` field's value, or an `enum` option through `values` to "true" or "false"; `undefined` otherwise. */
function weightFillValue(
  step: FieldToMarkingStep,
  value: JsonValue | undefined,
): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return undefined;
  const mapped = step.values?.[value];
  return mapped === 'true' ? true : mapped === 'false' ? false : undefined;
}

/** What the step does with one value: the value to write to the marking (when it has none) and whether it is lost. */
function markingOutcome(
  step: FieldToMarkingStep,
  marking: Marking | undefined,
  value: JsonValue | undefined,
): { readonly write?: string | number | boolean; readonly lost: boolean } {
  const moved = markingPropertyValue(step, value);
  const current = marking?.[step.property];
  if (marking !== undefined && moved !== undefined && current === undefined) {
    return { write: moved, lost: false };
  }
  return { lost: !isNothingToLose(value) && (moved === undefined || current !== moved) };
}

/**
 * `field-to-marking` (stage #5491, A6, decision 25): the value of `field` becomes the marking's `property` and leaves
 * the annotation (the step covers the field's `removed-field` break like `remove-field`). It fills in and never
 * overwrites: a marking that already has the key keeps it, and the value is a loss only when it differs from it or is
 * not one of the property's set.
 */
function fieldToMarking(
  p: Project,
  specId: string,
  step: FieldToMarkingStep,
): StepResult {
  const losses: MigrationLoss[] = [];
  const index = projectIndex(p);
  const markings = new Map<string, Marking>();
  const written = new Set<string>();
  const result = mapAnnotations(p, specId, step.type, losses, (a) => {
    const values = a.values ?? {};
    if (!Object.hasOwn(values, step.field)) return { values, changed: 0 };
    const { [step.field]: value, ...rest } = values;
    const marking = markings.get(a.markingId) ?? index.markings.get(a.markingId);
    const outcome = markingOutcome(step, marking, value);
    if (marking !== undefined && outcome.write !== undefined) {
      markings.set(a.markingId, { ...marking, [step.property]: outcome.write });
      written.add(a.markingId);
    }
    if (outcome.lost) {
      losses.push({
        reason: 'removed-field',
        ...lossBase(a, step.type),
        field: step.field,
        value: value as JsonValue,
      });
    }
    return { values: rest, changed: 1 };
  });
  if (written.size === 0) return result;
  const list = result.project.markings.map((m) =>
    written.has(m.id) ? (markings.get(m.id) ?? m) : m,
  );
  return { ...result, project: { ...result.project, markings: list } };
}

/** Applies `change` to the annotations with `values` of the step's type and adds up what changed. */
function mapAnnotations(
  p: Project,
  specId: string,
  typeId: string,
  losses: readonly MigrationLoss[],
  change: (a: Annotation) => CellsResult,
): StepResult {
  let annotations = 0;
  let values = 0;
  const list = p.annotations.map((a) => {
    if (!a.values || !isOfType(a, specId, typeId)) return a;
    const result = change(a);
    if (result.changed === 0) return a;
    annotations++;
    values += result.changed;
    return withValues(a, result.values);
  });
  return {
    project: annotations === 0 ? p : { ...p, annotations: list },
    counts: { ...NO_COUNTS, annotations, values, losses },
  };
}

// ---------------------------------------------------------------------------
// custom-columns and section-rows (stage #5100, decision 21)

/** What a step changed in one holder (an annotation or a style): its values, its columns and the cells it touched. */
interface HolderChange {
  readonly values: TypedValues;
  readonly columns?: TableColumns;
  readonly changed: number;
}

type CustomColumnsStep = Extract<SpecMigrationStep, { op: 'custom-columns' }>;
type SectionRowsStep = Extract<SpecMigrationStep, { op: 'section-rows' }>;

/** The holder's rows of `field`, or `null` when it holds no list. */
function rowsOf(values: TypedValues, field: string): readonly JsonValue[] | null {
  const rows = values[field];
  return Array.isArray(rows) ? rows : null;
}

/** The old type's table column named `key` (the version the project applied), `undefined` when it is not known. */
function oldColumn(p: Project, specId: string, step: CustomColumnsStep, key: string) {
  const old = p.specializations.find((s) => s.id === specId)?.spec;
  const type = old ? findTypeInSpec(old, step.type)?.type : undefined;
  const table = type?.fields.find((f) => f.key === step.field);
  return table?.type === 'table' ? table.columns.find((c) => c.key === key) : undefined;
}

/** The new version's declared columns of the table, as stored columns. */
function declaredColumns(next: Spec, step: CustomColumnsStep): TableColumn[] {
  const type = findTypeInSpec(next, step.type)?.type;
  const table = type?.fields.find((f) => f.key === step.field);
  if (table?.type !== 'table') return [];
  return table.columns.map((c) => ({
    id: c.key,
    name: c.label ?? c.key,
    type: c.type === 'number' ? 'number' : 'string',
  }));
}

/** `true` if some row has a filled cell under `id`. */
const hasData = (rows: readonly JsonValue[], id: string): boolean =>
  rows.some((r) => isRecord(r) && !isEmptyValue(r[id]));

const keyOf = (item: CustomColumnsStep['columns'][number]): string =>
  typeof item === 'string' ? item : item.key;

/** The listed column as a stored one: the old column gives its name and type; a boolean item is a boolean. */
function listedColumn(
  p: Project,
  specId: string,
  step: CustomColumnsStep,
  item: CustomColumnsStep['columns'][number],
  rows: readonly JsonValue[],
): TableColumn {
  const key = keyOf(item);
  const old = oldColumn(p, specId, step, key);
  const name = old?.label ?? key;
  if (typeof item !== 'string') return { id: key, name, type: 'boolean' };
  const numeric =
    old !== undefined
      ? old.type === 'number'
      : rows.every(
          (r) => !isRecord(r) || isEmptyValue(r[key]) || typeof r[key] === 'number',
        );
  return { id: key, name, type: numeric ? 'number' : 'string' };
}

/** The rows with the boolean columns' cells converted (equal to the text: true; another filled one: false; empty: dropped). */
function booleanCells(
  rows: readonly JsonValue[],
  booleans: ReadonlyMap<string, string>,
): { rows: JsonValue[]; changed: number } {
  let changed = 0;
  const next = rows.map((r): JsonValue => {
    if (!isRecord(r)) return r;
    let row: { [key: string]: JsonValue } | null = null;
    for (const [id, text] of booleans) {
      if (!(id in r)) continue;
      row ??= { ...r };
      if (isEmptyValue(r[id])) delete row[id];
      else row[id] = r[id] === text;
      changed++;
    }
    return row ?? r;
  });
  return { rows: next, changed };
}

/**
 * The rows without the empty cells of the listed columns: a column the table no longer declares leaves no `null`
 * cell behind (it would read as an `unknown-field` pending item), and an empty cell holds no value to lose.
 */
function dropEmptyCells(
  rows: readonly JsonValue[],
  keys: ReadonlySet<string>,
): { rows: JsonValue[]; dropped: number } {
  let dropped = 0;
  const next = rows.map((r): JsonValue => {
    if (!isRecord(r)) return r;
    const empty = Object.keys(r).filter((k) => keys.has(k) && isEmptyValue(r[k]));
    if (empty.length === 0) return r;
    dropped += empty.length;
    return Object.fromEntries(Object.entries(r).filter(([k]) => !empty.includes(k)));
  });
  return { rows: next, dropped };
}

function customColumnsIn(
  p: Project,
  next: Spec,
  step: CustomColumnsStep,
  a: Annotation,
): HolderChange | null {
  const rows = a.values ? rowsOf(a.values, step.field) : null;
  if (!a.values || rows === null || a.columns?.[step.field] !== undefined) return null;
  const declared = declaredColumns(next, step);
  const gone = step.columns.filter((item) => !declared.some((d) => d.id === keyOf(item)));
  const items = gone.filter((item) => hasData(rows, keyOf(item)));
  const booleans = new Map(
    items.flatMap((item) =>
      typeof item === 'string' ? [] : [[item.key, item.true] as const],
    ),
  );
  const converted = booleanCells(rows, booleans);
  const cleaned = dropEmptyCells(converted.rows, new Set(gone.map(keyOf)));
  const values =
    converted.changed + cleaned.dropped === 0
      ? a.values
      : { ...a.values, [step.field]: cleaned.rows };
  if (items.length === 0) {
    return values === a.values
      ? null
      : { values, changed: converted.changed + cleaned.dropped };
  }
  const listed = items.map((item) => listedColumn(p, next.id, step, item, rows));
  return {
    values,
    columns: { ...a.columns, [step.field]: [...declared, ...listed] },
    changed: converted.changed + cleaned.dropped,
  };
}

/** The row as a section row, or `null` when it stays a data row. */
function sectionOf(row: JsonValue, step: SectionRowsStep): JsonValue | null {
  if (!isRecord(row) || typeof row._id !== 'string') return null;
  const title = row[step.column];
  if (typeof title !== 'string' || !title.startsWith(step.prefix)) return null;
  const others = Object.entries(row).filter(([k]) => k !== '_id' && k !== step.column);
  if (others.some(([, v]) => !isEmptyValue(v))) return null;
  const text = title.slice(step.prefix.length).trim();
  return text === '' ? null : { _id: row._id, _section: text };
}

function sectionRowsIn(step: SectionRowsStep, a: Annotation): HolderChange | null {
  const rows = a.values ? rowsOf(a.values, step.field) : null;
  if (!a.values || rows === null) return null;
  let changed = 0;
  const next = rows.map((r): JsonValue => {
    const section = sectionOf(r, step);
    if (section !== null) changed++;
    return section ?? r;
  });
  if (changed === 0) return null;
  return { values: { ...a.values, [step.field]: next }, changed };
}

/** Applies `change` to the annotations of the type and adds up the holders that changed and the cells they touched. */
function mapHolders(
  p: Project,
  specId: string,
  typeId: string,
  change: (a: Annotation) => HolderChange | null,
): StepResult {
  let annotations = 0;
  let values = 0;
  const list = p.annotations.map((a) => {
    if (!isOfType(a, specId, typeId)) return a;
    const result = change(a);
    if (result === null) return a;
    annotations++;
    values += result.changed;
    return {
      ...a,
      values: result.values,
      ...(result.columns !== undefined ? { columns: result.columns } : {}),
    };
  });
  return {
    project: annotations === 0 ? p : { ...p, annotations: list },
    counts: { ...NO_COUNTS, annotations, values },
  };
}

/**
 * Applies `change` to the children of the specialization's annotations whose current type is `ownerType`; the
 * child that `change` returns equal (or `null`) stays as it is. Counts the changed children.
 */
function changeChildren(
  p: Project,
  specId: string,
  ownerType: string,
  change: (child: Annotation) => Annotation | null,
  losses: readonly MigrationLoss[] = [],
): StepResult {
  const owners = new Set(
    p.annotations.filter((a) => isOfType(a, specId, ownerType)).map((a) => a.id),
  );
  let annotations = 0;
  let unlinked = 0;
  const list = p.annotations.map((a) => {
    if (a.parentAnnotationId === null || !owners.has(a.parentAnnotationId)) return a;
    const changed = change(a);
    if (!changed) return a;
    annotations++;
    if (changed.parentAnnotationId === null) unlinked++;
    return changed;
  });
  return {
    project: annotations === 0 ? p : { ...p, annotations: list },
    counts: { ...NO_COUNTS, annotations, unlinked, losses },
  };
}

function renameRole(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'rename-role' }>,
): StepResult {
  return changeChildren(p, specId, step.type, (child) =>
    child.parentRole === step.from && step.from !== step.to
      ? { ...child, parentRole: step.to }
      : null,
  );
}

function removeRole(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'remove-role' }>,
): StepResult {
  const unlink = step.mode === 'unlink';
  const losses: MigrationLoss[] = [];
  return changeChildren(
    p,
    specId,
    step.type,
    (child) => {
      if (child.parentRole !== step.role) return null;
      losses.push({
        reason: unlink ? 'unlinked' : 'cleared-role',
        ...lossBase(child, child.type?.typeId ?? ''),
        role: step.role,
      });
      return unlink
        ? { ...child, parentAnnotationId: null, parentRole: null }
        : { ...child, parentRole: null };
    },
    losses,
  );
}

function setRole(
  p: Project,
  specId: string,
  step: Extract<SpecMigrationStep, { op: 'set-role' }>,
): StepResult {
  const { childType } = step;
  return changeChildren(p, specId, step.type, (child) => {
    if (child.parentRole !== null) return null;
    if (childType !== undefined && !isOfType(child, specId, childType)) return null;
    return { ...child, parentRole: step.role };
  });
}

type RoleStep = Extract<
  SpecMigrationStep,
  { op: 'rename-role' | 'remove-role' | 'set-role' }
>;

const isRoleStep = (step: SpecMigrationStep): step is RoleStep =>
  step.op === 'rename-role' || step.op === 'remove-role' || step.op === 'set-role';

/** The role steps (`formatVersion` 12), which act on the owner's children. */
function runRoleStep(p: Project, specId: string, step: RoleStep): StepResult {
  switch (step.op) {
    case 'rename-role':
      return renameRole(p, specId, step);
    case 'remove-role':
      return removeRole(p, specId, step);
    case 'set-role':
      return setRole(p, specId, step);
  }
}

/** `custom-columns` and `section-rows` (stage #5100): the holders of the type whose rows change. */
function runColumnStep(
  p: Project,
  next: Spec,
  step: CustomColumnsStep | SectionRowsStep,
): StepResult {
  return mapHolders(p, next.id, step.type, (a) =>
    step.op === 'custom-columns'
      ? customColumnsIn(p, next, step, a)
      : sectionRowsIn(step, a),
  );
}

function runAnnotationStep(
  p: Project,
  next: Spec,
  step: SpecMigrationStep,
  options: ConvertOptions,
  later: readonly SpecMigrationStep[] = [],
): StepResult {
  if (isRoleStep(step)) return runRoleStep(p, next.id, step);
  switch (step.op) {
    case 'rename-type':
      return renameType(p, next.id, step);
    case 'remove-type':
      return removeType(p, next.id, step, options);
    case 'rename-field':
      return renameField(p, next.id, step);
    case 'remove-field':
      return removeField(p, next.id, step);
    case 'map-values':
      return mapValues(p, next.id, step);
    case 'fill-field':
      return fillField(p, next.id, next, step, later);
    case 'copy-field':
      return copyField(p, next.id, step);
    default:
      return runRestStep(p, next, step, options);
  }
}

/** `add-field`, `field-to-marking` and the column steps. */
const newIdOf = (options: ConvertOptions): (() => string) =>
  options.newId ?? (() => crypto.randomUUID());

function runRestStep(
  p: Project,
  next: Spec,
  step: Extract<
    SpecMigrationStep,
    {
      op:
        | 'add-field'
        | 'field-to-marking'
        | 'custom-columns'
        | 'section-rows'
        | 'rows-to-children'
        | 'fields-to-children'
        | 'fields-to-anchor';
    }
  >,
  options: ConvertOptions,
): StepResult {
  if (isChildStep(step)) return runChildStep(p, next, step, newIdOf(options));
  if (step.op === 'field-to-marking') return fieldToMarking(p, next.id, step);
  // `add-field`: the field enters, or comes back; no value moves (an earlier `remove-field` already cleared the old ones).
  if (step.op === 'add-field') return { project: p, counts: NO_COUNTS };
  return runColumnStep(p, next, step);
}

/** The styles of the specialization as annotations of no marking, so a field step reads and writes their values. */
function stylesAsAnnotations(styles: readonly Style[]): Annotation[] {
  return styles.map((style) => ({
    id: style.id,
    markingId: '',
    layerId: '',
    name: null,
    parentAnnotationId: null,
    parentRole: null,
    type: style.type,
    values: style.values,
    ...(style.columns ? { columns: style.columns } : {}),
    entries: [],
  }));
}

/**
 * The step over the type styles of the specialization (decision 21): `rename-type` moves a style to the new type id,
 * `remove-type` removes it, and the field steps (`rename-field`, `copy-field`, `remove-field`, `add-field`,
 * `map-values`) rewrite the style values like an annotation's; `field-to-marking` takes the field off a style like
 * `remove-field` (a style has no marking to move it to, and the field left the type). `fill-field` and the role steps do not touch a style:
 * it holds only what it sets.
 */
function runStyleStep(
  p: Project,
  next: Spec,
  step: SpecMigrationStep,
  options: ConvertOptions,
): Project {
  const own = (p.styles ?? []).filter((s) => s.type.specId === next.id);
  if (own.length === 0 || step.op === 'fill-field' || isRoleStep(step)) return p;
  if (step.op === 'rename-type' || step.op === 'remove-type') {
    const from = step.op === 'rename-type' ? step.from : step.type;
    const styles = (p.styles ?? []).flatMap((s): Style[] => {
      if (s.type.specId !== next.id || s.type.typeId !== from) return [s];
      return step.op === 'remove-type'
        ? []
        : [{ ...s, type: { ...s.type, typeId: step.to } }];
    });
    return withStyles(p, styles);
  }
  const probe: Project = { ...p, annotations: stylesAsAnnotations(own) };
  const moved = new Map(
    runAnnotationStep(probe, next, step, options).project.annotations.map((a) => [
      a.id,
      a,
    ]),
  );
  return withStyles(
    p,
    (p.styles ?? []).map((s) => {
      const after = moved.get(s.id);
      if (!after?.values || s.type.specId !== next.id) return s;
      const { columns: _old, ...base } = s;
      void _old;
      const columns = after.columns ?? s.columns;
      return columns === undefined
        ? { ...base, values: after.values }
        : { ...base, values: after.values, columns };
    }),
  );
}

/**
 * The type styles after a step that creates markings: the keys it consumed leave them, and a non-empty one is a
 * `removed-field` loss (a style has no marking to carry it to).
 */
function runChildStyleStep(
  p: Project,
  next: Spec,
  step: ChildStep,
  options: ConvertOptions,
): { project: Project; losses: MigrationLoss[] } {
  const own = (p.styles ?? []).filter(
    (s) => s.type.specId === next.id && s.type.typeId === step.type,
  );
  const losses = own.flatMap((style) =>
    consumedKeys(step).flatMap((key): MigrationLoss[] => {
      const value = style.values[key];
      return value === undefined || isNothingToLose(value)
        ? []
        : [
            {
              reason: 'removed-field',
              annotationId: style.id,
              markingId: '',
              typeId: step.type,
              field: key,
              value,
            },
          ];
    }),
  );
  const project = consumedKeys(step).reduce(
    (q, field) =>
      runStyleStep(q, next, { op: 'remove-field', type: step.type, field }, options),
    p,
  );
  return { project, losses };
}

function runStep(
  p: Project,
  next: Spec,
  step: SpecMigrationStep,
  options: ConvertOptions,
  later: readonly SpecMigrationStep[],
): StepResult {
  if (!isChildStep(step)) {
    const result = runAnnotationStep(p, next, step, options, later);
    return { ...result, project: runStyleStep(result.project, next, step, options) };
  }
  const result = runChildStep(
    p,
    next,
    step,
    options.newId ?? (() => crypto.randomUUID()),
  );
  const styles = runChildStyleStep(result.project, next, step, options);
  return {
    ...result,
    project: styles.project,
    counts: {
      ...result.counts,
      losses: [...result.counts.losses, ...styles.losses],
    },
  };
}

/**
 * Runs the migrations declared by `next` for a project that applied version `from`:
 * the steps of the `from → next.version` chain, in order. Returns the migrated project and the report
 * per step. Does not swap the applied specialization or the layers (`updateSpecialization`).
 */
export function runLibraryMigrations(
  p: Project,
  next: Spec,
  from: number,
  options: ConvertOptions = {},
): MigrationRun {
  const reports: MigrationStepReport[] = [];
  const created: CreatedMarking[] = [];
  let project = p;
  const chain = migrationChain(next, from) ?? [];
  const all = chain.flatMap((migration) => migration.steps);
  let at = 0;
  for (const migration of chain) {
    migration.steps.forEach((step, index) => {
      const result = runStep(project, next, step, options, all.slice(++at));
      project = result.project;
      created.push(...(result.created ?? []));
      reports.push({
        from: migration.from,
        to: migration.to,
        index,
        step,
        ...result.counts,
      });
    });
  }
  return {
    project,
    steps: reports,
    losses: reports.flatMap((r) => r.losses),
    created,
  };
}
