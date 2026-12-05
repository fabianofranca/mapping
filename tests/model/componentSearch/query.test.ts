import { describe, expect, it } from 'vitest';
import {
  MAX_QUERY_CHARS,
  MAX_QUERY_UNITS,
  STOP_WORDS,
  questionUnits,
} from '../../../src/model';

// The question in units (stage #3588, FC3, decision 10).

const shape = (query: string) =>
  questionUnits(query).map((unit) => ({
    words: unit.text,
    reads: unit.reads.map((r) => `${r.kind}:${r.id}`),
  }));

describe('questionUnits', () => {
  it('drops every stop word, "does" included (the plural form nameWords gives is "doe")', () => {
    expect(shape('does this action')).toEqual([
      { words: 'thi', reads: [] },
      { words: 'action', reads: ['role:button'] },
    ]);
    expect(shape('does')).toEqual([]);
    expect(questionUnits(STOP_WORDS.join(' '))).toEqual([]);
  });

  it('a word repeated in the question is one unit', () => {
    expect(shape('action action screen action')).toEqual([
      { words: 'action', reads: ['role:button'] },
      { words: 'screen', reads: ['component:screen'] },
    ]);
    expect(shape('call to action, call to action')).toEqual([
      { words: 'call to action', reads: ['role:button'] },
    ]);
  });

  it('reads "the main action of the screen" as main, action and screen', () => {
    expect(shape('the main action of the screen')).toEqual([
      { words: 'main', reads: ['emphasis:high'] },
      { words: 'action', reads: ['role:button'] },
      { words: 'screen', reads: ['component:screen'] },
    ]);
  });

  it('keeps a term of two or more words as one unit', () => {
    expect(shape('call to action')).toEqual([
      { words: 'call to action', reads: ['role:button'] },
    ]);
    expect(shape('loading indicator')).toEqual([
      { words: 'loading indicator', reads: ['role:progressbar'] },
    ]);
  });

  it('looks for the terms before it drops a stop word', () => {
    // `to` is a stop word, and it is inside the term.
    expect(questionUnits('a call to action to open').map((u) => u.text)).toEqual([
      'call to action',
      'open',
    ]);
  });

  it('reads the longest term first and uses a word once', () => {
    // `text field` is the role textbox; `text` and `field` do not come back as units of their own.
    expect(shape('text field')).toEqual([
      { words: 'text field', reads: ['role:textbox'] },
    ]);
    // `list item` is one unit; `item` alone is no unit.
    expect(shape('a list item with two lines')).toEqual([
      { words: 'list item', reads: ['component:list-item'] },
      { words: 'two', reads: [] },
      { words: 'line', reads: [] },
    ]);
  });

  it('gives one unit the reads of every kind that has the word as a term', () => {
    // `cta` is a button term and an emphasis term; `link` a role and an emphasis.
    expect(shape('cta')).toEqual([
      { words: 'cta', reads: ['role:button', 'emphasis:high'] },
    ]);
    expect(shape('link')).toEqual([
      { words: 'link', reads: ['role:link', 'emphasis:low'] },
    ]);
  });

  it('reads a word of the question in the singular, folded', () => {
    expect(shape('Toggles')).toEqual([{ words: 'toggle', reads: ['role:switch'] }]);
    expect(shape('S\u00e9parateur')).toEqual([{ words: 'separateur', reads: [] }]);
  });

  it('reads a camelCase word as its words', () => {
    expect(shape('floatingAction')).toEqual([
      { words: 'floating action', reads: ['role:button'] },
    ]);
  });

  it('drops the stop words and a question with nothing else has no units', () => {
    expect(questionUnits('what is the')).toEqual([]);
    expect(questionUnits('')).toEqual([]);
  });

  it('exports the limits of the decision', () => {
    expect(MAX_QUERY_CHARS).toBe(200);
    expect(MAX_QUERY_UNITS).toBe(24);
  });
});
