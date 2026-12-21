import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  missingMigrations,
  parseSpec,
  runLibraryMigrations,
  SPEC_CHILD_LAYOUT_FORMAT_VERSION,
  type Marking,
  type Project,
  type Spec,
  type SpecAnnotationType,
  type SpecMigrationStep,
  type TypedValues,
} from '../../src/model';
import { annotationOf, libProject, libSpec } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

// The migration step `field-to-marking` (stage #5491, A6, decisions 15 and 25): the checks of a spec file, the
// coverage of the `removed-field` break, and what the step does to annotations and markings.

const V = SPEC_CHILD_LAYOUT_FORMAT_VERSION;
const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const WEIGHT: SpecMigrationStep = {
  op: 'field-to-marking',
  type: 'button',
  field: 'weight',
  property: 'weight',
};
const ALIGN: SpecMigrationStep = {
  op: 'field-to-marking',
  type: 'button',
  field: 'align',
  property: 'align',
  values: { top: 'start', middle: 'center', bottom: 'end' },
};

/** The type at the previous version: `weight` and `align` are plain fields. */
const oldButton = (): SpecAnnotationType => ({
  id: 'button',
  name: 'Button',
  fields: [
    { key: 'label', type: 'string' },
    { key: 'weight', type: 'number' },
    { key: 'align', type: 'enum', options: ['top', 'middle', 'bottom'] },
  ],
});

/** The type at the new version: both left the type (the marking carries them). */
const newButton = (): SpecAnnotationType => ({
  id: 'button',
  name: 'Button',
  fields: [{ key: 'label', type: 'string' }],
});

const next = (...steps: SpecMigrationStep[]): Spec =>
  libSpec(
    2,
    { c: [newButton()] },
    { formatVersion: V, migrations: [{ from: 1, to: 2, steps }] },
  );
const oldSpec = (): Spec => libSpec(1, { c: [oldButton()] }, { formatVersion: V });

// ─── The checks of a spec file ───────────────────────────────────────────────

function file(formatVersion: number, ...steps: Json[]): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'lib',
    name: 'Lib',
    version: 2,
    layers: [
      {
        id: 'c',
        name: 'Components',
        color: '#1E88E5',
        annotationTypes: [newButton()],
      },
    ],
    migrations: [{ from: 1, to: 2, steps }],
  };
}

const issuesOf = (spec: Json): { path: string; message: string }[] => {
  const result = parseSpec(spec);
  if (result.ok) throw new Error('should have failed');
  return result.issues.map(({ path, message }) => ({ path, message }));
};
const M0 = 'migrations[0]';
const paths = (spec: Json): string[] => issuesOf(spec).map((i) => i.path);

describe('field-to-marking: the checks', () => {
  it('is accepted from the child layout version, and the schema accepts it', () => {
    const spec = file(V, WEIGHT, ALIGN);
    const parsed = parseSpec(spec);
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
    expect(jsonValidator.safeParse(spec).success).toBe(true);
  });

  it('is refused below the version: only allowed with formatVersion <n>', () => {
    expect(issuesOf(file(V - 1, WEIGHT))).toContainEqual({
      path: `${M0}.steps[0].op`,
      message: `only allowed with formatVersion ${V}`,
    });
  });

  it('the field must have left the type of this version', () => {
    expect(paths(file(V, { ...WEIGHT, field: 'label' }))).toContain(
      `${M0}.steps[0].field`,
    );
  });

  it('the type must exist in this version', () => {
    expect(paths(file(V, { ...WEIGHT, type: 'nope' }))).toContain(`${M0}.steps[0].type`);
  });

  it('property is one of the four', () => {
    const spec = file(V, { ...WEIGHT, property: 'gap' });
    expect(paths(spec)).toContain(`${M0}.steps[0].property`);
    expect(jsonValidator.safeParse(spec).success).toBe(false);
  });

  it('values only apply to align and justify, and target the property set', () => {
    expect(paths(file(V, { ...WEIGHT, values: { a: 'b' } }))).toContain(
      `${M0}.steps[0].values`,
    );
    expect(paths(file(V, { ...ALIGN, values: { top: 'upwards' } }))).toContain(
      `${M0}.steps[0].values.top`,
    );
  });
});

// ─── The coverage of the removed field ───────────────────────────────────────

describe('field-to-marking covers the removed-field of its field', () => {
  it('without the step, weight and align are missing a migration', () => {
    expect(
      missingMigrations(oldSpec(), next())
        .map((c) => c.fieldKey)
        .sort(),
    ).toEqual(['align', 'weight']);
  });

  it('the step covers its field and only its field', () => {
    expect(missingMigrations(oldSpec(), next(WEIGHT)).map((c) => c.fieldKey)).toEqual([
      'align',
    ]);
    expect(missingMigrations(oldSpec(), next(WEIGHT, ALIGN))).toEqual([]);
  });
});

// ─── What the step does to the data ──────────────────────────────────────────

const project = (
  annotations: { id: string; marking: string; values?: TypedValues }[],
  markings: Record<string, Partial<Marking>> = {},
): Project => {
  const p = libProject(
    oldSpec(),
    annotations.map((a) => ({ ...a, type: 'button' })),
  );
  return {
    ...p,
    markings: p.markings.map((m) => ({ ...m, ...(markings[m.id] ?? {}) })),
  };
};
const run = (p: Project, ...steps: SpecMigrationStep[]) =>
  runLibraryMigrations(p, next(...steps), 1, { newId: idGen('N') });
const marking = (p: Project, id: string): Marking =>
  p.markings.find((m) => m.id === id) as Marking;

describe('field-to-marking: what it does', () => {
  it('moves weight 1 to the marking and takes it off the annotation', () => {
    const out = run(
      project([{ id: 'A1', marking: 'M1', values: { label: 'x', weight: 1 } }]),
      WEIGHT,
    );
    expect(marking(out.project, 'M1').weight).toBe(1);
    expect(annotationOf(out.project, 'A1').values).not.toHaveProperty('weight');
    expect(annotationOf(out.project, 'A1').values).toHaveProperty('label', 'x');
    expect(out.losses).toEqual([]);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 1 });
  });

  it('leaves a marking that already has the key alone', () => {
    const out = run(
      project([{ id: 'A1', marking: 'M1', values: { weight: 1 } }], {
        M1: { weight: 3 },
      }),
      WEIGHT,
    );
    expect(marking(out.project, 'M1').weight).toBe(3);
    expect(annotationOf(out.project, 'A1').values).not.toHaveProperty('weight');
    expect(out.losses.map((l) => l.reason)).toEqual(['removed-field']);
  });

  it('a marking that already has the same value loses nothing', () => {
    const out = run(
      project([{ id: 'A1', marking: 'M1', values: { weight: 2 } }], {
        M1: { weight: 2 },
      }),
      WEIGHT,
    );
    expect(out.losses).toEqual([]);
  });

  it('maps an enum option through values to align', () => {
    const out = run(
      project([
        { id: 'A1', marking: 'M1', values: { align: 'middle' } },
        { id: 'A2', marking: 'M2', values: { align: 'bottom' } },
      ]),
      ALIGN,
    );
    expect(marking(out.project, 'M1').align).toBe('center');
    expect(marking(out.project, 'M2').align).toBe('end');
  });

  it('a value outside the property set stays a loss and the marking gets nothing', () => {
    const out = run(
      project([{ id: 'A1', marking: 'M1', values: { weight: -2 } }]),
      WEIGHT,
    );
    expect(marking(out.project, 'M1').weight).toBeUndefined();
    expect(out.losses.map((l) => l.reason)).toEqual(['removed-field']);
  });

  it('an empty value leaves the annotation, writes nothing to the marking and is no loss', () => {
    const p = project([{ id: 'A1', marking: 'M1', values: { label: 'x' } }]);
    const out = run(p, WEIGHT);
    expect(marking(out.project, 'M1').weight).toBeUndefined();
    expect(annotationOf(out.project, 'A1').values).not.toHaveProperty('weight');
    expect(out.losses).toEqual([]);
  });
});
