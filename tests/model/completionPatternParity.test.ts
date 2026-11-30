import { describe, expect, it } from 'vitest';
import {
  isCompletionPatternError,
  matchAtEnd,
  parseCompletionPattern,
  type CompletionPattern,
  type CompletionSpan,
} from '../../src/model/completionPattern';

/**
 * The matcher gives what a native `RegExp` with the `u` flag gives for `(?:<pattern>)$`: the same
 * match, the same start and every capture. The one exception is the capture of an empty iteration of a
 * loop (`(a*)*`), which has a test of its own.
 */

interface Outcome {
  readonly start: number;
  readonly spans: readonly (CompletionSpan | undefined)[];
}

function compile(pattern: string): CompletionPattern {
  const result = parseCompletionPattern(pattern);
  if (isCompletionPatternError(result)) throw new Error(`${pattern}: ${result.message}`);
  return result;
}

function ours(pattern: string, text: string): Outcome | undefined {
  const match = matchAtEnd(compile(pattern), text, { atStart: true });
  return match === undefined ? undefined : { start: match.start, spans: match.spans };
}

function native(pattern: string, text: string): Outcome | undefined {
  const match = new RegExp(`(?:${pattern})$`, 'ud').exec(text);
  if (match === null) return undefined;
  const indices = match.indices as unknown as ([number, number] | undefined)[];
  return {
    start: match.index,
    spans: indices.map((pair) =>
      pair === undefined ? undefined : { start: pair[0], end: pair[1] },
    ),
  };
}

/** [pattern, text] pairs. */
const CORPUS: [string, string][] = [
  // The three rules of the stage (decision 2).
  ['\\sclass="(?:[^"]*\\s)?(\\w*)', '<div class="'],
  ['\\sclass="(?:[^"]*\\s)?(\\w*)', '<div class="a b c'],
  ['\\sclass="(?:[^"]*\\s)?(\\w*)', '<div class="a b '],
  ['\\sclass="(?:[^"]*\\s)?(\\w*)', '<div class='],
  ['\\sclass="(?:[^"]*\\s)?(\\w*)', '<a class="x" class="y'],
  ['\\sclass="(?:[^"]*\\s)?(\\w*)', '<a id="p" class="x y z'],
  ['<(?<tag>\\w+)[^>]*\\s(\\w*)', '<a hr'],
  ['<(?<tag>\\w+)[^>]*\\s(\\w*)', '<div class="x" i'],
  ['<(?<tag>\\w+)[^>]*\\s(\\w*)', '<a '],
  ['<(?<tag>\\w+)[^>]*\\s(\\w*)', '<a>'],
  ['<(?<tag>\\w+)[^>]*\\s(\\w*)', '<a href="x" '],
  ['<(?<tag>\\w+)[^>]*\\s(\\w*)', '<p>text</p><span cl'],
  ['<(\\w*)', '<'],
  ['<(\\w*)', '<d'],
  ['<(\\w*)', 'x <div><sp'],
  ['<(\\w*)', '<div>'],
  // Greedy and lazy.
  ['(a+?)(a*)', 'aaaa'],
  ['(a*?)(a+)', 'aaaa'],
  ['(a+)(a*)', 'aaaa'],
  ['(a*)(a*)', 'aa'],
  ['(a??)(a?)', 'a'],
  ['(a{1,3}?)(a*)', 'aaaaa'],
  ['(a{2,3})(a*)', 'aaaaa'],
  ['(.*?)b(.*)', 'abcbd'],
  ['(.*)b(.*)', 'abcbd'],
  ['(\\w+?)(\\d*)', 'ab12'],
  // Alternation priority.
  ['(a|ab)(c|bcd)(d*)', 'abcd'],
  ['(a|ab)(c|bcd)', 'abcd'],
  ['(ab|a)(bcd|c)(d*)', 'abcd'],
  ['x(?:a|b)+', 'xabba'],
  ['(foo|foobar)(bar)?', 'foobar'],
  ['(foobar|foo)(bar)?', 'foobar'],
  // Groups: numbered, nested, named, a group that took no part.
  ['((a)|(b))+', 'abab'],
  ['((a)(b)?)+', 'aba'],
  ['(?:(a)|b)*', 'ab'],
  ['(?:(a)|b)*', 'ba'],
  ['(?:(a)|(b))+', 'ab'],
  ['(a)|(b)', 'b'],
  ['(a)|(b)', 'a'],
  ['(?<x>a)(?<y>b)?', 'a'],
  ['(?<x>a)(?<y>b)?', 'ab'],
  ['((a+)(b+))', 'aabbb'],
  ['(?:(a)(b)?){2}', 'aba'],
  ['(a)?b', 'b'],
  ['(a)?b', 'ab'],
  // Anchors and boundaries.
  ['^(a*)', 'aaa'],
  ['^(a*)', 'baa'],
  ['(a*)$', 'baa'],
  ['^$', ''],
  ['(x?)', ''],
  ['\\b(\\w+)', 'one two'],
  ['\\B(\\w+)', 'one two'],
  ['\\b(\\w+)', 'one tw'],
  ['(\\w+)\\b', 'one two'],
  ['\\b', 'one two'],
  ['\\B', 'one two '],
  ['[^\\w]\\b(\\w*)', 'a-b'],
  ['(\\w*)$', 'ab cd'],
  // Counted repetition.
  ['\\d{2,3}', '12345'],
  ['(\\d{2,3})', '12'],
  ['(\\d{2,3})', '1'],
  ['(\\d{3})', '12345'],
  ['(?:ab){2}(c?)', 'ababc'],
  ['(?:ab){2,}(c?)', 'abababc'],
  ['(a{0})b', 'b'],
  // Classes.
  ['[^"]*(")', 'ab"'],
  ['"([^"]*)', 'say "hel'],
  ['[a-c]+(\\d)', 'abc1'],
  ['[\\w-]+', 'my-name'],
  ['[\\-a]+', 'a-a'],
  ['[^\\s]+', 'one two'],
  ['[\\]\\\\]+', 'a]\\\\'],
  ['[]', 'a'],
  ['[^]+', 'a\nb'],
  ['[\\d\\s]+(x)', '1 2 x'],
  ['[\\W\\d]+', 'ab 1 2'],
  // Escapes and the dot.
  ['a\\.b', 'a.b'],
  ['a\\.b', 'axb'],
  ['\\(\\d+\\)', '(12)'],
  ['\\/(\\w*)', 'a/bc'],
  ['a\\nb', 'a\nb'],
  ['a\\tb\\r', 'a\tb\r'],
  ['(.)', 'a\nb'],
  ['(.)', 'a\n'],
  ['.+', 'a\nb'],
  ['(.*)', 'a b'],
  ['\\s(\\S+)', 'a \tb'],
  ['\\D+(\\d)', 'ab3'],
  // Unicode: surrogate pairs and properties.
  ['(\\p{L}+)', '\u00e7a va'],
  ['(\\p{L}+)', 'ab12'],
  ['(\\P{L}+)', 'ab12'],
  ['[\\p{L}\\d]+', '\u00f11-\u00e92'],
  ['\\p{Lu}(\\p{Ll}*)', 'xHello'],
  ['\\p{Script=Greek}+', 'abc αβγ'],
  ['😀+', 'x😀😀'],
  ['(😀)', 'x😀'],
  ['^.$', '😀'],
  ['(.)(.)', '😀a'],
  ['[😀-😂]+', 'a😁😂'],
  ['[^a]+', '😀😁'],
  ['(\\w*)', '\u00e9😀a'],
  ['😀(\\w*)', '😀ab'],
  ['(?:^)?x', 'x'],
  ['(?:^)?x', 'ax'],
  ['(?:\\b)*x', 'ax'],
  ['(?:$)+', 'ab'],
  ['(?:^)??a', 'a'],
  ['x{0005}', 'xxxxxx'],
  ['x{0003,}', 'xx'],
  // Patterns that hang a backtracking engine, kept short enough for the native one.
  ['(a|aa)+', 'aaaaaaaaaaaaaaaaaaaa'],
  ['(a|aa)+#', 'aaaaaaaaaaaaaaaa'],
  ['(a*)*b', 'aaaaaaaaaaaaaaaa'],
  ['(a+)+$', 'aaaaaaaaaaaaaaaa'],
];

describe('matchAtEnd against the native RegExp', () => {
  it('has the corpus the stage asks for', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(60);
  });

  it.each(CORPUS)('%j over %j gives the same match and captures', (pattern, text) => {
    expect(ours(pattern, text)).toEqual(native(pattern, text));
  });
});

describe('the one documented exception: a loop body that can match nothing', () => {
  it('agrees on `(a*)*` and on an empty iteration of a bounded repeat', () => {
    for (const [pattern, text] of [
      ['(a*)*', 'b'],
      ['(a*)*', 'a'],
      ['(a*)*', 'aab'],
      ['(a*){0,2}', 'b'],
      ['(a*){0,2}', 'a'],
      ['(?:(a*))?', 'b'],
      ['(a*)+', 'b'],
    ] as const) {
      expect(ours(pattern, text), `${pattern} over ${text}`).toEqual(
        native(pattern, text),
      );
    }
  });

  it('differs on which iteration owns the characters when a lazy quantifier competes inside the loop', () => {
    // A native RegExp starts a second iteration after the first one took `a`, so the group is the last `a`.
    // The matcher shares one thread per program position, so the first iteration keeps going: the group is
    // the whole text. The match itself (its start and end) is the same.
    expect(native('(a*?)*', 'aa')).toEqual({
      start: 0,
      spans: [
        { start: 0, end: 2 },
        { start: 1, end: 2 },
      ],
    });
    expect(ours('(a*?)*', 'aa')).toEqual({
      start: 0,
      spans: [
        { start: 0, end: 2 },
        { start: 0, end: 2 },
      ],
    });
  });
});
