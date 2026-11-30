// Stage #3287, phase DS2: a dotted or dashed text decoration in Konva. The Text keeps Konva's own decoration
// line (`textDecoration`) and, with a `decorationStyle`, gets a scene function that sets the dash (the one of
// `konvaDash`) on the context before Konva draws the text, so the decoration stroke inherits it. A solid or
// absent style leaves Konva's own drawing untouched.
import Konva from 'konva';
import { Text as KonvaText } from 'konva/lib/shapes/Text';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installFakeCanvas } from '../harness';
import { renderScene } from '../../../src/canvas/components/renderScene';
import { konvaDash } from '../../../src/model/components/decoration';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';

beforeAll(() => installFakeCanvas());
afterEach(() => vi.restoreAllMocks());

function file(node: Record<string, unknown>): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'd',
    name: 'D',
    size: { width: 200, height: 60 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          name: 't',
          anchors: { left: 0, top: 0 },
          width: 200,
          height: 60,
          font: { size: 20, lineHeight: 24, family: 'Roboto' },
          color: '#000000',
          ...node,
        },
      ],
    } as ComponentFile['template'],
  };
}

function texts(node: Record<string, unknown>): Konva.Text[] {
  const { root } = instantiate(
    file(node),
    {},
    { x: 0, y: 0, width: 200, height: 60 },
    { measure: approximateMeasurer },
  );
  return renderScene({ root, warnings: [] }).root.find('Text') as Konva.Text[];
}

/** A context that records, in order, every call and every dash property set on it. */
function recorder(): { context: Konva.Context; log: string[] } {
  const log: string[] = [];
  const state = { dashOffset: 0, cap: 'butt' };
  const context = {
    save: () => log.push('save'),
    restore: () => log.push('restore'),
    setLineDash: (dash: number[]) => log.push(`dash:${JSON.stringify(dash)}`),
    get lineDashOffset() {
      return state.dashOffset;
    },
    set lineDashOffset(value: number) {
      state.dashOffset = value;
      log.push(`offset:${value}`);
    },
    get lineCap() {
      return state.cap;
    },
    set lineCap(value: string) {
      state.cap = value;
      log.push(`cap:${value}`);
    },
  } as unknown as Konva.Context;
  return { context, log };
}

/** Calls the Text's own scene function and returns what happened on the context, with Konva's drawing as `konva`. */
function drawLog(shape: Konva.Text): string[] {
  const { context, log } = recorder();
  vi.spyOn(KonvaText.prototype, '_sceneFunc').mockImplementation(() => {
    log.push('konva');
  });
  shape.getSceneFunc()?.call(shape, context as never, shape);
  return log;
}

function expectDash(log: string[], style: 'dotted' | 'dashed', fontSize: number): void {
  const { dash, offset, cap } = konvaDash(style, fontSize);
  expect(log).toEqual([
    'save',
    `dash:${JSON.stringify(dash)}`,
    `offset:${offset}`,
    `cap:${cap}`,
    'konva',
    'restore',
  ]);
}

const STYLES = ['dotted', 'dashed'] as const;
const DECORATIONS = ['underline', 'line-through'] as const;

describe('a dotted or dashed decoration in Konva (plain text)', () => {
  for (const decoration of DECORATIONS) {
    for (const decorationStyle of STYLES) {
      it(`${decoration} ${decorationStyle}: keeps Konva's decoration and dashes it before the text is drawn`, () => {
        const [shape] = texts({
          text: 'Hello',
          font: { size: 20, lineHeight: 24, decoration, decorationStyle },
        });
        expect(shape?.textDecoration()).toBe(decoration);
        expect(shape?.attrs.sceneFunc).toBeTypeOf('function');
        expectDash(drawLog(shape as Konva.Text), decorationStyle, 20);
      });
    }
  }

  it('the pattern follows the font size of the node', () => {
    const [shape] = texts({
      text: 'Hello',
      font: {
        size: 42,
        lineHeight: 50,
        decoration: 'underline',
        decorationStyle: 'dotted',
      },
    });
    expectDash(drawLog(shape as Konva.Text), 'dotted', 42);
  });

  for (const decoration of DECORATIONS) {
    it(`${decoration} solid or absent style: no custom scene function`, () => {
      const solid = texts({
        text: 'Hello',
        font: { size: 20, lineHeight: 24, decoration, decorationStyle: 'solid' },
      })[0];
      const absent = texts({
        text: 'Hello',
        font: { size: 20, lineHeight: 24, decoration },
      })[0];
      for (const shape of [solid, absent]) {
        expect(shape?.textDecoration()).toBe(decoration);
        expect(shape?.attrs.sceneFunc).toBeUndefined();
        expect(shape?.getSceneFunc()).toBe(
          (KonvaText.prototype as unknown as { _sceneFunc: unknown })._sceneFunc,
        );
      }
    });
  }

  it('a style without a decoration leaves the text alone', () => {
    const [shape] = texts({
      text: 'Hello',
      font: { size: 20, lineHeight: 24, decorationStyle: 'dotted' },
    });
    expect(shape?.textDecoration()).toBe('');
    expect(shape?.attrs.sceneFunc).toBeUndefined();
  });
});

describe('a dotted or dashed decoration in Konva (rich text runs)', () => {
  for (const decoration of DECORATIONS) {
    for (const decorationStyle of STYLES) {
      it(`${decoration} ${decorationStyle} run: dashed at the run's size, the other run untouched`, () => {
        const shapes = texts({
          runs: [
            { text: 'plain ' },
            { text: 'marked', size: 30, decoration, decorationStyle },
          ],
        });
        expect(shapes.map((s) => s.textDecoration())).toEqual(['', decoration]);
        expect(shapes[0]?.attrs.sceneFunc).toBeUndefined();
        expect(shapes[1]?.attrs.sceneFunc).toBeTypeOf('function');
        expectDash(drawLog(shapes[1] as Konva.Text), decorationStyle, 30);
      });
    }
  }

  it('a solid run, and a run that takes a style from the node font, follow the same rule', () => {
    const shapes = texts({
      font: { size: 20, lineHeight: 24, decorationStyle: 'dashed' },
      runs: [
        { text: 'solid ', decoration: 'underline', decorationStyle: 'solid' },
        { text: 'inherits', decoration: 'underline' },
      ],
    });
    expect(shapes[0]?.attrs.sceneFunc).toBeUndefined();
    expectDash(drawLog(shapes[1] as Konva.Text), 'dashed', 20);
  });

  it('a text with a stroke: the outline copy gets no dash, so the glyph outline stays solid', () => {
    const shapes = texts({
      font: {
        size: 20,
        lineHeight: 24,
        decoration: 'underline',
        decorationStyle: 'dotted',
      },
      stroke: { color: '#ff0000', width: 1 },
    });
    const outline = shapes.filter((shape) => shape.hasStroke());
    const filled = shapes.filter((shape) => !shape.hasStroke());
    expect(outline.length).toBeGreaterThan(0);
    expect(outline.every((shape) => shape.attrs.sceneFunc === undefined)).toBe(true);
    expect(filled.every((shape) => typeof shape.attrs.sceneFunc === 'function')).toBe(
      true,
    );
  });

  it('rich text with a stroke: the outline copy of a run gets no dash and no decoration line', () => {
    const shapes = texts({
      runs: [{ text: 'link', decoration: 'underline', decorationStyle: 'dotted' }],
      stroke: { color: '#ff0000', width: 1 },
    });
    const outline = shapes.filter((shape) => shape.hasStroke());
    const filled = shapes.filter((shape) => !shape.hasStroke());
    expect(outline.length).toBeGreaterThan(0);
    expect(outline.every((shape) => shape.attrs.sceneFunc === undefined)).toBe(true);
    expect(outline.every((shape) => shape.textDecoration() === '')).toBe(true);
    expect(filled.every((shape) => typeof shape.attrs.sceneFunc === 'function')).toBe(
      true,
    );
    expect(filled.every((shape) => shape.textDecoration() === 'underline')).toBe(true);
  });
});
