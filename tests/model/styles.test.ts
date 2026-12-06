// Type style operations (stage #4147, TS2, decisions 16 to 20): create, update, delete, apply, detach, reset, creation
// with a style, editing a linked field, conversion to a free annotation, removing or renaming a specialization and
// the project index. Every operation is pure: inputs are never mutated and untouched annotations keep their identity.
import { describe, expect, it } from 'vitest';
import {
  ModelError,
  applyStyle,
  convertAnnotationToFree,
  createStyle,
  deleteStyle,
  detachStyle,
  findSpecType,
  freeVersionOf,
  projectIndex,
  removeSpecialization,
  renameSpecialization,
  resetStyle,
  resetStyleField,
  resolvedPlain,
  setFieldValue,
  setFieldValues,
  updateStyle,
  type Project,
} from '../../src/model';
import {
  SPEC_ID,
  TYPE,
  addChip,
  addStyle,
  ann,
  chipProject,
  counter,
} from './styleFixtures';

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ModelError);
    expect((e as ModelError).code).toBe(code);
    return;
  }
  throw new Error(`expected the error ${code}`);
}

const plain = (p: Project, id: string) => {
  const a = ann(p, id);
  const type = findSpecType(p, TYPE)!.type;
  return resolvedPlain(p, a, type);
};
const stored = (p: Project, id: string) => ann(p, id).values;

/** Frozen deep, so an operation that mutates its input throws. */
function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) freeze(v);
  }
  return value;
}

describe('createStyle', () => {
  it('adds the style with the trimmed name, drops empty values and numbers the rows of a table', () => {
    const p = createStyle(
      chipProject(),
      {
        id: 'S1',
        type: TYPE,
        name: '  Primary  ',
        values: {
          tint: '#AABBCC',
          size: null,
          label: '',
          rows: [{ text: 'a' }, { text: 'b' }],
        },
      },
      { newId: counter('R') },
    );
    expect(p.styles).toEqual([
      {
        id: 'S1',
        name: 'Primary',
        type: TYPE,
        values: {
          tint: '#AABBCC',
          rows: [
            { _id: 'R1', text: 'a' },
            { _id: 'R2', text: 'b' },
          ],
        },
      },
    ]);
  });

  it('keeps a row _id that is already there', () => {
    const p = addStyle(chipProject(), 'S1', { rows: [{ _id: 'keep', text: 'a' }] });
    expect(p.styles![0]!.values.rows).toEqual([{ _id: 'keep', text: 'a' }]);
  });

  it('fails on a duplicate id, an unknown type, an empty or repeated name', () => {
    const p = addStyle(chipProject(), 'S1', { size: 's' }, 'Primary');
    const make = (args: Partial<Parameters<typeof createStyle>[1]>) => () =>
      createStyle(p, { id: 'S2', type: TYPE, name: 'Other', values: {}, ...args });
    expectCode(make({ id: 'S1' }), 'duplicate-id');
    expectCode(make({ type: { specId: SPEC_ID, typeId: 'nope' } }), 'unknown-type');
    expectCode(make({ type: { specId: 'gone', typeId: 'chip' } }), 'unknown-type');
    expectCode(make({ name: '   ' }), 'style-name-empty');
    expectCode(make({ name: ' primary ' }), 'style-name-taken');
  });

  it('names are unique per type: the same name is allowed on another type', () => {
    const p = addStyle(chipProject(), 'S1', {}, 'Primary');
    expect(() => addStyle(p, 'S2', {}, 'primary', 'other')).not.toThrow();
  });

  it('ignores case and accents when comparing names', () => {
    const p = addStyle(chipProject(), 'S1', {}, 'Caf\u00e9');
    expectCode(() => addStyle(p, 'S2', {}, 'CAFE'), 'style-name-taken');
    expectCode(() => addStyle(p, 'S2', {}, 'cafe\u0301'), 'style-name-taken');
  });

  it('fails on an unknown field, a ref field and values the field refuses', () => {
    const p = chipProject();
    const make = (values: Record<string, never>) => () =>
      addStyle(p, 'S1', values as never);
    expectCode(make({ nothing: 'x' } as never), 'unknown-field');
    expectCode(
      make({ target: { annotationId: 'A', key: 'k' } } as never),
      'style-ref-field',
    );
    expectCode(make({ tint: 'red' } as never), 'invalid-value');
    expectCode(make({ weight: 'heavy' } as never), 'invalid-value');
    expectCode(make({ size: 'xl' } as never), 'unknown-option');
    expectCode(make({ rows: 'x' } as never), 'invalid-value');
  });

  it('does not change its input', () => {
    const p = freeze(chipProject());
    expect(() => addStyle(p, 'S1', { size: 's' })).not.toThrow();
    expect(p.styles).toBeUndefined();
  });
});

describe('creation with a style (decision 16)', () => {
  const base = () =>
    addStyle(chipProject(), 'S1', {
      tint: '#AABBCC',
      size: 'm',
      label: 'from style',
      rows: [{ text: 'r' }],
      frame: [{ width: 3 }],
    });

  it('stores the linked fields the style sets empty, copies the copied ones and defaults the rest', () => {
    const p = addChip(base(), 'A1', { style: 'S1', newRowId: counter('N') });
    expect(ann(p, 'A1').style).toBe('S1');
    expect(stored(p, 'A1')).toMatchObject({
      tint: null, // linked, the style sets it: empty even though the spec has a default
      size: null,
      frame: [], // a table linked as a whole is stored empty
      label: 'from style', // copied
      rows: [{ _id: 'N1', text: 'r' }], // copied, new row ids
      weight: null, // not set by the style: the spec default (none)
      glyph: null,
    });
    expect(plain(p, 'A1').tint).toBe('#AABBCC');
  });

  it('a linked field the style does not set keeps its spec default', () => {
    const p = addChip(addStyle(chipProject(), 'S1', { size: 's' }), 'A1', {
      style: 'S1',
    });
    expect(stored(p, 'A1')!.tint).toBe('#112233');
  });

  it('fails with an unknown style and with a style of another type', () => {
    expectCode(() => addChip(chipProject(), 'A1', { style: 'NOPE' }), 'unknown-style');
    const p = addStyle(chipProject(), 'SO', { tint: '#010203' }, 'so', 'other');
    expectCode(() => addChip(p, 'A1', { style: 'SO' }), 'style-type-mismatch');
  });

  it('without a style the annotation has no style key', () => {
    const p = addChip(base(), 'A1');
    expect('style' in ann(p, 'A1')).toBe(false);
  });
});

describe('setFieldValues with a style (decision 18)', () => {
  const styled = () =>
    addChip(addStyle(chipProject(), 'S1', { size: 'm', weight: 2 }), 'A1', {
      style: 'S1',
    });

  it('a linked field edited to the style value is stored empty and keeps the link', () => {
    let p = setFieldValue(styled(), 'A1', 'size', 'l');
    expect(stored(p, 'A1')!.size).toBe('l');
    p = setFieldValue(p, 'A1', 'size', 'm');
    expect(stored(p, 'A1')!.size).toBeNull();
    expect(ann(p, 'A1').style).toBe('S1');
    expect(plain(p, 'A1').size).toBe('m');
  });

  it('works in a batch, and any other value is stored as it is', () => {
    const p = setFieldValues(styled(), 'A1', { size: 'm', weight: 5, label: 'x' });
    expect(stored(p, 'A1')).toMatchObject({ size: null, weight: 5, label: 'x' });
  });

  it('without a style the value is stored as it is', () => {
    const p = setFieldValue(addChip(chipProject(), 'A1'), 'A1', 'size', 'm');
    expect(stored(p, 'A1')!.size).toBe('m');
  });
});

describe('applyStyle (decision 17)', () => {
  const base = () => {
    let p = chipProject();
    p = addStyle(
      p,
      'S1',
      { tint: '#AABBCC', size: 'm', label: 'one', rows: [{ text: 'r' }] },
      'One',
    );
    p = addStyle(p, 'S2', { weight: 7, label: 'two' }, 'Two');
    return p;
  };

  it('sets the style, clears the linked fields it sets and copies the copied ones into empty fields', () => {
    let p = addChip(base(), 'A1');
    p = setFieldValue(p, 'A1', 'size', 's');
    p = applyStyle(p, 'A1', 'S1', { newId: counter('N') });
    expect(ann(p, 'A1').style).toBe('S1');
    expect(stored(p, 'A1')).toMatchObject({
      tint: null,
      size: null, // the previous own value is cleared too: the style wins
      label: 'one',
      rows: [{ _id: 'N1', text: 'r' }],
    });
  });

  it('does not overwrite a copied field the annotation already has', () => {
    let p = addChip(base(), 'A1');
    p = setFieldValue(p, 'A1', 'label', 'mine');
    p = applyStyle(p, 'A1', 'S1');
    expect(stored(p, 'A1')!.label).toBe('mine');
  });

  it('switching style first detaches from the old one: its linked values are kept where the new does not set them', () => {
    let p = addChip(base(), 'A1', { style: 'S1' });
    p = applyStyle(p, 'A1', 'S2');
    expect(ann(p, 'A1').style).toBe('S2');
    // S1 gave tint and size; S2 sets neither, so the look stays.
    expect(stored(p, 'A1')).toMatchObject({ tint: '#AABBCC', size: 'm', weight: null });
    expect(plain(p, 'A1').weight).toBe(7);
  });

  it('applying the style it already has resets its overrides', () => {
    let p = addChip(base(), 'A1', { style: 'S1' });
    p = setFieldValue(p, 'A1', 'size', 'l');
    p = applyStyle(p, 'A1', 'S1');
    expect(stored(p, 'A1')!.size).toBeNull();
    expect(plain(p, 'A1').size).toBe('m');
  });

  it('fails on a free annotation, an unknown style and a style of another type', () => {
    let p = base();
    p = addStyle(p, 'SO', { tint: '#010203' }, 'so', 'other');
    p = addChip(p, 'A1');
    const free = convertAnnotationToFree(p, 'A1');
    expectCode(() => applyStyle(free, 'A1', 'S1'), 'not-typed');
    expectCode(() => applyStyle(p, 'A1', 'NOPE'), 'unknown-style');
    expectCode(() => applyStyle(p, 'A1', 'SO'), 'style-type-mismatch');
  });

  it('keeps the identity of the other annotations and does not change its input', () => {
    const p = freeze(addChip(addChip(base(), 'A1'), 'A2'));
    const q = applyStyle(p, 'A1', 'S1');
    expect(ann(q, 'A2')).toBe(ann(p, 'A2'));
    expect(ann(q, 'A1')).not.toBe(ann(p, 'A1'));
  });
});

describe('detachStyle (decision 18)', () => {
  const styled = () =>
    addChip(
      addStyle(chipProject(), 'S1', {
        tint: '#AABBCC',
        size: 'm',
        frame: [{ width: 2 }],
      }),
      'A1',
      { style: 'S1' },
    );

  it('writes the style linked values into the empty fields and drops the style; the look is identical', () => {
    let p = setFieldValue(styled(), 'A1', 'size', 'l');
    const before = plain(p, 'A1');
    p = detachStyle(p, 'A1', { newId: counter('N') });
    expect('style' in ann(p, 'A1')).toBe(false);
    expect(stored(p, 'A1')).toMatchObject({ tint: '#AABBCC', size: 'l' });
    expect(stored(p, 'A1')!.frame).toMatchObject([{ width: 2 }]);
    expect(plain(p, 'A1')).toEqual({
      ...before,
      frame: stored(p, 'A1')!.frame,
    });
  });

  it('is a no-op for an annotation without a style', () => {
    const p = addChip(chipProject(), 'A1');
    expect(detachStyle(p, 'A1')).toBe(p);
  });
});

describe('resetStyleField and resetStyle (decision 18)', () => {
  const overridden = () => {
    let p = addChip(
      addStyle(chipProject(), 'S1', { size: 'm', weight: 2, label: 'copied' }),
      'A1',
      { style: 'S1' },
    );
    p = setFieldValue(p, 'A1', 'size', 'l');
    p = setFieldValue(p, 'A1', 'weight', 9);
    return p;
  };

  it('resetStyleField clears one override', () => {
    const p = resetStyleField(overridden(), 'A1', 'size');
    expect(stored(p, 'A1')).toMatchObject({ size: null, weight: 9 });
  });

  it('resetStyleField is a no-op on a key that is not an override', () => {
    const p = overridden();
    expect(resetStyleField(p, 'A1', 'tint')).toBe(p);
    expect(resetStyleField(p, 'A1', 'label')).toBe(p);
  });

  it('resetStyleField fails on an unknown key and on an annotation without a style', () => {
    expectCode(() => resetStyleField(overridden(), 'A1', 'nothing'), 'unknown-field');
    const p = addChip(chipProject(), 'A1');
    expectCode(() => resetStyleField(p, 'A1', 'size'), 'unknown-style');
    expectCode(() => resetStyle(p, 'A1'), 'unknown-style');
  });

  it('resetStyle clears every override', () => {
    const p = resetStyle(overridden(), 'A1');
    expect(stored(p, 'A1')).toMatchObject({ size: null, weight: null });
    expect(plain(p, 'A1')).toMatchObject({ size: 'm', weight: 2 });
    expect(ann(p, 'A1').style).toBe('S1');
  });

  it('resetStyle without overrides returns the same project', () => {
    const p = addChip(addStyle(chipProject(), 'S1', { size: 'm' }), 'A1', {
      style: 'S1',
    });
    expect(resetStyle(p, 'A1')).toBe(p);
  });
});

describe('updateStyle (decision 19)', () => {
  const base = () => {
    let p = chipProject();
    p = addStyle(p, 'S1', { size: 'm' }, 'One');
    p = addStyle(p, 'S2', {}, 'Two');
    p = addChip(p, 'A1', { style: 'S1' });
    p = addChip(p, 'A2', { style: 'S1' });
    p = addChip(p, 'A3');
    return p;
  };

  it('renames the style (trimmed) for every user at once, in a new project', () => {
    const p = freeze(base());
    const q = updateStyle(p, 'S1', { name: ' Renamed ' });
    expect(q.styles![0]!.name).toBe('Renamed');
    expect(q.styles![0]!.values).toEqual({ size: 'm' });
    expect(q.annotations).toBe(p.annotations);
    expect(p.styles![0]!.name).toBe('One');
  });

  it('may keep its own name, but not take the name of another style of the type', () => {
    const p = base();
    expect(updateStyle(p, 'S1', { name: 'ONE' }).styles![0]!.name).toBe('ONE');
    expectCode(() => updateStyle(p, 'S1', { name: 'two' }), 'style-name-taken');
    expectCode(() => updateStyle(p, 'S1', { name: ' ' }), 'style-name-empty');
    expectCode(() => updateStyle(p, 'NOPE', { name: 'x' }), 'unknown-style');
  });

  it('replaces the values: a key left out is no longer set, users follow the new ones', () => {
    const q = updateStyle(base(), 'S1', { values: { size: 'l' } });
    expect(plain(q, 'A1').size).toBe('l');
    expect(plain(q, 'A2').size).toBe('l');
    const dropped = updateStyle(base(), 'S1', { values: {} });
    expect(plain(dropped, 'A1').size).toBeNull();
  });

  it('a gained linked key is cleared on users that stored empty or the spec default; other values stay as overrides', () => {
    let p = base();
    // tint has the spec default #112233 (stored by default); A2 chose its own tint.
    p = setFieldValue(p, 'A2', 'tint', '#FF0000');
    const q = updateStyle(p, 'S1', { values: { size: 'm', tint: '#00FF00' } });
    expect(stored(q, 'A1')!.tint).toBeNull();
    expect(plain(q, 'A1').tint).toBe('#00FF00');
    expect(stored(q, 'A2')!.tint).toBe('#FF0000');
    expect(plain(q, 'A2').tint).toBe('#FF0000');
    // A3 does not use the style.
    expect(ann(q, 'A3')).toBe(ann(p, 'A3'));
  });

  it('a gained key that was already set is not cleared again', () => {
    let p = base();
    p = setFieldValue(p, 'A1', 'size', 'l');
    const q = updateStyle(p, 'S1', { values: { size: 's' } });
    expect(stored(q, 'A1')!.size).toBe('l');
  });

  it('checks the values like createStyle', () => {
    expectCode(
      () => updateStyle(base(), 'S1', { values: { size: 'xl' } }),
      'unknown-option',
    );
    expectCode(
      () => updateStyle(base(), 'S1', { values: { nothing: 1 } }),
      'unknown-field',
    );
  });

  it('keeps the style when its values are emptied (only deleteStyle removes it)', () => {
    expect(updateStyle(base(), 'S1', { values: {} }).styles).toHaveLength(2);
  });
});

describe('deleteStyle (decision 20)', () => {
  const base = () => {
    let p = addStyle(
      chipProject(),
      'S1',
      { size: 'm', tint: '#AABBCC', label: 'c' },
      'One',
    );
    p = addStyle(p, 'S2', { weight: 1 }, 'Two');
    p = addChip(p, 'A1', { style: 'S1' });
    p = setFieldValue(p, 'A1', 'tint', '#FF0000');
    p = addChip(p, 'A2', { style: 'S2' });
    return p;
  };

  it('detaches every user first so the resolved values do not change, then removes the style', () => {
    const p = freeze(base());
    const before = plain(p, 'A1');
    const q = deleteStyle(p, 'S1');
    expect(q.styles!.map((s) => s.id)).toEqual(['S2']);
    expect('style' in ann(q, 'A1')).toBe(false);
    expect(plain(q, 'A1')).toEqual(before);
    expect(stored(q, 'A1')).toMatchObject({ size: 'm', tint: '#FF0000' });
    expect(ann(q, 'A2')).toBe(ann(p, 'A2'));
  });

  it('the styles key is absent (not []) when the last style goes', () => {
    const q = deleteStyle(deleteStyle(base(), 'S1'), 'S2');
    expect('styles' in q).toBe(false);
    expect(projectIndex(q).styles.size).toBe(0);
  });

  it('fails on an unknown style', () => {
    expectCode(() => deleteStyle(base(), 'NOPE'), 'unknown-style');
  });

  it('works on an orphan style (only drops the link)', () => {
    const p = base();
    const orphan = {
      ...p,
      styles: p.styles!.map((s) => ({ ...s, type: { specId: 'gone', typeId: 'chip' } })),
    };
    const q = deleteStyle(orphan, 'S1');
    expect('style' in ann(q, 'A1')).toBe(false);
  });
});

describe('conversion to a free annotation', () => {
  const styled = () =>
    addChip(addStyle(chipProject(), 'S1', { size: 'm', tint: '#AABBCC' }), 'A1', {
      style: 'S1',
    });

  it('freeVersionOf drops style and writes the style-provided values as pairs', () => {
    const p = styled();
    const free = freeVersionOf(p, ann(p, 'A1'), { newId: counter('E') });
    expect('style' in free).toBe(false);
    expect(free.type).toBeNull();
    expect(free.values).toBeNull();
    const pairs = Object.fromEntries(free.entries.map((e) => [e.key, e.value]));
    expect(pairs).toMatchObject({ size: 'm', tint: '#AABBCC' });
  });

  it('convertAnnotationToFree leaves a free annotation without style', () => {
    const q = convertAnnotationToFree(styled(), 'A1');
    expect('style' in ann(q, 'A1')).toBe(false);
    expect(ann(q, 'A1').entries.some((e) => e.key === 'size' && e.value === 'm')).toBe(
      true,
    );
  });

  it('an annotation without style converts as before', () => {
    const p = addChip(chipProject(), 'A1');
    const free = freeVersionOf(p, ann(p, 'A1'));
    expect('style' in free).toBe(false);
  });
});

describe('specializations and styles', () => {
  const base = () => {
    let p = addStyle(chipProject(), 'S1', { size: 'm' });
    p = addChip(p, 'A1', { style: 'S1' });
    return p;
  };

  it('removeSpecialization (delete) removes the styles of the specialization', () => {
    const q = removeSpecialization(base(), SPEC_ID, 'delete');
    expect('styles' in q).toBe(false);
    expect(q.annotations.find((a) => a.id === 'A1')).toBeUndefined();
  });

  it('removeSpecialization (convert) removes them and the annotation becomes free without a style', () => {
    const q = removeSpecialization(base(), SPEC_ID, 'convert');
    expect('styles' in q).toBe(false);
    const a = ann(q, 'A1');
    expect(a.type).toBeNull();
    expect('style' in a).toBe(false);
    expect(a.entries.some((e) => e.key === 'size' && e.value === 'm')).toBe(true);
  });

  it('renameSpecialization moves the type.specId of the styles', () => {
    const p = base();
    const q = renameSpecialization(p, SPEC_ID, 'renamed');
    expect(q.styles![0]!.type).toEqual({ specId: 'renamed', typeId: 'chip' });
    expect(ann(q, 'A1').style).toBe('S1');
    expect(ann(q, 'A1').type).toEqual({ specId: 'renamed', typeId: 'chip' });
    const type = findSpecType(q, { specId: 'renamed', typeId: 'chip' })!.type;
    expect(resolvedPlain(q, ann(q, 'A1'), type).size).toBe('m');
  });

  it('renameSpecialization of a project without styles does not add the key', () => {
    const q = renameSpecialization(chipProject(), SPEC_ID, 'renamed');
    expect('styles' in q).toBe(false);
  });
});

describe('projectIndex of styles', () => {
  it('has styles by id, by type (project order) and the annotations that use each style', () => {
    let p = chipProject();
    p = addStyle(p, 'S1', { size: 's' }, 'One');
    p = addStyle(p, 'S2', {}, 'Two');
    p = addStyle(p, 'SO', {}, 'Other one', 'other');
    p = addChip(p, 'A1', { style: 'S2' });
    p = addChip(p, 'A2', { style: 'S2' });
    p = addChip(p, 'A3');
    const index = projectIndex(p);
    expect(index.styles.get('S1')!.name).toBe('One');
    expect(index.stylesByType.get(`${SPEC_ID}\u0000chip`)?.map((s) => s.id)).toEqual([
      'S1',
      'S2',
    ]);
    expect(index.stylesByType.get(`${SPEC_ID}\u0000other`)?.map((s) => s.id)).toEqual([
      'SO',
    ]);
    expect(index.usersByStyle.get('S2')?.map((a) => a.id)).toEqual(['A1', 'A2']);
    expect(index.usersByStyle.has('S1')).toBe(false);
  });

  it('is empty for a project without styles', () => {
    const index = projectIndex(chipProject());
    expect(index.styles.size).toBe(0);
    expect(index.stylesByType.size).toBe(0);
    expect(index.usersByStyle.size).toBe(0);
  });
});

it('createStyle returns a new project and leaves unrelated annotations as they were', () => {
  const p = addChip(chipProject(), 'A1');
  const q = createStyle(p, { id: 'S1', type: TYPE, name: 'x', values: {} });
  expect(q).not.toBe(p);
  expect(ann(q, 'A1')).toBe(ann(p, 'A1'));
});
