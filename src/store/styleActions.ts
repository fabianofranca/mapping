import {
  annotationOf,
  applyStyle,
  detachStyle,
  findSpecType,
  requireStyle,
  resetStyle,
  resetStyleField,
  valuesWithStyle,
  type Annotation,
  type Project,
} from '../model';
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
  };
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
