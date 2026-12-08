import { fold } from './fold';
import type { InvariantCode } from './invariants';
import { isRecord } from './isRecord';
import { projectIndex } from './projectIndex';
import { findSpecType } from './specLookup';
import type { Annotation, JsonValue, Project, ProjectIconPack, Style } from './types';

// The invariants of type styles and icon packs (v30, stage #4147, decisions 12 and 14). Structural, so a style
// whose type a library update dropped, or whose value a field refuses now, stays valid: those are flagged by
// `styleState` (`styleResolve.ts`) and never block opening. Reported through the callbacks of `validateProject`.

/** What `validateProject` reports a problem through: the code, the item and the other item involved. */
type Report<T> = (code: InvariantCode, item: T, otherId?: string) => void;

/** The id every icon pack file has: `icons/<id>.json`. */
export const iconPackFile = (id: string): string => `icons/${id}.json`;

/** The icon pack id pattern (v30). */
export const ICON_PACK_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

const typeKeyOf = (s: Style): string => `${s.type.specId}\u0000${s.type.typeId}`;

/**
 * A table row of a style's value that has no text `_id`, or repeats another row's: `_id` is unique in the whole tree of
 * the value, nested rows included (`formatVersion` 34).
 */
function rowsBroken(value: JsonValue, ids: Set<string> = new Set()): boolean {
  return Array.isArray(value) && value.some((row) => rowBroken(row, ids));
}

/** A list with at least one record is a list of rows; a list of plain values (a stray cell) is not. */
export const isRowList = (value: JsonValue | undefined): value is readonly JsonValue[] =>
  Array.isArray(value) && value.some(isRecord);

function rowBroken(row: JsonValue, ids: Set<string>): boolean {
  if (!isRecord(row) || typeof row._id !== 'string' || row._id === '') return true;
  if (ids.has(row._id)) return true;
  ids.add(row._id);
  return Object.entries(row).some(
    ([column, cell]) => column !== '_id' && isRowList(cell) && rowsBroken(cell, ids),
  );
}

/** Checks one style: its name, its table rows and (when its type is declared) that no value sits on a `ref` field. */
function validateStyle(
  p: Project,
  style: Style,
  names: Set<string>,
  report: Report<Style>,
): void {
  const text = style.name.trim();
  if (text === '') report('style-name-empty', style);
  else if (text !== style.name) report('style-name-untrimmed', style);
  if (text !== '') {
    const key = `${typeKeyOf(style)}\u0000${fold(text)}`;
    if (names.has(key)) report('style-duplicate-name', style);
    names.add(key);
  }
  const resolved = findSpecType(p, style.type);
  for (const [key, value] of Object.entries(style.values)) {
    if (rowsBroken(value)) report('style-row-id', style, key);
    if (resolved?.type.fields.some((f) => f.key === key && f.type === 'ref')) {
      report('style-ref-value', style, key);
    }
  }
}

/** Checks one icon pack: id pattern, file, name. */
function validatePack(
  pack: ProjectIconPack,
  names: Set<string>,
  report: Report<ProjectIconPack>,
): void {
  if (!ICON_PACK_ID_RE.test(pack.id)) report('icon-pack-id', pack);
  if (pack.file !== iconPackFile(pack.id)) report('icon-pack-file', pack);
  const text = pack.name.trim();
  if (text === '') {
    report('icon-pack-name-empty', pack);
    return;
  }
  if (names.has(fold(text))) report('icon-pack-duplicate-name', pack);
  names.add(fold(text));
}

/** The annotation's `style`: it must name a style of the annotation's own type, on a typed annotation. */
function validateAnnotationStyle(
  p: Project,
  a: Annotation,
  report: Report<Annotation>,
): void {
  if (a.style === undefined) return;
  if (a.type === null) return report('style-on-free', a);
  const style = projectIndex(p).styles.get(a.style);
  if (style === undefined) return report('style-missing', a, a.style);
  if (style.type.specId !== a.type.specId || style.type.typeId !== a.type.typeId) {
    report('style-type-mismatch', a, a.style);
  }
}

/** Reports every problem of the project's styles, icon packs and annotation style links. */
export function validateStyles(
  p: Project,
  reports: {
    readonly style: Report<Style>;
    readonly pack: Report<ProjectIconPack>;
    readonly annotation: Report<Annotation>;
  },
): void {
  const styleIds = new Set<string>();
  const names = new Set<string>();
  for (const style of p.styles ?? []) {
    if (styleIds.has(style.id)) reports.style('duplicate-id', style);
    styleIds.add(style.id);
    validateStyle(p, style, names, reports.style);
  }
  const packIds = new Set<string>();
  const packNames = new Set<string>();
  for (const pack of p.iconPacks ?? []) {
    if (packIds.has(pack.id)) reports.pack('duplicate-id', pack);
    packIds.add(pack.id);
    validatePack(pack, packNames, reports.pack);
  }
  for (const a of p.annotations) validateAnnotationStyle(p, a, reports.annotation);
}
