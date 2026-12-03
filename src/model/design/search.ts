import { nameWords, singular, synonymsOf } from '../vocabulary';

/**
 * The search of `get_design_guidance({ query })` (stage #3585, decision 20). Lexical, pure, no
 * dependency. It takes the searchable entries as an argument, so it does not import the guide's
 * text (which stays out of the app's bundle) and can be exported.
 */

/** One rule to search: the generic ones and the libraries' own, in the order they are listed. */
export interface DesignSearchEntry {
  readonly id: string;
  readonly topic: string;
  readonly topicName: string;
  readonly text: string;
  readonly why?: string;
  readonly check?: string;
  /** A rule of a library (`lib.<name>`): it comes before a generic one on a tie. */
  readonly own?: true;
}

export interface DesignSearchMatch<E extends DesignSearchEntry = DesignSearchEntry> {
  readonly entry: E;
  readonly score: number;
}

const STOP_WORDS = [
  'a',
  'an',
  'and',
  'are',
  'be',
  'between',
  'do',
  'does',
  'for',
  'how',
  'i',
  'in',
  'is',
  'many',
  'much',
  'my',
  'of',
  'on',
  'or',
  'should',
  'the',
  'to',
  'what',
  'which',
  'with',
];

// `nameWords` gives singular words, so the stop words are compared in the same form.
const STOP = new Set(STOP_WORDS.map(singular));

/** The terms of a question: its singular words, without the stop words and without repeats. */
export function searchTerms(query: string): string[] {
  return [...new Set(nameWords(query).filter((w) => !STOP.has(w)))];
}

function matches(term: string, words: ReadonlySet<string>, synonyms: readonly string[]) {
  return words.has(term) || synonyms.some((s) => words.has(s));
}

interface Fields {
  readonly strong: ReadonlySet<string>;
  readonly text: ReadonlySet<string>;
  readonly weak: ReadonlySet<string>;
}

function fieldsOf(entry: DesignSearchEntry): Fields {
  return {
    strong: new Set([...nameWords(entry.id), ...nameWords(entry.topicName)]),
    text: new Set(nameWords(entry.text)),
    weak: new Set([...nameWords(entry.why ?? ''), ...nameWords(entry.check ?? '')]),
  };
}

/** The best score of one term on one rule: 3 id or topic name, 2 text, 1 why or check, else 0. */
function termScore(term: string, synonyms: readonly string[], fields: Fields): number {
  if (matches(term, fields.strong, synonyms)) return 3;
  if (matches(term, fields.text, synonyms)) return 2;
  return matches(term, fields.weak, synonyms) ? 1 : 0;
}

/**
 * The entries that answer `query`, best first, at most `limit`. A term matches a word when they are
 * equal or when the word is one of the term's synonyms. Per rule and per term the score is the
 * highest of 3 (a word of the rule's id or of its topic's name), 2 (a word of its text) and 1 (a word
 * of `why` or `check`); the rule's score is the sum over the terms and a rule with 0 is left out.
 * The order is the score (descending), then the libraries' own rules before the generic ones, then the
 * order of `entries`.
 */
export function searchDesignRules<E extends DesignSearchEntry>(
  entries: readonly E[],
  query: string,
  limit: number,
): DesignSearchMatch<E>[] {
  const terms = searchTerms(query).map((term) => ({ term, synonyms: synonymsOf(term) }));
  if (terms.length === 0) return [];
  const scored = entries.map((entry, index) => {
    const fields = fieldsOf(entry);
    const score = terms.reduce(
      (sum, { term, synonyms }) => sum + termScore(term, synonyms, fields),
      0,
    );
    return { entry, score, index };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.entry.own === true) - Number(a.entry.own === true) ||
        a.index - b.index,
    )
    .slice(0, Math.max(0, limit))
    .map(({ entry, score }) => ({ entry, score }));
}
