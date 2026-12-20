// The text tolerance of the drawing engine (stage #3248, MD3, decision 13): an excess that comes from text is tolerated
// up to `max(1, TEXT_SIZE_SHARE × the extent compared)`, so the same text measured by another measurer (CI's
// Chromium against HarfBuzz) gives no false `text larger than the box` or `content larger than the box`.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  instantiate,
  type TextMeasurer,
} from '../../../src/model/components/instantiate';
import { TEXT_SIZE_SHARE } from '../../../src/model/materializedLayout';

type Json = Record<string, unknown>;

/** A measurer that gives every text the same width, so the test sets the excess exactly. */
const fixedWidth =
  (width: number): TextMeasurer =>
  (text) => ({ width, height: 20, lines: [text], lineCount: 1 });

const file = (root: Json): never =>
  ({
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 60 },
    template: { type: 'frame', name: 'root', width: 'fill', height: 'fill', ...root },
  }) as never;

const run = (root: Json, measure: TextMeasurer, width = 100) =>
  instantiate(file(root), {} as never, { x: 0, y: 0, width, height: 60 }, { measure })
    .warnings;

const tooBig = (warnings: readonly string[]): string[] =>
  warnings.filter((w) => w.startsWith('text larger than the box'));
const contentBig = (warnings: readonly string[]): string[] =>
  warnings.filter((w) => w.startsWith('content larger than the box'));

/** Its share of a 100 px box: 4 px is under it, 6 px over. */
describe('TEXT_SIZE_SHARE', () => {
  it('is 5%', () => {
    expect(TEXT_SIZE_SHARE).toBe(0.05);
  });
});

describe('a text wider than its node', () => {
  const word = {
    layout: { type: 'none' },
    children: [
      { type: 'text', name: 't', width: 100, height: 40, text: 'Incomprehensibility' },
    ],
  };

  it('4% wider gives no `text larger than the box`, 6% wider gives one', () => {
    expect(tooBig(run(word, fixedWidth(104)))).toEqual([]);
    expect(tooBig(run(word, fixedWidth(106)))).toEqual(['text larger than the box: t']);
  });

  it('keeps 1 px on a small node (5% of 10 px is under 1 px)', () => {
    const small = {
      layout: { type: 'none' },
      children: [
        { type: 'text', name: 't', width: 10, height: 40, text: 'Incomprehensibility' },
      ],
    };
    expect(tooBig(run(small, fixedWidth(10.9), 10))).toEqual([]);
    expect(tooBig(run(small, fixedWidth(11.2), 10))).toEqual([
      'text larger than the box: t',
    ]);
  });

  it('a wrapped text 4% taller than its node gives none, 6% taller gives one', () => {
    const tall =
      (height: number): TextMeasurer =>
      (text) => ({
        width: 50,
        height,
        lines: [text],
        lineCount: 1,
      });
    const box = {
      layout: { type: 'none' },
      children: [{ type: 'text', name: 't', width: 100, height: 100, text: 'two words' }],
    };
    expect(tooBig(run(box, tall(104)))).toEqual([]);
    expect(tooBig(run(box, tall(106)))).toEqual(['text larger than the box: t']);
  });
});

describe('a frame with text among its children', () => {
  const row = (children: Json[]): Json => ({
    layout: { type: 'row', gap: 0 },
    name: 'root',
    children,
  });
  const texts = [
    { type: 'text', name: 'a', width: 'hug', height: 20, text: 'one' },
    { type: 'text', name: 'b', width: 'hug', height: 20, text: 'two' },
  ];

  it('children 4% wider than the content give no `content larger than the box`, 6% give one', () => {
    expect(contentBig(run(row(texts), fixedWidth(52)))).toEqual([]);
    expect(contentBig(run(row(texts), fixedWidth(53)))).toHaveLength(1);
  });

  it('a frame without text keeps the strict tolerance', () => {
    const boxes = [
      { type: 'frame', name: 'a', width: 52, height: 20, layout: { type: 'none' } },
      { type: 'frame', name: 'b', width: 52, height: 20, layout: { type: 'none' } },
    ];
    expect(contentBig(run(row(boxes), fixedWidth(10)))).toHaveLength(1);
  });
});

describe('the tolerance is for the warnings, not for the layout', () => {
  it('an ellipsis text 10 px past a 300 px row: the later child is cut, the text keeps its line (5% of 300 is 15)', () => {
    const row = {
      layout: { type: 'row', gap: 0 },
      children: [
        {
          type: 'text',
          name: 't',
          width: 'hug',
          height: 20,
          text: 'one',
          font: { size: 14, ellipsis: true },
        },
        { type: 'frame', name: 'f', width: 110, height: 20, layout: { type: 'none' } },
      ],
    };
    const made = instantiate(
      file(row),
      {} as never,
      { x: 0, y: 0, width: 300, height: 60 },
      { measure: fixedWidth(200) },
    );
    const text = made.root.children.find((node) => node.type === 'text');
    // The row is 10 px too wide: the children are measured in order (rule of #5491), so the text
    // keeps its line and the frame after it is cut to what is left (100).
    expect(text?.width).toBeCloseTo(200, 3);
    const frame = made.root.children.find((node) => node.type === 'frame');
    expect(frame?.width).toBeCloseTo(100, 3);
  });
});
