import Konva from 'konva/lib/Core';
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

describe('LayerMarkerRenderer', () => {
  beforeAll(() => installFakeCanvas());

  function draw(frame: LayerMarkerFrame | null, renderer?: LayerMarkerRenderer) {
    const group = new Konva.Group();
    const r = renderer ?? new LayerMarkerRenderer(group);
    const editor = editorFor(canvasProject());
    r.render({ ...frameOf(editor, { size: SIZE }), layerMarkers: frame }, PLACEMENTS);
    return r;
  }

  it('draws a white pill with the halo, the icon in the layer color and the count as text', () => {
    const r = draw(markers(['M1', [entry('EV', 3)]]));
    const node = r.node('M1')!;
    expect(node.box.fill()).toBe(TOKENS.marker.fill);
    expect(node.box.stroke()).toBe(TOKENS.marker.halo);
    const slot = node.slots[0]!;
    expect(slot.group.visible()).toBe(true);
    const paths = slot.glyph.getChildren() as Konva.Shape[];
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      expect(path.fill()).toBe('#ff0000');
      expect(path.stroke()).toBe('#ff0000');
    }
    expect(slot.count.visible()).toBe(true);
    expect(slot.count.text()).toBe('3');
    expect(slot.count.fill()).toBe(TOKENS.marker.text);
  });

  it('shows "+N" after three layers', () => {
    const many = ['EV', 'B', 'EV', 'B'].map((id) => entry(id, 1));
    const r = draw(markers(['M1', many]));
    const node = r.node('M1')!;
    expect(node.slots).toHaveLength(3);
    expect(node.slots.every((s) => s.group.visible())).toBe(true);
    expect(node.more?.visible()).toBe(true);
    expect(node.more?.text()).toBe('+1');
  });

  it('pools the nodes and destroys the leftovers', () => {
    const group = new Konva.Group();
    const r = new LayerMarkerRenderer(group);
    draw(markers(['M1', [entry('EV', 1)]], ['M2', [entry('EV', 1)]]), r);
    const first = r.node('M1');
    expect(r.size).toBe(2);
    draw(markers(['M1', [entry('EV', 2)]]), r);
    expect(r.node('M1')).toBe(first);
    expect(r.size).toBe(1);
    expect(r.node('M2')).toBeUndefined();
    draw(null, r);
    expect(r.size).toBe(0);
    expect(group.getChildren()).toHaveLength(0);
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
    expect(r.node('M1')!.group.scaleX()).toBeCloseTo(0.5);
  });
});
