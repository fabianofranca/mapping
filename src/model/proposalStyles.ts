import { z } from 'zod';
import {
  ICONS_FORMAT,
  ICONS_FORMAT_VERSION,
  ICON_NAME_PATTERN,
  DEFAULT_ICON_VIEWBOX,
  parseIconsFile,
  type IconDef,
  type IconSet,
} from './components/icons';
import { isRecord } from './isRecord';
import type { Change } from './proposal';
import { jsonValue } from './schema';
import { ICON_PACK_ID_RE, iconPackFile } from './styleInvariants';
import {
  columnsFieldKey,
  columnsFieldSchema,
  columnsFieldValue,
  columnsFieldsChanged,
  columnsWholeSchema,
  columnsWithField,
} from './proposalColumns';
import type { Annotation, JsonValue, Project, ProjectIconPack, Style } from './types';

// Type styles and icon packs in a proposal (stage #4147, formatVersion 18): the `style` and `iconPack` change
// entities and the annotation's `style` field. This module owns the values, the diff, the reader's schemas and
// header check, the field edits the apply step uses and the issue mapping. The other proposal modules call it, and
// it only imports types from them (no runtime cycle). Both entities live at the project level (no `imageId` or
// `markingId`).
//
// - `style`: created and removed whole as `{ id, name, type: { specId, typeId }, values }`; updated by `name` and
//   `values.<key>` (`null` = the key leaves the style).
// - `iconPack`: created and removed whole as `{ id, name, file, icons }` (`file` is exactly `icons/<id>.json`,
//   `icons` the `mapping-icons` file or `null`); updated by `name` and `icons.<name>` (an icon definition, `null` =
//   the icon leaves the pack). The file of a created pack waits in `proposals/<id>/icons/<pack>.json` and is moved
//   when the proposal is applied, like a package file.
// - the annotation's `style` field: the style id, `null` = no style (the key is never stored as `null`).

/** Prefix of the field that holds one style value: `values.<key>`. */
export const STYLE_VALUES_PREFIX = 'values.';
/** Prefix of the field that holds one icon of a pack: `icons.<name>`. */
export const PACK_ICONS_PREFIX = 'icons.';

const suffixOf = (field: string | null, prefix: string): string | null => {
  if (field === null || !field.startsWith(prefix)) return null;
  const rest = field.slice(prefix.length);
  return rest === '' ? null : rest;
};

/** The key of a `values.<key>` field; `null` for any other field or an empty key. */
export const styleValueKey = (field: string | null): string | null =>
  suffixOf(field, STYLE_VALUES_PREFIX);

/** The icon name of an `icons.<name>` field; `null` for any other field or an empty name. */
export const packIconName = (field: string | null): string | null =>
  suffixOf(field, PACK_ICONS_PREFIX);

/** Is the file exactly `icons/<id>.json`, with an id of the pattern `^[a-z0-9][a-z0-9-]*$`? */
export function isProposalIconPackFile(file: string): boolean {
  const match = /^icons\/([^/]+)\.json$/.exec(file);
  return match !== null && ICON_PACK_ID_RE.test(match[1] ?? '');
}

const hasStyle = (value: JsonValue): boolean =>
  isRecord(value) && typeof value.style === 'string' && value.style !== '';

/**
 * Does any change carry a style, an icon pack or an annotation's `style` (formatVersion 18)? The `style` field
 * of an annotation, and a `style` in the whole value of a created or removed annotation, count.
 */
export function usesStyles(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'style' ||
      c.entity === 'iconPack' ||
      (c.entity === 'annotation' &&
        (c.field === 'style' ||
          (c.kind === 'create' && hasStyle(c.to)) ||
          (c.kind === 'remove' && hasStyle(c.from)))),
  );
}

/** `icons/<id>.json` of the icon pack a change creates; `null` for any other change or an invalid file name. */
export function createdIconPackFile(
  c: Pick<Change, 'entity' | 'kind' | 'to'>,
): string | null {
  if (c.entity !== 'iconPack' || c.kind !== 'create') return null;
  const file = isRecord(c.to) ? c.to.file : undefined;
  return typeof file === 'string' && isProposalIconPackFile(file) ? file : null;
}

// ---------------------------------------------------------------------------
// Values

const json = (value: unknown): JsonValue =>
  JSON.parse(JSON.stringify(value ?? null)) as JsonValue;

/** The value of a style in a proposal: `{ id, name, type, values }`. */
export function styleValue(s: Style): JsonValue {
  return json({
    id: s.id,
    name: s.name,
    type: { specId: s.type.specId, typeId: s.type.typeId },
    values: s.values,
    ...(s.columns === undefined ? {} : { columns: s.columns }),
  });
}

/** The value of an icon pack in a proposal: `{ id, name, file, icons }` (`icons` is `null` for a pack with no file). */
export function iconPackValue(pack: ProjectIconPack): JsonValue {
  return json({ id: pack.id, name: pack.name, file: pack.file, icons: pack.icons });
}

const keysSorted = (_key: string, value: unknown): unknown =>
  isRecord(value) && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      )
    : value;

/** Equality of JSON values without depending on key order. */
function sameJson(a: JsonValue, b: JsonValue): boolean {
  return JSON.stringify(a, keysSorted) === JSON.stringify(b, keysSorted);
}

type FieldHolder = Pick<Change, 'kind' | 'entityId' | 'field'>;

/** The value of the `key` of a record; `null` when the record does not have it. */
const entryOf = (record: Readonly<Record<string, unknown>>, key: string): JsonValue =>
  Object.hasOwn(record, key) ? json(record[key]) : null;

/** The current value of a style change: the whole value, the name or one value; `undefined` if it does not exist. */
export function currentStyleValue(p: Project, c: FieldHolder): JsonValue | undefined {
  const style = p.styles?.find((s) => s.id === c.entityId);
  if (style === undefined) return undefined;
  if (c.kind !== 'update' || c.field === null) return styleValue(style);
  if (c.field === 'name') return style.name;
  if (columnsFieldKey(c.field) !== null) return columnsFieldValue(style, c.field);
  const key = styleValueKey(c.field);
  return key === null ? undefined : entryOf(style.values, key);
}

/** The current value of an icon pack change: the whole value, the name or one icon; `undefined` if it does not exist. */
export function currentIconPackValue(p: Project, c: FieldHolder): JsonValue | undefined {
  const pack = p.iconPacks?.find((x) => x.id === c.entityId);
  if (pack === undefined) return undefined;
  if (c.kind !== 'update' || c.field === null) return iconPackValue(pack);
  if (c.field === 'name') return pack.name;
  const name = packIconName(c.field);
  return name === null ? undefined : entryOf(pack.icons?.icons ?? {}, name);
}

/** The current value of an annotation's `style` field: the style id, or `null` for none. */
export const annotationStyleValue = (a: Annotation): JsonValue => a.style ?? null;

// ---------------------------------------------------------------------------
// Reader: schemas and header

const text = z.string().trim().min(1, 'cannot be empty');
const id = z.string().min(1, 'cannot be empty');
const typeRef = z.object({ specId: id, typeId: id }).strict();

const styleWhole = z
  .object({
    id,
    name: text,
    type: typeRef,
    values: z.record(z.string(), jsonValue),
    columns: columnsWholeSchema.optional(),
  })
  .strict();

/** The `mapping-icons` content of a pack: a valid file, or `null` for a pack whose file is missing. */
const packIcons = z.unknown().superRefine((value, ctx) => {
  if (value === null) return;
  const result = parseIconsFile(value);
  if (result.ok) return;
  for (const message of result.errors) ctx.addIssue({ code: 'custom', message });
});

const packWhole = z
  .object({
    id: z.string().regex(ICON_PACK_ID_RE, 'use [a-z0-9][a-z0-9-]*'),
    name: text,
    file: z.string(),
    icons: packIcons,
  })
  .strict()
  .superRefine((pack, ctx) => {
    if (pack.file !== iconPackFile(pack.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['file'],
        message: `must be "${iconPackFile(pack.id)}"`,
      });
    }
  });

/** One icon definition, checked as a one-icon `mapping-icons` file of the newest version. */
const iconDefinition = z.unknown().superRefine((value, ctx) => {
  const result = parseIconsFile({
    format: ICONS_FORMAT,
    formatVersion: ICONS_FORMAT_VERSION,
    viewBox: DEFAULT_ICON_VIEWBOX,
    icons: { icon: value },
  });
  if (result.ok) return;
  for (const message of result.errors) {
    ctx.addIssue({ code: 'custom', message: message.replace(/^icons\.icon\.?/, '') });
  }
});

/**
 * Schema of the whole value of a style or icon pack (creation and removal carry the same shape). A pack must
 * carry its `icons` key (the file, or `null`).
 */
export function styleWholeSchema(entity: 'style' | 'iconPack'): z.ZodType {
  if (entity === 'style') return styleWhole;
  return z
    .custom<unknown>((v) => isRecord(v) && Object.hasOwn(v, 'icons'), {
      message: 'icons: required (the pack file, or null)',
    })
    .pipe(packWhole);
}

/** Schema of the value of the `field` of a style or icon pack; `null` if it is not a field of it. */
export function styleFieldSchema(
  entity: 'style' | 'iconPack',
  field: string,
): z.ZodType | null {
  if (field === 'name') return text;
  if (entity === 'style') {
    if (columnsFieldKey(field) !== null) return columnsFieldSchema;
    return styleValueKey(field) === null ? null : jsonValue;
  }
  const name = packIconName(field);
  return name !== null && ICON_NAME_PATTERN.test(name) ? iconDefinition.nullable() : null;
}

/** The `style` field of an annotation: the style id, or `null` for none. */
export const annotationStyleSchema: z.ZodType = id.nullable();

type Header = Pick<Change, 'entity' | 'entityId' | 'imageId' | 'markingId'>;
type Add = (path: (string | number)[], message: string) => void;

/** Rules of the header of a style or icon pack change: project level, and the id pattern of a pack. */
export function checkStylesHeader(c: Header, add: Add): void {
  if (c.entity !== 'style' && c.entity !== 'iconPack') return;
  if (c.imageId !== null || c.markingId !== null) {
    add(['imageId'], 'project changes have neither imageId nor markingId');
  }
  if (c.entity === 'iconPack' && !ICON_PACK_ID_RE.test(c.entityId)) {
    add(['entityId'], 'invalid icon pack id; use [a-z0-9][a-z0-9-]*');
  }
}

// ---------------------------------------------------------------------------
// Diff

type Draft = Omit<Change, 'id'>;

const headerOf = (
  entity: 'style' | 'iconPack',
  entityId: string,
): Pick<Draft, 'entity' | 'entityId' | 'imageId' | 'markingId'> => ({
  entity,
  entityId,
  imageId: null,
  markingId: null,
});

/** The keys of `after` (in its order) and, at the end, those that only `before` has. */
function keysOf(
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): string[] {
  return [
    ...Object.keys(after),
    ...Object.keys(before).filter((k) => !Object.hasOwn(after, k)),
  ];
}

function fieldDrafts(
  base: Pick<Draft, 'entity' | 'entityId' | 'imageId' | 'markingId'>,
  prefix: string,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): Draft[] {
  const out: Draft[] = [];
  for (const key of keysOf(before, after)) {
    const from = entryOf(before, key);
    const to = entryOf(after, key);
    if (!sameJson(from, to)) {
      out.push({ ...base, kind: 'update', field: prefix + key, from, to });
    }
  }
  return out;
}

function nameDraft(
  base: Pick<Draft, 'entity' | 'entityId' | 'imageId' | 'markingId'>,
  before: string,
  after: string,
): Draft[] {
  return before === after
    ? []
    : [{ ...base, kind: 'update', field: 'name', from: before, to: after }];
}

/**
 * The creations in the order of `after`, the updates of what exists on both sides and the removals at the end,
 * of one list of identified items: the generic walk behind `styleChanges` and `iconPackChanges`.
 */
function listDrafts<T extends { readonly id: string }>(
  entity: 'style' | 'iconPack',
  before: readonly T[],
  after: readonly T[],
  value: (item: T) => JsonValue,
  updates: (was: T, next: T) => Draft[],
): Draft[] {
  const was = new Map(before.map((item) => [item.id, item]));
  const kept = new Set(after.map((item) => item.id));
  const out: Draft[] = [];
  for (const next of after) {
    const old = was.get(next.id);
    if (old === undefined) {
      out.push({
        ...headerOf(entity, next.id),
        kind: 'create',
        field: null,
        from: null,
        to: value(next),
      });
    } else out.push(...updates(old, next));
  }
  for (const gone of before) {
    if (kept.has(gone.id)) continue;
    out.push({
      ...headerOf(entity, gone.id),
      kind: 'remove',
      field: null,
      from: value(gone),
      to: null,
    });
  }
  return out;
}

/** The style changes between `base` and `after`: creations, `name` and `values.<key>` updates, removals. */
export function styleChanges(base: Project, after: Project): Draft[] {
  return listDrafts(
    'style',
    base.styles ?? [],
    after.styles ?? [],
    styleValue,
    (was, next) => {
      const header = headerOf('style', next.id);
      return [
        ...nameDraft(header, was.name, next.name),
        ...fieldDrafts(header, STYLE_VALUES_PREFIX, was.values, next.values),
        ...columnsFieldsChanged(was, next).flatMap((field): Draft[] => {
          const from = columnsFieldValue(was, field) ?? null;
          const to = columnsFieldValue(next, field) ?? null;
          return sameJson(from, to)
            ? []
            : [{ ...header, kind: 'update', field, from, to }];
        }),
      ];
    },
  );
}

/**
 * The icons of a set that a pack with no content starts from, one update per icon: an update carries no header, so a
 * `viewBox` other than the default travels in each icon (an icon's own wins) and the apply rebuilds the same drawing.
 */
function withSetViewBox(set: IconSet | null): Readonly<Record<string, IconDef>> {
  if (set === null) return {};
  const [w, h] = DEFAULT_ICON_VIEWBOX;
  if (set.viewBox[0] === w && set.viewBox[1] === h) return set.icons;
  return Object.fromEntries(
    Object.entries(set.icons).map(([name, def]) => [
      name,
      { ...def, viewBox: def.viewBox ?? set.viewBox },
    ]),
  );
}

/** The icon pack changes between `base` and `after`: creations, `name` and `icons.<name>` updates, removals. */
export function iconPackChanges(base: Project, after: Project): Draft[] {
  return listDrafts(
    'iconPack',
    base.iconPacks ?? [],
    after.iconPacks ?? [],
    iconPackValue,
    (was, next) => {
      const header = headerOf('iconPack', next.id);
      return [
        ...nameDraft(header, was.name, next.name),
        ...fieldDrafts(
          header,
          PACK_ICONS_PREFIX,
          was.icons?.icons ?? {},
          was.icons === null ? withSetViewBox(next.icons) : (next.icons?.icons ?? {}),
        ),
      ];
    },
  );
}

// ---------------------------------------------------------------------------
// Apply

/** The style of a creation or a removed value, as the project holds it; the name is stored trimmed. */
export function decodeStyle(value: JsonValue): Style {
  const v = isRecord(value) ? value : {};
  const type = isRecord(v.type) ? v.type : {};
  return {
    id: v.id as string,
    name: (v.name as string).trim(),
    type: { specId: type.specId as string, typeId: type.typeId as string },
    values: (isRecord(v.values) ? v.values : {}) as Style['values'],
    ...(isRecord(v.columns) ? { columns: v.columns as unknown as Style['columns'] } : {}),
  };
}

/** The icon pack of a creation, as the project holds it: the reference plus the content of its file. */
export function decodeIconPack(value: JsonValue): ProjectIconPack {
  const v = isRecord(value) ? value : {};
  return {
    id: v.id as string,
    name: (v.name as string).trim(),
    file: v.file as string,
    icons: isRecord(v.icons) ? (v.icons as unknown as IconSet) : null,
  };
}

const trimmed = (value: JsonValue): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

/** The style with the change's field applied: `name` or `values.<key>` (`null` removes the key); `null` if it does not fit. */
export function styleWithField(style: Style, field: string, to: JsonValue): Style | null {
  if (field === 'name') {
    const name = trimmed(to);
    return name === null ? null : { ...style, name };
  }
  if (columnsFieldKey(field) !== null) {
    const columns = columnsWithField(style.columns, field, to);
    if (columns === null) return null;
    const { columns: _old, ...rest } = style;
    void _old;
    return columns === undefined ? rest : { ...rest, columns };
  }
  const key = styleValueKey(field);
  if (key === null) return null;
  const values = Object.fromEntries(
    Object.entries(style.values).filter(([k]) => k !== key),
  );
  return { ...style, values: to === null ? values : { ...values, [key]: to } };
}

/** The set a pack with no content starts from when an icon is added to it. */
const emptySet = (): IconSet =>
  ({
    format: ICONS_FORMAT,
    formatVersion: ICONS_FORMAT_VERSION,
    viewBox: DEFAULT_ICON_VIEWBOX,
    icons: {},
  }) as unknown as IconSet;

/** The pack with one icon replaced, added or removed; `null` if the pack would no longer be a valid file. */
function packWithIcon(
  pack: ProjectIconPack,
  name: string,
  to: JsonValue,
): ProjectIconPack | null {
  const set = pack.icons ?? emptySet();
  const def = to as unknown as IconDef;
  let entries = Object.entries(set.icons);
  if (to === null) entries = entries.filter(([k]) => k !== name);
  else if (Object.hasOwn(set.icons, name)) {
    entries = entries.map(([k, old]): [string, IconDef] => [k, k === name ? def : old]);
  } else entries = [...entries, [name, def]];
  if (entries.length === 0) return null;
  const next: IconSet = { ...set, icons: Object.fromEntries(entries) };
  return parseIconsFile(next).ok ? { ...pack, icons: next } : null;
}

/** The pack with the change's field applied: `name` or `icons.<name>`; `null` if it does not fit. */
export function packWithField(
  pack: ProjectIconPack,
  field: string,
  to: JsonValue,
): ProjectIconPack | null {
  if (field === 'name') {
    const name = trimmed(to);
    return name === null ? null : { ...pack, name };
  }
  const name = packIconName(field);
  return name === null ? null : packWithIcon(pack, name, to);
}

/** The annotation with its `style` set, or the key removed for `null` (a `null` is never stored). */
export function annotationWithStyle(a: Annotation, to: JsonValue): Annotation | null {
  if (to === null) {
    const { style: _style, ...rest } = a;
    void _style;
    return rest;
  }
  return typeof to === 'string' && to !== '' ? { ...a, style: to } : null;
}

/** An annotation creation value without a `style` that is `null` (the key is never kept). */
export function withoutNullStyle(
  value: Readonly<Record<string, JsonValue>>,
): Readonly<Record<string, JsonValue>> {
  if (value.style !== null) return value;
  const { style: _style, ...rest } = value;
  void _style;
  return rest;
}

/** The pack file a created icon pack brings: where it waits in the proposal and where it goes. */
export interface ProposalIconPackFile {
  readonly id: string;
  /** `icons/<id>.json`, the final path in the project. */
  readonly file: string;
  /** `proposals/<id>/icons/<pack>.json`, where the file waits. */
  readonly from: string;
}

// ---------------------------------------------------------------------------
// Validation of the accepted set

/** The invariant codes that tie an annotation to a style: the changes behind them are the link and the style's own. */
export const STYLE_LINK_ISSUES: ReadonlySet<string> = new Set([
  'style-missing',
  'style-type-mismatch',
  'style-on-free',
]);

/**
 * The changes behind a style link invariant (`id` is the annotation, `otherId` the style): the annotation's `style`,
 * `type` and creation, and the creation or removal of the style. `changeIds` are the accepted ones (rejecting one
 * resolves it), `related` the undecided that could (accepting the style's creation, or the annotation's detach).
 */
export function styleIssueChanges(
  issue: { readonly id: string; readonly otherId?: string },
  unapplied: readonly Change[],
  decided: (c: Change) => boolean,
  accepted: (c: Change) => boolean,
): { changeIds: string[]; related: string[] } {
  const set = unapplied.filter(
    (c) =>
      (c.entity === 'annotation' &&
        c.entityId === issue.id &&
        (c.kind === 'create' || c.field === 'style' || c.field === 'type')) ||
      (c.entity === 'style' && c.entityId === issue.otherId && c.kind !== 'update'),
  );
  return {
    changeIds: set.filter(accepted).map((c) => c.id),
    related: set.filter((c) => !decided(c)).map((c) => c.id),
  };
}
