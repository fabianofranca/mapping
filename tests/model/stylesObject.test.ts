// Type styles with object values (stage #4557, OB2; decision 15): an object is one value of a style, copied unless the
// field says `appearance: true`; its inner values are checked by their fields, a `ref` inside is refused, and the tables
// inside get new row `_id`s when the value is copied into an annotation.
import { describe, expect, it } from 'vitest';
import {
  applyStyle,
  createStyle,
  detachStyle,
  ModelError,
  resolvedValues,
  setFieldValue,
  typeOfAnnotation,
  type JsonValue,
  type Project,
} from '../../src/model';
import { cloneStyleValue, isEmptyStored, styleState } from '../../src/model/styleResolve';
import { objectProject } from './objectFixtures';

const TYPE = { specId: 'objects', typeId: 'avatar' } as const;
const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${++n}`;
};
const code = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ModelError) return `${e.code}: ${e.message}`;
    throw e;
  }
  return 'ok';
};
const make = (p: Project, values: Record<string, JsonValue>) =>
  createStyle(
    p,
    { id: 'S1', type: TYPE, name: 'Primary', values },
    { newId: counter('N') },
  );

/** The avatar project with `variant` linked whole (`appearance: true`). */
const linked = () =>
  objectProject((raw) => {
    raw.layers[0].annotationTypes[0].fields[1].appearance = true;
  });

describe('createStyle with an object', () => {
  it('keeps the object as one value, dropping empty inner values and numbering the rows of a table inside', () => {
    const p = make(objectProject(), {
      variant: { kind: 'photo', url: 'x.png', label: '' },
      filters: { mode: 'some', chips: [{ label: 'a' }, { _id: 'keep', label: 'b' }] },
    });
    expect(p.styles![0]!.values).toEqual({
      variant: { kind: 'photo', url: 'x.png' },
      filters: {
        mode: 'some',
        chips: [
          { _id: 'N1', label: 'a' },
          { _id: 'keep', label: 'b' },
        ],
      },
    });
  });

  it('drops an object with only empty values', () => {
    const p = make(objectProject(), { variant: { label: '' }, form: {} });
    expect(p.styles![0]!.values).toEqual({});
  });

  it('refuses a value that is not an object, an unknown key, an invalid inner value and a ref inside', () => {
    const base = objectProject();
    expect(code(() => make(base, { variant: 'x' }))).toContain('invalid-value: variant');
    expect(code(() => make(base, { variant: { nope: 1 } }))).toContain(
      'unknown-field: variant.nope',
    );
    expect(code(() => make(base, { variant: { kind: 'zzz' } }))).toContain(
      'unknown-option: variant.kind',
    );
    expect(
      code(() =>
        make(base, { meta: { owner: { annotationId: 'A2', key: 'form.fieldName' } } }),
      ),
    ).toContain('style-ref-field: meta.owner');
    expect(code(() => make(base, { filters: { chips: [{ label: 5 }] } }))).toContain(
      'invalid-value: filters.chips.label',
    );
  });
});

describe('styleState and isEmptyStored with an object', () => {
  it('a stored object that the type no longer accepts is invalid; an empty one is not set', () => {
    const p = make(objectProject(), { variant: { kind: 'photo' } });
    const bent = {
      ...p,
      styles: p.styles!.map((s) => ({ ...s, values: { variant: { kind: 'zzz' } } })),
    };
    expect(styleState(bent, bent.styles![0]!).invalidValues).toEqual(['variant']);
    expect(styleState(p, p.styles![0]!).invalidValues).toEqual([]);
    const variant = typeOfAnnotation(p, p.annotations[0]!)!.type.fields[1]!;
    expect(isEmptyStored({ label: '', url: null }, variant)).toBe(true);
    expect(isEmptyStored({ label: 'x' }, variant)).toBe(false);
  });
});

describe('an object copied from a style', () => {
  it('applyStyle writes it into an empty object with new _ids for the tables inside', () => {
    let p = make(objectProject(), {
      filters: { mode: 'some', chips: [{ label: 'a' }] },
      form: { formId: 'F1' },
    });
    p = applyStyle(p, 'A', 'S1', { newId: counter('C') });
    const values = p.annotations.find((a) => a.id === 'A')!.values!;
    expect(values.form).toEqual({ formId: 'F1' });
    // `filters` already holds its default (`mode: all`): a copied field fills only an empty one.
    expect(values.filters).toEqual({ mode: 'all', chips: [] });
  });

  it('cloneStyleValue gives a new _id to every row, through objects and nested objects', () => {
    const value: JsonValue = {
      chips: [{ _id: 'a', label: 'x', inner: { rows: [{ _id: 'b' }] } }],
      note: 'n',
    };
    expect(cloneStyleValue(value, counter('Z'))).toEqual({
      chips: [{ _id: 'Z1', label: 'x', inner: { rows: [{ _id: 'Z2' }] } }],
      note: 'n',
    });
  });
});

describe('an object linked whole (appearance true)', () => {
  it('the annotation follows the style until it stores its own object', () => {
    let p = make(linked(), { variant: { kind: 'photo', url: 'x.png' } });
    // The annotation had the default object; applying clears the linked field, so it follows the style.
    p = applyStyle(p, 'A', 'S1');
    const a = p.annotations.find((x) => x.id === 'A')!;
    expect(a.values!.variant).toBeNull();
    const type = typeOfAnnotation(p, a)!.type;
    expect(resolvedValues(p, a, type).variant).toEqual({
      value: { kind: 'photo', url: 'x.png' },
      from: 'style',
    });
    // A write inside the object keeps the style's base and overrides.
    const written = setFieldValue(p, 'A', ['variant', 'url'], 'y.png');
    const w = written.annotations.find((x) => x.id === 'A')!;
    expect(w.values!.variant).toEqual({ kind: 'photo', url: 'y.png' });
    expect(resolvedValues(written, w, type).variant!.from).toBe('marking');
  });

  it('detaching writes the style object back, with new _ids for the rows', () => {
    let p = make(linked(), { variant: { kind: 'photo', url: 'x.png' } });
    p = applyStyle(p, 'A', 'S1');
    p = detachStyle(p, 'A', { newId: counter('D') });
    expect(p.annotations.find((x) => x.id === 'A')!.values!.variant).toEqual({
      kind: 'photo',
      url: 'x.png',
    });
  });
});
