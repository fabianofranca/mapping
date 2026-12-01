// FB2 (#3131): `blendMode` in the MCP PNG. A node blends with what the drawings of the same `paintScene`
// call painted under it (never with the container's image or background color the raster holds), each shape
// of its subtree on its own with the mode of its nearest node that is not `normal`.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { approximateMeasurer } from '../../src/model';
import type { BlendMode } from '../../src/model/components/componentFormat';
import {
  baseNode,
  type FrameNode,
  type Paint,
  type SceneNode,
  type Shadow,
} from '../../src/model/components/scene';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { paintScene } from '../../mcp/image/sceneRaster';

const solid = (color: string): Paint => ({ type: 'solid', color });
const A = '#c86432'; // (200, 100, 50)
const B = '#64c896'; // (100, 200, 150)
const A_RGB = [200, 100, 50, 255];
const B_RGB = [100, 200, 150, 255];
const WHITE = [255, 255, 255, 255];

function canvas(width: number, height: number, rgba: readonly number[] = WHITE): Raster {
  const raster = createRaster(width, height);
  for (let i = 0; i < raster.data.length; i += 4) raster.data.set(rgba, i);
  return raster;
}

const pixel = (r: Raster, x: number, y: number): number[] => {
  const i = (y * r.width + x) * 4;
  return [...r.data.subarray(i, i + 4)];
};

const near = (got: number[], want: readonly number[], tolerance = 1): void => {
  for (let c = 0; c < 4; c++) {
    expect(
      Math.abs(got[c]! - want[c]!),
      `channel ${c} of ${got} vs ${want}`,
    ).toBeLessThanOrEqual(tolerance);
  }
};

function paint(raster: Raster, ...roots: SceneNode[]): void {
  paintScene(
    raster,
    roots.map((root) => ({ root })),
    approximateMeasurer,
    {
      clip: { x: 0, y: 0, width: raster.width, height: raster.height },
      scaleX: 1,
      scaleY: 1,
    },
  );
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function rect(
  box: Box,
  fill: string | undefined,
  extra: Partial<SceneNode> & { blendMode?: BlendMode } = {},
): SceneNode {
  return {
    ...baseNode({
      id: 'r',
      name: 'r',
      width: box.width,
      height: box.height,
      transform: [1, 0, 0, 1, box.x, box.y],
      fills: fill === undefined ? [] : [solid(fill)],
    }),
    type: 'rect',
    cornerRadius: 0,
    ...extra,
  } as SceneNode;
}

function frame(
  box: Box,
  fill: string | undefined,
  children: SceneNode[],
  extra: Partial<FrameNode> = {},
): FrameNode {
  return {
    ...baseNode({
      id: 'f',
      name: 'f',
      width: box.width,
      height: box.height,
      transform: [1, 0, 0, 1, box.x, box.y],
      fills: fill === undefined ? [] : [solid(fill)],
    }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    children,
    ...extra,
  };
}

const FRAME: Box = { x: 10, y: 10, width: 60, height: 40 };
const INNER: Box = { x: 10, y: 10, width: 20, height: 20 };

describe('blendMode over the drawing of the same call', () => {
  it('a multiply rect over a frame fill gives the multiplied color', () => {
    const raster = canvas(80, 60);
    paint(raster, frame(FRAME, A, [rect(INNER, B, { blendMode: 'multiply' })]));
    near(pixel(raster, 25, 25), [78, 78, 29, 255]);
    // The frame fill outside the rect stays, and so does the white outside the frame.
    expect(pixel(raster, 60, 45)).toEqual(A_RGB);
    expect(pixel(raster, 5, 5)).toEqual(WHITE);
  });

  it('the same rect alone, over the container image or background color, gives its own color', () => {
    const raster = canvas(80, 60, A_RGB);
    paint(
      raster,
      rect({ x: 10, y: 10, width: 30, height: 30 }, B, { blendMode: 'multiply' }),
    );
    expect(pixel(raster, 20, 20)).toEqual(B_RGB);
    expect(pixel(raster, 60, 50)).toEqual(A_RGB);
  });

  it('an alone rect over a white raster keeps its color for every mode', () => {
    const modes: BlendMode[] = [
      'multiply',
      'screen',
      'overlay',
      'darken',
      'lighten',
      'color-dodge',
      'color-burn',
      'hard-light',
      'soft-light',
      'difference',
      'exclusion',
      'hue',
      'saturation',
      'color',
      'luminosity',
    ];
    for (const blendMode of modes) {
      const raster = canvas(40, 40);
      paint(raster, rect({ x: 5, y: 5, width: 20, height: 20 }, B, { blendMode }));
      expect(pixel(raster, 15, 15), blendMode).toEqual(B_RGB);
    }
  });

  it('a node of a later drawing blends over what an earlier drawing painted', () => {
    // The raster (the container's image) is gray; the first drawing covers only the left half.
    const raster = canvas(80, 40, [128, 128, 128, 255]);
    const first = rect({ x: 0, y: 0, width: 40, height: 40 }, A);
    const overlay = rect({ x: 0, y: 10, width: 80, height: 20 }, B, {
      blendMode: 'multiply',
    });
    paint(raster, first, overlay);
    near(pixel(raster, 20, 20), [78, 78, 29, 255]); // over the first drawing
    expect(pixel(raster, 60, 20)).toEqual(B_RGB); // over the image only: its own color
  });

  it('a drawing with no blend gives the same bytes as painting the drawings one call at a time', () => {
    const one = frame(FRAME, A, [rect(INNER, B)]);
    const two = rect({ x: 40, y: 30, width: 30, height: 25 }, '#00000080');
    const together = canvas(80, 60);
    paint(together, one, two);
    const apart = canvas(80, 60);
    paint(apart, one);
    paint(apart, two);
    expect(together.data).toEqual(apart.data);
  });

  it('a normal mode is the same as none', () => {
    const plain = canvas(80, 60);
    paint(plain, frame(FRAME, A, [rect(INNER, B)]));
    const normal = canvas(80, 60);
    paint(normal, frame(FRAME, A, [rect(INNER, B, { blendMode: 'normal' })]));
    expect(normal.data).toEqual(plain.data);
  });
});

describe('the reach of the mode in the subtree', () => {
  it('an inner normal node inherits the outer mode', () => {
    const raster = canvas(80, 60);
    // The frame multiplies (over the empty layer: its fill is plain A), and its child inherits it.
    paint(raster, frame(FRAME, A, [rect(INNER, B)], { blendMode: 'multiply' }));
    near(pixel(raster, 25, 25), [78, 78, 29, 255]);
    expect(pixel(raster, 60, 45)).toEqual(A_RGB);
  });

  it('an inner non-normal mode replaces the outer one for its subtree', () => {
    const raster = canvas(80, 60);
    paint(
      raster,
      frame(FRAME, A, [rect(INNER, B, { blendMode: 'screen' })], {
        blendMode: 'multiply',
      }),
    );
    near(pixel(raster, 25, 25), [222, 222, 171, 255]);
  });

  it('a frame with children blends each child over the frame fill, not as one group', () => {
    const raster = canvas(80, 60);
    paint(
      raster,
      frame(FRAME, A, [
        rect(INNER, B, { blendMode: 'multiply' }),
        rect({ x: 40, y: 20, width: 10, height: 10 }, B),
      ]),
    );
    near(pixel(raster, 25, 25), [78, 78, 29, 255]);
    expect(pixel(raster, 55, 35)).toEqual(B_RGB); // the sibling without a mode paints plainly
  });

  it('the node opacity is the source alpha of the formula', () => {
    const raster = canvas(80, 60);
    paint(
      raster,
      frame(FRAME, A, [rect(INNER, B, { blendMode: 'multiply', opacity: 0.5 })]),
    );
    // 0.5 · multiply + 0.5 · backdrop
    near(pixel(raster, 25, 25), [139, 89, 40, 255]);
  });
});

describe('the paints and effects of a blended node', () => {
  const backdrop = (child: SceneNode): Raster => {
    const raster = canvas(80, 60);
    paint(raster, frame(FRAME, A, [child]));
    return raster;
  };

  it('a gradient fill blends per pixel', () => {
    const gradient: Paint = {
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 20, y: 0 },
      stops: [
        { offset: 0, color: B },
        { offset: 1, color: B },
      ],
    };
    const raster = backdrop(
      rect(INNER, undefined, { fills: [gradient], blendMode: 'multiply' } as never),
    );
    near(pixel(raster, 25, 25), [78, 78, 29, 255]);
  });

  it('a stroke blends', () => {
    const raster = backdrop(
      rect({ x: 10, y: 10, width: 30, height: 20 }, undefined, {
        blendMode: 'multiply',
        stroke: { paints: [solid(B)], width: 4, align: 'inside' },
      } as never),
    );
    near(pixel(raster, 11 + 10, 10 + 11), [78, 78, 29, 255]);
    expect(pixel(raster, 30, 30)).toEqual(A_RGB); // the hollow inside shows the frame fill
  });

  it('an outer shadow blends', () => {
    const shadow: Shadow = { color: B, offset: { x: 12, y: 0 }, blur: 0 };
    const raster = backdrop(
      rect({ x: 10, y: 10, width: 20, height: 20 }, undefined, {
        blendMode: 'multiply',
        effects: [shadow],
      } as never),
    );
    // The shadow sits 12 px to the right of the (empty) rect, over the frame fill.
    near(pixel(raster, 10 + 10 + 12 + 8, 10 + 10), [78, 78, 29, 255]);
  });

  it('an inner shadow blends', () => {
    const inner: Shadow = {
      color: B,
      offset: { x: 0, y: 0 },
      blur: 0,
      spread: 0,
      inner: true,
    };
    const raster = backdrop(
      rect({ x: 10, y: 10, width: 30, height: 30 }, '#ffffff00', {
        blendMode: 'multiply',
        effects: [{ ...inner, offset: { x: 10, y: 0 } }],
      } as never),
    );
    // The inner shadow shows on the left strip of the rect (the shape shifted 10 px to the right).
    near(pixel(raster, 10 + 10 + 3, 10 + 10 + 15), [78, 78, 29, 255]);
  });

  it('text (the bars of the simplified drawing) blends', () => {
    const text: SceneNode = {
      ...baseNode({
        id: 't',
        name: 't',
        width: 50,
        height: 20,
        transform: [1, 0, 0, 1, 10, 10],
        fills: [solid(B)],
      }),
      type: 'text',
      text: 'XXXXXXXXXX',
      style: {
        fontFamily: 'Roboto',
        fontSize: 10,
        fontWeight: 400,
        italic: false,
        lineHeight: 20,
        align: 'left',
        verticalAlign: 'top',
      },
      blendMode: 'multiply',
    };
    const raster = backdrop(text);
    // The bar of the first line: 0.55 × 10 × 10 = 55 px wide, centered in the 20 px line, so inside it.
    near(pixel(raster, 10 + 10 + 20, 10 + 10 + 10), [78, 78, 29, 255]);
  });

  it('a clipped frame (a layer composed by a mask) keeps the mode of the shapes it holds', () => {
    const raster = canvas(80, 60);
    const clipped = frame(
      { x: 10, y: 10, width: 40, height: 30 },
      undefined,
      [rect({ x: 0, y: 0, width: 30, height: 30 }, B, { blendMode: 'multiply' })],
      { clip: true, cornerRadius: 8 },
    );
    paint(raster, frame(FRAME, A, [clipped]));
    near(pixel(raster, 10 + 10 + 15, 10 + 10 + 15), [78, 78, 29, 255]);
    // Outside the clip (the frame is 40 wide, the rect 30: nothing beyond) the frame fill stays.
    expect(pixel(raster, 10 + 10 + 38, 10 + 10 + 15)).toEqual(A_RGB);
  });

  it('backdropBlur stays a plain copy, and the fill blends over it', () => {
    const raster = canvas(80, 60);
    paint(
      raster,
      frame(FRAME, A, [
        rect({ x: 10, y: 10, width: 20, height: 20 }, B, {
          blendMode: 'multiply',
          backdropBlur: 2,
        } as never),
      ]),
    );
    // Deep inside a flat backdrop the blur changes nothing: the fill multiplies over it.
    near(pixel(raster, 10 + 10 + 10, 10 + 10 + 10), [78, 78, 29, 255]);
  });
});

describe('the layer of the call', () => {
  it('a view smaller than the raster paints the same pixels as the whole raster', () => {
    const scene = frame(FRAME, A, [rect(INNER, B, { blendMode: 'multiply' })]);
    const whole = canvas(80, 60, [128, 128, 128, 255]);
    paint(whole, scene);
    const part = canvas(80, 60, [128, 128, 128, 255]);
    paintScene(part, [{ root: scene }], approximateMeasurer, {
      clip: { x: 18, y: 14, width: 30, height: 22 },
      scaleX: 1,
      scaleY: 1,
    });
    for (let y = 14; y < 36; y++) {
      for (let x = 18; x < 48; x++) expect(pixel(part, x, y)).toEqual(pixel(whole, x, y));
    }
    // Outside the region the raster is untouched.
    expect(pixel(part, 12, 12)).toEqual([128, 128, 128, 255]);
  });

  it('a translucent raster pixel takes the normal paint over it', () => {
    const raster = createRaster(40, 40); // fully transparent
    paint(
      raster,
      rect({ x: 5, y: 5, width: 20, height: 20 }, B, { blendMode: 'multiply' }),
    );
    expect(pixel(raster, 15, 15)).toEqual(B_RGB);
    expect(pixel(raster, 35, 35)).toEqual([0, 0, 0, 0]);
  });

  it('keeps the same bytes as the painter had before the blend, for a rich scene with no mode', () => {
    const gradient: Paint = {
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 40, y: 0 },
      stops: [
        { offset: 0, color: '#ff0000' },
        { offset: 1, color: '#0000ff' },
      ],
    };
    const text: SceneNode = {
      ...baseNode({
        id: 't',
        name: 't',
        width: 50,
        height: 20,
        transform: [1, 0, 0, 1, 6, 30],
        fills: [solid('#112233')],
      }),
      type: 'text',
      text: 'Submit today',
      style: {
        fontFamily: 'Roboto',
        fontSize: 10,
        fontWeight: 400,
        italic: false,
        lineHeight: 20,
        align: 'left',
        verticalAlign: 'top',
      },
    };
    const card = frame(
      { x: 10, y: 10, width: 90, height: 60 },
      A,
      [
        rect({ x: 4, y: 4, width: 40, height: 20 }, undefined, {
          fills: [gradient],
          effects: [
            { color: '#00000080', offset: { x: 2, y: 3 }, blur: 6 },
            { color: '#ffffff80', offset: { x: 1, y: 1 }, blur: 3, inner: true },
          ],
          stroke: { paints: [solid('#00ff00')], width: 2, align: 'center', dash: [4, 2] },
        } as never),
        text,
      ],
      {
        clip: true,
        cornerRadius: 10,
        effects: [{ color: '#00000066', offset: { x: 0, y: 4 }, blur: 8 }],
      },
    );
    const raster = canvas(120, 90, [220, 220, 230, 255]);
    paint(raster, card);
    const hash = createHash('sha1').update(raster.data).digest('hex');
    expect(hash).toBe('8c494844c5aa5b6709f4c443664d441728333ae8');
  });
});
