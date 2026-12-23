import { computed, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import {
  ENTRIES_FIELD_PREFIX,
  VALUES_FIELD_PREFIX,
  isEmptyStored,
  isMergeEditable,
  isRecord,
  projectIndex,
  resolvedValues,
  typeOfAnnotation,
  type Annotation,
  type Change,
  type JsonValue,
  type Project,
  type SpecField,
  type TypedValues,
} from '../model';
import { createProjectStore, type ProjectStore } from './history';
import { createProjectActions, type ProjectActions } from './project';

// The draft of the merge review's "Edit" (stage #5731, decisions 75 to 81): a project store in memory, with no
// session, file or app undo, so the field's own editors write to it. The value is read back from the entity.

export interface EditDraft {
  readonly change: Change;
  /** The typed field of a `values.<key>` change; `null` for a name or a pair. */
  readonly field: SpecField | null;
  readonly store: ProjectStore;
  readonly actions: ProjectActions;
  readonly project: ReadonlySignal<Project>;
  /** The edited value, in the shape of the change's `to`. */
  readonly value: ReadonlySignal<JsonValue>;
  /** What each control holding an invalid text says, by control id. */
  readonly problems: ReadonlySignal<ReadonlyMap<string, string>>;
  report(id: string, problem: string | null): void;
  /** `true` once, after the draft opens: the control takes the focus. */
  takeFocus(): boolean;
}

interface Target {
  readonly kind: 'name' | 'pair' | 'field';
  /** The pair's id or the field's key. */
  readonly key: string;
  readonly field: SpecField | null;
}

/** What Edit writes for a change; `null` when it has no editor (an entity or a field that is gone). */
export function editTarget(project: Project, change: Change): Target | null {
  if (!isMergeEditable(change)) return null;
  const index = projectIndex(project);
  const entities = change.entity === 'marking' ? index.markings : index.annotations;
  if (!entities.has(change.entityId)) return null;
  const path = change.field ?? '';
  if (path === 'name') return { kind: 'name', key: path, field: null };
  if (path.startsWith(ENTRIES_FIELD_PREFIX)) {
    const key = path.slice(ENTRIES_FIELD_PREFIX.length);
    return { kind: 'pair', key, field: null };
  }
  const key = path.slice(VALUES_FIELD_PREFIX.length);
  const field = typedField(project, change.entityId, key);
  return field ? { kind: 'field', key, field } : null;
}

/** The field of the annotation's type; a table is edited in the Table window (decision 85). */
function typedField(p: Project, annotationId: string, key: string): SpecField | null {
  const annotation = projectIndex(p).annotations.get(annotationId);
  const resolved = annotation && typeOfAnnotation(p, annotation);
  const field = resolved?.type.fields.find((f) => f.key === key);
  return field ?? null;
}

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * A table with no value of its own that follows its style shows the style's rows read only (decision 15 of
 * #4118): its draft starts from a copy of them, so they can be edited row by row.
 */
function startOf(
  p: Project,
  change: Change,
  target: Target,
  start: JsonValue | undefined,
): JsonValue | undefined {
  // A table that follows its style is stored as `[]` (`emptyOf`), or not stored at all.
  if (target.field?.type !== 'table' || !isEmptyStored(start, target.field)) return start;
  const annotation = projectIndex(p).annotations.get(change.entityId);
  const resolved = annotation && typeOfAnnotation(p, annotation);
  if (!resolved) return start;
  const bare = { ...annotation, values: { ...annotation.values } as TypedValues };
  delete (bare.values as Record<string, unknown>)[target.key];
  const meaning = resolvedValues(p, bare, resolved.type)[target.key];
  return meaning?.from === 'style' ? (meaning.value as JsonValue) : start;
}

/** The pair of the draft: the start's, else the change's with an empty value. */
function pairStart(to: JsonValue, start: JsonValue | undefined) {
  const own = isRecord(start) ? start : null;
  const theirs = isRecord(to) ? to : null;
  return {
    key: textOf((own ?? theirs)?.key),
    value: textOf(own?.value),
  };
}

function writePair(
  a: Annotation,
  id: string,
  pair: { key: string; value: string },
): Annotation {
  const entry = { id, ...pair };
  const has = a.entries.some((e) => e.id === id);
  const entries = has
    ? a.entries.map((e) => (e.id === id ? entry : e))
    : [...a.entries, entry];
  return { ...a, entries };
}

function writeField(
  a: Annotation,
  key: string,
  start: JsonValue | undefined,
): Annotation {
  const values: Record<string, unknown> = { ...a.values };
  if (start === undefined || start === null) delete values[key];
  else values[key] = start;
  return { ...a, values: values as TypedValues };
}

/** The project with the start written on the change's field (as it is, valid or not). */
function withStart(
  p: Project,
  change: Change,
  target: Target,
  start: JsonValue | undefined,
): Project {
  const write = (a: Annotation): Annotation => {
    if (target.kind === 'name') return { ...a, name: textOf(start) || null };
    if (target.kind === 'field') return writeField(a, target.key, start);
    return writePair(a, target.key, pairStart(change.to, start));
  };
  if (change.entity === 'marking') {
    const markings = p.markings.map((m) =>
      m.id === change.entityId ? { ...m, name: textOf(start) || null } : m,
    );
    return { ...p, markings };
  }
  const annotations = p.annotations.map((a) => (a.id === change.entityId ? write(a) : a));
  return { ...p, annotations };
}

function pairValue(change: Change, a: Annotation | undefined, id: string): JsonValue {
  const entry = a?.entries.find((e) => e.id === id);
  if (!entry) return null;
  const to = isRecord(change.to) ? change.to : { key: entry.key };
  return { ...to, value: entry.value } as JsonValue;
}

function nameOf(p: Project, change: Change): string {
  const index = projectIndex(p);
  const entities = change.entity === 'marking' ? index.markings : index.annotations;
  return entities.get(change.entityId)?.name ?? '';
}

/** The edited value read back from the entity. */
function valueOf(p: Project, change: Change, target: Target): JsonValue {
  if (target.kind === 'name') return nameOf(p, change);
  const annotation = projectIndex(p).annotations.get(change.entityId);
  if (target.kind === 'pair') return pairValue(change, annotation, target.key);
  return (annotation?.values?.[target.key] ?? null) as JsonValue;
}

/** A draft of `change` that starts with `start`; `null` when the change cannot be edited. */
export function createEditDraft(
  project: Project,
  change: Change,
  start: JsonValue | undefined,
): EditDraft | null {
  const target = editTarget(project, change);
  if (!target) return null;
  const store = createProjectStore();
  const own = startOf(project, change, target, start);
  store.load(withStart(project, change, target, own));
  const loaded = store.project;
  const current = computed(() => loaded.value ?? project);
  const problems: Signal<ReadonlyMap<string, string>> = signal(new Map());
  let focus = true;
  return {
    change,
    field: target.field,
    store,
    actions: createProjectActions(store),
    project: current,
    value: computed(() => valueOf(current.value, change, target)),
    problems,
    report(id, problem) {
      if ((problems.peek().get(id) ?? null) === problem) return;
      const next = new Map(problems.peek());
      if (problem === null) next.delete(id);
      else next.set(id, problem);
      problems.value = next;
    },
    takeFocus() {
      const first = focus;
      focus = false;
      return first;
    },
  };
}
