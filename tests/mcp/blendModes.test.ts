import { describe, expect, it } from 'vitest';
import { BLEND_MODES, type BlendMode } from '../../src/model/components/componentFormat';
import { blendChannels, blendOver } from '../../mcp/image/blendModes';

type Rgb = [number, number, number];

// B(Cb, Cs) of the W3C Compositing Level 1 spec, in 8-bit channels, for five backdrop/source pairs:
// black/white, white/black, mid-gray/mid-gray and two colors A = (200, 100, 50) and B = (100, 200, 150) in both
// orders. The values come from an independent implementation of the spec's formulas.
type Case = [Rgb, Rgb, Rgb];
const REFERENCE: Record<Exclude<BlendMode, 'normal'>, Case[]> = {
  multiply: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [0, 0, 0],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [64.25, 64.25, 64.25],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [78.43, 78.43, 29.41],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [78.43, 78.43, 29.41],
    ],
  ],
  screen: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [255, 255, 255],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [191.75, 191.75, 191.75],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [221.57, 221.57, 170.59],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [221.57, 221.57, 170.59],
    ],
  ],
  overlay: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128.5, 128.5, 128.5],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [188.14, 156.86, 58.82],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [156.86, 188.14, 86.18],
    ],
  ],
  darken: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [0, 0, 0],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128, 128, 128],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [100, 100, 50],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [100, 100, 50],
    ],
  ],
  lighten: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [255, 255, 255],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128, 128, 128],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [200, 200, 150],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [200, 200, 150],
    ],
  ],
  'color-dodge': [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [255, 255, 255],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [255, 255, 121.43],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [255, 255, 186.59],
    ],
  ],
  'color-burn': [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [1.99, 1.99, 1.99],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [114.75, 57.37, 0],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [57.37, 114.75, 0],
    ],
  ],
  'hard-light': [
    [
      [0, 0, 0],
      [255, 255, 255],
      [255, 255, 255],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [0, 0, 0],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128.5, 128.5, 128.5],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [156.86, 188.14, 86.18],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [188.14, 156.86, 58.82],
    ],
  ],
  'soft-light': [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128.21, 128.21, 128.21],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [190.7, 133.94, 61.14],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [133.94, 190.7, 112.46],
    ],
  ],
  difference: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [255, 255, 255],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [0, 0, 0],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [100, 100, 100],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [100, 100, 100],
    ],
  ],
  exclusion: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [255, 255, 255],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [127.5, 127.5, 127.5],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [143.14, 143.14, 141.18],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [143.14, 143.14, 141.18],
    ],
  ],
  hue: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128, 128, 128],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [27.75, 177.75, 102.75],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [214.83, 148.17, 114.83],
    ],
  ],
  saturation: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128, 128, 128],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [174.83, 108.17, 74.83],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [67.75, 217.75, 142.75],
    ],
  ],
  color: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [0, 0, 0],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [255, 255, 255],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128, 128, 128],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [60, 160, 110],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [240, 140, 90],
    ],
  ],
  luminosity: [
    [
      [0, 0, 0],
      [255, 255, 255],
      [255, 255, 255],
    ],
    [
      [255, 255, 255],
      [0, 0, 0],
      [0, 0, 0],
    ],
    [
      [128, 128, 128],
      [128, 128, 128],
      [128, 128, 128],
    ],
    [
      [200, 100, 50],
      [100, 200, 150],
      [240, 140, 90],
    ],
    [
      [100, 200, 150],
      [200, 100, 50],
      [60, 160, 110],
    ],
  ],
};

describe('blendChannels (W3C Compositing Level 1)', () => {
  for (const [mode, cases] of Object.entries(REFERENCE)) {
    it(`${mode} matches the reference values`, () => {
      for (const [backdrop, source, expected] of cases) {
        const got = blendChannels(mode as BlendMode, backdrop, source);
        for (let c = 0; c < 3; c++) {
          expect(got[c]!, `${mode} ${backdrop} ${source} channel ${c}`).toBeCloseTo(
            expected[c]!,
            1,
          );
        }
      }
    });
  }

  it('covers the 15 non-normal modes of the format', () => {
    expect(Object.keys(REFERENCE).sort()).toEqual(
      BLEND_MODES.filter((m) => m !== 'normal').sort(),
    );
  });

  it('normal returns the source', () => {
    expect(blendChannels('normal', [10, 20, 30], [200, 100, 50])).toEqual([200, 100, 50]);
  });

  it('keeps every channel inside 0..255 for the non-separable modes', () => {
    for (const mode of ['hue', 'saturation', 'color', 'luminosity'] as const) {
      for (const cb of [
        [250, 5, 5],
        [5, 250, 250],
        [0, 0, 255],
      ] as Rgb[]) {
        for (const cs of [
          [255, 255, 0],
          [0, 128, 255],
          [1, 1, 1],
        ] as Rgb[]) {
          for (const v of blendChannels(mode, cb, cs)) {
            expect(v).toBeGreaterThanOrEqual(-1e-9);
            expect(v).toBeLessThanOrEqual(255 + 1e-9);
          }
        }
      }
    }
  });
});

describe('blendOver (blend plus source-over with the backdrop alpha)', () => {
  it('over an opaque backdrop gives the multiplied color at full source alpha', () => {
    const out = blendOver('multiply', [200, 100, 50], 1, [100, 200, 150], 1);
    expect(out.alpha).toBeCloseTo(1, 6);
    expect(out.rgb[0]).toBeCloseTo(78.43, 1);
    expect(out.rgb[2]).toBeCloseTo(29.41, 1);
  });

  it('a backdrop alpha of 0 gives the normal paint (the source color, the source alpha)', () => {
    for (const mode of BLEND_MODES) {
      const out = blendOver(mode, [12, 34, 56], 0, [200, 100, 50], 0.6);
      expect(out.alpha).toBeCloseTo(0.6, 6);
      expect(out.rgb[0]).toBeCloseTo(200, 6);
      expect(out.rgb[1]).toBeCloseTo(100, 6);
      expect(out.rgb[2]).toBeCloseTo(50, 6);
    }
  });

  it('a source alpha of 0 leaves the backdrop as it is', () => {
    for (const mode of BLEND_MODES) {
      const out = blendOver(mode, [12, 34, 56], 0.7, [200, 100, 50], 0);
      expect(out.alpha).toBeCloseTo(0.7, 6);
      expect(out.rgb[0]).toBeCloseTo(12, 6);
      expect(out.rgb[1]).toBeCloseTo(34, 6);
      expect(out.rgb[2]).toBeCloseTo(56, 6);
    }
  });

  it('half the source alpha mixes half of the blended color over an opaque backdrop', () => {
    const out = blendOver('multiply', [200, 100, 50], 1, [100, 200, 150], 0.5);
    expect(out.alpha).toBeCloseTo(1, 6);
    // 0.5 · multiply + 0.5 · backdrop
    expect(out.rgb[0]).toBeCloseTo(0.5 * 78.43 + 0.5 * 200, 1);
    expect(out.rgb[1]).toBeCloseTo(0.5 * 78.43 + 0.5 * 100, 1);
  });

  it("a translucent backdrop weights the blend by its alpha: Cs' = (1 − αb)·Cs + αb·B", () => {
    // αb = 0.5, αs = 1: the result color is Cs' itself, over a half-covered pixel.
    const out = blendOver('multiply', [200, 100, 50], 0.5, [100, 200, 150], 1);
    expect(out.alpha).toBeCloseTo(1, 6);
    expect(out.rgb[0]).toBeCloseTo(0.5 * 100 + 0.5 * 78.43, 1);
    expect(out.rgb[1]).toBeCloseTo(0.5 * 200 + 0.5 * 78.43, 1);
    expect(out.rgb[2]).toBeCloseTo(0.5 * 150 + 0.5 * 29.41, 1);
  });

  it('normal is the plain source-over', () => {
    const out = blendOver('normal', [200, 100, 50], 0.5, [0, 0, 0], 0.5);
    // αr = 0.5 + 0.5·0.5 = 0.75; Cr = (0.5·0 + 0.5·0.5·C) / 0.75
    expect(out.alpha).toBeCloseTo(0.75, 6);
    expect(out.rgb[0]).toBeCloseTo((0.25 * 200) / 0.75, 6);
  });
});
