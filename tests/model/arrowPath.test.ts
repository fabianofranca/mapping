import { describe, expect, it } from 'vitest';
import {
  curvePath,
  headDirection,
  headPoints,
  isHollowMarker,
  markerPoints,
  pathBehindMarkers,
  pathMidpoint,
  startDirection,
  trimPathEnd,
  type ArrowLook,
} from '../../src/model';

// The stroke geometry moved from the canvas (stage #4306, MV1, decision 5). The canvas tests
// (`tests/canvas/arrowGeometry.test.ts`) keep checking it through the re-exports; these read it from the model.

const look = (over: Partial<ArrowLook> = {}): ArrowLook => ({
  line: 'solid',
  start: 'none',
  end: 'arrow',
  color: null,
  ...over,
});

describe('the arrow stroke geometry in the model', () => {
  it('the curve starts and ends on the route points, with the middle on a sample', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 100, y: 40 };
    const { path, mids } = curvePath([a, b], 'right', 'left');
    expect(path[0]).toEqual(a);
    expect(path[path.length - 1]).toEqual(b);
    expect(mids).toHaveLength(1);
    expect(path).toContainEqual(mids[0]);
  });

  it('the middle of a polyline is halfway along its length', () => {
    expect(
      pathMidpoint([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 30 },
      ]),
    ).toEqual({ x: 10, y: 10 });
    expect(pathMidpoint([])).toEqual({ x: 0, y: 0 });
  });

  it('the directions follow the first and last distinct points', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    expect(headDirection(path)).toEqual({ x: 0, y: 1 });
    expect(startDirection(path)).toEqual({ x: -1, y: 0 });
  });

  it('trims the end by length and keeps the first point of a path that is too short', () => {
    expect(
      trimPathEnd(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        4,
      ),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 6, y: 0 },
    ]);
    expect(
      trimPathEnd(
        [
          { x: 0, y: 0 },
          { x: 3, y: 0 },
        ],
        10,
      ),
    ).toEqual([{ x: 0, y: 0 }]);
  });

  it('the head is a triangle of the length and 0.9 of it wide, tip first', () => {
    expect(headPoints({ x: 10, y: 0 }, { x: 1, y: 0 }, 10)).toEqual([
      10, 0, 0, 4.5, 0, -4.5,
    ]);
  });

  it('markers: a dot is [x, y, radius] behind the tip; open-arrow is the V; a diamond has four points', () => {
    const tip = { x: 10, y: 0 };
    const dir = { x: 1, y: 0 };
    expect(markerPoints('dot', tip, dir, 10)).toEqual([5, 0, 5]);
    expect(markerPoints('open-arrow', tip, dir, 10)).toEqual([0, 4.5, 10, 0, 0, -4.5]);
    expect(markerPoints('diamond', tip, dir, 10)).toHaveLength(8);
    expect(markerPoints('arrow', tip, dir, 10)).toEqual(headPoints(tip, dir, 10));
    expect(isHollowMarker('hollow-triangle')).toBe(true);
    expect(isHollowMarker('arrow')).toBe(false);
  });

  it('leaves out the stretch each marker covers, at both ends', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    expect(pathBehindMarkers(path, look(), 10)).toEqual([
      { x: 0, y: 0 },
      { x: 91, y: 0 },
    ]);
    expect(pathBehindMarkers(path, look({ start: 'diamond', end: 'none' }), 10)).toEqual([
      { x: 10, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(pathBehindMarkers(path, look({ end: 'open-arrow' }), 10)).toEqual(path);
    expect(pathBehindMarkers(path, look({ end: 'dot' }), 10)).toEqual([
      { x: 0, y: 0 },
      { x: 95, y: 0 },
    ]);
  });
});
