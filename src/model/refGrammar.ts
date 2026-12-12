import { REF_SCHEME, encodeRefSegment, normalizeId, shortCodesFor } from './itemRef';
import type { ItemKind } from './itemRef';
import { fail } from './errors';
import { NESTING_MAX_DEPTH } from './spec';
import type { Project } from './types';

// Full grammar of the `mapping://` reference (comments stage, decision 27):
//
//   mapping://<project>/<m|i|a|p|l|c>/<code>              item, proposal, layer, thread
//   mapping://<project>/a/<code>/f/<field>                typed field (the key, encoded)
//   mapping://<project>/a/<code>/f/<field>/f/<key>        subfield of an `object` field (one `/f/<key>` per object
//                                                         level; the ref's `key` is the dotted path `field.key`)
//   mapping://<project>/a/<code>/e/<code>                 entry of the free annotation
//   mapping://<project>/a/<code>/f/<field>/r/<code>       table row
//   mapping://<project>/a/<code>/f/<field>/r/<code>/f/<column>/r/<code>
//                                                         row of a nested table (the `/f/<column>/r/<code>` pair
//                                                         once per level, up to `NESTING_MAX_DEPTH` rows in all)
//   mapping://<project>/a/<code>/f/<object>/f/<table>/r/<code>
//                                                         row of a table inside an object (`key` = `object.table`)
//   mapping://<project>/a/<code>/f/<field>/r/<code>/f/<object>/f/<key>
//                                                         a subfield or column below a row (the `cell`)
//   mapping://<project>/a/<code>/f/<field>/r/<code>/c/<column id>
//                                                         the cell of a column of a custom-columns table (stage #5100,
//                                                         decision 23): the same cell as `/f/<key>` for a declared column
//
// Object levels and row levels mix, at most `NESTING_MAX_DEPTH` `/f/` levels above the last row, or above the leaf of
// an address that ends in one (`NESTING_MAX_DEPTH` containers and the leaf).
//
// The letters and segments come after the code, never as a suffix. Reading is strict:
// any extra suffix, `?`, `#`, inner space, empty segment or unknown letter gives
// `null`. `parseRef`/`ParsedRef` (m|i|a) in `itemRef.ts` stay as they were; this is the
// additional API. The library document links (`mapping://<typeId>` and
// `mapping://<specId>/<typeId>`) have at most two segments and the new grammar requires the
// second to be a letter followed by a code: they are never confused.

/** Reference letters: those of `ItemKind` plus proposal (`p`), layer (`l`) and thread (`c`). */
export type AnyRefKind = ItemKind | 'p' | 'l' | 'c';

export const ANY_REF_KINDS: readonly AnyRefKind[] = ['m', 'i', 'a', 'p', 'l', 'c'];

export interface ItemAnyRef {
  readonly type: 'item';
  readonly kind: AnyRefKind;
  /**
   * `m`, `i`, `a`: normalized (no hyphens, lowercase), as in `parseRef`. `p`, `l`, `c`:
   * as received (proposal ids have dots and underscores); whoever compares uses `normalizeId`.
   */
  readonly code: string;
}

export interface FieldAnyRef {
  readonly type: 'field';
  /** Annotation code (normalized). */
  readonly annotation: string;
  /**
   * The field's key, already decoded; the dotted path from the top-level field through objects (`variant.category`)
   * for a subfield. A one-key path is the plain key.
   */
  readonly key: string;
}

export interface EntryAnyRef {
  readonly type: 'entry';
  readonly annotation: string;
  /** Code of the entry among the annotation's entries (as received). */
  readonly entry: string;
}

/** A level below a row: the `table` column of the row above and the code of the row among that column's rows. */
export interface RowPathStep {
  /** The column's key, already decoded; the dotted path through objects (`price.tiers`) when the table is in one. */
  readonly column: string;
  /** Code of the row among the rows of that column's table (as received). */
  readonly row: string;
}

export interface RowAnyRef {
  readonly type: 'row';
  readonly annotation: string;
  /**
   * The table field's key; the dotted path through objects (`filters.chips`) when the table is inside an object. A
   * top-level table is the plain key.
   */
  readonly key: string;
  /** Code of the row among the field's own table's rows (level 1; as received). */
  readonly row: string;
  /**
   * The levels below that row (a nested table, `formatVersion` 34), outermost first, at most `NESTING_MAX_DEPTH - 1`.
   * Absent (never an empty list) for a row of the field's own table: its address is the same as it always was.
   */
  readonly path?: readonly RowPathStep[];
  /**
   * A subfield or column below the last addressed row, as the dotted path from the row (`price.amount`), already
   * decoded. Absent (never empty) when the address ends in the row.
   */
  readonly cell?: string;
  /**
   * The `cell` is a column id written as `/c/<id>` (stage #5100, decision 23): a column of a custom-columns table, by
   * its id, which may not be a declared one. Absent for the `/f/<key>` form.
   */
  readonly column?: true;
}

/** Sub-reference: a part of an annotation. */
export type SubRef = FieldAnyRef | EntryAnyRef | RowAnyRef;

export type AnyRef = ItemAnyRef | SubRef;

export interface ParsedAnyRef {
  /** Project folder name, decoded; `null` in the short forms. */
  readonly project: string | null;
  readonly ref: AnyRef;
}

/** `mapping://<project>/…` from a reference of any form. */
export function formatAnyRef(project: string, ref: AnyRef): string {
  const base = `${REF_SCHEME}${encodeRefSegment(project)}`;
  if (ref.type === 'item') return `${base}/${ref.kind}/${ref.code}`;
  return `${base}/${subPath(ref)}`;
}

/** `mapping://<project>/a/<code>/f/<field>[/r/<code>]` or `…/e/<code>`. */
export function formatSubRef(project: string, ref: SubRef): string {
  return formatAnyRef(project, ref);
}

/** `/f/<k1>/f/<k2>…` of a dotted path, each key encoded on its own. */
function keyLevels(path: string): string {
  return path
    .split('.')
    .map((key) => `/f/${encodeRefSegment(key)}`)
    .join('');
}

function subPath(ref: SubRef): string {
  if (ref.type === 'entry') return `a/${ref.annotation}/e/${ref.entry}`;
  const field = `a/${ref.annotation}${keyLevels(ref.key)}`;
  if (ref.type === 'field') return field;
  const below = (ref.path ?? []).map((s) => `${keyLevels(s.column)}/r/${s.row}`);
  const cell =
    ref.cell === undefined
      ? ''
      : ref.column === true
        ? `/c/${encodeRefSegment(ref.cell)}`
        : keyLevels(ref.cell);
  return `${field}/r/${ref.row}${below.join('')}${cell}`;
}

const SEGMENT = /^(?:[A-Za-z0-9\-._~]|%[0-9A-Fa-f]{2})+$/;
/** Code of m, i and a (and the annotation's in sub-references): as in `parseRef`. */
const CODE_ITEM = /^[0-9a-zA-Z-]+$/;
/** Code of p, l, c, e, r: accepts dot and underscore. */
const CODE_WIDE = /^[0-9a-zA-Z._-]+$/;

function decodeSegment(segment: string): string | null {
  if (!SEGMENT.test(segment)) return null;
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function itemRef(letter: string, code: string): ItemAnyRef | null {
  if (letter === 'm' || letter === 'i' || letter === 'a') {
    if (!CODE_ITEM.test(code)) return null;
    const norm = normalizeId(code);
    return norm === '' ? null : { type: 'item', kind: letter, code: norm };
  }
  if (letter === 'p' || letter === 'l' || letter === 'c') {
    return CODE_WIDE.test(code) ? { type: 'item', kind: letter, code } : null;
  }
  return null;
}

function annotationCode(code: string): string | null {
  if (!CODE_ITEM.test(code)) return null;
  const norm = normalizeId(code);
  return norm === '' ? null : norm;
}

function entryRef(annotation: string, segs: readonly string[]): SubRef | null {
  const entry = segs[3]!;
  return segs.length === 4 && CODE_WIDE.test(entry)
    ? { type: 'entry', annotation, entry }
    : null;
}

/** A level of the address after the annotation: `/f/<key>` (decoded) or `/r/<code>`. */
interface Level {
  readonly letter: 'f' | 'r' | 'c';
  readonly value: string;
}

/** The `/f/` and `/r/` pairs of `segs` (from the third segment on); `null` for an odd count, a letter or a bad value. */
function levelsOf(segs: readonly string[]): Level[] | null {
  const levels: Level[] = [];
  for (let at = 2; at < segs.length; at += 2) {
    const letter = segs[at];
    const raw = segs[at + 1];
    if (raw === undefined || (letter !== 'f' && letter !== 'r' && letter !== 'c'))
      return null;
    const value = letter === 'r' ? raw : decodeSegment(raw);
    if (value === null || (letter === 'r' && !CODE_WIDE.test(value))) return null;
    levels.push({ letter, value });
  }
  return levels;
}

/** The keys that lead to a table and the row's code among that table's rows. */
interface TableStep {
  readonly keys: readonly string[];
  readonly row: string;
}

/** The levels split at each row: the table keys before it, and the keys left after the last row. */
function splitRows(
  levels: readonly Level[],
): { steps: TableStep[]; rest: string[] } | null {
  const steps: TableStep[] = [];
  let keys: string[] = [];
  for (const level of levels) {
    if (level.letter === 'f') {
      keys.push(level.value);
    } else if (keys.length === 0) {
      return null; // a row with no table before it
    } else {
      steps.push({ keys, row: level.value });
      keys = [];
    }
  }
  return { steps, rest: keys };
}

/** Within the depth cap: `NESTING_MAX_DEPTH` levels above the last row, one more for the leaf that ends the address. */
function withinDepth(levels: readonly Level[]): boolean {
  const keys = levels.filter((l) => l.letter === 'f').length;
  const last = levels[levels.length - 1];
  return keys <= NESTING_MAX_DEPTH + (last?.letter === 'f' ? 1 : 0);
}

function stepRef(
  annotation: string,
  steps: readonly TableStep[],
  rest: readonly string[],
  column?: string,
): SubRef {
  const [first, ...below] = steps as [TableStep, ...TableStep[]];
  const path = below.map((s) => ({ column: s.keys.join('.'), row: s.row }));
  return {
    type: 'row',
    annotation,
    key: first.keys.join('.'),
    row: first.row,
    ...(path.length > 0 ? { path } : {}),
    ...(rest.length > 0 ? { cell: rest.join('.') } : {}),
    ...(column === undefined ? {} : { cell: column, column: true as const }),
  };
}

/**
 * The levels without the `/c/<column id>` that ends the address of a row (stage #5100): it comes once, last, right
 * after a row. `null` for a `/c/` anywhere else.
 */
function withoutColumn(
  all: readonly Level[],
): { levels: readonly Level[]; column: Level | undefined } | null {
  const last = all[all.length - 1];
  const column = last?.letter === 'c' ? last : undefined;
  const levels = column === undefined ? all : all.slice(0, -1);
  if (column !== undefined && levels[levels.length - 1]?.letter !== 'r') return null;
  return levels.some((l) => l.letter === 'c') ? null : { levels, column };
}

function fieldRef(annotation: string, segs: readonly string[]): SubRef | null {
  const all = levelsOf(segs);
  const cut = all === null ? null : withoutColumn(all);
  if (cut === null) return null;
  const { levels, column } = cut;
  const split = withinDepth(levels) ? splitRows(levels) : null;
  if (!split) return null;
  if (split.steps.length === 0) {
    return { type: 'field', annotation, key: split.rest.join('.') };
  }
  return stepRef(annotation, split.steps, split.rest, column?.value);
}

function subRef(segs: readonly string[]): SubRef | null {
  const annotation = annotationCode(segs[1]!);
  if (segs[0] !== 'a' || annotation === null) return null;
  if (segs[2] === 'e') return entryRef(annotation, segs);
  return segs[2] === 'f' ? fieldRef(annotation, segs) : null;
}

function parseTail(segs: readonly string[]): AnyRef | null {
  if (segs.length === 2) return itemRef(segs[0]!, segs[1]!);
  return segs.length >= 4 ? subRef(segs) : null;
}

/**
 * Parses the reference in any form: the full URL (`mapping://project/…`) or the short one
 * (`a/<code>/f/<field>`, `c/<code>`…), the latter with `project: null`. The `<field>` is
 * decoded (an invalid `%` gives `null`). Does not accept a bare code (that is `parseRef`'s job).
 */
export function parseAnyRef(text: string): ParsedAnyRef | null {
  const input = text.trim();
  if (input.startsWith(REF_SCHEME)) {
    const segs = input.slice(REF_SCHEME.length).split('/');
    const project = decodeSegment(segs[0]!);
    if (project === null) return null;
    const ref = parseTail(segs.slice(1));
    return ref && { project, ref };
  }
  const ref = parseTail(input.split('/'));
  return ref && { project: null, ref };
}

// ------------------------------------------------------------ layer and thread

const layerCache = new WeakMap<Project, ReadonlyMap<string, string>>();

/** Short code of each project layer, unique among them (memoized per project). */
export function layerShortCodes(p: Project): ReadonlyMap<string, string> {
  const cached = layerCache.get(p);
  if (cached) return cached;
  const codes = shortCodesFor(p.layers.map((layer) => layer.id));
  layerCache.set(p, codes);
  return codes;
}

/** Short code of layer `id`. Fails with `not-found` if it does not exist. */
export function layerShortCode(p: Project, id: string): string {
  return layerShortCodes(p).get(id) ?? fail('not-found', id);
}

/**
 * Layer ids that the code designates: the id whose normalized form is exactly the code (wins)
 * or, failing that, all those that start with the code.
 */
export function matchLayerCode(p: Project, code: string): readonly string[] {
  const wanted = normalizeId(code);
  if (wanted === '') return [];
  const ids = p.layers
    .map((l) => l.id)
    .filter((id) => normalizeId(id).startsWith(wanted));
  const exact = ids.filter((id) => normalizeId(id) === wanted);
  return exact.length > 0 ? exact : ids;
}

/** Short code of each thread, unique among the project's (open and resolved). */
export function threadShortCodes(ids: readonly string[]): ReadonlyMap<string, string> {
  return shortCodesFor(ids);
}
