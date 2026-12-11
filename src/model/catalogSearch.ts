import type { Catalog } from './catalog';
import type { ComponentFile } from './components/componentFormat';
import { searchComponents, type MatchWhy, type SearchLibrary } from './componentSearch';

// The search of a Catalog (stage #3658, B2, decision 24): the component search of the MCP
// (`searchComponents`) over the catalog the screen already holds, so the list ranks the types by
// purpose and says why. Pure, no browser API.

/** One ranked type: its id and the first reason the search gave for it. */
export interface CatalogSearchMatch {
  readonly typeId: string;
  readonly why: MatchWhy;
}

/**
 * `none`: the question is empty. `filter`: nothing ranked, the list keeps today's filter by name, id and
 * description. `ranked`: at least one type ranked, in rank order.
 */
export type CatalogSearchAnswer =
  | { readonly mode: 'none' }
  | { readonly mode: 'filter' }
  | { readonly mode: 'ranked'; readonly matches: readonly CatalogSearchMatch[] };

const libraries = new WeakMap<Catalog, SearchLibrary | null>();

/** The catalog as the search reads it; built once per catalog object (the search's entries follow it). */
export function catalogSearchLibrary(catalog: Catalog): SearchLibrary | null {
  if (libraries.has(catalog)) return libraries.get(catalog) ?? null;
  const library = buildLibrary(catalog);
  libraries.set(catalog, library);
  return library;
}

function buildLibrary(catalog: Catalog): SearchLibrary | null {
  if (catalog.spec === null) return null;
  const components = new Map<string, ComponentFile>();
  const documents = new Map<string, string>();
  for (const layer of catalog.layers) {
    for (const entry of layer.entries) {
      if (entry.component !== null) components.set(entry.type.id, entry.component);
      if (entry.docText !== null) documents.set(entry.type.id, entry.docText);
    }
  }
  return { spec: catalog.spec, components, documents };
}

/** How many types the catalog lists: the `limit`, so every match is listed. */
function typeCount(catalog: Catalog): number {
  return catalog.layers.reduce((sum, layer) => sum + layer.entries.length, 0);
}

/** Ranks the catalog's types by the question; the library's own text is matched in whatever language. */
export function searchCatalog(catalog: Catalog, query: string): CatalogSearchAnswer {
  if (query.trim() === '') return { mode: 'none' };
  const library = catalogSearchLibrary(catalog);
  if (library === null) return { mode: 'filter' };
  const result = searchComponents([library], { query, limit: typeCount(catalog) });
  const prefix = `${library.spec.id}/`;
  const matches = result.matches.flatMap((match) => {
    const why = match.why[0];
    return why === undefined ? [] : [{ typeId: match.type.slice(prefix.length), why }];
  });
  return matches.length === 0 ? { mode: 'filter' } : { mode: 'ranked', matches };
}
