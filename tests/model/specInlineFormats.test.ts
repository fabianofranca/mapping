// `inlineFormats` at the specialization root (delivery #4300, phase B1; #4558's decisions 5 to 9, as changed by
// #4300's decisions 25 and 26): the key's shape and checks under the delivery's `formatVersion`. Kept as written
// and outside the version contract.
import { describe, expect, it } from 'vitest';
import { ARROW_LOOKS_VERSION, INLINE_FORMATS_VERSION, parseSpec } from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const N = INLINE_FORMATS_VERSION;
const ONLY_N = `only allowed with formatVersion ${N}`;

function base(inlineFormats?: unknown, formatVersion = N): Json {
  const spec: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#112233',
        annotationTypes: [{ id: 'button', name: 'Button', fields: [] }],
      },
    ],
  };
  if (inlineFormats !== undefined) spec.inlineFormats = inlineFormats;
  return spec;
}

/** The problems of the specialization as `path: message` (empty when valid). */
function problems(inlineFormats: unknown, formatVersion = N): string[] {
  const result = parseSpec(base(inlineFormats, formatVersion));
  return result.ok ? [] : result.issues.map((i) => `${i.path}: ${i.message}`);
}

const html = {
  id: 'html',
  tags: { b: { style: { weight: 700 } }, br: { before: '\n' } },
};
const bbcode = {
  id: 'bbcode',
  delimiters: ['[', ']'],
  entities: true,
  tags: {
    color: { style: { color: { $field: 'value' } } },
    img: { icon: { icon: 'x' } },
  },
};

/** A format with one tag, for the tag checks. */
const withTag = (tag: unknown, name = 'x'): unknown[] => [
  { id: 'f', tags: { [name]: tag } },
];

describe('the version', () => {
  it('is the delivery version (an alias, no number of its own)', () => {
    expect(INLINE_FORMATS_VERSION).toBe(ARROW_LOOKS_VERSION);
  });

  it('is refused below it, at the key', () => {
    expect(problems([html], N - 1)).toEqual([`inlineFormats: ${ONLY_N}`]);
  });

  it('is ignored when absent in a lower version', () => {
    expect(problems(undefined, N - 1)).toEqual([]);
  });
});

describe('valid formats', () => {
  it.each([
    ['an HTML-like format', [html]],
    ['a BBCode-like format', [bbcode]],
    ['both', [html, bbcode]],
    ['a named format', [{ ...html, name: 'HTML' }]],
    ['an empty tag', withTag({})],
    ['hide', withTag({ hide: true })],
    ['before and after', withTag({ before: '• ', after: '\n' })],
    ['$field and $token in a tag', withTag({ style: { color: { $token: 'ink' } } })],
    ['$has and $eq in a tag', withTag({ before: { $if: { $has: 'a' }, then: 'x' } })],
  ])('accepts %s', (_name, value) => {
    expect(problems(value)).toEqual([]);
  });

  it('keeps the key as written', () => {
    const result = parseSpec(base([html, bbcode]));
    expect(result.ok && result.spec.inlineFormats).toEqual([html, bbcode]);
  });
});

describe('the list and the format', () => {
  it.each([
    ['not a list', 'html', ['inlineFormats: must be a list of inline formats']],
    ['an empty list', [], ['inlineFormats: cannot be an empty list']],
    ['an item that is not an object', ['x'], ['inlineFormats[0]: must be an object']],
  ])('refuses %s', (_name, value, expected) => {
    expect(problems(value)).toEqual(expected);
  });

  it('refuses a repeated id', () => {
    expect(problems([html, { ...html }])).toEqual([
      'inlineFormats[1].id: inline format "html" repeated',
    ]);
  });

  it.each(['Html', 'a b', '-x', '', 'a_b'])('refuses the id %j', (id) => {
    expect(problems([{ ...html, id }])).toEqual([
      'inlineFormats[0].id: must be lowercase letters, digits and hyphens, starting with a letter or a digit',
    ]);
  });

  it('refuses a missing id', () => {
    expect(problems([{ tags: html.tags }])).toEqual([
      'inlineFormats[0].id: must be text',
    ]);
  });

  it('refuses an empty name', () => {
    expect(problems([{ ...html, name: '' }])).toEqual([
      'inlineFormats[0].name: must be non-empty text',
    ]);
  });

  it.each([
    ['one character', ['<']],
    ['three characters', ['<', '>', '!']],
    ['two equal ones', ['<', '<']],
    ['a letter', ['a', '>']],
    ['a digit', ['<', '1']],
    ['a slash', ['/', '>']],
    ['an equals sign', ['<', '=']],
    ['a quote', ['"', '>']],
    ['whitespace', [' ', '>']],
    ['a multi-character item', ['<<', '>>']],
    ['not a list', '<>'],
  ])('refuses delimiters with %s', (_name, delimiters) => {
    expect(problems([{ ...html, delimiters }])).toEqual([
      'inlineFormats[0].delimiters: must be two distinct single characters, not letters, digits, "/", "=", quotes or whitespace',
    ]);
  });

  it('refuses entities that is not a boolean', () => {
    expect(problems([{ ...html, entities: 'yes' }])).toEqual([
      'inlineFormats[0].entities: must be true or false',
    ]);
  });

  it('refuses empty tags and tags that is not an object', () => {
    expect(problems([{ id: 'f', tags: {} }])).toEqual([
      'inlineFormats[0].tags: cannot be empty',
    ]);
    expect(problems([{ id: 'f', tags: [] }])).toEqual([
      'inlineFormats[0].tags: must be an object',
    ]);
    expect(problems([{ id: 'f' }])).toEqual(['inlineFormats[0].tags: must be an object']);
  });

  it('refuses an unknown key in a format', () => {
    expect(problems([{ ...html, mode: 'x' }])).toEqual([
      'inlineFormats[0].mode: unknown key: mode',
    ]);
  });
});

describe('the tags', () => {
  it.each(['B', 'a b', '1b', 'x.y'])('refuses the tag name %j', (name) => {
    expect(problems(withTag({}, name))).toEqual([
      `inlineFormats[0].tags.${name}: tag names are lowercase letters, digits, "_" and "-", starting with a letter`,
    ]);
  });

  it('refuses a tag that is not an object', () => {
    expect(problems(withTag('bold'))).toEqual([
      'inlineFormats[0].tags.x: must be an object',
    ]);
  });

  it('refuses an unknown key in a tag', () => {
    expect(problems(withTag({ bold: true }))).toEqual([
      'inlineFormats[0].tags.x.bold: unknown key: bold',
    ]);
  });

  it('refuses an unknown key in a style, as a run does', () => {
    expect(problems(withTag({ style: { text: 'a' } }))).toEqual([
      'inlineFormats[0].tags.x.style.text: unknown key: text',
    ]);
    expect(problems(withTag({ style: { bogus: 1 } }))).toEqual([
      'inlineFormats[0].tags.x.style.bogus: unknown key: bogus',
    ]);
  });

  it('checks the style values like a run', () => {
    expect(problems(withTag({ style: { weight: 'x' } }))).toHaveLength(1);
    expect(problems(withTag({ style: { size: 'big' } }))[0]).toMatch(
      /^inlineFormats\[0\]\.tags\.x\.style\.size: /,
    );
  });

  it('refuses a style that is not an object', () => {
    expect(problems(withTag({ style: 1 }))).toEqual([
      'inlineFormats[0].tags.x.style: expected an object',
    ]);
  });

  it('accepts an icon alone and refuses it with another key', () => {
    expect(problems(withTag({ icon: { icon: { $field: 'name' } } }, 'img'))).toEqual([]);
    expect(
      problems(
        withTag({ icon: { icon: { $field: 'name' } }, style: { weight: 700 } }, 'img'),
      ),
    ).toEqual(['inlineFormats[0].tags.img: icon goes alone in a tag']);
    expect(problems(withTag({ icon: { icon: 'x' }, before: 'a' }, 'img'))).toEqual([
      'inlineFormats[0].tags.img: icon goes alone in a tag',
    ]);
  });

  it('checks the icon run', () => {
    expect(problems(withTag({ icon: { color: '#fff' } }, 'img'))[0]).toMatch(
      /^inlineFormats\[0\]\.tags\.img\.icon\.icon: /,
    );
    expect(problems(withTag({ icon: { icon: 'x', bogus: 1 } }, 'img'))).toEqual([
      'inlineFormats[0].tags.img.icon.bogus: unknown key: bogus',
    ]);
  });

  it.each([false, 'true', 1])('refuses hide %j (only true)', (hide) => {
    expect(problems(withTag({ hide }))).toEqual([
      'inlineFormats[0].tags.x.hide: must be true',
    ]);
  });

  it('checks before and after as text expressions', () => {
    expect(
      problems(withTag({ before: { $field: 'a' }, after: { $concat: ['a', 'b'] } })),
    ).toEqual([]);
    expect(problems(withTag({ before: { bogus: 1 } }))).toHaveLength(1);
  });
});

describe('what a tag can read', () => {
  it.each([
    ['$index', { $field: '$index' }, '$index'],
    ['$lines', { $lines: 'title' }, '$lines'],
    ['$style.name', { $field: '$style.name' }, '$style.name'],
    ['$container', { $field: '$container.width' }, '$container.width'],
    ['$anchor', { $field: '$anchor.x' }, '$anchor.x'],
    ['$provided', { $provided: 'accent' }, '$provided'],
    ['$var', { $field: '$var' }, '$var'],
  ])('refuses %s in a tag', (_name, expr, name) => {
    expect(problems(withTag({ before: expr }))).toEqual([
      `inlineFormats[0].tags.x.before: not available in an inline format: ${name}`,
    ]);
  });

  it('refuses it inside a style too, at the key that cites it', () => {
    expect(problems(withTag({ style: { size: { $field: '$index' } } }))).toEqual([
      'inlineFormats[0].tags.x.style.size: not available in an inline format: $index',
    ]);
  });

  it('accepts $field, $has, $eq, $switch and tokens', () => {
    expect(
      problems(
        withTag({
          style: {
            color: { $switch: 'kind', cases: { a: '#fff' }, default: { $token: 'ink' } },
            size: { $field: 'size' },
          },
          before: { $if: { $eq: ['k', 'v'] }, then: 'x' },
        }),
      ),
    ).toEqual([]);
  });
});

describe('the version contract', () => {
  it('ignores a change in diffSpecs', () => {
    const a = parseSpec(base([html]));
    const b = parseSpec(base([bbcode]));
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    const diff = diffSpecs(a.spec, b.spec);
    expect(JSON.stringify(diff)).not.toContain('inlineFormats');
    expect(diffSpecs(a.spec, a.spec)).toEqual(diffSpecs(a.spec, b.spec));
  });
});
