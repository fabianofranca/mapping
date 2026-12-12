import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import {
  migrationFor,
  missingMigrations,
  parseSpec,
  runLibraryMigrations,
  updateSpecialization,
  SPEC_FIELD_RESOURCES_FORMAT_VERSION,
  type Project,
  type Spec,
  type SpecAnnotationType,
  type SpecIssue,
  type SpecMigrationStep,
  type Style,
  type TypedValues,
} from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';
import { annotationOf, libProject, libSpec, row } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

// The migration steps `custom-columns` and `section-rows` (stage #5100, decision 21): the checks of a spec file, the
// coverage of the `removed-field` break of a column, and what the two steps do to annotations and styles.

const V = SPEC_FIELD_RESOURCES_FORMAT_VERSION;
const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const CUSTOM: SpecMigrationStep = {
  op: 'custom-columns',
  type: 'button',
  field: 'rows',
  columns: ['type', { key: 'required', type: 'boolean', true: 'yes' }],
};
const SECTIONS: SpecMigrationStep = {
  op: 'section-rows',
  type: 'button',
  field: 'rows',
  column: 'key',
  prefix: '## ',
};

/** The type at the previous version: `rows` is a plain table with the columns the step takes away. */
function oldButton(): SpecAnnotationType {
  return {
    id: 'button',
    name: 'Button',
    fields: [
      { key: 'label', type: 'string' },
      {
        key: 'rows',
        type: 'table',
        columns: [
          { key: 'key', type: 'string' },
          { key: 'value', type: 'string' },
          { key: 'type', type: 'enum', options: ['text', 'number'], label: 'Kind' },
          { key: 'required', type: 'enum', options: ['yes', 'no'] },
          { key: 'size', type: 'number' },
        ],
      },
    ],
  };
}

/** The type at the new version: `rows` keeps its first two columns and takes the user's. */
function newButton(over: Json = {}): SpecAnnotationType {
  return {
    id: 'button',
    name: 'Button',
    fields: [
      { key: 'label', type: 'string' },
      {
        key: 'rows',
        type: 'table',
        customColumns: true,
        sections: true,
        columns: [
          { key: 'key', type: 'string', label: 'Key' },
          { key: 'value', type: 'string' },
        ],
        ...over,
      },
    ],
  };
}

const next = (...steps: SpecMigrationStep[]): Spec =>
  libSpec(
    2,
    { c: [newButton()] },
    {
      formatVersion: V,
      migrations: [{ from: 1, to: 2, steps }],
    },
  );

const oldSpec = (): Spec => libSpec(1, { c: [oldButton()] }, { formatVersion: V });

// ─── The checks of a spec file ────────────────────────────────────────────────

/** A spec file at `formatVersion` with the new type and a migration 1 → 2 with these steps. */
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

function issuesOf(spec: Json): SpecIssue[] {
  const result = parseSpec(spec);
  if (result.ok) throw new Error('should have failed');
  return result.issues.map(({ path, message }) => ({ path, message }));
}

const M0 = 'migrations[0]';
const paths = (spec: Json): string[] => issuesOf(spec).map((i) => i.path);

describe('custom-columns and section-rows: the checks', () => {
  it('accepts both steps from the format of the new keys', () => {
    const spec = file(V, CUSTOM, SECTIONS);
    const parsed = parseSpec(spec);
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
    expect(jsonValidator.safeParse(spec).success).toBe(true);
  });

  it.each([CUSTOM, SECTIONS])('$op is refused below the version', (step) => {
    const issues = issuesOf(file(V - 1, step));
    expect(issues).toContainEqual({
      path: `${M0}.steps[0].op`,
      message: `only allowed with formatVersion ${V}`,
    });
  });

  it('a listed column that still exists in the new table is refused', () => {
    expect(paths(file(V, { ...CUSTOM, columns: ['key', 'required'] }))).toContain(
      `${M0}.steps[0].columns[0]`,
    );
  });

  it('a column listed twice is refused', () => {
    expect(
      paths(
        file(V, {
          ...CUSTOM,
          columns: ['type', { key: 'type', type: 'boolean', true: 'x' }],
        }),
      ),
    ).toContain(`${M0}.steps[0].columns[1]`);
  });

  it('the field must be a table of the new version with customColumns', () => {
    const noFlag = file(V, CUSTOM);
    delete noFlag.layers[0].annotationTypes[0].fields[1].customColumns;
    expect(paths(noFlag)).toContain(`${M0}.steps[0].field`);
    expect(paths(file(V, { ...CUSTOM, field: 'label' }))).toContain(
      `${M0}.steps[0].field`,
    );
    expect(paths(file(V, { ...CUSTOM, field: 'nope' }))).toContain(
      `${M0}.steps[0].field`,
    );
  });

  it('section-rows needs sections: true on the field (required)', () => {
    const noSections = file(V, SECTIONS);
    delete noSections.layers[0].annotationTypes[0].fields[1].sections;
    expect(paths(noSections)).toContain(`${M0}.steps[0].field`);
  });

  it('section-rows: the column must be a column of the new table', () => {
    expect(paths(file(V, { ...SECTIONS, column: 'gone' }))).toContain(
      `${M0}.steps[0].column`,
    );
  });

  it.each([
    ['empty columns', { ...CUSTOM, columns: [] }, 'columns'],
    [
      'a boolean without its text',
      { ...CUSTOM, columns: [{ key: 'required', type: 'boolean' }] },
      'columns[0]',
    ],
    [
      'a column type other than boolean',
      { ...CUSTOM, columns: [{ key: 'required', type: 'number', true: 'x' }] },
      'columns[0]',
    ],
    ['an empty prefix', { ...SECTIONS, prefix: '' }, 'prefix'],
    [
      'a missing column',
      { op: 'section-rows', type: 'button', field: 'rows', prefix: '## ' },
      'column',
    ],
  ])('shape: %s', (_name, step, path) => {
    const spec = file(V, step as Json);
    expect(paths(spec)).toContain(`${M0}.steps[0].${path}`);
    expect(jsonValidator.safeParse(spec).success).toBe(false);
  });

  it('refuses an unknown key', () => {
    expect(paths(file(V, { ...CUSTOM, extra: 1 }))).toContain(`${M0}.steps[0]`);
  });
});

// ─── The coverage of the removed columns ─────────────────────────────────────

describe('custom-columns covers the removed-field of its columns', () => {
  const breaks = (n: Spec) =>
    diffSpecs(oldSpec(), n)
      .filter((c) => c.kind === 'breaking' && c.code === 'removed-field')
      .map((c) => c.fieldKey)
      .sort();

  it('without the step the columns are missing a migration', () => {
    const n = next(SECTIONS);
    expect(breaks(n)).toEqual(['rows.required', 'rows.size', 'rows.type']);
    expect(
      missingMigrations(oldSpec(), n)
        .map((c) => c.fieldKey)
        .sort(),
    ).toEqual(['rows.required', 'rows.size', 'rows.type']);
  });

  it('the listed columns are covered, the others are not', () => {
    const n = next(CUSTOM);
    expect(missingMigrations(oldSpec(), n).map((c) => c.fieldKey)).toEqual(['rows.size']);
    const change = diffSpecs(oldSpec(), n).find((c) => c.fieldKey === 'rows.type');
    expect(change && migrationFor(n, 1, change)).toEqual(CUSTOM);
  });

  it('listing every removed column leaves nothing missing', () => {
    const all: SpecMigrationStep = {
      ...CUSTOM,
      columns: ['type', 'required', 'size'],
    } as SpecMigrationStep;
    expect(missingMigrations(oldSpec(), next(all))).toEqual([]);
  });

  it('a column of another field or type is not covered', () => {
    const other: SpecMigrationStep = { ...CUSTOM, field: 'other' } as SpecMigrationStep;
    expect(missingMigrations(oldSpec(), next(other)).length).toBe(3);
  });
});

// ─── What the steps do to the data ───────────────────────────────────────────

const project = (annotations: { id: string; values?: TypedValues }[]): Project =>
  libProject(
    oldSpec(),
    annotations.map((a) => ({ ...a, type: 'button' })),
  );

const run = (p: Project, ...steps: SpecMigrationStep[]) =>
  runLibraryMigrations(p, next(...steps), 1, { newId: idGen('N') });

const DATA: TypedValues = {
  rows: [
    row('r1', { key: 'a', value: '1', type: 'text', required: 'yes' }),
    row('r2', { key: 'b', value: '2', type: 'number', required: 'no' }),
    row('r3', { key: 'c', size: 4 }),
  ],
};

describe('custom-columns: what it does', () => {
  it('writes the columns: the new declared ones, then the listed ones with data, in the step order', () => {
    const out = run(project([{ id: 'A1', values: DATA }]), CUSTOM);
    expect(annotationOf(out.project, 'A1').columns).toEqual({
      rows: [
        { id: 'key', name: 'Key', type: 'string' },
        { id: 'value', name: 'value', type: 'string' },
        { id: 'type', name: 'Kind', type: 'string' },
        { id: 'required', name: 'required', type: 'boolean' },
      ],
    });
  });

  it('keeps the cells under their key; an enum becomes text, the boolean follows the text', () => {
    const out = run(project([{ id: 'A1', values: DATA }]), CUSTOM);
    expect(annotationOf(out.project, 'A1').values?.rows).toEqual([
      row('r1', { key: 'a', value: '1', type: 'text', required: true }),
      row('r2', { key: 'b', value: '2', type: 'number', required: false }),
      row('r3', { key: 'c', size: 4 }),
    ]);
  });

  it('a number column stays a number; a listed column with no data is not added', () => {
    const p = project([
      { id: 'A1', values: { rows: [row('r1', { key: 'a', size: 3 })] } },
    ]);
    const columns = { ...CUSTOM, columns: ['type', 'size'] } as SpecMigrationStep;
    const out = run(p, columns);
    expect(
      annotationOf(out.project, 'A1').columns?.rows?.map((c) => [c.id, c.type]),
    ).toEqual([
      ['key', 'string'],
      ['value', 'string'],
      ['size', 'number'],
    ]);
  });

  it('an annotation with no data in the listed columns gets no entry and stays the same object', () => {
    const p = project([
      { id: 'A1', values: { rows: [row('r1', { key: 'a', value: 'x' })] } },
      { id: 'A2' },
    ]);
    const out = run(p, CUSTOM);
    expect(annotationOf(out.project, 'A1')).toBe(annotationOf(p, 'A1'));
    expect(annotationOf(out.project, 'A2')).toBe(annotationOf(p, 'A2'));
    expect(out.steps[0]).toMatchObject({ annotations: 0, values: 0 });
  });

  it('an empty boolean cell is absent, any other text is false', () => {
    const p = project([
      {
        id: 'A1',
        values: {
          rows: [
            row('r1', { key: 'a', required: '' }),
            row('r2', { key: 'b', required: 'maybe' }),
            row('r3', { key: 'c', required: 'yes' }),
          ],
        },
      },
    ]);
    const out = run(p, CUSTOM);
    expect(annotationOf(out.project, 'A1').values?.rows).toEqual([
      row('r1', { key: 'a' }),
      row('r2', { key: 'b', required: false }),
      row('r3', { key: 'c', required: true }),
    ]);
  });

  it('reports the annotations that got columns and the cells it converted', () => {
    const p = project([
      { id: 'A1', values: DATA },
      { id: 'A2', values: { rows: [row('r1', { key: 'a', type: 'text' })] } },
      { id: 'A3' },
    ]);
    const out = run(p, CUSTOM);
    expect(out.steps[0]).toMatchObject({ annotations: 2, values: 2, losses: [] });
  });

  it('rewrites the styles of the type like an annotation', () => {
    const style: Style = {
      id: 'S1',
      name: 'S1',
      type: { specId: 'lib', typeId: 'button' },
      values: { rows: [row('r1', { key: 'a', required: 'yes' })] },
    };
    const p: Project = { ...project([{ id: 'A1' }]), styles: [style] };
    const out = run(p, CUSTOM);
    const moved = out.project.styles?.[0];
    expect(moved?.values.rows).toEqual([row('r1', { key: 'a', required: true })]);
    expect(moved?.columns?.rows?.map((c) => c.id)).toEqual(['key', 'value', 'required']);
  });

  it('does not touch another specialization or type', () => {
    const p = project([{ id: 'A1', values: DATA }]);
    const other = run(p, { ...CUSTOM, type: 'badge' } as SpecMigrationStep);
    expect(annotationOf(other.project, 'A1')).toBe(annotationOf(p, 'A1'));
  });

  it('is part of a whole update: the library turns the table on without losing data', () => {
    const p = project([{ id: 'A1', values: DATA }]);
    const all = { ...CUSTOM, columns: [...CUSTOM.columns, 'size'] } as SpecMigrationStep;
    const updated = updateSpecialization(p, next(all, SECTIONS), {
      newId: idGen('U'),
    });
    const a = annotationOf(updated, 'A1');
    expect(a.columns?.rows?.map((c) => c.id)).toEqual([
      'key',
      'value',
      'type',
      'required',
      'size',
    ]);
    expect((a.values?.rows as unknown[]).length).toBe(3);
  });
});

describe('section-rows: what it does', () => {
  const sectioned: TypedValues = {
    rows: [
      row('r1', { key: '## Group  ' }),
      row('r2', { key: 'a', value: '1' }),
      row('r3', { key: '## Mixed', value: 'filled' }),
      row('r4', { key: '##no space' }),
      row('r5', { key: '## ' }),
    ],
  };

  it('turns a prefixed row with no other cell into a section row, trimmed', () => {
    const out = run(project([{ id: 'A1', values: sectioned }]), SECTIONS);
    expect(annotationOf(out.project, 'A1').values?.rows).toEqual([
      { _id: 'r1', _section: 'Group' },
      row('r2', { key: 'a', value: '1' }),
      row('r3', { key: '## Mixed', value: 'filled' }),
      row('r4', { key: '##no space' }),
      row('r5', { key: '## ' }),
    ]);
  });

  it('a row with other cells filled stays a data row; an empty title is not a section', () => {
    const out = run(project([{ id: 'A1', values: sectioned }]), SECTIONS);
    const rows = annotationOf(out.project, 'A1').values?.rows as { _section?: string }[];
    expect(rows.filter((r) => r._section !== undefined)).toHaveLength(1);
  });

  it('rewrites the rows of a style too, and counts annotations and rows', () => {
    const style: Style = {
      id: 'S1',
      name: 'S1',
      type: { specId: 'lib', typeId: 'button' },
      values: { rows: [row('r1', { key: '## Head' }), row('r2', { key: 'x' })] },
    };
    const p: Project = {
      ...project([{ id: 'A1', values: sectioned }, { id: 'A2' }]),
      styles: [style],
    };
    const out = run(p, SECTIONS);
    expect(out.project.styles?.[0]?.values.rows).toEqual([
      { _id: 'r1', _section: 'Head' },
      row('r2', { key: 'x' }),
    ]);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 1, losses: [] });
  });

  it('runs after custom-columns on the same rows', () => {
    const out = run(
      project([
        {
          id: 'A1',
          values: { rows: [...(sectioned.rows as never[]), ...(DATA.rows as never[])] },
        },
      ]),
      CUSTOM,
      SECTIONS,
    );
    const a = annotationOf(out.project, 'A1');
    expect(a.columns?.rows).toHaveLength(4);
    expect((a.values?.rows as { _section?: string }[])[0]).toEqual({
      _id: 'r1',
      _section: 'Group',
    });
  });
});
