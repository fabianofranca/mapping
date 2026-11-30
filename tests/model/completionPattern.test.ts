import { describe, expect, it } from 'vitest';
import {
  COMPLETION_PATTERN_MAX_PROGRAM,
  isCompletionPatternError,
  matchAtEnd,
  parseCompletionPattern,
  type CompletionMatch,
  type CompletionPattern,
} from '../../src/model/completionPattern';

function compile(pattern: string): CompletionPattern {
  const result = parseCompletionPattern(pattern);
  if (isCompletionPatternError(result)) {
    throw new Error(`${pattern}: ${result.message} at ${result.index}`);
  }
  return result;
}

function match(
  pattern: string,
  text: string,
  atStart = true,
): CompletionMatch | undefined {
  return matchAtEnd(compile(pattern), text, { atStart });
}

/** The spans as `[start, end]` pairs (or `null`), group 0 first. */
function spans(
  pattern: string,
  text: string,
  atStart = true,
): ([number, number] | null)[] | undefined {
  const found = match(pattern, text, atStart);
  return found?.spans.map((span) => (span === undefined ? null : [span.start, span.end]));
}

describe('parseCompletionPattern: what it refuses', () => {
  const REFUSED: [string, string, number][] = [
    // Backreferences.
    ['(a)\\1', 'not supported in a completion pattern: backreference', 3],
    ['(?<n>a)\\k<n>', 'not supported in a completion pattern: backreference', 7],
    // Lookahead and lookbehind.
    ['a(?=b)', 'not supported in a completion pattern: lookahead', 1],
    ['a(?!b)', 'not supported in a completion pattern: lookahead', 1],
    ['(?<=a)b', 'not supported in a completion pattern: lookbehind', 0],
    ['x(?<!a)b', 'not supported in a completion pattern: lookbehind', 1],
    // Any other construct outside the subset.
    ['\\x41', 'not supported in a completion pattern: \\x', 0],
    ['a\\u0041', 'not supported in a completion pattern: \\u', 1],
    ['\\cA', 'not supported in a completion pattern: \\c', 0],
    ['\\0', 'not supported in a completion pattern: \\0', 0],
    ['\\f', 'not supported in a completion pattern: \\f', 0],
    ['\\v', 'not supported in a completion pattern: \\v', 0],
    ['(?i:a)', 'not supported in a completion pattern: (?i', 0],
    ['[\\b]', 'not supported in a completion pattern: \\b in a character class', 1],
    // The repeat count.
    ['a{101}', 'repeat count above 100', 1],
    ['a{1,101}', 'repeat count above 100', 1],
    ['ab{1000}', 'repeat count above 100', 2],
    ['a{99999999999}', 'repeat count above 100', 1],
    // Syntax errors.
    ['a{3,2}', 'invalid pattern: numbers out of order in {} quantifier', 1],
    ['(a', 'invalid pattern: unterminated group', 0],
    ['x(?:a|b', 'invalid pattern: unterminated group', 1],
    ['a)', 'invalid pattern: unmatched )', 1],
    ['[a', 'invalid pattern: unterminated character class', 0],
    ['*a', 'invalid pattern: nothing to repeat', 0],
    ['a|+', 'invalid pattern: nothing to repeat', 2],
    ['a**', 'invalid pattern: nothing to repeat', 2],
    ['a+*', 'invalid pattern: nothing to repeat', 2],
    ['a*??', 'invalid pattern: nothing to repeat', 3],
    ['a{2}{3}', 'invalid pattern: nothing to repeat', 4],
    ['^*', 'invalid pattern: nothing to repeat', 1],
    ['\\b+', 'invalid pattern: nothing to repeat', 2],
    ['{2}', 'invalid pattern: nothing to repeat', 0],
    ['a{', 'invalid pattern: incomplete quantifier', 1],
    ['a{,3}', 'invalid pattern: incomplete quantifier', 1],
    ['a{x}', 'invalid pattern: incomplete quantifier', 1],
    ['a}', 'invalid pattern: lone quantifier brackets', 1],
    [']', 'invalid pattern: lone quantifier brackets', 0],
    ['[b-a]', 'invalid pattern: range out of order in character class', 1],
    ['[\\w-a]', 'invalid pattern: invalid character class', 1],
    ['\\q', 'invalid pattern: invalid escape', 0],
    ['[\\1]', 'invalid pattern: invalid escape', 1],
    ['[\\B]', 'invalid pattern: invalid escape', 1],
    ['a\\', 'invalid pattern: \\ at end of pattern', 1],
    ['\\p{Nope}', 'invalid pattern: invalid property name', 0],
    ['\\p', 'invalid pattern: invalid property name', 0],
    ['\\p{L', 'invalid pattern: invalid property name', 0],
    ['x(?<1a>b)', 'invalid pattern: invalid capture group name', 1],
    ['(?<a', 'invalid pattern: invalid capture group name', 0],
    ['(?<a>x)(?<a>y)', 'invalid pattern: duplicate capture group name', 7],
    // A pattern that would compile to more than the program limit.
    ['(?:(?:a{100}){100}){100}', 'invalid pattern: pattern too large', -1],
  ];

  it.each(REFUSED)('%j: %s', (pattern, message, index) => {
    const result = parseCompletionPattern(pattern);
    expect(isCompletionPatternError(result)).toBe(true);
    if (!isCompletionPatternError(result)) return;
    expect(result.message).toBe(message);
    if (index >= 0) expect(result.index).toBe(index);
    else expect(result.index).toBeLessThan(pattern.length);
  });

  it('does not expand a nested repeat into millions of instructions', () => {
    const started = performance.now();
    expect(
      isCompletionPatternError(parseCompletionPattern('(?:(?:a{100}){100}){100}')),
    ).toBe(true);
    expect(performance.now() - started).toBeLessThan(200);
    expect(COMPLETION_PATTERN_MAX_PROGRAM).toBeLessThanOrEqual(10000);
  });
});

describe('parseCompletionPattern: what it accepts', () => {
  it.each([
    '',
    'abc',
    'a|b|',
    '(a)(?:b)(?<name>c)',
    '[^"]*',
    '[]',
    '[^]',
    'a{0}',
    'a{100}',
    'a{2,100}?',
    '\\/\\.\\*\\+\\?\\(\\)\\[\\]\\{\\}\\|\\^\\$\\\\',
    '\\n\\t\\r',
    '\\p{L}\\P{Lu}\\p{Script=Greek}',
    '[\\p{L}\\d_-]+',
    '\\b\\B^$',
    '(?:^)?x',
    '(?:\\b)*x',
    '(?:$)+',
    '(?:^)??a',
    'x{0005}',
    'x{0100,}',
    '😀+',
  ])('%j', (pattern) => {
    expect(isCompletionPatternError(parseCompletionPattern(pattern))).toBe(false);
  });

  it('takes `\\-` as a literal dash, in a class and outside', () => {
    expect(spans('a\\-b', 'a-b')).toEqual([[0, 3]]);
    expect(spans('[a\\-z]+', 'a-z')).toEqual([[0, 3]]);
  });

  it('exposes the groups by number and by name', () => {
    const pattern = compile('(?<tag>\\w+)(x)(?:y)(?<last>q)');
    expect(pattern.groupCount).toBe(3);
    expect(pattern.groupNames.get('tag')).toBe(1);
    expect(pattern.groupNames.get('last')).toBe(3);
    expect(pattern.groupNames.size).toBe(2);
    expect(compile('(?:a)b').groupCount).toBe(0);
    expect(compile('((a)(b)(?<c>d))').groupCount).toBe(4);
  });
});

describe('matchAtEnd: the match and its captures', () => {
  it('finds the match that ends at the end, with the group spans', () => {
    expect(spans('<(\\w*)', 'x <div')).toEqual([
      [2, 6],
      [3, 6],
    ]);
    const found = match('<(\\w*)', 'x <div');
    expect(found).toMatchObject({ start: 2, end: 6 });
  });

  it('gives nothing when the pattern cannot end at the end', () => {
    expect(match('a', 'ab')).toBeUndefined();
    expect(match('<(\\w*)', '<div>')).toBeUndefined();
    expect(match('\\d', '')).toBeUndefined();
  });

  it('lets an empty match at the end win when nothing longer ends there', () => {
    expect(spans('(a*)', 'bb')).toEqual([
      [2, 2],
      [2, 2],
    ]);
    expect(spans('(x?)', '')).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it('takes the leftmost start', () => {
    expect(spans('\\w+', 'ab cd')).toEqual([[3, 5]]);
    expect(spans('(?:ab)+', 'xabab')).toEqual([[1, 5]]);
    expect(spans('b*', 'abb')).toEqual([[1, 3]]);
  });

  it('numbers the groups by their opening parenthesis, nested ones included', () => {
    expect(spans('((a)(b))', 'ab')).toEqual([
      [0, 2],
      [0, 2],
      [0, 1],
      [1, 2],
    ]);
    expect(spans('<(?<tag>\\w+)[^>]*\\s(\\w*)', '<div class="x" i')).toEqual([
      [0, 16],
      [1, 4],
      [15, 16],
    ]);
  });

  it('gives no span for a group that took no part', () => {
    expect(spans('(a)|(b)', 'b')).toEqual([[0, 1], null, [0, 1]]);
    expect(spans('(a)|(b)', 'a')).toEqual([[0, 1], [0, 1], null]);
    expect(spans('(?<x>a)(?<y>b)?', 'a')).toEqual([[0, 1], [0, 1], null]);
  });

  it('clears the groups of a loop body at each iteration, as a native RegExp does', () => {
    expect(spans('(?:(a)|b)*', 'ab')).toEqual([[0, 2], null]);
    expect(spans('(?:(a)|b)*', 'ba')).toEqual([
      [0, 2],
      [1, 2],
    ]);
  });

  it('keeps the last iteration of a group in a loop', () => {
    expect(spans('(\\d)+', '123')).toEqual([
      [0, 3],
      [2, 3],
    ]);
  });
});

describe('matchAtEnd: greedy and lazy', () => {
  it('prefers more with a greedy quantifier and less with a lazy one', () => {
    expect(spans('(a+)(a*)', 'aaa')).toEqual([
      [0, 3],
      [0, 3],
      [3, 3],
    ]);
    expect(spans('(a+?)(a*)', 'aaa')).toEqual([
      [0, 3],
      [0, 1],
      [1, 3],
    ]);
    expect(spans('(a*)(a*)', 'aa')).toEqual([
      [0, 2],
      [0, 2],
      [2, 2],
    ]);
    expect(spans('(a*?)(a*)', 'aa')).toEqual([
      [0, 2],
      [0, 0],
      [0, 2],
    ]);
    expect(spans('(a?)(a?)', 'a')).toEqual([
      [0, 1],
      [0, 1],
      [1, 1],
    ]);
    expect(spans('(a??)(a?)', 'a')).toEqual([
      [0, 1],
      [0, 0],
      [0, 1],
    ]);
  });

  it('applies the same preference to counted repeats', () => {
    expect(spans('(a{1,3})(a*)', 'aaaaa')).toEqual([
      [0, 5],
      [0, 3],
      [3, 5],
    ]);
    expect(spans('(a{1,3}?)(a*)', 'aaaaa')).toEqual([
      [0, 5],
      [0, 1],
      [1, 5],
    ]);
    expect(spans('(a{2,})', 'aaaa')).toEqual([
      [0, 4],
      [0, 4],
    ]);
    expect(spans('(?:ab){2}(c?)', 'ababc')).toEqual([
      [0, 5],
      [4, 5],
    ]);
  });

  it('prefers the first alternative that leads to a match', () => {
    expect(spans('(a|ab)(c|bcd)(d*)', 'abcd')).toEqual([
      [0, 4],
      [0, 1],
      [1, 4],
      [4, 4],
    ]);
    expect(spans('(foo|foobar)(bar)?', 'foobar')).toEqual([
      [0, 6],
      [0, 3],
      [3, 6],
    ]);
    expect(spans('(foobar|foo)(bar)?', 'foobar')).toEqual([[0, 6], [0, 6], null]);
  });
});

describe('matchAtEnd: ^, $, \\b and \\B', () => {
  it('matches ^ only at the start of the field and only at index 0', () => {
    expect(spans('^(a*)', 'aaa')).toEqual([
      [0, 3],
      [0, 3],
    ]);
    expect(spans('^(a*)', 'baa')).toBeUndefined();
    expect(match('^(a*)', 'aaa', false)).toBeUndefined();
    expect(match('^$', '', false)).toBeUndefined();
    expect(spans('^$', '', true)).toEqual([[0, 0]]);
    expect(spans('a|^b', 'b', false)).toBeUndefined();
    expect(spans('x|^b', 'ab', true)).toBeUndefined();
    expect(spans('(a*)', 'aaa', false)).toEqual([
      [0, 3],
      [0, 3],
    ]);
  });

  it('allows a trailing $ and it changes nothing', () => {
    expect(spans('(\\w*)$', 'ab cd')).toEqual(spans('(\\w*)', 'ab cd'));
    expect(spans('a$b', 'ab')).toBeUndefined();
  });

  it('knows the word boundaries', () => {
    expect(spans('\\b(\\w+)', 'one two')).toEqual([
      [4, 7],
      [4, 7],
    ]);
    expect(spans('\\B(\\w+)', 'one two')).toEqual([
      [5, 7],
      [5, 7],
    ]);
    expect(spans('\\b', 'one two')).toEqual([[7, 7]]);
    expect(spans('\\b', 'one two ')).toBeUndefined();
    expect(spans('\\B', 'one two ')).toEqual([[8, 8]]);
    expect(spans('\\B', 'one')).toBeUndefined();
    expect(spans('\\b', '')).toBeUndefined();
    expect(spans('\\B', '')).toEqual([[0, 0]]);
  });
});

describe('matchAtEnd: characters', () => {
  it('reads surrogate pairs as one character', () => {
    expect(spans('(.)', 'a😀')).toEqual([
      [1, 3],
      [1, 3],
    ]);
    expect(spans('😀+', 'x😀😀')).toEqual([[1, 5]]);
    expect(spans('(.)(.)', '😀a')).toEqual([
      [0, 3],
      [0, 2],
      [2, 3],
    ]);
    expect(spans('[😀-😂]+', 'a😁😂')).toEqual([[1, 5]]);
    expect(spans('[^a]+', '😀😁')).toEqual([[0, 4]]);
    expect(spans('^.$', '😀')).toEqual([[0, 2]]);
  });

  it('never starts a match inside a surrogate pair', () => {
    expect(match(String.fromCharCode(0xd83d), '😀')).toBeUndefined();
    expect(match('[\\s\\S]', '😀')?.start).toBe(0);
    expect(spans('(.)', '😀')).toEqual([
      [0, 2],
      [0, 2],
    ]);
  });

  it('reads a unicode property one code point at a time', () => {
    expect(spans('(\\p{L}+)', '\u00e7a va')).toEqual([
      [3, 5],
      [3, 5],
    ]);
    expect(spans('(\\p{L}+)', 'ab12')).toBeUndefined();
    expect(spans('(\\P{L}+)', 'ab12')).toEqual([
      [2, 4],
      [2, 4],
    ]);
    expect(spans('[\\p{L}\\d]+', '\u00f11-\u00e92')).toEqual([[3, 5]]);
    expect(spans('\\p{Lu}(\\p{Ll}*)', 'xHello')).toEqual([
      [1, 6],
      [2, 6],
    ]);
    expect(spans('\\p{Script=Greek}+', 'abc αβγ')).toEqual([[4, 7]]);
    expect(spans('\\p{L}', '😀')).toBeUndefined();
    expect(spans('\\P{L}', '😀')).toEqual([[0, 2]]);
  });

  it('knows the character classes', () => {
    expect(spans('\\w+', '\u00e9-ab_1')).toEqual([[2, 6]]);
    expect(spans('\\W+', 'ab \u00e9-')).toEqual([[2, 5]]);
    expect(spans('\\d+', 'a12')).toEqual([[1, 3]]);
    expect(spans('\\D+', '12ab')).toEqual([[2, 4]]);
    expect(spans('\\s+', 'a \t ')).toEqual([[1, 4]]);
    expect(spans('\\S+', ' ab')).toEqual([[1, 3]]);
    expect(spans('[\\W\\d]+', 'ab 1 2')).toEqual([[2, 6]]);
    expect(spans('[^\\s\\d]+', '1 ab')).toEqual([[2, 4]]);
  });

  it('takes `.` as any character except a line terminator', () => {
    expect(spans('.+', 'a\nb')).toEqual([[2, 3]]);
    expect(spans('(.)', 'a\n')).toBeUndefined();
    expect(spans('.+', 'a b')).toEqual([[2, 3]]);
    expect(spans('[^]+', 'a\nb')).toEqual([[0, 3]]);
  });

  it('knows an empty class and a negated empty class', () => {
    expect(match('[]', 'a')).toBeUndefined();
    expect(spans('[^]', 'a')).toEqual([[0, 1]]);
  });

  it('counts case', () => {
    expect(match('abc', 'ABC')).toBeUndefined();
    expect(spans('[a-c]+', 'ABabc')).toEqual([[2, 5]]);
  });
});

describe('matchAtEnd: it never backtracks', () => {
  it('answers a pattern that hangs a native RegExp', () => {
    const text = 'a'.repeat(500);
    expect(match('(a|aa)+#', text)).toBeUndefined();
    expect(match('(a+)+#', text)).toBeUndefined();
    expect(match('(a*)*#', text)).toBeUndefined();
    expect(match('(?:a|a?)+#', text)).toBeUndefined();
    expect(match('(a|aa)+', text)).toMatchObject({ start: 0, end: 500 });
  });

  it('answers a long text and a large counted repeat', () => {
    expect(match('a{100}', 'a'.repeat(100))).toMatchObject({ start: 0, end: 100 });
    expect(match('(?:a{1,20}){1,20}b', 'a'.repeat(500))).toBeUndefined();
    expect(match('\\w*\\s(\\w*)', `${'x'.repeat(2000)} ab`)).toMatchObject({
      start: 0,
      end: 2003,
    });
  });
});
