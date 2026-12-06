// Resolution of an annotation's values through its type style (stage #4147, TS2, decisions 13, 15, 18): the three
// branches per field kind, ignored style values, overrides, `styleState`, memoization and `resolvedPlain`.
import { describe, expect, it } from 'vitest';
import {
  findSpecType,
  resolvedPlain,
  resolvedValues,
  setFieldValue,
  styleOverrides,
  styleState,
  type Project,
  type SpecAnnotationType,
} from '../../src/model';
import { addChip, addStyle, ann, chipProject, chipSpec, TYPE } from './styleFixtures';

function chipType(p: Project): SpecAnnotationType {
  const found = findSpecType(p, TYPE);
  if (!found) throw new Error('type not found');
  return found.type;
}

const resolve = (p: Project, id = 'A1') => resolvedValues(p, ann(p, id), chipType(p));

/** Style S1 sets one field of each kind; A1 uses it (created with it). */
function styled(): Project {
  let p = chipProject();
  p = addStyle(p, 'S1', {
    tint: '#AABBCC',
    size: 'm',
    weight: 4,
    label: 'from style',
    rows: [{ text: 'row' }],
    frame: [{ width: 2 }],
    caption: 'cap',
  });
  return addChip(p, 'A1', { style: 'S1' });
}

describe('resolvedValues', () => {
  it('without a style every field is the stored value, read as marking', () => {
    const p = addChip(chipProject(), 'A1');
    const r = resolve(p);
    expect(r.tint).toEqual({ value: '#112233', from: 'marking' });
    expect(r.size).toEqual({ value: null, from: 'marking' });
    expect(r.rows).toEqual({ value: [], from: 'marking' });
    expect(Object.keys(r)).toEqual(chipType(p).fields.map((f) => f.key));
  });

  it('a stored non-empty value wins over the style (an override)', () => {
    const p = setFieldValue(styled(), 'A1', 'size', 'l');
    expect(resolve(p).size).toEqual({ value: 'l', from: 'marking' });
  });

  it('an empty linked field follows the style (enum, number, color)', () => {
    const r = resolve(styled());
    expect(r.size).toEqual({ value: 'm', from: 'style' });
    expect(r.weight).toEqual({ value: 4, from: 'style' });
    expect(r.tint).toEqual({ value: '#AABBCC', from: 'style' });
  });

  it('a table with appearance: true is linked as a whole', () => {
    const r = resolve(styled());
    expect(r.frame?.from).toBe('style');
    expect(r.frame?.value).toMatchObject([{ width: 2 }]);
  });

  it('a copied field (string, table) is written at creation, so it reads as marking', () => {
    const r = resolve(styled());
    expect(r.label).toEqual({ value: 'from style', from: 'marking' });
    expect(r.rows?.from).toBe('marking');
    expect(r.rows?.value).toMatchObject([{ text: 'row' }]);
  });

  it('a copied field never resolves from the style, even when the annotation stores it empty', () => {
    const p = setFieldValue(styled(), 'A1', 'label', null);
    expect(resolve(p).label).toEqual({ value: null, from: 'marking' });
    // A table cleared by hand (rows removed) stays empty too.
    const q = styled();
    const emptied = {
      ...q,
      annotations: q.annotations.map((a) => ({
        ...a,
        values: { ...a.values, rows: [] },
      })),
    };
    expect(resolve(emptied).rows).toEqual({ value: [], from: 'marking' });
  });

  it('a string field with appearance: true is linked', () => {
    const p = styled();
    expect(resolve(p).caption).toEqual({ value: 'cap', from: 'style' });
  });

  it('a field the style does not set keeps the stored (default) value', () => {
    const p = addChip(addStyle(chipProject(), 'S1', { size: 's' }), 'A1', {
      style: 'S1',
    });
    expect(resolve(p).tint).toEqual({ value: '#112233', from: 'marking' });
  });

  it('a ref field is never resolved from the style', () => {
    const p = styled();
    expect(resolve(p).target).toEqual({ value: null, from: 'marking' });
  });

  it('a style value the field now refuses is ignored', () => {
    let p = styled();
    // The spec stops offering the option 'm': the style value is kept in the project but no longer valid.
    const spec = chipSpec((s) => {
      s.layers[0].annotationTypes[0].fields[2].options = ['s', 'l'];
    });
    p = {
      ...p,
      specializations: p.specializations.map((e) => ({ ...e, spec })),
    };
    expect(resolve(p).size).toEqual({ value: null, from: 'marking' });
    expect(resolve(p).weight).toEqual({ value: 4, from: 'style' });
  });

  it('a style of another type is ignored', () => {
    let p = addStyle(chipProject(), 'SO', { tint: '#010203' }, 'so', 'other');
    p = addChip(p, 'A1');
    const a = { ...ann(p, 'A1'), style: 'SO' };
    expect(resolvedValues(p, a, chipType(p)).tint).toEqual({
      value: '#112233',
      from: 'marking',
    });
  });

  it('an unknown style id is ignored', () => {
    const p = addChip(chipProject(), 'A1');
    const a = { ...ann(p, 'A1'), style: 'NOPE' };
    expect(resolvedValues(p, a, chipType(p)).size?.from).toBe('marking');
  });

  it('is memoized by project and annotation', () => {
    const p = styled();
    expect(resolve(p)).toBe(resolve(p));
    const q = setFieldValue(p, 'A1', 'size', 'l');
    expect(resolve(q)).not.toBe(resolve(p));
  });

  it('does not mutate the project or the annotation', () => {
    const p = styled();
    const before = JSON.stringify(p);
    resolve(p);
    resolvedPlain(p, ann(p, 'A1'), chipType(p));
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe('resolvedPlain', () => {
  it('has the resolved values without their source', () => {
    const plain = resolvedPlain(styled(), ann(styled(), 'A1'), chipType(styled()));
    expect(plain.size).toBe('m');
    expect(plain.tint).toBe('#AABBCC');
    expect(plain.label).toBe('from style');
    expect(plain.target).toBeNull();
  });
});

describe('styleOverrides', () => {
  it('is empty without a style', () => {
    const p = addChip(chipProject(), 'A1');
    expect(styleOverrides(p, ann(p, 'A1'))).toEqual([]);
  });

  it('lists the linked fields the style sets that the annotation stores', () => {
    let p = styled();
    expect(styleOverrides(p, ann(p, 'A1'))).toEqual([]);
    p = setFieldValue(p, 'A1', 'size', 'l');
    p = setFieldValue(p, 'A1', 'weight', 9);
    expect(styleOverrides(p, ann(p, 'A1'))).toEqual(['size', 'weight']);
  });

  it('ignores a stored value for a field the style does not set and for a copied field', () => {
    let p = addChip(addStyle(chipProject(), 'S1', { size: 's', label: 'x' }), 'A1', {
      style: 'S1',
    });
    p = setFieldValue(p, 'A1', 'weight', 3);
    p = setFieldValue(p, 'A1', 'label', 'mine');
    expect(styleOverrides(p, ann(p, 'A1'))).toEqual([]);
  });

  it('accepts the type as an argument', () => {
    const p = setFieldValue(styled(), 'A1', 'size', 'l');
    expect(styleOverrides(p, ann(p, 'A1'), chipType(p))).toEqual(['size']);
  });
});

describe('styleState', () => {
  it('a style of a declared type with valid values is neither orphan nor invalid', () => {
    const p = styled();
    expect(styleState(p, p.styles![0]!)).toEqual({ orphan: false, invalidValues: [] });
  });

  it('a style whose type no applied specialization declares is an orphan', () => {
    const p = styled();
    const orphan = { ...p.styles![0]!, type: { specId: 'gone', typeId: 'chip' } };
    expect(styleState(p, orphan)).toEqual({ orphan: true, invalidValues: [] });
  });

  it('flags the values the fields refuse, and keys that are no longer fields', () => {
    const p = styled();
    const style = {
      ...p.styles![0]!,
      values: { size: 'xl', weight: 'heavy', tint: '#ABCDEF', removed: 1 },
    };
    expect(styleState(p, style)).toEqual({
      orphan: false,
      invalidValues: ['size', 'weight', 'removed'],
    });
  });

  it('does not flag empty values', () => {
    const p = styled();
    const style = { ...p.styles![0]!, values: { size: '', rows: [] } };
    expect(styleState(p, style).invalidValues).toEqual([]);
  });
});
