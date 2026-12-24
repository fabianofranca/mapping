import { describe, expect, it } from 'vitest';
import { typeProfile, type SpecAnnotationType } from '../../src/model';
import { enumField, specOf, type TypeInput } from './design/designSupport';
import { typeOf as material3Type } from '../support/material3Library';

// Decision 29 of #5128: an enum field that is not keyed as an emphasis field infers an emphasis only when
// every option reads as an emphasis level, so icon-name and color-role enums infer none.

function profileOf(input: TypeInput): ReturnType<typeof typeProfile> {
  const spec = specOf({ formatVersion: 30, types: [input] });
  const type: SpecAnnotationType | undefined = spec.layers[0]?.annotationTypes[0];
  if (type === undefined) throw new Error('no type');
  return typeProfile(type);
}

describe('typeProfile: no emphasis from icon or color enums', () => {
  it('an enum of icon names infers none', () => {
    const profile = profileOf({
      id: 'header',
      fields: [
        enumField('icon', ['chart-bar-filled', 'high-heels', 'link', 'home', 'settings']),
      ],
    });
    expect(profile.emphasis).toBeUndefined();
  });

  it('a color-role enum infers none', () => {
    const profile = profileOf({
      id: 'chip',
      fields: [
        enumField('containerColor', [
          'primary',
          'secondaryContainer',
          'surface',
          'surfaceVariant',
          'onSurface',
        ]),
      ],
    });
    expect(profile.emphasis).toBeUndefined();
  });

  it('an unkeyed enum whose every option reads as a level still infers one', () => {
    expect(
      profileOf({ id: 'x1', fields: [enumField('tone', ['solid', 'outline', 'plain'])] })
        .emphasis,
    ).toMatchObject({
      field: 'tone',
      high: ['solid'],
      medium: ['outline'],
      low: ['plain'],
    });
  });

  it('a keyed field is read as before, with options that read as no level', () => {
    expect(
      profileOf({
        id: 'x1',
        fields: [enumField('style', ['filled', 'tonal', 'text', 'weird'])],
      }).emphasis,
    ).toMatchObject({ field: 'style', high: ['filled'], low: ['text'] });
    expect(
      profileOf({
        id: 'x1',
        fields: [enumField('variant', ['primary', 'secondary', 'ghost'])],
      }).emphasis,
    ).toMatchObject({ field: 'variant', high: ['primary'] });
  });

  it('an icon enum before a keyed field does not hide it', () => {
    const profile = profileOf({
      id: 'x1',
      fields: [
        enumField('icon', ['chart-bar-filled', 'link', 'primary']),
        enumField('style', ['filled', 'text']),
      ],
    });
    expect(profile.emphasis).toMatchObject({ field: 'style' });
  });
});

describe('typeProfile: the Material 3 library (R120.4)', () => {
  it('Chip has no inferred emphasis and Button keeps its `composable` field', () => {
    expect(typeProfile(material3Type('chip')).emphasis).toBeUndefined();
    expect(typeProfile(material3Type('button')).emphasis).toMatchObject({
      field: 'composable',
      high: ['Button'],
    });
  });
});
