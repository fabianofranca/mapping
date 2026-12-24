import { describe, expect, it } from 'vitest';
import {
  runLibraryMigrations,
  specializationUpdateImpact,
  updateSpecialization,
  type Annotation,
  type JsonValue,
  type Project,
  type Spec,
  type SpecMigrationStep,
  type Style,
  type TypedValues,
} from '../../src/model';
import {
  annotationOf,
  badgeType,
  buttonType,
  chipType,
  libProject,
  libSpec,
  row,
  setRaw,
  valuesOf,
} from './libraryMigrationFixtures';
import { nestedProject, nestedSpec, type Raw } from './nestedFixtures';
import { objectProject, objectSpec, type Raw as ObjectRaw } from './objectFixtures';
import { idGen } from './specFixtures';

// Pure execution of the `migrations` (`runLibraryMigrations`): one test per step, the chaining of
// two versions, the broken chain and the no-effect step. The whole update (layers, contract,
// impact) is in libraryUpdate.test.ts.

/** `next` v2 with the given steps in a 1 → 2 entry. */
function nextWith(...steps: SpecMigrationStep[]): Spec {
  return libSpec(2, undefined, { migrations: [{ from: 1, to: 2, steps }] });
}

function run(p: Project, next: Spec, from = 1) {
  return runLibraryMigrations(p, next, from, { newId: idGen('N') });
}

const ref = (annotationId: string, key: string, rowId?: string): JsonValue =>
  rowId === undefined ? { annotationId, key } : { annotationId, key, rowId };

describe('rename-type', () => {
  it('swaps the typeId, keeps the layer and leaves the other annotations as they are', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'G1', type: 'badge' },
    ]);
    const out = run(p, nextWith({ op: 'rename-type', from: 'button', to: 'cta' }));
    expect(annotationOf(out.project, 'B1').type).toEqual({
      specId: 'lib',
      typeId: 'cta',
    });
    expect(annotationOf(out.project, 'B1').layerId).toBe(annotationOf(p, 'B1').layerId);
    expect(annotationOf(out.project, 'G1')).toBe(annotationOf(p, 'G1'));
    expect(out.steps).toHaveLength(1);
    expect(out.steps[0]).toMatchObject({ from: 1, to: 2, index: 0, annotations: 1 });
    expect(out.losses).toEqual([]);
  });
});

describe('remove-type', () => {
  it('convert: becomes free with the values as pairs; the rest does not change', () => {
    const p = libProject(libSpec(1), [
      { id: 'G1', type: 'badge', values: { text: 'new' } },
      { id: 'B1', type: 'button', values: { label: 'OK' } },
    ]);
    const out = run(p, nextWith({ op: 'remove-type', type: 'badge', mode: 'convert' }));
    const free = annotationOf(out.project, 'G1');
    expect(free.type).toBeNull();
    expect(free.values).toBeNull();
    expect(free.name).toBe('Badge');
    expect(free.entries.map((e) => [e.key, e.value])).toEqual([['text', 'new']]);
    expect(annotationOf(out.project, 'B1')).toBe(annotationOf(p, 'B1'));
    expect(out.steps[0]).toMatchObject({ annotations: 1, converted: 1, deleted: 0 });
    expect(out.losses).toEqual([]);
  });

  it('delete: removes the annotation and the linked ones, one loss per deleted one', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'C1', type: 'chip', parent: 'B1' },
      { id: 'G1', type: 'badge' },
    ]);
    const out = run(p, nextWith({ op: 'remove-type', type: 'button', mode: 'delete' }));
    expect(out.project.annotations.map((a) => a.id)).toEqual(['G1']);
    expect(out.steps[0]).toMatchObject({ annotations: 1, deleted: 2, converted: 0 });
    expect(out.losses).toEqual([
      { reason: 'removed-type', annotationId: 'B1', markingId: 'M1', typeId: 'button' },
      { reason: 'removed-type', annotationId: 'C1', markingId: 'M1', typeId: 'chip' },
    ]);
  });

  it('delete: a free linked one leaves with an empty typeId', () => {
    let p = libProject(libSpec(1), [{ id: 'B1', type: 'button' }]);
    const free: Annotation = {
      id: 'F1',
      markingId: 'M1',
      layerId: 'L1',
      name: null,
      parentAnnotationId: 'B1',
      parentRole: null,
      type: null,
      values: null,
      entries: [],
    };
    p = { ...p, annotations: [...p.annotations, free] };
    const out = run(p, nextWith({ op: 'remove-type', type: 'button', mode: 'delete' }));
    expect(out.project.annotations).toEqual([]);
    expect(out.losses.map((l) => [l.annotationId, l.typeId])).toEqual([
      ['B1', 'button'],
      ['F1', ''],
    ]);
  });
});

describe('rename-field', () => {
  it('moves the value to the new key and preserves the others', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK', size: 3 } },
    ]);
    const out = run(
      p,
      nextWith({ op: 'rename-field', type: 'button', from: 'label', to: 'title' }),
    );
    const values = valuesOf(out.project, 'B1');
    expect(values.title).toBe('OK');
    expect('label' in values).toBe(false);
    expect(values.size).toBe(3);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 1, refs: 0 });
    expect(out.losses).toEqual([]);
  });

  it('campo ausente: nada muda', () => {
    const p = libProject(libSpec(1), [{ id: 'B1', type: 'button' }]);
    const out = run(
      p,
      nextWith({ op: 'rename-field', type: 'button', from: 'nope', to: 'title' }),
    );
    expect(out.project).toBe(p);
    expect(out.steps[0]).toMatchObject({ annotations: 0, values: 0 });
  });

  it('occupied and different destination: overwrites with a loss; same or empty origin: no loss', () => {
    let p = libProject(libSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'B2', type: 'button' },
      { id: 'B3', type: 'button' },
    ]);
    p = setRaw(p, 'B1', { label: 'new', title: 'old' });
    p = setRaw(p, 'B2', { label: '', title: 'stays' });
    p = setRaw(p, 'B3', { label: 'same', title: 'same' });
    const out = run(
      p,
      nextWith({ op: 'rename-field', type: 'button', from: 'label', to: 'title' }),
    );
    expect(valuesOf(out.project, 'B1')).toEqual({ title: 'new' });
    expect(valuesOf(out.project, 'B2')).toEqual({ title: 'stays' });
    expect(valuesOf(out.project, 'B3')).toEqual({ title: 'same' });
    expect(out.losses).toEqual([
      {
        reason: 'overwritten-value',
        annotationId: 'B1',
        markingId: 'M1',
        typeId: 'button',
        field: 'title',
        value: 'old',
      },
    ]);
  });

  it('column of the same table: renames the key in each row', () => {
    const p = libProject(libSpec(1), [
      {
        id: 'B1',
        type: 'button',
        values: {
          rows: [
            row('r1', { col: 'x', kind: 'a' }),
            row('r2', { col: 'y', kind: 'b', extra: 'old' }),
            row('r3', { kind: 'a' }),
          ],
        },
      },
    ]);
    const out = run(
      p,
      nextWith({
        op: 'rename-field',
        type: 'button',
        from: 'rows.col',
        to: 'rows.extra',
      }),
    );
    expect(valuesOf(out.project, 'B1').rows).toEqual([
      row('r1', { extra: 'x', kind: 'a' }),
      row('r2', { extra: 'y', kind: 'b' }),
      row('r3', { kind: 'a' }),
    ]);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 2 });
    expect(out.losses).toEqual([
      {
        reason: 'overwritten-value',
        annotationId: 'B1',
        markingId: 'M1',
        typeId: 'button',
        field: 'rows.extra',
        rowId: 'r2',
        value: 'old',
      },
    ]);
  });

  it('different shapes (column to field): the values of from leave with a loss', () => {
    const p = libProject(libSpec(1), [
      {
        id: 'B1',
        type: 'button',
        values: {
          rows: [
            row('r1', { col: 'x' }),
            row('r2', { col: '' }),
            row('r3', { col: 'z' }),
          ],
        },
      },
    ]);
    const out = run(
      p,
      nextWith({ op: 'rename-field', type: 'button', from: 'rows.col', to: 'label' }),
    );
    expect(valuesOf(out.project, 'B1').rows).toEqual([
      row('r1', {}),
      row('r2', {}),
      row('r3', {}),
    ]);
    expect(valuesOf(out.project, 'B1').label).toBeNull();
    expect(out.losses.map((l) => [l.reason, l.field, l.rowId, l.value])).toEqual([
      ['removed-field', 'rows.col', 'r1', 'x'],
      ['removed-field', 'rows.col', 'r3', 'z'],
    ]);
  });

  it('different tables: also removes the values of from', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { rows: [row('r1', { col: 'x' })] } },
    ]);
    const out = run(
      p,
      nextWith({ op: 'rename-field', type: 'button', from: 'rows.col', to: 'other.col' }),
    );
    expect(out.losses).toHaveLength(1);
    expect(out.losses[0]).toMatchObject({ reason: 'removed-field', rowId: 'r1' });
  });

  it('rewrites the field and row references, from any specialization', () => {
    let p = libProject(libSpec(1), [
      {
        id: 'B1',
        type: 'button',
        values: { label: 'OK', rows: [row('r1', { col: 'x' })] },
      },
      { id: 'B2', type: 'button', values: { label: 'another' } },
      { id: 'G1', type: 'badge', marking: 'M2' },
      { id: 'G2', type: 'badge', marking: 'M2' },
    ]);
    p = setRaw(p, 'G1', { target: ref('B1', 'label') });
    p = setRaw(p, 'G2', { target: ref('B1', 'rows', 'r1') });
    const foreign: Annotation = {
      ...annotationOf(p, 'G1'),
      id: 'X1',
      type: { specId: 'other', typeId: 'any' },
      values: {
        a: ref('B1', 'label'),
        b: ref('B2', 'label'),
        c: ref('B1', 'size'),
        d: { annotationId: 'B1', entryId: 'e1' },
        e: 'text',
      },
    };
    p = { ...p, annotations: [...p.annotations, foreign] };
    const out = run(
      p,
      nextWith(
        { op: 'rename-field', type: 'button', from: 'label', to: 'title' },
        { op: 'rename-field', type: 'button', from: 'rows', to: 'items' },
      ),
    );
    expect(valuesOf(out.project, 'G1').target).toEqual(ref('B1', 'title'));
    expect(valuesOf(out.project, 'G2').target).toEqual(ref('B1', 'items', 'r1'));
    expect(valuesOf(out.project, 'X1')).toEqual({
      a: ref('B1', 'title'),
      b: ref('B2', 'title'),
      c: ref('B1', 'size'),
      d: { annotationId: 'B1', entryId: 'e1' },
      e: 'text',
    });
    // B2 is also of the renamed type: the reference to it follows.
    expect(out.steps.map((s) => s.refs)).toEqual([3, 1]);
    // `annotations` counts only those of the step's type.
    expect(out.steps.map((s) => s.annotations)).toEqual([2, 2]);
    expect(out.losses).toEqual([]);
  });

  it('does not rewrite references of another type or another key', () => {
    let p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK' } },
      { id: 'G1', type: 'badge', values: { text: 'T' } },
      { id: 'G2', type: 'badge' },
    ]);
    p = setRaw(p, 'G2', { target: ref('G1', 'label') });
    const out = run(
      p,
      nextWith({ op: 'rename-field', type: 'button', from: 'label', to: 'title' }),
    );
    expect(valuesOf(out.project, 'G2').target).toEqual(ref('G1', 'label'));
    expect(out.steps[0]?.refs).toBe(0);
  });
});

describe('remove-field', () => {
  it('removes the key and loses only what was not empty', () => {
    let p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK', size: 2 } },
      { id: 'B2', type: 'button', values: { label: '' } },
      { id: 'B3', type: 'button' },
    ]);
    p = setRaw(p, 'B3', { size: 1 });
    const out = run(p, nextWith({ op: 'remove-field', type: 'button', field: 'label' }));
    expect(valuesOf(out.project, 'B1')).toEqual({ style: null, size: 2, rows: [] });
    expect('label' in valuesOf(out.project, 'B2')).toBe(false);
    expect(valuesOf(out.project, 'B3')).toEqual({ size: 1 });
    expect(out.steps[0]).toMatchObject({ annotations: 2, values: 2 });
    expect(out.losses).toEqual([
      {
        reason: 'removed-field',
        annotationId: 'B1',
        markingId: 'M1',
        typeId: 'button',
        field: 'label',
        value: 'OK',
      },
    ]);
  });

  it('a whole table with rows is a loss; an empty one is not', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { rows: [row('r1', { col: 'x' })] } },
      { id: 'B2', type: 'button' },
    ]);
    const out = run(p, nextWith({ op: 'remove-field', type: 'button', field: 'rows' }));
    expect(out.losses.map((l) => [l.annotationId, l.field])).toEqual([['B1', 'rows']]);
    expect(out.losses[0]?.value).toEqual([row('r1', { col: 'x' })]);
  });

  it('column: removes the cell of each row, with the loss per row', () => {
    const p = libProject(libSpec(1), [
      {
        id: 'B1',
        type: 'button',
        values: { rows: [row('r1', { col: 'x', kind: 'a' }), row('r2', { kind: 'b' })] },
      },
    ]);
    const out = run(
      p,
      nextWith({ op: 'remove-field', type: 'button', field: 'rows.col' }),
    );
    expect(valuesOf(out.project, 'B1').rows).toEqual([
      row('r1', { kind: 'a' }),
      row('r2', { kind: 'b' }),
    ]);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 1 });
    expect(out.losses).toEqual([
      {
        reason: 'removed-field',
        annotationId: 'B1',
        markingId: 'M1',
        typeId: 'button',
        field: 'rows.col',
        rowId: 'r1',
        value: 'x',
      },
    ]);
  });
});

describe('map-values', () => {
  it('swaps the old option; what is not in the map stays (pending item, not a loss)', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { style: 'primary' } },
      { id: 'B2', type: 'button', values: { style: 'text' } },
      { id: 'B3', type: 'button', values: { style: 'odd' } },
      { id: 'B4', type: 'button', values: { style: null } },
    ]);
    const out = run(
      p,
      nextWith({
        op: 'map-values',
        type: 'button',
        field: 'style',
        values: { primary: 'filled', toString: 'x' },
      }),
    );
    expect(valuesOf(out.project, 'B1').style).toBe('filled');
    expect(valuesOf(out.project, 'B2').style).toBe('text');
    expect(valuesOf(out.project, 'B3').style).toBe('odd');
    expect(valuesOf(out.project, 'B4').style).toBeNull();
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 1 });
    expect(out.losses).toEqual([]);
  });

  it('column: swaps the cell of each row', () => {
    const p = libProject(libSpec(1), [
      {
        id: 'B1',
        type: 'button',
        values: {
          rows: [
            row('r1', { kind: 'a' }),
            row('r2', { kind: 'b' }),
            row('r3', { kind: 'a' }),
          ],
        },
      },
    ]);
    const out = run(
      p,
      nextWith({
        op: 'map-values',
        type: 'button',
        field: 'rows.kind',
        values: { a: 'alpha' },
      }),
    );
    expect(valuesOf(out.project, 'B1').rows).toEqual([
      row('r1', { kind: 'alpha' }),
      row('r2', { kind: 'b' }),
      row('r3', { kind: 'alpha' }),
    ]);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 2 });
  });
});

describe('no-effect steps (CR #945, item 27)', () => {
  it('map-values with an identity mapping counts neither values nor annotations', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { style: 'primary' } },
    ]);
    const out = run(
      p,
      nextWith({
        op: 'map-values',
        type: 'button',
        field: 'style',
        values: { primary: 'primary' },
      }),
    );
    expect(out.steps[0]).toMatchObject({ annotations: 0, values: 0 });
    expect(out.project).toBe(p);
  });

  it('rename-field with from equal to to counts neither values nor annotations', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK' } },
    ]);
    const out = run(
      p,
      nextWith({ op: 'rename-field', type: 'button', from: 'label', to: 'label' }),
    );
    expect(out.steps[0]).toMatchObject({ annotations: 0, values: 0, refs: 0 });
    expect(valuesOf(out.project, 'B1').label).toBe('OK');
    expect(out.losses).toEqual([]);
  });
});

describe('fill-field', () => {
  const nextFill = (default_: string | number, field = 'size') =>
    libSpec(2, undefined, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [{ op: 'fill-field', type: 'button', field, default: default_ }],
        },
      ],
    });

  it('a linked field that follows its style is not empty: it stays following it', () => {
    let p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { size: null } },
      { id: 'B2', type: 'button', values: { size: null } },
    ]);
    const type = annotationOf(p, 'B1').type!;
    p = {
      ...p,
      styles: [{ id: 'st1', name: 'Big', type, values: { size: 7 } }],
      annotations: p.annotations.map((a) => (a.id === 'B1' ? { ...a, style: 'st1' } : a)),
    };
    const out = run(p, nextFill(1));
    expect(valuesOf(out.project, 'B1').size).toBeNull();
    expect(valuesOf(out.project, 'B2').size).toBe(1);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 1 });
  });

  it('empty or absent gets the default; a valid value stays', () => {
    let p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { size: null } },
      { id: 'B2', type: 'button', values: { size: 5 } },
      { id: 'B3', type: 'button' },
    ]);
    p = setRaw(p, 'B3', { label: 'no size' });
    const out = run(p, nextFill(1));
    expect(valuesOf(out.project, 'B1').size).toBe(1);
    expect(valuesOf(out.project, 'B2').size).toBe(5);
    expect(valuesOf(out.project, 'B3')).toEqual({ label: 'no size', size: 1 });
    expect(out.steps[0]).toMatchObject({ annotations: 2, values: 2 });
    expect(out.losses).toEqual([]);
  });

  it('a value that is not valid for the field type is swapped, with a loss', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { size: 'large' } },
    ]);
    const out = run(p, nextFill(1));
    expect(valuesOf(out.project, 'B1').size).toBe(1);
    expect(out.losses).toEqual([
      {
        reason: 'replaced-value',
        annotationId: 'B1',
        markingId: 'M1',
        typeId: 'button',
        field: 'size',
        value: 'large',
      },
    ]);
  });

  it('an unknown option stays (pending item, no loss)', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { style: 'odd' } },
      { id: 'B2', type: 'button', values: { style: null } },
    ]);
    const out = run(p, nextFill('text', 'style'));
    expect(valuesOf(out.project, 'B1').style).toBe('odd');
    expect(valuesOf(out.project, 'B2').style).toBe('text');
    expect(out.losses).toEqual([]);
  });

  it('column: fills the empty cells of each row and swaps the invalid ones', () => {
    const p = libProject(libSpec(1), [
      {
        id: 'B1',
        type: 'button',
        values: {
          rows: [
            row('r1', { col: 'x' }),
            row('r2', {}),
            row('r3', { col: 7 }),
            row('r4', { col: '' }),
          ],
        },
      },
    ]);
    const out = run(p, nextFill('?', 'rows.col'));
    expect(valuesOf(out.project, 'B1').rows).toEqual([
      row('r1', { col: 'x' }),
      row('r2', { col: '?' }),
      row('r3', { col: '?' }),
      row('r4', { col: '?' }),
    ]);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 3 });
    expect(out.losses.map((l) => [l.reason, l.rowId, l.value])).toEqual([
      ['replaced-value', 'r3', 7],
    ]);
  });

  it('a field that does not exist in the new version: only fills the empty ones', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { size: 'large' } },
      { id: 'B2', type: 'button', values: { size: null } },
    ]);
    // `size` was renamed later in the chain: the type exists, the field does not.
    const next = libSpec(
      2,
      {
        c: [buttonType({ fields: [{ key: 'dimension', type: 'number' }] }), badgeType()],
      },
      {
        migrations: [
          {
            from: 1,
            to: 2,
            steps: [{ op: 'fill-field', type: 'button', field: 'size', default: 1 }],
          },
        ],
      },
    );
    const out = run(p, next);
    expect(valuesOf(out.project, 'B1').size).toBe('large');
    expect(valuesOf(out.project, 'B2').size).toBe(1);
    expect(out.losses).toEqual([]);
  });
});

describe('chain', () => {
  it('chains two versions: rename-type and then rename-field on the new type', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK' } },
      { id: 'B2', type: 'button', values: { label: 'Cancel' } },
    ]);
    const next = libSpec(3, undefined, {
      migrations: [
        { from: 1, to: 2, steps: [{ op: 'rename-type', from: 'button', to: 'cta' }] },
        {
          from: 2,
          to: 3,
          steps: [
            { op: 'rename-field', type: 'cta', from: 'label', to: 'title' },
            { op: 'remove-field', type: 'cta', field: 'size' },
          ],
        },
      ],
    });
    const out = run(p, next);
    for (const id of ['B1', 'B2']) {
      expect(annotationOf(out.project, id).type).toEqual({
        specId: 'lib',
        typeId: 'cta',
      });
      expect('title' in valuesOf(out.project, id)).toBe(true);
      expect('label' in valuesOf(out.project, id)).toBe(false);
    }
    expect(valuesOf(out.project, 'B1').title).toBe('OK');
    expect(
      out.steps.map((s) => [s.from, s.to, s.index, s.step.op, s.annotations]),
    ).toEqual([
      [1, 2, 0, 'rename-type', 2],
      [2, 3, 0, 'rename-field', 2],
      [2, 3, 1, 'remove-field', 2],
    ]);
    // `size` had the default (null): empty, no loss.
    expect(out.losses).toEqual([]);
  });

  it('a project already at the intermediate version runs only the missing part', () => {
    const p = libProject(libSpec(2), [{ id: 'B1', type: 'button' }]);
    const next = libSpec(3, undefined, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [{ op: 'remove-type', type: 'button', mode: 'delete' }],
        },
        {
          from: 2,
          to: 3,
          steps: [{ op: 'remove-field', type: 'button', field: 'size' }],
        },
      ],
    });
    const out = run(p, next, 2);
    expect(out.steps.map((s) => s.step.op)).toEqual(['remove-field']);
    expect(out.project.annotations).toHaveLength(1);
  });

  it('a gap before the first entry: the entries after it run (stage #4555)', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK' } },
    ]);
    const next = libSpec(3, undefined, {
      migrations: [
        {
          from: 2,
          to: 3,
          steps: [{ op: 'rename-field', type: 'button', from: 'label', to: 'title' }],
        },
      ],
    });
    const out = run(p, next);
    expect(out.steps.map((s) => [s.from, s.to, s.step.op])).toEqual([
      [2, 3, 'rename-field'],
    ]);
    expect(valuesOf(out.project, 'B1').title).toBe('OK');
    expect(out.losses).toEqual([]);
  });

  it('from v1 across a gap: runs 3 → 4 and 4 → 5 and reports each step', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK' } },
      { id: 'G1', type: 'badge', values: { text: 'new' } },
    ]);
    const next = libSpec(5, undefined, {
      migrations: [
        {
          from: 3,
          to: 4,
          steps: [{ op: 'rename-field', type: 'button', from: 'label', to: 'title' }],
        },
        {
          from: 4,
          to: 5,
          steps: [{ op: 'remove-type', type: 'badge', mode: 'convert' }],
        },
      ],
    });
    const out = run(p, next);
    expect(out.steps.map((s) => [s.from, s.to, s.index, s.step.op])).toEqual([
      [3, 4, 0, 'rename-field'],
      [4, 5, 0, 'remove-type'],
    ]);
    expect(valuesOf(out.project, 'B1').title).toBe('OK');
    expect(annotationOf(out.project, 'G1').type).toBeNull();
  });

  it('an applied version past the new one has no route: nothing runs', () => {
    const p = libProject(libSpec(1), [{ id: 'B1', type: 'button' }]);
    const next = libSpec(2, undefined, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [{ op: 'remove-type', type: 'button', mode: 'delete' }],
        },
      ],
    });
    const out = run(p, next, 3);
    expect(out.project).toBe(p);
    expect(out.steps).toEqual([]);
  });

  it('without migrations or at the same version: nothing runs', () => {
    const p = libProject(libSpec(1), [{ id: 'B1', type: 'button' }]);
    expect(run(p, libSpec(2)).project).toBe(p);
    expect(run(p, libSpec(2), 2).steps).toEqual([]);
  });

  it('a step that finds nothing is a no-op, but appears in the report', () => {
    const p = libProject(libSpec(1), [{ id: 'G1', type: 'badge' }]);
    const steps: SpecMigrationStep[] = [
      { op: 'rename-type', from: 'button', to: 'cta' },
      { op: 'remove-type', type: 'button', mode: 'delete' },
      { op: 'rename-field', type: 'button', from: 'label', to: 'title' },
      { op: 'remove-field', type: 'button', field: 'label' },
      { op: 'map-values', type: 'button', field: 'style', values: { primary: 'x' } },
      { op: 'fill-field', type: 'button', field: 'size', default: 1 },
    ];
    const out = run(p, nextWith(...steps));
    expect(out.project).toBe(p);
    expect(out.steps).toHaveLength(6);
    for (const report of out.steps) {
      expect(report).toMatchObject({
        annotations: 0,
        values: 0,
        converted: 0,
        deleted: 0,
        refs: 0,
        losses: [],
      });
    }
  });

  it('only touches the annotations of the specialization and does not change the input', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK' } },
    ]);
    const other: Annotation = {
      ...annotationOf(p, 'B1'),
      id: 'X1',
      type: { specId: 'other', typeId: 'button' },
      values: { label: 'same' },
    };
    const withOther = { ...p, annotations: [...p.annotations, other] };
    const before = JSON.stringify(withOther);
    const out = run(
      withOther,
      nextWith({ op: 'rename-field', type: 'button', from: 'label', to: 'title' }),
    );
    expect(JSON.stringify(withOther)).toBe(before);
    expect(annotationOf(out.project, 'X1')).toBe(other);
    expect(valuesOf(out.project, 'B1')).toEqual({
      ...valuesOf(p, 'B1'),
      label: undefined,
      title: 'OK',
    });
  });
});

// ---------------------------------------------------------------------------
// Link role steps (`rename-role`, `remove-role`, `set-role`)

const ROLES = [
  { id: 'click', name: 'Click' },
  { id: 'tap', name: 'Tap' },
  { id: 'hover', name: 'Focus' },
];

/** Specialization with `button` offering roles; `chip` requires an owner, `badge` does not. */
function roleSpec(version: number, roles = ROLES, over: Partial<Spec> = {}): Spec {
  return libSpec(
    version,
    {
      c: [
        buttonType({ allowedChildren: ['chip', 'badge'], childRoles: roles }),
        badgeType(),
      ],
      e: [chipType()],
    },
    over,
  );
}

/** Free annotation or one of another specialization, linked to `parent`, directly in the project. */
function rawChild(
  p: Project,
  id: string,
  parent: string,
  role: string | null,
  type: Annotation['type'] = null,
): Project {
  const base = annotationOf(p, parent);
  const child: Annotation = {
    id,
    markingId: base.markingId,
    layerId: base.layerId,
    name: null,
    parentAnnotationId: parent,
    parentRole: role,
    type,
    values: null,
    entries: [],
  };
  return { ...p, annotations: [...p.annotations, child] };
}

/** A non-null `parentRole` requires a non-null `parentAnnotationId`. */
function expectRoleInvariant(p: Project): void {
  for (const a of p.annotations) {
    if (a.parentRole !== null) {
      expect(a.parentAnnotationId, `${a.id} has a role without an owner`).not.toBeNull();
    }
  }
}

const roleOf = (p: Project, id: string) => annotationOf(p, id).parentRole;
const ownerOf = (p: Project, id: string) => annotationOf(p, id).parentAnnotationId;

/** B1 (button) with children of several types and roles; X1 is of another specialization, F1 is free. */
function roleProject(): Project {
  let p = libProject(roleSpec(1), [
    { id: 'B1', type: 'button' },
    { id: 'C1', type: 'chip', parent: 'B1', role: 'click' },
    { id: 'C2', type: 'chip', parent: 'B1', role: 'hover' },
    { id: 'C3', type: 'chip', parent: 'B1' },
    { id: 'G1', type: 'badge', parent: 'B1', role: 'click' },
    { id: 'G2', type: 'badge', parent: 'B1' },
  ]);
  p = rawChild(p, 'F1', 'B1', 'click');
  p = rawChild(p, 'F2', 'B1', null);
  p = rawChild(p, 'X1', 'B1', 'click', { specId: 'other', typeId: 'z' });
  p = rawChild(p, 'X2', 'B1', null, { specId: 'other', typeId: 'z' });
  return p;
}

describe('rename-role', () => {
  it('swaps the role of the children of any type; the rest stays as is', () => {
    const p = roleProject();
    const out = run(
      p,
      nextWith({ op: 'rename-role', type: 'button', from: 'click', to: 'tap' }),
    );
    for (const id of ['C1', 'G1', 'F1', 'X1']) {
      expect(roleOf(out.project, id)).toBe('tap');
      expect(ownerOf(out.project, id)).toBe('B1');
    }
    for (const id of ['C2', 'C3', 'G2', 'F2', 'X2', 'B1']) {
      expect(annotationOf(out.project, id)).toBe(annotationOf(p, id));
    }
    expect(out.steps[0]).toMatchObject({ annotations: 4, unlinked: 0, values: 0 });
    expect(out.losses).toEqual([]);
    expectRoleInvariant(out.project);
  });

  it('merges the roles when the destination was already a role of other children, with no loss', () => {
    const p = roleProject();
    const out = run(
      p,
      nextWith({ op: 'rename-role', type: 'button', from: 'hover', to: 'click' }),
    );
    expect(roleOf(out.project, 'C2')).toBe('click');
    expect(roleOf(out.project, 'C1')).toBe('click');
    expect(out.steps[0]).toMatchObject({ annotations: 1 });
    expect(out.losses).toEqual([]);
    expectRoleInvariant(out.project);
  });

  it('a child of an owner of another type or another specialization is not touched', () => {
    let p = libProject(roleSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'G1', type: 'badge', marking: 'M2' },
    ]);
    p = rawChild(p, 'F1', 'G1', 'click');
    const foreign: Annotation = {
      ...annotationOf(p, 'B1'),
      id: 'OB',
      type: { specId: 'other', typeId: 'button' },
      values: null,
    };
    p = { ...p, annotations: [...p.annotations, foreign] };
    p = rawChild(p, 'F2', 'OB', 'click');
    const out = run(
      p,
      nextWith({ op: 'rename-role', type: 'button', from: 'click', to: 'tap' }),
    );
    expect(out.project).toBe(p);
    expect(out.steps[0]).toMatchObject({ annotations: 0, unlinked: 0, losses: [] });
  });
});

describe('remove-role', () => {
  it('clear: the child is left without a role and stays linked; cleared-role loss', () => {
    const p = roleProject();
    const out = run(
      p,
      nextWith({ op: 'remove-role', type: 'button', role: 'click', mode: 'clear' }),
    );
    for (const id of ['C1', 'G1', 'F1', 'X1']) {
      expect(roleOf(out.project, id)).toBeNull();
      expect(ownerOf(out.project, id)).toBe('B1');
    }
    expect(roleOf(out.project, 'C2')).toBe('hover');
    expect(out.steps[0]).toMatchObject({ annotations: 4, unlinked: 0 });
    expect(out.losses).toEqual([
      {
        reason: 'cleared-role',
        annotationId: 'C1',
        markingId: 'M1',
        typeId: 'chip',
        role: 'click',
      },
      {
        reason: 'cleared-role',
        annotationId: 'G1',
        markingId: 'M1',
        typeId: 'badge',
        role: 'click',
      },
      {
        reason: 'cleared-role',
        annotationId: 'F1',
        markingId: 'M1',
        typeId: '',
        role: 'click',
      },
      {
        reason: 'cleared-role',
        annotationId: 'X1',
        markingId: 'M1',
        typeId: 'z',
        role: 'click',
      },
    ]);
    expectRoleInvariant(out.project);
  });

  it('unlink: the child leaves the link, without owner or role; unlinked loss and count', () => {
    const p = roleProject();
    const out = run(
      p,
      nextWith({ op: 'remove-role', type: 'button', role: 'click', mode: 'unlink' }),
    );
    for (const id of ['C1', 'G1', 'F1', 'X1']) {
      expect(ownerOf(out.project, id)).toBeNull();
      expect(roleOf(out.project, id)).toBeNull();
    }
    expect(ownerOf(out.project, 'C2')).toBe('B1');
    expect(roleOf(out.project, 'C2')).toBe('hover');
    expect(out.steps[0]).toMatchObject({ annotations: 4, unlinked: 4 });
    expect(out.losses.map((l) => [l.reason, l.annotationId, l.role])).toEqual([
      ['unlinked', 'C1', 'click'],
      ['unlinked', 'G1', 'click'],
      ['unlinked', 'F1', 'click'],
      ['unlinked', 'X1', 'click'],
    ]);
    expect(out.losses[0]).toMatchObject({ markingId: 'M1', typeId: 'chip' });
    expect(out.losses[2]?.typeId).toBe('');
    expectRoleInvariant(out.project);
  });

  it('a child without that role (or without a role) is not touched; without children it is a no-op', () => {
    const p = roleProject();
    const out = run(
      p,
      nextWith({ op: 'remove-role', type: 'button', role: 'nothing', mode: 'unlink' }),
    );
    expect(out.project).toBe(p);
    expect(out.steps[0]).toMatchObject({ annotations: 0, unlinked: 0, losses: [] });
  });
});

describe('set-role', () => {
  it('without childType: every child without a role gets the role, of any type; those that already have one stay', () => {
    const p = roleProject();
    const out = run(p, nextWith({ op: 'set-role', type: 'button', role: 'tap' }));
    for (const id of ['C3', 'G2', 'F2', 'X2']) {
      expect(roleOf(out.project, id)).toBe('tap');
      expect(ownerOf(out.project, id)).toBe('B1');
    }
    for (const id of ['C1', 'C2', 'G1', 'F1', 'X1']) {
      expect(annotationOf(out.project, id)).toBe(annotationOf(p, id));
    }
    expect(out.steps[0]).toMatchObject({ annotations: 4, unlinked: 0 });
    expect(out.losses).toEqual([]);
    expectRoleInvariant(out.project);
  });

  it('with childType: only the children of that type of the specialization, without a role', () => {
    const p = roleProject();
    const out = run(
      p,
      nextWith({ op: 'set-role', type: 'button', role: 'tap', childType: 'chip' }),
    );
    expect(roleOf(out.project, 'C3')).toBe('tap');
    for (const id of ['C1', 'C2', 'G1', 'G2', 'F1', 'F2', 'X1', 'X2']) {
      expect(annotationOf(out.project, id)).toBe(annotationOf(p, id));
    }
    expect(out.steps[0]).toMatchObject({ annotations: 1 });
    expect(out.losses).toEqual([]);
  });

  it('a child that already has a role is not touched, nor one with a role different from that of the step', () => {
    const p = libProject(roleSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'C1', type: 'chip', parent: 'B1', role: 'hover' },
    ]);
    const out = run(
      p,
      nextWith({ op: 'set-role', type: 'button', role: 'click', childType: 'chip' }),
    );
    expect(out.project).toBe(p);
    expect(out.steps[0]).toMatchObject({ annotations: 0, losses: [] });
  });
});

describe('role steps in sequence', () => {
  it('a step after the rename-type of the owner identifies the owner by the new typeId', () => {
    const p = roleProject();
    const out = run(
      p,
      nextWith(
        { op: 'rename-type', from: 'button', to: 'btn' },
        { op: 'rename-role', type: 'btn', from: 'click', to: 'tap' },
        { op: 'rename-role', type: 'button', from: 'hover', to: 'focus' },
      ),
    );
    expect(roleOf(out.project, 'C1')).toBe('tap');
    expect(out.steps[1]).toMatchObject({ annotations: 4 });
    // The old id no longer exists at that point in the chain.
    expect(roleOf(out.project, 'C2')).toBe('hover');
    expect(out.steps[2]).toMatchObject({ annotations: 0 });
  });

  it('set-role with childType before the rename-type of the child uses the old id of the child', () => {
    const p = roleProject();
    const before = run(
      p,
      nextWith(
        { op: 'set-role', type: 'button', role: 'tap', childType: 'chip' },
        { op: 'rename-type', from: 'chip', to: 'pill' },
      ),
    );
    expect(roleOf(before.project, 'C3')).toBe('tap');
    expect(annotationOf(before.project, 'C3').type?.typeId).toBe('pill');
    const after = run(
      p,
      nextWith(
        { op: 'rename-type', from: 'chip', to: 'pill' },
        { op: 'set-role', type: 'button', role: 'tap', childType: 'chip' },
      ),
    );
    expect(roleOf(after.project, 'C3')).toBeNull();
    expect(after.steps[1]).toMatchObject({ annotations: 0 });
  });

  it('rename-role followed by remove-role of the new name loses with the new role', () => {
    const out = run(
      roleProject(),
      nextWith(
        { op: 'rename-role', type: 'button', from: 'click', to: 'tap' },
        { op: 'remove-role', type: 'button', role: 'tap', mode: 'clear' },
      ),
    );
    expect(out.steps[0]?.losses).toEqual([]);
    expect(out.losses.map((l) => [l.reason, l.role])).toEqual([
      ['cleared-role', 'tap'],
      ['cleared-role', 'tap'],
      ['cleared-role', 'tap'],
      ['cleared-role', 'tap'],
    ]);
    expectRoleInvariant(out.project);
  });

  it('the parentRole → parentAnnotationId invariant holds in every combination of steps', () => {
    const combos: SpecMigrationStep[][] = [
      [{ op: 'rename-role', type: 'button', from: 'click', to: 'tap' }],
      [{ op: 'remove-role', type: 'button', role: 'click', mode: 'clear' }],
      [{ op: 'remove-role', type: 'button', role: 'click', mode: 'unlink' }],
      [{ op: 'remove-role', type: 'button', role: 'hover', mode: 'unlink' }],
      [{ op: 'set-role', type: 'button', role: 'tap' }],
      [{ op: 'set-role', type: 'button', role: 'tap', childType: 'badge' }],
      [
        { op: 'remove-role', type: 'button', role: 'click', mode: 'unlink' },
        { op: 'set-role', type: 'button', role: 'click' },
      ],
      [
        { op: 'set-role', type: 'button', role: 'tap' },
        { op: 'remove-role', type: 'button', role: 'tap', mode: 'unlink' },
        { op: 'rename-role', type: 'button', from: 'hover', to: 'click' },
      ],
    ];
    for (const steps of combos) {
      expectRoleInvariant(run(roleProject(), nextWith(...steps)).project);
    }
  });

  it('does not change the input', () => {
    const p = roleProject();
    const before = JSON.stringify(p);
    run(
      p,
      nextWith(
        { op: 'remove-role', type: 'button', role: 'click', mode: 'unlink' },
        { op: 'set-role', type: 'button', role: 'tap' },
      ),
    );
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe('impact and update with role steps', () => {
  const v2Roles = [
    { id: 'tap', name: 'Tap' },
    { id: 'hover', name: 'Focus' },
  ];

  it('remove-role clear: cleared-role loss and missing-role while the owner offers roles', () => {
    const p = roleProject();
    const next = roleSpec(2, v2Roles, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [{ op: 'remove-role', type: 'button', role: 'click', mode: 'clear' }],
        },
      ],
    });
    const impact = specializationUpdateImpact(p, next);
    expect(impact.losses.map((l) => l.reason)).toEqual([
      'cleared-role',
      'cleared-role',
      'cleared-role',
      'cleared-role',
    ]);
    expect(impact.unlinked).toBe(0);
    const missing = impact.pending
      .filter((x) => x.issue.code === 'missing-role')
      .map((x) => x.annotationId);
    // C1 and G1 are of the specialization; F1 (free) and X1 (other) do not generate a role pending item.
    expect(missing).toContain('C1');
    expect(missing).toContain('G1');
    expect(missing).not.toContain('C2');
  });

  it('remove-role unlink: unlinked in the report and missing-owner on the type that requires an owner', () => {
    const p = roleProject();
    const next = roleSpec(2, v2Roles, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [{ op: 'remove-role', type: 'button', role: 'click', mode: 'unlink' }],
        },
      ],
    });
    const impact = specializationUpdateImpact(p, next);
    expect(impact.unlinked).toBe(4);
    expect(impact.losses.every((l) => l.reason === 'unlinked')).toBe(true);
    const codes = impact.pending.map((x) => [x.annotationId, x.issue.code]);
    expect(codes).toContainEqual(['C1', 'missing-owner']);
    expect(codes).not.toContainEqual(['G1', 'missing-owner']);
  });

  it('updateSpecialization applies the role steps and records the new version', () => {
    const p = roleProject();
    const next = roleSpec(2, v2Roles, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [
            { op: 'rename-role', type: 'button', from: 'click', to: 'tap' },
            { op: 'set-role', type: 'button', role: 'hover', childType: 'chip' },
          ],
        },
      ],
    });
    const out = updateSpecialization(p, next, { newId: idGen('N') });
    expect(roleOf(out, 'C1')).toBe('tap');
    expect(roleOf(out, 'C3')).toBe('hover');
    expect(out.specializations[0]?.version).toBe(2);
    expectRoleInvariant(out);
  });

  it('without the step an update that removes a role is refused; with it, it is accepted', () => {
    const p = roleProject();
    const without = roleSpec(2, v2Roles);
    const refused = specializationUpdateImpact(p, without);
    expect(refused.refused).toBe(true);
    expect(refused.missingMigrations.map((c) => [c.code, c.role])).toEqual([
      ['removed-role', 'click'],
    ]);
    expect(() => updateSpecialization(p, without, { newId: idGen('R') })).toThrow(
      /spec-missing-migrations/,
    );
    const withSteps = roleSpec(2, v2Roles, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [{ op: 'rename-role', type: 'button', from: 'click', to: 'tap' }],
        },
      ],
    });
    expect(specializationUpdateImpact(p, withSteps).refused).toBe(false);
  });

  it('the update does not change the input project (undo returns the roles)', () => {
    const p = roleProject();
    const before = JSON.stringify(p);
    const next = roleSpec(2, v2Roles, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [{ op: 'rename-role', type: 'button', from: 'click', to: 'tap' }],
        },
      ],
    });
    const out = updateSpecialization(p, next, { newId: idGen('U') });
    expect(roleOf(out, 'C1')).toBe('tap');
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe('copy-field', () => {
  const copyChip = () =>
    chipType({
      requiresOwner: false,
      fields: [
        { key: 'variant', type: 'enum', options: ['default', 'avatar', 'icon'] },
        { key: 'count', type: 'number' },
        { key: 'leadingIcon', type: 'enum', options: ['star', 'heart'] },
        { key: 'avatarIcon', type: 'enum', options: ['star', 'heart'] },
        {
          key: 'items',
          type: 'table',
          columns: [
            { key: 'a', type: 'string' },
            { key: 'b', type: 'string' },
          ],
        },
      ],
    });
  const spec = (version: number, over: Partial<Spec> = {}) =>
    libSpec(version, { c: [buttonType()], e: [copyChip()] }, over);
  const next = (...steps: SpecMigrationStep[]) =>
    spec(2, { migrations: [{ from: 1, to: 2, steps }] });
  const chipCopy = (when?: Record<string, string | number | (string | number)[]>) =>
    ({
      op: 'copy-field',
      type: 'chip',
      from: 'leadingIcon',
      to: 'avatarIcon',
      ...(when ? { when } : {}),
    }) as SpecMigrationStep;

  it('the Chip case: copies only where `when` matches, and `from` keeps its value', () => {
    const p = libProject(spec(1), [
      { id: 'C1', type: 'chip', values: { variant: 'avatar', leadingIcon: 'star' } },
      { id: 'C2', type: 'chip', values: { variant: 'default', leadingIcon: 'heart' } },
    ]);
    const out = run(p, next(chipCopy({ variant: 'avatar' })));
    expect(valuesOf(out.project, 'C1')).toMatchObject({
      leadingIcon: 'star',
      avatarIcon: 'star',
    });
    expect(valuesOf(out.project, 'C2').avatarIcon).toBeFalsy();
    expect(valuesOf(out.project, 'C2').leadingIcon).toBe('heart');
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 1, losses: [] });
    expect(out.losses).toEqual([]);
  });

  it('a `to` already filled stays', () => {
    const p = libProject(spec(1), [
      {
        id: 'C1',
        type: 'chip',
        values: { variant: 'avatar', leadingIcon: 'star', avatarIcon: 'heart' },
      },
    ]);
    const out = run(p, next(chipCopy()));
    expect(valuesOf(out.project, 'C1').avatarIcon).toBe('heart');
    expect(out.steps[0]).toMatchObject({ annotations: 0, values: 0, losses: [] });
  });

  it('copies a column row by row, only into empty cells', () => {
    const p = libProject(spec(1), [
      {
        id: 'C1',
        type: 'chip',
        values: {
          items: [
            row('r1', { a: 'x', b: '' }),
            row('r2', { a: 'y', b: 'keep' }),
            row('r3', { a: '', b: '' }),
          ],
        },
      },
    ]);
    const out = run(
      p,
      next({ op: 'copy-field', type: 'chip', from: 'items.a', to: 'items.b' }),
    );
    expect(valuesOf(out.project, 'C1').items).toEqual([
      row('r1', { a: 'x', b: 'x' }),
      row('r2', { a: 'y', b: 'keep' }),
      row('r3', { a: '', b: '' }),
    ]);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 1, losses: [] });
  });

  it('an invalid value is copied and becomes a pending item, with no loss', () => {
    const p = libProject(spec(1), [
      { id: 'C1', type: 'chip', values: { variant: 'avatar' } },
    ]);
    const raw = setRaw(p, 'C1', { variant: 'avatar', leadingIcon: 'moon' });
    const out = run(raw, next(chipCopy()));
    expect(valuesOf(out.project, 'C1').avatarIcon).toBe('moon');
    expect(out.losses).toEqual([]);
    const impact = specializationUpdateImpact(raw, next(chipCopy()));
    expect(impact.pending.length).toBeGreaterThan(0);
  });

  it('`when` with a list of values matches any one, and a number by value', () => {
    const p = libProject(spec(1), [
      { id: 'C1', type: 'chip', values: { variant: 'icon', leadingIcon: 'star' } },
      { id: 'C2', type: 'chip', values: { variant: 'avatar', leadingIcon: 'heart' } },
      { id: 'C3', type: 'chip', values: { variant: 'default', leadingIcon: 'heart' } },
      { id: 'C4', type: 'chip', values: { count: 3, leadingIcon: 'star' } },
    ]);
    const list = run(p, next(chipCopy({ variant: ['avatar', 'icon'] })));
    expect(list.steps[0]).toMatchObject({ annotations: 2, values: 2 });
    expect(valuesOf(list.project, 'C3').avatarIcon).toBeFalsy();
    const num = run(p, next(chipCopy({ count: 3 })));
    expect(num.steps[0]).toMatchObject({ annotations: 1, values: 1 });
    expect(valuesOf(num.project, 'C4').avatarIcon).toBe('star');
  });

  it('every key of `when` must match', () => {
    const p = libProject(spec(1), [
      {
        id: 'C1',
        type: 'chip',
        values: { variant: 'avatar', count: 1, leadingIcon: 'star' },
      },
    ]);
    const out = run(p, next(chipCopy({ variant: 'avatar', count: 2 })));
    expect(out.steps[0]).toMatchObject({ annotations: 0, values: 0 });
  });

  it('runs after a rename-type, with the new type id', () => {
    const p = libProject(spec(1), [
      { id: 'C1', type: 'chip', values: { variant: 'avatar', leadingIcon: 'star' } },
    ]);
    const out = run(
      p,
      next({ op: 'rename-type', from: 'chip', to: 'pill' }, {
        ...(chipCopy() as object),
        type: 'pill',
      } as SpecMigrationStep),
    );
    expect(out.steps[1]).toMatchObject({ annotations: 1, values: 1, losses: [] });
    expect(valuesOf(out.project, 'C1').avatarIcon).toBe('star');
  });
});

describe('add-field', () => {
  it('a step that moves nothing: no annotation, no value, no loss', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK', size: 2 } },
    ]);
    const out = run(p, nextWith({ op: 'add-field', type: 'button', field: 'label' }));
    expect(out.project).toBe(p);
    expect(out.steps[0]).toMatchObject({
      from: 1,
      to: 2,
      index: 0,
      annotations: 0,
      values: 0,
      converted: 0,
      deleted: 0,
      refs: 0,
      unlinked: 0,
    });
    expect(out.losses).toEqual([]);
  });

  it('v1 → v3: the remove-field clears the old values and the add-field reports zeros', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK', size: 2 } },
      { id: 'B2', type: 'button' },
    ]);
    const next = libSpec(3, undefined, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [{ op: 'remove-field', type: 'button', field: 'label' }],
        },
        {
          from: 2,
          to: 3,
          steps: [{ op: 'add-field', type: 'button', field: 'label' }],
        },
      ],
    });
    const out = run(p, next);
    expect('label' in valuesOf(out.project, 'B1')).toBe(false);
    expect(valuesOf(out.project, 'B1').size).toBe(2);
    expect(out.steps).toHaveLength(2);
    expect(out.steps[0]).toMatchObject({ from: 1, to: 2, annotations: 2, values: 2 });
    expect(out.steps[1]).toMatchObject({ from: 2, to: 3, annotations: 0, values: 0 });
    expect(out.losses.map((l) => [l.annotationId, l.field, l.value])).toEqual([
      ['B1', 'label', 'OK'],
    ]);
  });
});

describe('styles of the specialization', () => {
  const style = (
    id: string,
    typeId: string,
    values: TypedValues,
    specId = 'lib',
  ): Style => ({
    id,
    name: id,
    type: { specId, typeId },
    values,
  });
  const withStyles = (styles: Style[]): Project => ({
    ...libProject(libSpec(1), [{ id: 'B1', type: 'button' }]),
    styles,
  });
  const stylesOf = (p: Project) => p.styles ?? [];

  it('rename-type moves a style to the new type id; other types and specializations stay', () => {
    const p = withStyles([
      style('S1', 'button', { label: 'OK' }),
      style('S2', 'badge', { text: 'x' }),
      style('S3', 'button', { label: 'other' }, 'other'),
    ]);
    const out = run(p, nextWith({ op: 'rename-type', from: 'button', to: 'cta' }));
    expect(stylesOf(out.project)).toEqual([
      style('S1', 'cta', { label: 'OK' }),
      stylesOf(p)[1],
      stylesOf(p)[2],
    ]);
  });

  it('remove-type removes the style of the type, in both modes', () => {
    const p = withStyles([
      style('S1', 'button', { label: 'OK' }),
      style('S2', 'badge', { text: 'x' }),
      style('S3', 'button', {}, 'other'),
    ]);
    for (const mode of ['delete', 'convert'] as const) {
      const out = run(p, nextWith({ op: 'remove-type', type: 'button', mode }));
      expect(stylesOf(out.project).map((s) => s.id)).toEqual(['S2', 'S3']);
    }
  });

  it('rename-field and remove-field rewrite the style values like an annotation', () => {
    const p = withStyles([
      style('S1', 'button', { label: 'OK', size: 3 }),
      style('S2', 'button', { label: 'X' }, 'other'),
    ]);
    const renamed = run(
      p,
      nextWith({ op: 'rename-field', type: 'button', from: 'label', to: 'title' }),
    );
    expect(stylesOf(renamed.project)[0]?.values).toEqual({ title: 'OK', size: 3 });
    expect(stylesOf(renamed.project)[1]).toBe(stylesOf(p)[1]);
    const removed = run(
      p,
      nextWith({ op: 'remove-field', type: 'button', field: 'label' }),
    );
    expect(stylesOf(removed.project)[0]?.values).toEqual({ size: 3 });
    expect(stylesOf(removed.project)[1]).toBe(stylesOf(p)[1]);
  });

  it('map-values swaps an old option in a style', () => {
    const p = withStyles([
      style('S1', 'button', { style: 'primary' }),
      style('S2', 'button', { style: 'text' }),
    ]);
    const out = run(
      p,
      nextWith({
        op: 'map-values',
        type: 'button',
        field: 'style',
        values: { primary: 'filled' },
      }),
    );
    expect(stylesOf(out.project).map((s) => s.values.style)).toEqual(['filled', 'text']);
  });

  it('copy-field copies into the style, and keeps `from`', () => {
    const chip = chipType({
      requiresOwner: false,
      fields: [
        { key: 'leadingIcon', type: 'enum', options: ['star', 'heart'] },
        { key: 'avatarIcon', type: 'enum', options: ['star', 'heart'] },
      ],
    });
    const spec = (version: number, over: Partial<Spec> = {}) =>
      libSpec(version, { c: [buttonType()], e: [chip] }, over);
    const p: Project = {
      ...libProject(spec(1), []),
      styles: [style('S1', 'chip', { leadingIcon: 'star' })],
    };
    const next = spec(2, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [
            { op: 'copy-field', type: 'chip', from: 'leadingIcon', to: 'avatarIcon' },
          ],
        },
      ],
    });
    const out = run(p, next);
    expect(stylesOf(out.project)[0]?.values).toEqual({
      leadingIcon: 'star',
      avatarIcon: 'star',
    });
  });

  it('add-field and fill-field do not add a key to a style', () => {
    const p = withStyles([style('S1', 'button', { label: 'OK' })]);
    const added = run(p, nextWith({ op: 'add-field', type: 'button', field: 'label' }));
    expect(stylesOf(added.project)).toEqual(stylesOf(p));
    const filled = run(
      p,
      nextWith({ op: 'fill-field', type: 'button', field: 'size', default: 1 }),
    );
    expect(stylesOf(filled.project)).toEqual(stylesOf(p));
    expect(stylesOf(filled.project)[0]?.values).not.toHaveProperty('size');
  });

  it('a project with no styles comes back without a styles key', () => {
    const p = libProject(libSpec(1), [{ id: 'B1', type: 'button' }]);
    const out = run(p, nextWith({ op: 'rename-type', from: 'button', to: 'cta' }));
    expect(out.project).not.toHaveProperty('styles');
    expect(
      run(p, nextWith({ op: 'add-field', type: 'button', field: 'label' })).project,
    ).toBe(p);
  });

  it('updateSpecialization carries the styles through the steps of the chain', () => {
    const p = withStyles([style('S1', 'button', { label: 'OK' })]);
    const next = libSpec(2, undefined, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [
            { op: 'rename-type', from: 'button', to: 'cta' },
            { op: 'rename-field', type: 'cta', from: 'label', to: 'title' },
          ],
        },
      ],
    });
    const out = updateSpecialization(p, next, { newId: idGen('N') });
    expect(stylesOf(out)).toEqual([style('S1', 'cta', { title: 'OK' })]);
  });
});

// Nested `table` columns (stage #4119, NT5, decision 19): a step's key is the dotted path.
describe('steps on nested columns', () => {
  const optionsOf = (raw: Raw): Raw =>
    raw.layers[0].annotationTypes[0].fields[0].columns[1];
  /** The nested spec at version 2 with the steps and `edit` applied to the `options` column. */
  const nestedNext = (
    steps: SpecMigrationStep[],
    edit: (options: Raw) => void = () => undefined,
  ) =>
    nestedSpec((raw) => {
      raw.version = 2;
      raw.migrations = [{ from: 1, to: 2, steps }];
      edit(optionsOf(raw));
    });
  const dropState = (options: Raw): void => {
    options.columns = options.columns.filter((c: Raw) => c.key !== 'state');
  };
  const renameState = (options: Raw): void => {
    options.columns.find((c: Raw) => c.key === 'state').key = 'status';
  };
  const base = (): Project =>
    setRaw(nestedProject(), 'P', {
      variations: [
        row('V1', {
          section: 'Color',
          options: [
            row('O1', {
              value: 'Black',
              state: 'selected',
              extras: [row('X1', { note: 'dark' })],
            }),
            row('O2', { value: 'White' }),
          ],
        }),
        row('V2', {
          section: 'Size',
          options: [row('O3', { value: 'M', state: 'available' })],
        }),
      ],
    });
  const variationsOf = (p: Project) =>
    valuesOf(p, 'P').variations as { options: Record<string, JsonValue>[] }[];

  it('rename-field of a level-2 column moves every cell, keeps the _id and touches nothing else', () => {
    const next = nestedNext(
      [
        {
          op: 'rename-field',
          type: 'picker',
          from: 'variations.options.state',
          to: 'variations.options.status',
        },
      ],
      renameState,
    );
    const out = run(base(), next);
    const [v1, v2] = variationsOf(out.project);
    expect(v1?.options).toEqual([
      row('O1', {
        value: 'Black',
        status: 'selected',
        extras: [row('X1', { note: 'dark' })],
      }),
      row('O2', { value: 'White' }),
    ]);
    expect(v2?.options).toEqual([row('O3', { value: 'M', status: 'available' })]);
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 2, losses: [] });
  });

  it('rename-field onto a filled nested cell overwrites it with a loss at the path and rowId', () => {
    const p = setRaw(base(), 'P', {
      variations: [
        row('V1', {
          options: [
            row('O1', { value: 'Black', state: 'selected', status: 'available' }),
          ],
        }),
      ],
    });
    const next = nestedNext(
      [
        {
          op: 'rename-field',
          type: 'picker',
          from: 'variations.options.state',
          to: 'variations.options.status',
        },
      ],
      renameState,
    );
    const out = run(p, next);
    expect(out.losses).toEqual([
      expect.objectContaining({
        reason: 'overwritten-value',
        annotationId: 'P',
        field: 'variations.options.status',
        rowId: 'O1',
        value: 'available',
      }),
    ]);
  });

  it('rename-field of a level-3 column', () => {
    const next = nestedNext(
      [
        {
          op: 'rename-field',
          type: 'picker',
          from: 'variations.options.extras.note',
          to: 'variations.options.extras.remark',
        },
      ],
      (options) => {
        options.columns.find((c: Raw) => c.key === 'extras').columns[0].key = 'remark';
      },
    );
    const out = run(base(), next);
    expect(variationsOf(out.project)[0]?.options[0]?.extras).toEqual([
      row('X1', { remark: 'dark' }),
    ]);
    expect(out.steps[0]).toMatchObject({ values: 1 });
  });

  it('rename-field between different tables removes the old cells as losses', () => {
    const next = nestedNext(
      [
        {
          op: 'rename-field',
          type: 'picker',
          from: 'variations.options.state',
          to: 'variations.section',
        },
      ],
      dropState,
    );
    const out = run(base(), next);
    expect(out.losses.map((l) => [l.reason, l.field, l.rowId, l.value])).toEqual([
      ['removed-field', 'variations.options.state', 'O1', 'selected'],
      ['removed-field', 'variations.options.state', 'O3', 'available'],
    ]);
    expect(variationsOf(out.project)[0]?.options[0]).not.toHaveProperty('state');
  });

  it('remove-field of a nested column reports the non-empty cells by path and rowId', () => {
    const p = setRaw(base(), 'P', {
      variations: [
        row('V1', {
          options: [
            row('O1', { value: 'Black', state: 'selected' }),
            row('O2', { value: 'White', state: '' }),
          ],
        }),
      ],
    });
    const next = nestedNext(
      [{ op: 'remove-field', type: 'picker', field: 'variations.options.state' }],
      dropState,
    );
    const out = run(p, next);
    expect(out.losses).toEqual([
      expect.objectContaining({
        reason: 'removed-field',
        field: 'variations.options.state',
        rowId: 'O1',
        value: 'selected',
      }),
    ]);
    expect(valuesOf(out.project, 'P').variations).toEqual([
      row('V1', {
        options: [row('O1', { value: 'Black' }), row('O2', { value: 'White' })],
      }),
    ]);
  });

  it('copy-field between two columns of the same nested table fills only the empty ones', () => {
    const next = nestedNext([
      {
        op: 'copy-field',
        type: 'picker',
        from: 'variations.options.value',
        to: 'variations.options.state',
      },
    ]);
    const out = run(base(), next);
    const [v1] = variationsOf(out.project);
    // O1 already had a state; O2 gets the value copied (not valid in the enum: a pending item, not a loss)
    expect(v1?.options[0]).toMatchObject({ state: 'selected' });
    expect(v1?.options[1]).toMatchObject({ state: 'White' });
    expect(out.losses).toEqual([]);
  });

  it('map-values and fill-field reach the nested cells', () => {
    const mapped = run(
      base(),
      nestedNext([
        {
          op: 'map-values',
          type: 'picker',
          field: 'variations.options.state',
          values: { selected: 'available' },
        },
      ]),
    );
    expect(variationsOf(mapped.project)[0]?.options[0]).toMatchObject({
      state: 'available',
    });
    const filled = run(
      base(),
      nestedNext([
        {
          op: 'fill-field',
          type: 'picker',
          field: 'variations.options.state',
          default: 'available',
        },
      ]),
    );
    expect(variationsOf(filled.project)[0]?.options[1]).toMatchObject({
      state: 'available',
    });
  });

  it('the update impact and updateSpecialization list and apply the nested step', () => {
    const next = nestedNext(
      [{ op: 'remove-field', type: 'picker', field: 'variations.options.state' }],
      dropState,
    );
    const impact = specializationUpdateImpact(base(), next);
    expect(impact.losses.map((l) => [l.field, l.rowId, l.value])).toEqual([
      ['variations.options.state', 'O1', 'selected'],
      ['variations.options.state', 'O3', 'available'],
    ]);
    const updated = updateSpecialization(base(), next, { newId: idGen('U') });
    expect(variationsOf(updated)[0]?.options[0]).not.toHaveProperty('state');
  });

  it('rename-field of a top-level table rewrites the refs inside nested cells', () => {
    const picks = [
      row('K1', {
        choice: { annotationId: 'P', key: 'variations', rowId: 'V1' },
        inner: [
          row('K2', { target: { annotationId: 'P', key: 'variations', rowId: 'O1' } }),
        ],
      }),
    ];
    const p = setRaw(base(), 'C', { picks });
    const next = nestedSpec((raw) => {
      raw.version = 2;
      raw.layers[0].annotationTypes[0].fields[0].key = 'versions';
      raw.migrations = [
        {
          from: 1,
          to: 2,
          steps: [
            { op: 'rename-field', type: 'picker', from: 'variations', to: 'versions' },
          ],
        },
      ];
    });
    const out = run(p, next);
    const [k1] = valuesOf(out.project, 'C').picks as Record<string, JsonValue>[];
    expect(k1?.choice).toEqual({ annotationId: 'P', key: 'versions', rowId: 'V1' });
    expect((k1?.inner as Record<string, JsonValue>[])[0]?.target).toEqual({
      annotationId: 'P',
      key: 'versions',
      rowId: 'O1',
    });
    expect(out.steps[0]).toMatchObject({ refs: 2 });
  });
});

describe('steps on inner fields of objects (stage #4557, OB4; decision 22)', () => {
  const avatarFields = (raw: ObjectRaw): ObjectRaw[] =>
    raw.layers[0].annotationTypes[0].fields;
  const fieldOf = (raw: ObjectRaw, ...path: string[]): ObjectRaw => {
    // `list` is the second type: its top-level fields are `items`
    const type = path[0] === 'items' ? 1 : 0;
    let list: ObjectRaw[] = raw.layers[0].annotationTypes[type].fields;
    let found: ObjectRaw = {};
    for (const key of path) {
      found = list.find((f) => f.key === key) ?? {};
      list = found.fields ?? found.columns ?? [];
    }
    return found;
  };
  /** The `objects` spec at version 2 with the steps and `edit` applied. */
  const objectNext = (
    steps: SpecMigrationStep[],
    edit: (raw: ObjectRaw) => void = () => undefined,
  ) =>
    objectSpec((raw) => {
      raw.version = 2;
      raw.migrations = [{ from: 1, to: 2, steps }];
      edit(raw);
    });
  const base = (): Project =>
    setRaw(
      setRaw(objectProject(), 'A', {
        title: 'Ana',
        variant: { kind: 'initial', category: 'a', label: 'AN', size: 12 },
        form: { formId: 'F1', fieldName: 'email' },
        filters: {
          mode: 'all',
          chips: [row('C1', { label: 'one', color: 'red' }), row('C2', { label: 'two' })],
        },
      }),
      'L',
      {
        items: [
          row('R1', {
            name: 'Pen',
            price: {
              amount: 3,
              currency: 'usd',
              tiers: [
                row('T1', { name: 'bulk', from: 10 }),
                row('T2', { name: 'big', from: 100 }),
              ],
            },
          }),
          row('R2', { name: 'Ink', price: { amount: 5 } }),
          row('R3', { name: 'No price' }),
        ],
      },
    );
  type Items = { price?: Record<string, JsonValue> }[];
  const itemsOf = (p: Project) => valuesOf(p, 'L').items as Items;

  it('rename-field of variant.category moves the value and keeps the other subfields', () => {
    const next = objectNext(
      [
        {
          op: 'rename-field',
          type: 'avatar',
          from: 'variant.category',
          to: 'variant.group',
        },
      ],
      (raw) => {
        fieldOf(raw, 'variant', 'category').key = 'group';
      },
    );
    const out = run(base(), next);
    expect(valuesOf(out.project, 'A').variant).toEqual({
      kind: 'initial',
      group: 'a',
      label: 'AN',
      size: 12,
    });
    // A2 holds the created default (`category: null`): it moves too, and nothing else of it changes
    expect(out.steps[0]).toMatchObject({ annotations: 2, values: 2, losses: [] });
    expect(valuesOf(out.project, 'A2').variant).toEqual({
      kind: 'initial',
      group: null,
      label: null,
      url: null,
      size: 12,
    });
  });

  it('rename-field onto a filled subfield overwrites it with a loss named by the path', () => {
    const next = objectNext(
      [
        {
          op: 'rename-field',
          type: 'avatar',
          from: 'variant.category',
          to: 'variant.label',
        },
      ],
      (raw) => {
        const fields = fieldOf(raw, 'variant').fields as ObjectRaw[];
        fields.splice(
          fields.findIndex((f) => f.key === 'category'),
          1,
        );
      },
    );
    const out = run(base(), next);
    expect(out.losses).toEqual([
      expect.objectContaining({
        reason: 'overwritten-value',
        annotationId: 'A',
        field: 'variant.label',
        value: 'AN',
      }),
    ]);
    expect(valuesOf(out.project, 'A').variant).toEqual({
      kind: 'initial',
      label: 'a',
      size: 12,
    });
  });

  it('rename-field of an inner field of a nested object', () => {
    const p = setRaw(base(), 'A', { meta: { deep: { note: 'n', count: 2 } } });
    const next = objectNext(
      [
        {
          op: 'rename-field',
          type: 'avatar',
          from: 'meta.deep.note',
          to: 'meta.deep.text',
        },
      ],
      (raw) => {
        fieldOf(raw, 'meta', 'deep', 'note').key = 'text';
      },
    );
    const out = run(p, next);
    expect(valuesOf(out.project, 'A').meta).toEqual({ deep: { text: 'n', count: 2 } });
    // A2 holds `meta.deep.note: null`, which moves as well
    expect(out.steps[0]).toMatchObject({ annotations: 2, values: 2 });
  });

  it('rename-field of an object inside a table moves it row by row, keeping the _id', () => {
    const next = objectNext(
      [
        {
          op: 'rename-field',
          type: 'list',
          from: 'items.price.amount',
          to: 'items.price.total',
        },
      ],
      (raw) => {
        fieldOf(raw, 'items', 'price', 'amount').key = 'total';
      },
    );
    // `list` is the second type of the fixture
    const out = run(base(), next);
    const items = itemsOf(out.project);
    expect(items[0]).toMatchObject({ _id: 'R1', name: 'Pen' });
    expect(items[0]?.price).toMatchObject({ total: 3, currency: 'usd' });
    expect(items[0]?.price).not.toHaveProperty('amount');
    expect(items[1]?.price).toEqual({ total: 5 });
    expect(items[2]).toEqual(row('R3', { name: 'No price' }));
    expect(out.steps[0]).toMatchObject({ annotations: 1, values: 2 });
  });

  it('a table inside an object inside a row is walked row by row, at each level', () => {
    const next = objectNext(
      [
        {
          op: 'rename-field',
          type: 'list',
          from: 'items.price.tiers.from',
          to: 'items.price.tiers.start',
        },
      ],
      (raw) => {
        fieldOf(raw, 'items', 'price', 'tiers', 'from').key = 'start';
      },
    );
    const out = run(base(), next);
    expect(itemsOf(out.project)[0]?.price?.tiers).toEqual([
      row('T1', { name: 'bulk', start: 10 }),
      row('T2', { name: 'big', start: 100 }),
    ]);
    expect(out.steps[0]).toMatchObject({ values: 2 });
  });

  it('a table inside an object: rename of a column keeps the _id of every row', () => {
    const next = objectNext(
      [
        {
          op: 'rename-field',
          type: 'avatar',
          from: 'filters.chips.color',
          to: 'filters.chips.tone',
        },
      ],
      (raw) => {
        fieldOf(raw, 'filters', 'chips', 'color').key = 'tone';
      },
    );
    const out = run(base(), next);
    expect((valuesOf(out.project, 'A').filters as { chips: JsonValue[] }).chips).toEqual([
      row('C1', { label: 'one', tone: 'red' }),
      row('C2', { label: 'two' }),
    ]);
  });

  it('remove-field names the lost value by path (and the rowId inside a table)', () => {
    const noUrl = objectNext(
      [{ op: 'remove-field', type: 'avatar', field: 'variant.label' }],
      (raw) => {
        const fields = fieldOf(raw, 'variant').fields as ObjectRaw[];
        fields.splice(
          fields.findIndex((f) => f.key === 'label'),
          1,
        );
      },
    );
    const a = run(base(), noUrl);
    expect(a.losses).toEqual([
      expect.objectContaining({
        reason: 'removed-field',
        annotationId: 'A',
        field: 'variant.label',
        value: 'AN',
      }),
    ]);
    expect(valuesOf(a.project, 'A').variant).not.toHaveProperty('label');

    const noCurrency = objectNext(
      [{ op: 'remove-field', type: 'list', field: 'items.price.tiers.from' }],
      (raw) => {
        const fields = fieldOf(raw, 'items', 'price', 'tiers').columns as ObjectRaw[];
        fields.splice(
          fields.findIndex((f) => f.key === 'from'),
          1,
        );
      },
    );
    const b = run(base(), noCurrency);
    expect(b.losses.map((l) => [l.field, l.rowId, l.value])).toEqual([
      ['items.price.tiers.from', 'T1', 10],
      ['items.price.tiers.from', 'T2', 100],
    ]);
  });

  it('fill-field, map-values and copy-field reach the inner fields', () => {
    const p = setRaw(base(), 'A', {
      variant: { kind: 'initial', size: '' as JsonValue },
      form: { formId: '', fieldName: 'email' },
      meta: { deep: { note: 'kept' } },
    });
    const filled = run(
      p,
      objectNext([
        { op: 'fill-field', type: 'avatar', field: 'variant.size', default: 20 },
      ]),
    );
    expect((valuesOf(filled.project, 'A').variant as { size: JsonValue }).size).toBe(20);

    const mapped = run(
      base(),
      objectNext([
        {
          op: 'map-values',
          type: 'avatar',
          field: 'variant.kind',
          values: { initial: 'photo' },
        },
      ]),
    );
    expect((valuesOf(mapped.project, 'A').variant as { kind: string }).kind).toBe(
      'photo',
    );

    const copied = run(
      p,
      objectNext([
        { op: 'copy-field', type: 'avatar', from: 'meta.deep.note', to: 'form.formId' },
      ]),
    );
    expect(valuesOf(copied.project, 'A').form).toEqual({
      formId: 'kept',
      fieldName: 'email',
    });
    expect(valuesOf(copied.project, 'A').meta).toEqual({ deep: { note: 'kept' } });
  });

  it('rename-field of a subfield rewrites the refs that point to it, wherever they are stored', () => {
    const p = setRaw(base(), 'A2', {
      link: { annotationId: 'A', key: 'form.fieldName' },
      meta: { owner: { annotationId: 'A', key: 'form.fieldName' } },
    });
    const p2 = setRaw(p, 'L', {
      items: [
        row('R1', {
          name: 'Pen',
          price: { link: { annotationId: 'A', key: 'form.fieldName' } },
        }),
      ],
    });
    const next = objectNext(
      [{ op: 'rename-field', type: 'avatar', from: 'form.fieldName', to: 'form.name' }],
      (raw) => {
        fieldOf(raw, 'form', 'fieldName').key = 'name';
      },
    );
    const out = run(p2, next);
    expect(valuesOf(out.project, 'A').form).toEqual({ formId: 'F1', name: 'email' });
    expect(valuesOf(out.project, 'A2').link).toEqual({
      annotationId: 'A',
      key: 'form.name',
    });
    expect((valuesOf(out.project, 'A2').meta as { owner: JsonValue }).owner).toEqual({
      annotationId: 'A',
      key: 'form.name',
    });
    expect(itemsOf(out.project)[0]?.price?.link).toEqual({
      annotationId: 'A',
      key: 'form.name',
    });
    expect(out.steps[0]).toMatchObject({ refs: 3 });
  });

  it('rename-field of the object itself rewrites the refs to its subfields', () => {
    const p = setRaw(base(), 'A2', {
      link: { annotationId: 'A', key: 'form.fieldName' },
    });
    const next = objectNext(
      [{ op: 'rename-field', type: 'avatar', from: 'form', to: 'contact' }],
      (raw) => {
        fieldOf(raw, 'form').key = 'contact';
      },
    );
    const out = run(p, next);
    expect(valuesOf(out.project, 'A').contact).toEqual({
      formId: 'F1',
      fieldName: 'email',
    });
    expect(valuesOf(out.project, 'A2').link).toEqual({
      annotationId: 'A',
      key: 'contact.fieldName',
    });
    expect(out.steps[0]).toMatchObject({ values: 1, refs: 1 });
  });

  it('a rename-field across holders moves nothing and leaves the refs as they were', () => {
    const p = setRaw(base(), 'A2', {
      link: { annotationId: 'A', key: 'form.fieldName' },
    });
    // The check refuses this step in a file; the runner is given one anyway and must not invent a move
    const next: Spec = {
      ...objectSpec(),
      version: 2,
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [
            {
              op: 'rename-field',
              type: 'avatar',
              from: 'form.fieldName',
              to: 'meta.owner',
            },
          ],
        },
      ],
    };
    const out = run(p, next);
    expect(valuesOf(out.project, 'A2').link).toEqual({
      annotationId: 'A',
      key: 'form.fieldName',
    });
    expect(out.steps[0]).toMatchObject({ refs: 0 });
  });

  it('a top-level path and a table path behave as before', () => {
    const next = objectNext(
      [{ op: 'rename-field', type: 'avatar', from: 'title', to: 'headline' }],
      (raw) => {
        avatarFields(raw)[0]!.key = 'headline';
      },
    );
    const out = run(base(), next);
    expect(valuesOf(out.project, 'A')).toMatchObject({ headline: 'Ana' });
    expect(valuesOf(out.project, 'A')).not.toHaveProperty('title');
  });

  it('the impact lists the values a step loses, by path', () => {
    const next = objectNext(
      [{ op: 'remove-field', type: 'list', field: 'items.price.tiers.from' }],
      (raw) => {
        const columns = fieldOf(raw, 'items', 'price', 'tiers').columns as ObjectRaw[];
        columns.splice(
          columns.findIndex((f) => f.key === 'from'),
          1,
        );
      },
    );
    const impact = specializationUpdateImpact(base(), next);
    expect(impact.losses.map((l) => [l.field, l.rowId, l.value])).toEqual([
      ['items.price.tiers.from', 'T1', 10],
      ['items.price.tiers.from', 'T2', 100],
    ]);
  });
});
