import { describe, expect, it } from 'vitest';
import {
  ARROW_PALETTE,
  DEFAULT_ARROW_LOOK,
  approximateMeasurer,
  arrowScene,
  type ArrowLook,
  type SceneNode,
  type SpaceArrow,
} from '../../src/model';

// `arrowScene` (stage #4306, MV1, decision 9): the arrows as scene nodes, with positions × scale and every size in
// output pixels.

const palette = ARROW_PALETTE.light;

const route = (...points: [number, number][]): SpaceArrow['route'] => ({
  points: points.map(([x, y]) => ({ x, y })),
  fromSide: 'right',
  toSide: 'left',
  lanes: [],
});

const arrowOf = (over: Partial<SpaceArrow> = {}): SpaceArrow => ({
  id: 'r1',
  from: 'a',
  to: 'b',
  name: null,
  style: 'straight',
  route: route([0, 0], [100, 0]),
  look: DEFAULT_ARROW_LOOK,
  ...over,
});

const lookOf = (over: Partial<ArrowLook>): ArrowLook => ({
  ...DEFAULT_ARROW_LOOK,
  ...over,
});

const scene = (arrows: SpaceArrow[], scale = 1) =>
  arrowScene(arrows, palette, scale, approximateMeasurer);

/** The node with the id, as a node type the test reads. */
function node<T extends SceneNode['type']>(
  nodes: readonly SceneNode[],
  id: string,
  type: T,
): Extract<SceneNode, { type: T }> {
  const found = nodes.find((n) => n.id === id);
  if (!found || found.type !== type) throw new Error(`no ${type} ${id}`);
  return found as Extract<SceneNode, { type: T }>;
}

describe('arrowScene body and markers', () => {
  it('a default arrow is a body trimmed behind a filled head, in the palette stroke', () => {
    const nodes = scene([arrowOf()]);
    expect(nodes.map((n) => n.id)).toEqual(['arrow:r1:body', 'arrow:r1:end']);
    const body = node(nodes, 'arrow:r1:body', 'path');
    expect(body.stroke?.width).toBe(2);
    expect(body.stroke?.join).toBe('round');
    expect(body.stroke?.cap).toBe('butt');
    expect(body.stroke?.dash).toBeUndefined();
    expect(body.stroke?.paints).toEqual([{ type: 'solid', color: palette.stroke }]);
    expect(body.fills).toEqual([]);
    // The head covers 0.9 of its 10 px: the body stops 9 px short of the tip.
    expect(body.transform[4]).toBe(0);
    expect(body.width).toBe(91);
    const head = node(nodes, 'arrow:r1:end', 'path');
    expect(head.fills).toEqual([{ type: 'solid', color: palette.stroke }]);
    expect(head.stroke).toBeUndefined();
    expect(head.width).toBe(10);
  });

  it('a look color paints the body and the markers', () => {
    const nodes = scene([
      arrowOf({ look: lookOf({ color: '#7F52FF', start: 'diamond' }) }),
    ]);
    expect(node(nodes, 'arrow:r1:body', 'path').stroke?.paints).toEqual([
      { type: 'solid', color: '#7F52FF' },
    ]);
    expect(node(nodes, 'arrow:r1:start', 'path').fills).toEqual([
      { type: 'solid', color: '#7F52FF' },
    ]);
    expect(node(nodes, 'arrow:r1:end', 'path').fills).toEqual([
      { type: 'solid', color: '#7F52FF' },
    ]);
  });

  it('a dashed line has 6 on and 4 off with butt caps', () => {
    const body = node(
      scene([arrowOf({ look: lookOf({ line: 'dashed' }) })]),
      'arrow:r1:body',
      'path',
    );
    expect(body.stroke?.dash).toEqual([6, 4]);
    expect(body.stroke?.cap).toBe('butt');
  });

  it('an elbow has a miter join', () => {
    const elbow = arrowOf({
      style: 'elbow',
      route: route([0, 0], [50, 0], [50, 60], [100, 60]),
    });
    expect(node(scene([elbow]), 'arrow:r1:body', 'path').stroke?.join).toBe('miter');
  });

  it('a curve draws the sampled curve, not the route points', () => {
    const curve = arrowOf({ style: 'curve', route: route([0, 0], [100, 40]) });
    const body = node(scene([curve]), 'arrow:r1:body', 'path');
    expect(body.d.split('L').length).toBeGreaterThan(10);
  });

  it('hollow markers are outlined only, an open arrow is an open V, a dot is a filled circle', () => {
    const nodes = scene([
      arrowOf({ look: lookOf({ start: 'dot', end: 'hollow-triangle' }) }),
      arrowOf({ id: 'r2', look: lookOf({ end: 'open-arrow', start: 'hollow-diamond' }) }),
    ]);
    const hollow = node(nodes, 'arrow:r1:end', 'path');
    expect(hollow.fills).toEqual([]);
    expect(hollow.stroke?.width).toBe(2);
    expect(hollow.d.endsWith('Z')).toBe(true);
    const dot = node(nodes, 'arrow:r1:start', 'ellipse');
    expect(dot.width).toBe(10);
    expect(dot.fills).toEqual([{ type: 'solid', color: palette.stroke }]);
    const open = node(nodes, 'arrow:r2:end', 'path');
    expect(open.fills).toEqual([]);
    expect(open.d.endsWith('Z')).toBe(false);
    expect(node(nodes, 'arrow:r2:start', 'path').fills).toEqual([]);
  });

  it('no markers is a body to the end of the stroke', () => {
    const nodes = scene([arrowOf({ look: lookOf({ end: 'none' }) })]);
    expect(nodes.map((n) => n.id)).toEqual(['arrow:r1:body']);
    expect(node(nodes, 'arrow:r1:body', 'path').width).toBe(100);
  });

  it('a short arrow (under twice the head length) draws only its body, untrimmed', () => {
    const nodes = scene([arrowOf({ route: route([0, 0], [19, 0]) })]);
    expect(nodes.map((n) => n.id)).toEqual(['arrow:r1:body']);
    expect(node(nodes, 'arrow:r1:body', 'path').width).toBe(19);
    expect(scene([arrowOf({ route: route([0, 0], [20, 0]) })])).toHaveLength(2);
  });
});

describe('arrowScene label chip', () => {
  it('is centered on the middle of the stroke, with a measured width and a halo-width border', () => {
    const nodes = scene([arrowOf({ name: 'uses' })]);
    const chip = node(nodes, 'arrow:r1:label', 'group');
    const measured = approximateMeasurer('uses', {
      family: palette.fontFamily,
      size: 11,
      weight: 600,
      italic: false,
      lineHeight: 16,
      letterSpacing: 0,
      wrap: 'none',
    }).width;
    expect(chip.width).toBe(measured + 8);
    expect(chip.height).toBe(18);
    expect(chip.transform[4]).toBe(50 - (measured + 8) / 2);
    expect(chip.transform[5]).toBe(0 - 9);
    const box = node(chip.children, 'arrow:r1:label:box', 'rect');
    expect(box.fills).toEqual([{ type: 'solid', color: palette.labelBg }]);
    expect(box.stroke?.paints).toEqual([{ type: 'solid', color: palette.stroke }]);
    expect(box.stroke?.width).toBe(1);
    expect(box.cornerRadius).toBe(4);
    const text = node(chip.children, 'arrow:r1:label:text', 'text');
    expect(text.text).toBe('uses');
    expect(text.fills).toEqual([{ type: 'solid', color: palette.label }]);
    expect(text.style.fontSize).toBe(11);
    expect(text.transform[4]).toBe(4);
  });

  it("a look color borders the chip at the stroke's width", () => {
    const chip = node(
      scene([arrowOf({ name: 'x', look: lookOf({ color: '#112233' }) })]),
      'arrow:r1:label',
      'group',
    );
    const box = node(chip.children, 'arrow:r1:label:box', 'rect');
    expect(box.stroke?.paints).toEqual([{ type: 'solid', color: '#112233' }]);
    expect(box.stroke?.width).toBe(2);
  });

  it('a long name is cut at 200 with an ellipsis', () => {
    const chip = node(
      scene([arrowOf({ name: 'n'.repeat(80) })]),
      'arrow:r1:label',
      'group',
    );
    expect(chip.width).toBe(200);
    const text = node(chip.children, 'arrow:r1:label:text', 'text');
    expect(text.width).toBe(192);
    expect(text.style.ellipsis).toBe(true);
  });

  it('an arrow with no name or an empty one has no chip', () => {
    expect(scene([arrowOf({ name: '' })]).some((n) => n.type === 'group')).toBe(false);
    expect(scene([arrowOf()]).some((n) => n.type === 'group')).toBe(false);
  });

  it('the chips come after every body and marker, in project order', () => {
    const nodes = scene([
      arrowOf({ id: 'r1', name: 'one' }),
      arrowOf({ id: 'r2', name: 'two', route: route([0, 50], [100, 50]) }),
    ]);
    expect(nodes.map((n) => n.id)).toEqual([
      'arrow:r1:body',
      'arrow:r1:end',
      'arrow:r2:body',
      'arrow:r2:end',
      'arrow:r1:label',
      'arrow:r2:label',
    ]);
  });
});

describe('arrowScene scale', () => {
  const arrows = [
    arrowOf({
      name: 'uses',
      style: 'curve',
      look: lookOf({ line: 'dashed', start: 'dot' }),
      route: route([10, 20], [110, 80]),
    }),
  ];

  /** Sizes only: what the node draws, with no position. */
  function sizes(nodes: readonly SceneNode[]): unknown[] {
    return nodes.map((n) => [
      n.id,
      n.type === 'path' || n.type === 'rect' ? n.stroke?.width : undefined,
      n.type === 'group' ? [n.width, n.height] : undefined,
      n.type === 'ellipse' ? n.width : undefined,
      n.type === 'text' ? n.style.fontSize : undefined,
    ]);
  }

  it('at scale 2 the sizes are the same and the positions double', () => {
    const one = scene(arrows, 1);
    const two = scene(arrows, 2);
    expect(sizes(two)).toEqual(sizes(one));
    const body1 = node(one, 'arrow:r1:body', 'path');
    const body2 = node(two, 'arrow:r1:body', 'path');
    expect(body2.stroke?.width).toBe(body1.stroke?.width);
    expect(body2.stroke?.dash).toEqual(body1.stroke?.dash);
    // The stroke is a curve here: the start (dot at 10,20 × scale) and the label go where the scale puts them.
    const dot1 = node(one, 'arrow:r1:start', 'ellipse');
    const dot2 = node(two, 'arrow:r1:start', 'ellipse');
    expect(dot2.width).toBe(dot1.width);
    // The dot's box starts at the stroke's first point (10, 20) × scale.
    expect(dot1.transform[4]).toBeCloseTo(10, 0);
    expect(dot2.transform[4]).toBeCloseTo(20, 0);
    expect(dot2.transform[5]).toBeCloseTo(2 * dot1.transform[5], -1);
    const chip1 = node(one, 'arrow:r1:label', 'group');
    const chip2 = node(two, 'arrow:r1:label', 'group');
    expect(chip2.transform[4] + chip2.width / 2).toBeCloseTo(
      2 * (chip1.transform[4] + chip1.width / 2),
      6,
    );
    expect(chip2.transform[5] + chip2.height / 2).toBeCloseTo(
      2 * (chip1.transform[5] + chip1.height / 2),
      6,
    );
  });

  it('a straight arrow doubles its length, with the same head', () => {
    const one = node(scene([arrowOf()], 1), 'arrow:r1:body', 'path');
    const two = node(scene([arrowOf()], 2), 'arrow:r1:body', 'path');
    expect(one.width).toBe(91);
    expect(two.width).toBe(191);
    expect(node(scene([arrowOf()], 2), 'arrow:r1:end', 'path').width).toBe(10);
  });
});
