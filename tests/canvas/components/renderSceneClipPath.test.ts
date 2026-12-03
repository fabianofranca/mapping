// Stage #3436 (CL1): a frame's `clipPath` in the shared renderer (the app's canvas, the Catalog and the viewer). The
// children go in a holder group whose clipFunc replays the path with its fill rule; the frame's own shapes (fill,
// stroke, shadow) stay in the outer container, and the box clip of `clip: true` stays on the container.
import Konva from 'konva';
import { beforeAll, describe, expect, it } from 'vitest';
import { installFakeCanvas } from '../harness';
import { renderScene } from '../../../src/canvas/components/renderScene';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import type { FrameNode } from '../../../src/model/components/scene';

beforeAll(() => installFakeCanvas());

type Raw = Record<string, unknown>;

const SQUARE = 'M0 0 H10 V10 H0 Z';

const clip = (extra: Raw = {}): Raw => ({ d: SQUARE, viewBox: [10, 10], ...extra });

/** A 50 × 20 frame with its own fill and two children; the template root does not lay out. */
const framed = (extra: Raw = {}): Raw => ({
  type: 'frame',
  width: 50,
  height: 20,
  fill: '#ff0000',
  layout: { type: 'row' },
  children: [
    { type: 'rect', width: 10, height: 10, fill: '#00ff00' },
    { type: 'rect', width: 10, height: 10, fill: '#0000ff' },
  ],
  ...extra,
});

function render(frame: Raw, values = {}) {
  const component = {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 50 },
    template: { type: 'frame', clip: false, layout: { type: 'none' }, children: [frame] },
  } as unknown as ComponentFile;
  const { root, warnings } = instantiate(
    component,
    values,
    { x: 0, y: 0, width: 100, height: 50 },
    { measure: approximateMeasurer },
  );
  const rendered = renderScene({ root, warnings });
  const scene = (root as FrameNode).children[0] as FrameNode;
  const group = rendered.byId.get(scene.id) as Konva.Group;
  return { group, scene, rendered };
}

type ClipFn = (c: Konva.Context, g: Konva.Group) => unknown;

/** Runs a group's clipFunc on a recording context: the canvas calls and what it hands back to Konva. */
function clipOf(group: Konva.Group) {
  const calls: [string, ...number[]][] = [];
  const record =
    (name: string) =>
    (...args: number[]) => {
      calls.push([name, ...args]);
    };
  const ctx = Object.fromEntries(
    [
      'beginPath',
      'closePath',
      'moveTo',
      'lineTo',
      'rect',
      'bezierCurveTo',
      'quadraticCurveTo',
      'arc',
      'ellipse',
      'arcTo',
      'save',
      'restore',
      'transform',
    ].map((name) => [name, record(name)]),
  );
  const fn = group.clipFunc() as unknown as ClipFn | undefined;
  const returned = fn?.(ctx as unknown as Konva.Context, group);
  return { calls, returned, has: fn !== undefined, names: calls.map((c) => c[0]) };
}

/** The holder: the direct child group of the frame's container that carries a path clipFunc. */
const holderOf = (group: Konva.Group): Konva.Group | undefined =>
  group
    .getChildren()
    .find(
      (c): c is Konva.Group => c instanceof Konva.Group && c.clipFunc() !== undefined,
    );

/** The scene ids of the children's containers (the rects the frame draws). */
const childIds = (scene: FrameNode): string[] => scene.children.map((c) => c.id);

describe('renderScene: clipPath on a frame', () => {
  it('puts the children in a holder whose clipFunc replays the path with the viewBox matrix', () => {
    const { group, scene } = render(framed({ clipPath: clip() }));
    const holder = holderOf(group);
    expect(holder).toBeDefined();
    const { calls, names } = clipOf(holder!);
    // 50 / 10 = 5 on x and 20 / 10 = 2 on y.
    expect(calls.find((c) => c[0] === 'transform')).toEqual([
      'transform',
      5,
      0,
      0,
      2,
      0,
      0,
    ]);
    expect(names).toContain('moveTo');
    expect(names.indexOf('transform')).toBeLessThan(names.indexOf('moveTo'));
    // The children are in the holder, not in the container.
    const inHolder = holder!
      .getChildren()
      .map((c: Konva.Node) => c.getAttr('sceneId') as string);
    expect(inHolder).toEqual(childIds(scene));
  });

  it("keeps the frame's own shapes outside the holder, so its fill is not cut by the path", () => {
    const { group, scene } = render(framed({ clipPath: clip() }));
    const holder = holderOf(group)!;
    const own = group.getChildren().filter((c) => c instanceof Konva.Shape);
    expect(own.length).toBeGreaterThan(0);
    for (const shape of own) expect(holder.isAncestorOf(shape)).toBe(false);
    const fill = own.find((s) => (s as Konva.Rect).fill() === '#ff0000');
    expect(fill).toBeDefined();
    expect(fill?.getAttr('sceneId')).toBe(scene.id);
  });

  it("hands the path's fill rule to Konva (nonzero by default, evenodd when asked)", () => {
    expect(
      clipOf(holderOf(render(framed({ clipPath: clip() })).group)!).returned,
    ).toEqual(['nonzero']);
    const evenodd = render(framed({ clipPath: clip({ fillRule: 'evenodd' }) })).group;
    expect(clipOf(holderOf(evenodd)!).returned).toEqual(['evenodd']);
  });

  it('applies the mirrored matrix in rtl with `mirror`', () => {
    const { group } = render(
      framed({ clipPath: clip({ mirror: true }), direction: 'rtl' }),
    );
    const { calls } = clipOf(holderOf(group)!);
    expect(calls.find((c) => c[0] === 'transform')).toEqual([
      'transform',
      -5,
      0,
      0,
      2,
      50,
      0,
    ]);
  });

  it('with `clip: true` keeps the box clip on the container and the path on the holder (the intersection)', () => {
    const { group } = render(framed({ clip: true, clipPath: clip() }));
    const box = clipOf(group);
    expect(box.has).toBe(true);
    // The container's clip is the box (a rounded rectangle path), not the path data.
    expect(box.names).not.toContain('transform');
    expect(box.names).toContain('beginPath');
    expect(clipOf(holderOf(group)!).names).toContain('transform');
  });

  it('with `clip: false` only the holder clips (the container has no clipFunc)', () => {
    const { group } = render(framed({ clip: false, clipPath: clip() }));
    expect(group.clipFunc()).toBeUndefined();
    expect(holderOf(group)).toBeDefined();
  });

  it('with an enlarged clip box and a radius, the rounded holder wraps the path holder', () => {
    const { group, scene } = render(
      framed({
        clip: true,
        cornerRadius: 6,
        stroke: { color: '#000000', width: 4, align: 'outside' },
        clipPath: clip(),
      }),
    );
    const rounded = holderOf(group)!;
    expect(clipOf(rounded).names).not.toContain('transform');
    const inner = holderOf(rounded);
    expect(inner).toBeDefined();
    expect(clipOf(inner!).names).toContain('transform');
    expect(
      inner!.getChildren().map((c: Konva.Node) => c.getAttr('sceneId') as string),
    ).toEqual(childIds(scene));
  });

  it('a frame without clipPath has no holder: the children stay in the container', () => {
    const { group, scene } = render(framed({ clip: false }));
    expect(holderOf(group)).toBeUndefined();
    const groups = group.getChildren().filter((c) => c instanceof Konva.Group);
    expect(groups.map((c: Konva.Node) => c.getAttr('sceneId') as string)).toEqual(
      childIds(scene),
    );
  });

  it('empty path data clips everything (an empty path, no segment)', () => {
    const { group } = render(framed({ clipPath: clip({ d: { $field: 'shape' } }) }), {});
    const { names } = clipOf(holderOf(group)!);
    expect(names).not.toContain('moveTo');
    expect(names).not.toContain('lineTo');
  });

  it('draws the frame without warnings', () => {
    expect(render(framed({ clipPath: clip() })).rendered.warnings).toEqual([]);
  });
});
