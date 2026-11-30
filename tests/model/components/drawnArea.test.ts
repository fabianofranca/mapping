// CP5 (decision 14): the area a scene draws is its box grown by outer shadows, the outside part of
// strokes and unclipped children; the area is rounded outward to whole units.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FieldValues } from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import { validateLibrary } from '../../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../../src/model/spec';
import { MAX_DRAWN_SIDE, drawnArea } from '../../../src/model/components/drawnArea';
import {
  type FrameNode,
  type SceneNode,
  type Shadow,
  type Stroke,
  baseNode,
  translate,
} from '../../../src/model/components/scene';

function frame(
  width: number,
  height: number,
  extra: Partial<FrameNode> = {},
  children: readonly SceneNode[] = [],
): FrameNode {
  return {
    ...baseNode({ id: 'f', name: 'f', width, height }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    children,
    ...extra,
  };
}

function rect(
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<SceneNode> = {},
): SceneNode {
  return {
    ...baseNode({ id: 'r', name: 'r', width, height, transform: translate(x, y) }),
    type: 'rect',
    cornerRadius: 0,
    ...extra,
  } as SceneNode;
}

const shadow = (extra: Partial<Shadow>): Shadow => ({
  color: '#000000',
  offset: { x: 0, y: 0 },
  blur: 0,
  ...extra,
});

const stroke = (extra: Partial<Stroke>): Stroke => ({
  paints: [{ type: 'solid', color: '#000000' }],
  width: 2,
  align: 'inside',
  ...extra,
});

describe('drawnArea (decision 14)', () => {
  it('a box with no effects gives the box', () => {
    expect(drawnArea(frame(120, 48))).toEqual({ x: 0, y: 0, width: 120, height: 48 });
  });

  it('an outer shadow grows each side by its reach: blur + spread, moved by the offset', () => {
    const root = frame(100, 40, {
      effects: [shadow({ blur: 6, spread: 2, offset: { x: 3, y: 4 } })],
    });
    // reach 8: left 8 - 3, right 8 + 3, top 8 - 4, bottom 8 + 4
    expect(drawnArea(root)).toEqual({
      x: -5,
      y: -4,
      width: 100 + 5 + 11,
      height: 40 + 4 + 12,
    });
  });

  it('an inner shadow does not grow the area', () => {
    const root = frame(100, 40, { effects: [shadow({ blur: 9, inner: true })] });
    expect(drawnArea(root)).toEqual({ x: 0, y: 0, width: 100, height: 40 });
  });

  it('the shadow that goes furthest wins on each side', () => {
    const root = frame(10, 10, {
      effects: [shadow({ blur: 2 }), shadow({ blur: 5, offset: { x: 0, y: 3 } })],
    });
    expect(drawnArea(root)).toEqual({ x: -5, y: -2, width: 20, height: 20 });
  });

  it('an outside stroke grows by its width, a center one by half, an inside one does not', () => {
    const at = (s: Partial<Stroke>) =>
      drawnArea(frame(50, 20, { stroke: stroke({ width: 4, ...s }) }));
    expect(at({ align: 'outside' })).toEqual({ x: -4, y: -4, width: 58, height: 28 });
    expect(at({ align: 'center' })).toEqual({ x: -2, y: -2, width: 54, height: 24 });
    expect(at({ align: 'inside' })).toEqual({ x: 0, y: 0, width: 50, height: 20 });
  });

  it('the stroke offset adds to the reach', () => {
    const root = frame(50, 20, {
      stroke: stroke({ width: 4, align: 'outside', offset: 3 }),
    });
    expect(drawnArea(root)).toEqual({ x: -7, y: -7, width: 64, height: 34 });
  });

  it('an unclipped child past the box counts (the badge of a button)', () => {
    const root = frame(100, 40, {}, [rect(88, -8, 24, 24)]);
    expect(drawnArea(root)).toEqual({ x: 0, y: -8, width: 112, height: 48 });
  });

  it('the child also counts by its own shadow and stroke', () => {
    const root = frame(100, 40, {}, [
      rect(90, 10, 10, 10, { effects: [shadow({ blur: 4 })] }),
      rect(0, 30, 10, 10, { stroke: stroke({ width: 6, align: 'outside' }) }),
    ]);
    expect(drawnArea(root)).toEqual({ x: -6, y: 0, width: 100 + 6 + 4, height: 46 });
  });

  it('a nested unclipped frame passes its children up, with its offset', () => {
    const inner = frame(20, 20, { transform: translate(80, 0) }, [rect(15, -5, 30, 10)]);
    expect(drawnArea(frame(100, 40, {}, [inner]))).toEqual({
      x: 0,
      y: -5,
      width: 125,
      height: 45,
    });
  });

  it('a clip frame counts its box, not its children', () => {
    const clipped = frame(20, 20, { clip: true, transform: translate(0, 0) }, [
      rect(0, 0, 80, 80),
    ]);
    expect(drawnArea(frame(100, 40, {}, [clipped]))).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 40,
    });
  });

  it('a clip frame counts its clipBox (the shadow it lets out)', () => {
    const clipped = frame(20, 20, {
      clip: true,
      clipBox: { x: -4, y: -4, width: 28, height: 32 },
      transform: translate(10, 20),
    });
    // the clipBox covers y 16 to 48 of the root: 8 past the bottom
    expect(drawnArea(frame(100, 40, {}, [clipped]))).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 48,
    });
    const left = frame(20, 20, {
      clip: true,
      clipBox: { x: -4, y: -4, width: 28, height: 32 },
      transform: translate(2, 2),
    });
    expect(drawnArea(frame(100, 40, {}, [left]))).toEqual({
      x: -2,
      y: -2,
      width: 102,
      height: 42,
    });
  });

  it('an invisible node does not count, nor what is inside it', () => {
    const hidden = rect(-50, -50, 300, 300, {
      visible: false,
      effects: [shadow({ blur: 30 })],
    });
    expect(drawnArea(frame(100, 40, {}, [hidden]))).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 40,
    });
  });

  it('a rotated child counts by the box of its rotated rectangle', () => {
    const turned = rect(0, 0, 40, 10, { rotation: 90 });
    // 40 × 10 turned 90° around (20, 5): x from 15 to 25, y from -15 to 25
    expect(drawnArea(frame(100, 40, {}, [turned]))).toEqual({
      x: 0,
      y: -15,
      width: 100,
      height: 55,
    });
  });

  it('a rotated child keeps its shadow on every side: the shadow offset does not turn with it', () => {
    const turned = rect(0, 0, 40, 10, {
      rotation: 90,
      effects: [shadow({ offset: { x: 20, y: 0 }, blur: 4 })],
    });
    // Konva paints the shadow to the right whatever the rotation: the area keeps the largest
    // reach (24) on all four sides of the rotated rectangle (x 15 to 25, y -15 to 25).
    const area = drawnArea(frame(100, 40, {}, [turned]));
    expect(area.x + area.width).toBeGreaterThanOrEqual(25 + 24);
    expect(area.y).toBeLessThanOrEqual(-15 - 24);
    expect(area.y + area.height).toBeGreaterThanOrEqual(25 + 24);
  });

  it('a child with scale 0 is drawn by its plain transform, as the renderer does', () => {
    const flat = rect(0, 0, 100, 100, { scale: 0 });
    expect(drawnArea(frame(50, 50, {}, [flat]))).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
  });

  it('an area past the cap falls back to the root box (a popover placed far away)', () => {
    const far = rect(20000, 0, 10, 10);
    expect(drawnArea(frame(50, 40, {}, [far]))).toEqual({
      x: 0,
      y: 0,
      width: 50,
      height: 40,
    });
    const near = rect(MAX_DRAWN_SIDE - 20, 0, 10, 10);
    expect(drawnArea(frame(50, 40, {}, [near])).width).toBe(MAX_DRAWN_SIDE - 10);
  });

  it('the area is rounded outward to whole units', () => {
    const root = frame(10.4, 10.4, {
      effects: [shadow({ blur: 1.2 })],
    });
    // x: -1.2 → -2, right 11.6 → 12
    expect(drawnArea(root)).toEqual({ x: -2, y: -2, width: 14, height: 14 });
  });
});

// The `catalog-preview` fixture: the library behind the e2e test, with the "Badged button" of the
// original report and a card with an outer shadow.
describe('the catalog-preview fixture', () => {
  const DIR = 'tests/fixtures/catalog-preview';
  const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
  const files = [
    { path: 'catalog-preview.spec.json', text: read('catalog-preview.spec.json') },
    ...readdirSync(join(DIR, 'components')).map((name) => ({
      path: `components/${name}`,
      text: read(`components/${name}`),
    })),
  ];

  function draw(name: string, values: FieldValues = {}): FrameNode {
    const parsed = parseComponent(JSON.parse(read(`components/${name}.json`)));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const { width, height } = parsed.component.size;
    const out = instantiate(
      parsed.component,
      values,
      { x: 0, y: 0, width, height },
      { measure: approximateMeasurer },
    );
    return out.root as FrameNode;
  }

  it('validates with no error and no warning, two types', () => {
    const report = validateLibrary({ files });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.summary.types).toBe(2);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(read('catalog-preview.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
  });

  it('the badge hangs past the box and the area covers it whole (48 high at least)', () => {
    const area = drawnArea(draw('badged-button', { label: 'Inbox', count: '3' }));
    expect(area.y).toBeLessThanOrEqual(-12);
    expect(area.x + area.width).toBeGreaterThanOrEqual(160 + 12);
    expect(area.height).toBeGreaterThan(48);
  });

  it('without a count the badge is gone and the area is the box', () => {
    expect(drawnArea(draw('badged-button', { label: 'Inbox', count: '' }))).toEqual({
      x: 0,
      y: 0,
      width: 160,
      height: 48,
    });
  });

  it('the shadow of the card grows the area on every side', () => {
    const area = drawnArea(draw('shadow-card'));
    // blur 16 + spread 2 = 18, moved 6 down
    expect(area).toEqual({ x: -18, y: -12, width: 200 + 36, height: 96 + 12 + 24 });
  });
});
