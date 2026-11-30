// `completion` on a `string` field and column (`formatVersion` 28, stage #3166, CP2): the shape, every
// error at its path, the version gate, the `$tokens` expansion, the written form, the resolver
// (`completionContext`) and that `diffSpecs` sees nothing.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseSpec, type Spec } from '../../src/model/spec';
import { serializeSpec } from '../../src/model/serialization';
import {
  completionContext,
  COMPLETION_VERSION,
  type SpecCompletion,
} from '../../src/model/specCompletion';
import { diffSpecs } from '../../src/model/specVersions';
import { specWarnings } from '../../src/model/specWarnings';
import { SPEC_FORMAT_VERSION, SPEC_FORMAT_VERSIONS } from '../../src/model';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

const FIELD = 'layers[0].annotationTypes[0].fields[0]';
const COLUMN = 'layers[0].annotationTypes[0].fields[1].columns[0]';

/** The three rules of decision 2 (the `markup` field of the CP5 fixture). */
const RULES: Json = {
  rules: [
    { after: '\\sclass="(?:[^"]*\\s)?(\\w*)', items: [{ $tokens: 'css' }] },
    {
      after: '<(?<tag>\\w+)[^>]*\\s(\\w*)',
      itemsBy: 'tag',
      items: { a: ['href', 'target'], '*': ['class', 'id'] },
      insert: '$item="$0"',
    },
    { after: '<(\\w*)', items: ['div', 'a', 'span', 'p'], insert: '$item>$0</$item>' },
  ],
};

const TOKENS = {
  axes: { theme: ['light', 'dark'] },
  values: {
    one: { $value: 'btn', $group: 'css' },
    two: { $value: 'card', $group: 'css' },
    old: {
      $value: 'legacy',
      $group: 'css',
      $notices: [{ kind: 'deprecated', message: 'x' }],
    },
  },
};

/** A specialization with one type: a `markup` string field and a table with a string column. */
function spec(
  formatVersion: number,
  completion: unknown = RULES,
  edit?: (s: Json) => void,
): Json {
  const result: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'completion',
    name: 'Completion',
    version: 1,
    tokens: TOKENS,
    layers: [
      {
        id: 'ui',
        name: 'UI',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'field',
            name: 'Field',
            fields: [
              { key: 'markup', type: 'string', completion },
              {
                key: 'rows',
                type: 'table',
                columns: [{ key: 'cell', type: 'string', completion }],
              },
            ],
          },
        ],
      },
    ],
  };
  edit?.(result);
  return result;
}

const NEW = COMPLETION_VERSION;

function errorsOf(data: Json): string[] {
  const r = parseSpec(data);
  return r.ok ? [] : r.errors;
}

/** A spec whose field `markup` carries a single rule edited by `rule`. */
function withRule(rule: Json): Json {
  return spec(NEW, { rules: [rule] }, (s) => {
    s.layers[0].annotationTypes[0].fields.splice(1, 1);
  });
}

const RULE = '.fields[0].completion.rules[0]'.replace('.fields[0]', FIELD);
const GOOD: Json = { after: '<(\\w*)', items: ['div'] };

describe('the version', () => {
  it('is the current specialization version, in the accepted list', () => {
    expect(COMPLETION_VERSION).toBe(28);
    expect(SPEC_FORMAT_VERSION).toBe(NEW);
    expect(SPEC_FORMAT_VERSIONS.at(-1)).toBe(NEW);
  });
});

describe('a valid completion', () => {
  it('the three rules of decision 2 validate with no error or warning', () => {
    const r = parseSpec(spec(NEW));
    expect(r.ok).toBe(true);
    if (r.ok) expect(specWarnings(r.spec)).toEqual([]);
  });

  it('is valid on a string field and on a string column', () => {
    const r = parseSpec(spec(NEW));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const fields = r.spec.layers[0]?.annotationTypes[0]?.fields ?? [];
    expect(fields[0]).toMatchObject({ type: 'string' });
    const table = fields[1] as { columns: { completion?: SpecCompletion }[] };
    expect(table.columns[0]?.completion?.rules).toHaveLength(3);
  });

  it('the JSON schema accepts the same file (and the version 28)', () => {
    expect(jsonValidator.safeParse(spec(NEW)).success).toBe(true);
    const bad = spec(NEW, { rules: [{ after: '(a)', items: [] }, { extra: 1 }] });
    expect(jsonValidator.safeParse(bad).success).toBe(false);
  });
});

describe('the version gate and the type', () => {
  it('the previous version gives `only allowed with formatVersion 28` at …completion', () => {
    const errors = errorsOf(spec(NEW - 1));
    expect(errors).toContain(
      `${FIELD}.completion: only allowed with formatVersion ${NEW}`,
    );
    expect(errors).toContain(
      `${COLUMN}.completion: only allowed with formatVersion ${NEW}`,
    );
    // Only the gate: nothing about the rules inside.
    expect(errors.filter((e) => e.includes('.rules'))).toEqual([]);
  });

  it('every earlier version refuses it', () => {
    for (const v of SPEC_FORMAT_VERSIONS.filter((x) => x < NEW && x >= 8)) {
      expect(errorsOf(spec(v)).join('\n')).toContain('only allowed with formatVersion');
    }
  });

  it('refuses another field type, at …completion', () => {
    const s = spec(NEW, RULES, (x) => {
      x.layers[0].annotationTypes[0].fields[0].type = 'number';
    });
    expect(errorsOf(s)).toContain(
      `${FIELD}.completion: only allowed in a string field or column`,
    );
  });

  it('refuses a column of another type', () => {
    const s = spec(NEW, RULES, (x) => {
      x.layers[0].annotationTypes[0].fields[1].columns[0].type = 'date';
    });
    expect(errorsOf(s)).toContain(
      `${COLUMN}.completion: only allowed in a string field or column`,
    );
  });
});

describe('the shape', () => {
  it('rules is required and a list', () => {
    expect(errorsOf(spec(NEW, {}))).toContain(`${FIELD}.completion.rules: required`);
    expect(errorsOf(spec(NEW, { rules: 3 })).join('\n')).toContain(
      `${FIELD}.completion.rules: must be a list of rules`,
    );
  });

  it('refuses another key beside rules, and in a rule', () => {
    expect(errorsOf(spec(NEW, { rules: [GOOD], more: 1 })).join('\n')).toContain(
      `${FIELD}.completion`,
    );
    expect(errorsOf(withRule({ ...GOOD, flags: 'i' })).join('\n')).toContain(RULE);
  });

  it('after and items are required', () => {
    expect(errorsOf(withRule({ items: ['a'] }))).toContain(`${RULE}.after: required`);
    expect(errorsOf(withRule({ after: '(a)' }))).toContain(`${RULE}.items: required`);
  });

  it('is not an empty list of rules, nor above 32', () => {
    expect(errorsOf(spec(NEW, { rules: [] }))).toContain(
      `${FIELD}.completion.rules: cannot be empty`,
    );
    const many = Array.from({ length: 33 }, () => GOOD);
    expect(errorsOf(spec(NEW, { rules: many }))).toContain(
      `${FIELD}.completion.rules: at most 32 rules`,
    );
    expect(errorsOf(spec(NEW, { rules: many.slice(0, 32) }))).toEqual([]);
  });
});

describe('after', () => {
  it('1 to 200 characters', () => {
    expect(errorsOf(withRule({ ...GOOD, after: '' }))).toContain(
      `${RULE}.after: cannot be empty`,
    );
    const long = `(a)${'b'.repeat(198)}`;
    expect(errorsOf(withRule({ ...GOOD, after: long }))).toContain(
      `${RULE}.after: at most 200 characters`,
    );
    expect(errorsOf(withRule({ ...GOOD, after: long.slice(0, 200) }))).toEqual([]);
  });

  it.each([
    ['(\\w)\\1', 'backreference'],
    ['(\\w)\\k<a>', 'backreference'],
    ['(?=a)(b)', 'lookahead'],
    ['(?!a)(b)', 'lookahead'],
    ['(?<=a)(b)', 'lookbehind'],
    ['(?<!a)(b)', 'lookbehind'],
  ])('refuses %s as not supported (%s)', (after, construct) => {
    expect(errorsOf(withRule({ ...GOOD, after }))).toContain(
      `${RULE}.after: not supported in a completion pattern: ${construct}`,
    );
  });

  it('refuses a syntax error and a repeat count above 100', () => {
    const syntax = errorsOf(withRule({ ...GOOD, after: '(a' }));
    expect(syntax.some((e) => e.startsWith(`${RULE}.after: invalid pattern: `))).toBe(
      true,
    );
    expect(errorsOf(withRule({ ...GOOD, after: '(a){101}' }))).toContain(
      `${RULE}.after: repeat count above 100`,
    );
  });

  it('needs a capture group for the typed text', () => {
    expect(errorsOf(withRule({ ...GOOD, after: '<\\w*' }))).toContain(
      `${RULE}.after: a rule needs a capture group for the typed text`,
    );
    expect(errorsOf(withRule({ ...GOOD, after: '<(?:\\w*)' }))).toContain(
      `${RULE}.after: a rule needs a capture group for the typed text`,
    );
    expect(errorsOf(withRule({ ...GOOD, after: '<(?<n>\\w*)' }))).toEqual([]);
  });
});

describe('items', () => {
  it('a list is not empty, unique, trimmed and without empty texts', () => {
    expect(errorsOf(withRule({ ...GOOD, items: [] }))).toContain(
      `${RULE}.items: cannot be empty`,
    );
    expect(errorsOf(withRule({ ...GOOD, items: ['a', 'a'] }))).toContain(
      `${RULE}.items: repeated suggestions`,
    );
    expect(errorsOf(withRule({ ...GOOD, items: [' a'] }))).toContain(
      `${RULE}.items: suggestions cannot have spaces at the start or the end`,
    );
    expect(errorsOf(withRule({ ...GOOD, items: [''] }))).toContain(
      `${RULE}.items: suggestions cannot be empty`,
    );
  });

  it('at most 200 texts', () => {
    const items = Array.from({ length: 201 }, (_, i) => `t${i}`);
    expect(errorsOf(withRule({ ...GOOD, items }))).toContain(
      `${RULE}.items: at most 200 suggestions`,
    );
  });

  it('items must be a list or an object of lists', () => {
    expect(errorsOf(withRule({ ...GOOD, items: 'a' })).join('\n')).toContain(
      `${RULE}.items: must be a list of texts or an object of lists`,
    );
  });

  it('a map needs itemsBy, and itemsBy needs a map', () => {
    expect(errorsOf(withRule({ after: '<(?<t>\\w*)', items: { a: ['x'] } }))).toContain(
      `${RULE}.items: an items map needs itemsBy`,
    );
    expect(errorsOf(withRule({ ...GOOD, itemsBy: 't' }))).toContain(
      `${RULE}.itemsBy: itemsBy needs an items map`,
    );
  });

  it('itemsBy is a named group of after', () => {
    const rule = { after: '<(?<t>\\w*)', items: { a: ['x'] } };
    expect(errorsOf(withRule({ ...rule, itemsBy: 'zzz' }))).toContain(
      `${RULE}.itemsBy: "zzz" is not a named group of after`,
    );
    expect(errorsOf(withRule({ ...rule, itemsBy: 't' }))).toEqual([]);
  });

  it('each list of a map follows the list rules, at its key', () => {
    const rule = { after: '<(?<t>\\w*)', itemsBy: 't', items: { a: [], b: ['x', 'x'] } };
    const errors = errorsOf(withRule(rule));
    expect(errors).toContain(`${RULE}.items.a: cannot be empty`);
    expect(errors).toContain(`${RULE}.items.b: repeated suggestions`);
  });
});

describe('insert', () => {
  it.each(['$item', '$item="$0"', '$$ $item', '<$item>$0</$item>', 'plain', '$0'])(
    'accepts %s',
    (insert) => {
      expect(errorsOf(withRule({ ...GOOD, insert }))).toEqual([]);
    },
  );

  it('refuses an unknown placeholder, also a `$` at the end', () => {
    expect(errorsOf(withRule({ ...GOOD, insert: '$x' }))).toContain(
      `${RULE}.insert: unknown placeholder: $x`,
    );
    expect(errorsOf(withRule({ ...GOOD, insert: 'a$' }))).toContain(
      `${RULE}.insert: unknown placeholder: $`,
    );
    expect(errorsOf(withRule({ ...GOOD, insert: '$1' }))).toContain(
      `${RULE}.insert: unknown placeholder: $1`,
    );
  });

  it('refuses `$item` followed by a word character as another placeholder', () => {
    expect(errorsOf(withRule({ ...GOOD, insert: '$items' }))).toContain(
      `${RULE}.insert: unknown placeholder: $items`,
    );
    expect(errorsOf(withRule({ ...GOOD, insert: '$item2' }))).toContain(
      `${RULE}.insert: unknown placeholder: $item2`,
    );
    expect(errorsOf(withRule({ ...GOOD, insert: '$item-$item.' }))).toEqual([]);
  });

  it('refuses $0 more than once and a line break', () => {
    expect(errorsOf(withRule({ ...GOOD, insert: '$0$0' }))).toContain(
      `${RULE}.insert: $0 more than once`,
    );
    expect(errorsOf(withRule({ ...GOOD, insert: 'a\nb' }))).toContain(
      `${RULE}.insert: insert cannot have a line break`,
    );
  });
});

describe('`$tokens` items', () => {
  it('are expanded in the parsed field, leaving out deprecated, with the written form kept', () => {
    const r = parseSpec(spec(NEW));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const fields = r.spec.layers[0]?.annotationTypes[0]?.fields ?? [];
    const field = fields[0] as {
      completion: SpecCompletion;
      completionSource: unknown;
    };
    expect(field.completion.rules[0]?.items).toEqual(['btn', 'card']);
    expect((field.completionSource as Json).rules[0].items).toEqual([{ $tokens: 'css' }]);
    const column = (fields[1] as { columns: Json[] }).columns[0];
    expect(column?.completion.rules[0].items).toEqual(['btn', 'card']);
    expect(column?.completionSource).toBeDefined();
  });

  it('a field without them has no completionSource', () => {
    const r = parseSpec(withRule(GOOD));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.spec.layers[0]?.annotationTypes[0]?.fields[0]).not.toHaveProperty(
        'completionSource',
      );
    }
  });

  it('expand inside a map, and an empty group is an error at the item', () => {
    const rule = {
      after: '<(?<t>\\w*)',
      itemsBy: 't',
      items: { a: [{ $tokens: 'css' }, 'x'], '*': [{ $tokens: 'nothing' }] },
    };
    const errors = errorsOf(withRule(rule));
    expect(errors).toContain(`${RULE}.items.*[0]: no token in group "nothing"`);
    expect(errors.filter((e) => e.includes('items.a'))).toEqual([]);
  });

  it('the file round trip writes them back as written', () => {
    const r = parseSpec(spec(NEW));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const written = JSON.parse(serializeSpec(r.spec as Spec)) as Json;
    const field = written.layers[0].annotationTypes[0].fields[0];
    expect(field.completion).toEqual(RULES);
    expect(field).not.toHaveProperty('completionSource');
    const column = written.layers[0].annotationTypes[0].fields[1].columns[0];
    expect(column.completion).toEqual(RULES);
    expect(column).not.toHaveProperty('completionSource');
    // And the written file parses back to the same specialization.
    expect(parseSpec(written).ok).toBe(true);
  });
});

describe('the version contract', () => {
  it('diffSpecs sees no difference when only completion changes', () => {
    const before = parseSpec(spec(NEW));
    const after = parseSpec(
      spec(NEW, { rules: [{ after: '(x)', items: ['y'], insert: '$item$0' }] }),
    );
    const none = parseSpec(spec(NEW, undefined));
    expect(before.ok && after.ok && none.ok).toBe(true);
    if (!before.ok || !after.ok || !none.ok) return;
    expect(diffSpecs(before.spec as Spec, after.spec as Spec)).toEqual(
      diffSpecs(before.spec as Spec, before.spec as Spec),
    );
    const removed = parseSpec(
      spec(NEW, RULES, (s) => {
        delete s.layers[0].annotationTypes[0].fields[0].completion;
      }),
    );
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(diffSpecs(before.spec as Spec, removed.spec as Spec)).toEqual(
      diffSpecs(before.spec as Spec, before.spec as Spec),
    );
  });
});

// ---- The resolver ------------------------------------------------------------------------------------------

/** The rules of decision 2 as the parsed field carries them (`$tokens` already expanded). */
const PARSED: SpecCompletion = {
  rules: [
    { after: '\\sclass="(?:[^"]*\\s)?(\\w*)', items: ['btn', 'card'] },
    {
      after: '<(?<tag>\\w+)[^>]*\\s(\\w*)',
      itemsBy: 'tag',
      items: { a: ['href', 'target'], '*': ['class', 'id'] },
      insert: '$item="$0"',
    },
    { after: '<(\\w*)', items: ['div', 'a', 'span', 'p'], insert: '$item>$0</$item>' },
  ],
};

/** No lone surrogate in `text`. */
const wellFormed = (text: string): boolean =>
  !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(text);

function at(text: string) {
  return completionContext(PARSED, text, text.length);
}

describe('completionContext', () => {
  it('`<d`: the tag rule, prefix d, from after the <', () => {
    expect(at('<d')).toEqual({
      prefixStart: 1,
      prefix: 'd',
      items: ['div', 'a', 'span', 'p'],
      insert: '$item>$0</$item>',
    });
  });

  it('`<`: an empty prefix right after the <', () => {
    expect(at('<')).toMatchObject({ prefixStart: 1, prefix: '' });
  });

  it('`<a `: the map, with a`s own list and then *', () => {
    expect(at('<a ')).toEqual({
      prefixStart: 3,
      prefix: '',
      items: ['href', 'target', 'class', 'id'],
      insert: '$item="$0"',
    });
  });

  it('`<span `: no key for span, only the * list', () => {
    expect(at('<span ')).toMatchObject({ items: ['class', 'id'], prefixStart: 6 });
  });

  it('`<a hr`: the prefix is the last group', () => {
    expect(at('<a hr')).toMatchObject({ prefix: 'hr', prefixStart: 3 });
  });

  it('`<span class="b`: the first rule that matches wins', () => {
    expect(at('<span class="b')).toEqual({
      prefixStart: 13,
      prefix: 'b',
      items: ['btn', 'card'],
      insert: '$item',
    });
  });

  it('the cursor, not the end of the text', () => {
    const text = '<d></d>';
    expect(completionContext(PARSED, text, 2)).toMatchObject({
      prefix: 'd',
      prefixStart: 1,
    });
  });

  it('nothing for `plain text`, nor with no rule', () => {
    expect(at('plain text')).toBeUndefined();
    expect(at('')).toBeUndefined();
    expect(completionContext({ rules: [] }, '<d', 2)).toBeUndefined();
  });

  it('a group that took no part gives an empty prefix at the cursor', () => {
    const c: SpecCompletion = { rules: [{ after: 'x(a)?', items: ['q'] }] };
    expect(completionContext(c, 'x', 1)).toEqual({
      prefixStart: 1,
      prefix: '',
      items: ['q'],
      insert: '$item',
    });
  });

  it('a map with no key and no `*` gives no items (the rule still matches)', () => {
    const c: SpecCompletion = {
      rules: [{ after: '<(?<t>\\w+) (\\w*)', itemsBy: 't', items: { a: ['x'] } }],
    };
    expect(completionContext(c, '<b ', 3)).toMatchObject({ items: [] });
    expect(completionContext(c, '<a ', 3)).toMatchObject({ items: ['x'] });
  });

  it('the key list then `*`, repeated texts dropped, and the key is exact (case counts)', () => {
    const c: SpecCompletion = {
      rules: [
        {
          after: '<(?<t>\\w+) (\\w*)',
          itemsBy: 't',
          items: { a: ['x', 'y'], '*': ['y', 'z'] },
        },
      ],
    };
    expect(completionContext(c, '<a ', 3)?.items).toEqual(['x', 'y', 'z']);
    expect(completionContext(c, '<A ', 3)?.items).toEqual(['y', 'z']);
  });

  it('a key that is an Object.prototype name is not a hit', () => {
    const c: SpecCompletion = {
      rules: [{ after: '<(?<t>\\w+) (\\w*)', itemsBy: 't', items: { '*': ['z'] } }],
    };
    expect(completionContext(c, '<constructor ', 13)?.items).toEqual(['z']);
    expect(completionContext(c, '<__proto__ ', 11)?.items).toEqual(['z']);
  });

  it('^ is the start of the field text, and never matches in a cut text', () => {
    const c: SpecCompletion = { rules: [{ after: '^(\\w*)', items: ['q'] }] };
    expect(completionContext(c, 'ab', 2)).toMatchObject({ prefix: 'ab', prefixStart: 0 });
    const long = `${' '.repeat(600)}ab`;
    expect(completionContext(c, long, long.length)).toBeUndefined();
  });

  it('a long word does not shrink the window of a pattern without \\b or \\B', () => {
    const c: SpecCompletion = { rules: [{ after: '\\s(\\w*)', items: ['q'] }] };
    const text = `${'a'.repeat(600)} `;
    expect(completionContext(c, text, text.length)).toMatchObject({ prefix: '' });
    const b: SpecCompletion = { rules: [{ after: '\\b(\\w*)', items: ['q'] }] };
    // Inside a word longer than the window the `\\b` cannot be trusted: no match, as in no rule.
    expect(completionContext(b, 'a'.repeat(600), 600)).toBeUndefined();
  });

  it('examines only the last 500 code units, across line breaks', () => {
    const c: SpecCompletion = { rules: [{ after: '<(\\w*)', items: ['q'] }] };
    const near = `<${' '.repeat(498)}w`;
    expect(near).toHaveLength(500);
    // The `<` is 499 units before the cursor: inside the window, but `[^<]` is not needed: `<(\w*)` needs the
    // match to end at the cursor, so a space between breaks it either way.
    expect(completionContext(c, `${'x'.repeat(900)}\n<d`, 903 + 1)).toMatchObject({
      prefix: 'd',
    });
    const far = `<d${' '.repeat(600)}`;
    expect(completionContext(c, far, far.length)).toBeUndefined();
    const c2: SpecCompletion = { rules: [{ after: '<[^>]*\\n(\\w*)', items: ['q'] }] };
    expect(completionContext(c2, '<a\nb', 4)).toMatchObject({ prefix: 'b' });
    // The `<` 600 units back is outside the window.
    const text = `<${'a'.repeat(5)}${'\n'.repeat(1)}${' '.repeat(600)}\nz`;
    expect(completionContext(c2, text, text.length)).toBeUndefined();
  });

  it('never splits a surrogate pair at the cut', () => {
    const c: SpecCompletion = { rules: [{ after: '([^ ]*)', items: ['q'] }] };
    // 499 units, then a pair (2 units) at 499..500 ... the cut at 500 falls inside the pair.
    const text = `${'a '.repeat(249)}😀${'b'}`; // 498 + 2 + 1 = 501 units
    expect(text.length).toBe(501);
    const found = completionContext(c, text, text.length);
    expect(found).toBeDefined();
    // The prefix is the whole last word, a well-formed string (no lone surrogate).
    expect(found?.prefix).toBe('😀b');
    expect(wellFormed(found?.prefix ?? '')).toBe(true);
    // Cut right in the middle of a pair: the window starts after it.
    const cut = `😀${'x'.repeat(499)}`;
    const wide = completionContext(
      { rules: [{ after: '(.*)', items: ['q'] }] },
      cut,
      cut.length,
    );
    expect(wellFormed(wide?.prefix ?? '')).toBe(true);
  });

  it('\\b at the cut is never taken from the middle of a word', () => {
    const c: SpecCompletion = { rules: [{ after: '\\b(\\w+)', items: ['q'] }] };
    // A word longer than the window: the cut falls inside it, so the window moves past the word instead of
    // treating the cut as a word start.
    const word = `x ${'a'.repeat(700)}`;
    expect(completionContext(c, word, word.length)).toBeUndefined();
    // A word that fits is matched whole, from its real start.
    const short = `${'x '.repeat(300)}${'a'.repeat(20)}`;
    expect(completionContext(c, short, short.length)).toMatchObject({
      prefix: 'a'.repeat(20),
      prefixStart: 600,
    });
  });

  it('stays fast on a pattern that hangs the native engine', () => {
    const c: SpecCompletion = { rules: [{ after: '(a|aa)+#(\\w*)', items: ['q'] }] };
    const text = 'a'.repeat(500);
    const started = performance.now();
    expect(completionContext(c, text, text.length)).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(500);
  });
});
