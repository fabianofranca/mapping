// Format 4, stage #3436 (CL1): the scene's `clipPath` of a `frame`: the path in the frame's local space, with the
// matrix that takes its `viewBox` to the frame's box (per axis), mirrored only in `rtl` with `mirror`. The box, the
// layout and the children do not change: it is drawing only.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT,
  type ComponentFile,
  type FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { splitOverlay } from '../../../src/model/components/overlay';
import { parseComponent } from '../../../src/model/components/parseComponent';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';
import { resolveTokens } from '../../../src/model/components/tokens';

type Raw = Record<string, unknown>;

const SILHOUETTE = 'M0 0 H10 V10 H0 Z';

function file(template: unknown): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 100 },
    template,
  };
}

function parse(template: Raw): ComponentFile {
  const r = parseComponent(file(template));
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.component;
}

/** A 50 × 20 frame (viewBox 10 × 10: 5 on x and 2 on y) with two children, inside a root that does not lay out. */
const framed = (extra: Raw = {}): Raw => ({
  type: 'frame',
  width: 50,
  height: 20,
  fill: '#ff0000',
  layout: { type: 'row', gap: 2 },
  children: [
    { type: 'rect', width: 10, height: 10, fill: '#00ff00' },
    { type: 'rect', width: 10, height: 10, fill: '#0000ff' },
  ],
  ...extra,
});

const root = (child: Raw, extra: Raw = {}): Raw => ({
  type: 'frame',
  layout: { type: 'none' },
  children: [child],
  ...extra,
});

function run(template: Raw, values: FieldValues = {}) {
  const tokens = resolveTokens({ modes: ['light'], values: {} }, {}, 'light');
  const drawn = instantiate(
    parse(template),
    values,
    { x: 0, y: 0, width: 200, height: 100 },
    { measure: approximateMeasurer, tokens },
  );
  const rootFrame = drawn.root as FrameNode;
  return { root: rootFrame, frame: rootFrame.children[0] as FrameNode, drawn };
}

const clip = (extra: Raw = {}): Raw => ({ d: SILHOUETTE, viewBox: [10, 10], ...extra });

describe('clipPath in the scene', () => {
  it('carries the path, the fill rule and the matrix per axis (viewBox to the frame box)', () => {
    const { frame } = run(root(framed({ clipPath: clip({ fillRule: 'evenodd' }) })));
    expect(frame.clipPath).toEqual({
      d: SILHOUETTE,
      fillRule: 'evenodd',
      transform: [5, 0, 0, 2, 0, 0],
    });
  });

  it('defaults the fill rule to nonzero and scales a viewBox of another proportion on each axis', () => {
    const { frame } = run(root(framed({ clipPath: clip({ viewBox: [100, 10] }) })));
    expect(frame.clipPath).toEqual({
      d: SILHOUETTE,
      fillRule: 'nonzero',
      transform: [0.5, 0, 0, 2, 0, 0],
    });
  });

  it('has no `clipPath` on a frame that does not declare one', () => {
    const { frame } = run(root(framed()));
    expect(frame.clipPath).toBeUndefined();
    expect('clipPath' in frame).toBe(false);
  });

  it('mirrors only with `mirror` in an effective `rtl` direction', () => {
    const mirrored = run(
      root(framed({ clipPath: clip({ mirror: true }), direction: 'rtl' })),
    ).frame;
    expect(mirrored.clipPath?.transform).toEqual([-5, 0, 0, 2, 50, 0]);
    const ltr = run(root(framed({ clipPath: clip({ mirror: true }) }))).frame;
    expect(ltr.clipPath?.transform).toEqual([5, 0, 0, 2, 0, 0]);
    const unmirrored = run(root(framed({ clipPath: clip(), direction: 'rtl' }))).frame;
    expect(unmirrored.clipPath?.transform).toEqual([5, 0, 0, 2, 0, 0]);
    const inherited = run(
      root(framed({ clipPath: clip({ mirror: true }) }), { direction: 'rtl' }),
    ).frame;
    expect(inherited.clipPath?.transform).toEqual([-5, 0, 0, 2, 50, 0]);
  });

  it('reads `mirror` as an expression', () => {
    const template = root(
      framed({ clipPath: clip({ mirror: { $field: 'flip' } }), direction: 'rtl' }),
    );
    expect(run(template, { flip: 'true' }).frame.clipPath?.transform[0]).toBe(-5);
    expect(run(template, { flip: 'false' }).frame.clipPath?.transform[0]).toBe(5);
  });

  it('takes `d` from an expression ($switch) evaluated with the instance values', () => {
    const template = root(
      framed({
        clipPath: clip({
          d: {
            $switch: 'shape',
            cases: { round: 'M5 0 A5 5 0 1 0 5 10 A5 5 0 1 0 5 0 Z' },
            default: SILHOUETTE,
          },
        }),
      }),
    );
    expect(run(template, { shape: 'round' }).frame.clipPath?.d).toBe(
      'M5 0 A5 5 0 1 0 5 10 A5 5 0 1 0 5 0 Z',
    );
    expect(run(template, { shape: 'other' }).frame.clipPath?.d).toBe(SILHOUETTE);
  });

  it('an expression with no value gives empty data (the clip is empty and clips everything)', () => {
    const template = root(framed({ clipPath: clip({ d: { $field: 'shape' } }) }));
    expect(run(template, {}).frame.clipPath?.d).toBe('');
  });

  it('is valid on the template root', () => {
    const { root: rootFrame } = run({
      type: 'frame',
      layout: { type: 'none' },
      clipPath: clip(),
      children: [],
    });
    expect(rootFrame.clipPath?.transform).toEqual([20, 0, 0, 10, 0, 0]);
  });

  it('does not change the box, the layout, the paint or the children (drawing only)', () => {
    const plain = run(root(framed())).frame;
    const clipped = run(root(framed({ clipPath: clip() }))).frame;
    const { clipPath, ...rest } = clipped;
    expect(clipPath).toBeDefined();
    expect(rest).toEqual(plain);
    expect(clipped.children).toEqual(plain.children);
  });

  it('keeps the box clip of `clip: true` apart from the path', () => {
    const { frame } = run(root(framed({ clip: true, clipPath: clip() })));
    expect(frame.clip).toBe(true);
    expect(frame.clipPath).toBeDefined();
  });

  it('rotation and scale stay on the frame, so the clip turns with it (the path is in its local space)', () => {
    const { frame } = run(root(framed({ rotation: 30, scale: 2, clipPath: clip() })));
    expect(frame.rotation).toBe(30);
    expect(frame.scale).toBe(2);
    expect(frame.clipPath?.transform).toEqual([5, 0, 0, 2, 0, 0]);
  });

  it('a child with its own rotation does not move the clip', () => {
    const rotated = framed({
      clipPath: clip(),
      children: [{ type: 'rect', width: 10, height: 10, rotation: 45 }],
    });
    expect(run(root(rotated)).frame.clipPath?.transform).toEqual([5, 0, 0, 2, 0, 0]);
  });

  it('the clip stays in the overlay chain: an overlay child keeps its ancestors clip path', () => {
    const template = root(
      framed({
        clipPath: clip(),
        children: [{ type: 'rect', width: 10, height: 10, overlay: true }],
      }),
    );
    const { root: rootFrame } = run(template);
    const split = splitOverlay(rootFrame);
    const chain = split.overlay?.children[0] as FrameNode | undefined;
    expect(chain?.type).toBe('frame');
    expect(chain?.clipPath).toEqual((rootFrame.children[0] as FrameNode).clipPath);
    const base = split.base.children[0] as FrameNode;
    expect(base.clipPath).toBeDefined();
    expect(base.children.some((c: SceneNode) => c.overlay === true)).toBe(false);
  });
});
