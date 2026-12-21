// C1 of #5491 (rule items 1 and 2, decision 30): inside a component, a `row`/`column` passes the
// space in children order, a `hug` text wraps at the space, and px children and floors yield to it.
import { describe, expect, it } from 'vitest';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../../src/model/components/instantiate';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';

type Raw = Record<string, unknown>;

/** Size 10, weight 600: 6 px per character with the approximate measurer. */
const FONT = { size: 10, weight: 600, lineHeight: 12 };
const text = (value: string, over: Raw = {}): Raw => ({
  type: 'text',
  text: value,
  font: FONT,
  ...over,
});
const frame = (over: Raw, children: Raw[] = []): Raw => ({
  type: 'frame',
  children,
  ...over,
});
const rect = (width: number, height: number, over: Raw = {}): Raw => ({
  type: 'rect',
  width,
  height,
  ...over,
});

function file(template: Raw): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'space-in-order',
    name: 'Space in order',
    size: { width: 200, height: 100 },
    template,
  } as unknown as ComponentFile;
}

const options = { measure: approximateMeasurer };
const draw = (template: Raw, width: number | null, height: number | null) =>
  instantiate(
    file(template),
    {},
    { x: 0, y: 0, width: width ?? 200, height: height ?? 100 },
    options,
  );
const measure = (template: Raw) =>
  measureComponent(file(template), {}, { width: null, height: null }, options);
const kids = (root: SceneNode): SceneNode[] => [...(root as FrameNode).children];

// 17 characters = 102 px on one line; with a space it wraps at a 100 px box.
const LONG = 'aaaa bbbb cccc dd ee';

describe('a `hug` text wraps at the space it is given (decision 30, case a)', () => {
  it('a hug text wider than a fixed column wraps and is at most as wide as the column', () => {
    const { root } = draw(
      frame({ width: 100, height: 100, layout: { type: 'column' } }, [text(LONG)]),
      100,
      100,
    );
    const [label] = kids(root);
    expect(label?.width).toBeLessThanOrEqual(100);
    expect(label?.height).toBeGreaterThan(12);
  });

  it('`wrap: none` does not wrap', () => {
    const { root } = draw(
      frame({ width: 100, height: 100, layout: { type: 'column' } }, [
        text(LONG, { font: { ...FONT, wrap: 'none' } }),
      ]),
      100,
      100,
    );
    const [label] = kids(root);
    expect(label?.height).toBe(12);
  });

  it('a word wider than the space keeps its width', () => {
    const { root } = draw(
      frame({ width: 40, height: 100, layout: { type: 'column', align: 'start' } }, [
        text('abcdefghijkl'),
      ]),
      40,
      100,
    );
    const [label] = kids(root);
    expect(label?.width).toBeCloseTo(72, 6);
  });
});

describe('a `fill` text in a `hug` column with `maxWidth` (decision 30, case b)', () => {
  it('the column is the maxWidth, not the longest line', () => {
    const result = measure(
      frame({ layout: { type: 'column' }, maxWidth: 100 }, [
        text(LONG, { width: 'fill' }),
      ]),
    );
    expect(result.width).toBe(100);
  });

  it('a hug text with its own maxWidth stays as it is today', () => {
    const { root } = draw(
      frame({ width: 200, height: 100, layout: { type: 'column' } }, [
        text(LONG, { maxWidth: 100 }),
      ]),
      200,
      100,
    );
    const [label] = kids(root);
    expect(label?.width).toBeLessThanOrEqual(100);
  });
});

describe('px children are cut to what is left, in children order', () => {
  it('[fixed 136, fixed 136] in 200 with gap 8 gives 136 and 56', () => {
    const { root } = draw(
      frame({ width: 200, height: 20, layout: { type: 'row', gap: 8 } }, [
        rect(136, 10),
        rect(136, 10),
      ]),
      200,
      20,
    );
    const widths = kids(root).map((k) => k.width);
    expect(widths).toEqual([136, 56]);
  });

  it('a floor (minWidth 58) yields to a space of 40', () => {
    const { root } = draw(
      frame({ width: 48, height: 20, layout: { type: 'row', gap: 8 } }, [
        rect(40, 10),
        rect(100, 10, { minWidth: 58 }),
      ]),
      48,
      20,
    );
    const widths = kids(root).map((k) => k.width);
    expect(widths[1]).toBe(0);
    const solo = draw(
      frame({ width: 40, height: 20, layout: { type: 'row' } }, [
        rect(100, 10, { minWidth: 58 }),
      ]),
      40,
      20,
    );
    expect(kids(solo.root)[0]?.width).toBe(40);
  });
});
