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

describe('the height is cut as the width is (HC1 of #5611)', () => {
  const TALL = { ...FONT, lineHeight: 20 };
  const heights = (root: SceneNode) => kids(root).map((k) => k.height);

  it('a column 200 high with gap 8 and two 136-high children gives 136 and 56', () => {
    const { root } = draw(
      frame({ width: 50, height: 200, layout: { type: 'column', gap: 8 } }, [
        rect(10, 136),
        rect(10, 136),
      ]),
      50,
      200,
    );
    expect(heights(root)).toEqual([136, 56]);
  });

  it('a column with content 100 and three 40 px children (gap 0) gives 40, 40 and 20', () => {
    const { root } = draw(
      frame({ width: 50, height: 100, layout: { type: 'column' } }, [
        rect(10, 40),
        rect(10, 40),
        rect(10, 40),
      ]),
      50,
      100,
    );
    expect(heights(root)).toEqual([40, 40, 20]);
  });

  it('in a row 48 high, a px child 64 high is cut to 48 (the cross axis)', () => {
    const { root } = draw(
      frame({ width: 100, height: 48, layout: { type: 'row' } }, [rect(10, 64)]),
      100,
      48,
    );
    expect(heights(root)).toEqual([48]);
  });

  it('a hug text of 3 lines in a column that leaves it 40 is 40 high; only the column warns', () => {
    const three = 'aaaa\nbbbb\ncccc';
    const result = draw(
      frame({ width: 100, height: 100, layout: { type: 'column' } }, [
        rect(10, 60),
        text(three, { font: TALL }),
      ]),
      100,
      100,
    );
    const label = kids(result.root)[1];
    expect(label?.height).toBe(40);
    // The cut alone never gives `text larger than the box`; the column gives the content one
    // (the text asked for 60 against the 40 left: 20 short).
    expect(result.warnings).toEqual(['content larger than the box: frame']);
  });

  it('a text with its own height 40 and 3 lines still warns that it is larger than the box', () => {
    const result = draw(
      frame({ width: 100, height: 200, layout: { type: 'column' } }, [
        text('aaaa\nbbbb\ncccc', { height: 40, font: TALL }),
      ]),
      100,
      200,
    );
    expect(result.warnings.join('|')).toContain('text larger than the box');
  });

  it('an ellipsis text cut on the height keeps `ellipsis` for its last drawn line and does not warn', () => {
    const result = draw(
      frame({ width: 100, height: 100, layout: { type: 'column' } }, [
        rect(10, 76),
        text('aaaa\nbbbb\ncccc', { font: { ...FONT, ellipsis: true } }),
      ]),
      100,
      100,
    );
    const label = kids(result.root)[1] as unknown as {
      height: number;
      style: { ellipsis?: boolean };
    };
    // The renderer draws the lines that fit (2 of 3) and closes the last one with `…`.
    expect(label.height).toBe(24);
    expect(label.style.ellipsis).toBe(true);
    expect(result.warnings.join('|')).not.toContain('text larger than the box');
  });

  it('decision 1: an ellipsis hug label before an unweighted icon takes the space; fill keeps the icon', () => {
    const label = (over: Raw = {}) =>
      text('aaaaaaaaaaaaaaaaaaaa', { font: { ...FONT, ellipsis: true }, ...over });
    const taken = draw(
      frame({ width: 60, height: 20, layout: { type: 'row' } }, [label(), rect(24, 10)]),
      60,
      20,
    );
    expect(kids(taken.root).map((k) => k.width)).toEqual([60, 0]);
    const filled = draw(
      frame({ width: 60, height: 20, layout: { type: 'row' } }, [
        label({ width: 'fill' }),
        rect(24, 10),
      ]),
      60,
      20,
    );
    expect(kids(filled.root).map((k) => k.width)).toEqual([36, 24]);
  });

  it('a text cut in a short box asks for its own height again in a taller one', () => {
    const tree = frame({ layout: { type: 'column' } }, [
      rect(10, 60),
      text('aaaa\nbbbb\ncccc', { font: TALL, height: 40 }),
    ]);
    const short = draw(tree, 100, 70);
    const tall = draw(tree, 100, 200);
    expect(short.warnings.join('|')).toContain('text larger than the box');
    expect(heights(tall.root)).toEqual([60, 40]);
    expect(tall.warnings.join('|')).toContain('text larger than the box');
    const free = draw(
      frame({ layout: { type: 'column' } }, [text('aaaa\nbbbb\ncccc', { font: TALL })]),
      100,
      200,
    );
    expect(free.warnings).toEqual([]);
  });

  it('a second instantiate of the same tree gives the same sizes', () => {
    const tree = frame({ width: 50, height: 100, layout: { type: 'column', gap: 4 } }, [
      rect(10, 60),
      rect(10, 60),
    ]);
    const a = draw(tree, 50, 100);
    const b = draw(tree, 50, 100);
    expect(heights(a.root)).toEqual(heights(b.root));
  });
});
