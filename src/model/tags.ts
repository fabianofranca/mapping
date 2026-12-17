import { fail } from './errors';
import { isTagIdList } from './fieldValues';
import { HEX_COLOR_RE } from './hexColor';
import type { InvariantCode } from './invariants';
import { LAYER_PALETTE } from './layers';
import { annotationOf } from './projectIndex';
import { TAG_SET_RE, type SpecTagSetField } from './spec';
import { isIconValue } from './specStyles';
import { fieldOf, typeOfAnnotation, unknownFieldAmong } from './specLookup';
import type { Annotation, JsonValue, Project, Tag } from './types';

// The tags of the tag sets (schema 32, stage #5100, decisions 25 to 28). A `tagSet` field's value is a list of ids of
// the project's `tags` of the field's `set`; a set has no entity (it exists while a field cites it or a tag holds
// it). Every operation is pure and immutable and returns a new project, so one call is one undo entry. An id that is
// not a tag of the field's set stays stored and is the `unknown-tag` pending item: nothing is lost.

/** The tags of a set, in the order of the project's list. */
export function tagsOfSet(p: Project, set: string): readonly Tag[] {
  return (p.tags ?? []).filter((t) => t.set === set);
}

function tagOf(p: Project, tagId: string): Tag {
  return (p.tags ?? []).find((t) => t.id === tagId) ?? fail('unknown-tag', tagId);
}

/** The `tagSet` fields of the annotation's type that cite `set` (all of them when `set` is `undefined`). */
function tagSetFields(
  p: Project,
  a: Annotation,
  set?: string,
): readonly SpecTagSetField[] {
  if (a.values === null) return [];
  const type = typeOfAnnotation(p, a)?.type;
  if (!type) return [];
  return type.fields.filter(
    (f): f is SpecTagSetField =>
      f.type === 'tagSet' && (set === undefined || f.set === set),
  );
}

/** The ids a value holds: the list itself, or none for an absent value or one that is not a list of texts. */
function idsOf(value: JsonValue | undefined): readonly string[] {
  return isTagIdList(value) ? value : [];
}

/** Writes the list of a `tagSet` value: an empty list is never written (the key leaves the values). */
function withIds(a: Annotation, key: string, ids: readonly string[]): Annotation {
  const { [key]: _old, ...rest } = a.values ?? {};
  void _old;
  return { ...a, values: ids.length === 0 ? rest : { ...rest, [key]: [...ids] } };
}

/** Replaces the annotations that `change` returns a new object for. */
function mapAnnotations(
  p: Project,
  change: (a: Annotation) => Annotation,
): readonly Annotation[] {
  return p.annotations.map((a) => change(a));
}

/** The ids of a `tagSet` value that are not tags of `set` (they stay stored: the `unknown-tag` pending item). */
export function unknownTagIds(
  p: Project,
  set: string,
  value: JsonValue | undefined,
): readonly string[] {
  const known = new Set(tagsOfSet(p, set).map((t) => t.id));
  return idsOf(value).filter((id) => !known.has(id));
}

/** The text of a `tagSet` value: the tag names, in the order of the value, an unknown id as it is stored. */
export function tagSetText(
  p: Project,
  set: string,
  value: JsonValue | undefined,
): string {
  const byId = new Map(tagsOfSet(p, set).map((t) => [t.id, t.name]));
  return idsOf(value)
    .map((id) => byId.get(id) ?? id)
    .join(', ');
}

/** The usage count of each tag id of a set: the number of annotations whose value holds the id. */
export function tagUsageCounts(p: Project, set: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const a of p.annotations) {
    const seen = new Set<string>();
    for (const field of tagSetFields(p, a, set)) {
      for (const id of idsOf(a.values?.[field.key])) seen.add(id);
    }
    for (const id of seen) counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/** The number of annotations whose value holds the tag (0 for an id that is not a tag). */
export function tagUsage(p: Project, tagId: string): number {
  const tag = (p.tags ?? []).find((t) => t.id === tagId);
  return tag === undefined ? 0 : (tagUsageCounts(p, tag.set)[tagId] ?? 0);
}

/** The first palette color that no tag of the set uses, starting over when all are used. */
export function nextTagColor(p: Project, set: string): string {
  const used = new Set(tagsOfSet(p, set).map((t) => t.color.toUpperCase()));
  return LAYER_PALETTE.find((c) => !used.has(c.toUpperCase())) ?? LAYER_PALETTE[0]!;
}

/** The key two tag names of a set are compared by: trimmed, without case (accents count). */
export const nameKey = (name: string): string => name.trim().toLowerCase();

function checkedName(p: Project, set: string, name: string, exceptId?: string): string {
  const text = name.trim();
  if (text === '') fail('tag-name-empty');
  const clash = tagsOfSet(p, set).find(
    (t) => t.id !== exceptId && nameKey(t.name) === nameKey(text),
  );
  if (clash) fail('tag-name-taken', text);
  return text;
}

function checkedColor(color: string): string {
  if (!HEX_COLOR_RE.test(color)) fail('invalid-color', color);
  return color.toUpperCase();
}

function checkedIcon(icon: string): string {
  if (!isIconValue(icon)) fail('invalid-value', icon);
  return icon;
}

function replaceTag(p: Project, tagId: string, change: (t: Tag) => Tag): Project {
  return { ...p, tags: (p.tags ?? []).map((t) => (t.id === tagId ? change(t) : t)) };
}

/** What `createTag` takes: the color defaults to the next free one of the set. */
export interface NewTag {
  readonly set: string;
  readonly name: string;
  readonly id?: string;
  readonly color?: string;
  readonly icon?: string;
  readonly description?: string;
}

/** The `icon` and `description` keys a new tag carries: only the ones given (the description trimmed, not empty). */
function optionalTagKeys(input: NewTag): { icon?: string; description?: string } {
  const description = input.description?.trim() ?? '';
  return {
    ...(input.icon === undefined ? {} : { icon: checkedIcon(input.icon) }),
    ...(description === '' ? {} : { description }),
  };
}

/**
 * Create (decision 28): the name is trimmed, not empty and unique in the set without case (`tag-name-empty`,
 * `tag-name-taken`); the color is the first palette color the set does not use. A set name that is not
 * `[a-z0-9][a-z0-9-]*` is `invalid-name`.
 */
export function createTag(p: Project, input: NewTag): Project {
  if (!TAG_SET_RE.test(input.set)) fail('invalid-name', input.set);
  const id = input.id ?? crypto.randomUUID();
  if (id === '' || (p.tags ?? []).some((t) => t.id === id)) fail('duplicate-id', id);
  const name = checkedName(p, input.set, input.name);
  const tag: Tag = {
    id,
    set: input.set,
    name,
    color:
      input.color === undefined ? nextTagColor(p, input.set) : checkedColor(input.color),
    ...optionalTagKeys(input),
  };
  return { ...p, tags: [...(p.tags ?? []), tag] };
}

/** The `tagSet` field `key` of the annotation, or the error that says why it is not one. */
function tagSetFieldOf(p: Project, annotationId: string, key: string): SpecTagSetField {
  const a = annotationOf(p, annotationId);
  const type = typeOfAnnotation(p, a)?.type;
  if (!type) fail('invalid-value', key);
  const field = fieldOf(type, key) ?? unknownFieldAmong(key, type.fields);
  if (field.type !== 'tagSet') fail('invalid-value', key);
  return field;
}

/** Assign: adds the tag's id at the end of the field's list, once. A tag of another set is `unknown-tag`. */
export function assignTag(
  p: Project,
  annotationId: string,
  fieldKey: string,
  tagId: string,
): Project {
  const field = tagSetFieldOf(p, annotationId, fieldKey);
  if (tagOf(p, tagId).set !== field.set) fail('unknown-tag', tagId);
  return {
    ...p,
    annotations: mapAnnotations(p, (a) => {
      if (a.id !== annotationId) return a;
      const ids = idsOf(a.values?.[fieldKey]);
      return ids.includes(tagId) ? a : withIds(a, fieldKey, [...ids, tagId]);
    }),
  };
}

/** Unassign: removes the id from the field's list (a stored id that is no tag too); an empty list is not written. */
export function unassignTag(
  p: Project,
  annotationId: string,
  fieldKey: string,
  tagId: string,
): Project {
  tagSetFieldOf(p, annotationId, fieldKey);
  return {
    ...p,
    annotations: mapAnnotations(p, (a) => {
      if (a.id !== annotationId) return a;
      const ids = idsOf(a.values?.[fieldKey]);
      return ids.includes(tagId)
        ? withIds(
            a,
            fieldKey,
            ids.filter((id) => id !== tagId),
          )
        : a;
    }),
  };
}

/** The ids of a list with `from` replaced by `into` in place, no id twice. */
function replacedIds(
  ids: readonly string[],
  from: string,
  into: string,
): readonly string[] {
  return [...new Set(ids.map((id) => (id === from ? into : id)))];
}

/** Rewrites every value of the set's fields that holds `from`: `into` takes its place (`null` removes it). */
function moveValues(
  p: Project,
  set: string,
  from: string,
  into: string | null,
): readonly Annotation[] {
  return mapAnnotations(p, (a) => {
    let next = a;
    for (const field of tagSetFields(p, a, set)) {
      const ids = idsOf(next.values?.[field.key]);
      if (!ids.includes(from)) continue;
      const moved =
        into === null ? ids.filter((id) => id !== from) : replacedIds(ids, from, into);
      next = withIds(next, field.key, moved);
    }
    return next;
  });
}

/**
 * Merge: the tag `fromId` leaves its set and its markings take `intoId` in its place (no duplicates). Both tags
 * must be of the same set.
 */
export function mergeTags(p: Project, fromId: string, intoId: string): Project {
  const from = tagOf(p, fromId);
  const into = tagOf(p, intoId);
  if (from.set !== into.set || from.id === into.id) {
    fail('invalid-arguments', 'a merge needs two different tags of the same set');
  }
  return {
    ...p,
    tags: (p.tags ?? []).filter((t) => t.id !== fromId),
    annotations: moveValues(p, from.set, fromId, intoId),
  };
}

/**
 * Rename (decision 28): trims the name. Renaming to a name another tag of the set already has (without case)
 * merges: that tag's markings move to the existing tag and the renamed one leaves the set.
 */
export function renameTag(p: Project, tagId: string, name: string): Project {
  const tag = tagOf(p, tagId);
  const text = name.trim();
  if (text === '') fail('tag-name-empty');
  const existing = tagsOfSet(p, tag.set).find(
    (t) => t.id !== tagId && nameKey(t.name) === nameKey(text),
  );
  if (existing) return mergeTags(p, tagId, existing.id);
  return replaceTag(p, tagId, (t) => ({ ...t, name: text }));
}

/** Recolor: `#RRGGBB`, written in upper case. */
export function recolorTag(p: Project, tagId: string, color: string): Project {
  tagOf(p, tagId);
  const next = checkedColor(color);
  return replaceTag(p, tagId, (t) => ({ ...t, color: next }));
}

/** Sets the tag's icon (an `icon` value), or removes it with `null`. */
export function setTagIcon(p: Project, tagId: string, icon: string | null): Project {
  tagOf(p, tagId);
  const next = icon === null ? undefined : checkedIcon(icon);
  return replaceTag(p, tagId, ({ icon: _icon, ...rest }) => {
    void _icon;
    return next === undefined ? rest : { ...rest, icon: next };
  });
}

/** Sets the tag's description (trimmed), or removes it with `null` or an empty text. */
export function setTagDescription(
  p: Project,
  tagId: string,
  description: string | null,
): Project {
  tagOf(p, tagId);
  const next = description?.trim() ?? '';
  return replaceTag(p, tagId, ({ description: _description, ...rest }) => {
    void _description;
    return next === '' ? rest : { ...rest, description: next };
  });
}

/** Delete: the tag leaves the list and every value that held it (the app confirms with `tagUsage`). */
export function deleteTag(p: Project, tagId: string): Project {
  const tag = tagOf(p, tagId);
  const { tags: _tags, ...rest } = p;
  void _tags;
  const kept = (p.tags ?? []).filter((t) => t.id !== tagId);
  return {
    ...rest,
    ...(kept.length === 0 ? {} : { tags: kept }),
    annotations: moveValues(p, tag.set, tagId, null),
  };
}

// --- Invariants (v32, decision 26) -------------------------------------------------------------------------------

type Report = (code: InvariantCode, tag: Tag, otherId?: string) => void;

/** The first rule a tag breaks on its own (not against the other tags), as a code; `null` when it follows them all. */
function tagProblems(tag: Tag): InvariantCode[] {
  const codes: InvariantCode[] = [];
  if (!TAG_SET_RE.test(tag.set)) codes.push('tags-set');
  if (tag.name.trim() === '' || tag.name !== tag.name.trim()) codes.push('tags-name');
  if (!HEX_COLOR_RE.test(tag.color)) codes.push('tags-color');
  if (tag.icon !== undefined && !isIconValue(tag.icon)) codes.push('tags-icon');
  return codes;
}

/**
 * The invariants of the project's tags: a unique non-empty id (`tags-id`), a set of the shape `[a-z0-9][a-z0-9-]*`
 * (`tags-set`), a name trimmed, not empty and unique in its set without case (`tags-name`), a `#RRGGBB` color
 * (`tags-color`) and, when there is one, an `icon` value (`tags-icon`). Structural: independent of the specializations.
 */
export function validateTags(p: Project, report: Report): void {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const tag of p.tags ?? []) {
    if (tag.id === '' || ids.has(tag.id)) report('tags-id', tag);
    ids.add(tag.id);
    const codes = tagProblems(tag);
    const key = `${tag.set}\u0000${nameKey(tag.name)}`;
    if (names.has(key) && !codes.includes('tags-name')) codes.push('tags-name');
    names.add(key);
    for (const code of codes) report(code, tag);
  }
}
