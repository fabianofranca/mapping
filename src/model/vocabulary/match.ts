import { fold } from '../fold';
import type { AccessibilityRole } from '../specAccessibility';
import { VOCABULARY, type VocabularyGroup, type VocabularyKind } from './groups';
import { nameWords, singular } from './words';

type Hit = { length: number; start: number; order: number; id: string };

/** The words of a term as a name's words are: `emphasis` stays readable in the table and still matches. */
function normalized(term: string): string[] {
  return term.split(' ').map(singular);
}

/** Where a term occurs in the words of a name: the start index, or -1. */
function occurrence(words: readonly string[], term: readonly string[]): number {
  const n = term.length;
  for (let i = 0; i + n <= words.length; i++) {
    if (term.every((w, k) => words[i + k] === w)) return i;
  }
  // The words joined are one word of the name: `text field` in `TextField` and in `textfield`.
  return n > 1 ? words.indexOf(term.join('')) : -1;
}

function better(a: Hit, b: Hit | undefined): boolean {
  if (!b) return true;
  if (a.length !== b.length) return a.length > b.length;
  if (a.start !== b.start) return a.start > b.start;
  return a.order < b.order;
}

function bestOfGroup(
  words: readonly string[],
  group: VocabularyGroup,
  order: number,
): Hit | undefined {
  let best: Hit | undefined;
  for (const term of group.terms) {
    const parts = normalized(term);
    const start = occurrence(words, parts);
    const hit = { length: parts.length, start, order, id: group.id };
    if (start >= 0 && better(hit, best)) best = hit;
  }
  return best;
}

/** The reading of a name over the roles and the component kinds at once (stage #3588, decision 6). */
export type NameReading =
  | { readonly kind: 'role'; readonly id: Exclude<AccessibilityRole, 'none'> }
  | { readonly kind: 'component'; readonly id: string };

const READ_KINDS: readonly VocabularyKind[] = ['role', 'component'];

/**
 * What a name reads as, once: the group of a role or of a component kind. The longest term wins,
 * then the one that starts later in the name (the head noun comes last), then a role before a
 * component kind, then the table order (the roles come first in the table).
 */
export function nameReading(text: string): NameReading | undefined {
  const words = nameWords(text);
  let best: Hit | undefined;
  let bestKind: VocabularyKind | undefined;
  VOCABULARY.forEach((group, order) => {
    if (!READ_KINDS.includes(group.kind)) return;
    const hit = bestOfGroup(words, group, order);
    if (hit && better(hit, best)) {
      best = hit;
      bestKind = group.kind;
    }
  });
  if (best === undefined) return undefined;
  return bestKind === 'role'
    ? { kind: 'role', id: best.id as Exclude<AccessibilityRole, 'none'> }
    : { kind: 'component', id: best.id };
}

/** The component kind a name reads as, when its one reading is a component kind. */
export function componentKindOf(text: string): string | undefined {
  const reading = nameReading(text);
  return reading?.kind === 'component' ? reading.id : undefined;
}

/**
 * The id of the group of `kind` that a name reads as, or `undefined`: the longest term wins, then
 * the one that starts later in the name (the head noun comes last), then the table order.
 */
export function readsAs(text: string, kind: VocabularyKind): string | undefined {
  const words = nameWords(text);
  let best: Hit | undefined;
  VOCABULARY.forEach((group, order) => {
    if (group.kind !== kind) return;
    const hit = bestOfGroup(words, group, order);
    if (hit && better(hit, best)) best = hit;
  });
  return best?.id;
}

export function roleOfName(text: string): Exclude<AccessibilityRole, 'none'> | undefined {
  return readsAs(text, 'role') as Exclude<AccessibilityRole, 'none'> | undefined;
}

export function emphasisOf(text: string): 'high' | 'medium' | 'low' | undefined {
  return readsAs(text, 'emphasis') as 'high' | 'medium' | 'low' | undefined;
}

export function tokenPurposeOf(text: string): 'spacing' | 'type' | undefined {
  return readsAs(text, 'token') as 'spacing' | 'type' | undefined;
}

/** A field key that reads as the emphasis field (`variant`, `style`, `buttonKind`…). */
export function isEmphasisField(key: string): boolean {
  return readsAs(key, 'field') !== undefined;
}

/** The one-word terms of every group (but the component kinds) that has `word` as a term, in table order, without repeats. */
export function synonymsOf(word: string): string[] {
  const term = nameWords(word).join(' ') || singular(fold(word));
  const out = new Set<string>();
  for (const group of VOCABULARY) {
    // The component kinds name types; they do not widen a question about the design rules.
    if (group.kind === 'component') continue;
    if (!group.terms.some((t) => normalized(t).join(' ') === term)) continue;
    for (const t of group.terms) if (!t.includes(' ')) out.add(normalized(t).join(' '));
  }
  return [...out];
}
