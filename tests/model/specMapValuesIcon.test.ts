// Stage #5319, A1 (decision 11a): a `map-values` step may carry a field that became `icon` (it was a `string` or an
// `enum`). Every target must be an icon name; the step covers the `field-type` break; an old value it does not list
// stays stored (the invalid-value pending item, no loss); style values and table rows are rewritten like an
// annotation's. Below `SPEC_VALUE_MAPPING_FORMAT_VERSION` the step is `only allowed with formatVersion N`.
import { describe, expect, it } from 'vitest';
import {
  SPEC_VALUE_MAPPING_FORMAT_VERSION,
  checkSimpleValue,
  diffSpecs,
  migrationFor,
  missingMigrations,
  parseSpec,
  runLibraryMigrations,
  type Project,
  type Spec,
  type SpecMigrationStep,
  type Style,
} from '../../src/model';
import {
  badgeType,
  buttonType,
  chipType,
  libProject,
  libSpec,
  valuesOf,
} from './libraryMigrationFixtures';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { idGen } from './specFixtures';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const V = SPEC_VALUE_MAPPING_FORMAT_VERSION;

/** The button of `libSpec` with `style` (it was an enum) and `label` (it was a string) as `icon` fields. */
const iconButton = (keys: readonly string[] = ['style', 'label']) =>
  buttonType({
    fields: buttonType().fields.map((f) =>
      keys.includes(f.key)
        ? {
            key: f.key,
            type: 'icon' as const,
            ...(f.key === 'label' ? { tags: ['x'] } : {}),
          }
        : f,
    ),
  });

const MAP_ENUM: SpecMigrationStep = {
  op: 'map-values',
  type: 'button',
  field: 'style',
  values: { primary: 'check', text: 'close', Rocket: 'rocket_launch' },
};

/** `libSpec(1)` whose `style` enum has options that are not icon names (an enum of icon names changes losslessly). */
const previousEnum = () =>
  libSpec(1, {
    c: [
      buttonType({
        fields: buttonType().fields.map((f) =>
          f.key === 'style'
            ? {
                key: 'style',
                type: 'enum' as const,
                options: ['primary', 'text', 'Rocket'],
              }
            : f,
        ),
      }),
      badgeType(),
    ],
    e: [chipType()],
  });

const MAP_STRING: SpecMigrationStep = {
  op: 'map-values',
  type: 'button',
  field: 'label',
  values: { Rocket: 'rocket_launch' },
};

function nextWith(step: SpecMigrationStep, keys?: readonly string[]): Spec {
  return libSpec(
    2,
    { c: [iconButton(keys), badgeType()], e: [chipType()] },
    { formatVersion: V, migrations: [{ from: 1, to: 2, steps: [step] }] },
  );
}

/** A raw spec (v1 → v2) for the parser: `glyph`, a table column and an object field are `icon` fields. */
function raw(step: unknown, formatVersion: number = V): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'lib',
    name: 'Lib',
    version: 2,
    layers: [
      {
        id: 'c',
        name: 'C',
        color: '#112233',
        annotationTypes: [
          {
            id: 'button',
            name: 'Button',
            fields: [
              { key: 'glyph', type: 'icon' },
              { key: 'kind', type: 'enum', options: ['a', 'b'] },
              { key: 'size', type: 'number' },
              { key: 'rows', type: 'table', columns: [{ key: 'mark', type: 'icon' }] },
              { key: 'group', type: 'object', fields: [{ key: 'inner', type: 'icon' }] },
            ],
          },
        ],
      },
    ],
    migrations: [{ from: 1, to: 2, steps: [step] }],
  };
}

const map = (field: string, values: Record<string, string>) => ({
  op: 'map-values',
  type: 'button',
  field,
  values,
});

function problems(spec: Json): { path: string; message: string }[] {
  const result = parseSpec(spec);
  return result.ok ? [] : result.issues.map(({ path, message }) => ({ path, message }));
}

describe('map-values into an icon field: validation', () => {
  it('accepts an icon field with icon-name targets (including a pack icon)', () => {
    const result = parseSpec(
      raw(map('glyph', { Rocket: 'rocket_launch', Gear: 'brand:cog' })),
    );
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('accepts an icon table column and an inner field of an object, by its dotted path', () => {
    for (const field of ['rows.mark', 'group.inner']) {
      const result = parseSpec(raw(map(field, { a: 'check' })));
      expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
    }
  });

  it('refuses a target that is not an icon name, at the target', () => {
    const list = problems(raw(map('glyph', { a: 'check', b: 'Not An Icon!' })));
    expect(list).toEqual([
      {
        path: 'migrations[0].steps[0].values.b',
        message: '"Not An Icon!" is not an icon name',
      },
    ]);
  });

  it('is valid on an icon field that did not change type (a library can rename icons)', () => {
    const result = parseSpec(raw(map('glyph', { add: 'plus' })));
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('still refuses a field that is neither an enum nor an icon', () => {
    const list = problems(raw(map('size', { a: 'check' })));
    expect(list.map((i) => i.path)).toContain('migrations[0].steps[0].field');
  });

  it(`below formatVersion ${V} an icon field is \`only allowed with formatVersion ${V}\`, at the field`, () => {
    const list = problems(raw(map('glyph', { a: 'check' }), V - 1));
    expect(list).toContainEqual({
      path: 'migrations[0].steps[0].field',
      message: `only allowed with formatVersion ${V}`,
    });
  });

  it('an enum field keeps its rule (targets are options)', () => {
    expect(parseSpec(raw(map('kind', { x: 'a' }))).ok).toBe(true);
    const bad = problems(raw(map('kind', { x: 'z' })));
    expect(bad.map((i) => i.path)).toContain('migrations[0].steps[0].values.x');
  });
});

describe('map-values into an icon field: the version contract', () => {
  const previous = libSpec(1);
  const change = (next: Spec, key: string) =>
    diffSpecs(previous, next).find((c) => c.code === 'field-type' && c.fieldKey === key)!;

  it('covers the field-type break of an enum that became an icon', () => {
    const before = previousEnum();
    const next = nextWith(MAP_ENUM, ['style']);
    const c = diffSpecs(before, next).find(
      (x) => x.code === 'field-type' && x.fieldKey === 'style',
    )!;
    expect(c.kind).toBe('breaking');
    expect(migrationFor(next, 1, c)).toEqual(MAP_ENUM);
    expect(missingMigrations(before, next)).toEqual([]);
  });

  it('an enum of icon names that became an icon is lossless and needs no step', () => {
    const next = nextWith(MAP_STRING);
    const c = diffSpecs(previous, next).find((x) => x.fieldKey === 'style')!;
    expect(c).toMatchObject({ kind: 'additive', code: 'enum-to-icon' });
  });

  it('covers the field-type break of a string that became an icon', () => {
    const next = nextWith(MAP_STRING);
    expect(change(next, 'label').kind).toBe('breaking');
    expect(migrationFor(next, 1, change(next, 'label'))).toEqual(MAP_STRING);
  });

  it('does not cover a field-type break of another change (number to icon)', () => {
    const before = libSpec(1, {
      c: [
        buttonType({
          fields: [
            { key: 'label', type: 'string', tags: ['x'] },
            { key: 'style', type: 'number' },
          ],
        }),
        badgeType(),
      ],
    });
    const next = nextWith(MAP_ENUM);
    const c = diffSpecs(before, next).find(
      (x) => x.code === 'field-type' && x.fieldKey === 'style',
    )!;
    expect(migrationFor(next, 1, c)).toBeUndefined();
  });
});

describe('map-values into an icon field: the run', () => {
  const run = (p: Project, next: Spec) =>
    runLibraryMigrations(p, next, 1, { newId: idGen('N') });

  it('rewrites the values; an unlisted one stays stored as invalid-value and is no loss', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { style: 'primary' } },
      { id: 'B2', type: 'button', values: { style: 'text' } },
      { id: 'B3', type: 'button', values: { style: 'Gear' } },
      { id: 'B4', type: 'button', values: { style: null } },
    ]);
    const out = run(p, nextWith(MAP_ENUM));
    expect(valuesOf(out.project, 'B1').style).toBe('check');
    expect(valuesOf(out.project, 'B2').style).toBe('close');
    expect(valuesOf(out.project, 'B3').style).toBe('Gear');
    expect(valuesOf(out.project, 'B4').style).toBeNull();
    expect(out.steps[0]).toMatchObject({ annotations: 2, values: 2 });
    expect(out.losses).toEqual([]);
    expect(checkSimpleValue({ key: 'style', type: 'icon' }, 'Gear')).toBe(
      'invalid-value',
    );
  });

  it('rewrites a string field that became an icon, keeping an icon name as it is', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'Rocket' } },
      { id: 'B2', type: 'button', values: { label: 'check' } },
    ]);
    const out = run(p, nextWith(MAP_STRING));
    expect(valuesOf(out.project, 'B1').label).toBe('rocket_launch');
    expect(valuesOf(out.project, 'B2').label).toBe('check');
    expect(out.losses).toEqual([]);
  });

  it('rewrites the style values like an annotation’s', () => {
    const style = (id: string, values: Style['values']): Style => ({
      id,
      name: id,
      type: { specId: 'lib', typeId: 'button' },
      values,
    });
    const p: Project = {
      ...libProject(libSpec(1), [{ id: 'B1', type: 'button' }]),
      styles: [style('S1', { style: 'primary' }), style('S2', { style: 'Gear' })],
    };
    const out = run(p, nextWith(MAP_ENUM));
    expect((out.project.styles ?? []).map((s) => s.values.style)).toEqual([
      'check',
      'Gear',
    ]);
  });

  it('rewrites the cells of a table column', () => {
    const rowsStep: SpecMigrationStep = {
      op: 'map-values',
      type: 'button',
      field: 'rows.kind',
      values: { a: 'check', b: 'close' },
    };
    const iconRows = buttonType({
      fields: buttonType().fields.map((f) =>
        f.key === 'rows' && f.type === 'table'
          ? {
              ...f,
              columns: f.columns.map((c) =>
                c.key === 'kind' ? { key: 'kind', type: 'icon' as const } : c,
              ),
            }
          : f,
      ),
    });
    const next = libSpec(
      2,
      { c: [iconRows, badgeType()], e: [chipType()] },
      { formatVersion: V, migrations: [{ from: 1, to: 2, steps: [rowsStep] }] },
    );
    const p = libProject(libSpec(1), [
      {
        id: 'B1',
        type: 'button',
        values: {
          rows: [
            { _id: 'r1', col: 'x', kind: 'a' },
            { _id: 'r2', col: 'y', kind: 'b' },
            { _id: 'r3', col: 'z', kind: 'Rocket' },
          ],
        },
      },
    ]);
    const out = run(p, next);
    const rows = valuesOf(out.project, 'B1').rows as { kind: string }[];
    expect(rows.map((r) => r.kind)).toEqual(['check', 'close', 'Rocket']);
    expect(out.losses).toEqual([]);
  });
});

describe('map-values into an icon: validate_library with the previous version', () => {
  it('gives no optionNotInVersion warning for a string (or icon) that became an icon', () => {
    const json = (version: number, field: Json, migrations?: Json[]): LibraryFile => ({
      path: 'icons.spec.json',
      text: JSON.stringify({
        format: 'mapping-spec',
        formatVersion: V,
        id: 'icons',
        name: 'Icons',
        version,
        layers: [
          {
            id: 'c',
            name: 'C',
            color: '#112233',
            annotationTypes: [{ id: 't', name: 'T', fields: [field] }],
          },
        ],
        ...(migrations ? { migrations } : {}),
      }),
    });
    const oldSpec = parseSpec(
      JSON.parse(json(1, { key: 'glyph', type: 'string' }).text ?? ''),
    );
    if (!oldSpec.ok) throw new Error(oldSpec.errors.join('\n'));
    const next = json(2, { key: 'glyph', type: 'icon' }, [
      {
        from: 1,
        to: 2,
        steps: [{ op: 'map-values', type: 't', field: 'glyph', values: { plus: 'add' } }],
      },
    ]);
    const report = validateLibrary({ files: [next], previous: oldSpec.spec });
    expect(report.issues.filter((i) => i.code === 'library.optionNotInVersion')).toEqual(
      [],
    );
  });
});
