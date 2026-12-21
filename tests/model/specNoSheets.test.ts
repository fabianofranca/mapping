// Stage #5492, D2 (decisions 33 to 35): no signature sheet is read. From `SPEC_NO_SIGNATURES_FORMAT_VERSION`,
// `signature` and `ignore` in a `code` entry and in a case, `fieldModels` at the root and a type source's `signature` are
// `only allowed up to formatVersion <N-1>` at their path; below it they are accepted and nothing reads them. A case's
// `params`/`slots` `null` removes the inherited entry (decision 35).
import { describe, expect, it } from 'vitest';
import {
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  SPEC_NO_SIGNATURES_FORMAT_VERSION,
  parseSpec,
  resolveCode,
} from '../../src/model';
import { validateLibrary } from '../../src/model/library';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const NEW = SPEC_NO_SIGNATURES_FORMAT_VERSION;
const OLD = NEW - 1;
const UP_TO = `only allowed up to formatVersion ${OLD}`;
const ONLY_NEW = `only allowed with formatVersion ${NEW}`;
const CODE = 'layers[0].annotationTypes[0].code.compose';

function spec(
  formatVersion: number,
  edit?: (code: Json, type: Json, root: Json) => void,
): Json {
  const code: Json = {
    symbol: 'x.Bar',
    params: { title: 'title', subtitle: 'subtitle' },
    slots: { actions: 'actions' },
    variants: { field: 'kind', cases: { small: { symbol: 'x.Small' } } },
  };
  const type: Json = {
    id: 'bar',
    name: 'Bar',
    fields: [
      { key: 'title', type: 'string' },
      { key: 'subtitle', type: 'string' },
      { key: 'kind', type: 'enum', options: ['small', 'large'] },
    ],
    slots: [{ id: 'actions', name: 'Actions', accepts: ['bar'] }],
    code: { compose: code },
  };
  const root: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'nosheets',
    name: 'No sheets',
    version: 1,
    platforms: [{ id: 'compose', name: 'Compose', language: 'kotlin' }],
    layers: [{ id: 'ui', name: 'UI', color: '#112233', annotationTypes: [type] }],
  };
  edit?.(code, type, root);
  return root;
}

const issuesOf = (raw: Json) => {
  const r = parseSpec(raw);
  return r.ok ? [] : r.issues.map(({ path, message }) => ({ path, message }));
};

describe('the version', () => {
  it('is listed, and the current one is at least it (a later version, the child layout, follows)', () => {
    expect(SPEC_FORMAT_VERSION).toBeGreaterThanOrEqual(NEW);
    expect(SPEC_FORMAT_VERSIONS).toContain(NEW);
    expect(SPEC_FORMAT_VERSIONS.at(-1)).toBe(SPEC_FORMAT_VERSION);
  });
});

describe('the sheet keys leave', () => {
  const keys: [string, (code: Json, type: Json, root: Json) => void, string][] = [
    ['code.signature', (c) => (c.signature = 'sheets/bar.json'), `${CODE}.signature`],
    ['code.ignore', (c) => (c.ignore = ['modifier']), `${CODE}.ignore`],
    [
      'case signature',
      (c) => (c.variants.cases.small.signature = 'sheets/small.json'),
      `${CODE}.variants.cases.small.signature`,
    ],
    [
      'case ignore',
      (c) => (c.variants.cases.small.ignore = ['modifier']),
      `${CODE}.variants.cases.small.ignore`,
    ],
    [
      'fieldModels',
      (_c, _t, r) => (r.fieldModels = { compose: { Color: { ignore: true } } }),
      'fieldModels',
    ],
    [
      'source signature',
      (_c, t) =>
        (t.sources = [{ system: 'design', name: 'Bar', signature: 'sheets/d.json' }]),
      'layers[0].annotationTypes[0].sources[0].signature',
    ],
  ];

  for (const [name, edit, path] of keys) {
    it(`${name} is refused from the new version, at its path`, () => {
      expect(issuesOf(spec(NEW, edit))).toContainEqual({ path, message: UP_TO });
    });
    it(`${name} is accepted below it`, () => {
      expect(issuesOf(spec(OLD, edit)).filter((i) => i.path === path)).toEqual([]);
    });
  }

  it('a type source ignore stays valid', () => {
    const edit = (_c: Json, t: Json) => {
      t.sources = [{ system: 'design', name: 'Bar', ignore: ['x'] }];
    };
    expect(issuesOf(spec(NEW, edit))).toEqual([]);
  });

  it('a sheet that is missing or invalid is no issue below it, and a cited one is referenced', () => {
    const raw = spec(OLD, (c) => (c.signature = 'sheets/bar.json'));
    expect(issuesOf(raw)).toEqual([]);
    const report = validateLibrary({
      files: [
        { path: 'nosheets.spec.json', text: JSON.stringify(raw) },
        { path: 'sheets/bar.json', text: '{ not json' },
      ],
    });
    const text = report.issues.map((i) => `${i.path}: ${i.message}`).join('\n');
    expect(text).not.toMatch(/signature|sheet/i);
    expect(text).not.toMatch(/not referenced/i);
  });
});

describe('a case drops an inherited link (decision 35)', () => {
  const dropping = (c: Json) => {
    c.variants.cases.small.params = { subtitle: null };
    c.variants.cases.small.slots = { actions: null };
  };

  it('null in a case params and slots is valid from the new version and resolves without the key', () => {
    const raw = spec(NEW, dropping);
    expect(issuesOf(raw)).toEqual([]);
    const parsed = parseSpec(raw);
    if (!parsed.ok) throw new Error('spec');
    const type = parsed.spec.layers[0]!.annotationTypes[0]!;
    const code = resolveCode(type.code!.compose!, { kind: 'small' }, type.fields);
    expect(code.params).toEqual({ title: 'title' });
    expect(code.slots).toBeUndefined();
    expect(code.symbol).toBe('x.Small');
  });

  it('a case still adds and replaces by key next to a null', () => {
    const raw = spec(NEW, (c) => {
      c.variants.cases.small.params = { subtitle: null, title: 'heading' };
    });
    const parsed = parseSpec(raw);
    if (!parsed.ok) throw new Error('spec');
    const type = parsed.spec.layers[0]!.annotationTypes[0]!;
    expect(
      resolveCode(type.code!.compose!, { kind: 'small' }, type.fields).params,
    ).toEqual({
      title: 'heading',
    });
  });

  it('below the version it is `only allowed with formatVersion N`, at the entry', () => {
    expect(issuesOf(spec(OLD, dropping))).toEqual(
      expect.arrayContaining([
        { path: `${CODE}.variants.cases.small.params.subtitle`, message: ONLY_NEW },
        { path: `${CODE}.variants.cases.small.slots.actions`, message: ONLY_NEW },
      ]),
    );
  });

  it('null for a key the base does not have is an error at its path', () => {
    const raw = spec(NEW, (c) => {
      c.variants.cases.small.params = { missing: null };
      c.variants.cases.small.slots = { other: null };
    });
    expect(issuesOf(raw)).toEqual(
      expect.arrayContaining([
        {
          path: `${CODE}.variants.cases.small.params.missing`,
          message: 'null only removes a key the base declares',
        },
        {
          path: `${CODE}.variants.cases.small.slots.other`,
          message: 'null only removes a key the base declares',
        },
      ]),
    );
  });

  it('null in the base is an error', () => {
    const raw = spec(NEW, (c) => (c.params.subtitle = null));
    expect(issuesOf(raw).some((i) => i.path === `${CODE}.params.subtitle`)).toBe(true);
  });
});
