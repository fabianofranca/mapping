import Konva from 'konva/lib/Core';
import type { Context } from 'konva/lib/Context';
import { beforeAll, describe, expect, it } from 'vitest';
import type { IconSet } from '../../../src/model/components/icons';
import type { LayerMarkerEntry, Placement } from '../../../src/model';
import type { LayerMarkerFrame } from '../../../src/canvas/layerMarkers';
import { LayerMarkerRenderer } from '../../../src/canvas/renderers/layerMarkers';
import { canvasProject, editorFor, frameOf, installFakeCanvas, TOKENS } from '../harness';

// The layer marker pill renderer (stage #5127, LM5, decision 31).

const SET: IconSet = {
  viewBox: [24, 24],
  icons: {
    bolt: { paths: [{ d: 'M0 0h24v24H0z' }, { d: 'M2 2h4', stroke: true, width: 2 }] },
  },
};
const entry = (layerId: string, count: number): LayerMarkerEntry => ({
  layerId,
  icon: { pack: 'brand', name: 'bolt' },
  count,
  annotationIds: [],
});
const SIZE = { width: 2400, height: 1800 };
const PLACEMENTS = new Map<string, Placement>([
  ['I1', { x: 0, y: 0, scale: 1 }],
  ['I2', { x: 1100, y: 0, scale: 1 }],
]);

function markers(...byMarking: [string, LayerMarkerEntry[]][]): LayerMarkerFrame {
  return {
    byMarking: new Map(byMarking),
    layers: new Map([
      ['EV', { name: 'Events', color: '#ff0000' }],
      ['B', { name: 'B', color: '#00ff00' }],
    ]),
    sets: new Map([['pack:brand', SET]]),
  };
}

type Call = readonly [string, ...unknown[]];

/** A Konva context stand-in that records the calls and the attributes set on it. */
function recorder(): { ctx: Context; calls: Call[] } {
  const calls: Call[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_t, name: string) =>
        (...args: unknown[]) => {
          calls.push([name, ...args]);
        },
    },
  ) as unknown as Context;
  return { ctx, calls };
}

const named = (calls: Call[], name: string) => calls.filter((c) => c[0] === name);
const attrs = (calls: Call[], key: string) =>
  named(calls, 'setAttr')
    .filter((c) => c[1] === key)
    .map((c) => c[2]);

describe('LayerMarkerRenderer', () => {
  beforeAll(() => installFakeCanvas());

  function draw(frame: LayerMarkerFrame | null, renderer?: LayerMarkerRenderer) {
    const group = new Konva.Group();
    const r = renderer ?? new LayerMarkerRenderer(group);
    const editor = editorFor(canvasProject());
    r.render({ ...frameOf(editor, { size: SIZE }), layerMarkers: frame }, PLACEMENTS);
    return r;
  }

  function paint(r: LayerMarkerRenderer): Call[] {
    const { ctx, calls } = recorder();
    r.paint(ctx);
    return calls;
  }

  it('draws a white pill with the halo, the icon in the layer color and the count as text', () => {
    const calls = paint(draw(markers(['M1', [entry('EV', 3)]])));
    expect(attrs(calls, 'fillStyle')).toContain(TOKENS.marker.fill);
    expect(attrs(calls, 'strokeStyle')).toContain(TOKENS.marker.halo);
    expect(named(calls, 'fillText')).toEqual([
      ['fillText', '3', expect.any(Number), TOKENS.marker.height / 2],
    ]);
    expect(attrs(calls, 'fillStyle')).toContain(TOKENS.marker.text);
  });

  it('builds the glyph paths in the layer color, once per icon and color', () => {
    const r = draw(markers(['M1', [entry('EV', 1)]], ['M2', [entry('EV', 2)]]));
    paint(r);
    const glyphs = (r as unknown as { glyphs: Map<string, { paths: Konva.Shape[] }> })
      .glyphs;
    expect(glyphs.size).toBe(1);
    const [glyph] = [...glyphs.values()];
    expect(glyph!.paths).toHaveLength(2);
    for (const path of glyph!.paths) {
      expect(path.fill()).toBe('#ff0000');
      expect(path.stroke()).toBe('#ff0000');
    }
  });

  it('shows "+N" after three layers', () => {
    const many = ['EV', 'B', 'EV', 'B'].map((id) => entry(id, 1));
    const calls = paint(draw(markers(['M1', many])));
    expect(named(calls, 'fillText').map((c) => c[1])).toContain('+1');
  });

  it('keeps one shape, drops the pills that left and draws nothing without markers', () => {
    const group = new Konva.Group();
    const r = new LayerMarkerRenderer(group);
    draw(markers(['M1', [entry('EV', 1)]], ['M2', [entry('EV', 1)]]), r);
    expect(r.size).toBe(2);
    expect(group.getChildren()).toHaveLength(1);
    draw(markers(['M1', [entry('EV', 2)]]), r);
    expect(r.size).toBe(1);
    draw(null, r);
    expect(r.size).toBe(0);
    expect(paint(r)).toHaveLength(0);
    expect(group.getChildren()).toHaveLength(1);
  });

  it('keeps the screen size at the inverse scale of the zoom', () => {
    const group = new Konva.Group();
    const r = new LayerMarkerRenderer(group);
    const editor = editorFor(canvasProject());
    r.render(
      {
        ...frameOf(editor, { size: SIZE, viewport: { x: 0, y: 0, scale: 2 } }),
        layerMarkers: markers(['M1', [entry('EV', 1)]]),
      },
      PLACEMENTS,
    );
    expect(named(paint(r), 'scale')[0]).toEqual(['scale', 0.5, 0.5]);
  });
});
