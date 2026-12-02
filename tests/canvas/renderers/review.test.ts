import Konva from 'konva/lib/Core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Frame } from '../../../src/canvas/frame';
import { MarkingRenderer } from '../../../src/canvas/renderers/markings';
import { ReviewRenderer } from '../../../src/canvas/renderers/review';
import type { ReviewCanvas, ReviewShape } from '../../../src/canvas/reviewMarks';
import type { Placement } from '../../../src/model';
import { editorFor, frameOf, installFakeCanvas, TOKENS } from '../harness';

beforeAll(installFakeCanvas);
afterAll(() => vi.restoreAllMocks());

// Review marks on the canvas: the line (MarkingRenderer) and the badges, ghosts and
// removed ones (ReviewRenderer). Sizes in screen px; colors only from tokens.

const PLACEMENTS: ReadonlyMap<string, Placement> = new Map([
  ['I1', { x: 0, y: 0, scale: 1 }],
  ['I2', { x: 1100, y: 0, scale: 1 }],
]);
const SIZE = { width: 1800, height: 900 };

function review(partial: Partial<ReviewCanvas>): ReviewCanvas {
  return {
    view: 'both',
    markings: new Map(),
    images: new Map(),
    ghosts: [],
    removed: [],
    ...partial,
  };
}

function shape(
  partial: Partial<ReviewShape> & Pick<ReviewShape, 'key' | 'kind'>,
): ReviewShape {
  return {
    entity: 'marking',
    id: partial.key.slice(partial.key.indexOf(':') + 1),
    placement: { x: 0, y: 0, scale: 1 },
    rect: { x: 300, y: 300, width: 200, height: 100 },
    name: null,
    badges: [],
    ...partial,
  };
}

function setup() {
  const editor = editorFor();
  const frame = (r: ReviewCanvas | null, overrides: Partial<Frame> = {}) =>
    frameOf(editor, { size: SIZE, review: r, ...overrides });
  return { editor, frame };
}

describe('marking line in the review', () => {
  it('created solid in with a tint, changed double in cv-line, rejected dotted and dimmed, invalid', () => {
    const { frame } = setup();
    const renderer = new MarkingRenderer(new Konva.Layer());
    renderer.render(
      frame(
        review({
          markings: new Map([
            ['M1', { line: 'changed', dim: false, badges: ['changed'] }],
            ['M2', { line: 'created', dim: false, badges: ['created'] }],
            ['M3', { line: 'rejected', dim: true, badges: ['rejected'] }],
          ]),
        }),
      ),
      PLACEMENTS,
    );
    const m1 = renderer.node('M1');
    expect(m1?.border.strokeWidth()).toBe(3);
    expect(m1?.border.stroke()).not.toBe(TOKENS.reviewIn);
    expect(m1?.inner?.visible()).toBe(true);
    expect(m1?.inner?.stroke()).toBe(TOKENS.halo);
    // Created: a solid `cv-review-in` outline and a tint of the same color at `opacity.dimmed`.
    const m2 = renderer.node('M2');
    expect(m2?.border.stroke()).toBe(TOKENS.reviewIn);
    expect(m2?.border.dash()).toEqual([]);
    expect(m2?.border.strokeWidth()).toBe(2);
    expect(m2?.tint?.visible()).toBe(true);
    expect(m2?.tint?.fill()).toBe(TOKENS.reviewIn);
    expect(m2?.tint?.opacity()).toBe(TOKENS.opacity.dimmed);
    expect(m2?.inner?.visible() ?? false).toBe(false);
    expect(renderer.node('M1')?.tint?.visible() ?? false).toBe(false);
    expect(renderer.node('M3')?.border.dash()).toEqual([1.5, 2.5]);
    expect(renderer.node('M3')?.tint?.visible() ?? false).toBe(false);

    // Rejected (Before view): dimmed (M1 has an annotation, so it is not dimmed because of that).
    renderer.render(
      frame(
        review({
          view: 'before',
          markings: new Map([
            ['M1', { line: 'rejected', dim: true, badges: ['rejected'] }],
          ]),
        }),
      ),
      PLACEMENTS,
    );
    expect(renderer.node('M1')?.group.opacity()).toBe(TOKENS.opacity.ancestor);

    renderer.render(
      frame(
        review({
          markings: new Map([
            ['M1', { line: 'invalid', dim: false, badges: ['invalid'] }],
          ]),
        }),
      ),
      PLACEMENTS,
    );
    expect(renderer.node('M1')?.border.stroke()).toBe(TOKENS.invalid);
    expect(renderer.node('M1')?.border.dash()).toEqual([6, 4]);
    // An invalid creation is not tinted in.
    expect(renderer.node('M1')?.tint?.visible() ?? false).toBe(false);
  });

  it('a moved marking that is invalid or to review keeps its dashed cue; the invalid one stays in cv-invalid', () => {
    const { frame } = setup();
    const renderer = new MarkingRenderer(new Konva.Layer());
    renderer.render(
      frame(
        review({
          markings: new Map([
            [
              'M1',
              {
                line: 'invalid',
                dim: false,
                badges: ['invalid', 'moved'],
                outlineIn: true,
              },
            ],
          ]),
        }),
      ),
      PLACEMENTS,
    );
    const invalid = renderer.node('M1');
    expect(invalid?.border.stroke()).toBe(TOKENS.invalid);
    expect(invalid?.border.dash()).toEqual([6, 4]);
    expect(invalid?.border.strokeWidth()).toBe(2);
  });

  it('a moved or resized marking: solid in, no tint; with fields changed the thread is in', () => {
    const { frame } = setup();
    const renderer = new MarkingRenderer(new Konva.Layer());
    renderer.render(
      frame(
        review({
          markings: new Map([
            ['M1', { line: null, dim: false, badges: ['moved'], outlineIn: true }],
            ['M2', { line: 'changed', dim: false, badges: ['changed'], outlineIn: true }],
          ]),
        }),
      ),
      PLACEMENTS,
    );
    const moved = renderer.node('M1');
    expect(moved?.border.stroke()).toBe(TOKENS.reviewIn);
    expect(moved?.border.dash()).toEqual([]);
    expect(moved?.tint?.visible() ?? false).toBe(false);
    // The double line of a changed one keeps `cv-line`; the new rectangle shows in its middle thread.
    const changed = renderer.node('M2');
    expect(changed?.border.stroke()).not.toBe(TOKENS.reviewIn);
    expect(changed?.border.strokeWidth()).toBe(3);
    expect(changed?.inner?.stroke()).toBe(TOKENS.reviewIn);
  });
});

/** The y of the badge groups that are visible, by badge stroke color. */
function badgeBoxes(layer: Konva.Layer) {
  return layer
    .find('Rect')
    .filter((r) => r.getAttr('fill') === TOKENS.badge)
    .map((r) => ({
      stroke: r.getAttr('stroke') as string,
      x: r.getParent()?.x() ?? 0,
      y: r.getParent()?.y() ?? 0,
    }));
}

describe('ReviewRenderer', () => {
  it('badges at the top-end corner, the old rectangle dashed out, the removed one dashed out with no hatch', () => {
    const { frame } = setup();
    const layer = new Konva.Layer();
    const renderer = new ReviewRenderer(layer);
    renderer.render(
      frame(
        review({
          markings: new Map([
            ['M1', { line: 'changed', dim: false, badges: ['conflict', 'changed'] }],
          ]),
          ghosts: [
            shape({
              key: 'moved:M2',
              kind: 'moved',
              rect: { x: 10, y: 10, width: 100, height: 100 },
            }),
          ],
          removed: [
            shape({
              key: 'marking:M9',
              kind: 'removed',
              name: 'Banner',
              badges: ['removed'],
            }),
          ],
        }),
      ),
      PLACEMENTS,
    );
    const rects = layer.find('Rect');
    // Two badges of M1 (conflict in cv-warning and the type in cv-line) and the removed one's `−`.
    const badges = rects.filter((r) => r.getAttr('fill') === TOKENS.badge);
    expect(badges.map((b) => b.getAttr('stroke')).sort()).toEqual(
      [TOKENS.line, TOKENS.warning, TOKENS.line].sort(),
    );
    // The old rectangle of the moved one: dashed `cv-review-out`, at full opacity.
    const old = rects.find(
      (r) => r.getAttr('x') === 10 && r.getAttr('stroke') === TOKENS.reviewOut,
    );
    expect(old?.getAttr('dash')).toEqual([6, 4]);
    expect(old?.getParent()?.opacity()).toBe(1);
    // The removed one: dashed out too, with its struck name, and no hatch anywhere.
    const removed = rects.find(
      (r) => r.getAttr('x') === 300 && r.getAttr('stroke') === TOKENS.reviewOut,
    );
    expect(removed?.getAttr('dash')).toEqual([6, 4]);
    expect(removed?.getParent()?.opacity()).toBe(1);
    expect(
      layer
        .find('Text')
        .filter((t) => t.visible())
        .map((t) => t.getAttr('text')),
    ).toEqual(['Banner']);
    // The hatch was a bare `Konva.Shape` with its own scene function; none is drawn any more.
    expect(layer.find('Shape').some((n) => n.className === 'Shape')).toBe(false);

    // Without a review, nothing is drawn.
    renderer.render(frame(null), PLACEMENTS);
    expect(layer.getChildren()).toHaveLength(0);
  });

  it('the − badge of a removed one is at the bottom-end corner; every other one at the top-end corner', () => {
    const { frame } = setup();
    const layer = new Konva.Layer();
    const renderer = new ReviewRenderer(layer);
    renderer.render(
      frame(
        review({
          markings: new Map([
            ['M1', { line: null, dim: false, badges: ['created'] }],
            ['M2', { line: null, dim: false, badges: ['moved'], outlineIn: true }],
          ]),
          removed: [
            shape({
              key: 'marking:M9',
              kind: 'removed',
              // A conflict alert and the removed kind: the alert stays on top, the `−` goes down.
              badges: ['conflict', 'removed'],
            }),
          ],
        }),
      ),
      PLACEMENTS,
    );
    const boxes = badgeBoxes(layer);
    const removedMinus = boxes.filter((b) => b.y > 300 + 50);
    const removedTop = boxes.filter((b) => b.x > 400 && b.y < 300 + 50 && b.y >= 300);
    // Bottom-end corner of {300,300,200,100}: 3 px inside, 16 px badge.
    expect(removedMinus).toEqual([{ stroke: TOKENS.line, x: 481, y: 381 }]);
    // The conflict alert is at the top-end corner of the same rectangle: never the same corner.
    expect(removedTop).toEqual([{ stroke: TOKENS.warning, x: 481, y: 303 }]);
  });

  it('small removed one on screen: the − badge is important, the others of the corner are hidden', () => {
    const { frame } = setup();
    const layer = new Konva.Layer();
    const renderer = new ReviewRenderer(layer);
    renderer.render(
      frame(
        review({
          removed: [
            shape({
              key: 'marking:M9',
              kind: 'removed',
              rect: { x: 300, y: 300, width: 30, height: 30 },
              badges: ['removed'],
            }),
          ],
          ghosts: [
            shape({
              key: 'rejected:M7',
              kind: 'rejected',
              rect: { x: 600, y: 300, width: 10, height: 10 },
              badges: ['rejected'],
            }),
          ],
        }),
      ),
      PLACEMENTS,
    );
    // 30 px on screen: the `−` (important) shows at the bottom; 10 px: no badge at all.
    expect(badgeBoxes(layer).filter((b) => b.y > 0 && b.x < 400)).toHaveLength(1);
    expect(badgeBoxes(layer).filter((b) => b.x > 590)).toHaveLength(0);
  });

  it('counts the removed ones drawn in view (data-review-removed): only in Both, where they are faded', () => {
    const { frame } = setup();
    const layer = new Konva.Layer();
    const renderer = new ReviewRenderer(layer);
    const removed = [
      shape({ key: 'marking:M9', kind: 'removed', badges: ['removed'] }),
      shape({
        key: 'marking:M8',
        kind: 'removed',
        // Out of the visible area.
        rect: { x: 50000, y: 50000, width: 10, height: 10 },
        badges: ['removed'],
      }),
    ];
    renderer.render(frame(review({ view: 'both', removed })), PLACEMENTS);
    expect(renderer.removedShown).toBe(1);
    renderer.render(frame(review({ view: 'before', removed })), PLACEMENTS);
    expect(renderer.removedShown).toBe(0);
    renderer.render(frame(null), PLACEMENTS);
    expect(renderer.removedShown).toBe(0);
  });

  it('the created image: a solid `cv-review-in` frame with a tint', () => {
    const { editor, frame } = setup();
    const id = editor.store.project.peek()?.containers[0]?.id ?? 'I1';
    const layer = new Konva.Layer();
    const renderer = new ReviewRenderer(layer);
    renderer.render(
      frame(
        review({
          images: new Map([[id, { line: 'created', badges: ['created'] }]]),
        }),
      ),
      new Map([[id, { x: 0, y: 0, scale: 1 }]]),
    );
    const frameRect = layer
      .find('Rect')
      .find((r) => r.getAttr('stroke') === TOKENS.reviewIn);
    expect(frameRect?.getAttr('dash') ?? []).toEqual([]);
    const tint = layer
      .find('Rect')
      .find(
        (r) => r.getAttr('fill') === TOKENS.reviewIn && r.getAttr('stroke') === undefined,
      );
    expect(tint?.opacity()).toBe(TOKENS.opacity.dimmed);
  });

  it.each([0.56, 1.1])(
    'removed: the name strike is its own stroke, visible over the text, at %s of zoom',
    (zoom) => {
      const { frame } = setup();
      const layer = new Konva.Layer();
      const renderer = new ReviewRenderer(layer);
      const one = (key: string, kind: 'removed' | 'rejected') =>
        shape({
          key,
          kind,
          name: 'Banner',
          badges: [kind],
        });
      renderer.render(
        frame(review({ removed: [one('marking:M9', 'removed')] }), {
          viewport: { x: 0, y: 0, scale: zoom },
        }),
        PLACEMENTS,
      );
      const name = layer.find('Text')[0];
      const strike = layer.find('.review-strike')[0];
      const halo = layer.find('.review-strike-halo')[0];
      expect(strike?.visible()).toBe(true);
      // The strike uses the canvas line and a halo underneath, so it does not vanish over the text
      // (Konva's uses the text fill, at ~0.8 px, and vanishes into it).
      expect(strike?.getAttr('stroke')).toBe(TOKENS.line);
      expect(halo?.getAttr('stroke')).toBe(TOKENS.halo);
      expect(strike?.getAttr('strokeWidth') * zoom).toBeCloseTo(1.5);
      expect(halo?.getAttr('strokeWidth')).toBeGreaterThan(
        strike?.getAttr('strokeWidth'),
      );
      // Crosses the text: starts and ends at the x of the name and stays between its top and bottom.
      const points = strike?.getAttr('points') as number[];
      const textTop = name?.y() ?? 0;
      const textHeight = Number(name?.getAttr('fontSize') ?? 0);
      expect(points[0]).toBe(name?.x());
      expect(points[2]).toBeGreaterThan(points[0] ?? 0);
      expect(points[1]).toBeGreaterThan(textTop);
      expect(points[1]).toBeLessThan(textTop + textHeight);
      // Konva no longer draws the strike (it vanishes over the white text).
      expect(name?.getAttr('textDecoration')).toBe('');

      // Rejected name (ghost) gets no strike.
      renderer.render(
        frame(review({ ghosts: [one('rejected:M7', 'rejected')] }), {
          viewport: { x: 0, y: 0, scale: zoom },
        }),
        PLACEMENTS,
      );
      expect(layer.find('.review-strike').every((n) => !n.visible())).toBe(true);
    },
  );

  it('ghost of the rejected creation: dotted 1.5/2.5, faded, name and ✕ badge', () => {
    const { frame } = setup();
    const layer = new Konva.Layer();
    const renderer = new ReviewRenderer(layer);
    renderer.render(
      frame(
        review({
          view: 'both',
          ghosts: [
            shape({
              key: 'rejected:M7',
              kind: 'rejected',
              rect: { x: 20, y: 30, width: 120, height: 80 },
              name: 'New',
              badges: ['rejected'],
            }),
          ],
        }),
      ),
      PLACEMENTS,
    );
    const ghost = layer
      .find('Rect')
      .find((r) => r.getAttr('x') === 20 && r.getAttr('stroke') === TOKENS.line);
    expect(ghost?.getAttr('dash')).toEqual([1.5, 2.5]);
    expect(ghost?.getParent()?.opacity()).toBe(TOKENS.opacity.ancestor);
    expect(layer.find('Text').map((t) => t.getAttr('text'))).toContain('New');
    expect(layer.find('Rect').some((r) => r.getAttr('fill') === TOKENS.badge)).toBe(true);
  });

  it('the quick-review ghost keeps its look: the moved one stays dotted and faded', () => {
    const { frame } = setup();
    const layer = new Konva.Layer();
    const renderer = new ReviewRenderer(layer, 'quick');
    renderer.render(
      frame(
        review({
          view: 'after',
          ghosts: [
            shape({
              key: 'moved:M2',
              kind: 'moved',
              rect: { x: 10, y: 10, width: 100, height: 100 },
            }),
          ],
        }),
      ),
      PLACEMENTS,
    );
    const ghost = layer
      .find('Rect')
      .find((r) => r.getAttr('x') === 10 && r.getAttr('stroke') === TOKENS.line);
    expect(ghost?.getAttr('dash')).toEqual([1.5, 3]);
    expect(ghost?.getParent()?.opacity()).toBe(TOKENS.opacity.ancestor);
  });
});
