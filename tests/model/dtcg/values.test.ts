// FD2 (#3818, decision 10 of #3088): the DTCG values and the format's values, in both directions.
import { describe, expect, it } from 'vitest';
import {
  colorFromDtcg,
  colorToDtcg,
  dimensionFromDtcg,
  dimensionToDtcg,
  familyFromDtcg,
  familyToDtcg,
  hexOf,
  isRem,
  looksLikeColor,
  weightFromDtcg,
  weightToDtcg,
} from '../../../src/model/dtcg/values';

const okValue = <T>(c: { ok: boolean; value?: T; reason?: string }): T | string =>
  c.ok ? (c.value as T) : (c.reason as string);

describe('colors', () => {
  it('reads the 2025.10 srgb object', () => {
    expect(
      okValue(
        colorFromDtcg({ colorSpace: 'srgb', components: [1, 0.5, 0], hex: '#ff8000' }),
      ),
    ).toBe('#ff8000');
  });

  it('takes the alpha of the object', () => {
    expect(
      okValue(colorFromDtcg({ colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.5 })),
    ).toBe('#00000080');
  });

  it('falls back to the hex of a space that is not srgb', () => {
    expect(
      okValue(
        colorFromDtcg({
          colorSpace: 'display-p3',
          components: [1, 0, 0],
          hex: '#ff0000',
        }),
      ),
    ).toBe('#ff0000');
  });

  it('refuses a space with no hex, naming the space', () => {
    const result = colorFromDtcg({ colorSpace: 'oklch', components: [0.5, 0.1, 200] });
    expect(result).toEqual({ ok: false, reason: 'color space "oklch" has no hex' });
  });

  it('reads the draft strings and normalizes them', () => {
    expect(okValue(colorFromDtcg('#F80'))).toBe('#ff8800');
    expect(okValue(colorFromDtcg('#11223344'))).toBe('#11223344');
    expect(okValue(colorFromDtcg('rgb(255, 0, 0)'))).toBe('#ff0000');
    expect(okValue(colorFromDtcg('rgba(0, 0, 0, 0.5)'))).toBe('#00000080');
  });

  it('says an srgb color with a bad alpha has invalid components, not that it lacks a hex', () => {
    expect(
      colorFromDtcg({ colorSpace: 'srgb', components: [1, 0, 0], alpha: '0.5' }),
    ).toEqual({ ok: false, reason: 'the srgb color has invalid components or alpha' });
  });

  it('refuses a string that is not a color form and a value that is neither string nor object', () => {
    expect(colorFromDtcg('red').ok).toBe(false);
    expect(colorFromDtcg(7)).toEqual({
      ok: false,
      reason: 'the color is not a string or an object',
    });
    expect(colorFromDtcg([1, 2, 3]).ok).toBe(false);
  });

  it('writes a literal color as an srgb object with its hex', () => {
    expect(colorToDtcg('#ff8000')).toEqual({
      colorSpace: 'srgb',
      components: [1, 0.502, 0],
      hex: '#ff8000',
    });
  });

  it('writes the alpha only below 1, and nothing for what is not a color', () => {
    expect(colorToDtcg('#00000080')).toMatchObject({ alpha: 0.502, hex: '#000000' });
    expect(colorToDtcg('#000000')).not.toHaveProperty('alpha');
    expect(colorToDtcg('not a color')).toBeUndefined();
  });

  it('round-trips a color', () => {
    const written = colorToDtcg('#3366cc');
    expect(okValue(colorFromDtcg(written))).toBe('#3366cc');
  });

  it('builds a hex and recognizes the draft forms', () => {
    expect(hexOf(255, 0, 0)).toBe('#ff0000');
    expect(hexOf(0, 0, 0, 0)).toBe('#00000000');
    expect(looksLikeColor(' #abc ')).toBe(true);
    expect(looksLikeColor('rgba(1,2,3,0.5)')).toBe(true);
    expect(looksLikeColor('16px')).toBe(false);
  });
});

describe('dimensions', () => {
  it('reads px and rem objects and the draft text', () => {
    expect(okValue(dimensionFromDtcg({ value: 16, unit: 'px' }))).toBe(16);
    expect(okValue(dimensionFromDtcg({ value: 1.5, unit: 'rem' }))).toBe(24);
    expect(okValue(dimensionFromDtcg('12px'))).toBe(12);
    expect(okValue(dimensionFromDtcg('0.5rem'))).toBe(8);
  });

  it('refuses another unit, a missing value and what is not a dimension', () => {
    expect(dimensionFromDtcg({ value: 2, unit: 'em' })).toEqual({
      ok: false,
      reason: 'unit "em" is not px or rem',
    });
    expect(dimensionFromDtcg({ unit: 'px' }).ok).toBe(false);
    expect(dimensionFromDtcg('wide').ok).toBe(false);
    expect(dimensionFromDtcg(12).ok).toBe(false);
  });

  it('says whether a dimension was written in rem', () => {
    expect(isRem({ value: 1, unit: 'rem' })).toBe(true);
    expect(isRem('2rem')).toBe(true);
    expect(isRem({ value: 1, unit: 'px' })).toBe(false);
    expect(isRem('2px')).toBe(false);
  });

  it('writes px as a dimension object', () => {
    expect(dimensionToDtcg(12)).toEqual({ value: 12, unit: 'px' });
  });
});

describe('font weights', () => {
  it('reads a number from 1 to 1000 and the names of the table', () => {
    expect(okValue(weightFromDtcg(450))).toBe(450);
    expect(okValue(weightFromDtcg('bold'))).toBe(700);
    expect(okValue(weightFromDtcg('Semi Bold'))).toBe(600);
    expect(okValue(weightFromDtcg('extra_light'))).toBe(200);
  });

  it('refuses a number out of range and an unknown name', () => {
    expect(weightFromDtcg(0)).toEqual({
      ok: false,
      reason: 'font weight 0 is not from 1 to 1000',
    });
    expect(weightFromDtcg(1001).ok).toBe(false);
    expect(weightFromDtcg('chunky').ok).toBe(false);
    expect(weightFromDtcg('constructor').ok).toBe(false);
    expect(weightFromDtcg('__proto__').ok).toBe(false);
    expect(weightFromDtcg(null).ok).toBe(false);
  });

  it('writes the weight as the number itself', () => {
    expect(weightToDtcg(700)).toBe(700);
  });
});

describe('font families', () => {
  it('reads a name and a list of names as a stack, quoting a name with a space', () => {
    expect(okValue(familyFromDtcg('Inter'))).toBe('Inter');
    expect(okValue(familyFromDtcg('Lumen Mono'))).toBe('"Lumen Mono"');
    expect(okValue(familyFromDtcg(['Lumen Sans', 'Helvetica', 'sans-serif']))).toBe(
      '"Lumen Sans", Helvetica, sans-serif',
    );
  });

  it('keeps a name that is already quoted', () => {
    expect(okValue(familyFromDtcg(['"Lumen Sans"', 'serif']))).toBe(
      '"Lumen Sans", serif',
    );
  });

  it('refuses an empty list, an empty name and what is not a name', () => {
    expect(familyFromDtcg([]).ok).toBe(false);
    expect(familyFromDtcg(['Inter', '  ']).ok).toBe(false);
    expect(familyFromDtcg(4).ok).toBe(false);
    expect(familyFromDtcg(['Inter', 4]).ok).toBe(false);
  });

  it('writes a stack as the list of its names, without quotes', () => {
    expect(
      familyToDtcg('"Lumen Sans", Helvetica, \'Fallback Font\', sans-serif'),
    ).toEqual(['Lumen Sans', 'Helvetica', 'Fallback Font', 'sans-serif']);
    expect(familyToDtcg('')).toEqual([]);
  });

  it('round-trips a stack', () => {
    const stack = '"Lumen Sans", Helvetica, sans-serif';
    expect(okValue(familyFromDtcg(familyToDtcg(stack)))).toBe(stack);
  });
});
