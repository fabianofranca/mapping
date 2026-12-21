import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  missingMigrations,
  parseSpec,
  runLibraryMigrations,
  SPEC_CHILD_LAYOUT_FORMAT_VERSION,
  SPEC_FORMAT_VERSION,
  SPEC_WEIGHT_FILL_FORMAT_VERSION,
  type Marking,
  type Project,
  type Spec,
  type SpecAnnotationType,
  type SpecMigrationStep,
  type TypedValues,
} from '../../src/model';
import { DOC_RESOURCES } from '../../mcp/docs';
import { annotationOf, libProject, libSpec } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

// `field-to-marking` with `property: "weightFill"` (stage #5622, WF4, decision 16): a `boolean` field moves as it is,
// an `enum` option through `values` with the targets "true" and "false", it never overwrites, it refuses a target that
// is not a boolean, and below the version it is `only allowed with formatVersion <n>`.

const V = SPEC_WEIGHT_FILL_FORMAT_VERSION;
const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const FLAG: SpecMigrationStep = {
  op: 'field-to-marking',
  type: 'button',
  field: 'grow',
  property: 'weightFill',
};
const MODE: SpecMigrationStep = {
  op: 'field-to-marking',
  type: 'button',
  field: 'mode',
  property: 'weightFill',
  values: { whole: 'true', content: 'false' },
};

const oldButton = (): SpecAnnotationType => ({
  id: 'button',
  name: 'Button',
  fields: [
    { key: 'label', type: 'string' },
    // No field type holds a boolean: the stored value is one (a boolean cell), and the step moves it as it is.
    { key: 'grow', type: 'string' },
    { key: 'mode', type: 'enum', options: ['whole', 'content'] },
  ],
});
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

describe('field-to-marking weightFill: the checks', () => {
  it('is accepted from the version, and the schema accepts it', () => {
    expect(V).toBeGreaterThan(SPEC_CHILD_LAYOUT_FORMAT_VERSION);
    const spec = file(V, FLAG, { ...MODE, field: 'mode' });
    const parsed = parseSpec(spec);
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
    expect(jsonValidator.safeParse(spec).success).toBe(true);
  });

  it('is refused below the version: only allowed with formatVersion <n>', () => {
    expect(issuesOf(file(V - 1, FLAG))).toContainEqual({
      path: `${M0}.steps[0].property`,
      message: `only allowed with formatVersion ${V}`,
    });
  });

  it('values targets other than "true" or "false" are errors at their path', () => {
    const found = issuesOf(
      file(V, { ...MODE, values: { whole: 'true', content: 'no' } }),
    );
    expect(found.map((i) => i.path)).toEqual([`${M0}.steps[0].values.content`]);
  });

  it('a step with values on a number property is still refused', () => {
    const spec = file(V, { ...FLAG, property: 'weight', values: { a: 'b' } });
    expect(issuesOf(spec).map((i) => i.path)).toContain(`${M0}.steps[0].values`);
  });
});

describe('field-to-marking weightFill: coverage and data', () => {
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

  it('the step covers the removed-field of its field', () => {
    expect(missingMigrations(oldSpec(), next(FLAG, MODE)).map((c) => c.fieldKey)).toEqual(
      [],
    );
    expect(missingMigrations(oldSpec(), next(FLAG)).map((c) => c.fieldKey)).toEqual([
      'mode',
    ]);
  });

  it('moves a boolean field to the marking, true and false', () => {
    const out = run(
      project([
        { id: 'A1', marking: 'M1', values: { label: 'x', grow: false } },
        { id: 'A2', marking: 'M2', values: { grow: true } },
      ]),
      FLAG,
    );
    expect(marking(out.project, 'M1').weightFill).toBe(false);
    expect(marking(out.project, 'M2').weightFill).toBe(true);
    expect(annotationOf(out.project, 'A1').values).not.toHaveProperty('grow');
    expect(out.losses).toEqual([]);
  });

  it('moves an enum option through values', () => {
    const out = run(
      project([
        { id: 'A1', marking: 'M1', values: { mode: 'content' } },
        { id: 'A2', marking: 'M2', values: { mode: 'whole' } },
      ]),
      MODE,
    );
    expect(marking(out.project, 'M1').weightFill).toBe(false);
    expect(marking(out.project, 'M2').weightFill).toBe(true);
    expect(out.losses).toEqual([]);
  });

  it('never overwrites: a marking that has the key keeps it and a different value is a loss', () => {
    const out = run(
      project([{ id: 'A1', marking: 'M1', values: { grow: false } }], {
        M1: { weightFill: true },
      }),
      FLAG,
    );
    expect(marking(out.project, 'M1').weightFill).toBe(true);
    expect(out.losses.map((l) => l.reason)).toEqual(['removed-field']);
  });

  it('a marking that has the same value loses nothing', () => {
    const out = run(
      project([{ id: 'A1', marking: 'M1', values: { grow: false } }], {
        M1: { weightFill: false },
      }),
      FLAG,
    );
    expect(out.losses).toEqual([]);
  });

  it('a value that is not a boolean stays a loss and the marking gets nothing', () => {
    const out = run(
      project([{ id: 'A1', marking: 'M1', values: { mode: 'other' } }]),
      MODE,
    );
    expect(marking(out.project, 'M1').weightFill).toBeUndefined();
    expect(out.losses.map((l) => l.reason)).toEqual(['removed-field']);
  });
});

describe('the schema title and the MCP resource name the version', () => {
  it('the title of docs/spec.schema.json lists every specialization version', () => {
    const { title } = JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as {
      title: string;
    };
    const listed = title.match(/\d+/g)?.map(Number) ?? [];
    expect(listed).toEqual(Array.from({ length: SPEC_FORMAT_VERSION }, (_, i) => i + 1));
  });

  it('the spec-format resource describes {weightFill}', () => {
    const resource = DOC_RESOURCES.find((d) => d.name === 'spec-format');
    expect(resource?.description).toContain('{weightFill}');
  });
});
