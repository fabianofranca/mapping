import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PATTERN_LIMIT,
  MAX_PATTERN_LIMIT,
  NO_PATTERN_MATCH_HINT,
  PATTERN_MATCH_WEIGHTS,
  qualifyTree,
  rankPatterns,
  summarizePattern,
  type PatternCandidate,
  type ScreenCandidate,
} from '../../src/model/patternSearch';

// The ranking of `list_patterns` (stage #3591, SP3, decision 17): the question is read by the reader of the
// component search, a unit takes the highest weight of the places it matches, the sum is the score, an entry
// with score 0 is left out. Pure: the pattern files and the documents arrive already read.

const pattern = (
  id: string,
  extra: Partial<PatternCandidate['pattern']> = {},
  document?: string,
): PatternCandidate => ({
  specId: 'lib',
  pattern: { id, name: id.replace(/-/g, ' '), file: `${id}.json`, ...extra },
  ...(document === undefined ? {} : { document }),
});

const screen = (
  name: string,
  effectiveClasses: Record<string, string> = {},
): ScreenCandidate => ({ name, effectiveClasses });

const idsOf = (list: readonly { item: PatternCandidate }[]) =>
  list.map((r) => r.item.pattern.id);

describe('the weights of a pattern', () => {
  it('lists the weights of decision 17', () => {
    expect(PATTERN_MATCH_WEIGHTS).toEqual({
      name: 6,
      alias: 5,
      when: 4,
      description: 3,
      doc: 2,
    });
  });

  const only = (candidate: PatternCandidate, query: string) =>
    rankPatterns([candidate], [], { query }).patterns[0];

  it('the id counts as the name, weight 6', () => {
    const found = only(pattern('invoice-detail', { name: 'Receipt' }), 'invoice');
    expect(found?.why).toEqual([{ words: 'invoice', in: 'name', weight: 6 }]);
    expect(found?.score).toBe(6);
  });

  it('the name counts as the name, weight 6', () => {
    const found = only(pattern('one', { name: 'Receipt view' }), 'receipt');
    expect(found?.why).toEqual([{ words: 'receipt', in: 'name', weight: 6 }]);
  });

  it('an alias weighs 5', () => {
    const found = only(pattern('one', { aliases: ['checkout'] }), 'checkout');
    expect(found?.why).toEqual([{ words: 'checkout', in: 'alias', weight: 5 }]);
  });

  it('`when` weighs 4', () => {
    const found = only(
      pattern('one', { when: 'A screen that shows a receipt.' }),
      'receipt',
    );
    expect(found?.why).toEqual([{ words: 'receipt', in: 'when', weight: 4 }]);
  });

  it('the description weighs 3', () => {
    const found = only(pattern('one', { description: 'Shows a receipt.' }), 'receipt');
    expect(found?.why).toEqual([{ words: 'receipt', in: 'description', weight: 3 }]);
  });

  it('the headings and the first paragraph of the document weigh 2', () => {
    const doc =
      '# Receipt\n\nFirst paragraph about totals.\n\nSecond paragraph about taxes.';
    expect(only(pattern('one', {}, doc), 'receipt')?.why).toEqual([
      { words: 'receipt', in: 'doc', weight: 2 },
    ]);
    expect(only(pattern('one', {}, doc), 'totals')?.score).toBe(2);
    expect(only(pattern('one', {}, doc), 'taxes')).toBeUndefined();
  });

  it('a unit counts once, with the highest weight of the places it matches', () => {
    const found = only(
      pattern('one', { name: 'Receipt', when: 'receipt', description: 'receipt' }),
      'receipt',
    );
    expect(found?.why).toEqual([{ words: 'receipt', in: 'name', weight: 6 }]);
  });

  it('the units add up', () => {
    const found = only(
      pattern('one', { name: 'Receipt', description: 'Shows the totals.' }),
      'receipt totals',
    );
    expect(found?.score).toBe(9);
    expect(found?.why.map((w) => w.words)).toEqual(['receipt', 'total']);
  });

  it('`whenNot` is never read', () => {
    const only1 = rankPatterns([pattern('one', { whenNot: 'Not for a receipt.' })], [], {
      query: 'receipt',
    });
    expect(only1.patterns).toEqual([]);
    expect(only1.unmatched).toEqual(['receipt']);
  });
});

describe('the order and the cuts', () => {
  const patterns = [
    pattern('a', { description: 'receipt' }),
    pattern('b', { name: 'Receipt' }),
    pattern('c', { description: 'receipt totals' }),
    pattern('d', { description: 'receipt' }),
  ];

  it('orders by the score, then the matched units, then the order given', () => {
    const ranking = rankPatterns(patterns, [], { query: 'receipt totals' });
    // b: 6; c: 3 + 3 = 6 with two units; a and d: 3 in the order given.
    expect(idsOf(ranking.patterns)).toEqual(['c', 'b', 'a', 'd']);
  });

  it('ties of score and units keep the order given (the applied order, then the file order)', () => {
    const ranking = rankPatterns(patterns, [], { query: 'receipt' });
    expect(idsOf(ranking.patterns)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('an entry with score 0 is left out and nothing matched gives the empty lists and the hint', () => {
    const ranking = rankPatterns(patterns, [screen('Team')], { query: 'zebra' });
    expect(ranking.patterns).toEqual([]);
    expect(ranking.screens).toEqual([]);
    expect(ranking.unmatched).toEqual(['zebra']);
    expect(ranking.hint).toBe(NO_PATTERN_MATCH_HINT);
    expect(ranking.more).toEqual({ patterns: 0, screens: 0 });
  });

  it('a question with no word that carries meaning matches nothing', () => {
    const ranking = rankPatterns(patterns, [], { query: 'the of' });
    expect(ranking.patterns).toEqual([]);
    expect(ranking.interpreted).toEqual([]);
    expect(ranking.hint).toBe(NO_PATTERN_MATCH_HINT);
  });

  it('a unit that matched no entry is `unmatched`; one that matched is not', () => {
    const ranking = rankPatterns(patterns, [], { query: 'receipt zebra' });
    expect(ranking.unmatched).toEqual(['zebra']);
    expect(ranking.interpreted.map((u) => u.words)).toEqual(['receipt', 'zebra']);
  });

  it('without a question, every entry comes in the order given, with no score', () => {
    const ranking = rankPatterns(patterns, [screen('One'), screen('Two')], {});
    expect(idsOf(ranking.patterns)).toEqual(['a', 'b', 'c', 'd']);
    expect(ranking.screens.map((s) => s.item.name)).toEqual(['One', 'Two']);
    expect(ranking.patterns.every((r) => r.score === 0 && r.why.length === 0)).toBe(true);
    expect(ranking.asking).toBe(false);
    expect(ranking.hint).toBeUndefined();
  });
});

describe('the screens of the project', () => {
  it('a screen matches on its name, weight 6', () => {
    const ranking = rankPatterns([], [screen('Team list'), screen('Settings')], {
      query: 'team',
    });
    expect(ranking.screens.map((s) => [s.item.name, s.score, s.why])).toEqual([
      ['Team list', 6, [{ words: 'team', in: 'name', weight: 6 }]],
    ]);
  });

  it('ranks the screens among themselves by the score, then the units, then the order given', () => {
    const ranking = rankPatterns(
      [],
      [screen('Team'), screen('Team list view'), screen('List')],
      { query: 'team list' },
    );
    expect(ranking.screens.map((s) => s.item.name)).toEqual([
      'Team list view',
      'Team',
      'List',
    ]);
  });
});

describe('`containerClasses`', () => {
  const patterns = [
    pattern('narrow', { appliesIn: { window: ['compact', 'medium'] } }),
    pattern('wide', { appliesIn: { window: ['expanded'] } }),
    pattern('other-set', { appliesIn: { density: ['dense'] } }),
    pattern('anywhere'),
  ];
  const screens = [
    screen('Phone', { window: 'compact' }),
    screen('Desktop', { window: 'expanded' }),
    screen('Plain'),
  ];

  it('leaves out a pattern that names the set without the class and a screen that has another class', () => {
    const ranking = rankPatterns(patterns, screens, {
      containerClasses: { window: 'expanded' },
    });
    expect(idsOf(ranking.patterns)).toEqual(['wide', 'other-set', 'anywhere']);
    expect(ranking.screens.map((s) => s.item.name)).toEqual(['Desktop', 'Plain']);
  });

  it('a set nobody names leaves the entry in', () => {
    const ranking = rankPatterns(patterns, screens, {
      containerClasses: { shape: 'round' },
    });
    expect(idsOf(ranking.patterns)).toEqual(['narrow', 'wide', 'other-set', 'anywhere']);
    expect(ranking.screens).toHaveLength(3);
  });

  it('an empty map filters nothing; a set named like a property is not one the pattern names', () => {
    expect(
      rankPatterns(patterns, screens, { containerClasses: {} }).patterns,
    ).toHaveLength(4);
    const ranking = rankPatterns(patterns, screens, {
      containerClasses: { constructor: 'x' },
    });
    expect(ranking.patterns).toHaveLength(4);
  });

  it('works with a question: the filter and the score both apply', () => {
    const ranking = rankPatterns(patterns, screens, {
      query: 'wide',
      containerClasses: { window: 'compact' },
    });
    expect(ranking.patterns).toEqual([]);
    expect(ranking.hint).toBe(NO_PATTERN_MATCH_HINT);
  });
});

describe('`limit` and `more`', () => {
  const many = Array.from({ length: 30 }, (_, i) => pattern(`p${i}`));
  const screens = Array.from({ length: 25 }, (_, i) => screen(`S${i}`));

  it('the default is 20, applied to each list, and `more` counts what was left out', () => {
    expect(DEFAULT_PATTERN_LIMIT).toBe(20);
    expect(MAX_PATTERN_LIMIT).toBe(50);
    const ranking = rankPatterns(many, screens, {});
    expect(ranking.patterns).toHaveLength(20);
    expect(ranking.screens).toHaveLength(20);
    expect(ranking.more).toEqual({ patterns: 10, screens: 5 });
  });

  it('an explicit limit cuts each list', () => {
    const ranking = rankPatterns(many, screens, { limit: 3 });
    expect(ranking.patterns).toHaveLength(3);
    expect(ranking.more).toEqual({ patterns: 27, screens: 22 });
  });
});

describe('what is read of a pattern file', () => {
  const file = (tree: unknown, states?: unknown) =>
    JSON.stringify({ tree, ...(states === undefined ? {} : { states }) });

  it('gives the root type, the number of nodes and the ids of the states', () => {
    const summary = summarizePattern(
      file(
        {
          type: 'lib/screen',
          children: [{ type: 'lib/list', children: [{ type: 'row' }] }],
        },
        [
          { id: 'empty', tree: { type: 'screen' } },
          { id: 'loading', tree: { type: 'screen' } },
        ],
      ),
      'lib',
    );
    expect(summary).toEqual({
      root: 'lib/screen',
      nodes: 3,
      states: ['empty', 'loading'],
    });
  });

  it('writes a type that the file wrote bare as <specId>/<typeId>', () => {
    expect(summarizePattern(file({ type: 'screen' }), 'lib')).toEqual({
      root: 'lib/screen',
      nodes: 1,
      states: [],
    });
  });

  it('a file that does not load gives the error and none of the three keys', () => {
    const summary = summarizePattern('{ not json', 'lib');
    expect(Object.keys(summary)).toEqual(['error']);
    expect((summary as { error: string }).error).toMatch(/JSON/i);
  });

  it('a file with a problem in its shape gives the error with its path', () => {
    const summary = summarizePattern(file({ children: [] }), 'lib');
    expect(Object.keys(summary)).toEqual(['error']);
    expect((summary as { error: string }).error).toContain('tree');
  });
});

describe('`qualifyTree`', () => {
  it('writes every node type as <specId>/<typeId>, bare or not, and changes nothing else', () => {
    const tree = {
      type: 'screen',
      values: { title: 'Team' },
      children: [
        { type: 'lib/list', slot: 'content', children: [{ type: 'row', name: 'Row' }] },
      ],
    };
    const qualified = qualifyTree(tree, 'lib');
    expect(qualified).toEqual({
      type: 'lib/screen',
      values: { title: 'Team' },
      children: [
        {
          type: 'lib/list',
          slot: 'content',
          children: [{ type: 'lib/row', name: 'Row' }],
        },
      ],
    });
    expect(tree.type).toBe('screen');
  });
});
