// `ref` values and targets with objects (stage #4557, OB2; decisions 11 and 16): a tagged subfield is a target through a
// `FieldRef` whose `key` is the dotted path, a `ref` inside an object (or inside a row's object) is read by `refsOf` with
// that path, a row of a table inside an object is a target as any row, and a subfield renamed away breaks the reference.
import { describe, expect, it } from 'vitest';
import {
  addTableRow,
  getBacklinks,
  isRefAccepted,
  parseRefValue,
  refTargetText,
  refsOf,
  resolveRef,
  setFieldValue,
  setTableCell,
  type JsonValue,
  type Project,
} from '../../src/model';
import {
  findCellRefTargets,
  findRefTargets,
  refColumnOf,
  refFieldOf,
  refPathText,
} from '../../src/model/refs';
import { objectProject } from './objectFixtures';

const ref = (value: JsonValue) => {
  const parsed = parseRefValue(value);
  if (!parsed) throw new Error('not a reference');
  return parsed;
};

/** `A2` with a filled `form.fieldName` and a chip row; `A` points at the subfield from `meta.owner` and `link`. */
function world(): Project {
  let p = objectProject();
  p = setFieldValue(p, 'A2', ['form', 'fieldName'], 'email');
  p = addTableRow(p, 'A2', 'filters.chips', 'C1');
  p = setTableCell(p, 'A2', 'filters', 'C1', 'label', 'Primary');
  p = setFieldValue(p, 'A', ['meta', 'owner'], {
    annotationId: 'A2',
    key: 'form.fieldName',
  });
  p = setFieldValue(p, 'A', 'link', { annotationId: 'A2', key: 'filters', rowId: 'C1' });
  return p;
}

describe('a field target with a dotted key', () => {
  it('resolves to the inner field, with its tags', () => {
    const target = resolveRef(
      world(),
      ref({ annotationId: 'A2', key: 'form.fieldName' }),
    );
    expect(target?.kind).toBe('field');
    if (target?.kind !== 'field') return;
    expect(target.key).toBe('form.fieldName');
    expect(target.field?.key).toBe('fieldName');
    expect(target.field?.type).toBe('string');
  });

  it('is accepted by the tags of the inner field only', () => {
    const p = world();
    const accepts = { tags: ['form-field'] };
    expect(
      isRefAccepted(p, 'A', accepts, ref({ annotationId: 'A2', key: 'form.fieldName' })),
    ).toBe(true);
    expect(
      isRefAccepted(p, 'A', accepts, ref({ annotationId: 'A2', key: 'form.formId' })),
    ).toBe(false);
    // An object is not a target as a whole.
    expect(isRefAccepted(p, 'A', accepts, ref({ annotationId: 'A2', key: 'form' }))).toBe(
      false,
    );
  });

  it('is broken when the path names no field, goes through a simple field, or the subfield is gone', () => {
    const p = world();
    expect(resolveRef(p, ref({ annotationId: 'A2', key: 'form.nope' }))).toBeNull();
    expect(resolveRef(p, ref({ annotationId: 'A2', key: 'title.deeper' }))).toBeNull();
    // The type loses the subfield (a renamed `fieldName`): the reference is broken, not an annotation-level field.
    const renamed: Project = {
      ...p,
      specializations: p.specializations.map((s) =>
        s.spec === null
          ? s
          : {
              ...s,
              spec: {
                ...s.spec,
                layers: s.spec.layers.map((l) => ({
                  ...l,
                  annotationTypes: l.annotationTypes.map((t) => ({
                    ...t,
                    fields: t.fields.map((f) =>
                      f.type === 'object' && f.key === 'form'
                        ? {
                            ...f,
                            fields: f.fields.map((g) =>
                              g.key === 'fieldName' ? { ...g, key: 'name' } : g,
                            ),
                          }
                        : f,
                    ),
                  })),
                })),
              },
            },
      ),
    };
    expect(
      resolveRef(renamed, ref({ annotationId: 'A2', key: 'form.fieldName' })),
    ).toBeNull();
  });

  it('is found by the path in the value when the annotation has no type', () => {
    const free: Project = {
      ...world(),
      annotations: world().annotations.map((a) =>
        a.id === 'A2' ? { ...a, type: null, values: { form: { fieldName: 'x' } } } : a,
      ),
    };
    expect(
      resolveRef(free, ref({ annotationId: 'A2', key: 'form.fieldName' }))?.kind,
    ).toBe('field');
    expect(resolveRef(free, ref({ annotationId: 'A2', key: 'form.other' }))).toBeNull();
  });
});

describe('a row of a table inside an object', () => {
  it('resolves by the top-level key and is a target by the tags of its table', () => {
    const p = world();
    const target = resolveRef(
      p,
      ref({ annotationId: 'A2', key: 'filters', rowId: 'C1' }),
    );
    expect(target?.kind).toBe('row');
    expect(
      isRefAccepted(
        p,
        'A',
        { tags: ['chip'] },
        ref({ annotationId: 'A2', key: 'filters', rowId: 'C1' }),
      ),
    ).toBe(true);
    expect(
      isRefAccepted(
        p,
        'A',
        { tags: ['form-field'] },
        ref({ annotationId: 'A2', key: 'filters', rowId: 'C1' }),
      ),
    ).toBe(false);
  });
});

describe('the targets a ref field offers', () => {
  it('lists the tagged subfields (dotted keys) and the rows of tables inside objects', () => {
    const targets = findRefTargets(world(), 'A', 'link');
    const keys = targets.map((t) => JSON.stringify(t.ref));
    expect(keys).toContain(JSON.stringify({ annotationId: 'A2', key: 'form.fieldName' }));
    expect(keys).toContain(
      JSON.stringify({ annotationId: 'A2', key: 'filters', rowId: 'C1' }),
    );
    // The annotation itself is never a target.
    expect(targets.some((t) => t.ref.annotationId === 'A')).toBe(false);
    expect(
      targets.find((t) => 'key' in t.ref && t.ref.key === 'form.fieldName')?.tags,
    ).toEqual(['form-field']);
  });

  it('finds the `ref` field inside an object by its dotted key', () => {
    const p = world();
    expect(refFieldOf(p, 'A', 'meta.owner')?.accepts).toEqual({ tags: ['form-field'] });
    expect(refFieldOf(p, 'A', 'meta.deep')).toBeNull();
    expect(refFieldOf(p, 'A', 'meta.nope')).toBeNull();
    expect(findRefTargets(p, 'A', 'meta.owner').map((t) => t.ref)).toContainEqual({
      annotationId: 'A2',
      key: 'form.fieldName',
    });
  });

  it('finds a `ref` column inside an object cell by its dotted column', () => {
    let p = addTableRow(world(), 'L', 'items', 'R1');
    expect(refColumnOf(p, 'L', 'items', 'price.link')?.accepts).toEqual({
      tags: ['form-field'],
    });
    expect(refColumnOf(p, 'L', 'items', 'price.amount')).toBeNull();
    expect(refColumnOf(p, 'L', 'items', 'price.zzz')).toBeNull();
    expect(
      findCellRefTargets(p, 'L', 'items', 'price.link').map((t) => t.ref),
    ).toContainEqual({
      annotationId: 'A2',
      key: 'form.fieldName',
    });
    p = setTableCell(p, 'L', 'items', 'R1', 'price.link', {
      annotationId: 'A2',
      key: 'form.fieldName',
    });
    expect(
      refsOf(
        p,
        p.annotations.find((a) => a.id === 'L')!,
      ),
    ).toHaveLength(1);
  });
});

describe('the references an annotation makes', () => {
  it('gives a `ref` inside an object the dotted path as its key', () => {
    const p = world();
    const a = p.annotations.find((x) => x.id === 'A')!;
    const refs = refsOf(p, a);
    expect(refs.map((r) => r.key)).toEqual(['meta.owner', 'link']);
    expect(refs.map(refPathText)).toEqual(['meta.owner', 'link']);
    expect(refs[0]!.ref).toEqual({ annotationId: 'A2', key: 'form.fieldName' });
  });

  it('gives a `ref` inside a row object the table, the row and the path from the row', () => {
    let p = addTableRow(world(), 'L', 'items', 'R1');
    p = addTableRow(p, 'L', 'items', 'R2');
    p = setTableCell(p, 'L', 'items', 'R2', 'price.link', {
      annotationId: 'A2',
      key: 'form.fieldName',
    });
    const refs = refsOf(
      p,
      p.annotations.find((x) => x.id === 'L')!,
    );
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({
      key: 'items',
      rowId: 'R2',
      column: 'price.link',
      rowIndex: 1,
    });
    expect(refPathText(refs[0]!)).toBe('items[2].price.link');
  });

  it('reaches the cells of a table inside an object inside a row, and of a table inside a top-level object', () => {
    let p = world();
    p = addTableRow(p, 'L', 'items', 'R1');
    p = addTableRow(p, 'L', 'items', 'T1', { rowId: 'R1', column: 'price.tiers' });
    expect(
      refsOf(
        p,
        p.annotations.find((x) => x.id === 'L')!,
      ),
    ).toEqual([]);
    // Backlinks of the target see the references made inside objects.
    expect(getBacklinks(p, 'A2').map((b) => [b.source.id, refPathText(b)])).toEqual([
      ['A', 'meta.owner'],
      ['A', 'link'],
    ]);
  });
});

describe('refTargetText of a subfield', () => {
  it('reads the value at the dotted path, as a flat field is read', () => {
    const p = world();
    expect(refTargetText(p, ref({ annotationId: 'A2', key: 'form.fieldName' }))).toBe(
      'email',
    );
  });
});
