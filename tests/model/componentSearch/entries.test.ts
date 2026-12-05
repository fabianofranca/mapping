import { describe, expect, it } from 'vitest';
import {
  libraryEntries,
  searchComponents,
  textMatches,
  type SearchLibrary,
} from '../../../src/model';
import { makeSpec } from './support';

// What is read of a type, and its weight (stage #3588, FC3, decision 11): one test per row of the table.

/** The first match of one word on a one-type library, as `{ in, weight }`. */
function why(
  type: Record<string, unknown>,
  query: string,
  documents?: ReadonlyMap<string, string>,
) {
  const library: SearchLibrary = {
    spec: makeSpec([{ id: 'thing', name: 'Thing', ...type }]),
    ...(documents === undefined ? {} : { documents }),
  };
  const result = searchComponents([library], { query });
  return result.matches[0]?.why.map((w) => ({ in: w.in, weight: w.weight })) ?? [];
}

describe('textMatches', () => {
  it('matches consecutive words, or the joined words as one word', () => {
    expect(textMatches(['list', 'item'], ['a', 'list', 'item', 'row'])).toBe(true);
    expect(textMatches(['list', 'row'], ['a', 'list', 'item', 'row'])).toBe(false);
    expect(textMatches(['text', 'field'], ['textfield'])).toBe(true);
    expect(textMatches(['field'], ['text', 'field'])).toBe(true);
    expect(textMatches(['fiel'], ['field'])).toBe(false);
  });
});

describe('the weights of what is read', () => {
  it('6: the name or the id', () => {
    expect(why({}, 'thing')).toEqual([{ in: 'name', weight: 6 }]);
    expect(why({ id: 'sticker-pack', name: 'Pack' }, 'sticker')).toEqual([
      { in: 'name', weight: 6 },
    ]);
    expect(why({ id: 'x', name: 'Sticker Pack' }, 'pack')).toEqual([
      { in: 'name', weight: 6 },
    ]);
  });

  it('5: an alias', () => {
    expect(why({ usage: { aliases: ['badge holder'] } }, 'holder')).toEqual([
      { in: 'alias', weight: 5 },
    ]);
  });

  it('5: the role of the profile, declared or inferred', () => {
    expect(
      why({ id: 'x', name: 'X', accessibility: { role: 'switch' } }, 'toggle'),
    ).toEqual([{ in: 'role', weight: 5 }]);
    expect(why({ id: 'toggle', name: 'Zzz' }, 'switch')).toEqual([
      { in: 'role', weight: 5 },
    ]);
  });

  it('5: the component kind of the profile', () => {
    expect(why({ id: 'zzz', name: 'Hairline Rule' }, 'divider')).toEqual([
      { in: 'kind', weight: 5 },
    ]);
  });

  it('4: usage.when', () => {
    expect(
      why({ usage: { when: 'Shows the moment a person arrived.' } }, 'moment'),
    ).toEqual([{ in: 'when', weight: 4 }]);
  });

  it('4: the emphasis level of the profile, by level or by field option', () => {
    expect(why({ usage: { emphasis: 'high' } }, 'main')).toEqual([
      { in: 'emphasis', weight: 4 },
    ]);
    expect(
      why(
        {
          fields: [{ key: 'variant', type: 'enum', options: ['primary', 'ghost'] }],
        },
        'main',
      ),
    ).toEqual([{ in: 'emphasis', weight: 4 }]);
    // A level that the type does not have does not match.
    expect(why({ usage: { emphasis: 'high' } }, 'quiet')).toEqual([]);
  });

  it('3: the description', () => {
    expect(why({ description: 'Draws a ribbon for the winner' }, 'ribbon')).toEqual([
      { in: 'description', weight: 3 },
    ]);
  });

  it('3: the key or the label of a top-level field', () => {
    expect(why({ fields: [{ key: 'caption', type: 'string' }] }, 'caption')).toEqual([
      { in: 'field', weight: 3 },
    ]);
    expect(
      why({ fields: [{ key: 'k1', label: 'Headline words', type: 'string' }] }, 'words'),
    ).toEqual([{ in: 'field', weight: 3 }]);
  });

  it('3: an option of a top-level enum field', () => {
    expect(
      why({ fields: [{ key: 'size', type: 'enum', options: ['tiny', 'huge'] }] }, 'huge'),
    ).toEqual([{ in: 'option', weight: 3 }]);
  });

  it('3: the id or the name of a slot', () => {
    expect(
      why({ slots: [{ id: 'trailing', name: 'Closing part' }] }, 'trailing'),
    ).toEqual([{ in: 'slot', weight: 3 }]);
    expect(why({ slots: [{ id: 'trailing', name: 'Closing part' }] }, 'closing')).toEqual(
      [{ in: 'slot', weight: 3 }],
    );
  });

  it('3: the id of a slot of the component file', () => {
    const library: SearchLibrary = {
      spec: makeSpec([{ id: 'thing', name: 'Thing' }]),
      components: new Map([
        [
          'thing',
          {
            formatVersion: 4,
            size: { width: 10, height: 10 },
            template: { type: 'slot', id: 'footer' },
          } as never,
        ],
      ]),
    };
    expect(searchComponents([library], { query: 'footer' }).matches[0]?.why).toEqual([
      { words: 'footer', in: 'slot', weight: 3 },
    ]);
  });

  it('2: the description of a field', () => {
    expect(
      why(
        {
          fields: [{ key: 'k', type: 'string', description: 'Words under the picture' }],
        },
        'picture',
      ),
    ).toEqual([{ in: 'fieldDescription', weight: 2 }]);
  });

  it('2: the headings and the first paragraph of the package document, never the rest', () => {
    const doc = [
      '# Thing',
      '',
      'First paragraph about a lantern.',
      '',
      '## Anatomy',
      '',
      'Second paragraph about a bucket.',
      '',
      '```',
      'a fenced marble',
      '```',
    ].join('\n');
    const documents = new Map([['thing', doc]]);
    const found = (q: string) => why({ doc: 'd.md' }, q, documents);
    expect(found('lantern')).toEqual([{ in: 'doc', weight: 2 }]);
    expect(found('anatomy')).toEqual([{ in: 'doc', weight: 2 }]);
    expect(found('bucket')).toEqual([]);
    expect(found('marble')).toEqual([]);
  });

  it('2: the name, the description or a text value of an example', () => {
    const t = (example: Record<string, unknown>) =>
      why(
        {
          fields: [{ key: 'caption', type: 'string' }],
          examples: [{ name: 'Sample', values: { caption: 'plain' }, ...example }],
        },
        'sunrise',
      );
    expect(t({ name: 'Sunrise view' })).toEqual([{ in: 'example', weight: 2 }]);
    expect(t({ description: 'a sunrise over a lake' })).toEqual([
      { in: 'example', weight: 2 },
    ]);
    expect(t({ values: { caption: 'Sunrise' } })).toEqual([{ in: 'example', weight: 2 }]);
  });

  it('never reads usage.whenNot', () => {
    expect(why({ usage: { whenNot: 'Never for a pigeon.' } }, 'pigeon')).toEqual([]);
  });

  it('takes the highest weight that matches, once per unit', () => {
    // `thing` is the name (6) and the description (3): the unit counts 6.
    expect(why({ description: 'A thing that is a thing' }, 'thing')).toEqual([
      { in: 'name', weight: 6 },
    ]);
  });
});

describe('the entries of a library', () => {
  it('are built once per parsed specialization and document set', () => {
    const library: SearchLibrary = { spec: makeSpec([{ id: 'a', name: 'A' }]) };
    const first = libraryEntries(library);
    searchComponents([library], { query: 'a' });
    searchComponents([library], { query: 'b' });
    expect(libraryEntries(library)).toBe(first);
    // Another document set builds them again.
    const other = libraryEntries({ ...library, documents: new Map() });
    expect(other).not.toBe(first);
  });
});

describe('the columns of a table field (decisions 10 and 11)', () => {
  const table = {
    fields: [
      {
        key: 'lines',
        type: 'table',
        columns: [
          { key: 'sku', type: 'string', label: 'Article code' },
          { key: 'unit', type: 'enum', options: ['kilogram', 'litre'] },
        ],
      },
    ],
  };

  it('reads a column key, a column label and an option of a column, below the field itself', () => {
    expect(why(table, 'sku')).toEqual([{ in: 'column', weight: 2 }]);
    // Two units of the label, one `why` each.
    expect(why(table, 'article code')).toEqual([
      { in: 'column', weight: 2 },
      { in: 'column', weight: 2 },
    ]);
    expect(why(table, 'kilogram')).toEqual([{ in: 'column', weight: 2 }]);
  });

  it('the field of the table itself keeps its own weight, above the columns', () => {
    expect(why(table, 'lines')).toEqual([{ in: 'field', weight: 3 }]);
  });

  it('a column does not become an option of the question values', () => {
    const [match] = searchComponents(
      [{ spec: makeSpec([{ id: 'thing', name: 'Thing', ...table }]) }],
      { query: 'kilogram' },
    ).matches;
    expect(match).not.toHaveProperty('values');
  });
});
