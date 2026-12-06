// `formatVersion` 32 (stage #3591, SP1; decisions 10, 11 and 13): `patterns` at the root of the
// specialization, the screen patterns of a library (one file per pattern in the package). The key is
// kept as written and is outside the version contract (`diffSpecs` ignores it). A specialization
// without it is never an error and never a warning.
import { describe, expect, it } from 'vitest';
import {
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  parseSpec,
  serializeSpec,
  specWarnings,
} from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ONLY_V32 = 'only allowed with formatVersion 32';
const EMPTY_LIST = 'cannot be empty; remove the key or list at least one item';

/** A specialization with two container class sets (`window`) and one type. */
function base(edit?: (spec: Json) => void, formatVersion = 32): Json {
  const spec: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'ui',
    name: 'UI',
    version: 1,
    containerClasses: [
      {
        id: 'window',
        name: 'Window',
        by: 'width',
        classes: [
          { id: 'compact', name: 'Compact', below: 600 },
          { id: 'medium', name: 'Medium', below: 840 },
          { id: 'expanded', name: 'Expanded' },
        ],
      },
    ],
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#112233',
        annotationTypes: [{ id: 'button', name: 'Button', fields: [] }],
      },
    ],
  };
  edit?.(spec);
  return spec;
}

/** The problems of the specialization as `path: message` (empty when valid). */
function problems(edit: (spec: Json) => void, formatVersion = 32): string[] {
  const result = parseSpec(base(edit, formatVersion));
  return result.ok ? [] : result.issues.map((i) => `${i.path}: ${i.message}`);
}

const patterns = (value: unknown) => (spec: Json) => {
  spec.patterns = value;
};
const entry = (extra: Json = {}): Json => ({
  id: 'team-list',
  name: 'Team list',
  file: 'patterns/team-list.json',
  ...extra,
});

describe('the version', () => {
  it('is 32, the last of the accepted list', () => {
    expect(SPEC_FORMAT_VERSION).toBe(32);
    expect(SPEC_FORMAT_VERSIONS[SPEC_FORMAT_VERSIONS.length - 1]).toBe(32);
  });

  it('refuses patterns below 32, at the key', () => {
    const edit = patterns([entry()]);
    expect(problems(edit, 31)).toEqual([`patterns: ${ONLY_V32}`]);
    expect(problems(edit, 21)).toEqual([`patterns: ${ONLY_V32}`]);
  });

  it('parses a version 32 file without patterns as before', () => {
    expect(problems(() => undefined)).toEqual([]);
  });
});

describe('the shape', () => {
  it('accepts an entry with only id, name and file', () => {
    expect(problems(patterns([entry()]))).toEqual([]);
  });

  it('accepts an entry with every key', () => {
    const full = entry({
      description: 'The people of a team.',
      when: 'A list of the members.',
      whenNot: 'A single member.',
      aliases: ['members', 'staff'],
      doc: 'patterns/team-list.md',
      appliesIn: { window: ['compact', 'medium'] },
    });
    expect(
      problems(patterns([full, entry({ id: 'team-wide', file: 'patterns/w.json' })])),
    ).toEqual([]);
  });

  it('is strict: an unknown key is an error at the entry', () => {
    expect(problems(patterns([entry({ extra: 1, other: 2 })]))).toEqual([
      'patterns[0]: unknown property: "extra", "other"',
    ]);
  });

  it('wants a list, not empty, of at most 50 entries', () => {
    expect(problems(patterns({}))).toEqual(['patterns: must be a list of patterns']);
    expect(problems(patterns([]))).toEqual([`patterns: ${EMPTY_LIST}`]);
    const fifty = Array.from({ length: 50 }, (_, i) =>
      entry({ id: `p${i}`, file: `patterns/p${i}.json` }),
    );
    expect(problems(patterns(fifty))).toEqual([]);
    expect(
      problems(patterns([...fifty, entry({ id: 'p50', file: 'patterns/p50.json' })])),
    ).toEqual(['patterns: at most 50 patterns']);
  });

  it('wants each entry to be an object', () => {
    expect(problems(patterns(['x']))).toEqual(['patterns[0]: must be an object']);
    expect(problems(patterns([null]))).toEqual(['patterns[0]: must be an object']);
  });
});

describe('id, name and the texts', () => {
  it('wants an id and a name', () => {
    expect(problems(patterns([{ file: 'p.json' }]))).toEqual([
      'patterns[0].id: required',
      'patterns[0].name: required',
    ]);
  });

  it('wants the id to be [a-z0-9-]+ and unique, at the second entry', () => {
    expect(problems(patterns([entry({ id: 'Team List' })]))).toEqual([
      'patterns[0].id: invalid id; use [a-z0-9-]+',
    ]);
    expect(problems(patterns([entry(), entry({ file: 'patterns/other.json' })]))).toEqual(
      ['patterns[1].id: id "team-list" repeated'],
    );
  });

  it('refuses a name that is empty after trimming, or not text', () => {
    expect(problems(patterns([entry({ name: '  ' })]))).toEqual([
      'patterns[0].name: cannot be empty',
    ]);
    expect(problems(patterns([entry({ name: 3 })]))).toEqual([
      'patterns[0].name: must be text',
    ]);
  });

  it.each(['description', 'when', 'whenNot'])('refuses an empty %s', (key) => {
    expect(problems(patterns([entry({ [key]: ' ' })]))).toEqual([
      `patterns[0].${key}: cannot be empty`,
    ]);
  });

  it.each(['when', 'whenNot'])('limits %s to 400 characters', (key) => {
    expect(problems(patterns([entry({ [key]: 'x'.repeat(400) })]))).toEqual([]);
    expect(problems(patterns([entry({ [key]: 'x'.repeat(401) })]))).toEqual([
      `patterns[0].${key}: at most 400 characters`,
    ]);
  });

  it('does not limit the description', () => {
    expect(problems(patterns([entry({ description: 'x'.repeat(2000) })]))).toEqual([]);
  });
});

describe('aliases', () => {
  const aliases = (value: unknown) => patterns([entry({ aliases: value })]);

  it('refuses an empty list, a non-list and more than 16', () => {
    expect(problems(aliases([]))).toEqual([`patterns[0].aliases: ${EMPTY_LIST}`]);
    expect(problems(aliases('x'))).toEqual([
      'patterns[0].aliases: must be a list of texts',
    ]);
    const many = Array.from({ length: 17 }, (_, i) => `a${i}`);
    expect(problems(aliases(many))).toEqual(['patterns[0].aliases: at most 16 aliases']);
  });

  it('refuses an empty, long and repeated alias, at the item', () => {
    expect(problems(aliases([' ']))).toEqual(['patterns[0].aliases[0]: cannot be empty']);
    expect(problems(aliases(['x'.repeat(49)]))).toEqual([
      'patterns[0].aliases[0]: at most 48 characters',
    ]);
    expect(problems(aliases(['Team', 'team']))).toEqual([
      'patterns[0].aliases[1]: alias "team" repeated',
    ]);
  });
});

describe('file and doc', () => {
  it('wants a file', () => {
    expect(problems(patterns([{ id: 'a', name: 'A' }]))).toEqual([
      'patterns[0].file: required',
    ]);
  });

  it('applies the package path rules of a type component: inside the package, ending in .json', () => {
    expect(problems(patterns([entry({ file: 'patterns/x.md' })]))).toHaveLength(1);
    expect(problems(patterns([entry({ file: '../x.json' })]))).toHaveLength(1);
    expect(problems(patterns([entry({ file: '/x.json' })]))).toHaveLength(1);
    expect(problems(patterns([entry({ file: 4 })]))).toEqual([
      'patterns[0].file: must be text',
    ]);
  });

  it('refuses two entries that name the same file, at the second', () => {
    expect(problems(patterns([entry(), entry({ id: 'other' })]))).toEqual([
      'patterns[1].file: file "patterns/team-list.json" is already the file of the pattern "team-list"',
    ]);
  });

  it('applies the package path rules of a type doc: a .md path, no { repo, path } form', () => {
    expect(problems(patterns([entry({ doc: 'patterns/team-list.md' })]))).toEqual([]);
    expect(problems(patterns([entry({ doc: 'patterns/team-list.json' })]))).toHaveLength(
      1,
    );
    expect(problems(patterns([entry({ doc: { repo: 'x', path: 'a.md' } })]))).toEqual([
      'patterns[0].doc: must be text',
    ]);
  });
});

describe('appliesIn', () => {
  const applies = (value: unknown) => patterns([entry({ appliesIn: value })]);

  it('accepts a set the specialization declares and classes of that set', () => {
    expect(problems(applies({ window: ['expanded'] }))).toEqual([]);
  });

  it('refuses a non-object and the empty object', () => {
    expect(problems(applies(['compact']))).toEqual([
      'patterns[0].appliesIn: must be an object',
    ]);
    expect(problems(applies({}))).toEqual(['patterns[0].appliesIn: cannot be empty']);
  });

  it('refuses a set the specialization does not declare, at the set', () => {
    expect(problems(applies({ density: ['dense'] }))).toEqual([
      'patterns[0].appliesIn.density: the set "density" does not exist',
    ]);
  });

  it('refuses an empty list, a repeated class and a class the set does not have', () => {
    expect(problems(applies({ window: [] }))).toEqual([
      'patterns[0].appliesIn.window: cannot be empty',
    ]);
    expect(problems(applies({ window: ['compact', 'compact'] }))).toEqual([
      'patterns[0].appliesIn.window: repeated values',
    ]);
    expect(problems(applies({ window: ['huge'] }))).toEqual([
      'patterns[0].appliesIn.window: "huge" is not a class of "window"',
    ]);
  });

  it('has no rule about where a type applies: a specialization without types that apply in a container still parses', () => {
    expect(problems(applies({ window: ['compact'] }))).toEqual([]);
  });
});

describe('as written, outside the version contract', () => {
  const full = [
    entry({
      description: 'The people of a team.',
      when: 'A list of the members.',
      aliases: ['members'],
      doc: 'patterns/team-list.md',
      appliesIn: { window: ['compact'] },
    }),
    entry({ id: 'wide', file: 'patterns/wide.json' }),
  ];

  it('keeps the key as written and writes it back unchanged', () => {
    const parsed = parseSpec(base(patterns(full)));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    expect(parsed.spec.patterns).toEqual(full);
    const again = parseSpec(JSON.parse(serializeSpec(parsed.spec)));
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.spec.patterns).toEqual(full);
    expect(JSON.parse(serializeSpec(parsed.spec)).patterns).toEqual(full);
  });

  it('is invisible to diffSpecs when an entry is added, changed or removed', () => {
    const parse = (edit: (spec: Json) => void) => {
      const result = parseSpec(base(edit));
      if (!result.ok) throw new Error(JSON.stringify(result.issues));
      return result.spec;
    };
    const without = parse(() => undefined);
    const withOne = parse(patterns([entry()]));
    const changed = parse(patterns([entry({ name: 'Other name', when: 'Else.' })]));
    expect(diffSpecs(without, withOne)).toEqual(diffSpecs(without, without));
    expect(diffSpecs(withOne, changed)).toEqual(diffSpecs(withOne, withOne));
    expect(diffSpecs(withOne, without)).toEqual(diffSpecs(withOne, withOne));
  });

  it('gives no warning, with or without patterns, in any version', () => {
    const warnings = (edit: (spec: Json) => void, version: number) => {
      const result = parseSpec(base(edit, version));
      if (!result.ok) throw new Error(JSON.stringify(result.issues));
      return specWarnings(result.spec);
    };
    expect(warnings(() => undefined, 32)).toEqual(warnings(patterns(full), 32));
    expect(warnings(() => undefined, 31)).toEqual(warnings(() => undefined, 31));
  });
});
