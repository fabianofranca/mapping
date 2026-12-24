import type { z } from 'zod';
import { addSpecIssue, specMsg, type SpecMsg } from './specIssueCode';
import type { CopyFieldWhen, RawField, SpecMigrationStep } from './spec';
import { resolveTypeItems, type ChildClauseLike } from './specChildren';
import { NESTING_MAX_DEPTH } from './nestingDepth';
import { isColorValue, isIconValue } from './specStyles';
import { WEIGHT_FILL_VALUES } from './specPlatformLayout';
import { CHILD_ALIGN_VALUES } from './types';

// Checks of the `migrations` that a single file allows: versions, unique `from` and, in each step,
// the new side exists and the old side no longer exists. A step's field key is `key` (top-level
// field) or a dotted path through tables and objects (`table.column`, `variant.category`,
// `items.price.amount`; decision 19 of #4119 and decision 22 of #4557): every part before the last is a `table` or an
// `object` of the previous one, up to `NESTING_MAX_DEPTH` levels. Whether the old side existed in the previous version
// is a matter for `diffSpecs`, which compares two versions.
//
// Each step is checked against the types **at its own `to`** (stage #2829, decision 9): the types
// of the file are those of the current `version`, and the ones before are rebuilt backwards by
// undoing the steps of each migration, last first (`add-field` takes the field out, `remove-field`
// puts a placeholder back, the renames go back). A placeholder passes the existence checks and its
// values are not checked: nothing is known of its shape. With a broken chain (no migration starts
// at the `to`), the migration is checked against the types of the file, as before.

type Path = (string | number)[];

/** Adds an error at `migrations[i].steps[j].<key>`. */
export type StepAdd = (key: string | Path, message: string | SpecMsg) => void;

/** The first `formatVersion` with the `add-field` step. */
export const ADD_FIELD_VERSION = 24;
/** The first `formatVersion` with the role steps. */
const ROLE_STEPS_VERSION = 12;
/** The first `formatVersion` with the `copy-field` step. */
const COPY_FIELD_VERSION = 19;

/** What the checks read from the specialization's code, which this module does not import. */
export interface MigrationHelpers {
  /** The member `key` of a `table` (its column) or an `object` (its inner field), read like the fields; `undefined` if none. */
  readonly columnOf: (container: RawField, key: string) => RawField | undefined;
  /** Why `value` does not work as the value of a field of this type; `undefined` if it works. */
  readonly valueProblem: (
    type: RawField['type'],
    options: readonly string[] | undefined,
    value: unknown,
  ) => string | undefined;
  /** The field is of the removed type (`REMOVED_FIELD_TYPE`): it is not part of the types. */
  readonly isRemoved: (field: RawField) => boolean;
  /** `SPEC_FIELD_RESOURCES_FORMAT_VERSION`: from it a `map-values` step may carry a field that is a `color`. */
  readonly resourcesVersion: number;
  /** `SPEC_VALUE_MAPPING_FORMAT_VERSION`: from it a `map-values` step may carry a field that is an `icon`. */
  readonly valueMappingVersion: number;
  /** `SPEC_CHILD_LAYOUT_FORMAT_VERSION`: from it the `field-to-marking` step is allowed. */
  readonly childLayoutVersion: number;
  /** `SPEC_CHILD_MARKINGS_FORMAT_VERSION`: from it the steps that create markings are allowed. */
  readonly childMarkingsVersion: number;
  /** `SPEC_WEIGHT_FILL_FORMAT_VERSION`: from it `field-to-marking` may move a field into `weightFill`. */
  readonly weightFillVersion: number;
}

interface MigrationLike {
  readonly from: number;
  readonly to: number;
  readonly steps: readonly SpecMigrationStep[];
}

/** A slot the type declares: what the steps that create markings read of it. */
interface SlotLike {
  readonly id: string;
  readonly accepts?:
    | readonly (
        string | (ChildClauseLike & { readonly except?: readonly string[] | undefined })
      )[]
    | undefined;
}

export interface MigrationSpec {
  readonly version: number;
  readonly formatVersion: number;
  readonly layers: readonly {
    readonly id: string;
    readonly annotationTypes: readonly {
      readonly id: string;
      readonly fields: readonly RawField[];
      readonly childRoles?: readonly { readonly id: string }[] | undefined;
      readonly groups?: readonly string[] | undefined;
      readonly allowedChildren?: readonly (string | ChildClauseLike)[] | undefined;
      readonly component?: string | undefined;
      readonly slots?: readonly SlotLike[] | undefined;
    }[];
  }[];
}

/** "only allowed with formatVersion N". */
function onlyFormat(version: number): SpecMsg {
  return specMsg('spec.onlyFormat', { version: String(version) });
}

// ─── The types at a version ───────────────────────────────────────────────────

/** A type as it was at a version: its fields by key and what is only a placeholder in them. */
interface TypeState {
  readonly fields: ReadonlyMap<string, RawField>;
  /** Keys (and `table.column`) put back by undoing a `remove-field`: they exist, their shape does not show. */
  readonly placeholders: ReadonlySet<string>;
  /** The whole type is a placeholder (undoing a `remove-type`): nothing is known of its fields. */
  readonly placeholder: boolean;
}
type Types = ReadonlyMap<string, TypeState>;
type MutableTypes = Map<string, TypeState>;

const PLACEHOLDER_TYPE: TypeState = {
  fields: new Map(),
  placeholders: new Set(),
  placeholder: true,
};

/** The field that stands for one whose shape is unknown (a placeholder): text. */
function unknownField(key: string): RawField {
  return { key, type: 'string' } as RawField;
}

/** type id → its fields (without the removed type) by key, in the file. */
function currentTypes(spec: MigrationSpec, h: MigrationHelpers): Types {
  const types: MutableTypes = new Map();
  for (const layer of spec.layers) {
    for (const type of layer.annotationTypes) {
      const live = type.fields.filter((f) => !h.isRemoved(f));
      types.set(type.id, {
        fields: new Map(live.map((f) => [f.key, f])),
        placeholders: new Set(),
        placeholder: false,
      });
    }
  }
  return types;
}

/**
 * A step's field key: `key` (top level) or a path through tables and objects (`table.column`,
 * `variant.category`, `items.price.amount`). `parents` are the enclosing tables and objects, from the top-level field.
 */
type FieldRef =
  | { kind: 'field' }
  | { kind: 'column'; parents: readonly string[]; column: string }
  | { kind: 'invalid'; message: SpecMsg };

/** The dotted path of the parents of a step's field (`variations.options`). */
const parentsPath = (parents: readonly string[]): string => parents.join('.');

function parseFieldRef(ref: string): FieldRef {
  const parts = ref.split('.');
  if (parts.length === 1) return { kind: 'field' };
  // The last parent is at most level `NESTING_MAX_DEPTH`, so a path has at most one part more.
  if (parts.length > NESTING_MAX_DEPTH + 1) {
    return {
      kind: 'invalid',
      message: specMsg('spec.fieldRefTooDeep', { ref, max: NESTING_MAX_DEPTH }),
    };
  }
  if (parts.some((part) => part === '')) {
    return { kind: 'invalid', message: specMsg('spec.fieldRefEmptyPart', { ref }) };
  }
  return { kind: 'column', parents: parts.slice(0, -1), column: parts.at(-1) ?? '' };
}

/** Some parent of the path (or the path's top field) is a placeholder: nothing is known below it. */
function placeholderAbove(
  placeholders: ReadonlySet<string>,
  parents: readonly string[],
): boolean {
  return parents.some((_, i) => placeholders.has(parentsPath(parents.slice(0, i + 1))));
}

/** A raw `table` or `object`: the fields that hold members. */
const isRawContainer = (raw: unknown): boolean =>
  typeof raw === 'object' &&
  raw !== null &&
  ['table', 'object'].includes((raw as { type?: unknown }).type as string);

const hasKey = (raw: unknown, key: string): boolean =>
  typeof raw === 'object' && raw !== null && (raw as { key?: unknown }).key === key;

/** The raw members of a container: a `table`'s columns or an `object`'s inner fields. */
const membersOf = (container: RawField): readonly unknown[] =>
  (container.type === 'object' ? container.fields : container.columns) ?? [];

/** The `table` or `object` with its raw members changed by `change`. */
function withMembers(
  container: RawField,
  change: (members: readonly unknown[]) => readonly unknown[],
): RawField {
  if (container.type === 'table') {
    return { ...container, columns: [...change(container.columns ?? [])] };
  }
  return container.type === 'object'
    ? { ...container, fields: [...change(container.fields ?? [])] }
    : container;
}

/** The same, in the nested `table` or `object` member that `nested` names (the path below `container`). */
function withMembersAt(
  container: RawField,
  nested: readonly string[],
  change: (members: readonly unknown[]) => readonly unknown[],
): RawField {
  const [head, ...rest] = nested;
  if (head === undefined) return withMembers(container, change);
  return withMembers(container, (members) =>
    members.map((m) =>
      hasKey(m, head) && isRawContainer(m)
        ? withMembersAt(m as RawField, rest, change)
        : m,
    ),
  );
}

/** The raw nested `table` or `object` that `nested` names inside `container`; `undefined` if the path does not lead to one. */
function containerAt(
  container: RawField,
  nested: readonly string[],
): RawField | undefined {
  let current: RawField | undefined = container;
  for (const name of nested) {
    const found: unknown =
      current === undefined ? undefined : membersOf(current).find((m) => hasKey(m, name));
    current = isRawContainer(found) ? (found as RawField) : undefined;
  }
  return current;
}

/** Clones the type's state, to change it. */
function clone(state: TypeState): {
  fields: Map<string, RawField>;
  placeholders: Set<string>;
  placeholder: boolean;
} {
  return {
    fields: new Map(state.fields),
    placeholders: new Set(state.placeholders),
    placeholder: state.placeholder,
  };
}

/** Undoes `add-field`: the field (or column) was not there before. */
function dropField(state: TypeState, key: string): TypeState {
  const ref = parseFieldRef(key);
  const next = clone(state);
  if (ref.kind === 'field') {
    next.fields.delete(key);
  } else if (ref.kind === 'column') {
    const [top = '', ...nested] = ref.parents;
    const container = next.fields.get(top);
    if (container) {
      next.fields.set(
        top,
        withMembersAt(container, nested, (members) =>
          members.filter((m) => !hasKey(m, ref.column)),
        ),
      );
    }
  }
  next.placeholders.delete(key);
  return next;
}

/** Undoes `remove-field`: the field (or column) was there before, with a shape that does not show. */
function putBackField(state: TypeState, key: string): TypeState {
  const ref = parseFieldRef(key);
  const next = clone(state);
  if (ref.kind === 'field') {
    if (!next.fields.has(key)) {
      next.fields.set(key, unknownField(key));
      next.placeholders.add(key);
    }
    return next;
  }
  if (ref.kind === 'invalid' || placeholderAbove(next.placeholders, ref.parents)) {
    return state;
  }
  const [top = '', ...nested] = ref.parents;
  const container = next.fields.get(top);
  if (container === undefined) {
    next.fields.set(top, unknownField(top));
    next.placeholders.add(top);
  } else if (isRawContainer(container)) {
    next.fields.set(
      top,
      putBackIn(container, nested, ref.column, [top], next.placeholders),
    );
  }
  return next;
}

/**
 * Puts the member back in the container `container` (reached by `path`) below `nested`: a missing level, or the
 * member, comes back as a placeholder, recorded by its dotted path.
 */
function putBackIn(
  container: RawField,
  nested: readonly string[],
  column: string,
  path: readonly string[],
  placeholders: Set<string>,
): RawField {
  const [head, ...rest] = nested;
  const name = head ?? column;
  const found: unknown = membersOf(container).find((m) => hasKey(m, name));
  if (found === undefined) {
    placeholders.add(parentsPath([...path, name]));
    return withMembers(container, (members) => [...members, unknownField(name)]);
  }
  if (head === undefined || !isRawContainer(found)) return container;
  const inner = putBackIn(found as RawField, rest, column, [...path, head], placeholders);
  return withMembers(container, (members) =>
    members.map((m) => (m === found ? inner : m)),
  );
}

/** Moves the field `to` back to the name `from`; a field that is not there comes back as a placeholder. */
function moveFieldBack(state: TypeState, from: string, to: string): TypeState {
  if (from === to) return state;
  const next = clone(state);
  const field = next.fields.get(to);
  const wasPlaceholder = next.placeholders.delete(to);
  next.fields.delete(to);
  if (field !== undefined) {
    next.fields.set(from, { ...field, key: from });
    if (wasPlaceholder) next.placeholders.add(from);
  } else if (!next.fields.has(from)) {
    next.fields.set(from, unknownField(from));
    next.placeholders.add(from);
  }
  return next;
}

/** Moves the member `to` of the container back to the name `from` (a missing one comes back as a placeholder). */
function moveColumnBack(
  state: TypeState,
  parents: readonly string[],
  from: string,
  to: string,
): TypeState {
  const next = clone(state);
  const [top = '', ...nested] = parents;
  const field = next.fields.get(top);
  if (
    field === undefined ||
    !isRawContainer(field) ||
    placeholderAbove(next.placeholders, parents)
  ) {
    return state;
  }
  const inner = containerAt(field, nested);
  if (inner === undefined) return state;
  const found = membersOf(inner).some((m) => hasKey(m, to));
  next.fields.set(
    top,
    withMembersAt(field, nested, (members) =>
      found
        ? members.map((m) => (hasKey(m, to) ? { ...(m as object), key: from } : m))
        : [...members, unknownField(from)],
    ),
  );
  const prefix = parentsPath(parents);
  const wasPlaceholder = next.placeholders.delete(`${prefix}.${to}`);
  if (wasPlaceholder || !found) next.placeholders.add(`${prefix}.${from}`);
  return next;
}

/** Undoes `rename-field from → to`. A rename that mixes a field with a column is already an error. */
function renameBack(state: TypeState, from: string, to: string): TypeState {
  const a = parseFieldRef(from);
  const b = parseFieldRef(to);
  if (a.kind === 'field' && b.kind === 'field') return moveFieldBack(state, from, to);
  if (
    a.kind === 'column' &&
    b.kind === 'column' &&
    parentsPath(a.parents) === parentsPath(b.parents)
  ) {
    return moveColumnBack(state, a.parents, a.column, b.column);
  }
  return state;
}

function editType(
  types: MutableTypes,
  id: string,
  change: (state: TypeState) => TypeState,
): void {
  const state = types.get(id);
  if (state !== undefined) types.set(id, change(state));
}

/** Undoes one step on `types` (the types after it become the types before it). */
function undoStep(types: MutableTypes, step: SpecMigrationStep): void {
  const consumed = markingKeys(step);
  if (consumed) {
    return editType(types, consumed.type, (s) => consumed.keys.reduce(putBackField, s));
  }
  switch (step.op) {
    case 'add-field':
      return editType(types, step.type, (s) => dropField(s, step.field));
    case 'rename-field':
      return editType(types, step.type, (s) => renameBack(s, step.from, step.to));
    case 'rename-type': {
      const renamed = types.get(step.to) ?? PLACEHOLDER_TYPE;
      types.delete(step.to);
      types.set(step.from, renamed);
      return;
    }
    case 'remove-type':
      if (!types.has(step.type)) types.set(step.type, PLACEHOLDER_TYPE);
      return;
    case 'custom-columns':
      // The listed columns were declared before the step: they come back as placeholders, like a `remove-field`'s.
      return editType(types, step.type, (s) =>
        step.columns.reduce(
          (state, item) =>
            putBackField(
              state,
              `${step.field}.${typeof item === 'string' ? item : item.key}`,
            ),
          s,
        ),
      );
    default:
      // `map-values`, `fill-field`, `copy-field` and the role steps change no type.
      return;
  }
}

/** The types before the migration, from the ones after it. */
function undoMigration(after: Types, steps: readonly SpecMigrationStep[]): Types {
  const types: MutableTypes = new Map(after);
  for (const step of [...steps].reverse()) undoStep(types, step);
  return types;
}

/**
 * The types at a version, or `undefined` when no chain of migrations leads from it to the current
 * version. The current version is the file's; the others are rebuilt, each from the migration that
 * starts at it, and kept.
 */
function typesByVersion(
  version: number,
  current: Types,
  migrations: readonly MigrationLike[],
): (at: number) => Types | undefined {
  const byFrom = new Map<number, MigrationLike>();
  for (const migration of migrations) {
    if (!byFrom.has(migration.from) && migration.to > migration.from) {
      byFrom.set(migration.from, migration);
    }
  }
  const known = new Map<number, Types | undefined>();
  const typesAt = (at: number): Types | undefined => {
    if (at === version) return current;
    if (known.has(at)) return known.get(at);
    const migration = byFrom.get(at);
    const after = migration === undefined ? undefined : typesAt(migration.to);
    const before =
      migration === undefined || after === undefined
        ? undefined
        : undoMigration(after, migration.steps);
    known.set(at, before);
    return before;
  };
  return typesAt;
}

// ─── Lookups in the types of a version ────────────────────────────────────────

/** What each step check reads: the types of its migration's `to` and where to report. */
interface StepEnv {
  readonly formatVersion: number;
  /** The types at the migration's `to`. */
  readonly types: Types;
  /** The types of the file (the role steps read these), and its roles by type. */
  readonly current: Types;
  readonly roles: ReadonlyMap<string, ReadonlySet<string>>;
  readonly h: MigrationHelpers;
  readonly add: StepAdd;
  /** The file, for what a type declares beyond its fields (`component`, `slots`). */
  readonly spec: MigrationSpec;
  /** A `remove-field` that a later `add-field` of the same field, in the same migration, brings back. */
  readonly readded: boolean;
  /** The keys the step consumes that a later `add-field` of the same migration brings back. */
  readonly readdedKeys: ReadonlySet<string>;
  /** The steps of the chain's later migrations and the rest of this one: they can rename or remove a type. */
  readonly later: readonly SpecMigrationStep[];
  /** The migration goes to the file's version, whose slots are the ones it declares. */
  readonly toCurrent: boolean;
  /** The `type`.`field` keys that a later `remove-field` of the same migration deletes (a `when` may read them). */
  readonly removedLater: ReadonlySet<string>;
}

/** The type exists in this version (the step deals with one of its fields). */
function typeHere(env: StepEnv, id: string): TypeState | undefined {
  const state = env.types.get(id);
  if (!state) env.add('type', specMsg('spec.typeNotInVersion', { typeId: id }));
  return state;
}

/** Nothing is known of this field's shape: a placeholder, or a member of a placeholder container or type. */
function shapeUnknown(state: TypeState, key: string): boolean {
  if (state.placeholder || state.placeholders.has(key)) return true;
  const ref = parseFieldRef(key);
  return ref.kind === 'column' && placeholderAbove(state.placeholders, ref.parents);
}

/** What a missing member of a container is called in the messages: a column of a table, a field of an object. */
function missingMember(
  container: RawField,
  key: string,
  path: string,
  typeId: string,
): SpecMsg {
  return container.type === 'object'
    ? specMsg('spec.notFieldOfObject', { key, object: path, typeId })
    : specMsg('spec.notColumnOfTable', { key, table: path, typeId });
}

/**
 * The container the path `parents` names: the top-level `table` or `object` field, then one nested `table` or
 * `object` member per part. A missing part or one that is neither is reported (new side) and `undefined` comes back.
 */
function containerHere(
  state: TypeState,
  typeId: string,
  parents: readonly string[],
  where: string,
  env: StepEnv,
): { container: RawField; path: string } | undefined {
  const [top = '', ...nested] = parents;
  const field = state.fields.get(top);
  if (!field) {
    env.add(where, specMsg('spec.notFieldOfType', { key: top, typeId }));
    return undefined;
  }
  if (!isRawContainer(field)) {
    env.add(where, specMsg('spec.notContainerOfType', { key: top, typeId }));
    return undefined;
  }
  let container = field;
  let path = top;
  for (const name of nested) {
    const here = `${path}.${name}`;
    const inner = env.h.columnOf(container, name);
    if (!inner) {
      env.add(where, missingMember(container, here, path, typeId));
      return undefined;
    }
    if (!isRawContainer(inner)) {
      env.add(where, specMsg('spec.notContainerOfType', { key: here, typeId }));
      return undefined;
    }
    container = inner;
    path = here;
  }
  return { container, path };
}

/** The member of the container path exists (new side). */
function columnHere(
  state: TypeState,
  typeId: string,
  ref: { parents: readonly string[]; column: string },
  where: string,
  env: StepEnv,
): RawField | undefined {
  const found = containerHere(state, typeId, ref.parents, where, env);
  if (!found) return undefined;
  const column = env.h.columnOf(found.container, ref.column);
  if (!column) {
    env.add(
      where,
      missingMember(found.container, `${found.path}.${ref.column}`, found.path, typeId),
    );
  }
  return column;
}

/** The field (or the member `table.column`, `object.field`) exists on the type (new side). */
function fieldHere(
  state: TypeState,
  typeId: string,
  key: string,
  where: string,
  env: StepEnv,
): RawField | undefined {
  const ref = parseFieldRef(key);
  if (ref.kind === 'invalid') {
    env.add(where, ref.message);
    return undefined;
  }
  if (state.placeholder) return unknownField(key);
  if (ref.kind === 'column') {
    return placeholderAbove(state.placeholders, ref.parents)
      ? unknownField(key)
      : columnHere(state, typeId, ref, where, env);
  }
  const field = state.fields.get(key);
  if (!field) env.add(where, specMsg('spec.notFieldOfType', { key, typeId }));
  return field;
}

/** The old side of a path step: a member that still exists in a table or object of this version. */
function columnGone(
  state: TypeState,
  typeId: string,
  ref: { parents: readonly string[]; column: string },
  where: string | Path,
  env: StepEnv,
): void {
  // A container (at any level) that no longer exists: the member went with it, and that is what the step declares.
  if (placeholderAbove(state.placeholders, ref.parents)) return;
  const [top = '', ...nested] = ref.parents;
  let container = state.fields.get(top);
  let path = top;
  for (const name of nested) {
    if (container === undefined) return;
    if (!isRawContainer(container)) break;
    const inner = env.h.columnOf(container, name);
    if (!inner) {
      // Not a member of the container now, and not a container that went away: a mistyped path.
      env.add(where, missingMember(container, `${path}.${name}`, path, typeId));
      return;
    }
    container = inner;
    path = `${path}.${name}`;
  }
  if (!container) return;
  if (!isRawContainer(container)) {
    env.add(where, specMsg('spec.notContainerOfType', { key: path, typeId }));
  } else if (env.h.columnOf(container, ref.column)) {
    env.add(where, stillExists(container, ref.column, path, typeId));
  }
}

/** The member of the container still exists in this version (old side of a step). */
function stillExists(
  container: RawField,
  column: string,
  path: string,
  typeId: string,
): SpecMsg {
  return container.type === 'object'
    ? specMsg('spec.fieldStillExistsInObject', { field: column, object: path, typeId })
    : specMsg('spec.columnStillExists', { column, table: path, typeId });
}

/** The field (or the column `table.column`) no longer exists on the type (old side). */
function fieldGone(
  state: TypeState,
  typeId: string,
  key: string,
  where: string,
  env: StepEnv,
): void {
  const ref = parseFieldRef(key);
  if (ref.kind === 'invalid') {
    env.add(where, ref.message);
  } else if (state.placeholder) {
    return; // nothing is known of this type's fields at this version
  } else if (ref.kind === 'field') {
    if (state.fields.has(key)) {
      env.add(where, specMsg('spec.fieldStillExists', { key, typeId }));
    }
  } else {
    columnGone(state, typeId, ref, where, env);
  }
}

function typeGone(env: StepEnv, id: string, where: string): void {
  if (env.types.has(id)) env.add(where, specMsg('spec.typeStillExists', { typeId: id }));
}

// ─── The checks of each step ──────────────────────────────────────────────────

type StepOf<Op extends SpecMigrationStep['op']> = Extract<SpecMigrationStep, { op: Op }>;
type TypeStep = StepOf<'rename-type' | 'remove-type'>;
type FieldStep = StepOf<'rename-field' | 'remove-field' | 'add-field'>;
type ValueStep = StepOf<'map-values' | 'fill-field'>;
type RoleStep = StepOf<'rename-role' | 'remove-role' | 'set-role'>;
type CopyFieldStep = StepOf<'copy-field'>;

function checkTypeStep(step: TypeStep, env: StepEnv): void {
  if (step.op === 'remove-type') return typeGone(env, step.type, 'type');
  if (!env.types.has(step.to)) {
    env.add('to', specMsg('spec.typeNotInVersion', { typeId: step.to }));
  }
  typeGone(env, step.from, 'from');
}

/** The path of a field without its last part (the object or table that holds it); empty at the top level. */
const holderPath = (key: string): string => key.split('.').slice(0, -1).join('.');

/**
 * A `rename-field` that goes through an object keeps the field in its own object: `from` and `to` share the path up
 * to the last dot (decision 22). Between table columns it stays as it was: accepted, and it moves nothing.
 */
function renameStaysPut(
  step: StepOf<'rename-field'>,
  state: TypeState,
  env: StepEnv,
): void {
  if (holderPath(step.from) === holderPath(step.to)) return;
  if (!crossesObject(state, step.from) && !crossesObject(state, step.to)) return;
  env.add('to', specMsg('spec.renameFieldAcross', { from: step.from, to: step.to }));
}

/** `rename-field`, `remove-field` and `add-field`; the last one needs `formatVersion` 24. */
function checkFieldStep(step: FieldStep, env: StepEnv): void {
  if (step.op === 'add-field' && env.formatVersion < ADD_FIELD_VERSION) {
    env.add('op', onlyFormat(ADD_FIELD_VERSION));
    return;
  }
  const state = typeHere(env, step.type);
  if (!state) return;
  if (step.op === 'rename-field') {
    const to = fieldHere(state, step.type, step.to, 'to', env);
    if (!env.readded) fieldGone(state, step.type, step.from, 'from', env);
    if (to) renameStaysPut(step, state, env);
  } else if (step.op === 'add-field') {
    fieldHere(state, step.type, step.field, 'field', env);
  } else if (!env.readded) {
    fieldGone(state, step.type, step.field, 'field', env);
  }
}

/** `map-values` into an `icon` field: every target is an icon name (`SPEC_VALUE_MAPPING_FORMAT_VERSION`). */
function checkMapValuesIcon(
  step: Extract<SpecMigrationStep, { op: 'map-values' }>,
  env: StepEnv,
): void {
  if (env.formatVersion < env.h.valueMappingVersion) {
    env.add(
      'field',
      specMsg('spec.onlyFormat', { version: String(env.h.valueMappingVersion) }),
    );
    return;
  }
  for (const [from, to] of Object.entries(step.values)) {
    if (!isIconValue(to))
      env.add(['values', from], specMsg('spec.mapValuesNotIcon', { value: to }));
  }
}

/**
 * `map-values`: the field is an enum and every target is one of its options; from `SPEC_FIELD_RESOURCES_FORMAT_VERSION`
 * it may also be a `color` (a field that became one) and every target is a `#RRGGBB`; from
 * `SPEC_VALUE_MAPPING_FORMAT_VERSION` an `icon` (every target an icon name).
 */
function checkMapValues(
  step: Extract<SpecMigrationStep, { op: 'map-values' }>,
  field: RawField,
  env: StepEnv,
): void {
  if (field.type === 'icon') return checkMapValuesIcon(step, env);
  if (field.type === 'color' && env.formatVersion >= env.h.resourcesVersion) {
    return checkMapValuesColor(step, env);
  }
  if (field.type !== 'enum') {
    const key = step.field.includes('.')
      ? 'spec.migrationColumnNotEnum'
      : 'spec.codeFieldNotEnum';
    env.add('field', specMsg(key, { key: step.field }));
    return;
  }
  for (const [from, to] of Object.entries(step.values)) {
    if (!(field.options ?? []).includes(to)) {
      env.add(['values', from], specMsg('spec.notInOptions', { value: to }));
    }
  }
}

/** `map-values` into a `color` field: every target is a `#RRGGBB`. */
function checkMapValuesColor(
  step: Extract<SpecMigrationStep, { op: 'map-values' }>,
  env: StepEnv,
): void {
  for (const [from, to] of Object.entries(step.values)) {
    if (!isColorValue(to))
      env.add(['values', from], specMsg('spec.notAColor', { value: to }));
  }
}

/** `map-values` (the target is an enum with these options) and `fill-field` (the default fits the field). */
function checkValueStep(step: ValueStep, env: StepEnv): void {
  const state = typeHere(env, step.type);
  if (!state) return;
  const field = fieldHere(state, step.type, step.field, 'field', env);
  if (!field || shapeUnknown(state, step.field)) return;
  if (step.op === 'fill-field') {
    const problem = env.h.valueProblem(field.type, field.options, step.default);
    if (problem !== undefined) env.add('default', problem);
    return;
  }
  checkMapValues(step, field, env);
}

/** The role exists on the type (new side). */
function roleHere(
  roles: ReadonlySet<string>,
  typeId: string,
  role: string,
  where: string,
  env: StepEnv,
): void {
  if (!roles.has(role)) env.add(where, specMsg('spec.roleNotOfType', { role, typeId }));
}

/** The role no longer exists on the type (old side). */
function roleGone(
  roles: ReadonlySet<string> | undefined,
  typeId: string,
  role: string,
  where: string,
  env: StepEnv,
): void {
  if (roles?.has(role)) {
    env.add(where, specMsg('spec.roleStillExists', { role, typeId }));
  }
}

/**
 * The role steps (formatVersion 12): `rename-role` and `set-role` require a type of this version
 * with `childRoles`; `remove-role` requires only the type (it may have no roles left). The
 * `childType` of `set-role` only has its format checked by zod, the type need not exist. The
 * roles and the types are those of the file: a role step does not rebuild them backwards.
 */
function checkRoleStep(step: RoleStep, env: StepEnv): void {
  if (env.formatVersion < ROLE_STEPS_VERSION) {
    env.add('op', onlyFormat(ROLE_STEPS_VERSION));
    return;
  }
  if (!env.current.has(step.type)) {
    env.add('type', specMsg('spec.typeNotInVersion', { typeId: step.type }));
    return;
  }
  const roles = env.roles.get(step.type);
  if (step.op === 'remove-role') {
    roleGone(roles, step.type, step.role, 'role', env);
    return;
  }
  if (roles === undefined) {
    env.add('type', specMsg('spec.typeNoRoles', { typeId: step.type }));
    return;
  }
  if (step.op === 'set-role') {
    roleHere(roles, step.type, step.role, 'role', env);
    return;
  }
  roleHere(roles, step.type, step.to, 'to', env);
  roleGone(roles, step.type, step.from, 'from', env);
}

/** The keys of `when` are top-level fields of the type and, in an `enum`, each value is an option. */
function checkCopyWhen(step: CopyFieldStep, state: TypeState, env: StepEnv): void {
  for (const [key, value] of Object.entries(step.when ?? {})) {
    const field = state.fields.get(key);
    if (!field) {
      env.add(['when', key], specMsg('spec.notFieldOfType', { key, typeId: step.type }));
    } else if (
      field.type === 'table' ||
      field.type === 'object' ||
      field.type === 'ref'
    ) {
      env.add(['when', key], specMsg('spec.copyFieldWhenKind'));
    } else if (field.type === 'enum') {
      const list = typeof value === 'object' ? value : [value];
      list.forEach((item, index) => {
        if ((field.options ?? []).includes(String(item))) return;
        const path = typeof value === 'object' ? ['when', key, index] : ['when', key];
        env.add(path, specMsg('spec.notInOptions', { value: String(item) }));
      });
    }
  }
}

/** The `table` or `object` the path `parents` names in this version, read quietly (`undefined` when there is none). */
function containerOfParents(
  state: TypeState,
  parents: readonly string[],
): RawField | undefined {
  const [top = '', ...nested] = parents;
  const field = state.fields.get(top);
  return field && isRawContainer(field) ? containerAt(field, nested) : undefined;
}

/** The raw member a path names in this version, read quietly (`undefined` when it is not there). */
function memberOf(
  state: TypeState,
  ref: { parents: readonly string[]; column: string },
  env: StepEnv,
): RawField | undefined {
  const container = containerOfParents(state, ref.parents);
  return container ? env.h.columnOf(container, ref.column) : undefined;
}

/** The type of the field `key` names in this version, read quietly (`undefined` when it is not there). */
function typeOfKey(
  state: TypeState,
  key: string,
  env: StepEnv,
): RawField['type'] | undefined {
  const ref = parseFieldRef(key);
  if (ref.kind === 'field') return state.fields.get(key)?.type;
  return ref.kind === 'column' ? memberOf(state, ref, env)?.type : undefined;
}

/** The kinds (`table` or `object`) of the parents of a path in this version; one that is not there is left out. */
function parentKinds(
  state: TypeState,
  key: string,
): readonly { path: string; type: RawField['type'] }[] {
  const ref = parseFieldRef(key);
  if (ref.kind !== 'column') return [];
  return ref.parents.flatMap((_, i) => {
    const parents = ref.parents.slice(0, i + 1);
    const container = containerOfParents(state, parents);
    return container ? [{ path: parentsPath(parents), type: container.type }] : [];
  });
}

/**
 * The tables on the parents of a path, by their dotted path: the row scope the field lives in. A parent that does
 * not exist in this version (a removed object) counts as no table.
 */
const tableScope = (state: TypeState, key: string): string =>
  parentKinds(state, key)
    .filter((p) => p.type === 'table')
    .map((p) => p.path)
    .join(' ');

/** Some parent of the path is an `object` in this version. */
const crossesObject = (state: TypeState, key: string): boolean =>
  parentKinds(state, key).some((p) => p.type === 'object');

/** The shape of `from` and `to` (decision 10 of #2164 and decision 22 of #4557); `toField` is the field that `to` names. */
function copyShapeProblem(
  step: CopyFieldStep,
  state: TypeState,
  toField: RawField,
  env: StepEnv,
): { key: 'from' | 'to'; message: SpecMsg } | undefined {
  if (step.from === step.to) {
    return { key: 'to', message: specMsg('spec.copyFieldSame') };
  }
  const fromType = typeOfKey(state, step.from, env);
  if (fromType === 'table') {
    return { key: 'from', message: specMsg('spec.copyFieldTable') };
  }
  if (fromType === 'object') {
    return { key: 'from', message: specMsg('spec.copyFieldObject') };
  }
  if (toField.type === 'table') {
    return { key: 'to', message: specMsg('spec.copyFieldTable') };
  }
  if (toField.type === 'object') {
    return { key: 'to', message: specMsg('spec.copyFieldObject') };
  }
  // Both in the same row scope: no table on either path, or the same tables (objects do not change the row).
  const sameScope = tableScope(state, step.from) === tableScope(state, step.to);
  return sameScope ? undefined : { key: 'to', message: specMsg('spec.copyFieldMixed') };
}

/**
 * The `copy-field` step (formatVersion 19): `type` and `to` exist in this version; `from` may not
 * (copy, then `remove-field`); both are fields or both are columns of the same table, never a
 * `table` field, never the same; `when` keys are fields of the type.
 */
function checkCopyFieldStep(step: CopyFieldStep, env: StepEnv): void {
  if (env.formatVersion < COPY_FIELD_VERSION) {
    env.add('op', onlyFormat(COPY_FIELD_VERSION));
    return;
  }
  const state = typeHere(env, step.type);
  if (!state) return;
  if (!state.placeholder) checkCopyWhen(step, state, env);
  const toField = fieldHere(state, step.type, step.to, 'to', env);
  const from = parseFieldRef(step.from);
  if (from.kind === 'invalid') env.add('from', from.message);
  if (!toField || from.kind === 'invalid') return;
  const problem = copyShapeProblem(step, state, toField, env);
  if (problem) env.add(problem.key, problem.message);
}

/**
 * The top-level `table` that a `custom-columns` or `section-rows` step names, in the new version, when it carries the
 * flag (`customColumns` or `sections`) the step needs; `undefined` (after reporting) when it is not one.
 */
function flaggedTable(
  step: StepOf<'custom-columns' | 'section-rows'>,
  state: TypeState,
  flag: 'customColumns' | 'sections',
  env: StepEnv,
): RawField | undefined {
  if (parseFieldRef(step.field).kind !== 'field') {
    env.add('field', specMsg('spec.migrationFieldTopLevel', { key: step.field }));
    return undefined;
  }
  const field = fieldHere(state, step.type, step.field, 'field', env);
  if (!field || shapeUnknown(state, step.field)) return undefined;
  if (field.type === 'table' && field[flag] === true) return field;
  env.add(
    'field',
    specMsg(
      flag === 'customColumns'
        ? 'spec.migrationNotCustomColumns'
        : 'spec.migrationNotSections',
      { key: step.field, typeId: step.type },
    ),
  );
  return undefined;
}

/** `custom-columns` (from `resourcesVersion`): the field is a `customColumns` table and each listed column left it. */
function checkCustomColumnsStep(step: StepOf<'custom-columns'>, env: StepEnv): void {
  if (env.formatVersion < env.h.resourcesVersion) {
    env.add('op', onlyFormat(env.h.resourcesVersion));
    return;
  }
  const state = typeHere(env, step.type);
  if (!state) return;
  const table = flaggedTable(step, state, 'customColumns', env);
  const seen = new Set<string>();
  step.columns.forEach((item, index) => {
    const key = typeof item === 'string' ? item : item.key;
    if (seen.has(key)) {
      env.add(['columns', index], specMsg('spec.migrationColumnRepeated', { key }));
    }
    seen.add(key);
    if (table !== undefined && !shapeUnknown(state, `${step.field}.${key}`)) {
      columnGone(
        state,
        step.type,
        { parents: [step.field], column: key },
        ['columns', index],
        env,
      );
    }
  });
}

/** `section-rows` (from `resourcesVersion`): the field is a `sections` table and `column` is one of its columns. */
function checkSectionRowsStep(step: StepOf<'section-rows'>, env: StepEnv): void {
  if (env.formatVersion < env.h.resourcesVersion) {
    env.add('op', onlyFormat(env.h.resourcesVersion));
    return;
  }
  const state = typeHere(env, step.type);
  if (!state) return;
  if (flaggedTable(step, state, 'sections', env) === undefined) return;
  columnHere(
    state,
    step.type,
    { parents: [step.field], column: step.column },
    'column',
    env,
  );
}

/**
 * `field-to-marking` (from `childLayoutVersion`): `type` exists, the field left this version's type (it moved to the
 * marking), and `values` (only for `align`, `justify` and `weightFill`) maps to the property's set.
 */
function checkFieldToMarkingStep(step: StepOf<'field-to-marking'>, env: StepEnv): void {
  if (env.formatVersion < env.h.childLayoutVersion) {
    env.add('op', onlyFormat(env.h.childLayoutVersion));
    return;
  }
  if (step.property === 'weightFill' && env.formatVersion < env.h.weightFillVersion) {
    env.add('property', onlyFormat(env.h.weightFillVersion));
  }
  const state = typeHere(env, step.type);
  if (state && !env.readded) fieldGone(state, step.type, step.field, 'field', env);
  if (step.values !== undefined) checkMarkingValues(step, step.values, env);
}

/** `values` of a `field-to-marking` step: only on `align`, `justify` and `weightFill`, each target in the property's set. */
function checkMarkingValues(
  step: StepOf<'field-to-marking'>,
  values: Readonly<Record<string, string>>,
  env: StepEnv,
): void {
  const targets: readonly string[] | undefined = valueTargets(step.property);
  if (targets === undefined) {
    env.add('values', specMsg('spec.fieldToMarkingValues'));
    return;
  }
  const key =
    step.property === 'weightFill'
      ? 'spec.fieldToMarkingBoolean'
      : 'spec.fieldToMarkingTarget';
  for (const [from, to] of Object.entries(values)) {
    if (!targets.includes(to)) env.add(['values', from], specMsg(key, { value: to }));
  }
}

// ─── Shared with the execution and the version contract ──────────────────────

export type ChildStep = Extract<
  SpecMigrationStep,
  { op: 'rows-to-children' | 'fields-to-children' | 'fields-to-anchor' }
>;

/** The keys a step that moves fields to markings takes off its type (none for another step). */
function markingKeys(step: SpecMigrationStep): { type: string; keys: string[] } | null {
  if (step.op === 'remove-field' || step.op === 'field-to-marking') {
    return { type: step.type, keys: [step.field] };
  }
  return isChildStep(step) ? { type: step.type, keys: consumedKeys(step) } : null;
}

/** Does `step` take the field `key` of the type `typeId` off it (it moves to a marking)? */
export function stepConsumes(
  step: SpecMigrationStep,
  typeId: string | undefined,
  key: string | undefined,
): boolean {
  if (key === undefined) return false;
  if (step.op === 'field-to-marking') return step.type === typeId && step.field === key;
  return isChildStep(step) && step.type === typeId && consumedKeys(step).includes(key);
}

export const isChildStep = (step: SpecMigrationStep): step is ChildStep =>
  step.op === 'rows-to-children' ||
  step.op === 'fields-to-children' ||
  step.op === 'fields-to-anchor';

/** The keys of the parent the step consumes: the table, the copied and moved fields. */
export function consumedKeys(step: ChildStep): string[] {
  switch (step.op) {
    case 'rows-to-children':
      return [step.field, ...Object.keys(step.parentFields ?? {})];
    case 'fields-to-children':
      return step.groups.flatMap((group) => Object.keys(group));
    case 'fields-to-anchor':
      return Object.keys(step.fields);
  }
}

// ─── The steps that create markings (delivery #5493, A1, decisions 12 to 14) ─────

/** What a step that creates markings consumes from its parent: the fields it moves and the `when` it tests. */
interface ChildStepShape {
  readonly type: string;
  readonly childType: string;
  readonly slot?: string | undefined;
  readonly when?: CopyFieldWhen | undefined;
}

/** The name `id` has in the file, after the later steps of the chain; `null` when one of them removes the type. */
function nameInFile(env: StepEnv, id: string): string | null {
  return env.later.reduce<string | null>((name, s) => {
    if (s.op === 'remove-type' && s.type === name) return null;
    return s.op === 'rename-type' && s.from === name ? s.to : name;
  }, id);
}

/** The type as the file declares it (for its `component` and `slots`). */
function declaredType(
  env: StepEnv,
  id: string | null,
): MigrationSpec['layers'][number]['annotationTypes'][number] | undefined {
  return env.spec.layers.flatMap((l) => l.annotationTypes).find((t) => t.id === id);
}

/** The type `childType` exists in this version and draws a component; the child state, or `undefined`. */
function childTypeHere(step: ChildStepShape, env: StepEnv): TypeState | undefined {
  const state = env.types.get(step.childType);
  if (!state) {
    env.add('childType', specMsg('spec.typeNotInVersion', { typeId: step.childType }));
    return undefined;
  }
  const name = nameInFile(env, step.childType);
  if (name !== null && declaredType(env, name)?.component === undefined) {
    env.add(
      'childType',
      specMsg('spec.childTypeNoComponent', { typeId: step.childType }),
    );
  }
  return state;
}

/** The `slot` is a slot of `type` that accepts `childType` (checked only when the type declares its slots). */
function checkChildSlot(step: ChildStepShape, env: StepEnv): void {
  // A slot has no rename step: an older migration's slot cannot be traced in the file's types.
  if (step.slot === undefined || !env.toCurrent) return;
  const slots = declaredType(env, nameInFile(env, step.type))?.slots;
  if (slots === undefined) return;
  const slot = slots.find((s) => s.id === step.slot);
  if (!slot) {
    env.add(
      'slot',
      specMsg('spec.slotNotOfType', { slot: step.slot, typeId: step.type }),
    );
    return;
  }
  if (slot.accepts === undefined) return;
  // an item that is not one (a `null`) is reported where the slots are checked, not here
  const taken = slot.accepts.filter(Boolean).some((item) => {
    const excepted = typeof item === 'string' ? undefined : item.except;
    return resolveTypeItems(env.spec, [item]).some(
      (id) => id === step.childType && !(excepted ?? []).includes(id),
    );
  });
  if (!taken) {
    env.add(
      'slot',
      specMsg('spec.slotNotAccepting', {
        slot: step.slot,
        typeId: step.type,
        childType: step.childType,
      }),
    );
  }
}

/** A map from the parent's fields (gone in this version) to the child's top-level fields. */
function checkFieldMap(
  map: Readonly<Record<string, string>>,
  at: readonly (string | number)[],
  step: ChildStepShape,
  parent: TypeState,
  child: TypeState | undefined,
  env: StepEnv,
): void {
  for (const [from, to] of Object.entries(map)) {
    if (!env.readdedKeys.has(from)) {
      fieldGone(parent, step.type, from, 'field', {
        ...env,
        add: (_key, message) => env.add([...at, from], message),
      });
    }
    if (child && !child.placeholder && !child.fields.has(to)) {
      env.add(
        [...at, from],
        specMsg('spec.notFieldOfType', { key: to, typeId: step.childType }),
      );
    }
  }
}

/**
 * `when` names top-level fields of the type: the ones of this version, the ones the step itself consumes or the ones
 * a later `remove-field` of the same migration deletes (the value is still there when the step runs).
 */
function checkChildWhen(
  step: ChildStepShape,
  consumed: readonly string[],
  parent: TypeState,
  env: StepEnv,
): void {
  if (parent.placeholder) return;
  for (const key of Object.keys(step.when ?? {})) {
    if (parent.fields.has(key) || consumed.includes(key)) continue;
    if (env.removedLater.has(`${step.type}.${key}`)) continue;
    env.add(['when', key], specMsg('spec.notFieldOfType', { key, typeId: step.type }));
  }
}

/** The common head of the three steps: the version gate, `type` and `childType`; `undefined` when it already failed. */
function childStepStates(
  step: ChildStepShape,
  env: StepEnv,
): { readonly parent: TypeState; readonly child: TypeState | undefined } | undefined {
  if (env.formatVersion < env.h.childMarkingsVersion) {
    env.add('op', onlyFormat(env.h.childMarkingsVersion));
    return undefined;
  }
  const parent = typeHere(env, step.type);
  if (!parent) return undefined;
  const child = childTypeHere(step, env);
  checkChildSlot(step, env);
  return { parent, child };
}

/** `rows-to-children`: the table left the type, `columns` and `parentFields` land on the child type's fields. */
function checkRowsToChildrenStep(step: StepOf<'rows-to-children'>, env: StepEnv): void {
  const states = childStepStates(step, env);
  if (!states) return;
  const { parent, child } = states;
  if (parseFieldRef(step.field).kind !== 'field') {
    env.add('field', specMsg('spec.migrationFieldTopLevel', { key: step.field }));
  } else if (!env.readdedKeys.has(step.field)) {
    fieldGone(parent, step.type, step.field, 'field', env);
  }
  for (const [column, to] of Object.entries(step.columns)) {
    if (child && !child.placeholder && !child.fields.has(to)) {
      env.add(
        ['columns', column],
        specMsg('spec.notFieldOfType', { key: to, typeId: step.childType }),
      );
    }
  }
  checkFieldMap(step.parentFields ?? {}, ['parentFields'], step, parent, child, env);
  checkChildWhen(
    step,
    [step.field, ...Object.keys(step.parentFields ?? {})],
    parent,
    env,
  );
}

/** `fields-to-children`: every field of every group left the type and lands on the child type's fields. */
function checkFieldsToChildrenStep(
  step: StepOf<'fields-to-children'>,
  env: StepEnv,
): void {
  const states = childStepStates(step, env);
  if (!states) return;
  step.groups.forEach((group, index) =>
    checkFieldMap(group, ['groups', index], step, states.parent, states.child, env),
  );
}

/** `fields-to-anchor`: the fields left the type and land on the child type's fields. */
function checkFieldsToAnchorStep(step: StepOf<'fields-to-anchor'>, env: StepEnv): void {
  const states = childStepStates(step, env);
  if (!states) return;
  checkFieldMap(step.fields, ['fields'], step, states.parent, states.child, env);
  checkChildWhen(step, Object.keys(step.fields), states.parent, env);
}

/** The targets a `field-to-marking` `values` may name for the property, or `undefined` when it takes no `values`. */
function valueTargets(property: string): readonly string[] | undefined {
  if (property === 'weightFill') return WEIGHT_FILL_VALUES;
  if (property === 'align' || property === 'justify') return CHILD_ALIGN_VALUES;
  return undefined;
}

const isRoleStep = (step: SpecMigrationStep): step is RoleStep =>
  step.op === 'rename-role' || step.op === 'remove-role' || step.op === 'set-role';
const isTypeStep = (step: SpecMigrationStep): step is TypeStep =>
  step.op === 'rename-type' || step.op === 'remove-type';
const isValueStep = (step: SpecMigrationStep): step is ValueStep =>
  step.op === 'map-values' || step.op === 'fill-field';

type MarkingStep = StepOf<'field-to-marking'> | ChildStep;
const isMarkingStep = (step: SpecMigrationStep): step is MarkingStep =>
  step.op === 'field-to-marking' || isChildStep(step);

/** The steps that move what a type held to markings: the field one and the three that create them. */
function checkMarkingStep(step: MarkingStep, env: StepEnv): void {
  switch (step.op) {
    case 'field-to-marking':
      return checkFieldToMarkingStep(step, env);
    case 'rows-to-children':
      return checkRowsToChildrenStep(step, env);
    case 'fields-to-children':
      return checkFieldsToChildrenStep(step, env);
    case 'fields-to-anchor':
      return checkFieldsToAnchorStep(step, env);
  }
}

function checkStep(step: SpecMigrationStep, env: StepEnv): void {
  if (isRoleStep(step)) return checkRoleStep(step, env);
  if (isTypeStep(step)) return checkTypeStep(step, env);
  if (isValueStep(step)) return checkValueStep(step, env);
  if (step.op === 'copy-field') return checkCopyFieldStep(step, env);
  if (step.op === 'custom-columns') return checkCustomColumnsStep(step, env);
  if (step.op === 'section-rows') return checkSectionRowsStep(step, env);
  if (isMarkingStep(step)) return checkMarkingStep(step, env);
  checkFieldStep(step, env);
}

// ─── The migrations ───────────────────────────────────────────────────────────

/** type id → role ids (`childRoles`); a type without `childRoles` is left out. */
function rolesByType(spec: MigrationSpec): Map<string, Set<string>> {
  const roles = new Map<string, Set<string>>();
  for (const layer of spec.layers) {
    for (const type of layer.annotationTypes) {
      if (type.childRoles !== undefined) {
        roles.set(type.id, new Set(type.childRoles.map((r) => r.id)));
      }
    }
  }
  return roles;
}

/** The versions of a migration: unique `from`, `to` greater than `from` and not beyond the `version`. */
function checkVersions(
  migration: MigrationLike,
  version: number,
  fromSeen: Set<number>,
  add: (sub: Path, message: SpecMsg) => void,
): void {
  if (fromSeen.has(migration.from)) {
    add(['from'], specMsg('spec.migrationFromRepeated', { from: migration.from }));
  }
  fromSeen.add(migration.from);
  if (migration.to <= migration.from) {
    add(['to'], specMsg('spec.migrationToGreater', { from: migration.from }));
  }
  if (migration.to > version) {
    add(['to'], specMsg('spec.migrationToMax', { version }));
  }
}

/**
 * A `remove-field` (or the `from` of a `rename-field`) that a later step of the same migration
 * declares back with an `add-field` of the same field: the name is cleared and added again.
 */
function isReadded(steps: readonly SpecMigrationStep[], index: number): boolean {
  const step = steps[index];
  if (
    step?.op !== 'remove-field' &&
    step?.op !== 'rename-field' &&
    step?.op !== 'field-to-marking'
  ) {
    return false;
  }
  const field = step.op === 'rename-field' ? step.from : step.field;
  return steps
    .slice(index + 1)
    .some((s) => s.op === 'add-field' && s.type === step.type && s.field === field);
}

/** The keys a step that creates markings consumes and a later `add-field` of the migration declares again. */
function readdedKeys(
  steps: readonly SpecMigrationStep[],
  index: number,
): ReadonlySet<string> {
  const step = steps[index];
  if (step === undefined || !isChildStep(step)) return new Set();
  const added = new Set(
    steps
      .slice(index + 1)
      .flatMap((s) => (s.op === 'add-field' && s.type === step.type ? [s.field] : [])),
  );
  return new Set(consumedKeys(step).filter((key) => added.has(key)));
}

/** The steps of the migrations that follow version `to` in the chain. */
function stepsAfter(
  migrations: readonly MigrationLike[],
  to: number,
): SpecMigrationStep[] {
  const next = migrations.find((m) => m.from === to && m.to > m.from);
  return next === undefined ? [] : [...next.steps, ...stepsAfter(migrations, next.to)];
}

/** The `type.field` keys that the `remove-field` steps after `index` delete. */
function removedAfter(
  steps: readonly SpecMigrationStep[],
  index: number,
): ReadonlySet<string> {
  return new Set(
    steps
      .slice(index + 1)
      .flatMap((s) => (s.op === 'remove-field' ? [`${s.type}.${s.field}`] : [])),
  );
}

/** Checks `migrations` (see the top of the file); the errors go to `ctx` at the exact paths. */
export function checkMigrations(
  spec: MigrationSpec,
  migrations: readonly MigrationLike[],
  ctx: z.RefinementCtx,
  h: MigrationHelpers,
): void {
  const current = currentTypes(spec, h);
  const typesAt = typesByVersion(spec.version, current, migrations);
  const roles = rolesByType(spec);
  const fromSeen = new Set<number>();
  migrations.forEach((migration, mi) => {
    const add = (sub: Path, message: string | SpecMsg) =>
      addSpecIssue(ctx, ['migrations', mi, ...sub], message);
    checkVersions(migration, spec.version, fromSeen, add);
    // Before `add-field` (24) there is no way to bring a removed field back: the checks keep reading the file's types.
    const types =
      (spec.formatVersion >= ADD_FIELD_VERSION ? typesAt(migration.to) : undefined) ??
      current;
    migration.steps.forEach((step, si) => {
      const stepAdd: StepAdd = (key, message) =>
        add(['steps', si, ...(typeof key === 'string' ? [key] : key)], message);
      checkStep(step, {
        formatVersion: spec.formatVersion,
        types,
        current,
        roles,
        h,
        add: stepAdd,
        spec,
        readded: isReadded(migration.steps, si),
        readdedKeys: readdedKeys(migration.steps, si),
        later: [
          ...migration.steps.slice(si + 1),
          ...stepsAfter(migrations, migration.to),
        ],
        toCurrent: migration.to >= spec.version,
        removedLater: removedAfter(migration.steps, si),
      });
    });
  });
}
