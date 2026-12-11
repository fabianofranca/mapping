// The viewer's `arrows` input (stage #4306, MV3): arrows between instances, drawn with the library type's look in a
// layer between the drawings and the overlay. Image only: `instanceAt` ignores them and `toDataURL` includes them.
import Konva from 'konva';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { installFakeCanvas } from '../canvas/harness';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { loadLibrary } from '../../src/model/components/library';
import type { Screen } from '../../src/model/components/screen';
import { type Viewer, type ViewerArrow, createViewer } from '../../viewer';

beforeAll(() => installFakeCanvas());

const BOX = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'box',
  name: 'Box',
  size: { width: 80, height: 40 },
  preview: {},
  template: { type: 'frame', fill: '#E8DEF8', children: [] },
};

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 40,
  id: 'arrows-demo',
  name: 'Arrows demo',
  version: 1,
  tokens: {
    modes: ['light', 'dark'],
    values: { accent: { light: '#7F52FF', dark: '#A98BFF' } },
  },
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        { id: 'box', name: 'Box', component: 'components/box.json', fields: [] },
        {
          id: 'rel',
          name: 'Relation',
          appliesTo: ['arrow'],
          fields: [
            {
              key: 'kind',
              label: 'Kind',
              type: 'enum',
              options: ['composition', 'dependency'],
              default: 'dependency',
            },
          ],
          arrows: {
            end: 'open-arrow',
            color: { $token: 'accent' },
            variants: {
              field: 'kind',
              cases: {
                composition: { start: 'diamond' },
                dependency: { line: 'dashed' },
              },
            },
          },
        },
        { id: 'plain', name: 'Plain', appliesTo: ['arrow'], fields: [] },
      ],
    },
  ],
};

const library = loadLibrary([
  { path: 'arrows-demo.spec.json', text: JSON.stringify(SPEC) },
  { path: 'components/box.json', text: JSON.stringify(BOX) },
]);

const SCREEN: Screen = {
  id: 's',
  name: 'S',
  width: 400,
  height: 200,
  background: '#FFFFFF',
  instances: [
    { id: 'a', typeId: 'box', box: { x: 20, y: 80, width: 80, height: 40 }, values: {} },
    { id: 'b', typeId: 'box', box: { x: 300, y: 80, width: 80, height: 40 }, values: {} },
  ],
};

const mounted: Viewer[] = [];
afterEach(() => {
  for (const viewer of mounted.splice(0)) viewer.dispose();
  document.body.replaceChildren();
});

function mount(
  options: {
    arrows?: readonly ViewerArrow[];
    drawingMode?: string;
    screen?: Screen;
  } = {},
): { viewer: Viewer; stage: Konva.Stage } {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true });
  document.body.appendChild(el);
  const viewer = createViewer(el, {
    measure: approximateMeasurer,
    library,
    screen: options.screen ?? SCREEN,
    ...(options.arrows ? { arrows: options.arrows } : {}),
    ...(options.drawingMode ? { drawingMode: options.drawingMode } : {}),
  });
  mounted.push(viewer);
  const stage = Konva.stages.find((s) => s.container() === el);
  if (!stage) throw new Error('stage not found');
  return { viewer, stage };
}

/** The arrows layer: the one between the content and the overlay. */
const arrowLayer = (stage: Konva.Stage): Konva.Layer => {
  const layer = stage.getLayers()[2];
  if (!layer) throw new Error('no arrows layer');
  return layer;
};

const shapesOf = (stage: Konva.Stage): Konva.Shape[] =>
  arrowLayer(stage).find<Konva.Shape>('Path, Rect, Text, Circle, Line');

const strokes = (stage: Konva.Stage): unknown[] => shapesOf(stage).map((s) => s.stroke());

describe('createViewer: arrows', () => {
  it('draws no arrow layer content without arrows', () => {
    const { stage } = mount();
    expect(stage.getLayers()).toHaveLength(4);
    expect(shapesOf(stage)).toHaveLength(0);
  });

  it('draws an arrow between two instances, with the canvas stroke color, and a label chip for its name', () => {
    const plain = mount({ arrows: [{ from: 'a', to: 'b' }] });
    const plainShapes = shapesOf(plain.stage);
    expect(plainShapes.length).toBeGreaterThan(0);
    expect(strokes(plain.stage)).toContain('#0f766e');
    expect(arrowLayer(plain.stage).listening()).toBe(false);

    const named = mount({ arrows: [{ from: 'a', to: 'b', name: 'uses' }] });
    expect(shapesOf(named.stage).length).toBeGreaterThan(plainShapes.length);
    expect(
      arrowLayer(named.stage)
        .find<Konva.Text>('Text')
        .map((t) => t.text()),
    ).toEqual(['uses']);
  });

  it('keeps the on-screen sizes: the group takes the stage scale back', () => {
    const { viewer, stage } = mount({ arrows: [{ from: 'a', to: 'b' }] });
    const group = arrowLayer(stage).getChildren()[0] as Konva.Group;
    expect(group.scaleX()).toBeCloseTo(1 / viewer.scale());
  });

  it('update({ arrows }) redraws by identity: the same list keeps the group, a new one replaces it', () => {
    const arrows: ViewerArrow[] = [{ from: 'a', to: 'b' }];
    const { viewer, stage } = mount({ arrows });
    const first = arrowLayer(stage).getChildren()[0];
    viewer.update({ arrows });
    expect(arrowLayer(stage).getChildren()[0]).toBe(first);
    viewer.update({ arrows: [{ from: 'a', to: 'b' }] });
    expect(arrowLayer(stage).getChildren()[0]).not.toBe(first);
    viewer.update({ arrows: [] });
    expect(arrowLayer(stage).getChildren()).toHaveLength(0);
    viewer.update({ arrows: undefined });
    expect(shapesOf(stage)).toHaveLength(0);
  });

  it('a typeId with variants and values picks the case: dependency dashes, composition has a start marker', () => {
    const dependency = mount({
      arrows: [{ from: 'a', to: 'b', typeId: 'rel', values: { kind: 'dependency' } }],
    });
    const composition = mount({
      arrows: [{ from: 'a', to: 'b', typeId: 'rel', values: { kind: 'composition' } }],
    });
    const dashed = (stage: Konva.Stage): boolean =>
      shapesOf(stage).some((s) => (s.dash()?.length ?? 0) > 0);
    expect(dashed(dependency.stage)).toBe(true);
    expect(dashed(composition.stage)).toBe(false);
    expect(shapesOf(composition.stage).length).toBeGreaterThan(
      shapesOf(dependency.stage).length,
    );
    // the type's color comes from the token, in the first mode
    expect(strokes(dependency.stage)).toContain('#7F52FF');
  });

  it('the drawing mode changes the token color, live', () => {
    const arrows: ViewerArrow[] = [{ from: 'a', to: 'b', typeId: 'rel' }];
    const { viewer, stage } = mount({ arrows, drawingMode: 'light' });
    expect(strokes(stage)).toContain('#7F52FF');
    viewer.update({ drawingMode: 'dark' });
    expect(strokes(stage)).toContain('#A98BFF');
    expect(strokes(stage)).not.toContain('#7F52FF');
  });

  it("a dark screen background takes the palette's dark stroke", () => {
    const { stage } = mount({
      arrows: [{ from: 'a', to: 'b' }],
      screen: { ...SCREEN, background: '#101418' },
    });
    expect(strokes(stage)).toContain('#5eead4');
  });

  it("an unknown type, or one that declares no arrows, gives today's look", () => {
    const unknown = mount({ arrows: [{ from: 'a', to: 'b', typeId: 'nope' }] });
    const plain = mount({ arrows: [{ from: 'a', to: 'b', typeId: 'plain' }] });
    const bare = mount({ arrows: [{ from: 'a', to: 'b' }] });
    expect(strokes(unknown.stage)).toEqual(strokes(bare.stage));
    expect(strokes(plain.stage)).toEqual(strokes(bare.stage));
  });

  it('an arrow whose end is not an instance of the screen is skipped, the others are drawn', () => {
    const { stage } = mount({
      arrows: [
        { from: 'a', to: 'ghost' },
        { from: 'ghost', to: 'b' },
      ],
    });
    expect(shapesOf(stage)).toHaveLength(0);
    const { stage: mixed } = mount({
      arrows: [
        { from: 'a', to: 'ghost' },
        { from: 'a', to: 'b' },
      ],
    });
    expect(shapesOf(mixed).length).toBeGreaterThan(0);
  });

  it('instanceAt on an arrow path returns the instance below, or undefined', () => {
    const { viewer } = mount({ arrows: [{ from: 'a', to: 'b', style: 'straight' }] });
    // the middle of the straight arrow, between the two boxes: nothing below
    expect(viewer.instanceAt({ x: 200, y: 100 })).toBeUndefined();
    // the arrow's start, on the box a: the instance below
    expect(viewer.instanceAt({ x: 99, y: 100 })).toBe('a');
  });

  it('toDataURL includes the arrows', () => {
    const { viewer } = mount({ arrows: [{ from: 'a', to: 'b' }] });
    const spy: Konva.Layer[] = [];
    const original = Konva.Stage.prototype.toDataURL;
    Konva.Stage.prototype.toDataURL = function (this: Konva.Stage, ...args) {
      spy.push(...this.getLayers().filter((l) => l.visible()));
      return original.apply(this, args);
    };
    try {
      viewer.toDataURL(1);
    } finally {
      Konva.Stage.prototype.toDataURL = original;
    }
    expect(spy).toHaveLength(3); // background, content and arrows; the overlay is hidden
  });
});
