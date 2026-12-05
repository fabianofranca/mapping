import { describe, expect, it } from 'vitest';
import { typeProfile, type SpecAnnotationType } from '../../src/model';
import { enumField, specOf, type TypeInput } from './design/designSupport';

// `typeProfile` (stage #3588, FC2, decision 7): what a type is, for the search and for the design values.
// Small inline libraries: every name is neutral and made up.

function profileOf(input: TypeInput): ReturnType<typeof typeProfile> {
  const spec = specOf({ formatVersion: 30, types: [input] });
  return typeProfile(typeOf(spec.layers[0]?.annotationTypes[0]));
}

function typeOf(type: SpecAnnotationType | undefined): SpecAnnotationType {
  if (type === undefined) throw new Error('no type');
  return type;
}

describe('typeProfile: role', () => {
  it('is the declared role with the source declared', () => {
    expect(profileOf({ id: 'x1', role: 'switch' }).role).toEqual({
      id: 'switch',
      source: 'declared',
    });
  });

  it('is inferred from the id when no role is declared', () => {
    expect(profileOf({ id: 'text-field' }).role).toEqual({
      id: 'textbox',
      source: 'inferred',
    });
  });

  it('is inferred from the name when the id reads as nothing', () => {
    expect(profileOf({ id: 'x1', name: 'Search field' }).role).toEqual({
      id: 'searchbox',
      source: 'inferred',
    });
  });

  it('does not read the name when the id gives a reading', () => {
    // The id reads as the kind `card`; the name `Action` would read as the role `button`.
    const profile = profileOf({ id: 'card', name: 'Action' });
    expect(profile.role).toBeUndefined();
    expect(profile.kind).toEqual({ id: 'card', source: 'inferred' });
  });

  it('a declared none gives no role and nothing is inferred over it', () => {
    expect(profileOf({ id: 'action', role: 'none' }).role).toBeUndefined();
  });

  it('is absent when nothing reads as a role', () => {
    expect(profileOf({ id: 'x1' }).role).toBeUndefined();
  });
});

describe('typeProfile: kind', () => {
  it('is the component kind the id reads as, always inferred', () => {
    expect(profileOf({ id: 'list-item' }).kind).toEqual({
      id: 'list-item',
      source: 'inferred',
    });
  });

  it('is read from the name when the id reads as nothing', () => {
    expect(profileOf({ id: 'x1', name: 'Empty state' }).kind).toEqual({
      id: 'empty-state',
      source: 'inferred',
    });
  });

  it('can coexist with a declared role', () => {
    const profile = profileOf({ id: 'list-item', role: 'button' });
    expect(profile.role).toEqual({ id: 'button', source: 'declared' });
    expect(profile.kind).toEqual({ id: 'list-item', source: 'inferred' });
  });

  it('is absent when the reading is a role: one name never gives both', () => {
    const profile = profileOf({ id: 'text-field' });
    expect(profile.role?.id).toBe('textbox');
    expect(profile.kind).toBeUndefined();
  });

  it('is absent for a declared role whose id reads as the same role', () => {
    expect(profileOf({ id: 'button', role: 'button' }).kind).toBeUndefined();
  });
});

describe('typeProfile: emphasis', () => {
  it('is the declared level', () => {
    expect(profileOf({ id: 'x1', usage: { emphasis: 'high' } }).emphasis).toEqual({
      level: 'high',
      source: 'declared',
    });
  });

  it('is the declared field with the levels the key leaves out as empty lists', () => {
    const profile = profileOf({
      id: 'x1',
      fields: [enumField('look', ['loud', 'quiet'])],
      usage: { emphasis: { field: 'look', high: ['loud'], low: ['quiet'] } },
    });
    expect(profile.emphasis).toEqual({
      field: 'look',
      high: ['loud'],
      medium: [],
      low: ['quiet'],
      source: 'declared',
    });
  });

  it('is inferred from the first enum field with a high option and a medium or low one', () => {
    const profile = profileOf({
      id: 'x1',
      fields: [enumField('tone', ['solid', 'outline', 'plain'])],
    });
    expect(profile.emphasis).toEqual({
      field: 'tone',
      high: ['solid'],
      medium: ['outline'],
      low: ['plain'],
      source: 'inferred',
    });
  });

  it('looks first at the fields whose key reads as an emphasis field', () => {
    const profile = profileOf({
      id: 'x1',
      fields: [
        enumField('flavor', ['solid', 'plain']),
        enumField('style', ['filled', 'text']),
      ],
    });
    expect(profile.emphasis).toMatchObject({
      field: 'style',
      high: ['filled'],
      low: ['text'],
    });
  });

  it('is absent with only high options, or with no enum field', () => {
    expect(
      profileOf({ id: 'x1', fields: [enumField('variant', ['primary', 'solid'])] })
        .emphasis,
    ).toBeUndefined();
    expect(profileOf({ id: 'x1' }).emphasis).toBeUndefined();
  });

  it('a declared usage.emphasis wins over the field the names suggest', () => {
    const profile = profileOf({
      id: 'x1',
      fields: [
        enumField('variant', ['primary', 'secondary']),
        enumField('look', ['loud', 'quiet']),
      ],
      usage: { emphasis: { field: 'look', high: ['loud'], low: ['quiet'] } },
    });
    expect(profile.emphasis).toMatchObject({ field: 'look', source: 'declared' });
  });
});

describe('typeProfile: memoized by the type object', () => {
  it('gives the same object for the same type', () => {
    const spec = specOf({ types: [{ id: 'text-field' }] });
    const type = typeOf(spec.layers[0]?.annotationTypes[0]);
    expect(typeProfile(type)).toBe(typeProfile(type));
  });
});
