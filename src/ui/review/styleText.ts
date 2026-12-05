import { t } from '../../i18n';
import {
  fieldLabel,
  fieldOf,
  findSpecType,
  isRecord,
  packIconName,
  styleValueKey,
  type Change,
  type JsonValue,
  type Project,
} from '../../model';
import type { ReviewNames } from './changeText';

// The review's texts for the type styles and icon packs (stage #4147, TS5; decision 25: they sit in the review's
// Project group, with the same row as every other project-level change): the `style` and `iconPack` entities and the
// annotation's `style` field. Like the perspective texts, the title says it all. A style value keeps its summary
// ("from → to"). Names are looked up in the current project, then in the "as it would be" and, last, in the
// creation or removal the proposal carries; with none of them, the id.

const text = (v: JsonValue | undefined): string | null =>
  typeof v === 'string' && v !== '' ? v : null;

/** The project record with the id, from the current project or the preview. */
function lookup<T>(
  names: ReviewNames,
  get: (p: Project) => T | undefined,
): T | undefined {
  return get(names.current) ?? (names.preview ? get(names.preview) : undefined);
}

/** The whole value a creation or removal of the entity carries, in the proposal. */
function wholeRecord(
  names: ReviewNames,
  entity: Change['entity'],
  id: string,
): Record<string, JsonValue> | null {
  for (const c of names.proposal.changes) {
    if (c.entity !== entity || c.entityId !== id || c.kind === 'update') continue;
    const value = c.kind === 'remove' ? c.from : c.to;
    if (isRecord(value)) return value;
  }
  return null;
}

/** Name of a style: the one in the project, else the one a creation or removal carries, else its id. */
export function styleName(names: ReviewNames, id: string): string {
  const found = lookup(names, (p) => p.styles?.find((s) => s.id === id));
  return found?.name ?? text(wholeRecord(names, 'style', id)?.name) ?? id;
}

/** Name of an icon pack, resolved like a style's. */
export function iconPackName(names: ReviewNames, id: string): string {
  const found = lookup(names, (p) => p.iconPacks?.find((x) => x.id === id));
  return found?.name ?? text(wholeRecord(names, 'iconPack', id)?.name) ?? id;
}

/** The name of a style or an icon pack, or `null` for any other id (the id lookups of the review). */
export function styleOrPackName(project: Project, id: string): string | null {
  return (
    project.styles?.find((s) => s.id === id)?.name ??
    project.iconPacks?.find((x) => x.id === id)?.name ??
    null
  );
}

/** The label of a style's value: the field label in the style's type, else the key. */
function valueLabel(names: ReviewNames, c: Change, key: string): string {
  const project = names.preview ?? names.current;
  const style = lookup(names, (p) => p.styles?.find((s) => s.id === c.entityId));
  const ref = style?.type ?? typeRefOf(wholeRecord(names, 'style', c.entityId));
  const type = ref ? findSpecType(project, ref) : null;
  const field = type ? fieldOf(type.type, key) : null;
  return field ? fieldLabel(field) : key;
}

function typeRefOf(
  record: Record<string, JsonValue> | null,
): { specId: string; typeId: string } | null {
  const ref = record?.type;
  if (!isRecord(ref)) return null;
  const specId = text(ref.specId);
  const typeId = text(ref.typeId);
  return specId !== null && typeId !== null ? { specId, typeId } : null;
}

function styleText(names: ReviewNames, c: Change): string | null {
  if (c.kind === 'create') {
    return t('review.style.created', { name: styleName(names, c.entityId) });
  }
  if (c.kind === 'remove') {
    return t('review.style.removed', { name: styleName(names, c.entityId) });
  }
  if (c.field === 'name') {
    return t('review.style.renamed', { from: text(c.from) ?? '', to: text(c.to) ?? '' });
  }
  const key = styleValueKey(c.field);
  if (key === null) return null;
  return t('review.style.valueChanged', {
    name: styleName(names, c.entityId),
    field: valueLabel(names, c, key),
  });
}

function packText(names: ReviewNames, c: Change): string | null {
  const name = iconPackName(names, c.entityId);
  if (c.kind === 'create') return t('review.iconPack.created', { name });
  if (c.kind === 'remove') return t('review.iconPack.removed', { name });
  if (c.field === 'name') {
    return t('review.iconPack.renamed', {
      from: text(c.from) ?? '',
      to: text(c.to) ?? '',
    });
  }
  const icon = packIconName(c.field);
  if (icon === null) return null;
  if (c.from === null) return t('review.iconPack.iconAdded', { name, icon });
  if (c.to === null) return t('review.iconPack.iconRemoved', { name, icon });
  return t('review.iconPack.iconChanged', { name, icon });
}

/** The text of an annotation's `style` change: set, removed or changed. */
function annotationStyleText(names: ReviewNames, c: Change): string {
  const from = typeof c.from === 'string' ? styleName(names, c.from) : null;
  const to = typeof c.to === 'string' ? styleName(names, c.to) : null;
  if (from === null) return t('review.annotationStyle.set', { name: to ?? '' });
  if (to === null) return t('review.annotationStyle.removed', { name: from });
  return t('review.annotationStyle.changed', { from, to });
}

/**
 * The text of a style, icon pack or annotation `style` change; `null` for any other change (and for a field the
 * review does not tell, which falls back to the generic title).
 */
export function styleChangeText(names: ReviewNames, c: Change): string | null {
  if (c.entity === 'style') return styleText(names, c);
  if (c.entity === 'iconPack') return packText(names, c);
  if (c.entity === 'annotation' && c.kind === 'update' && c.field === 'style') {
    return annotationStyleText(names, c);
  }
  return null;
}

/** Does the title of the change say it all? Only a style value keeps its summary ("from → to"). */
export function styleTitleIsEnough(c: Change): boolean {
  return !(
    c.entity === 'style' &&
    c.kind === 'update' &&
    styleValueKey(c.field) !== null
  );
}

/** The value of the annotation's `style` field in the panel: the style by name. */
export function annotationStyleValueText(
  names: ReviewNames,
  value: JsonValue,
): string | null {
  return typeof value === 'string' ? styleName(names, value) : null;
}
