// Names of the imported tokens (decision 12 of #3088): the format's pattern `[a-z0-9][a-z0-9-]*`, the leaf or
// the path, the `-2` suffix. Pure functions, no browser or Node API.

/** How a name is made: the token's own key when it is unique in the import, or always the path. */
export type NameMode = 'leaf' | 'path';

/** A DTCG key as a name of the format: camelCase split with `-`, lowercase, anything else `-`, no repeats. */
export function normalizeName(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The names of a path joined with `-` (each one normalized; an empty one is left out). */
export function pathName(segments: readonly string[]): string {
  return segments
    .map(normalizeName)
    .filter((part) => part !== '')
    .join('-');
}

/** What the names are made from: the token's path and its own key (a `$root` has the key of its group). */
export interface Nameable {
  readonly path: string;
  readonly key: string;
  readonly segments: readonly string[];
}

const FALLBACK = 'token';

/** The first free name: `base`, then `base-2`, `base-3`… */
function freeName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** How many tokens have each normalized key. */
function leafCounts(items: readonly Nameable[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const leaf = normalizeName(item.key);
    counts.set(leaf, (counts.get(leaf) ?? 0) + 1);
  }
  return counts;
}

function wantedName(
  item: Nameable,
  mode: NameMode,
  counts: ReadonlyMap<string, number>,
): string {
  const leaf = normalizeName(item.key);
  const unique = mode === 'leaf' && counts.get(leaf) === 1;
  return (unique ? leaf : pathName(item.segments)) || FALLBACK;
}

/** The name of each token (path → name), in the order given; a name already taken gets `-2`, `-3`. */
export function assignNames(
  items: readonly Nameable[],
  mode: NameMode,
): Map<string, string> {
  const counts = leafCounts(items);
  const taken = new Set<string>();
  const names = new Map<string, string>();
  for (const item of items) {
    const name = freeName(wantedName(item, mode, counts), taken);
    taken.add(name);
    names.set(item.path, name);
  }
  return names;
}
