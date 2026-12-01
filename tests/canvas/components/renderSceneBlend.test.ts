// `blendMode` in the app's canvas (component format 4, stage #3131, FB1): the node's Konva group gets the
// canvas `globalCompositeOperation` of its mode (the names equal the CSS ones; `normal` stays unset), with no
// cache and no bitmap. A shape takes the mode of its nearest group that is not `normal`: Konva already leaves
// the parent's operation on the context for a child whose own is unset, and a child with its own replaces it.
import Konva from 'konva';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScene, sceneIdOf } from '../../../src/canvas/components/renderScene';
import {
  BLEND_MODES,
  type BlendMode,
} from '../../../src/model/components/componentFormat';
import {
  type FrameNode,
  type Scene,
  type SceneNode,
  baseNode,
} from '../../../src/model/components/scene';
import { fakeContext, installFakeCanvas } from '../harness';

/** The group's own attribute (`getAttr` would answer the default, `source-over`, for an unset one). */
const opOf = (node: Konva.Node | undefined): unknown =>
  node?.attrs.globalCompositeOperation;

function rect(id: string, blendMode?: BlendMode, color = '#ff0000'): SceneNode {
  return {
    ...baseNode({
      id,
      name: id,
      width: 20,
      height: 10,
      fills: [{ type: 'solid', color }],
    }),
    type: 'rect',
    cornerRadius: 0,
    ...(blendMode === undefined ? {} : { blendMode }),
  };
}

function frame(
  id: string,
  blendMode: BlendMode | undefined,
  children: SceneNode[],
): FrameNode {
  return {
    ...baseNode({ id, name: id, width: 100, height: 60 }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    children,
    ...(blendMode === undefined ? {} : { blendMode }),
  };
}

const scene = (root: SceneNode): Scene => ({ root, warnings: [] });

const MODES = BLEND_MODES.filter((mode) => mode !== 'normal');

beforeEach(() => installFakeCanvas());
afterEach(() => vi.restoreAllMocks());

describe('renderScene: blendMode on the group', () => {
  it.each(MODES)('sets the %s operation on the node group', (mode) => {
    const { root, byId } = renderScene(scene(frame('f', undefined, [rect('r', mode)])));
    expect(opOf(byId.get('r'))).toBe(mode);
    expect(opOf(root)).toBeUndefined();
  });

  it('leaves normal and an absent mode unset', () => {
    const { byId } = renderScene(
      scene(frame('f', undefined, [rect('a', 'normal'), rect('b')])),
    );
    for (const id of ['f', 'a', 'b']) expect(opOf(byId.get(id))).toBeUndefined();
  });

  it('a frame with a mode carries it on its own group, its children stay unset', () => {
    const { byId } = renderScene(
      scene(frame('f', 'multiply', [rect('a'), rect('b', 'normal')])),
    );
    expect(opOf(byId.get('f'))).toBe('multiply');
    expect(opOf(byId.get('a'))).toBeUndefined();
    expect(opOf(byId.get('b'))).toBeUndefined();
  });

  it('an inner mode replaces the outer one for its subtree only', () => {
    const { byId } = renderScene(
      scene(
        frame('f', 'multiply', [
          rect('a'),
          frame('inner', 'screen', [rect('deep')]),
          rect('c'),
        ]),
      ),
    );
    expect(opOf(byId.get('f'))).toBe('multiply');
    expect(opOf(byId.get('inner'))).toBe('screen');
    expect(opOf(byId.get('deep'))).toBeUndefined();
    expect(opOf(byId.get('a'))).toBeUndefined();
    expect(opOf(byId.get('c'))).toBeUndefined();
  });

  it('no group is cached: the blend needs no bitmap', () => {
    const { root } = renderScene(
      scene(frame('f', 'multiply', [rect('a', 'screen'), rect('b')])),
    );
    for (const group of [root, ...(root.find('Group') as Konva.Group[])])
      expect(group.isCached()).toBe(false);
  });

  it('the node drawing and the sceneId lookups do not change', () => {
    const plain = renderScene(scene(frame('f', undefined, [rect('a'), rect('b')])));
    const blended = renderScene(
      scene(frame('f', 'multiply', [rect('a', 'screen'), rect('b', 'difference')])),
    );
    expect([...blended.byId.keys()]).toEqual([...plain.byId.keys()]);
    const shapesOf = (root: Konva.Group) =>
      (root.find('Shape') as Konva.Shape[]).map((shape) => ({
        id: sceneIdOf(shape),
        type: shape.getClassName(),
        listening: shape.listening(),
        width: shape.width(),
        height: shape.height(),
      }));
    expect(shapesOf(blended.root)).toEqual(shapesOf(plain.root));
    for (const shape of blended.root.find('Shape') as Konva.Shape[])
      expect(sceneIdOf(shape)).toBeDefined();
  });
});

describe('renderScene: blendMode and the backdrop blur copy', () => {
  /** A recording 2D context: the operation the blurred copy is drawn with. */
  function copyOperation(globalAlpha: number): string {
    const target: Record<string, unknown> = {
      canvas: { width: 400, height: 300 },
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      globalAlpha,
      globalCompositeOperation: 'multiply',
      filter: 'none',
    };
    let seen = '';
    const ctx = new Proxy(target, {
      get(t, key) {
        if (typeof key === 'string' && key in t) return t[key];
        return (..._args: unknown[]) => {
          if (key === 'drawImage') seen = String(t.globalCompositeOperation);
          return undefined;
        };
      },
      set(t, key, value) {
        t[String(key)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const fake = fakeContext(this);
      fake.filter = 'none';
      return fake;
    } as unknown as typeof HTMLCanvasElement.prototype.getContext);
    const blurred: FrameNode = {
      ...frame('f', 'multiply', []),
      backdropBlur: 6,
    };
    const { root } = renderScene(scene(blurred));
    const [shape] = root.find('Shape') as Konva.Shape[];
    const run = shape?.sceneFunc() as (c: unknown, s: Konva.Shape) => void;
    run({ _context: ctx }, shape as Konva.Shape);
    return seen;
  }

  it('the blurred copy is drawn normally: replacing at full alpha, source-over below it', () => {
    expect(copyOperation(1)).toBe('copy');
    expect(copyOperation(0.5)).toBe('source-over');
  });
});
