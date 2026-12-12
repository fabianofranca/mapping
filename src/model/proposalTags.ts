import { z } from 'zod';
import { isRecord } from './isRecord';
import type { Change } from './proposal';
import type { JsonValue, Project, Tag } from './types';

// Tags in a proposal (stage #5100, C2, decision 33; formatVersion 20, `PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION`): the
// `tag` change entity. It lives at the project level (no `imageId` or `markingId`) and is created and removed whole as
// `{ id, set, name, color, icon?, description? }`; it is updated by `name`, `color`, `icon` and `description` (`null`
// removes the icon or the description). The set never changes. A rename that merges is not one change: it is the
// removal of the merged tag and the update of the annotations that held it. An annotation's `tagSet` value changes
// through its `values.<key>` field, as any value does. Only 20 represents the entity (an earlier reader refuses it:
// "tags only exist in formatVersion 20 or later"). This module only imports types from the other proposal modules.

/** The fields a `tag` change updates. */
export const TAG_FIELDS = ['name', 'color', 'icon', 'description'] as const;
export type TagField = (typeof TAG_FIELDS)[number];

const isTagField = (field: string): field is TagField =>
  (TAG_FIELDS as readonly string[]).includes(field);

/** Does any change carry a tag (formatVersion 20)? */
export function usesTags(changes: readonly Change[]): boolean {
  return changes.some((c) => c.entity === 'tag');
}

const json = (value: unknown): JsonValue =>
  JSON.parse(JSON.stringify(value ?? null)) as JsonValue;

/** The value of a tag in a proposal: `{ id, set, name, color, icon?, description? }`. */
export function tagValue(t: Tag): JsonValue {
  return json({
    id: t.id,
    set: t.set,
    name: t.name,
    color: t.color,
    ...(t.icon === undefined ? {} : { icon: t.icon }),
    ...(t.description === undefined ? {} : { description: t.description }),
  });
}

type FieldHolder = Pick<Change, 'kind' | 'entityId' | 'field'>;

/** The current value of a tag change: the whole value or one field (`null` when it has none); `undefined` if the tag does not exist. */
export function currentTagValue(p: Project, c: FieldHolder): JsonValue | undefined {
  const tag = p.tags?.find((t) => t.id === c.entityId);
  if (tag === undefined) return undefined;
  if (c.kind !== 'update' || c.field === null) return tagValue(tag);
  return isTagField(c.field) ? json(tag[c.field] ?? null) : undefined;
}

// ---------------------------------------------------------------------------
// Reader: schemas and header

const text = z.string().trim().min(1, 'cannot be empty');
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'use #RRGGBB');

const tagWhole = z
  .object({
    id: z.string().min(1, 'cannot be empty'),
    set: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'use [a-z0-9][a-z0-9-]*'),
    name: text,
    color,
    icon: text.optional(),
    description: text.optional(),
  })
  .strict();

/** Schema of the whole value of a created or removed tag. */
export const tagWholeSchema: z.ZodType = tagWhole;

/** Schema of the value of the `field` of a tag; `null` if it is not a field of it. */
export function tagFieldSchema(field: string): z.ZodType | null {
  if (field === 'name') return text;
  if (field === 'color') return color;
  if (field === 'icon' || field === 'description') return text.nullable();
  return null;
}

type Header = Pick<Change, 'entity' | 'imageId' | 'markingId'>;
type Add = (path: (string | number)[], message: string) => void;

/** Rule of the header of a tag change: project level. */
export function checkTagsHeader(c: Header, add: Add): void {
  if (c.entity !== 'tag') return;
  if (c.imageId !== null || c.markingId !== null) {
    add(['imageId'], 'project changes have neither imageId nor markingId');
  }
}

// ---------------------------------------------------------------------------
// Diff

type Draft = Omit<Change, 'id'>;

const header = (
  entityId: string,
): Pick<Draft, 'entity' | 'entityId' | 'imageId' | 'markingId'> => ({
  entity: 'tag',
  entityId,
  imageId: null,
  markingId: null,
});

/** One `update` per field whose value differs between the two states of a tag. */
function fieldDrafts(old: Tag, next: Tag): Draft[] {
  return TAG_FIELDS.flatMap((field): Draft[] => {
    const from = json(old[field] ?? null);
    const to = json(next[field] ?? null);
    return JSON.stringify(from) === JSON.stringify(to)
      ? []
      : [{ ...header(next.id), kind: 'update', field, from, to }];
  });
}

/** The tag changes between `base` and `after`: creations in the order of `after`, field updates, removals at the end. */
export function tagChanges(base: Project, after: Project): Draft[] {
  const before = base.tags ?? [];
  const now = after.tags ?? [];
  const was = new Map(before.map((t) => [t.id, t]));
  const kept = new Set(now.map((t) => t.id));
  const out: Draft[] = [];
  for (const next of now) {
    const old = was.get(next.id);
    if (old === undefined) {
      out.push({
        ...header(next.id),
        kind: 'create',
        field: null,
        from: null,
        to: tagValue(next),
      });
      continue;
    }
    out.push(...fieldDrafts(old, next));
  }
  for (const gone of before) {
    if (kept.has(gone.id)) continue;
    out.push({
      ...header(gone.id),
      kind: 'remove',
      field: null,
      from: tagValue(gone),
      to: null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Apply

/** The tag of a creation, as the project holds it; the name is stored trimmed. */
export function decodeTag(value: JsonValue): Tag {
  const v = isRecord(value) ? value : {};
  return {
    id: v.id as string,
    set: v.set as string,
    name: (v.name as string).trim(),
    color: v.color as string,
    ...(typeof v.icon === 'string' ? { icon: v.icon } : {}),
    ...(typeof v.description === 'string' ? { description: v.description } : {}),
  };
}

/** The tag with the change's field applied (`null` removes an icon or description); `null` if it does not fit. */
export function tagWithField(tag: Tag, field: string, to: JsonValue): Tag | null {
  if (!isTagField(field)) return null;
  const schema = tagFieldSchema(field);
  if (schema === null || !schema.safeParse(to).success) return null;
  if (field === 'name') return { ...tag, name: (to as string).trim() };
  if (field === 'color') return { ...tag, color: to as string };
  const { [field]: _old, ...rest } = tag;
  void _old;
  return to === null ? rest : { ...rest, [field]: to as string };
}

/** The project with `tags` replaced; an empty list is not kept (the key is absent when there are none). */
export function withTagList(p: Project, tags: readonly Tag[]): Project {
  if (tags.length > 0) return { ...p, tags };
  const { tags: _tags, ...rest } = p;
  void _tags;
  return rest;
}
