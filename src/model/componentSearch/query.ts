import { VOCABULARY, nameWords, singular, STOP_WORDS } from '../vocabulary';

// The question in units (stage #3588, FC3, decision 10). Pure, no browser API.

export const MAX_QUERY_CHARS = 200;
export const MAX_QUERY_UNITS = 24;

export type ReadKind = 'role' | 'component' | 'emphasis';

/** A vocabulary group a unit hit. */
export interface UnitRead {
  readonly kind: ReadKind;
  readonly id: string;
}

/** One unit of the question: the words it is made of (singular) and the vocabulary groups it hit. */
export interface QueryUnit {
  readonly words: readonly string[];
  /** The words joined with a space. */
  readonly text: string;
  readonly reads: readonly UnitRead[];
}

interface Term extends UnitRead {
  readonly words: readonly string[];
  /** Position in the vocabulary table (roles first). */
  readonly order: number;
}

const READ_KINDS: readonly string[] = ['role', 'component', 'emphasis'];
// `nameWords` singularizes, so the list is read the way a question is (`does` is `doe`, as in the design search).
const STOP = new Set(STOP_WORDS.map(singular));

function termsOfVocabulary(): Term[] {
  const out: Term[] = [];
  VOCABULARY.forEach((group, order) => {
    if (!READ_KINDS.includes(group.kind)) return;
    for (const term of group.terms) {
      out.push({
        kind: group.kind as ReadKind,
        id: group.id,
        words: term.split(' ').map(singular),
        order,
      });
    }
  });
  return out;
}

const TERMS = termsOfVocabulary();

/** The terms of two or more words, the longest first, then in table order. */
const MULTI_WORD = TERMS.filter((t) => t.words.length > 1).sort(
  (a, b) => b.words.length - a.words.length || a.order - b.order,
);

/** The groups a single word reads as: a one-word term, or a term of several words written as one word. */
const SINGLE_WORD = (() => {
  const map = new Map<string, Term[]>();
  for (const term of TERMS) {
    const key = term.words.join('');
    map.set(key, [...(map.get(key) ?? []), term]);
  }
  return map;
})();

interface Span {
  readonly start: number;
  readonly length: number;
  readonly reads: UnitRead[];
}

function occurrences(words: readonly string[], term: readonly string[]): number[] {
  const found: number[] = [];
  for (let i = 0; i + term.length <= words.length; i++) {
    if (term.every((w, k) => words[i + k] === w)) {
      found.push(i);
      i += term.length - 1;
    }
  }
  return found;
}

function overlaps(spans: Iterable<Span>, start: number, length: number): boolean {
  for (const span of spans) {
    if (start < span.start + span.length && span.start < start + length) return true;
  }
  return false;
}

function readOf(term: Term): UnitRead {
  return { kind: term.kind, id: term.id };
}

/**
 * The spans of the terms of several words, looked for before any word is dropped: the longest term
 * first, each word used once per kind. Two terms of different kinds on the same words are one span.
 */
function termSpans(words: readonly string[]): Map<number, Span> {
  const spans = new Map<number, Span>();
  const used = new Map<string, boolean[]>(
    READ_KINDS.map((kind) => [kind, words.map(() => false)]),
  );
  for (const term of MULTI_WORD) {
    const taken = used.get(term.kind)!;
    for (const start of occurrences(words, term.words)) {
      const length = term.words.length;
      if (taken.slice(start, start + length).some(Boolean)) continue;
      const same = spans.get(start);
      const sameSpan = same !== undefined && same.length === length;
      if (!sameSpan && overlaps(spans.values(), start, length)) continue;
      taken.fill(true, start, start + length);
      if (sameSpan) same.reads.push(readOf(term));
      else spans.set(start, { start, length, reads: [readOf(term)] });
    }
  }
  return spans;
}

function singleReads(word: string): UnitRead[] {
  const reads: UnitRead[] = [];
  for (const term of SINGLE_WORD.get(word) ?? []) {
    if (!reads.some((r) => r.kind === term.kind && r.id === term.id)) {
      reads.push(readOf(term));
    }
  }
  return reads;
}

function unit(words: readonly string[], reads: readonly UnitRead[]): QueryUnit {
  return { words, text: words.join(' '), reads };
}

/**
 * The units of a question: the words are `nameWords(query)` in the singular. A term of the kinds
 * `role`, `component` and `emphasis` of two or more words is one unit; every other word that is not
 * a stop word is a unit of its own, carrying the groups it is a term of.
 */
export function questionUnits(query: string): QueryUnit[] {
  const words = nameWords(query);
  const spans = termSpans(words);
  const units: QueryUnit[] = [];
  const add = (next: QueryUnit) => {
    // The same unit text counts once, whatever the times the question repeats it.
    if (!units.some((u) => u.text === next.text)) units.push(next);
  };
  for (let i = 0; i < words.length; i++) {
    const span = spans.get(i);
    if (span !== undefined) {
      add(unit(words.slice(i, i + span.length), span.reads));
      i += span.length - 1;
    } else if (!STOP.has(words[i]!)) {
      add(unit([words[i]!], singleReads(words[i]!)));
    }
  }
  return units;
}
