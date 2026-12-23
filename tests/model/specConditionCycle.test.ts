// Circular conditions (stage #5789, decisions 42 and 43; #3067): when all the fields tied to each other by their
// conditions would be hidden, they show; the specialization gets one warning per circle that blocks nothing.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  codeBlueprint,
  createMarking,
  getAnnotationIssues,
  parseSpec,
  setFieldValue,
  specWarnings,
  type Project,
  type Spec,
} from '../../src/model';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { fieldDisplay, shownAt } from '../../src/model/specFieldDisplay';
import { emptyProject } from './fixtures';
import { idGen, layerOf } from './specFixtures';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const str = (key: string, visibleWhen?: Raw, extra: Raw = {}): Raw => ({
  key,
  type: 'string',
  ...(visibleWhen ? { visibleWhen } : {}),
  ...extra,
});

function spec(fields: Raw[], fieldGroups?: Raw[]): Spec {
  const parsed = parseSpec({
    format: 'mapping-spec',
    formatVersion: 41,
    id: 'loop',
    name: 'Loop',
    version: 1,
    platforms: [{ id: 'web', name: 'Web' }],
    layers: [
      {
        id: 'ui',
        name: 'UI',
        color: '#112233',
        annotationTypes: [
          {
            id: 't',
            name: 'T',
            fields,
            code: { web: { symbol: 'T' } },
            ...(fieldGroups ? { fieldGroups } : {}),
          },
        ],
      },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  return parsed.spec;
}

/** The keys the type shows with these values. */
function shown(s: Spec, values: Raw): string[] {
  const type = s.layers[0]!.annotationTypes[0]!;
  const { hidden } = fieldDisplay(type, values, new Set());
  return type.fields.map((f) => f.key).filter((k) => !hidden.includes(k));
}

const pair = () => spec([str('a', { b: 'x' }), str('b', { a: 'y' })]);

describe('circular conditions', () => {
  it('A on B and B on A, both hidden, both show', () => {
    expect(shown(pair(), {})).toEqual(['a', 'b']);
  });

  it('a circle of three, one through a group and one through $any, shows the same way', () => {
    const s = spec(
      [
        str('a', { b: 'x' }),
        str('b', undefined, { group: 'g' }),
        str('c', { $any: [{ a: 'z' }] }),
      ],
      [{ id: 'g', name: 'G', visibleWhen: { c: 'y' } }],
    );
    expect(shown(s, {})).toEqual(['a', 'b', 'c']);
  });

  it('when one of them shows by its value, the others follow their conditions', () => {
    // b = x shows a; a has no value, so b stays hidden.
    expect(shown(pair(), { b: 'x' })).toEqual(['a']);
  });

  it('a pair also conditioned to a third field outside the circle stays hidden while it hides', () => {
    const s = spec([
      str('mode'),
      str('a', { b: 'x', mode: 'on' }),
      str('b', { a: 'y', mode: 'on' }),
    ]);
    expect(shown(s, {})).toEqual(['mode']);
    expect(shown(s, { mode: 'on' })).toEqual(['mode', 'a', 'b']);
  });

  it('a $style condition is not part of the circle and still holds or not', () => {
    const s = spec([str('a', { b: 'x', $style: true }), str('b', { a: 'y' })]);
    expect(shown(s, {})).toEqual(['b']);
  });

  it('a field outside the circle reads the stored value as before', () => {
    const s = spec([str('a', { b: 'x' }), str('b', { a: 'y' }), str('c', { a: 'z' })]);
    expect(shown(s, {})).toEqual(['a', 'b']);
  });
});

const objectFields = [
  {
    key: 'box',
    type: 'object',
    fields: [str('a', { b: 'x' }), str('b', { a: 'y' }, { required: false })],
  },
  {
    key: 'rows',
    type: 'table',
    columns: [
      {
        key: 'cell',
        type: 'object',
        fields: [str('a', { b: 'x' }), str('b', { a: 'y' })],
      },
    ],
  },
];

function project(s: Spec): Project {
  let p = addContainer(emptyProject(), {
    id: 'I',
    file: 'i.png',
    width: 400,
    height: 400,
  });
  p = createMarking(p, {
    id: 'M',
    containerId: 'I',
    rect: { x: 10, y: 10, width: 100, height: 100 },
  });
  p = applySpecialization(p, s, { newId: idGen('LS') });
  const layerId = layerOf(p, 'loop', 'ui');
  return addTypedAnnotation(p, {
    id: 'A',
    markingId: 'M',
    layerId,
    type: { specId: 'loop', typeId: 't' },
  });
}

describe('circular conditions inside objects', () => {
  const s = () => spec(objectFields);

  it('shownAt and the pending items read the same rule inside an object', () => {
    const type = s().layers[0]!.annotationTypes[0]!;
    expect(shownAt(type, ['box', 'a'], {})).toBe(true);
    expect(shownAt(type, ['box', 'b'], {})).toBe(true);
    expect(shownAt(type, ['box', 'b'], { box: { b: 'x' } })).toBe(false);
  });

  it('the code blueprint has the fields of the object and of the object cell', () => {
    const p = setFieldValue(project(s()), 'A', ['box', 'a'], 'keep');
    const blueprint = codeBlueprint(p, 'M', 'web');
    const text = JSON.stringify(blueprint);
    expect(text).toContain('"a":"keep"');
    expect(text).toContain('"b":null');
    expect(getAnnotationIssues(p, 'A')).toEqual([]);
  });
});

const cycles = (s: Spec) => specWarnings(s).filter((w) => w.code === 'condition-cycle');

describe('the warning condition-cycle', () => {
  it('one per circle, at the first field, naming the fields', () => {
    const s = spec([
      str('a', { b: 'x' }),
      str('b', { a: 'y' }),
      str('c', { d: 'x' }),
      str('d', { e: 'y' }),
      str('e', { c: 'y' }),
    ]);
    expect(cycles(s).map((w) => [w.path, w.message])).toEqual([
      [
        'layers[0].annotationTypes[0].fields[0].visibleWhen',
        'the conditions of a, b depend on each other: with all of them hidden, they all show',
      ],
      [
        'layers[0].annotationTypes[0].fields[2].visibleWhen',
        'the conditions of c, d, e depend on each other: with all of them hidden, they all show',
      ],
    ]);
  });

  it('inside an object and inside an object cell', () => {
    expect(cycles(spec(objectFields)).map((w) => w.path)).toEqual([
      'layers[0].annotationTypes[0].fields[0].fields[0].visibleWhen',
      'layers[0].annotationTypes[0].fields[1].columns[0].fields[0].visibleWhen',
    ]);
  });

  it('a type with no circle has no warning', () => {
    expect(cycles(spec([str('a'), str('b', { a: 'y' })]))).toEqual([]);
  });

  const files = (dir: string): LibraryFile[] => {
    const list = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? list(join(d, e.name)) : [join(d, e.name)],
      );
    return list(dir)
      .sort()
      .map((p) => ({
        path: relative(dir, p).split('\\').join('/'),
        text: readFileSync(p, 'utf8'),
      }));
  };

  const libraries = ['libraries', 'examples/libraries'].flatMap((root) =>
    readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => join(root, e.name)),
  );

  it.each(libraries)('no library of the repository has it: %s', (root) => {
    const issues = validateLibrary({ files: files(root), level: 1 }).issues;
    expect(issues.filter((i) => i.code === 'versions.conditionCycle')).toEqual([]);
  });

  it('a library stays valid with a circle and says so', () => {
    const out = validateLibrary({
      files: [{ path: 'loop.spec.json', text: JSON.stringify(pair()) }],
      level: 1,
    });
    expect(out.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(out.issues.map((i) => i.code)).toContain('versions.conditionCycle');
  });
});
