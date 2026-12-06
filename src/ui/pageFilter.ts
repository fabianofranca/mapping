import { matchesSearch } from '../utils/search';

// Filter of the Page menu (stage #4341, PN1, decisions 2 and 3): the pages whose name has every word
// of the query, in the project's order, and the key that starts the search.

/** The pages whose name matches `query` (case and accents ignored); an empty query keeps all. */
export function filterPages<T extends { readonly name: string }>(
  pages: readonly T[],
  query: string,
): readonly T[] {
  return pages.filter((page) => matchesSearch(page.name, query));
}

/** `true` for a printable key (one character) with no Ctrl, Meta or Alt; Space activates a row. */
export function isSearchKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return e.key.length === 1 && e.key !== ' ';
}
