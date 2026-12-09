// `notes` on a type (stage #4355, FN1; decisions 1 and 2): a package `.md` for the free section of the
// component page, valid from the new `formatVersion`, kept as written and outside the version contract.
import { describe, expect, it } from 'vitest';
import {
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  parseSpec,
  serializeSpec,
  usesPackageFiles,
} from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const N = 38;
const ONLY_N = `only allowed with formatVersion ${N}`;
const PATH = 'layers[0].annotationTypes[0].notes';

function base(notes?: unknown, formatVersion = N): Json {
  const type: Json = { id: 'button', name: 'Button', fields: [] };
  if (notes !== undefined) type.notes = notes;
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [
      { id: 'controls', name: 'Controls', color: '#112233', annotationTypes: [type] },
    ],
  };
}

function problems(notes: unknown, formatVersion = N): string[] {
  const result = parseSpec(base(notes, formatVersion));
  return result.ok ? [] : result.issues.map((i) => `${i.path}: ${i.message}`);
}

function parse(notes?: unknown) {
  const result = parseSpec(base(notes));
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.spec;
}

describe('the version', () => {
  it('is accepted, and the current format version is at least that one', () => {
    expect(SPEC_FORMAT_VERSION).toBeGreaterThanOrEqual(N);
    expect(SPEC_FORMAT_VERSIONS).toContain(N);
  });

  it('accepts a package .md at the new version', () => {
    expect(problems('notes/card.md')).toEqual([]);
    expect(problems('card.md')).toEqual([]);
  });

  it('gates the key one version below, at the exact path', () => {
    expect(problems('notes/card.md', N - 1)).toEqual([`${PATH}: ${ONLY_N}`]);
    expect(problems('notes/card.md', 1)).toEqual([`${PATH}: ${ONLY_N}`]);
  });

  it('accepts the spec without the key at every version', () => {
    expect(problems(undefined)).toEqual([]);
    expect(problems(undefined, N - 1)).toEqual([]);
  });
});

describe('the path (the rules of the text doc)', () => {
  it.each([
    ['a path with ..', '../card.md', 'invalid path'],
    ['a .txt', 'notes/card.txt', '.md'],
    ['an absolute path', '/notes/card.md', 'invalid path'],
  ])('%s gives the packagePath error', (_name, notes, fragment) => {
    const found = problems(notes);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(`${PATH}: `);
    expect(found[0]?.toLowerCase()).toContain(fragment.toLowerCase());
  });

  it('refuses an object { repo, path } with the error of a value that is not text', () => {
    expect(problems({ repo: 'docs', path: 'card.md' })).toEqual([
      `${PATH}: must be text`,
    ]);
  });

  it('refuses a number and a list', () => {
    expect(problems(3)).toEqual([`${PATH}: must be text`]);
    expect(problems(['a.md'])).toEqual([`${PATH}: must be text`]);
  });
});

describe('as written, outside the version contract', () => {
  it('keeps the key as written and writes it back unchanged', () => {
    const spec = parse('notes/card.md');
    expect(spec.layers[0]?.annotationTypes[0]?.notes).toBe('notes/card.md');
    const again = parseSpec(JSON.parse(serializeSpec(spec)));
    if (!again.ok) throw new Error('expected a valid specialization');
    expect(again.spec.layers[0]?.annotationTypes[0]?.notes).toBe('notes/card.md');
  });

  it('diffSpecs reports nothing between a file with the key and one without it', () => {
    const without = parse();
    const withKey = parse('notes/card.md');
    const other = parse('notes/other.md');
    const none = diffSpecs(without, without);
    expect(diffSpecs(without, withKey)).toEqual(none);
    expect(diffSpecs(withKey, without)).toEqual(none);
    expect(diffSpecs(withKey, other)).toEqual(none);
  });
});

describe('usesPackageFiles', () => {
  it('counts a type whose only package file is its notes', () => {
    expect(usesPackageFiles(parse('notes/card.md'))).toBe(true);
  });

  it('a spec with no package file stays standalone', () => {
    expect(usesPackageFiles(parse())).toBe(false);
  });
});
