// Object values in the project (stage #4557, OB2; decisions 12 and 26): the defaults build an object from the inner
// defaults, a write takes a path and lands inside objects (and inside a row's object), a table inside an object holds
// rows that the row operations reach, and `_id` is unique in the whole tree of the top-level field.
import { describe, expect, it } from 'vitest';
import {
  addTableRow,
  defaultFieldValue,
  defaultValues,
  deserialize,
  ModelError,
  removeTableRow,
  serialize,
  setFieldValue,
  setFieldValues,
  setTableCell,
  setTableCells,
  specFiles,
  validateProject,
  type JsonValue,
  type Project,
  typedValuesToPairs,
} from '../../src/model';
import { isEmptyValue } from '../../src/model/fieldValues';
import { findTableRow, walkTableTree } from '../../src/model/tableTree';
import type { SpecObjectField, SpecTableColumn } from '../../src/model/spec';
import { objectProject, objectSpec } from './objectFixtures';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
  return 'ok';
}

const valuesOf = (p: Project, id: string) =>
  p.annotations.find((a) => a.id === id)!.values!;
const fieldsOf = (typeId: string) =>
  objectSpec().layers[0]!.annotationTypes.find((t) => t.id === typeId)!.fields;
const objectOf = (typeId: string, at: number) => fieldsOf(typeId)[at] as SpecObjectField;
const tableOf = (typeId: string, at: number) => fieldsOf(typeId)[at] as SpecTableColumn;

describe('the defaults of an object', () => {
  it('build the object from the inner defaults; a table inside starts with no rows', () => {
    const [variant, form, filters, meta] = [
      fieldsOf('avatar')[1]!,
      fieldsOf('avatar')[2]!,
      fieldsOf('avatar')[3]!,
      fieldsOf('avatar')[4]!,
    ];
    expect(defaultFieldValue(variant)).toEqual({
      kind: 'initial',
      category: null,
      label: null,
      url: null,
      size: 12,
    });
    expect(defaultFieldValue(form)).toEqual({ formId: null, fieldName: null });
    expect(defaultFieldValue(filters)).toEqual({ mode: 'all', chips: [] });
    expect(defaultFieldValue(meta)).toEqual({
      owner: null,
      deep: { note: null, count: null },
    });
  });

  it('are in every new annotation, in the type order', () => {
    const type = objectSpec().layers[0]!.annotationTypes[0]!;
    expect(Object.keys(defaultValues(type))).toEqual(type.fields.map((f) => f.key));
    expect(valuesOf(objectProject(), 'A').form).toEqual({
      formId: null,
      fieldName: null,
    });
  });

  it('give an object column the inner defaults in a new row, with its nested table empty', () => {
    const p = addTableRow(objectProject(), 'L', 'items', 'R1');
    expect(valuesOf(p, 'L').items).toEqual([
      {
        _id: 'R1',
        name: null,
        price: { amount: null, currency: 'usd', link: null, tiers: [] },
      },
    ]);
  });
});

describe('a write at a path', () => {
  it('writes a subfield and keeps its siblings and every other field', () => {
    const p = setFieldValue(objectProject(), 'A', ['variant', 'label'], 'AB');
    expect(valuesOf(p, 'A').variant).toEqual({
      kind: 'initial',
      category: null,
      label: 'AB',
      url: null,
      size: 12,
    });
    expect(valuesOf(p, 'A').form).toEqual({ formId: null, fieldName: null });
  });

  it('accepts a dotted key and writes several paths in one call', () => {
    const p = setFieldValues(objectProject(), 'A', {
      title: 'T',
      'variant.label': 'AB',
      'meta.deep.note': 'n',
    });
    expect(valuesOf(p, 'A').title).toBe('T');
    expect((valuesOf(p, 'A').variant as Record<string, JsonValue>).label).toBe('AB');
    expect(valuesOf(p, 'A').meta).toEqual({
      owner: null,
      deep: { note: 'n', count: null },
    });
  });

  it('clears a subfield with null or empty text', () => {
    let p = setFieldValue(objectProject(), 'A', ['variant', 'label'], 'AB');
    p = setFieldValue(p, 'A', ['variant', 'label'], '');
    expect((valuesOf(p, 'A').variant as Record<string, JsonValue>).label).toBeNull();
  });

  it('creates the object when the stored one is null, with only the written key', () => {
    let p = setFieldValue(objectProject(), 'A', 'form', null);
    expect(valuesOf(p, 'A').form).toBeNull();
    p = setFieldValue(p, 'A', ['form', 'formId'], 'F1');
    expect(valuesOf(p, 'A').form).toEqual({ formId: 'F1' });
  });

  it('a top-level key behaves as before: same value, same failures', () => {
    const p = setFieldValue(objectProject(), 'A', 'title', 'T');
    expect(valuesOf(p, 'A').title).toBe('T');
    expect(code(() => setFieldValue(objectProject(), 'A', 'nope', 'x'))).toBe(
      'unknown-field',
    );
    expect(code(() => setFieldValue(objectProject(), 'A', 'title', 3))).toBe(
      'invalid-value',
    );
  });

  it('validates the leaf against its inner field', () => {
    const p = objectProject();
    expect(code(() => setFieldValue(p, 'A', ['variant', 'kind'], 'nope'))).toBe(
      'unknown-option',
    );
    expect(code(() => setFieldValue(p, 'A', ['variant', 'size'], 'big'))).toBe(
      'invalid-value',
    );
    expect(code(() => setFieldValue(p, 'A', ['variant', 'zzz'], 'x'))).toBe(
      'unknown-field',
    );
    expect(code(() => setFieldValue(p, 'A', ['variant', 'kind', 'deeper'], 'x'))).toBe(
      'invalid-value',
    );
    expect(code(() => setFieldValue(p, 'A', ['title', 'x'], 'x'))).toBe('invalid-value');
  });

  it('writes nothing when one of several paths fails', () => {
    const p = objectProject();
    expect(
      code(() => setFieldValues(p, 'A', { title: 'T', 'variant.kind': 'nope' })),
    ).toBe('unknown-option');
  });

  it('sets a whole object, checking each inner value and refusing an unknown key', () => {
    const p = setFieldValue(objectProject(), 'A', 'form', {
      formId: 'F',
      fieldName: 'f',
    });
    expect(valuesOf(p, 'A').form).toEqual({ formId: 'F', fieldName: 'f' });
    expect(code(() => setFieldValue(p, 'A', 'form', { formId: 3 }))).toBe(
      'invalid-value',
    );
    expect(code(() => setFieldValue(p, 'A', 'form', { nope: 'x' }))).toBe(
      'unknown-field',
    );
    expect(code(() => setFieldValue(p, 'A', 'form', 'text'))).toBe('invalid-value');
    expect(code(() => setFieldValue(p, 'A', 'form', ['x']))).toBe('invalid-value');
  });

  it('keeps a hidden value when the discriminator changes', () => {
    let p = setFieldValue(objectProject(), 'A', ['variant', 'label'], 'AB');
    p = setFieldValue(p, 'A', ['variant', 'kind'], 'photo');
    expect((valuesOf(p, 'A').variant as Record<string, JsonValue>).label).toBe('AB');
  });
});

describe('a ref inside an object', () => {
  function withTarget(): Project {
    return setFieldValue(objectProject(), 'A2', ['form', 'fieldName'], 'email');
  }

  it('accepts a field target with a dotted key', () => {
    const p = setFieldValue(withTarget(), 'A', ['meta', 'owner'], {
      annotationId: 'A2',
      key: 'form.fieldName',
    });
    expect((valuesOf(p, 'A').meta as Record<string, JsonValue>).owner).toEqual({
      annotationId: 'A2',
      key: 'form.fieldName',
    });
  });

  it('refuses an untagged subfield, itself and a value that is not a reference', () => {
    const p = withTarget();
    const owner = ['meta', 'owner'];
    expect(
      code(() =>
        setFieldValue(p, 'A', owner, { annotationId: 'A2', key: 'form.formId' }),
      ),
    ).toBe('ref-not-accepted');
    expect(
      code(() =>
        setFieldValue(p, 'A2', owner, { annotationId: 'A2', key: 'form.fieldName' }),
      ),
    ).toBe('self-ref');
    expect(code(() => setFieldValue(p, 'A', owner, 'text'))).toBe('invalid-value');
  });
});

describe('a table inside an object', () => {
  function chips(): Project {
    let p = addTableRow(objectProject(), 'A', 'filters.chips', 'C1');
    p = addTableRow(p, 'A', 'filters.chips', 'C2');
    return setTableCell(p, 'A', 'filters', 'C1', 'label', 'One');
  }

  it('adds rows to the table at a dotted key, with the columns defaults', () => {
    const p = chips();
    expect(valuesOf(p, 'A').filters).toEqual({
      mode: 'all',
      chips: [
        { _id: 'C1', label: 'One', color: null },
        { _id: 'C2', label: null, color: null },
      ],
    });
  });

  it('finds a row of that table through the top-level field, at any depth', () => {
    const p = chips();
    const field = objectOf('avatar', 3);
    const found = findTableRow(valuesOf(p, 'A').filters, field, 'C2');
    expect(found?.row._id).toBe('C2');
    expect(found?.index).toBe(1);
    expect(walkTableTree(valuesOf(p, 'A').filters, field).map((r) => r.row._id)).toEqual([
      'C1',
      'C2',
    ]);
  });

  it('edits and removes a row by its `_id`, with the key of the top-level field', () => {
    let p = setTableCells(chips(), 'A', 'filters', 'C2', { color: 'red', label: 'Two' });
    expect((valuesOf(p, 'A').filters as Record<string, JsonValue>).chips).toEqual([
      { _id: 'C1', label: 'One', color: null },
      { _id: 'C2', label: 'Two', color: 'red' },
    ]);
    p = removeTableRow(p, 'A', 'filters', 'C1');
    expect(
      (
        (valuesOf(p, 'A').filters as Record<string, JsonValue>).chips as { _id: string }[]
      ).map((r) => r._id),
    ).toEqual(['C2']);
  });

  it('refuses a duplicate `_id` anywhere in the top-level field, and a key that is not a table', () => {
    const p = chips();
    expect(code(() => addTableRow(p, 'A', 'filters.chips', 'C1'))).toBe('duplicate-id');
    expect(code(() => addTableRow(p, 'A', 'filters.mode', 'C9'))).toBe('invalid-value');
    expect(code(() => addTableRow(p, 'A', 'filters', 'C9'))).toBe('invalid-value');
    expect(code(() => removeTableRow(p, 'A', 'filters', 'nope'))).toBe('not-found');
  });

  it('reports a repeated `_id` in the tree as `duplicate-row-id`', () => {
    const p = chips();
    const broken: Project = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'A'
          ? {
              ...a,
              values: {
                ...a.values,
                filters: { mode: 'all', chips: [{ _id: 'X' }, { _id: 'X' }] },
              },
            }
          : a,
      ),
    };
    expect(validateProject(broken).map((i) => i.code)).toContain('duplicate-row-id');
  });
});

describe('an object inside a row', () => {
  function priced(): Project {
    let p = addTableRow(objectProject(), 'L', 'items', 'R1');
    p = addTableRow(p, 'L', 'items', 'R2');
    return p;
  }
  const priceOf = (p: Project, row: number) =>
    (
      (valuesOf(p, 'L').items as Record<string, JsonValue>[])[row] as Record<
        string,
        JsonValue
      >
    ).price as Record<string, JsonValue>;

  it('writes a subfield of the cell with a dotted column, keeping the siblings', () => {
    const p = setTableCell(priced(), 'L', 'items', 'R2', 'price.amount', 5);
    expect(priceOf(p, 1)).toEqual({ amount: 5, currency: 'usd', link: null, tiers: [] });
    expect(priceOf(p, 0).amount).toBeNull();
  });

  it('writes the whole cell, checking each inner value', () => {
    const p = setTableCell(priced(), 'L', 'items', 'R1', 'price', {
      amount: 3,
      currency: 'eur',
    });
    expect(priceOf(p, 0)).toEqual({ amount: 3, currency: 'eur' });
    expect(
      code(() => setTableCell(priced(), 'L', 'items', 'R1', 'price', { amount: 'x' })),
    ).toBe('invalid-value');
    expect(
      code(() => setTableCell(priced(), 'L', 'items', 'R1', 'price.currency', 'gbp')),
    ).toBe('unknown-option');
    expect(code(() => setTableCell(priced(), 'L', 'items', 'R1', 'price.zzz', 1))).toBe(
      'unknown-field',
    );
  });

  it('adds a row to a table inside the object, at a dotted column of its row', () => {
    let p = addTableRow(priced(), 'L', 'items', 'T1', {
      rowId: 'R2',
      column: 'price.tiers',
    });
    p = addTableRow(p, 'L', 'items', 'T2', { rowId: 'R2', column: 'price.tiers' });
    expect(priceOf(p, 1).tiers).toEqual([
      { _id: 'T1', name: null, from: null },
      { _id: 'T2', name: null, from: null },
    ]);
    p = setTableCell(p, 'L', 'items', 'T2', 'from', 10);
    expect((priceOf(p, 1).tiers as { from: JsonValue }[])[1]!.from).toBe(10);
    p = removeTableRow(p, 'L', 'items', 'T1');
    expect((priceOf(p, 1).tiers as { _id: string }[]).map((r) => r._id)).toEqual(['T2']);
  });

  it('refuses a duplicate `_id` across the row tree and a column that is not a table', () => {
    const p = priced();
    expect(
      code(() =>
        addTableRow(p, 'L', 'items', 'R1', { rowId: 'R2', column: 'price.tiers' }),
      ),
    ).toBe('duplicate-id');
    expect(
      code(() =>
        addTableRow(p, 'L', 'items', 'T1', { rowId: 'R2', column: 'price.amount' }),
      ),
    ).toBe('invalid-value');
    expect(
      code(() =>
        addTableRow(p, 'L', 'items', 'T1', { rowId: 'R2', column: 'price.zzz' }),
      ),
    ).toBe('unknown-field');
  });

  it('walks the rows of the tree, the table inside the object included', () => {
    let p = addTableRow(priced(), 'L', 'items', 'T1', {
      rowId: 'R2',
      column: 'price.tiers',
    });
    p = addTableRow(p, 'L', 'items', 'T2', { rowId: 'R1', column: 'price.tiers' });
    const field = tableOf('list', 0);
    const rows = walkTableTree(valuesOf(p, 'L').items, field);
    expect(rows.map((r) => [r.row._id, r.depth])).toEqual([
      ['R1', 1],
      ['T2', 2],
      ['R2', 1],
      ['T1', 2],
    ]);
    const inner = rows.find((r) => r.row._id === 'T1')!;
    expect(inner.parent?.row._id).toBe('R2');
    expect(inner.column).toBe('price.tiers');
  });
});

describe('the emptiness of an object', () => {
  const field = objectOf('avatar', 3);

  it('is empty when every inner value is empty', () => {
    expect(isEmptyValue(null, field)).toBe(true);
    expect(isEmptyValue({}, field)).toBe(true);
    expect(isEmptyValue({ mode: null, chips: [] }, field)).toBe(true);
    expect(isEmptyValue({ mode: 'all', chips: [] }, field)).toBe(false);
    expect(isEmptyValue({ mode: null, chips: [{ _id: 'C' }] }, field)).toBe(false);
  });

  it('keeps the text and reference rules when no object field is given', () => {
    expect(isEmptyValue('')).toBe(true);
    expect(isEmptyValue({})).toBe(false);
  });
});

describe('a project with objects', () => {
  it('round-trips through serialize and parse unchanged', () => {
    let p = setFieldValue(objectProject(), 'A', ['variant', 'label'], 'AB');
    p = addTableRow(p, 'A', 'filters.chips', 'C1');
    p = addTableRow(p, 'L', 'items', 'R1');
    p = addTableRow(p, 'L', 'items', 'T1', { rowId: 'R1', column: 'price.tiers' });
    const read = deserialize(serialize(p), undefined, specFiles(p));
    if (!read.ok) throw new Error('did not parse');
    const again = read.project;
    expect(again).toEqual(p);
    expect(serialize(again)).toBe(serialize(p));
    expect(validateProject(p)).toEqual([]);
  });
});

describe('the free version of an object (pairs)', () => {
  const pairs = (p: Project, id: string) =>
    typedValuesToPairs(
      p,
      p.annotations.find((a) => a.id === id)!,
    ).map((x) => `${x.key}=${x.value}`);

  it('flattens an object to pairs at dotted keys, a table inside to rows, leaving hidden subfields out', () => {
    let p = setFieldValue(objectProject(), 'A', ['variant', 'label'], 'AB');
    p = setFieldValue(p, 'A', ['variant', 'kind'], 'photo');
    p = setFieldValue(p, 'A', ['variant', 'url'], 'x.png');
    p = addTableRow(p, 'A', 'filters.chips', 'C1');
    p = setTableCell(p, 'A', 'filters', 'C1', 'label', 'Primary');
    p = setFieldValue(p, 'A2', ['form', 'fieldName'], 'email');
    p = setFieldValue(p, 'A', ['meta', 'owner'], {
      annotationId: 'A2',
      key: 'form.fieldName',
    });
    const out = pairs(p, 'A');
    expect(out).toContain('variant.kind=photo');
    expect(out).toContain('variant.url=x.png');
    expect(out).toContain('variant.size=12');
    expect(out.some((x) => x.startsWith('variant.label'))).toBe(false);
    expect(out).toContain('filters.mode=all');
    expect(out).toContain('filters.chips[1].label=Primary');
    expect(out.find((x) => x.startsWith('meta.owner='))).toMatch(/^meta\.owner=→ /);
  });

  it('flattens the object cell of a row', () => {
    let p = addTableRow(objectProject(), 'L', 'items', 'R1');
    p = setTableCell(p, 'L', 'items', 'R1', 'price.amount', 5);
    p = addTableRow(p, 'L', 'items', 'T1', { rowId: 'R1', column: 'price.tiers' });
    p = setTableCell(p, 'L', 'items', 'T1', 'from', 10);
    expect(pairs(p, 'L')).toEqual([
      'items[1].price.amount=5',
      'items[1].price.currency=usd',
      'items[1].price.tiers[1].from=10',
    ]);
  });
});
