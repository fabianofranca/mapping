import { fold } from './fold';
import type { InvariantCode, InvariantEntity, InvariantIssue } from './invariants';
import { isRecord } from './isRecord';
import { findSpecType } from './specLookup';
import { iconPackFile, isRowList } from './styleInvariants';
import type { RepairAction, RepairRecord } from './repair';
import type { Annotation, JsonValue, Project, ProjectIconPack, Style } from './types';

// The mechanical repairs of type styles and icon packs (v30, stage #4147): what `validateStyles`
// (`styleInvariants.ts`) reports and has one unambiguous fix. An annotation's style link that does not fit is
// dropped (its values stay); a style's name, ids and values are fixed in place; a pack's id (an icon value cites
// it) has no safe fix and stays reported.

type Codes = ReadonlyMap<string, ReadonlySet<InvariantCode>>;

function codesOf(issues: readonly InvariantIssue[]): Codes {
  const codes = new Map<string, Set<InvariantCode>>();
  for (const issue of issues) {
    const key = `${issue.entity}:${issue.id}`;
    const set = codes.get(key) ?? new Set<InvariantCode>();
    set.add(issue.code);
    codes.set(key, set);
  }
  return codes;
}

const hasCode = (
  codes: Codes,
  entity: InvariantEntity,
  id: string,
  code: InvariantCode,
) => codes.get(`${entity}:${id}`)?.has(code) ?? false;

const ANNOTATION_CODES: readonly InvariantCode[] = [
  'style-missing',
  'style-type-mismatch',
  'style-on-free',
];

function repairAnnotation(a: Annotation, codes: Codes, out: RepairRecord[]): Annotation {
  const code = ANNOTATION_CODES.find((c) => hasCode(codes, 'annotation', a.id, c));
  if (code === undefined || a.style === undefined) return a;
  out.push({
    action: 'style-cleared',
    code,
    entity: 'annotation',
    id: a.id,
    ...(a.name === null ? {} : { name: a.name }),
  });
  const { style: _style, ...rest } = a;
  void _style;
  return rest;
}

/** A name free among `taken` (folded): `Name (2)`, `Name (3)`… */
function numbered(name: string, taken: ReadonlySet<string>): string {
  for (let n = 2; ; n++) {
    const candidate = `${name} (${n})`;
    if (!taken.has(fold(candidate))) return candidate;
  }
}

/** The rows of a style value with a unique text `_id` each (a missing or repeated one gets a new id). */
function fixedRows(
  rows: readonly JsonValue[],
  newId: () => string,
  seen: Set<string> = new Set(),
): JsonValue[] {
  const result: JsonValue[] = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const own = typeof row._id === 'string' && row._id !== '' && !seen.has(row._id);
    const id = own ? (row._id as string) : newId();
    seen.add(id);
    result.push(fixedRow(row, id, newId, seen));
  }
  return result;
}

/** A row with its `_id` and, in every nested list of rows, ids unique in the whole tree (`seen` is shared). */
function fixedRow(
  row: { readonly [key: string]: JsonValue },
  id: string,
  newId: () => string,
  seen: Set<string>,
): JsonValue {
  const cells: Record<string, JsonValue> = {};
  for (const [column, cell] of Object.entries(row)) {
    cells[column] =
      column !== '_id' && isRowList(cell) ? fixedRows(cell, newId, seen) : cell;
  }
  return { ...cells, _id: id };
}

/** The values of a style without the `ref` fields' keys, and with sound table rows. */
function fixedValues(
  p: Project,
  style: Style,
  codes: Codes,
  newId: () => string,
): Style['values'] {
  const type = findSpecType(p, style.type)?.type;
  const values: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(style.values)) {
    const isRef = type?.fields.some((f) => f.key === key && f.type === 'ref') ?? false;
    if (isRef && hasCode(codes, 'style', style.id, 'style-ref-value')) continue;
    const rows =
      Array.isArray(value) && hasCode(codes, 'style', style.id, 'style-row-id');
    values[key] = rows ? fixedRows(value, newId) : value;
  }
  return values;
}

function record(
  out: RepairRecord[],
  action: RepairAction,
  code: InvariantCode,
  entity: InvariantEntity,
  item: { readonly id: string; readonly name: string },
): void {
  out.push({ action, code, entity, id: item.id, name: item.name });
}

const NAME_CODES: readonly InvariantCode[] = [
  'style-name-empty',
  'style-name-untrimmed',
  'style-duplicate-name',
];

function repairStyleList(
  p: Project,
  codes: Codes,
  newId: () => string,
  out: RepairRecord[],
): readonly Style[] {
  const seenIds = new Set<string>();
  const taken = new Map<string, Set<string>>();
  return (p.styles ?? []).map((style) => {
    let next = style;
    if (seenIds.has(style.id) && hasCode(codes, 'style', style.id, 'duplicate-id')) {
      next = { ...next, id: newId() };
      record(out, 'new-id', 'duplicate-id', 'style', style);
    }
    seenIds.add(style.id);
    const values = fixedValues(p, style, codes, newId);
    if (JSON.stringify(values) !== JSON.stringify(style.values)) {
      next = { ...next, values };
      const refCode = hasCode(codes, 'style', style.id, 'style-ref-value');
      if (refCode) record(out, 'fixed', 'style-ref-value', 'style', style);
      if (hasCode(codes, 'style', style.id, 'style-row-id')) {
        record(out, 'fixed', 'style-row-id', 'style', style);
      }
    }
    const typeKey = `${style.type.specId}\u0000${style.type.typeId}`;
    const names = taken.get(typeKey) ?? new Set<string>();
    taken.set(typeKey, names);
    const code = NAME_CODES.find((c) => hasCode(codes, 'style', style.id, c));
    if (code !== undefined) {
      const base = style.name.trim() === '' ? style.type.typeId : style.name.trim();
      const name = names.has(fold(base)) ? numbered(base, names) : base;
      next = { ...next, name };
      record(out, 'renamed', code, 'style', style);
    }
    names.add(fold(next.name));
    return next;
  });
}

function repairPacks(
  p: Project,
  codes: Codes,
  out: RepairRecord[],
): readonly ProjectIconPack[] {
  const taken = new Set<string>();
  return (p.iconPacks ?? []).map((pack) => {
    let next = pack;
    const has = (c: InvariantCode) => hasCode(codes, 'icon-pack', pack.id, c);
    if (has('icon-pack-file')) {
      next = { ...next, file: iconPackFile(pack.id) };
      record(out, 'fixed', 'icon-pack-file', 'icon-pack', pack);
    }
    if (has('icon-pack-name-empty') || has('icon-pack-duplicate-name')) {
      const base = pack.name.trim() === '' ? pack.id : pack.name.trim();
      const name = taken.has(fold(base)) ? numbered(base, taken) : base;
      next = { ...next, name };
      const code = has('icon-pack-name-empty')
        ? 'icon-pack-name-empty'
        : 'icon-pack-duplicate-name';
      record(out, 'renamed', code, 'icon-pack', pack);
    }
    taken.add(fold(next.name));
    return next;
  });
}

/** The codes of the issues that `repairStyles` fixes. */
export const STYLE_REPAIRABLE: ReadonlySet<InvariantCode> = new Set<InvariantCode>([
  ...ANNOTATION_CODES,
  ...NAME_CODES,
  'style-row-id',
  'style-ref-value',
  'icon-pack-file',
  'icon-pack-name-empty',
  'icon-pack-duplicate-name',
]);

/** The project with the style and icon pack problems among `issues` fixed (a `duplicate-id` of a style included). */
export function repairStyles(
  p: Project,
  issues: readonly InvariantIssue[],
  newId: () => string,
  out: RepairRecord[],
): Project {
  const codes = codesOf(issues);
  const styled = p.styles !== undefined || p.iconPacks !== undefined;
  const annotations = p.annotations.map((a) => repairAnnotation(a, codes, out));
  if (!styled) return { ...p, annotations };
  const styles = repairStyleList(p, codes, newId, out);
  const packs = repairPacks(p, codes, out);
  return {
    ...p,
    annotations,
    ...(p.styles === undefined ? {} : { styles }),
    ...(p.iconPacks === undefined ? {} : { iconPacks: packs }),
  };
}
