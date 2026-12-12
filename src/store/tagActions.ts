import {
  assignTag,
  createTag,
  typeOfAnnotation,
  unassignTag,
  type Annotation,
  type Project,
} from '../model';
import { isTagIdList } from '../model/fieldValues';
import type { ActionResult, ProjectStore } from './history';

// Tag actions (stage #5100, C3, decisions 28 and 29): create a tag, assign and unassign one. Each action is one history
// entry (`store.apply`); the rules live in `src/model/tags.ts`.

export interface TagActions {
  /** Creates a tag in the set with the next free color (decision 28); returns its id. */
  createTag(set: string, name: string): ActionResult<string>;
  /** Adds the tag at the end of the annotation's `tagSet` field. */
  assignTag(annotationId: string, fieldKey: string, tagId: string): ActionResult;
  /** Removes the tag from the annotation's `tagSet` field. */
  unassignTag(annotationId: string, fieldKey: string, tagId: string): ActionResult;
  /** "Create tag" of the Details field: creates the tag in the field's set and assigns it, as one entry. */
  createAndAssignTag(
    annotationId: string,
    fieldKey: string,
    name: string,
  ): ActionResult<string>;
}

export interface TagActionDeps {
  readonly store: ProjectStore;
  readonly newId: () => string;
}

export function createTagActions({ store, newId }: TagActionDeps): TagActions {
  return {
    createTag: (set, name) => withNewId((id) => (p) => createTag(p, { id, set, name })),
    assignTag: (annotationId, fieldKey, tagId) =>
      store.apply((p) => assignTag(p, annotationId, fieldKey, tagId)),
    unassignTag: (annotationId, fieldKey, tagId) =>
      store.apply((p) => unassignTag(p, annotationId, fieldKey, tagId)),
    createAndAssignTag: (annotationId, fieldKey, name) =>
      withNewId((id) => (p) => {
        const set = setOfField(p, annotationId, fieldKey);
        return assignTag(createTag(p, { id, set, name }), annotationId, fieldKey, id);
      }),
  };

  /** Runs `op` as one history entry with a fresh id and returns the id. */
  function withNewId(op: (id: string) => (p: Project) => Project): ActionResult<string> {
    const id = newId();
    const result = store.apply(op(id));
    return result.ok ? { ok: true, value: id } : result;
  }
}

/** The set of the annotation's `tagSet` field `fieldKey` (empty when it is not one; `assignTag` then fails). */
function setOfField(p: Project, annotationId: string, fieldKey: string): string {
  const a = p.annotations.find((x) => x.id === annotationId);
  const field = a && typeOfAnnotation(p, a)?.type.fields.find((f) => f.key === fieldKey);
  return field?.type === 'tagSet' ? field.set : '';
}

/**
 * The ids of the annotations whose `tagSet` values hold any of `tagIds` (the List's Tags menu, decision 31). A value
 * that is not a list of ids holds none.
 */
export function annotationsHoldingTags(
  p: Project,
  tagIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const result = new Set<string>();
  for (const a of p.annotations) if (holdsAny(p, a, tagIds)) result.add(a.id);
  return result;
}

function holdsAny(p: Project, a: Annotation, tagIds: ReadonlySet<string>): boolean {
  const type = typeOfAnnotation(p, a)?.type;
  if (!type || a.values === null) return false;
  return type.fields.some((f) => {
    if (f.type !== 'tagSet') return false;
    const value = a.values?.[f.key];
    return isTagIdList(value) && value.some((id) => tagIds.has(id));
  });
}
