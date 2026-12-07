import { fail } from './errors';
import { diffItems } from './indexDerive';
import { layered } from './layeredMap';
import { projectIndex, sharedIds } from './projectIndex';
import type { Project } from './types';

// Copyable reference to a project item (stage 3a): `mapping://<project>/<m|i|a>/<code>`,
// the URL only (project encoded). The app copies, the agent (MCP) pastes. Pure functions, no DOM
// or Node. Not to be confused with `refs.ts`, which handles the strong references between
// annotations.

/**
 * `m` = marking (and arrow: arrow ids and marking ids share the space, ME4), `i` =
 * container, `a` = annotation.
 */
export type ItemKind = 'm' | 'i' | 'a';

export const ITEM_KINDS: readonly ItemKind[] = ['m', 'i', 'a'];

/** Scheme of the copyable references. */
export const REF_SCHEME = 'mapping://';

/** Initial length of the code; it grows 4 characters at a time on a collision. */
export const SHORT_CODE_LENGTH = 8;
const SHORT_CODE_STEP = 4;

/** Id without hyphens and in lowercase: the form in which the code is cut and compared. */
export function normalizeId(id: string): string {
  return id.replaceAll('-', '').toLowerCase();
}

type ItemLists = readonly (readonly { readonly id: string }[])[];

function itemLists(p: Project, kind: ItemKind): ItemLists {
  if (kind === 'm') return [p.markings, p.arrows];
  return [kind === 'i' ? p.containers : p.annotations];
}

function idsOf(p: Project, kind: ItemKind): readonly string[] {
  return itemLists(p, kind).flatMap((list) => list.map((item) => item.id));
}

function commonPrefix(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let n = 0;
  while (n < max && a[n] === b[n]) n++;
  return n;
}

/**
 * The short codes of one kind of a project, with what a later version needs to derive its own from them. It holds no
 * reference to the project's lists: the per-version `cache` entry lives in a `WeakMap`, whose values a scavenge keeps
 * alive with everything they reference, so a set that held its marking list would keep every version of a batch (an
 * 80 KB list each) until the next full collection. The lists a derivation compares come from the recent project.
 */
interface CodeSet {
  readonly codes: ReadonlyMap<string, string>;
  /** How many ids start (normalized) with each 8-character prefix. */
  readonly prefixes: ReadonlyMap<string, number>;
}

const cache = new WeakMap<Project, Partial<Record<ItemKind, CodeSet>>>();
/** The last projects whose codes were computed, per kind: a version that adds a few items derives from one of them. */
const RECENT_CODES = 4;
// Strong references on purpose (a `WeakRef` target lives to the end of the job, and a batch is one job of microtasks).
const recent: Record<ItemKind, Project[]> = { m: [], i: [], a: [] };

/** Empties the rings of recent projects (`releaseRecentProjects`). */
export function clearRecentCodes(): void {
  recent.m = [];
  recent.i = [];
  recent.a = [];
}

/**
 * Short code of each id in a list, in one pass (O(n log n)): the first 8 characters of
 * the normalized id; if another id in the list starts the same, 12, then 16 and so on,
 * until it is unique. It serves any set of ids (project items, proposals).
 */
export function shortCodesFor(ids: readonly string[]): ReadonlyMap<string, string> {
  const entries = ids
    .map((id) => ({ id, norm: normalizeId(id) }))
    .sort((a, b) => (a.norm < b.norm ? -1 : a.norm > b.norm ? 1 : 0));
  const codes = new Map<string, string>();
  entries.forEach((entry, index) => {
    // In alphabetical order, an item's longest common prefix is with a neighbor.
    const shared = Math.max(
      index > 0 ? commonPrefix(entry.norm, entries[index - 1]!.norm) : 0,
      index < entries.length - 1 ? commonPrefix(entry.norm, entries[index + 1]!.norm) : 0,
    );
    let length = SHORT_CODE_LENGTH;
    while (length <= shared) length += SHORT_CODE_STEP;
    codes.set(entry.id, entry.norm.slice(0, length));
  });
  return codes;
}

function prefixCounts(lists: ItemLists): Map<string, number> {
  const counts = new Map<string, number>();
  for (const list of lists) {
    for (const item of list) {
      const prefix = normalizeId(item.id).slice(0, SHORT_CODE_LENGTH);
      counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * The codes of `lists` from those of a recent version whose lists differ only by replaced items (same ids) and a few
 * appended ones, none of which shares its first 8 characters with another id: the other codes cannot change and each
 * new one is its 8-character prefix. `null` for any other change (the caller computes them in full).
 */
function deriveCodes(
  base: CodeSet,
  baseLists: ItemLists,
  lists: ItemLists,
): CodeSet | null {
  if (lists.length !== baseLists.length) return null;
  const added: string[] = [];
  for (let i = 0; i < lists.length; i++) {
    const delta = diffItems(
      baseLists[i] as readonly { id: string }[],
      lists[i] as readonly { id: string }[],
      Infinity,
    );
    if (delta === null) return null;
    for (const item of delta.added) added.push(item.id);
  }
  return withAdded(base, added);
}

/** The codes of `base` plus the ids `added`; `null` when one of them shares its first 8 characters with another id. */
function withAdded(base: CodeSet, added: readonly string[]): CodeSet | null {
  const codes = new Map<string, string>();
  const prefixes = new Map<string, number>();
  for (const id of added) {
    const norm = normalizeId(id);
    const prefix = norm.slice(0, SHORT_CODE_LENGTH);
    if (
      norm.length < SHORT_CODE_LENGTH ||
      base.prefixes.has(prefix) ||
      prefixes.has(prefix)
    )
      return null;
    prefixes.set(prefix, 1);
    codes.set(id, prefix);
  }
  return {
    codes: layered(base.codes, codes),
    prefixes: layered(base.prefixes, prefixes),
  };
}

function codeSet(p: Project, kind: ItemKind): CodeSet {
  const slot = cache.get(p) ?? {};
  cache.set(p, slot);
  const cached = slot[kind];
  if (cached) return cached;
  const lists = itemLists(p, kind);
  let set: CodeSet | null = null;
  for (const base of recent[kind]) {
    const baseSet = cache.get(base)?.[kind];
    if (baseSet !== undefined) set = deriveCodes(baseSet, itemLists(base, kind), lists);
    if (set !== null) break;
  }
  set ??= {
    codes: shortCodesFor(idsOf(p, kind)),
    prefixes: prefixCounts(lists),
  };
  slot[kind] = set;
  recent[kind] = [p, ...recent[kind]].slice(0, RECENT_CODES);
  return set;
}

/**
 * Short code of the marking `id` that `project` added to `before`, which must be what a creation returns: `before`'s
 * markings plus that one marking, and the same arrows. The codes derive from `before`'s without comparing the marking
 * lists item by item (O(1) instead of O(project) for each creation of a batch); any other pair of versions, or an id that
 * shares its first 8 characters with another, takes the general path of `shortCode`.
 */
export function shortCodeAfterAppend(
  before: Project,
  project: Project,
  id: string,
): string {
  const set = appendedCodeSet(before, project, id);
  if (set === null) return shortCode(project, 'm', id);
  const slot = cache.get(project) ?? {};
  slot.m = set;
  cache.set(project, slot);
  recent.m = [project, ...recent.m].slice(0, RECENT_CODES);
  return set.codes.get(id) as string;
}

/** Whether `project` is `before` plus the marking `id` added last: the arrays are checked at their ends, which stand for the rest (a creation copies the list). */
function isAppendOf(before: Project, project: Project, id: string): boolean {
  const n = before.markings.length;
  return (
    project.arrows === before.arrows &&
    project.markings.length === n + 1 &&
    project.markings[n]?.id === id &&
    project.markings[0] === before.markings[0] &&
    project.markings[n - 1] === before.markings[n - 1]
  );
}

/** The marking codes of `project` derived from `before`'s, or `null` when the pair is not the append of `id` or `id` has no code of its own. */
function appendedCodeSet(before: Project, project: Project, id: string): CodeSet | null {
  const base = cache.get(before)?.m;
  if (base === undefined || cache.get(project)?.m !== undefined) return null;
  return isAppendOf(before, project, id) ? withAdded(base, [id]) : null;
}

/**
 * Short code of all the items of a kind (`shortCodesFor` over the kind's ids), memoized per project. A project that
 * adds a few items to a recent one derives its codes from that one (O(change)); only `get` and `has` are cheap on it,
 * and the iteration order of the derived map is not the alphabetical one of the full build.
 */
export function shortCodes(p: Project, kind: ItemKind): ReadonlyMap<string, string> {
  return codeSet(p, kind).codes;
}

/** Short code of the item `id`, unique among the items of the same kind. Fails with `not-found` if the id does not exist. */
export function shortCode(p: Project, kind: ItemKind, id: string): string {
  return shortCodes(p, kind).get(id) ?? fail('not-found', id);
}

/** `8-4-4-4-12` form of a 32-character id without hyphens. */
const UUID_FORM = /^(.{8})(.{4})(.{4})(.{4})(.{12})$/;

/** The id of the kind that `code` (normalized) is exactly, as it is, or in the form of an uuid; `undefined` if none. */
function exactId(p: Project, kind: ItemKind, code: string): string | undefined {
  // The containers are shared by every version of a batch of plain creations: no index per version for them.
  const index = kind === 'i' ? null : projectIndex(p);
  const has = (id: string) =>
    index === null
      ? sharedIds(p.containers).has(id)
      : kind === 'm'
        ? index.markings.has(id) || index.arrows.has(id)
        : index.annotations.has(id);
  if (has(code)) return code;
  const uuid = code.length === 32 ? UUID_FORM.exec(code)?.slice(1).join('-') : undefined;
  return uuid !== undefined && has(uuid) ? uuid : undefined;
}

/**
 * Ids the code designates: the id whose normalized form is exactly the code (it wins,
 * for short ids that are a prefix of others) or, failing that, all those that
 * start with the code. `kind: null` searches all three kinds.
 */
export function matchShortCode(
  p: Project,
  kind: ItemKind | null,
  code: string,
): readonly { readonly kind: ItemKind; readonly id: string }[] {
  const wanted = normalizeId(code);
  if (wanted === '') return [];
  // A code that is exactly an id of the kind (the usual case: an id from an alias or a previous result) is the whole
  // answer: the exact match wins over the prefixes, and ids are unique.
  const exact = kind === null ? undefined : exactId(p, kind, code);
  if (kind !== null && exact !== undefined) return [{ kind, id: exact }];
  const found: { kind: ItemKind; id: string }[] = [];
  for (const k of kind ? [kind] : ITEM_KINDS) {
    const ids = idsOf(p, k).filter((id) => normalizeId(id).startsWith(wanted));
    const exact = ids.filter((id) => normalizeId(id) === wanted);
    for (const id of exact.length > 0 ? exact : ids) found.push({ kind: k, id });
  }
  return found;
}

/**
 * Name of the image that the MCP uses in readable labels (`imageLabel`, `resolve`): the given
 * name or, with no name, the file name without the folder (`images/signup.webp` →
 * `signup.webp`). A container with no file and no name: `null` (the caller decides the text,
 * the app through the translation and the MCP in Portuguese).
 */
export function refImageLabel(image: {
  readonly name: string | null;
  readonly file: string | null;
}): string | null {
  if (image.name !== null) return image.name;
  return image.file === null ? null : image.file.slice(image.file.lastIndexOf('/') + 1);
}

export interface FormatRefArgs {
  /** Name of the project's folder. */
  readonly project: string;
  readonly kind: ItemKind;
  /** Result of `shortCode`. */
  readonly code: string;
}

/**
 * URL segment with only the *unreserved* set of RFC 3986 (`A-Z a-z 0-9 - . _ ~`): everything
 * else becomes uppercase `%XX` (UTF-8). It is `encodeURIComponent` with `! ' ( ) *` also
 * encoded (`(` and `)` break markdown links).
 */
export function encodeRefSegment(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** `mapping://<project>/<m|i|a>/<code>`: the URL only, with the project encoded. */
export function formatRef({ project, kind, code }: FormatRefArgs): string {
  return `${REF_SCHEME}${encodeRefSegment(project)}/${kind}/${code}`;
}

export interface ParsedRef {
  /** Name of the project's folder; `null` when the reference does not carry it. */
  readonly project: string | null;
  /** `null` when only a code or id came: it applies to any kind. */
  readonly kind: ItemKind | null;
  /** Short code or full id, normalized (no hyphens, lowercase). */
  readonly code: string;
}

/** Decodes the segment; `null` if the `%` is invalid or it is not valid UTF-8. */
function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

const CODE = /^[0-9a-zA-Z_-]+$/;
const FULL_REF =
  /^mapping:\/\/((?:[A-Za-z0-9\-._~]|%[0-9A-Fa-f]{2})+)\/([mia])\/([0-9a-zA-Z_-]+)$/;
const SHORT_REF = /^([mia])\/([0-9a-zA-Z_-]+)$/;

/**
 * Interprets what the user or the agent pasted. It accepts:
 * - the strict URL `mapping://project/m/3f2a9c1e` (project encoded, nothing after the code);
 * - `m/3f2a9c1e`, with the project given separately;
 * - just the code or the full id (with or without hyphens).
 * Returns `null` if the text has none of these formats.
 */
export function parseRef(text: string): ParsedRef | null {
  const input = text.trim();
  const full = FULL_REF.exec(input);
  if (full) {
    const project = decodeSegment(full[1]!);
    if (project === null) return null;
    return { project, kind: full[2] as ItemKind, code: normalizeId(full[3]!) };
  }
  const short = SHORT_REF.exec(input);
  if (short) {
    return { project: null, kind: short[1] as ItemKind, code: normalizeId(short[2]!) };
  }
  if (CODE.test(input) && normalizeId(input) !== '') {
    return { project: null, kind: null, code: normalizeId(input) };
  }
  return null;
}
