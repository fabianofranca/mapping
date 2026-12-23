import type { Change } from './proposal';
import { projectIndex } from './projectIndex';
import { isRecord } from './refs';
import type { Spec, SpecAnnotationType, SpecMigrationStep } from './spec';
import { fieldOf, findTypeInSpec } from './specLookup';
import type { AnnotationTypeRef, JsonValue, Project } from './types';

// Old names in a pending proposal (stage #5789, decisions 24 to 27): a change that writes a type id or a
// top-level field key that a migration of the project's copy of the specialization renamed, and that the
// type no longer declares, is in conflict and is not applied. Computed, never stored.

/** The current name of the old one a change writes, and the type it belongs to (current id). */
export interface RenamedName {
  readonly kind: 'type' | 'field';
  readonly from: string;
  readonly to: string;
  readonly specId: string;
  readonly typeId: string;
}

const orderedSteps = new WeakMap<Spec, readonly SpecMigrationStep[]>();

/** The steps of every migration, oldest version first. */
function stepsOf(spec: Spec): readonly SpecMigrationStep[] {
  let steps = orderedSteps.get(spec);
  if (steps === undefined) {
    steps = [...(spec.migrations ?? [])]
      .sort((a, b) => a.to - b.to || a.from - b.from)
      .flatMap((m) => m.steps);
    orderedSteps.set(spec, steps);
  }
  return steps;
}

/** The current id of a type the specialization renamed; `null` if `typeId` is declared or was not renamed. */
export function renamedTypeId(spec: Spec, typeId: string): string | null {
  if (findTypeInSpec(spec, typeId)) return null;
  let name = typeId;
  for (const step of stepsOf(spec)) {
    if (step.op === 'rename-type' && step.from === name) name = step.to;
  }
  return name !== typeId && findTypeInSpec(spec, name) ? name : null;
}

/** The ids the type has had, the current one included. */
function typeIdsOf(spec: Spec, typeId: string): ReadonlySet<string> {
  const ids = new Set([typeId]);
  for (const step of [...stepsOf(spec)].reverse()) {
    if (step.op === 'rename-type' && ids.has(step.to)) ids.add(step.from);
  }
  return ids;
}

/**
 * The current key of a top-level field that a `rename-field` renamed, chained across versions; `null` if
 * the type declares `key` or no migration renamed it. Keys below an object or a table are not followed.
 */
export function renamedFieldKey(spec: Spec, typeId: string, key: string): string | null {
  const type = findTypeInSpec(spec, typeId)?.type;
  if (!type || fieldOf(type, key)) return null;
  const name = latestFieldName(spec, typeIdsOf(spec, typeId), key);
  return name !== key && fieldOf(type, name) ? name : null;
}

/** The key after every `rename-field` of those types, in order. */
function latestFieldName(spec: Spec, ids: ReadonlySet<string>, key: string): string {
  let name = key;
  for (const step of stepsOf(spec)) {
    if (step.op !== 'rename-field' || !ids.has(step.type)) continue;
    if (step.from === name && !step.to.includes('.')) name = step.to;
  }
  return name;
}

/** The type of a whole annotation or style, or the free one (`null`). */
function typeRefOf(entity: JsonValue | undefined): AnnotationTypeRef | null {
  const type = isRecord(entity) ? entity.type : undefined;
  if (!isRecord(type)) return null;
  const { specId, typeId } = type;
  return typeof specId === 'string' && typeof typeId === 'string'
    ? { specId, typeId }
    : null;
}

function specOf(p: Project, specId: string): Spec | null {
  return projectIndex(p).specializations.get(specId)?.spec ?? null;
}

function renamedKey(
  spec: Spec,
  ref: AnnotationTypeRef,
  keys: readonly string[],
): RenamedName | undefined {
  for (const key of keys) {
    const to = renamedFieldKey(spec, ref.typeId, key);
    if (to !== null) return { kind: 'field', from: key, to, ...ref };
  }
  return undefined;
}

/** A created annotation or style: its type id first, then the keys it fills in. */
function renamedInCreation(p: Project, entity: JsonValue): RenamedName | undefined {
  const ref = typeRefOf(entity);
  const spec = ref && specOf(p, ref.specId);
  if (!ref || !spec) return undefined;
  const typeId = renamedTypeId(spec, ref.typeId);
  if (typeId !== null) {
    return { kind: 'type', from: ref.typeId, to: typeId, specId: ref.specId, typeId };
  }
  const values = isRecord(entity) && isRecord(entity.values) ? entity.values : {};
  const filled = Object.keys(values).filter((key) => values[key] !== null);
  return renamedKey(spec, ref, filled);
}

/** The type of the entity an update writes to: the project's, else the one the proposal creates. */
function updatedType(
  p: Project,
  changes: readonly Change[],
  c: Change,
): AnnotationTypeRef | null {
  const index = projectIndex(p);
  const current =
    c.entity === 'style'
      ? index.styles.get(c.entityId)?.type
      : index.annotations.get(c.entityId)?.type;
  if (current) return current;
  const creation = changes.find(
    (other) =>
      other.kind === 'create' &&
      other.entity === c.entity &&
      other.entityId === c.entityId,
  );
  return typeRefOf(creation?.to);
}

const VALUES_PREFIX = 'values.';

/**
 * The old name a change writes, if any: the creation of an annotation or of a type style, or an update of
 * `values.<key>`. Clearing (`to: null`) writes nothing.
 */
export function renamedInChange(
  p: Project,
  changes: readonly Change[],
  c: Change,
): RenamedName | undefined {
  if (c.entity !== 'annotation' && c.entity !== 'style') return undefined;
  if (c.kind === 'create') return renamedInCreation(p, c.to);
  return c.kind === 'update' ? renamedInUpdate(p, changes, c) : undefined;
}

function renamedInUpdate(
  p: Project,
  changes: readonly Change[],
  c: Change,
): RenamedName | undefined {
  if (c.to === null || !c.field?.startsWith(VALUES_PREFIX)) return undefined;
  const ref = updatedType(p, changes, c);
  const spec = ref && specOf(p, ref.specId);
  if (!ref || !spec) return undefined;
  return renamedKey(spec, ref, [c.field.slice(VALUES_PREFIX.length)]);
}

/** The current type of a renamed name, to show its label. */
export function renamedType(p: Project, name: RenamedName): SpecAnnotationType | null {
  const spec = specOf(p, name.specId);
  return (spec && findTypeInSpec(spec, name.typeId)?.type) || null;
}
