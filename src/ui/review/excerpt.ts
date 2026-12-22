// The changed excerpt of a long text in a merge conflict (stage #5731, decision 71): the words that differ between
// the sides, with up to four words of context on each side and "…" where text was cut. The words common to all the
// sides are the anchors, so every side is cut at the same place. The three-line limit is CSS (`.value-look-excerpt`).

/** A text up to this length is shown whole. */
export const EXCERPT_MIN_LENGTH = 60;
const CONTEXT_WORDS = 4;
const CUT = '…';

const wordsOf = (text: string): string[] => text.split(/\s+/).filter((w) => w !== '');

/** The longest common subsequence of two word lists. */
function commonWords(a: readonly string[], b: readonly string[]): string[] {
  const length = a.map(() => new Array<number>(b.length).fill(0));
  const at = (i: number, j: number): number => length[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    const row = length[i] as number[];
    for (let j = b.length - 1; j >= 0; j--) {
      row[j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(a[i] as string);
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return out;
}

const CACHE_LIMIT = 16;
const anchorCache = new Map<string, readonly string[]>();

/** The words common to all the sides. Every side value of every render asks, so the last few are kept. */
export function anchorsOf(sides: readonly string[]): readonly string[] {
  const key = JSON.stringify(sides);
  const known = anchorCache.get(key);
  if (known) return known;
  const anchors = sides.length === 0 ? [] : sides.map(wordsOf).reduce(commonWords);
  if (anchorCache.size >= CACHE_LIMIT) {
    anchorCache.delete(anchorCache.keys().next().value as string);
  }
  anchorCache.set(key, anchors);
  return anchors;
}

/** The words of a side between one anchor and the next: `anchors.length + 1` gaps. */
function gapsOf(words: readonly string[], anchors: readonly string[]): string[][] {
  const gaps: string[][] = [[]];
  for (const word of words) {
    if (word === anchors[gaps.length - 1]) gaps.push([]);
    else gaps[gaps.length - 1]?.push(word);
  }
  return gaps;
}

/** The gaps where some side differs from the first one. */
function changedGaps(sides: readonly string[][][]): number[] {
  const [first = [], ...others] = sides;
  return first
    .map((_, g) => g)
    .filter((g) => others.some((o) => o[g]?.join(' ') !== first[g]?.join(' ')));
}

/** The words to show: the changed gaps and the anchors near them, with "…" for what was left out. */
function cutWords(
  gaps: readonly string[][],
  anchors: readonly string[],
  changed: readonly number[],
): string[] {
  const near = (k: number): boolean =>
    changed.some((g) => g > k - CONTEXT_WORDS && g <= k + CONTEXT_WORDS);
  const out: string[] = [];
  const push = (words: readonly string[], shown: boolean) => {
    if (shown) out.push(...words);
    else if (words.length > 0 && out.at(-1) !== CUT) out.push(CUT);
  };
  gaps.forEach((gap, g) => {
    push(gap, changed.includes(g) || near(g - 1) || near(g));
    const anchor = anchors[g];
    if (anchor !== undefined) push([anchor], near(g));
  });
  return out;
}

/**
 * `text` cut to what differs between `sides` (ours, theirs, base and the edited value). Pass every value shown, so
 * that they are all cut at the same place. A short text, or one with nothing to differ from, comes back whole.
 */
export function changedExcerpt(text: string, sides: readonly string[]): string {
  if (text.length <= EXCERPT_MIN_LENGTH) return text;
  const lists = [text, ...sides].map(wordsOf);
  // `text` is normally one of the sides; if not, the anchors are narrowed to it.
  const common = anchorsOf(sides);
  const anchors =
    sides.length === 0
      ? (lists[0] ?? [])
      : sides.includes(text)
        ? common
        : commonWords(common, lists[0] ?? []);
  const gaps = lists.map((words) => gapsOf(words, anchors));
  const changed = changedGaps(gaps);
  if (changed.length === 0) return text;
  return cutWords(gaps[0] ?? [], anchors, changed).join(' ');
}
