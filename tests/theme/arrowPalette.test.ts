import { describe, expect, it } from 'vitest';
import { ARROW_PALETTE, paletteFor } from '../../src/model';
import { tokenValue } from '../../src/theme/tokens';
import { HALO_WIDTH } from '../../src/canvas/renderers/metrics';

// `ARROW_PALETTE` is the canvas's arrow tokens as plain values (stage #4306, decision 8): the model and the MCP cannot
// import `src/theme/`, so this test reads each value from the tokens. A canvas token that changes without the
// model's copy fails here.

/** A token resolved one level: a `var(--x)` alias follows to the token it names. */
function resolved(name: string, theme: 'light' | 'dark'): string {
  const value = tokenValue(name, theme);
  const alias = /^var\(--([\w-]+)\)$/.exec(value);
  return alias ? tokenValue(alias[1] as string, theme) : value;
}

const px = (name: string): number => Number.parseFloat(resolved(name, 'light'));

describe.each(['light', 'dark'] as const)('ARROW_PALETTE.%s', (theme) => {
  const entry = ARROW_PALETTE[theme];

  it('colors come from the canvas arrow tokens', () => {
    expect(entry.stroke).toBe(resolved('cv-arrow', theme));
    expect(entry.label).toBe(resolved('cv-arrow-label', theme));
    expect(entry.labelBg).toBe(resolved('cv-arrow-label-bg', theme));
  });

  it('sizes and the label text come from the size and type tokens', () => {
    expect(entry.strokeWidth).toBe(px('size-arrow-stroke'));
    expect(entry.headLength).toBe(px('size-arrow-head'));
    expect(entry.radius).toBe(px('radius-sm'));
    expect(entry.fontFamily).toBe(tokenValue('font-sans', theme));
    expect(entry.fontSize).toBe(Number.parseFloat(tokenValue('t-cv-name-size', theme)));
    expect(entry.lineHeight).toBe(Number.parseFloat(tokenValue('t-cv-name-line', theme)));
    expect(entry.fontWeight).toBe(
      Number.parseFloat(tokenValue('t-cv-name-weight', theme)),
    );
  });

  it("the halo width is the canvas's", () => {
    expect(entry.haloWidth).toBe(HALO_WIDTH);
  });
});

describe('paletteFor', () => {
  it('picks dark under a relative luminance of 0.5, else light', () => {
    expect(paletteFor('#000000')).toBe(ARROW_PALETTE.dark);
    expect(paletteFor('#1c2027')).toBe(ARROW_PALETTE.dark);
    expect(paletteFor('#ffffff')).toBe(ARROW_PALETTE.light);
    // Relative luminance, not the gray's level: 0.5 is about #bcbcbc.
    expect(paletteFor('#808080')).toBe(ARROW_PALETTE.dark);
    expect(paletteFor('#c0c0c0')).toBe(ARROW_PALETTE.light);
  });

  it('a file, no background or a value that is not a color take light', () => {
    expect(paletteFor(null)).toBe(ARROW_PALETTE.light);
    expect(paletteFor(undefined)).toBe(ARROW_PALETTE.light);
    expect(paletteFor('none')).toBe(ARROW_PALETTE.light);
    expect(paletteFor('not a color')).toBe(ARROW_PALETTE.light);
  });
});
