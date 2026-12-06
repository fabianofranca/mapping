import { describe, expect, it } from 'vitest';
import {
  compositeOver,
  contrastRatio,
  hexOf,
  relativeLuminance,
  rgbOf,
} from '../../../../src/model/design/audit/contrast';

// The color math of `contrast-low` (stage #3587, decision 16): relative luminance and the WCAG 2.x ratio, and the
// compositing of a translucent color over an opaque one. The runner itself is tested with the fixture screens
// (`designAuditFixtures.test.ts`) and in `textChecks.test.ts`.

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };

describe('relativeLuminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance(BLACK)).toBe(0);
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 10);
  });

  it('weighs green most, then red, then blue', () => {
    const red = relativeLuminance({ r: 255, g: 0, b: 0 });
    const green = relativeLuminance({ r: 0, g: 255, b: 0 });
    const blue = relativeLuminance({ r: 0, g: 0, b: 255 });
    expect(red).toBeCloseTo(0.2126, 4);
    expect(green).toBeCloseTo(0.7152, 4);
    expect(blue).toBeCloseTo(0.0722, 4);
  });
});

describe('contrastRatio', () => {
  const ratio = (a: string, b: string): number => contrastRatio(rgbOf(a)!, rgbOf(b)!);

  it('is 21 for black on white and 1 for white on white', () => {
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 10);
    expect(contrastRatio(WHITE, BLACK)).toBeCloseTo(21, 10);
    expect(contrastRatio(WHITE, WHITE)).toBe(1);
  });

  it('gives 4.54 for #767676 on white (it passes 4.5) and 4.48 for #777777 (it fails)', () => {
    expect(ratio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(ratio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(ratio('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  it('does not round: a ratio just under the minimum stays under it', () => {
    expect(ratio('#777777', '#ffffff')).toBeLessThan(4.5);
    expect(ratio('#777777', '#ffffff')).toBeGreaterThan(4.47);
  });
});

describe('compositeOver', () => {
  it('keeps an opaque color and shows the one below through a transparent one', () => {
    expect(compositeOver({ r: 10, g: 20, b: 30, a: 1 }, WHITE)).toEqual({
      r: 10,
      g: 20,
      b: 30,
    });
    expect(compositeOver({ r: 10, g: 20, b: 30, a: 0 }, WHITE)).toEqual(WHITE);
  });

  it('mixes by the alpha and rounds each channel to a byte', () => {
    expect(compositeOver({ r: 0, g: 0, b: 0, a: 0.5 }, WHITE)).toEqual({
      r: 128,
      g: 128,
      b: 128,
    });
    expect(compositeOver({ r: 255, g: 0, b: 0, a: 0.25 }, BLACK)).toEqual({
      r: 64,
      g: 0,
      b: 0,
    });
  });
});

describe('rgbOf and hexOf', () => {
  it('reads a literal color and writes #rrggbb', () => {
    expect(rgbOf('#F00')).toEqual({ r: 255, g: 0, b: 0 });
    expect(hexOf({ r: 255, g: 0, b: 128 })).toBe('#ff0080');
    expect(hexOf({ r: 0, g: 0, b: 0 })).toBe('#000000');
  });

  it('gives nothing for a value that is not a color', () => {
    expect(rgbOf('none')).toBeUndefined();
    expect(rgbOf('transparent')).toBeUndefined();
    expect(rgbOf('red')).toBeUndefined();
  });
});

// The runner ------------------------------------------------------------------------------------------------------

import type { SceneNode } from '../../../../src/model';
import { SCREEN_LIBRARIES } from '../../../support/screenLibraries';
import {
  drawingOf,
  frame,
  gradient,
  rect,
  run,
  solid,
  text,
  sceneScreen,
  auditOf,
} from './scenes';

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks')!;

describe('contrast-low', () => {
  const run1 = (
    lib = UI,
    children: readonly SceneNode[] = [text('t', 'Pay now', { color: '#777777' })],
    bg = '#ffffff',
  ) => {
    const built = sceneScreen(lib, [{ key: 'a', children }], { background: bg });
    return { built, audit: auditOf(built, ['contrast-low']) };
  };

  it.each([UI, BLOCKS])(
    'flags a text under 4.5 on the container background (%s)',
    (lib) => {
      const { built, audit } = run1(lib);
      expect(audit.findings).toHaveLength(1);
      const f = audit.findings[0]!;
      expect(f.check).toBe('contrast-low');
      expect(f.rule).toBe('color.text-contrast');
      expect(f.severity).toBe('must');
      expect(f.markings).toEqual([built.ids.a]);
      expect(f.measured).toEqual({
        ratio: 4.48,
        text: '#777777',
        background: '#ffffff',
        size: 14,
        weight: 400,
        sample: 'Pay now',
      });
      expect(f.expected).toEqual({ min: 4.5 });
      expect(f.drawingModes).toEqual([{}]);
      expect(f.hint).toMatch(/inactive controls/);
      expect(f.hint).toMatch(/decoration/);
    },
  );

  it('passes #767676 on white (4.54) and black on white', () => {
    expect(run1(UI, [text('t', 'Ok', { color: '#767676' })]).audit.findings).toEqual([]);
    expect(run1(UI, [text('t', 'Ok', { color: '#000000' })]).audit.findings).toEqual([]);
  });

  it('flags a text of the same color as its container background', () => {
    const { audit } = run1(UI, [text('t', 'Ghost', { color: '#ffffff' })]);
    expect(audit.findings).toHaveLength(1);
    expect((audit.findings[0]!.measured as { ratio: number }).ratio).toBe(1);
  });

  it('judges a text over the solid shape painted before it, not over the container background', () => {
    const over = [
      rect('bg', { size: [200, 100], fills: [solid('#1b3a7a')] }),
      text('t', 'Hi', { color: '#ffffff' }),
    ];
    expect(run1(UI, over).audit.findings).toEqual([]);
    const bad = [
      rect('bg', { size: [200, 100], fills: [solid('#1b3a7a')] }),
      text('t', 'Hi', { color: '#1f4a9a' }),
    ];
    expect(run1(UI, bad).audit.findings).toHaveLength(1);
  });

  it('composites a translucent text over its backdrop', () => {
    // 50% black over white is #808080: 3.95:1.
    const { audit } = run1(UI, [text('t', 'Hi', { fills: [solid('#000000', 0.5)] })]);
    expect(audit.findings).toHaveLength(1);
    expect(audit.findings[0]!.measured).toMatchObject({
      text: '#808080',
      background: '#ffffff',
    });
  });

  it('multiplies the opacity of the text node and of its ancestors', () => {
    const faded = [
      frame('f', [text('t', 'Hi', { color: '#000000', opacity: 0.5 })], { opacity: 0.5 }),
    ];
    const { audit } = run1(UI, faded);
    expect(audit.findings[0]!.measured).toMatchObject({ text: '#bfbfbf' });
  });

  it('uses the minimum of large text (3:1) from 24 units, and of bold text from 18.66 units', () => {
    // #949494 on white is 3.03:1: it fails at 14, passes as large text.
    const gray = (size: number, weight: number) =>
      run1(UI, [
        text('t', 'Big', {
          color: '#949494',
          style: { fontSize: size, fontWeight: weight },
        }),
      ]).audit.findings;
    expect(gray(14, 400)).toHaveLength(1);
    expect(gray(24, 400)).toEqual([]);
    expect(gray(23.9, 400)).toHaveLength(1);
    expect(gray(18.66, 700)).toEqual([]);
    expect(gray(18, 700)).toHaveLength(1);
    expect(gray(20, 400)).toHaveLength(1);
    const failing = run1(UI, [
      text('t', 'Big', { color: '#aaaaaa', style: { fontSize: 24 } }),
    ]).audit.findings;
    expect(failing[0]!.expected).toEqual({ min: 3 });
  });

  it('reports one finding per marking, on its worst text', () => {
    const { audit } = run1(UI, [
      text('t1', 'Mild', { color: '#777777', at: [0, 0] }),
      text('t2', 'Worst', { color: '#cccccc', at: [0, 30] }),
      text('t3', 'Fine', { color: '#000000', at: [0, 60] }),
    ]);
    expect(audit.findings).toHaveLength(1);
    expect(audit.findings[0]!.measured).toMatchObject({
      sample: 'Worst',
      text: '#cccccc',
    });
  });

  it('judges each run of a rich text with its own size and color', () => {
    const { audit } = run1(UI, [
      text('t', 'Total: 12', {
        runs: [
          run('Total: ', 14, { color: '#000000' }),
          run('12', 14, { color: '#cccccc' }),
        ],
      }),
    ]);
    expect(audit.findings).toHaveLength(1);
    expect(audit.findings[0]!.measured).toMatchObject({ text: '#cccccc' });
  });

  it('composites the background box of a run under its color', () => {
    const { audit } = run1(UI, [
      text('t', 'Mark', {
        runs: [run('Mark', 14, { color: '#ffffff', background: '#fff3b0' })],
      }),
    ]);
    expect(audit.findings[0]!.measured).toMatchObject({ background: '#fff3b0' });
  });

  it('fades the inline background of a run with the opacity around it', () => {
    const { audit } = run1(UI, [
      frame(
        'f',
        [
          text('t', 'Mark', {
            runs: [run('Mark', 14, { color: '#000000', background: '#000000' })],
          }),
        ],
        { opacity: 0.5 },
      ),
    ]);
    // Half of black over white is #808080, and the black text at half is #808080 over it: 1:1.
    expect(audit.findings[0]!.measured).toMatchObject({ background: '#808080' });
  });

  it('does not judge a text drawn with a blend mode, and counts it in the backdrop-unknown skip', () => {
    const { audit } = run1(UI, [
      text('t', 'Mix', { color: '#ffffff', blendMode: 'difference' }),
    ]);
    expect(audit.findings).toEqual([]);
    expect(audit.skipped[0]).toMatchObject({ reason: 'backdrop-unknown', count: 1 });
  });

  it('does not judge a text over a gradient, and counts it in the backdrop-unknown skip', () => {
    const { audit } = run1(UI, [
      rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
      text('t', 'Over', { color: '#777777' }),
    ]);
    expect(audit.findings).toEqual([]);
    expect(audit.skipped).toEqual([
      expect.objectContaining({
        check: 'contrast-low',
        rule: 'color.text-contrast',
        reason: 'backdrop-unknown',
        count: 1,
      }),
    ]);
  });

  it('does not judge a text over a container with a file image (no background color)', () => {
    const built = sceneScreen(
      UI,
      [{ key: 'a', children: [text('t', 'Hi', { color: '#777777' })] }],
      {
        background: null,
      },
    );
    const audit = auditOf(built, ['contrast-low']);
    expect(audit.findings).toEqual([]);
    expect(audit.skipped[0]).toMatchObject({ reason: 'backdrop-unknown', count: 1 });
  });

  it('judges a text over an opaque shape that sits above a gradient', () => {
    const { audit } = run1(UI, [
      rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
      rect('chip', { size: [200, 100], fills: [solid('#ffffff')] }),
      text('t', 'Hi', { color: '#777777' }),
    ]);
    expect(audit.findings).toHaveLength(1);
    expect(audit.skipped).toEqual([]);
  });

  it('gives no skip when every text is judged', () => {
    expect(run1().audit.skipped).toEqual([]);
  });

  it('reads the effective mode only, with no `modes` in the context', () => {
    const { audit } = run1();
    expect(audit.findings[0]!.drawingModes).toEqual([{}]);
  });

  it('reads each extra mode: the modes where the marking fails, with the numbers of the first', () => {
    const light = sceneScreen(UI, [
      { key: 'a', children: [text('t', 'Hi', { color: '#777777' })] },
    ]);
    const id = light.ids.a!;
    const dark = new Map([
      [
        id,
        drawingOf(
          id,
          [text('t', 'Hi', { color: '#000000' })],
          light.project.markings.find((m) => m.id === id)!.rect,
        ),
      ],
    ]);
    const darkFails = new Map([
      [
        id,
        drawingOf(
          id,
          [text('t', 'Hi', { color: '#999999' })],
          light.project.markings.find((m) => m.id === id)!.rect,
        ),
      ],
    ]);
    const audit = auditOf(light, ['contrast-low'], {
      modes: [
        { mode: { theme: 'dark' }, drawings: dark },
        { mode: { theme: 'sepia' }, drawings: darkFails },
      ],
    });
    expect(audit.findings).toHaveLength(1);
    // The effective mode ({}) fails with #777777, `dark` passes (black on white), `sepia` fails too.
    expect(audit.findings[0]!.drawingModes).toEqual([{}, { theme: 'sepia' }]);
    expect(audit.findings[0]!.measured).toMatchObject({ text: '#777777' });
  });

  it('is skipped with the library reason when the library turns the rule off', () => {
    const built = sceneScreen(
      UI,
      [{ key: 'a', children: [text('t', 'Hi', { color: '#777777' })] }],
      {
        project: (p) => ({
          ...p,
          specializations: p.specializations.map((s) =>
            s.spec === null
              ? s
              : {
                  ...s,
                  spec: {
                    ...s.spec,
                    design: {
                      ...s.spec.design,
                      rules: [
                        ...(s.spec.design?.rules ?? []),
                        {
                          overrides: 'color.text-contrast',
                          off: true,
                          reason: 'A poster.',
                        },
                      ],
                    },
                  },
                },
          ),
        }),
      },
    );
    const audit = auditOf(built, ['contrast-low']);
    expect(audit.findings).toEqual([]);
    expect(audit.skipped[0]).toMatchObject({ reason: 'off', libraryReason: 'A poster.' });
  });
});
