import {
  libraryEntries,
  matchUnit,
  type MatchIn,
  type SearchEntry,
  type SearchLibrary,
} from './entries';
import { questionUnits, type QueryUnit, type UnitRead } from './query';

// The score, the order and the answer of the component search, which the app's Catalog and the pattern
// preview read (stage #3588, FC3, decisions 12 and 13; stage #5409, C2, decision 26: no tool runs it any
// more). Pure and deterministic: no browser API, no network, no randomness.

export interface MatchWhy {
  readonly words: string;
  readonly in: MatchIn;
  readonly weight: number;
}

export interface ComponentMatch {
  /** `<specId>/<typeId>`. */
  readonly type: string;
  readonly why: readonly MatchWhy[];
}

export interface InterpretedUnit {
  readonly words: string;
  readonly reads?: readonly UnitRead[];
}

export interface SearchResult {
  readonly interpreted: readonly InterpretedUnit[];
  /** The units that matched no type, as their words. */
  readonly unmatched: readonly string[];
  readonly matches: readonly ComponentMatch[];
}

interface Candidate {
  readonly entry: SearchEntry;
  readonly libraryIndex: number;
  readonly fileOrder: number;
  readonly why: readonly MatchWhy[];
  readonly score: number;
}

/**
 * `containerClasses` leaves out what names a set in its `appliesIn` without the class asked for; a set the
 * `appliesIn` does not name leaves it in. Shared with the pattern search (own keys only: a set id such as
 * `constructor` is not a set the entry names).
 */
export function appliesInAllows(
  appliesIn: Readonly<Record<string, readonly string[]>> | undefined,
  classes: Readonly<Record<string, string>> | undefined,
): boolean {
  if (classes === undefined || appliesIn === undefined) return true;
  return Object.entries(classes).every(([set, id]) => {
    const allowed = Object.hasOwn(appliesIn, set) ? appliesIn[set] : undefined;
    return allowed === undefined || allowed.includes(id);
  });
}

function whyOf(entry: SearchEntry, units: readonly QueryUnit[]): MatchWhy[] {
  const why: MatchWhy[] = [];
  for (const unit of units) {
    const found = matchUnit(entry, unit);
    if (found !== undefined) why.push({ words: unit.text, ...found });
  }
  return why;
}

/** The order of the answer: the score, the matched units, the applied order of the library, the file order. */
function byOrder(a: Candidate, b: Candidate): number {
  return (
    b.score - a.score ||
    b.why.length - a.why.length ||
    a.libraryIndex - b.libraryIndex ||
    a.fileOrder - b.fileOrder
  );
}

function candidatesOf(
  libraries: readonly SearchLibrary[],
  units: readonly QueryUnit[],
): Candidate[] {
  const out: Candidate[] = [];
  libraries.forEach((library, libraryIndex) => {
    libraryEntries(library).forEach((entry, fileOrder) => {
      const why = whyOf(entry, units);
      const score = why.reduce((sum, w) => sum + w.weight, 0);
      out.push({ entry, libraryIndex, fileOrder, why, score });
    });
  });
  return out;
}

function interpretedOf(units: readonly QueryUnit[]): InterpretedUnit[] {
  return units.map((u) => ({
    words: u.text,
    ...(u.reads.length === 0 ? {} : { reads: u.reads }),
  }));
}

/**
 * The search (decisions 10 to 13). Per unit the highest weight that matches, the sum over the units, a
 * type with score 0 left out; then the matched units, the applied order of the library and the file
 * order. Every match is returned: the caller takes the ones it shows.
 */
export function searchComponents(
  libraries: readonly SearchLibrary[],
  request: { readonly query?: string | undefined },
): SearchResult {
  const units = request.query === undefined ? [] : questionUnits(request.query);
  const candidates = candidatesOf(libraries, units);
  const matches = candidates
    .filter((c) => c.score > 0)
    .sort(byOrder)
    .map((c) => ({ type: `${c.entry.specId}/${c.entry.type.id}`, why: c.why }));
  const unmatched = units
    .filter((unit) => !candidates.some((c) => c.why.some((w) => w.words === unit.text)))
    .map((u) => u.text);
  return { interpreted: interpretedOf(units), unmatched, matches };
}
