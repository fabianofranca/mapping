import {
  appliesInAllows,
  documentReadings,
  questionUnits,
  textMatches,
  type InterpretedUnit,
  type MatchWhy,
  type QueryUnit,
} from './componentSearch';
import type { IntentNode } from './intentTree';
import { readPatternFile } from './patternFile';
import type { SpecPattern } from './specPatterns';
import { nameWords } from './vocabulary';

// The patterns of the libraries in scope and the project's screens, ranked by a question (stage #3591, SP3,
// decision 17). The question is read by the component search's own reader (`componentSearch/query.ts`); per
// entry and per unit the highest weight of the places it matches counts, the sum is the score and an entry
// with score 0 is left out. What a pattern file holds is summarized here for the list (`summarizePattern`).
// Pure and deterministic: no browser API; the pattern files and the documents arrive already read.

export const DEFAULT_PATTERN_LIMIT = 20;
export const MAX_PATTERN_LIMIT = 50;

/** The hint of a library that lists no pattern. */
export const NO_PATTERNS_HINT = 'this library declares no screen pattern';
/** The hint of a question that matched no pattern and no screen. */
export const NO_PATTERN_MATCH_HINT =
  'no pattern or screen matched; call it without query to list them all';

/** The weight of each place a unit can match in a pattern, highest first (the order they are tried in). */
export const PATTERN_MATCH_WEIGHTS = {
  name: 6,
  alias: 5,
  when: 4,
  description: 3,
  doc: 2,
} as const;

type PatternPlace = keyof typeof PATTERN_MATCH_WEIGHTS;

const PLACES = Object.keys(PATTERN_MATCH_WEIGHTS) as PatternPlace[];

/** The weight of the name of a screen of the project. */
const SCREEN_NAME_WEIGHT = PATTERN_MATCH_WEIGHTS.name;

/** A pattern of a library, with the document its entry cites (when it has one and it was read). */
export interface PatternCandidate {
  readonly specId: string;
  readonly pattern: SpecPattern;
  readonly document?: string | undefined;
}

/** A screen of the project as the ranking reads it: its name and the classes that apply to it. */
export interface ScreenCandidate {
  readonly name: string;
  readonly effectiveClasses: Readonly<Record<string, string>>;
}

export interface PatternRequest {
  readonly query?: string | undefined;
  /** Set id → class id, the form of `effectiveClasses`. */
  readonly containerClasses?: Readonly<Record<string, string>> | undefined;
  readonly limit?: number | undefined;
}

/** An entry of the answer: it, its score and why it matched (`0` and `[]` without a question). */
export interface Ranked<T> {
  readonly item: T;
  readonly score: number;
  readonly why: readonly MatchWhy[];
}

export interface PatternRanking<S extends ScreenCandidate> {
  /** Whether the call had a question: only then `score` and `why` mean something. */
  readonly asking: boolean;
  readonly interpreted: readonly InterpretedUnit[];
  /** The units that matched no pattern and no screen, as their words. */
  readonly unmatched: readonly string[];
  readonly patterns: readonly Ranked<PatternCandidate>[];
  readonly screens: readonly Ranked<S>[];
  /** How many of each list the `limit` left out. */
  readonly more: { readonly patterns: number; readonly screens: number };
  readonly hint?: string;
}

// ---------------------------------------------------------------------------------------
// What is read of an entry
// ---------------------------------------------------------------------------------------

type Texts = Readonly<Record<PatternPlace, readonly (readonly string[])[]>>;

const words = (text: string | undefined): string[][] =>
  text === undefined ? [] : [nameWords(text)];

/** The words of each place of a pattern; `whenNot` is never read. */
function patternTexts(candidate: PatternCandidate): Texts {
  const { pattern, document } = candidate;
  return {
    name: [nameWords(pattern.id), nameWords(pattern.name)],
    alias: (pattern.aliases ?? []).map((alias) => nameWords(alias)),
    when: words(pattern.when),
    description: words(pattern.description),
    doc: (document === undefined ? [] : documentReadings(document)).map((t) =>
      nameWords(t),
    ),
  };
}

function whyOfPattern(texts: Texts, units: readonly QueryUnit[]): MatchWhy[] {
  const why: MatchWhy[] = [];
  for (const unit of units) {
    const place = PLACES.find((p) => texts[p].some((t) => textMatches(unit.words, t)));
    if (place !== undefined)
      why.push({ words: unit.text, in: place, weight: PATTERN_MATCH_WEIGHTS[place] });
  }
  return why;
}

function whyOfScreen(name: readonly string[], units: readonly QueryUnit[]): MatchWhy[] {
  return units
    .filter((unit) => textMatches(unit.words, name))
    .map((unit): MatchWhy => ({
      words: unit.text,
      in: 'name',
      weight: SCREEN_NAME_WEIGHT,
    }));
}

// ---------------------------------------------------------------------------------------
// The filter, the order and the answer
// ---------------------------------------------------------------------------------------

/** A screen whose effective classes have the set with another class does not apply. */
function screenAllows(
  screen: ScreenCandidate,
  classes: Readonly<Record<string, string>> | undefined,
): boolean {
  if (classes === undefined) return true;
  return Object.entries(classes).every(([set, id]) => {
    const have = Object.hasOwn(screen.effectiveClasses, set)
      ? screen.effectiveClasses[set]
      : undefined;
    return have === undefined || have === id;
  });
}

interface Scored<T> {
  readonly item: T;
  readonly why: readonly MatchWhy[];
  readonly score: number;
  readonly passes: boolean;
}

const sum = (why: readonly MatchWhy[]): number => why.reduce((n, w) => n + w.weight, 0);

/** The score, then the matched units; the sort is stable, so the order given breaks the rest of the ties. */
function byRank<T>(a: Scored<T>, b: Scored<T>): number {
  return b.score - a.score || b.why.length - a.why.length;
}

/** The entries that answer: the ranked ones with a question, the ones that pass the filter without. */
function kept<T>(all: readonly Scored<T>[], asking: boolean): Scored<T>[] {
  const passing = all.filter((entry) => entry.passes);
  return asking ? passing.filter((e) => e.score > 0).sort(byRank) : passing;
}

function cut<T>(
  list: readonly Scored<T>[],
  limit: number,
): { shown: Ranked<T>[]; more: number } {
  const shown = list
    .slice(0, limit)
    .map(({ item, score, why }) => ({ item, score, why }));
  return { shown, more: list.length - shown.length };
}

function interpretedOf(units: readonly QueryUnit[]): InterpretedUnit[] {
  return units.map((u) => ({
    words: u.text,
    ...(u.reads.length === 0 ? {} : { reads: u.reads }),
  }));
}

/**
 * Ranks the patterns and the screens by the question (decision 17). The units are read once, the highest
 * weight per unit counts, an entry with score 0 is left out; the order is the score, the matched units and
 * the order given (the applied order of the libraries and the file order for the patterns, the order of the
 * project for the screens). Without a question every entry that passes the `containerClasses` filter comes in
 * the order given.
 */
export function rankPatterns<S extends ScreenCandidate>(
  patterns: readonly PatternCandidate[],
  screens: readonly S[],
  request: PatternRequest,
): PatternRanking<S> {
  const asking = request.query !== undefined;
  const units = request.query === undefined ? [] : questionUnits(request.query);
  const classes = request.containerClasses;
  const scoredPatterns = patterns.map((item): Scored<PatternCandidate> => {
    const why = whyOfPattern(patternTexts(item), units);
    const passes = appliesInAllows(item.pattern.appliesIn, classes);
    return { item, why, score: sum(why), passes };
  });
  const scoredScreens = screens.map((item): Scored<S> => {
    const why = whyOfScreen(nameWords(item.name), units);
    return { item, why, score: sum(why), passes: screenAllows(item, classes) };
  });
  const limit = request.limit ?? DEFAULT_PATTERN_LIMIT;
  const shownPatterns = cut(kept(scoredPatterns, asking), limit);
  const shownScreens = cut(kept(scoredScreens, asking), limit);
  const unmatched = units
    .filter(
      (unit) =>
        ![...scoredPatterns, ...scoredScreens].some((e) =>
          e.why.some((w) => w.words === unit.text),
        ),
    )
    .map((u) => u.text);
  const nothing = shownPatterns.shown.length + shownScreens.shown.length === 0;
  return {
    asking,
    interpreted: interpretedOf(units),
    unmatched,
    patterns: shownPatterns.shown,
    screens: shownScreens.shown,
    more: { patterns: shownPatterns.more, screens: shownScreens.more },
    ...(asking && nothing ? { hint: NO_PATTERN_MATCH_HINT } : {}),
  };
}

// ---------------------------------------------------------------------------------------
// What a pattern file holds
// ---------------------------------------------------------------------------------------

/** What the list shows of a pattern file that loads. */
export interface PatternFacts {
  /** `<specId>/<typeId>` of the root of the tree. */
  readonly root: string;
  /** The number of nodes of the tree. */
  readonly nodes: number;
  /** The ids of the states, in file order. */
  readonly states: readonly string[];
}

/** A pattern file that does not load: the text of its first problem, with its path in the file. */
export interface PatternFailure {
  readonly error: string;
}

/** `<specId>/<typeId>` of a node type: one the file wrote bare gets the library's id. */
export function qualifiedType(specId: string, type: string): string {
  return type.includes('/') ? type : `${specId}/${type}`;
}

/** The tree with every node's `type` written as `<specId>/<typeId>`, whether the file wrote it bare or not. */
export function qualifyTree(tree: IntentNode, specId: string): IntentNode {
  return {
    ...tree,
    type: qualifiedType(specId, tree.type),
    ...(tree.children === undefined
      ? {}
      : { children: tree.children.map((child) => qualifyTree(child, specId)) }),
  };
}

/** `tree: not an object` / the text alone for a problem of the file itself. */
function describeProblem(problem: { path: string; message: string }): string {
  return problem.path === '' ? problem.message : `${problem.path}: ${problem.message}`;
}

/** Reads the text of a pattern file for the list: the root, the nodes and the states, or the error. */
export function summarizePattern(
  text: string,
  specId: string,
): PatternFacts | PatternFailure {
  const read = readPatternFile(text);
  if (read.file === null) {
    return {
      error: describeProblem(read.problems[0] ?? { path: '', message: 'invalid' }),
    };
  }
  return {
    root: qualifiedType(specId, read.file.tree.type),
    nodes: read.trees[0]?.nodes.length ?? 0,
    states: read.file.states.map((state) => state.id),
  };
}
