import { describe, expect, it } from 'vitest';
import {
  DESIGN_RULES,
  DESIGN_TOPICS,
  searchDesignRules,
  searchTerms,
  type DesignSearchEntry,
} from '../../../src/model/design';
import { ruleGuide } from '../../../src/model/design/guide';

// The search of `get_design_guidance({ query })` (stage #3585, decision 20): lexical, pure, with the
// searchable entries given as an argument.

const TOPIC_NAME = new Map<string, string>(DESIGN_TOPICS.map((t) => [t.id, t.name]));

/** The generic guide as entries, in the order of the index (decision 3). */
const GENERIC: DesignSearchEntry[] = DESIGN_RULES.filter((r) => r.retired !== true).map(
  (r) => {
    const guide = ruleGuide(r.id);
    return {
      id: r.id,
      topic: r.topic,
      topicName: TOPIC_NAME.get(r.topic) ?? r.topic,
      text: r.text,
      ...(guide === undefined ? {} : { why: guide.why, check: guide.check }),
    };
  },
);

const entry = (
  partial: Partial<DesignSearchEntry> & { id: string },
): DesignSearchEntry => ({
  topic: 'spacing',
  topicName: 'Spacing',
  text: '',
  ...partial,
});

describe('searchTerms', () => {
  it('drops the stop words and gives the singular words', () => {
    expect(searchTerms('How much space between cards?')).toEqual(['space', 'card']);
    expect(searchTerms('what does the button do')).toEqual(['button']);
  });

  it('has no term for a question of only stop words', () => {
    expect(searchTerms('how is the what of my')).toEqual([]);
  });

  it('does not repeat a term', () => {
    expect(searchTerms('button buttons Button')).toEqual(['button']);
  });
});

describe('searchDesignRules scores', () => {
  it('gives 3 for a word of the id, 2 for the text and 1 for why or check', () => {
    const entries = [
      entry({ id: 'x.one', topic: 'x', topicName: 'Xs', text: 'a', why: 'banana' }),
      entry({ id: 'x.two', topic: 'x', topicName: 'Xs', text: 'banana' }),
      entry({ id: 'x.banana', topic: 'x', topicName: 'Xs', text: 'a' }),
      entry({ id: 'x.four', topic: 'x', topicName: 'Xs', text: 'a', check: 'banana' }),
    ];
    const matches = searchDesignRules(entries, 'banana', 10);
    expect(matches.map((m) => [m.entry.id, m.score])).toEqual([
      ['x.banana', 3],
      ['x.two', 2],
      ['x.one', 1],
      ['x.four', 1],
    ]);
  });

  it('gives 3 for a word of the topic name', () => {
    const entries = [
      entry({ id: 'a.b', topic: 'a', topicName: 'Color and contrast', text: 'z' }),
    ];
    expect(searchDesignRules(entries, 'contrast', 5)[0]?.score).toBe(3);
  });

  it('takes the highest score of a term, and sums the terms', () => {
    const entries = [
      entry({
        id: 'm.apple',
        topic: 'm',
        topicName: 'Ms',
        text: 'apple pear',
        why: 'pear',
      }),
    ];
    expect(searchDesignRules(entries, 'apple pear', 5)[0]?.score).toBe(3 + 2);
  });

  it('matches a synonym of the term', () => {
    const entries = [entry({ id: 'k.gap', topic: 'k', topicName: 'Ks', text: 'z' })];
    // `space` and `gap` are in the same vocabulary group.
    expect(searchDesignRules(entries, 'space', 5).map((m) => m.entry.id)).toEqual([
      'k.gap',
    ]);
  });

  it('leaves out a rule with score 0', () => {
    expect(
      searchDesignRules([entry({ id: 'q.w', text: 'nothing' })], 'zebra', 5),
    ).toEqual([]);
  });
});

describe('searchDesignRules order and limit', () => {
  it('puts a library own rule before a generic one on a tie', () => {
    const generic = entry({ id: 'spacing.scale', text: 'a gap value' });
    const own = entry({ id: 'lib.list-gap', text: 'a gap value', own: true });
    const matches = searchDesignRules([generic, own], 'gap', 5);
    expect(matches.map((m) => m.entry.id)).toEqual(['lib.list-gap', 'spacing.scale']);
    expect(matches[0]?.score).toBe(matches[1]?.score);
  });

  it('keeps the input order on a tie between generic rules', () => {
    const a = entry({ id: 'spacing.b', text: 'a gap value' });
    const b = entry({ id: 'spacing.a', text: 'a gap value' });
    expect(searchDesignRules([a, b], 'gap', 5).map((m) => m.entry.id)).toEqual([
      'spacing.b',
      'spacing.a',
    ]);
  });

  it('a higher score wins over an own rule', () => {
    const own = entry({
      id: 'lib.a',
      topic: 'k',
      topicName: 'Ks',
      text: 'a gap value',
      own: true,
    });
    const generic = entry({ id: 'spacing.gap', text: 'z' });
    expect(searchDesignRules([own, generic], 'gap', 5)[0]?.entry.id).toBe('spacing.gap');
  });

  it('returns at most `limit` matches', () => {
    const entries = Array.from({ length: 8 }, (_, i) =>
      entry({ id: `spacing.r${i}`, text: 'gap' }),
    );
    expect(searchDesignRules(entries, 'gap', 3)).toHaveLength(3);
  });
});

describe('the first match of five questions on the generic guide', () => {
  it.each([
    ['how much space between cards', 'spacing.padding-contains'],
    ['can I have two main buttons', 'hierarchy.one-primary-action'],
    ['is the text contrast enough', 'color.text-contrast'],
    ['how many actions in the app bar', 'components.max-actions-in-bar'],
    ['label for form fields', 'forms.visible-label'],
  ])('%s → %s', (question, id) => {
    expect(searchDesignRules(GENERIC, question, 5)[0]?.entry.id).toBe(id);
  });

  it('a question of only stop words has no match', () => {
    expect(searchDesignRules(GENERIC, 'how is the what of my', 5)).toEqual([]);
  });
});
