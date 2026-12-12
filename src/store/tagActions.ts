import {
  assignTag,
  createTag,
  deleteTag,
  mergeTags,
  recolorTag,
  renameTag,
  setTagDescription,
  setTagIcon,
  typeOfAnnotation,
  unassignTag,
  type Annotation,
  type Project,
} from '../model';
import { isTagIdList } from '../model/fieldValues';
import type { ActionResult, ProjectStore } from './history';

// Tag actions (stage #5100, C3 and C4, decisions 28 to 30): create, assign, unassign, rename (merging onto an existing
// name), merge, recolor, icon, description and delete. Each action is one history entry (`store.apply`); the rules live in `src/model/tags.ts`.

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
  /** Renames the tag; a name another tag of the set has merges the two (the app asks first, decision 30). */
  renameTag(tagId: string, name: string): ActionResult;
  /** The tag `fromId` leaves the set and its markings take `intoId`. */
  mergeTags(fromId: string, intoId: string): ActionResult;
  recolorTag(tagId: string, color: string): ActionResult;
  /** Sets the tag's icon, or removes it with `null`. */
  setTagIcon(tagId: string, icon: string | null): ActionResult;
  /** Sets the tag's description; `null` or empty removes it. */
  setTagDescription(tagId: string, description: string | null): ActionResult;
  /** Removes the tag from the list and from every value (the app confirms with the count). */
  deleteTag(tagId: string): ActionResult;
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
    renameTag: (tagId, name) => store.apply((p) => renameTag(p, tagId, name)),
    mergeTags: (fromId, intoId) => store.apply((p) => mergeTags(p, fromId, intoId)),
    recolorTag: (tagId, color) => store.apply((p) => recolorTag(p, tagId, color)),
    setTagIcon: (tagId, icon) => store.apply((p) => setTagIcon(p, tagId, icon)),
    setTagDescription: (tagId, description) =>
      store.apply((p) => setTagDescription(p, tagId, description)),
    deleteTag: (tagId) => store.apply((p) => deleteTag(p, tagId)),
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
