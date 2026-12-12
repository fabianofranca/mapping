// Stage #5100, B1 (decision 6): a `map-values` step may carry a field that became `color` (it was an `enum`).
// Every target must be `#RRGGBB`; the step covers the `field-type` break; an old value it does not list stays stored
// (the invalid-color pending item, no loss); style values are rewritten like an annotation's.
import { describe, expect, it } from 'vitest';
import {
  SPEC_FIELD_RESOURCES_FORMAT_VERSION,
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
import { idGen } from './specFixtures';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const V = SPEC_FIELD_RESOURCES_FORMAT_VERSION;

/** The button of `libSpec` with `style` as a `color` field (it was an enum of `primary`/`text`). */
const colorButton = () =>
  buttonType({
    fields: buttonType().fields.map((f) =>
      f.key === 'style' ? { key: 'style', type: 'color' as const } : f,
    ),
  });

const MAP: SpecMigrationStep = {
  op: 'map-values',
  type: 'button',
  field: 'style',
  values: { primary: '#112233', text: '#445566' },
};

function nextWith(step: SpecMigrationStep): Spec {
  return libSpec(
    2,
    { c: [colorButton(), badgeType()], e: [chipType()] },
    { formatVersion: V, migrations: [{ from: 1, to: 2, steps: [step] }] },
  );
}

/** A raw spec (v1 → v2) for the parser: `style` is a color in this version. */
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
              { key: 'style', type: 'color' },
              { key: 'kind', type: 'enum', options: ['a', 'b'] },
              { key: 'size', type: 'number' },
              {
                key: 'rows',
                type: 'table',
                columns: [{ key: 'shade', type: 'color' }],
              },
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

describe('map-values into a color field: validation', () => {
  it('accepts a color field with #RRGGBB targets', () => {
    const result = parseSpec(raw(map('style', { primary: '#112233', text: '#aabbcc' })));
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('accepts a color table column', () => {
    const result = parseSpec(raw(map('rows.shade', { a: '#112233' })));
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('refuses a target that is not #RRGGBB, at the value', () => {
    const list = problems(raw(map('style', { primary: '#112233', text: 'blue' })));
    expect(list).toContainEqual({
      path: 'migrations[0].steps[0].values.text',
      message: '"blue" is not a #RRGGBB color',
    });
  });

  it('still refuses a field that is neither an enum nor a color', () => {
    const list = problems(raw(map('size', { a: '#112233' })));
    expect(list.map((i) => i.path)).toContain('migrations[0].steps[0].field');
  });

  it('below the version a color field is not a map-values target', () => {
    const list = problems(raw(map('style', { primary: '#112233' }), V - 1));
    expect(list.map((i) => i.path)).toContain('migrations[0].steps[0].field');
  });

  it('an enum field keeps its rule (targets are options)', () => {
    const ok = parseSpec(raw(map('kind', { x: 'a' })));
    expect(ok.ok).toBe(true);
    const bad = problems(raw(map('kind', { x: 'z' })));
    expect(bad.map((i) => i.path)).toContain('migrations[0].steps[0].values.x');
  });
});

describe('map-values into a color field: the version contract', () => {
  const previous = libSpec(1);
  const change = (next: Spec) =>
    diffSpecs(previous, next).find(
      (c) => c.code === 'field-type' && c.fieldKey === 'style',
    )!;

  it('covers the field-type break of an enum that became a color', () => {
    const next = nextWith(MAP);
    expect(change(next).kind).toBe('breaking');
    expect(migrationFor(next, 1, change(next))).toEqual(MAP);
    expect(missingMigrations(previous, next)).toEqual([]);
  });

  it('does not cover a field-type break of another change (number to color)', () => {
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
    const next = nextWith(MAP);
    const c = diffSpecs(before, next).find(
      (x) => x.code === 'field-type' && x.fieldKey === 'style',
    )!;
    expect(migrationFor(next, 1, c)).toBeUndefined();
  });

  it('a fill-field still covers a field-type break, as before', () => {
    const fill: SpecMigrationStep = {
      op: 'fill-field',
      type: 'button',
      field: 'style',
      default: '#112233',
    };
    const next = nextWith(fill);
    expect(migrationFor(next, 1, change(next))).toEqual(fill);
  });
});

describe('map-values into a color field: the run', () => {
  const run = (p: Project, next: Spec) =>
    runLibraryMigrations(p, next, 1, { newId: idGen('N') });

  it('rewrites the values and leaves an unlisted one stored (a pending item, no loss)', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { style: 'primary' } },
      { id: 'B2', type: 'button', values: { style: 'text' } },
      { id: 'B3', type: 'button', values: { style: 'odd' } },
      { id: 'B4', type: 'button', values: { style: null } },
    ]);
    const out = run(p, nextWith(MAP));
    expect(valuesOf(out.project, 'B1').style).toBe('#112233');
    expect(valuesOf(out.project, 'B2').style).toBe('#445566');
    expect(valuesOf(out.project, 'B3').style).toBe('odd');
    expect(valuesOf(out.project, 'B4').style).toBeNull();
    expect(out.steps[0]).toMatchObject({ annotations: 2, values: 2 });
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
      styles: [style('S1', { style: 'primary' }), style('S2', { style: 'odd' })],
    };
    const out = run(p, nextWith(MAP));
    expect((out.project.styles ?? []).map((s) => s.values.style)).toEqual([
      '#112233',
      'odd',
    ]);
  });
});
