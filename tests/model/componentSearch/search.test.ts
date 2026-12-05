import { describe, expect, it } from 'vitest';
import {
  NO_MATCH_HINT,
  NO_USAGE_HINT,
  searchComponents,
  type SearchLibrary,
  type SearchRequest,
} from '../../../src/model';
import { makeSpec } from './support';

// The score, the order, the filters and the answer (stage #3588, FC3, decisions 12 and 13), with small
// inline specializations: each rule alone.

const lib = (
  types: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): SearchLibrary => ({ spec: makeSpec(types, extra) });

const ids = (libraries: SearchLibrary[], request: SearchRequest) =>
  searchComponents(libraries, request).matches.map((m) => m.type);

describe('the score', () => {
  it('is the sum of the highest weight of each unit; a type with score 0 is left out', () => {
    const l = lib([
      { id: 'alpha', name: 'Alpha', description: 'a sturdy beam' },
      { id: 'beta', name: 'Beta', description: 'a sturdy beam, also a lantern' },
      { id: 'gamma', name: 'Gamma' },
    ]);
    const result = searchComponents([l], { query: 'sturdy lantern' });
    expect(result.matches.map((m) => [m.type, m.score])).toEqual([
      ['lib/beta', 6],
      ['lib/alpha', 3],
    ]);
    expect(result.matches[0]!.why).toEqual([
      { words: 'sturdy', in: 'description', weight: 3 },
      { words: 'lantern', in: 'description', weight: 3 },
    ]);
  });

  it('counts one unit once, with its highest weight', () => {
    const l = lib([{ id: 'alpha', name: 'Alpha', description: 'alpha alpha alpha' }]);
    expect(searchComponents([l], { query: 'alpha' }).matches[0]!.score).toBe(6);
  });
});

describe('a repeated word', () => {
  it('counts once in the score, the units and the why', () => {
    const l = lib([{ id: 'alpha', name: 'Alpha', description: 'a sturdy beam' }]);
    const once = searchComponents([l], { query: 'alpha' });
    const repeated = searchComponents([l], { query: 'alpha alpha Alpha' });
    expect(repeated.matches[0]!.score).toBe(once.matches[0]!.score);
    expect(repeated.matches[0]!.why).toEqual(once.matches[0]!.why);
    expect(repeated.interpreted).toEqual(once.interpreted);
  });
});

describe('the order', () => {
  it('sorts by score, descending', () => {
    const l = lib([
      { id: 'a', name: 'A', description: 'zebra' },
      { id: 'b', name: 'Zebra' },
    ]);
    expect(ids([l], { query: 'zebra' })).toEqual(['lib/b', 'lib/a']);
  });

  it('breaks a tie of the score by the number of matched units', () => {
    // `one` matches two units of 3 (= 6): `two` matches one unit of 6.
    const l = lib([
      { id: 'one', name: 'One', description: 'red apple' },
      { id: 'two', name: 'Red' },
    ]);
    const result = searchComponents([l], { query: 'red apple' });
    expect(result.matches.map((m) => [m.type, m.score, m.why.length])).toEqual([
      ['lib/one', 6, 2],
      ['lib/two', 6, 1],
    ]);
  });

  it('breaks a tie by the applied order of the library, then by the file order of the type', () => {
    const first = lib([
      { id: 'x', name: 'Shape' },
      { id: 'y', name: 'Shape' },
    ]);
    const second = {
      spec: makeSpec([{ id: 'z', name: 'Shape' }], { id: 'other', name: 'Other' }),
    };
    expect(ids([first, second], { query: 'shape' })).toEqual([
      'lib/x',
      'lib/y',
      'other/z',
    ]);
    expect(ids([second, first], { query: 'shape' })).toEqual([
      'other/z',
      'lib/x',
      'lib/y',
    ]);
  });

  it('is the same answer every time', () => {
    const l = lib([
      { id: 'x', name: 'Shape' },
      { id: 'y', name: 'Shape' },
    ]);
    const first = searchComponents([l], { query: 'shape' });
    expect(searchComponents([l], { query: 'shape' })).toEqual(first);
  });
});

describe('the limit', () => {
  const l = lib(['a', 'b', 'c', 'd'].map((id) => ({ id, name: 'Shape' })));

  it('keeps the first matches and counts the rest in `more`', () => {
    const result = searchComponents([l], { query: 'shape', limit: 3 });
    expect(result.matches).toHaveLength(3);
    expect(result.more).toBe(1);
  });

  it('is 5 by default', () => {
    const many = lib(
      Array.from({ length: 7 }, (_, i) => ({ id: `t${i}`, name: 'Shape' })),
    );
    const result = searchComponents([many], { query: 'shape' });
    expect(result.matches).toHaveLength(5);
    expect(result.more).toBe(2);
  });
});

describe('the filters', () => {
  const l = lib([
    {
      id: 'solid-button',
      name: 'Solid button',
      accessibility: { role: 'button' },
      usage: { emphasis: 'high' },
    },
    { id: 'plain-button', name: 'Plain button', usage: { emphasis: 'low' } },
    { id: 'card', name: 'Card' },
    { id: 'toggle', name: 'Toggle' },
  ]);

  it('role keeps the types whose profile has it', () => {
    expect(ids([l], { role: 'button' })).toEqual([
      'lib/solid-button',
      'lib/plain-button',
    ]);
    expect(ids([l], { role: 'switch' })).toEqual(['lib/toggle']);
  });

  it('kind keeps the types whose profile has it', () => {
    expect(ids([l], { kind: 'card' })).toEqual(['lib/card']);
  });

  it('emphasis keeps the types whose profile has that level', () => {
    expect(ids([l], { emphasis: 'high' })).toEqual(['lib/solid-button']);
    expect(ids([l], { emphasis: 'low' })).toEqual(['lib/plain-button']);
    expect(ids([l], { emphasis: 'medium' })).toEqual([]);
  });

  it('emphasis counts a field that carries the level through at least one option', () => {
    const byField = lib([
      {
        id: 'action',
        name: 'Action',
        fields: [{ key: 'tone', type: 'enum', options: ['solid', 'outline'] }],
      },
    ]);
    expect(ids([byField], { emphasis: 'high' })).toEqual(['lib/action']);
    expect(ids([byField], { emphasis: 'medium' })).toEqual(['lib/action']);
    expect(ids([byField], { emphasis: 'low' })).toEqual([]);
  });

  it('layer keeps the types of that layer', () => {
    const two = {
      spec: makeSpec([], {}, [
        {
          id: 'one',
          name: 'One',
          color: '#336699',
          annotationTypes: [{ id: 'a', name: 'A', component: 'c.json', fields: [] }],
        },
        {
          id: 'two',
          name: 'Two',
          color: '#996633',
          annotationTypes: [{ id: 'b', name: 'B', component: 'c.json', fields: [] }],
        },
      ]),
    };
    expect(ids([two], { layer: 'two' })).toEqual(['lib/b']);
    expect(ids([two], { layer: 'none' })).toEqual([]);
  });

  it('go with the question: the filter keeps, the question ranks', () => {
    expect(ids([l], { query: 'button', role: 'button' })).toEqual([
      'lib/solid-button',
      'lib/plain-button',
    ]);
    expect(ids([l], { query: 'toggle', role: 'button' })).toEqual([]);
  });

  it('with no question give the types in library and file order, score 0 and an empty why', () => {
    const result = searchComponents([l], { role: 'button' });
    expect(result.matches.map((m) => [m.type, m.score, m.why])).toEqual([
      ['lib/solid-button', 0, []],
      ['lib/plain-button', 0, []],
    ]);
    expect(result.interpreted).toEqual([]);
    expect(result.unmatched).toEqual([]);
  });

  it('a question with no units and no filter gives no match, and with a filter gives the filter', () => {
    expect(searchComponents([l], { query: 'the of' }).matches).toEqual([]);
    expect(ids([l], { query: 'the of', kind: 'card' })).toEqual(['lib/card']);
  });

  it('containerClasses leaves out a type whose appliesIn names the set without the class', () => {
    const classes = lib(
      [
        { id: 'wide', name: 'Wide', appliesIn: { size: ['expanded'] } },
        { id: 'narrow', name: 'Narrow', appliesIn: { size: ['compact', 'medium'] } },
        { id: 'any', name: 'Any' },
        { id: 'other-set', name: 'Other set', appliesIn: { density: ['dense'] } },
      ],
      {
        containerClasses: [
          {
            id: 'size',
            name: 'Size',
            classes: [
              { id: 'compact', name: 'Compact' },
              { id: 'medium', name: 'Medium' },
              { id: 'expanded', name: 'Expanded' },
            ],
          },
          {
            id: 'density',
            name: 'Density',
            classes: [
              { id: 'dense', name: 'Dense' },
              { id: 'loose', name: 'Loose' },
            ],
          },
        ],
      },
    );
    expect(ids([classes], { containerClasses: { size: 'compact' } })).toEqual([
      'lib/narrow',
      'lib/any',
      'lib/other-set',
    ]);
    expect(
      ids([classes], { containerClasses: { size: 'compact', density: 'loose' } }),
    ).toEqual(['lib/narrow', 'lib/any']);
    // A set the library does not declare never fails and leaves everything in.
    expect(ids([classes], { containerClasses: { shape: 'round' } })).toHaveLength(4);
    // A set id that is a property of every object is not a set a type names.
    expect(ids([classes], { containerClasses: { constructor: 'x' } })).toHaveLength(4);
    expect(ids([classes], { containerClasses: { toString: 'x' } })).toHaveLength(4);
  });

  it('an empty containerClasses is not a filter: without a query it answers nothing', () => {
    const l = lib([{ id: 'any', name: 'Any' }]);
    expect(ids([l], { containerClasses: {} })).toEqual([]);
    expect(ids([l], { containerClasses: {}, layer: 'main' })).toEqual(['lib/any']);
  });
});

describe('a match', () => {
  const l = lib(
    [
      {
        id: 'action',
        name: 'Action',
        description: 'does a thing',
        accessibility: { role: 'button' },
        doc: 'd.md',
        appliesIn: { size: ['compact'] },
        usage: {
          when: 'The main thing a person does.',
          whenNot: 'Never to navigate.',
          related: ['link'],
        },
        fields: [
          { key: 'caption', type: 'string', required: true },
          { key: 'tone', type: 'enum', options: ['solid', 'outline', 'quiet'] },
          { key: 'size', type: 'enum', options: ['small', 'large'] },
        ],
        slots: [{ id: 'leading' }],
        examples: [{ name: 'Basic', values: { caption: 'Go' } }],
      },
      { id: 'link', name: 'Link' },
    ],
    {
      containerClasses: [
        { id: 'size', name: 'Size', classes: [{ id: 'compact', name: 'Compact' }] },
      ],
    },
  );

  it('carries every key of the decision', () => {
    const [match] = searchComponents([l], { query: 'action' }).matches;
    expect(match).toEqual({
      type: 'lib/action',
      name: 'Action',
      layer: 'main',
      score: 6,
      why: [{ words: 'action', in: 'name', weight: 6 }],
      role: { id: 'button', source: 'declared' },
      emphasis: {
        field: 'tone',
        high: ['solid'],
        medium: ['outline'],
        low: ['quiet'],
        source: 'inferred',
      },
      when: 'The main thing a person does.',
      whenNot: 'Never to navigate.',
      related: ['link'],
      appliesIn: { size: ['compact'] },
      slots: ['leading'],
      required: ['caption'],
      examples: 1,
      hasDoc: true,
    });
  });

  it('has no key for what the type lacks', () => {
    const [match] = searchComponents([l], { query: 'link' }).matches;
    expect(match).toEqual({
      type: 'lib/link',
      name: 'Link',
      layer: 'main',
      score: 6,
      why: [{ words: 'link', in: 'name', weight: 6 }],
      role: { id: 'link', source: 'inferred' },
      slots: [],
      required: [],
      examples: 0,
      hasDoc: false,
    });
  });

  it('values: the first option of the emphasis level the question asked for', () => {
    const asked = (query: string) =>
      searchComponents([l], { query }).matches.find((m) => m.type === 'lib/action')
        ?.values;
    expect(asked('main action')).toEqual({ tone: 'solid' });
    expect(asked('secondary action')).toEqual({ tone: 'outline' });
    expect(asked('subtle action')).toEqual({ tone: 'quiet' });
  });

  it('values: the first option of the emphasis level of the filter', () => {
    expect(searchComponents([l], { emphasis: 'low' }).matches[0]!.values).toEqual({
      tone: 'quiet',
    });
  });

  it('values: the field and the option a unit names, the emphasis first', () => {
    const values = (query: string) =>
      searchComponents([l], { query }).matches.find((m) => m.type === 'lib/action')
        ?.values;
    expect(values('large action')).toEqual({ size: 'large' });
    expect(values('main large action')).toEqual({ tone: 'solid', size: 'large' });
    // `outline` is both the emphasis level medium and an option of the same field: one key.
    expect(values('outline action')).toEqual({ tone: 'outline' });
  });

  it('values: a field named like an Object.prototype key is an own key of the answer', () => {
    const named = lib([
      {
        id: 'odd',
        name: 'Odd',
        fields: [
          { key: 'constructor', type: 'enum', options: ['gizmo', 'widget'] },
          { key: 'toString', type: 'enum', options: ['sprocket'] },
        ],
      },
    ]);
    const [match] = searchComponents([named], { query: 'gizmo sprocket' }).matches;
    expect(Object.keys(match!.values!)).toEqual(['constructor', 'toString']);
    expect(Object.entries(match!.values!)).toEqual([
      ['constructor', 'gizmo'],
      ['toString', 'sprocket'],
    ]);
  });

  it('values: no key when nothing in the question names an option', () => {
    const [match] = searchComponents([l], { query: 'action' }).matches;
    expect(match).not.toHaveProperty('values');
  });
});

describe('unmatched', () => {
  const layers = [
    {
      id: 'one',
      name: 'One',
      color: '#336699',
      annotationTypes: [
        { id: 'alpha', name: 'Alpha', component: 'c.json', fields: [] },
        { id: 'plain', name: 'Plain', component: 'c.json', fields: [] },
      ],
    },
    {
      id: 'two',
      name: 'Two',
      color: '#993366',
      annotationTypes: [
        {
          id: 'beta',
          name: 'Beta',
          component: 'c.json',
          fields: [],
          description: 'a lantern',
        },
      ],
    },
  ];
  const l: SearchLibrary = { spec: makeSpec([], {}, layers) };

  it('reads the library, not what the filters kept: a unit that matches a type left out by a filter is matched', () => {
    const result = searchComponents([l], { query: 'alpha lantern', layer: 'one' });
    expect(result.matches.map((m) => m.type)).toEqual(['lib/alpha']);
    expect(result.unmatched).toEqual([]);
  });

  it('still lists a unit that matches no type of the library', () => {
    const result = searchComponents([l], { query: 'alpha zzzqqq', layer: 'two' });
    expect(result.unmatched).toEqual(['zzzqqq']);
    expect(result.matches).toEqual([]);
  });
});

describe('a query of stop words only (decision 14 of #3588: not an argument error)', () => {
  const l = lib([{ id: 'card', name: 'Card' }]);

  it('answers no match with the hint, and no units', () => {
    const result = searchComponents([l], { query: 'the of how is' });
    expect(result.interpreted).toEqual([]);
    expect(result.unmatched).toEqual([]);
    expect(result.matches).toEqual([]);
    expect(result.hint).toBe(NO_MATCH_HINT);
  });

  it('with a filter answers the filter, with no hint', () => {
    const result = searchComponents([l], { query: 'the of how is', kind: 'card' });
    expect(result.matches.map((m) => m.type)).toEqual(['lib/card']);
    expect(result.hint).toBeUndefined();
  });
});

describe('the answer', () => {
  it('interprets the question in units, with what each read', () => {
    const l = lib([{ id: 'action', name: 'Action' }]);
    const result = searchComponents([l], { query: 'the main action of the zebra' });
    expect(result.interpreted).toEqual([
      { words: 'main', reads: [{ kind: 'emphasis', id: 'high' }] },
      { words: 'action', reads: [{ kind: 'role', id: 'button' }] },
      { words: 'zebra' },
    ]);
    expect(result.unmatched).toEqual(['main', 'zebra']);
  });

  it('with no match gives the hint', () => {
    const l = lib([{ id: 'action', name: 'Action' }]);
    const result = searchComponents([l], { query: 'zebra' });
    expect(result.matches).toEqual([]);
    expect(result.more).toBe(0);
    expect(result.hint).toBe(NO_MATCH_HINT);
  });

  it('gives the coverage of the usage per library, with the hint when a type lacks it', () => {
    const declared = { when: 'For things.' };
    const l = lib([
      { id: 'a', name: 'A', usage: declared },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
    ]);
    const full = {
      spec: makeSpec([{ id: 'd', name: 'D', usage: declared }], {
        id: 'full',
        name: 'Full',
      }),
    };
    expect(searchComponents([l, full], { query: 'a' }).libraries).toEqual([
      {
        spec: 'lib',
        name: 'Lib',
        components: 3,
        usage: { declared: 1, of: 3, missing: ['b', 'c'] },
        hint: NO_USAGE_HINT,
      },
      {
        spec: 'full',
        name: 'Full',
        components: 1,
        usage: { declared: 1, of: 1, missing: [] },
      },
    ]);
  });

  it('lists at most 20 types without usage', () => {
    const many = lib(Array.from({ length: 25 }, (_, i) => ({ id: `t${i}`, name: 'T' })));
    const [coverage] = searchComponents([many], { query: 't' }).libraries;
    expect(coverage!.usage.of).toBe(25);
    expect(coverage!.usage.missing).toHaveLength(20);
  });

  it('only searches the types that have a component', () => {
    const l: SearchLibrary = {
      spec: makeSpec([
        { id: 'drawn', name: 'Shape' },
        { id: 'plain', name: 'Shape', component: undefined },
      ]),
    };
    expect(ids([l], { query: 'shape' })).toEqual(['lib/drawn']);
    expect(searchComponents([l], { query: 'shape' }).libraries[0]!.components).toBe(1);
  });
});
