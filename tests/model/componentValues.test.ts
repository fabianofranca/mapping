import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addTableRow,
  addTypedAnnotation,
  createMarking,
  drawingValues,
  modelMessage,
  setFieldValue,
  setTableCell,
  type JsonValue,
  type Project,
} from '../../src/model';
import { SPEC_ID, componentProject, testSpec } from './componentFixtures';
import { addChip, addStyle, chipProject, chipSpec } from './styleFixtures';
import { nestedSpec, nestedWorld } from './nestedFixtures';
import { objectProject, objectSpec } from './objectFixtures';

const CHIP_TYPE = chipSpec().layers[0]!.annotationTypes.find((t) => t.id === 'chip')!;
const TEXT = (testSpec().layers[0]?.annotationTypes ?? []).find((t) => t.id === 'text')!;

/** Writes values straight into the annotation, without the actions' validation (scenarios the model would refuse). */
function withValues(p: Project, id: string, patch: Record<string, JsonValue>): Project {
  return {
    ...p,
    annotations: p.annotations.map((a) =>
      a.id === id ? { ...a, values: { ...a.values, ...patch } } : a,
    ),
  };
}

function base(): Project {
  let p = componentProject();
  for (const [id, y] of [
    ['M1', 0],
    ['M2', 100],
    ['M3', 200],
  ] as const) {
    p = createMarking(p, {
      id,
      containerId: 'I1',
      rect: { x: 0, y, width: 100, height: 50 },
    });
  }
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LS1',
    type: { specId: SPEC_ID, typeId: 'text' },
  });
  p = addTypedAnnotation(p, {
    id: 'A3',
    markingId: 'M3',
    layerId: 'LS1',
    type: { specId: SPEC_ID, typeId: 'text' },
  });
  p = setFieldValue(p, 'A3', 'label', 'Target');
  p = addAnnotation(p, {
    id: 'A2',
    markingId: 'M2',
    layerId: 'L1',
    entries: [{ id: 'E1', key: 'key', value: 'Tuple value' }],
  });
  return p;
}

const annotation = (p: Project, id: string) => p.annotations.find((a) => a.id === id)!;
const valuesOf = (p: Project, id = 'A1') => drawingValues(p, annotation(p, id), TEXT);

describe('drawingValues: simple types', () => {
  it('string, number, enum and date; empty becomes null; table becomes the list of rows', () => {
    let p = base();
    p = setFieldValue(p, 'A1', 'label', 'Hi there');
    p = setFieldValue(p, 'A1', 'count', 7);
    p = setFieldValue(p, 'A1', 'kind', 'b');
    p = setFieldValue(p, 'A1', 'when', '2026-10-17');
    p = addTableRow(p, 'A1', 'items', 'R1');
    p = setTableCell(p, 'A1', 'items', 'R1', 'name', 'x');
    const { values, warnings } = valuesOf(p);
    expect(values).toEqual({
      label: 'Hi there',
      count: 7,
      kind: 'b',
      when: '2026-10-17',
      target: null,
      items: [{ name: 'x' }],
    });
    expect(warnings).toEqual([]);
  });

  it('the keys follow the order of the type fields', () => {
    expect(Object.keys(valuesOf(base()).values)).toEqual(TEXT.fields.map((f) => f.key));
  });

  it('the field default applies when the annotation received it on creation', () => {
    const { values } = valuesOf(base());
    expect(values.label).toBe('Hello');
    expect(values.kind).toBe('a');
    expect(values.count).toBeNull();
  });

  it('empty text and an absent value become null', () => {
    let p = base();
    p = withValues(p, 'A1', { label: '', count: null });
    const { values } = valuesOf(withValues(p, 'A1', {}));
    expect(values.label).toBeNull();
    expect(values.count).toBeNull();
    const noKey = {
      ...p,
      annotations: p.annotations.map((a) => (a.id === 'A1' ? { ...a, values: {} } : a)),
    };
    expect(valuesOf(noKey).values.kind).toBeNull();
  });

  it('a value of the wrong type does not go into the drawing', () => {
    const p = withValues(base(), 'A1', { label: 5, count: 'x', kind: 3 });
    const { values } = valuesOf(p);
    expect(values.label).toBeNull();
    expect(values.count).toBeNull();
    expect(values.kind).toBeNull();
  });
});

const BROKEN_TARGET = modelMessage(
  'value.refBroken',
  { key: 'target' },
  'broken reference: target',
);

describe('drawingValues: references', () => {
  it('FieldRef: the simple value of the target field', () => {
    let p = base();
    p = setFieldValue(p, 'A1', 'target', { annotationId: 'A3', key: 'label' });
    expect(valuesOf(p).values.target).toBe('Target');
    expect(valuesOf(p).warnings).toEqual([]);
  });

  it('FieldRef to a number becomes a number', () => {
    // The `count` field has no tag: write it directly.
    let p = withValues(base(), 'A3', { count: 12 });
    p = withValues(p, 'A1', { target: { annotationId: 'A3', key: 'count' } });
    expect(valuesOf(p).values.target).toBe(12);
  });

  it('EntryRef: the value of the tuple of the free annotation', () => {
    let p = base();
    p = setFieldValue(p, 'A1', 'target', { annotationId: 'A2', entryId: 'E1' });
    expect(valuesOf(p).values.target).toBe('Tuple value');
  });

  it('RowRef: the row label (rowLabel column), or the position when empty', () => {
    let p = base();
    p = addTableRow(p, 'A3', 'items', 'R1');
    p = addTableRow(p, 'A3', 'items', 'R2');
    p = setTableCell(p, 'A3', 'items', 'R1', 'name', 'Row one');
    p = setFieldValue(p, 'A1', 'target', {
      annotationId: 'A3',
      key: 'items',
      rowId: 'R1',
    });
    expect(valuesOf(p).values.target).toBe('Row one');
    p = setFieldValue(p, 'A1', 'target', {
      annotationId: 'A3',
      key: 'items',
      rowId: 'R2',
    });
    expect(valuesOf(p).values.target).toBe('#2');
  });

  it('more than one level: the target is another reference, it is not followed', () => {
    let p = base();
    p = withValues(p, 'A3', { target: { annotationId: 'A2', entryId: 'E1' } });
    p = withValues(p, 'A1', { target: { annotationId: 'A3', key: 'target' } });
    const { values, warnings } = valuesOf(p);
    expect(values.target).toBeNull();
    expect(warnings).toEqual([
      modelMessage(
        'value.refDeep',
        { key: 'target' },
        'reference through more than one level: target',
      ),
    ]);
  });

  it('cycle: the target goes back to the annotation itself', () => {
    const p = withValues(base(), 'A1', { target: { annotationId: 'A1', key: 'label' } });
    const { values, warnings } = valuesOf(p);
    expect(values.target).toBeNull();
    expect(warnings).toEqual([
      modelMessage('value.refCycle', { key: 'target' }, 'reference cycle: target'),
    ]);
  });

  it('broken reference: a target that does not exist, or a format that is not a reference', () => {
    let p = withValues(base(), 'A1', { target: { annotationId: 'ZZ', key: 'label' } });
    expect(valuesOf(p).values.target).toBeNull();
    expect(valuesOf(p).warnings).toEqual([BROKEN_TARGET]);
    p = withValues(p, 'A1', {
      target: { annotationId: 'A3', key: 'items', rowId: 'nonexistent' },
    });
    expect(valuesOf(p).warnings).toEqual([BROKEN_TARGET]);
    p = withValues(p, 'A1', { target: 'loose text' });
    expect(valuesOf(p).warnings).toEqual([BROKEN_TARGET]);
    p = withValues(p, 'A1', { target: { annotationId: 'A2', entryId: 'EX' } });
    expect(valuesOf(p).warnings).toEqual([BROKEN_TARGET]);
  });

  it('an empty reference does not warn', () => {
    const p = withValues(base(), 'A1', { target: null });
    expect(valuesOf(p)).toEqual({
      values: expect.objectContaining({ target: null }),
      warnings: [],
    });
  });
});

describe('drawingValues follows a style (TS4, #4147)', () => {
  it('a linked field stored empty reads the style value; an override wins; no style changes nothing', () => {
    const styled = (extra: Record<string, JsonValue> = {}) => {
      let q = addStyle(chipProject(), 'S1', { tint: '#AABBCC', size: 'm' });
      q = addChip(q, 'A1', { style: 'S1' });
      for (const [k, v] of Object.entries(extra)) q = setFieldValue(q, 'A1', k, v);
      return q;
    };
    const read = (q: Project) =>
      drawingValues(
        q,
        q.annotations.find((a) => a.id === 'A1')!,
        CHIP_TYPE,
      ).values;
    expect(read(styled())).toMatchObject({ tint: '#AABBCC', size: 'm' });
    expect(read(styled({ tint: '#010203' }))).toMatchObject({
      tint: '#010203',
      size: 'm',
    });
    const plain = addChip(chipProject(), 'A1');
    expect(read(plain)).toMatchObject({ tint: '#112233', size: null });
  });
});

describe('drawingValues with nested rows (NT6, decision 24)', () => {
  const type = (id: string) =>
    nestedSpec().layers[0]!.annotationTypes.find((t) => t.id === id)!;

  it('a table column is its own list of rows at every depth; each row has every column; an empty sub-table is []', () => {
    const p = nestedWorld();
    const { values, warnings } = drawingValues(p, annotation(p, 'P'), type('picker'));
    expect(warnings).toEqual([]);
    expect(values.variations).toEqual([
      {
        section: 'Color',
        options: [
          { value: 'Black', state: null, extras: [{ note: null }] },
          { value: 'White', state: null, extras: [] },
        ],
      },
      { section: 'Size', options: [{ value: null, state: null, extras: [] }] },
    ]);
    expect(values.groups).toEqual([]);
  });

  it('a ref cell is resolved one level at every depth; a broken one warns with the 1-based nested path', () => {
    let p = nestedWorld();
    p = addTableRow(p, 'C', 'picks', 'K1');
    p = addTableRow(p, 'C', 'picks', 'K2', { rowId: 'K1', column: 'inner' });
    p = addTableRow(p, 'C', 'picks', 'K3', { rowId: 'K1', column: 'inner' });
    p = setTableCell(p, 'C', 'picks', 'K1', 'choice', {
      annotationId: 'P',
      key: 'variations',
      rowId: 'O2',
    });
    p = setTableCell(p, 'C', 'picks', 'K2', 'target', {
      annotationId: 'P',
      key: 'variations',
      rowId: 'O1',
    });
    p = withValues(p, 'C', {
      picks: (annotation(p, 'C').values?.picks as JsonValue[]).map((row) =>
        (row as Record<string, JsonValue>)._id === 'K1'
          ? {
              ...(row as Record<string, JsonValue>),
              inner: [
                ...((row as Record<string, JsonValue>).inner as JsonValue[]).slice(0, 1),
                { _id: 'K3', target: { annotationId: 'ZZ', key: 'variations' } },
              ],
            }
          : row,
      ),
    });
    const { values, warnings } = drawingValues(p, annotation(p, 'C'), type('chooser'));
    expect(values.picks).toEqual([
      { choice: 'White', inner: [{ target: 'Black' }, { target: null }] },
    ]);
    expect(warnings).toEqual([
      modelMessage(
        'value.refBroken',
        { key: 'picks[1].inner[2].target' },
        'broken reference: picks[1].inner[2].target',
      ),
    ]);
  });
});

describe('drawingValues with object fields (OB5)', () => {
  const type = (id: string) =>
    objectSpec().layers[0]!.annotationTypes.find((t) => t.id === id)!;

  it('an object is a nested value with every inner key; an absent object has every key empty; inner tables are rows', () => {
    let p = objectProject();
    p = setFieldValue(p, 'A', 'variant.kind', 'photo');
    p = setFieldValue(p, 'A', 'variant.url', 'u.png');
    const { values, warnings } = drawingValues(p, annotation(p, 'A'), type('avatar'));
    expect(warnings).toEqual([]);
    expect(values.variant).toEqual({
      kind: 'photo',
      category: null,
      label: null,
      url: 'u.png',
      size: 12,
    });
    expect(values.meta).toEqual({ owner: null, deep: { note: null, count: null } });
    expect(values.filters).toEqual({ mode: 'all', chips: [] });
    const bare = withValues(p, 'A', { variant: null, meta: 7 });
    const out = drawingValues(bare, annotation(bare, 'A'), type('avatar')).values;
    expect(out.variant).toEqual({
      kind: null,
      category: null,
      label: null,
      url: null,
      size: null,
    });
    expect(out.meta).toEqual({ owner: null, deep: { note: null, count: null } });
  });

  it('an inner ref is resolved one level and warns with the dotted path', () => {
    let p = objectProject();
    p = setFieldValue(p, 'A2', 'form.fieldName', 'email');
    p = setFieldValue(p, 'A', 'meta.owner', {
      annotationId: 'A2',
      key: 'form.fieldName',
    });
    const ok = drawingValues(p, annotation(p, 'A'), type('avatar'));
    expect((ok.values.meta as Record<string, unknown>).owner).toBe('email');
    expect(ok.warnings).toEqual([]);
    const broken = withValues(p, 'A', {
      meta: { owner: { annotationId: 'ZZ', key: 'x' } },
    });
    const out = drawingValues(broken, annotation(broken, 'A'), type('avatar'));
    expect(out.warnings).toEqual([
      modelMessage(
        'value.refBroken',
        { key: 'meta.owner' },
        'broken reference: meta.owner',
      ),
    ]);
  });

  it('a table column that is an object nests too, with the path items[1].price.link', () => {
    let p = objectProject();
    p = addTableRow(p, 'L', 'items', 'R1');
    p = setTableCell(p, 'L', 'items', 'R1', 'name', 'Tea');
    p = withValues(p, 'L', {
      items: [
        {
          _id: 'R1',
          name: 'Tea',
          price: { amount: 3, link: { annotationId: 'ZZ', key: 'x' } },
        },
      ],
    });
    const { values, warnings } = drawingValues(p, annotation(p, 'L'), type('list'));
    expect(values.items).toEqual([
      {
        name: 'Tea',
        price: { amount: 3, currency: null, link: null, tiers: [] },
      },
    ]);
    expect(warnings).toEqual([
      modelMessage(
        'value.refBroken',
        { key: 'items[1].price.link' },
        'broken reference: items[1].price.link',
      ),
    ]);
  });
});
