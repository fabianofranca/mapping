import { describe, expect, it } from 'vitest';
import {
  LABEL_PLACES,
  placeReviewLabels,
  type LabelRequest,
  type PlacedLabel,
} from '../../src/canvas/reviewLabels';
import type { Rect } from '../../src/model';

// Placement of the review labels (stage #3206, RV3, decision 6): pure, screen px. The guarantee
// under test: a placed label intersects no obstacle and no other placed label.

const LABEL = { width: 60, height: 14 };
const ANCHOR: Rect = { x: 300, y: 300, width: 200, height: 100 };

function request(
  partial: Partial<LabelRequest> & Pick<LabelRequest, 'key'>,
): LabelRequest {
  return {
    anchor: ANCHOR,
    size: LABEL,
    places: LABEL_PLACES,
    container: null,
    ...partial,
  };
}

function overlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function box(label: PlacedLabel): Rect {
  return { x: label.x, y: label.y, width: label.width, height: LABEL.height };
}

/** Every placed rectangle clears every obstacle and every other placed rectangle. */
function expectNoOverlap(
  placed: readonly PlacedLabel[],
  obstacles: readonly Rect[],
): void {
  placed.forEach((label, i) => {
    for (const obstacle of obstacles) expect(overlap(box(label), obstacle)).toBe(false);
    for (const other of placed.slice(i + 1)) {
      expect(overlap(box(label), box(other))).toBe(false);
    }
  });
}

/** The four places of ANCHOR at step 0 (the label's own rectangle, 2 px off the edge). */
const TOP_START: Rect = { x: 300, y: 300 - 2 - 14, ...LABEL };
const BOTTOM_START: Rect = { x: 300, y: 400 + 2, ...LABEL };
const TOP_END: Rect = { x: 500 - 60, y: 300 - 2 - 14, ...LABEL };
const BOTTOM_END: Rect = { x: 500 - 60, y: 400 + 2, ...LABEL };

describe('placeReviewLabels', () => {
  it('a free label takes top-start, outside its rectangle', () => {
    const [label] = placeReviewLabels([], [request({ key: 'a' })]);
    expect(box(label!)).toEqual(TOP_START);
    expect(label?.truncated).toBe(false);
  });

  it('a removed one under a created name with the same top-left corner gets bottom-start', () => {
    const created = request({ key: 'created', places: ['top-start'] });
    const removed = request({ key: 'removed' });
    const placed = placeReviewLabels([], [created, removed]);
    expect(box(placed[0]!)).toEqual(TOP_START);
    expect(box(placed[1]!)).toEqual(BOTTOM_START);
    expectNoOverlap(placed, []);
  });

  it('with bottom-start taken too, it goes to top-end', () => {
    const placed = placeReviewLabels(
      [BOTTOM_START],
      [request({ key: 'created', places: ['top-start'] }), request({ key: 'removed' })],
    );
    expect(box(placed[1]!)).toEqual(TOP_END);
    expectNoOverlap(placed, [BOTTOM_START]);
  });

  it('with the first three taken it goes to bottom-end', () => {
    const placed = placeReviewLabels(
      [TOP_START, BOTTOM_START, TOP_END],
      [request({ key: 'removed' })],
    );
    expect(box(placed[0]!)).toEqual(BOTTOM_END);
  });

  it('all four places taken: it steps outward along a side and overlaps nothing', () => {
    const taken = [TOP_START, BOTTOM_START, TOP_END, BOTTOM_END];
    const [label] = placeReviewLabels(taken, [request({ key: 'removed' })]);
    expect(label?.truncated).toBe(false);
    expect(label?.width).toBe(LABEL.width);
    // Stepped away from the rectangle, one label height per step, never back inside.
    expect(box(label!).y < TOP_START.y || box(label!).y > BOTTOM_START.y).toBe(true);
    expectNoOverlap([label!], taken);
  });

  it('all four places and their steps taken: it goes outside the container margin', () => {
    const container: Rect = { x: 200, y: 250, width: 500, height: 200 };
    // A wall across the whole width above and below the anchor, on every stepped place.
    const wallTop: Rect = { x: 0, y: 200, width: 1000, height: 100 };
    const wallBottom: Rect = { x: 0, y: 400, width: 1000, height: 100 };
    const [label] = placeReviewLabels(
      [wallTop, wallBottom],
      [request({ key: 'removed', container })],
    );
    expect(label?.truncated).toBe(false);
    expect(
      box(label!).y + LABEL.height <= container.y ||
        box(label!).y >= container.y + container.height,
    ).toBe(true);
    expectNoOverlap([label!], [wallTop, wallBottom]);
  });

  it('a badge on a candidate place makes it not free: the label goes to the next one', () => {
    // The `+` badge (16 px) at the top-end corner overlaps top-end; here it also sits on top-start.
    const badgeOnTopStart: Rect = { x: 310, y: 290, width: 16, height: 16 };
    const [label] = placeReviewLabels([badgeOnTopStart], [request({ key: 'removed' })]);
    expect(box(label!)).toEqual(BOTTOM_START);
    expectNoOverlap([label!], [badgeOnTopStart]);

    const badgeOnBottomStart: Rect = { x: 300, y: 402, width: 16, height: 16 };
    const [next] = placeReviewLabels(
      [badgeOnTopStart, badgeOnBottomStart],
      [request({ key: 'removed' })],
    );
    expect(box(next!)).toEqual(TOP_END);
  });

  it('a created name above its rectangle is an obstacle for a removed label', () => {
    const placed = placeReviewLabels(
      [],
      [
        request({ key: 'created', places: ['top-start'] }),
        request({ key: 'removed', places: ['top-start', 'bottom-start'] }),
      ],
    );
    expect(overlap(box(placed[0]!), box(placed[1]!))).toBe(false);
  });

  it('two removed ones never overlap, even with the same anchor', () => {
    const placed = placeReviewLabels(
      [],
      [
        request({ key: 'one' }),
        request({ key: 'two' }),
        request({ key: 'three' }),
        request({ key: 'four' }),
        request({ key: 'five' }),
      ],
    );
    expect(placed).toHaveLength(5);
    expectNoOverlap(placed, []);
    expect(placed.map((p) => p.key)).toEqual(['one', 'two', 'three', 'four', 'five']);
  });

  it('truncation happens only as the last resort and the label ends within its free run', () => {
    // Top-start is half free (30 px run before a header); the other seven places and the margin
    // are blocked by tall obstacles.
    const header: Rect = { x: 330, y: 284, width: 100, height: 14 };
    const blockers: Rect[] = [
      { x: 0, y: 300, width: 2000, height: 1000 }, // everything below the top-start row
      { x: 0, y: -1000, width: 2000, height: 1282 }, // everything above
      { x: 330, y: 284, width: 1670, height: 14 }, // the row to the right of the free run
    ];
    const [label] = placeReviewLabels(
      [header, ...blockers],
      [request({ key: 'removed', size: { width: 160, height: 14 } })],
    );
    expect(label?.truncated).toBe(true);
    expect(label?.width).toBeLessThan(160);
    expect(label?.width).toBeGreaterThan(0);
    expectNoOverlap([label!], [header, ...blockers]);
  });

  it('a label with no free run anywhere still never overlaps: it goes above everything', () => {
    // A solid block around the anchor, bigger than every step and margin the search tries.
    const block: Rect = { x: -5000, y: -5000, width: 10000, height: 10000 };
    const [label] = placeReviewLabels(
      [block],
      [
        request({
          key: 'removed',
          container: { x: 200, y: 250, width: 500, height: 200 },
        }),
      ],
    );
    expectNoOverlap([label!], [block]);
  });

  it('returns one result per request, in order, and does not mutate the input', () => {
    const obstacles: readonly Rect[] = Object.freeze([TOP_START]);
    const requests = [request({ key: 'x' }), request({ key: 'y' })];
    const placed = placeReviewLabels(obstacles, requests);
    expect(placed.map((p) => p.key)).toEqual(['x', 'y']);
    expect(obstacles).toEqual([TOP_START]);
  });

  it('is deterministic: the same input gives the same positions', () => {
    const requests = [
      request({ key: 'a' }),
      request({ key: 'b' }),
      request({ key: 'c' }),
    ];
    expect(placeReviewLabels([], requests)).toEqual(placeReviewLabels([], requests));
  });

  it('never overlaps in 200 random scenes of anchors, headers and badges', () => {
    // A small seeded generator keeps the scenes the same on every run.
    let seed = 20261202;
    const next = (max: number): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return Math.floor((seed / 4294967296) * max);
    };
    for (let scene = 0; scene < 200; scene++) {
      const obstacles: Rect[] = Array.from({ length: next(40) }, () => ({
        x: next(600),
        y: next(400),
        width: 8 + next(120),
        height: 8 + next(30),
      }));
      const requests = Array.from({ length: 1 + next(12) }, (_, i) =>
        request({
          key: `r${i}`,
          anchor: {
            x: next(500),
            y: 60 + next(300),
            width: 30 + next(200),
            height: 30 + next(120),
          },
          size: { width: 20 + next(120), height: 14 },
          places: i % 3 === 0 ? ['top-start'] : LABEL_PLACES,
          container: i % 2 === 0 ? { x: 0, y: 20, width: 700, height: 460 } : null,
        }),
      );
      const placed = placeReviewLabels(obstacles, requests);
      expectNoOverlap(placed, obstacles);
      placed.forEach((label, i) => {
        expect(label.width).toBeLessThanOrEqual(requests[i]!.size.width);
        expect(label.width).toBeGreaterThan(0);
        if (!label.truncated) expect(label.width).toBe(requests[i]!.size.width);
      });
    }
  });
});
