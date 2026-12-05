import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NO_MATCH_HINT,
  NO_USAGE_HINT,
  parseSpec,
  searchComponents,
  type SearchLibrary,
  type SearchResult,
} from '../../../src/model';
import {
  SCREEN_LIBRARIES,
  loadScreenLibrary,
  readSpecJson,
  type ScreenLibrary,
} from '../../support/screenLibraries';

// The search on the two shared libraries of #3584 (stage #3588, FC3, decision 22). `ui` is rich (declares
// `usage`, descriptions, documents, examples and accessibility); `blocks` is bare (only its types). The
// whole ordered answer of each question is pinned, and the answers satisfy the table of the phase: no term
// or special case is made for a library or for a question.

/** A library as the tool reads it: the components, and the package documents of the types. */
function searchLibrary(lib: ScreenLibrary): SearchLibrary {
  const loaded = loadScreenLibrary(lib);
  const documents = new Map<string, string>();
  for (const layer of loaded.spec.layers) {
    for (const type of layer.annotationTypes) {
      if (typeof type.doc === 'string') {
        documents.set(type.id, readFileSync(join(lib.dir, type.doc), 'utf8'));
      }
    }
  }
  return {
    spec: loaded.spec,
    components: loaded.catalog.get(lib.id)!.byType,
    ...(documents.size === 0 ? {} : { documents }),
  };
}

/** The library with every `usage`, `description`, `doc`, `examples` and `accessibility` removed in memory. */
function withoutMetadata(lib: ScreenLibrary): SearchLibrary {
  const json = readSpecJson(lib) as {
    layers: { annotationTypes: Record<string, unknown>[] }[];
  };
  for (const layer of json.layers) {
    for (const type of layer.annotationTypes) {
      for (const key of ['usage', 'description', 'doc', 'examples', 'accessibility']) {
        delete type[key];
      }
    }
  }
  const parsed = parseSpec(json);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return {
    spec: parsed.spec,
    components: loadScreenLibrary(lib).catalog.get(lib.id)!.byType,
  };
}

const QUESTIONS = [
  'the main action of the screen',
  'secondary action',
  'a field to type an email',
  'a list item with two lines',
  'a toggle for a setting',
  'loading indicator',
  'separator between rows',
  'tag',
  'a row with an avatar and two lines',
] as const;
type Question = (typeof QUESTIONS)[number];

/** `<type> <score>` and the `values` when there are some; every match of the answer, in order. */
interface Answer {
  matches: string[];
  unmatched: string[];
}

const ANSWERS: Record<string, Record<Question, Answer>> = {
  ui: {
    'the main action of the screen': {
      matches: [
        'floating-action 14',
        'list-item 9',
        'button 9 {"variant":"primary"}',
        'icon-button 9',
        'app-bar 8',
        'nav-bar 8',
        'empty-state 7',
        'screen 6',
        'banner 4',
        'skeleton 4',
        'search-field 4',
      ],
      unmatched: [],
    },
    'secondary action': {
      matches: [
        'button 9 {"variant":"secondary"}',
        'list-item 7',
        'floating-action 6',
        'icon-button 5',
        'empty-state 4',
        'app-bar 4',
        'link 4',
      ],
      unmatched: [],
    },
    'a field to type an email': {
      matches: [
        'text-field 13',
        'search-field 8',
        'section 6',
        'screen 4',
        'column 4',
        'row 4',
        'card 4',
        'list 4',
        'divider 4',
        'text 4',
        'icon 4',
        'image 4',
        'avatar 4',
        'list-item 4',
        'banner 4',
        'progress 4',
        'skeleton 4',
        'empty-state 4',
        'app-bar 4',
        'nav-bar 4',
      ],
      unmatched: [],
    },
    'a list item with two lines': {
      matches: [
        'list-item 9',
        'divider 7',
        'row 4',
        'text-field 4',
        'skeleton 3',
        'avatar 2',
        'chip 2',
      ],
      unmatched: [],
    },
    'a toggle for a setting': {
      matches: [
        'switch 9',
        'section 4',
        'list 4',
        'list-item 4',
        'icon 3 {"name":"settings"}',
        'icon-button 3 {"icon":"settings"}',
        'floating-action 3 {"icon":"settings"}',
      ],
      unmatched: [],
    },
    'loading indicator': {
      matches: ['progress 5'],
      unmatched: [],
    },
    'separator between rows': {
      matches: [
        'divider 9',
        'row 6',
        'list-item 5',
        'section 4',
        'list 4',
        'avatar 4',
        'skeleton 4',
        'chip 4',
        'nav-bar 2',
      ],
      unmatched: [],
    },
    tag: {
      matches: ['chip 5'],
      unmatched: [],
    },
    'a row with an avatar and two lines': {
      matches: [
        'avatar 12',
        'divider 11',
        'row 10',
        'list-item 8',
        'skeleton 7',
        'chip 6',
        'image 5',
        'section 4',
        'list 4',
        'text-field 4',
        'nav-bar 2',
      ],
      unmatched: [],
    },
  },
  'ui-bare': {
    'the main action of the screen': {
      matches: [
        'button 9 {"variant":"primary"}',
        'floating-action 8',
        'icon-button 7',
        'screen 6',
        'app-bar 5',
        'empty-state 3',
      ],
      unmatched: [],
    },
    'secondary action': {
      matches: [
        'button 9 {"variant":"secondary"}',
        'floating-action 6',
        'icon-button 5',
        'empty-state 3',
        'app-bar 3',
        'list-item 2',
      ],
      unmatched: [],
    },
    'a field to type an email': {
      matches: ['text-field 6', 'search-field 6'],
      unmatched: ['type', 'email'],
    },
    'a list item with two lines': {
      matches: ['list-item 8', 'skeleton 3', 'avatar 2', 'text-field 2', 'chip 2'],
      unmatched: [],
    },
    'a toggle for a setting': {
      matches: [
        'switch 7',
        'icon 3 {"name":"settings"}',
        'icon-button 3 {"icon":"settings"}',
        'floating-action 3 {"icon":"settings"}',
      ],
      unmatched: [],
    },
    'loading indicator': {
      matches: ['progress 5'],
      unmatched: [],
    },
    'separator between rows': {
      matches: ['row 6', 'divider 5', 'list-item 2', 'nav-bar 2'],
      unmatched: [],
    },
    tag: {
      matches: ['chip 5'],
      unmatched: [],
    },
    'a row with an avatar and two lines': {
      matches: [
        'avatar 8',
        'row 6',
        'image 5',
        'list-item 4',
        'skeleton 3',
        'nav-bar 2',
        'text-field 2',
        'chip 2',
      ],
      unmatched: [],
    },
  },
  blocks: {
    'the main action of the screen': {
      matches: ['action 10 {"tone":"solid"}', 'entry 3'],
      unmatched: ['screen'],
    },
    'secondary action': {
      matches: ['action 10 {"tone":"outline"}'],
      unmatched: [],
    },
    'a field to type an email': {
      matches: ['input 5'],
      unmatched: ['type', 'email'],
    },
    'a list item with two lines': {
      matches: ['entry 5'],
      unmatched: ['two', 'line'],
    },
    'a toggle for a setting': {
      matches: ['toggle 6'],
      unmatched: ['setting'],
    },
    'loading indicator': {
      matches: ['loader 5'],
      unmatched: [],
    },
    'separator between rows': {
      matches: ['rule 5'],
      unmatched: ['row'],
    },
    tag: {
      matches: ['tag 6'],
      unmatched: [],
    },
    'a row with an avatar and two lines': {
      matches: [],
      unmatched: ['row', 'avatar', 'two', 'line'],
    },
  },
};

const search = (library: SearchLibrary, query: string): SearchResult =>
  searchComponents([library], { query, limit: 20 });

function lineOf(m: SearchResult['matches'][number]): string {
  const id = m.type.split('/')[1]!;
  return `${id} ${m.score}${m.values === undefined ? '' : ` ${JSON.stringify(m.values)}`}`;
}

const byId = (id: string) => SCREEN_LIBRARIES.find((l) => l.id === id)!;
const typeOf = (r: SearchResult, index: number) => r.matches[index]?.type.split('/')[1];

describe.each(SCREEN_LIBRARIES)('the search on $id', (lib) => {
  const library = searchLibrary(lib);

  it('never throws, and the whole ordered answer of each question is pinned', () => {
    for (const question of QUESTIONS) {
      const result = search(library, question);
      expect({
        matches: result.matches.map(lineOf),
        unmatched: result.unmatched,
      }).toEqual(ANSWERS[lib.id]![question]);
    }
  });

  it('gives the same answer every time', () => {
    for (const question of QUESTIONS) {
      expect(search(library, question)).toEqual(search(library, question));
    }
  });

  it('gives the coverage of the usage and the hint', () => {
    const [coverage] = search(library, 'tag').libraries;
    expect(coverage!.spec).toBe(lib.id);
    if (lib.nature === 'bare') {
      expect(coverage!.usage).toMatchObject({ declared: 0, of: 14 });
      expect(coverage!.usage.missing).toHaveLength(14);
      expect(coverage!.hint).toBe(NO_USAGE_HINT);
    } else {
      expect(coverage!.usage).toEqual({ declared: 27, of: 27, missing: [] });
      expect(coverage).not.toHaveProperty('hint');
    }
  });
});

describe('the table of the phase', () => {
  const answer = (id: string, question: Question) =>
    search(searchLibrary(byId(id)), question);

  it('blocks (nothing but types): the first match of each question', () => {
    const first = (q: Question) => answer('blocks', q).matches[0];
    expect(first('the main action of the screen')).toMatchObject({
      type: 'blocks/action',
      values: { tone: 'solid' },
    });
    expect(first('secondary action')).toMatchObject({
      type: 'blocks/action',
      values: { tone: 'outline' },
    });
    expect(first('a field to type an email')?.type).toBe('blocks/input');
    expect(first('a list item with two lines')?.type).toBe('blocks/entry');
    expect(first('a toggle for a setting')?.type).toBe('blocks/toggle');
    expect(first('loading indicator')?.type).toBe('blocks/loader');
    expect(first('separator between rows')?.type).toBe('blocks/rule');
    expect(first('tag')?.type).toBe('blocks/tag');
  });

  it('blocks: a question with nothing the library has gives no match, the words and the hint', () => {
    const result = answer('blocks', 'a row with an avatar and two lines');
    expect(result.matches).toEqual([]);
    expect(result.unmatched).toEqual(['row', 'avatar', 'two', 'line']);
    expect(result.hint).toBe(NO_MATCH_HINT);
  });

  it('blocks: every role, kind and emphasis is inferred', () => {
    for (const m of answer('blocks', 'the main action of the screen').matches) {
      for (const part of [m.role, m.kind, m.emphasis]) {
        if (part !== undefined) expect(part.source).toBe('inferred');
      }
    }
  });

  it('ui (with usage): the type of each question', () => {
    const among = (q: Question, n: number) =>
      answer('ui', q)
        .matches.slice(0, n)
        .map((m) => m.type.split('/')[1]);
    expect(among('the main action of the screen', 3)).toEqual(
      expect.arrayContaining(['floating-action', 'button']),
    );
    const main = answer('ui', 'the main action of the screen').matches;
    expect(main.find((m) => m.type === 'ui/button')?.values).toEqual({
      variant: 'primary',
    });
    expect(typeOf(answer('ui', 'secondary action'), 0)).toBe('button');
    expect(answer('ui', 'secondary action').matches[0]!.values).toEqual({
      variant: 'secondary',
    });
    expect(among('a field to type an email', 3)).toContain('text-field');
    expect(typeOf(answer('ui', 'a list item with two lines'), 0)).toBe('list-item');
    expect(typeOf(answer('ui', 'a toggle for a setting'), 0)).toBe('switch');
    expect(typeOf(answer('ui', 'loading indicator'), 0)).toBe('progress');
    expect(among('separator between rows', 3)).toContain('divider');
    expect(typeOf(answer('ui', 'tag'), 0)).toBe('chip');
  });

  it('ui: the declared usage shows in when, whenNot, related and the emphasis source', () => {
    const button = answer('ui', 'the main action of the screen').matches.find(
      (m) => m.type === 'ui/button',
    )!;
    expect(button.when).toBeTypeOf('string');
    expect(button.whenNot).toBeTypeOf('string');
    expect(button.related).toContain('floating-action');
    expect(button.emphasis).toMatchObject({ field: 'variant', source: 'declared' });
    expect(button.role).toEqual({ id: 'button', source: 'declared' });
  });

  it('ui: "a row with an avatar and two lines" finds list-item through its alias row', () => {
    const result = answer('ui', 'a row with an avatar and two lines');
    const item = result.matches.find((m) => m.type === 'ui/list-item')!;
    expect(item.why.some((w) => w.words === 'row' && w.in === 'alias')).toBe(true);
    expect(result.matches.findIndex((m) => m.type === 'ui/list-item')).toBe(
      ANSWERS.ui!['a row with an avatar and two lines'].matches.findIndex((l) =>
        l.startsWith('list-item '),
      ),
    );
  });
});

describe('ui without its metadata', () => {
  const library = withoutMetadata(byId('ui'));
  const answer = (q: Question) => search(library, q);

  it('the whole ordered answer of each question is pinned', () => {
    for (const question of QUESTIONS) {
      const result = answer(question);
      expect({
        matches: result.matches.map(lineOf),
        unmatched: result.unmatched,
      }).toEqual(ANSWERS['ui-bare']![question]);
    }
  });

  it('the first match of the main action is button with the primary variant, inferred', () => {
    const [first] = answer('the main action of the screen').matches;
    expect(first).toMatchObject({ type: 'ui/button', values: { variant: 'primary' } });
    expect(first!.role).toEqual({ id: 'button', source: 'inferred' });
    expect(first!.emphasis).toMatchObject({ field: 'variant', source: 'inferred' });
  });

  it('the type of the ui column is among the first five of each question but the last', () => {
    const expected: [Question, string][] = [
      ['the main action of the screen', 'button'],
      ['secondary action', 'button'],
      ['a field to type an email', 'text-field'],
      ['a list item with two lines', 'list-item'],
      ['a toggle for a setting', 'switch'],
      ['loading indicator', 'progress'],
      ['separator between rows', 'divider'],
      ['tag', 'chip'],
    ];
    for (const [question, id] of expected) {
      const first5 = answer(question)
        .matches.slice(0, 5)
        .map((m) => m.type.split('/')[1]);
      expect(first5, question).toContain(id);
    }
  });

  it('declares nothing: the coverage says 0 of 27 with the hint', () => {
    const [coverage] = answer('tag').libraries;
    expect(coverage!.usage).toMatchObject({ declared: 0, of: 27 });
    expect(coverage!.hint).toBe(NO_USAGE_HINT);
  });
});
