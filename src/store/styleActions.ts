import {
  annotationOf,
  applyStyle,
  createStyle,
  deleteStyle,
  detachStyle,
  fail,
  findSpecType,
  requireStyle,
  resetStyle,
  resetStyleField,
  updateStyle,
  valuesWithStyle,
  type Annotation,
  type AnnotationTypeRef,
  type Project,
  type TypedValues,
} from '../model';
import { fold } from '../model/fold';
import { PROJECT_WIDE } from './history';
import type { ActionResult, ProjectStore } from './history';

// Style actions (stage #4147, TS7, decisions 16 to 18 and 29): apply, detach and reset a style on a typed annotation.
// Each action is one history entry (`store.apply`); the rules live in `src/model/styles.ts`.

export interface StyleActions {
  /** Applies the style (decision 17); applying the one it already has resets it. */
  applyStyle(annotationId: string, styleId: string): ActionResult;
  /** Leaves the style, writing its linked values into the fields stored empty (decision 18). */
  detachStyle(annotationId: string): ActionResult;
  /** Clears the annotation's own value of one overridden linked field (decision 18). */
  resetStyleField(annotationId: string, key: string): ActionResult;
  /** Clears every override, so the annotation follows its style in everything it sets (decision 18). */
  resetStyle(annotationId: string): ActionResult;
  /** Creates a style of a type (stage #4147, TS8, decision 31); returns its id. */
  createStyle(
    type: AnnotationTypeRef,
    name: string,
    values?: TypedValues,
  ): ActionResult<string>;
  /** Renames a style (decision 31); the users keep following it. */
  renameStyle(styleId: string, name: string): ActionResult;
  /** Replaces the values a style sets, for every user (decision 19). */
  setStyleValues(styleId: string, values: TypedValues): ActionResult;
  /** Copies a style under `name` (the window picks a free one); returns the copy's id. */
  duplicateStyle(styleId: string, name: string): ActionResult<string>;
  /** Deletes a style after detaching every user, so no look changes (decision 20). */
  deleteStyle(styleId: string): ActionResult;
  /** Adds the example style `name` the library declares on `type` (decision 31); returns its id. */
  addStyleFromLibrary(type: AnnotationTypeRef, name: string): ActionResult<string>;
}

export interface StyleActionDeps {
  readonly store: ProjectStore;
  readonly newId: () => string;
}

export function createStyleActions({ store, newId }: StyleActionDeps): StyleActions {
  return {
    applyStyle: (annotationId, styleId) =>
      store.apply((p) => applyStyle(p, annotationId, styleId, { newId })),
    detachStyle: (annotationId) =>
      store.apply((p) => detachStyle(p, annotationId, { newId })),
    resetStyleField: (annotationId, key) =>
      store.apply((p) => resetStyleField(p, annotationId, key)),
    resetStyle: (annotationId) => store.apply((p) => resetStyle(p, annotationId)),
    createStyle: (type, name, values = {}) =>
      withNewId(
        newId,
        (id) => (p) => createStyle(p, { id, type, name, values }, { newId }),
      ),
    renameStyle: (styleId, name) =>
      store.apply((p) => updateStyle(p, styleId, { name }, { newId }), PROJECT_WIDE),
    setStyleValues: (styleId, values) =>
      store.apply((p) => updateStyle(p, styleId, { values }, { newId }), PROJECT_WIDE),
    duplicateStyle: (styleId, name) =>
      withNewId(newId, (id) => (p) => {
        const source = requireStyle(p, styleId);
        return createStyle(
          p,
          { id, type: source.type, name, values: source.values },
          { newId },
        );
      }),
    deleteStyle: (styleId) =>
      store.apply((p) => deleteStyle(p, styleId, { newId }), PROJECT_WIDE),
    addStyleFromLibrary: (type, name) =>
      withNewId(newId, (id) => (p) => {
        const example = exampleStyle(p, type, name);
        return createStyle(
          p,
          { id, type, name: example.name, values: example.values as TypedValues },
          { newId },
        );
      }),
  };

  /** Runs `op` as one history entry with a fresh id and returns the id. */
  function withNewId(
    makeId: () => string,
    op: (id: string) => (p: Project) => Project,
  ): ActionResult<string> {
    const id = makeId();
    const result = store.apply(op(id));
    return result.ok ? { ok: true, value: id } : result;
  }
}

/** The example style `name` of the type (compared ignoring case); fails with `unknown-style` without it. */
function exampleStyle(p: Project, type: AnnotationTypeRef, name: string) {
  const resolved = findSpecType(p, type) ?? fail('unknown-type', type.typeId);
  const key = fold(name.trim());
  const found = (resolved.type.styles ?? []).find((s) => fold(s.name.trim()) === key);
  return found ?? fail('unknown-style', name);
}

/**
 * Makes a freshly created annotation use `styleId` (decision 16): the linked fields the style sets are stored empty,
 * the copied ones take its values (new `_id`s for a table's rows) and the other fields keep what the creation gave.
 * Used by the creation of a component instance, whose values (`preview`) come from the model's creation.
 */
export function createdFromStyle(
  p: Project,
  annotationId: string,
  styleId: string,
  newId: () => string,
): Project {
  const a = annotationOf(p, annotationId);
  const style = requireStyle(p, styleId);
  if (a.type === null || a.values === null) return p;
  const resolved = findSpecType(p, a.type);
  if (resolved === null) return p;
  const next: Annotation = {
    ...a,
    values: valuesWithStyle(a.values, resolved.type, style, newId, false),
    style: styleId,
  };
  return { ...p, annotations: p.annotations.map((x) => (x.id === a.id ? next : x)) };
}
