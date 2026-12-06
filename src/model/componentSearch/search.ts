import type { SpecAnnotationType } from '../spec';
import type { TypeProfile, TypeProfileEmphasis } from '../typeProfile';
import {
  libraryEntries,
  matchUnit,
  textMatches,
  type MatchIn,
  type SearchEntry,
  type SearchLibrary,
} from './entries';
import { questionUnits, type QueryUnit, type UnitRead } from './query';

// The score, the order, the filters and the answer of the component search (stage #3588, FC3, decisions
// 12 and 13). Pure and deterministic: no browser API, no network, no randomness.

export const DEFAULT_SEARCH_LIMIT = 5;
export const MAX_SEARCH_LIMIT = 20;
/** The most types a library lists as missing a `usage`. */
export const MAX_MISSING_USAGE = 20;

export type EmphasisLevel = 'high' | 'medium' | 'low';

export interface SearchRequest {
  readonly query?: string | undefined;
  readonly role?: string | undefined;
  readonly kind?: string | undefined;
  readonly emphasis?: EmphasisLevel | undefined;
  /** Set id → class id, the form of `effectiveClasses`. */
  readonly containerClasses?: Readonly<Record<string, string>> | undefined;
  readonly layer?: string | undefined;
  readonly limit?: number | undefined;
}

export interface MatchWhy {
  readonly words: string;
  readonly in: MatchIn;
  readonly weight: number;
}

export interface ComponentMatch {
  /** `<specId>/<typeId>`. */
  readonly type: string;
  readonly name: string;
  readonly layer: string;
  readonly score: number;
  readonly why: readonly MatchWhy[];
  readonly role?: { readonly id: string; readonly source: string };
  readonly kind?: { readonly id: string; readonly source: string };
  readonly emphasis?: TypeProfileEmphasis;
  readonly values?: Readonly<Record<string, string>>;
  readonly when?: string;
  readonly whenNot?: string;
  readonly related?: readonly string[];
  readonly appliesIn?: Readonly<Record<string, readonly string[]>>;
  readonly slots: readonly string[];
  readonly required: readonly string[];
  readonly examples: number;
  readonly hasDoc: boolean;
}

export interface InterpretedUnit {
  readonly words: string;
  readonly reads?: readonly UnitRead[];
}

export interface LibraryCoverage {
  readonly spec: string;
  readonly name: string;
  readonly components: number;
  readonly usage: {
    readonly declared: number;
    readonly of: number;
    readonly missing: readonly string[];
  };
  readonly hint?: string;
}

export interface SearchResult {
  readonly interpreted: readonly InterpretedUnit[];
  /** The units that matched no type, as their words. */
  readonly unmatched: readonly string[];
  readonly matches: readonly ComponentMatch[];
  /** How many matches the `limit` left out. */
  readonly more: number;
  readonly libraries: readonly LibraryCoverage[];
  readonly hint?: string;
}

export const NO_USAGE_HINT =
  'these types declare no "usage": the search read their names, descriptions and fields. A library can say when to use each type (usage.when, aliases, emphasis)';
export const NO_MATCH_HINT =
  'no type matched; list_components shows every component of the library';

interface Candidate {
  readonly entry: SearchEntry;
  readonly libraryIndex: number;
  readonly fileOrder: number;
  readonly why: readonly MatchWhy[];
  readonly score: number;
  /** Whether the entry passes the filters; `unmatched` reads every entry, the answer only these. */
  readonly passes: boolean;
}

/** Does the profile have the emphasis level: its own level, or at least one option of a field at that level? */
export function hasEmphasis(profile: TypeProfile, level: EmphasisLevel): boolean {
  const { emphasis } = profile;
  if (emphasis === undefined) return false;
  return 'level' in emphasis ? emphasis.level === level : emphasis[level].length > 0;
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

function passesFilters(entry: SearchEntry, request: SearchRequest): boolean {
  const { profile } = entry;
  const checks = [
    request.role === undefined || profile.role?.id === request.role,
    request.kind === undefined || profile.kind?.id === request.kind,
    request.emphasis === undefined || hasEmphasis(profile, request.emphasis),
    request.layer === undefined || entry.layerId === request.layer,
  ];
  return (
    checks.every(Boolean) &&
    appliesInAllows(entry.type.appliesIn, request.containerClasses)
  );
}

/** An empty `containerClasses` filters nothing, so it is not a filter. */
export function hasClasses(
  classes: Readonly<Record<string, string>> | undefined,
): boolean {
  return classes !== undefined && Object.keys(classes).length > 0;
}

function hasFilters(request: SearchRequest): boolean {
  return (
    request.role !== undefined ||
    request.kind !== undefined ||
    request.emphasis !== undefined ||
    request.layer !== undefined ||
    hasClasses(request.containerClasses)
  );
}

function whyOf(entry: SearchEntry, units: readonly QueryUnit[]): MatchWhy[] {
  const why: MatchWhy[] = [];
  for (const unit of units) {
    const found = matchUnit(entry, unit);
    if (found !== undefined) why.push({ words: unit.text, ...found });
  }
  return why;
}

/** The first emphasis level the filter or the question named. */
function askedLevel(
  request: SearchRequest,
  units: readonly QueryUnit[],
): EmphasisLevel | undefined {
  if (request.emphasis !== undefined) return request.emphasis;
  for (const unit of units) {
    const read = unit.reads.find((r) => r.kind === 'emphasis');
    if (read !== undefined) return read.id as EmphasisLevel;
  }
  return undefined;
}

/** What to set to get what was asked: the emphasis option first, then the options a unit named. */
function valuesOf(
  entry: SearchEntry,
  units: readonly QueryUnit[],
  level: EmphasisLevel | undefined,
): Record<string, string> {
  // A map, not a plain object: a field key such as `constructor` is not an `Object.prototype` key here.
  const values = new Map<string, string>();
  const { emphasis } = entry.profile;
  if (level !== undefined && emphasis !== undefined && !('level' in emphasis)) {
    const first = emphasis[level][0];
    if (first !== undefined) values.set(emphasis.field, first);
  }
  for (const unit of units) {
    const option = entry.options.find((o) => textMatches(unit.words, o.words));
    if (option !== undefined && !values.has(option.field)) {
      values.set(option.field, option.option);
    }
  }
  return Object.fromEntries(values);
}

function usageParts(type: SpecAnnotationType) {
  const { usage } = type;
  return {
    ...(usage?.when === undefined ? {} : { when: usage.when }),
    ...(usage?.whenNot === undefined ? {} : { whenNot: usage.whenNot }),
    ...(usage?.related === undefined ? {} : { related: usage.related }),
  };
}

function matchOf(
  candidate: Candidate,
  units: readonly QueryUnit[],
  level: EmphasisLevel | undefined,
): ComponentMatch {
  const { entry } = candidate;
  const { type, profile } = entry;
  const values = valuesOf(entry, units, level);
  return {
    type: `${entry.specId}/${type.id}`,
    name: type.name,
    layer: entry.layerId,
    score: candidate.score,
    why: candidate.why,
    ...(profile.role === undefined ? {} : { role: profile.role }),
    ...(profile.kind === undefined ? {} : { kind: profile.kind }),
    ...(profile.emphasis === undefined ? {} : { emphasis: profile.emphasis }),
    ...(Object.keys(values).length === 0 ? {} : { values }),
    ...usageParts(type),
    ...(type.appliesIn === undefined ? {} : { appliesIn: type.appliesIn }),
    slots: entry.slotIds,
    required: type.fields.filter((f) => f.required === true).map((f) => f.key),
    examples: (type.examples ?? []).length,
    hasDoc: type.doc !== undefined,
  };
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

function coverageOf(library: SearchLibrary): LibraryCoverage {
  const entries = libraryEntries(library);
  const missing = entries.filter((e) => e.type.usage === undefined);
  const declared = entries.length - missing.length;
  return {
    spec: library.spec.id,
    name: library.spec.name,
    components: entries.length,
    usage: {
      declared,
      of: entries.length,
      missing: missing.slice(0, MAX_MISSING_USAGE).map((e) => e.type.id),
    },
    ...(declared < entries.length ? { hint: NO_USAGE_HINT } : {}),
  };
}

function candidatesOf(
  libraries: readonly SearchLibrary[],
  request: SearchRequest,
  units: readonly QueryUnit[],
): Candidate[] {
  const out: Candidate[] = [];
  libraries.forEach((library, libraryIndex) => {
    libraryEntries(library).forEach((entry, fileOrder) => {
      const why = whyOf(entry, units);
      const score = why.reduce((sum, w) => sum + w.weight, 0);
      const passes = passesFilters(entry, request);
      out.push({ entry, libraryIndex, fileOrder, why, score, passes });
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

/** The candidates that answer: the ranked ones with a question, the ones that pass the filters without. */
function keptOf(
  candidates: readonly Candidate[],
  request: SearchRequest,
  asking: boolean,
): Candidate[] {
  const passing = candidates.filter((c) => c.passes);
  if (asking) return passing.filter((c) => c.score > 0).sort(byOrder);
  return hasFilters(request) ? passing : [];
}

/**
 * The search (decisions 10 to 13). Per unit the highest weight that matches, the sum over the units, a
 * type with score 0 left out; then the matched units, the applied order of the library and the file
 * order. Without a `query` (or with one that has no units) and with filters, the types that pass them
 * come in library and file order with the score 0 and an empty `why`.
 */
export function searchComponents(
  libraries: readonly SearchLibrary[],
  request: SearchRequest,
): SearchResult {
  const units = request.query === undefined ? [] : questionUnits(request.query);
  const candidates = candidatesOf(libraries, request, units);
  const kept = keptOf(candidates, request, units.length > 0);
  const level = askedLevel(request, units);
  const matches = kept
    .slice(0, request.limit ?? DEFAULT_SEARCH_LIMIT)
    .map((c) => matchOf(c, units, level));
  const unmatched = units
    .filter((unit) => !candidates.some((c) => c.why.some((w) => w.words === unit.text)))
    .map((u) => u.text);
  return {
    interpreted: interpretedOf(units),
    unmatched,
    matches,
    more: kept.length - matches.length,
    libraries: libraries.map(coverageOf),
    ...(matches.length === 0 ? { hint: NO_MATCH_HINT } : {}),
  };
}
