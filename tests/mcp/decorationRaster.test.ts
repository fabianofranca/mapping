// Stage #3287 (DS2), decision 8: the MCP raster draws a dotted or dashed text decoration: the dots (circles) or the
// dashes (rectangles) of the shared pattern (`src/model/components/decoration.ts`), on the same `y` and with the
// same thickness as the solid bar, which stays one polygon.
import { describe, expect, it } from 'vitest';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { paintScene } from '../../mcp/image/sceneRaster';
import type { Polygon } from '../../mcp/image/glyphs';
import { textInk, type TextInk } from '../../mcp/image/textLayout';
import { createFontBook, measurerFor } from '../../mcp/image/textMeasurer';
import {
  dashRanges,
  decorationUnit,
  dotCenters,
} from '../../src/model/components/decoration';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import { instantiate } from '../../src/model/components/instantiate';
import {
  baseNode,
  walk,
  type FrameNode,
  type SceneNode,
  type SceneTextRun,
  type TextNode,
} from '../../src/model/components/scene';

const book = createFontBook();
const measure = measurerFor(book);

type Kind = 'underline' | 'line-through';
type Style = 'dotted' | 'dashed';

const SIZE = 56;

function plain(
  text: string,
  width: number,
  height: number,
  extra: Partial<TextNode['style']> = {},
  fontSize = SIZE,
): TextNode {
  return {
    ...baseNode({ id: 't', name: 't', width, height, transform: [1, 0, 0, 1, 0, 0] }),
    type: 'text',
    text,
    style: {
      fontFamily: 'sans-serif',
      fontSize,
      fontWeight: 400,
      italic: false,
      lineHeight: height,
      align: 'left',
      verticalAlign: 'top',
      ...extra,
    },
  };
}

function withDecoration(n: TextNode, kind: Kind, style?: Style): TextNode {
  return {
    ...n,
    style: {
      ...n.style,
      decoration: kind,
      ...(style === undefined ? {} : { decorationStyle: style }),
    },
  };
}

/** A rich-text node `ab ` + `up` (the second run decorated, shifted by `shift`). */
function rich(kind: Kind, style: Style | undefined, shift?: number): TextNode {
  const file: ComponentFile = {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'r',
    name: 'R',
    size: { width: 400, height: 80 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          name: 't',
          anchors: { left: 0, top: 0 },
          width: 400,
          height: 80,
          font: { size: 28, lineHeight: 40 },
          runs: [{ text: 'ab ' }, { text: 'upup' }],
        },
      ],
    } as ComponentFile['template'],
  };
  const { root } = instantiate(
    file,
    {},
    { x: 0, y: 0, width: 400, height: 80 },
    { measure, icons: { viewBox: [24, 24], icons: {} } },
  );
  const found = [...walk(root)].find((n): n is TextNode => n.type === 'text');
  if (!found?.runs) throw new Error('no rich text');
  const runs: SceneTextRun[] = found.runs.map((run, i) =>
    i === 0
      ? run
      : {
          ...run,
          decoration: kind,
          ...(style === undefined ? {} : { decorationStyle: style }),
          ...(shift === undefined ? {} : { baselineShift: shift }),
        },
  );
  return { ...found, runs };
}

interface Box {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

function box(polygon: Polygon): Box {
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

/** The decoration polygons of the last glyph group (the decorated piece or line) of an ink. */
function decorationOf(ink: TextInk, solid: TextInk): Polygon[] {
  const last = solid.glyphs.length - 1;
  const glyphs = (solid.glyphs[last]?.polygons.length ?? 1) - 1;
  return (ink.glyphs[last]?.polygons ?? []).slice(glyphs);
}

interface Reference {
  /** The solid bar of the same node: where the pattern starts, how long it is, `y` and thickness. */
  readonly bar: Box;
  readonly glyphBottom: number;
}

function reference(node: TextNode, spanning = false): Reference {
  const solid = textInk(node, measure, book);
  const last = solid.glyphs[solid.glyphs.length - 1]?.polygons ?? [];
  // A justified line is the first of several: its bar is the one that spans the node's width.
  const bar = spanning
    ? last.find((p) => p.length === 4 && Math.abs(box(p).maxX - node.width) < 1e-6)
    : last[last.length - 1];
  if (!bar || bar.length !== 4) throw new Error('no solid bar');
  const glyphBottom = Math.max(...last.slice(0, -1).flatMap((p) => p.map((q) => q.y)));
  return { bar: box(bar), glyphBottom };
}

function expectedRanges(style: Style, x0: number, width: number, size: number) {
  const unit = decorationUnit(size);
  return style === 'dotted'
    ? dotCenters(width, size).map((c): [number, number] => [
        x0 + c - unit / 2,
        x0 + c + unit / 2,
      ])
    : dashRanges(width, size).map(([a, b]): [number, number] => [x0 + a, x0 + b]);
}

/** The decoration of `node` (with the style) must be the pattern, at the solid bar's `y` and thickness. */
function expectPattern(node: TextNode, style: Style, size: number, spanning = false) {
  const solidNode = {
    ...node,
    style: { ...node.style, decorationStyle: undefined },
  };
  const ref = reference(node.runs ? stripStyle(node) : solidNode, spanning);
  const solid = textInk(node.runs ? stripStyle(node) : solidNode, measure, book);
  const ink = textInk(node, measure, book);
  const thickness = ref.bar.maxY - ref.bar.minY;
  // The decoration of the spanning line: what sits in its bar's band (the glyphs never fill it exactly).
  const inBand = (p: Polygon) =>
    Math.abs(box(p).minY - ref.bar.minY) < 1e-6 &&
    Math.abs(box(p).maxY - box(p).minY - thickness) < 1e-6;
  const polygons = spanning
    ? (ink.glyphs[0]?.polygons ?? []).filter(inBand)
    : decorationOf(ink, solid);
  const expected = expectedRanges(style, ref.bar.minX, ref.bar.maxX - ref.bar.minX, size);
  expect(polygons.length).toBe(expected.length);
  polygons.forEach((polygon, i) => {
    const b = box(polygon);
    expect(b.minX).toBeCloseTo(expected[i]?.[0] ?? NaN, 6);
    expect(b.maxX).toBeCloseTo(expected[i]?.[1] ?? NaN, 6);
    expect(b.minY).toBeCloseTo(ref.bar.minY, 6);
    // A dash is a rectangle of the bar's thickness; a dot has the bar's thickness as its diameter.
    expect(b.maxY - b.minY).toBeCloseTo(ref.bar.maxY - ref.bar.minY, 6);
    if (style === 'dashed') expect(polygon).toHaveLength(4);
    else expect(polygon.length).toBeGreaterThanOrEqual(8);
  });
}

function stripStyle(node: TextNode): TextNode {
  return {
    ...node,
    runs: node.runs?.map((r) => ({ ...r, decorationStyle: undefined })),
  };
}

const kinds: Kind[] = ['underline', 'line-through'];
const styles: Style[] = ['dotted', 'dashed'];

describe.each(kinds)('%s of a plain line', (kind) => {
  it.each(styles)('%s draws the pattern at the solid bar y and thickness', (style) => {
    expectPattern(withDecoration(plain('nnnn', 300, 80), kind, style), style, SIZE);
  });

  it('the solid bar is one rectangle at today’s y and thickness', () => {
    const { bar, glyphBottom } = reference(withDecoration(plain('nnnn', 300, 80), kind));
    const thickness = Math.max(1, SIZE / 14);
    expect(bar.maxY - bar.minY).toBeCloseTo(thickness, 6);
    // The glyphs of `nnnn` end at the baseline.
    const expectedY = kind === 'underline' ? glyphBottom + 0.12 * SIZE : null;
    if (expectedY !== null) expect(bar.minY).toBeCloseTo(expectedY, 1);
  });
});

describe('the solid line', () => {
  it.each(kinds)('%s with no style draws the same as before', (kind) => {
    const n = withDecoration(plain('nnnn', 300, 80), kind);
    const explicit = {
      ...n,
      style: { ...n.style, decorationStyle: undefined },
    };
    const ink = textInk(n, measure, book);
    expect(textInk(explicit, measure, book)).toEqual(ink);
    const group = ink.glyphs[0]?.polygons ?? [];
    const { bar } = reference(n);
    const solidBar = group[group.length - 1] ?? [];
    expect(solidBar).toHaveLength(4);
    expect(bar.maxX - bar.minX).toBeGreaterThan(50);
  });
});

describe.each(kinds)('%s of a justified line', (kind) => {
  // One line fits the box (decision 31) and the paragraph goes on, so the line is justified to the node width.
  const justified = (style?: Style) =>
    withDecoration(
      plain(
        'one two three four five six seven',
        100,
        40,
        { align: 'justify', lineHeight: 20 },
        14,
      ),
      kind,
      style,
    );

  it('the bar spans the node width', () => {
    const { bar } = reference(justified(), true);
    expect(bar.minX).toBeCloseTo(0, 6);
    expect(bar.maxX).toBeCloseTo(100, 6);
  });

  it.each(styles)('%s draws the pattern from x = 0 over the node width', (style) => {
    expectPattern(justified(style), style, 14, true);
  });
});

describe.each(kinds)('%s of a run piece', (kind) => {
  it.each(styles)('%s draws the pattern over the piece', (style) => {
    expectPattern(rich(kind, style), style, 28);
  });

  it.each(styles)('%s moves with the piece’s baselineShift', (style) => {
    const base = textInk(rich(kind, style), measure, book);
    const moved = textInk(rich(kind, style, 6), measure, book);
    const solid = textInk(stripStyle(rich(kind, style)), measure, book);
    const before = decorationOf(base, solid).map(box);
    const after = decorationOf(moved, solid).map(box);
    expect(after.length).toBeGreaterThan(1);
    expect(after.length).toBe(before.length);
    after.forEach((b, i) => {
      expect(b.minX).toBeCloseTo(before[i]?.minX ?? NaN, 6);
      expect(b.maxX).toBeCloseTo(before[i]?.maxX ?? NaN, 6);
      expect(b.minY).toBeCloseTo((before[i]?.minY ?? NaN) - 6, 6);
    });
  });

  it('a run with no style keeps the solid bar', () => {
    const ink = textInk(rich(kind, undefined), measure, book);
    const group = ink.glyphs[ink.glyphs.length - 1]?.polygons ?? [];
    expect(group[group.length - 1]).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------------------
// The pixels
// ---------------------------------------------------------------------------------------

function frame(children: SceneNode[], width: number, height: number): FrameNode {
  return {
    ...baseNode({ id: 'root', name: 'root', width, height }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    children,
  };
}

function darkness(raster: Raster, x: number, y: number): number {
  const i = (y * raster.width + x) * 4;
  return 1 - (raster.data[i]! + raster.data[i + 1]! + raster.data[i + 2]!) / 765;
}

/** The runs of dark pixels (at least 50%) of one row, as [start, end) in pixels. */
function rowRuns(raster: Raster, y: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let x = 0; x <= raster.width; x++) {
    const on = x < raster.width && darkness(raster, x, y) >= 0.5;
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      runs.push([start, x]);
      start = -1;
    }
  }
  return runs;
}

describe.each([1, 4])('the painted pattern at zoom %i', (zoom) => {
  const offsetX = 8;
  const offsetY = 4;
  it.each(styles)('%s: the ink of the bar row matches the pattern', (style) => {
    const node: TextNode = {
      ...withDecoration(plain('nnnn', 200, 80), 'underline', style),
      transform: [1, 0, 0, 1, offsetX, offsetY],
      fills: [{ type: 'solid', color: '#000000' }],
    };
    const { bar } = reference({
      ...node,
      style: { ...node.style, decorationStyle: undefined },
    });
    const width = bar.maxX - bar.minX;
    const raster = createRaster(
      Math.ceil((offsetX + 200) * zoom),
      (80 + 2 * offsetY) * zoom,
    );
    raster.data.fill(255);
    paintScene(raster, [{ root: frame([node], 220, 90) }], measure, {
      scaleX: zoom,
      scaleY: zoom,
      clip: { x: 0, y: 0, width: raster.width, height: raster.height },
      fonts: book,
    });
    const row = Math.floor((offsetY + (bar.minY + bar.maxY) / 2) * zoom);
    const runs = rowRuns(raster, row);
    const expected = expectedRanges(style, offsetX + bar.minX, width, SIZE);
    expect(runs).toHaveLength(expected.length);
    runs.forEach(([a, b], i) => {
      expect(Math.abs(a - (expected[i]?.[0] ?? NaN) * zoom)).toBeLessThanOrEqual(1);
      expect(Math.abs(b - (expected[i]?.[1] ?? NaN) * zoom)).toBeLessThanOrEqual(1);
    });
  });
});
