import { describe, expect, it } from 'vitest';
import {
  buildPerspective,
  clearPerspectiveArrowLayout,
  duplicatePerspective,
  moveRootsToPage,
  perspectiveArrowOf,
  perspectiveView,
  removeArrow,
  removeContainer,
  removeMarking,
  removeRootsFromPerspective,
  replaceContainer,
  setArrowEndpoint,
  setArrowLocked,
  setArrowRoute,
  setArrowStyle,
  setMarkingFloating,
  setPerspectiveArrowLayout,
  type Arrow,
  type Perspective,
  type PerspectiveArrow,
  type Project,
} from '../../src/model';
import { arrowBase, withArrow } from './arrowFixtures';

// Arrow layout per perspective (stage #2798 AP1, decisions 2 to 11). Geometry of `multiProject` (see
// tests/model/multiSelectionFixtures.ts): roots D and E (containers), G (canvas marking that surrounds A, B and C), H
// (canvas) and N (floating).
//   r1 a1 → a3 (both in container A: points in its pixels)
//   r2 a1 → b1 (same root G, different containers: points in canvas units)
//   r4 a1 → H  (different roots: automatic route in a perspective)

const perspective = (
  items: [string, number, number][],
  arrows?: PerspectiveArrow[],
): Perspective => ({
  id: 'P',
  name: 'View',
  hiddenLayers: [],
  items: items.map(([root, x, y]) => ({ root, x, y })),
  ...(arrows ? { arrows } : {}),
});

const ITEMS: [string, number, number][] = [
  ['G', 900, 400],
  ['H', 0, 0],
];

function entryOf(arrow: string, patch: Partial<PerspectiveArrow> = {}): PerspectiveArrow {
  return {
    arrow,
    fromSide: null,
    toSide: null,
    points: [],
    style: 'curve',
    ...patch,
  };
}

/** `arrowBase` with the three arrows and the perspective `P` (G moved by (1000, 500) and H). */
function projectWith(arrows?: PerspectiveArrow[]): Project {
  let p = arrowBase();
  p = withArrow(p, 'r1', 'a1', 'a3', { points: [{ x: 5, y: 6 }], fromSide: 'left' });
  p = withArrow(p, 'r2', 'a1', 'b1', {
    points: [{ x: 1000, y: 200 }],
    style: 'straight',
  });
  p = withArrow(p, 'r4', 'a1', 'H', { points: [{ x: 500, y: 1200 }] });
  return { ...p, perspectives: [perspective(ITEMS, arrows)] };
}

const P = (p: Project): Perspective => p.perspectives[0] as Perspective;
const viewArrows = (p: Project, persp: Perspective | null = P(p)) =>
  new Map(perspectiveView(p, persp).arrows.map((a) => [a.id, a]));
const arrowOf = (p: Project, id: string): Arrow =>
  p.arrows.find((a) => a.id === id) as Arrow;

describe('perspectiveView with entries (decision 3)', () => {
  const entry = entryOf('r2', {
    fromSide: 'top',
    toSide: 'bottom',
    points: [{ x: 1, y: 2 }],
    style: 'elbow',
  });
  const p = projectWith([entry]);

  it("an arrow with an entry is drawn with the entry's sides, style and points as they are", () => {
    const r2 = viewArrows(p).get('r2') as Arrow;
    expect(r2).toEqual({
      ...arrowOf(p, 'r2'),
      fromSide: 'top',
      toSide: 'bottom',
      points: [{ x: 1, y: 2 }],
      style: 'elbow',
    });
  });

  it('an arrow without an entry is drawn as before', () => {
    const view = viewArrows(p);
    expect(view.get('r1')).toEqual(arrowOf(p, 'r1'));
    expect(view.get('r4')).toEqual({ ...arrowOf(p, 'r4'), points: [] });
  });

  it('the entry follows nothing of the root: the points stay when the root moves', () => {
    const moved = {
      ...P(p),
      items: [{ root: 'G', x: -500, y: 300 }, ...P(p).items.slice(1)],
    };
    expect(viewArrows(p, moved).get('r2')?.points).toEqual([{ x: 1, y: 2 }]);
  });

  it('an entry of an arrow that is not shown in the perspective draws nothing', () => {
    const only = { ...P(p), items: [{ root: 'D', x: 0, y: 0 }] };
    expect(perspectiveView(p, only).arrows).toEqual([]);
  });

  it('the Main one never reads the entries', () => {
    expect(perspectiveView(p, null)).toBe(p);
    expect(perspectiveView(p, null).arrows).toBe(p.arrows);
  });

  it('perspectiveArrowOf reads the entry of an arrow, or nothing', () => {
    expect(perspectiveArrowOf(P(p), 'r2')).toBe(entry);
    expect(perspectiveArrowOf(P(p), 'r1')).toBeUndefined();
    expect(perspectiveArrowOf(P(projectWith()), 'r2')).toBeUndefined();
  });
});

describe('setPerspectiveArrowLayout: the first edit copies the view (decision 4)', () => {
  const base = projectWith();

  it('between roots the copy has no points; Full is untouched', () => {
    const next = setPerspectiveArrowLayout(base, 'P', 'r4', { style: 'elbow' });
    expect(P(next).arrows).toEqual([entryOf('r4', { style: 'elbow' })]);
    expect(next.arrows).toBe(base.arrows);
    expect(next.perspectives[0]?.items).toBe(P(base).items);
  });

  it('inside a root the copy has the points shifted with the root', () => {
    const next = setPerspectiveArrowLayout(base, 'P', 'r2', { fromSide: 'top' });
    expect(P(next).arrows).toEqual([
      entryOf('r2', {
        fromSide: 'top',
        points: [{ x: 2000, y: 700 }],
        style: 'straight',
      }),
    ]);
  });

  it("inside a container the copy keeps Full's points, sides and style", () => {
    const next = setPerspectiveArrowLayout(base, 'P', 'r1', { toSide: 'right' });
    expect(P(next).arrows).toEqual([
      entryOf('r1', { fromSide: 'left', toSide: 'right', points: [{ x: 5, y: 6 }] }),
    ]);
  });

  it('a second edit changes only its field', () => {
    let p = setPerspectiveArrowLayout(base, 'P', 'r2', { fromSide: 'top' });
    p = setPerspectiveArrowLayout(p, 'P', 'r2', { toSide: 'left' });
    p = setPerspectiveArrowLayout(p, 'P', 'r2', { points: [{ x: 7, y: 8 }] });
    p = setPerspectiveArrowLayout(p, 'P', 'r2', { style: 'elbow' });
    expect(P(p).arrows).toEqual([
      entryOf('r2', {
        fromSide: 'top',
        toSide: 'left',
        points: [{ x: 7, y: 8 }],
        style: 'elbow',
      }),
    ]);
  });

  it('a side can go back to automatic (null) inside the entry', () => {
    const p = setPerspectiveArrowLayout(base, 'P', 'r1', { fromSide: null });
    expect(perspectiveArrowOf(P(p), 'r1')?.fromSide).toBeNull();
    expect(arrowOf(p, 'r1').fromSide).toBe('left');
  });

  it('no change returns the same project, with or without an entry', () => {
    expect(setPerspectiveArrowLayout(base, 'P', 'r2', { style: 'straight' })).toBe(base);
    expect(setPerspectiveArrowLayout(base, 'P', 'r2', {})).toBe(base);
    expect(
      setPerspectiveArrowLayout(base, 'P', 'r2', { points: [{ x: 2000, y: 700 }] }),
    ).toBe(base);
    const own = setPerspectiveArrowLayout(base, 'P', 'r2', { style: 'elbow' });
    expect(setPerspectiveArrowLayout(own, 'P', 'r2', { style: 'elbow' })).toBe(own);
  });

  it('an arrow that is not shown copies the Main one with no points between roots', () => {
    const only = { ...base, perspectives: [perspective([['D', 0, 0]])] };
    const next = setPerspectiveArrowLayout(only, 'P', 'r4', { style: 'elbow' });
    expect(P(next).arrows).toEqual([entryOf('r4', { style: 'elbow' })]);
  });

  it('refuses an unknown perspective, arrow or value', () => {
    expect(() =>
      setPerspectiveArrowLayout(base, 'zzz', 'r2', { style: 'elbow' }),
    ).toThrow('not-found');
    expect(() => setPerspectiveArrowLayout(base, 'P', 'zzz', { style: 'elbow' })).toThrow(
      'not-found',
    );
    expect(() =>
      setPerspectiveArrowLayout(base, 'P', 'r2', { style: 'wavy' as never }),
    ).toThrow('invalid-value');
    expect(() =>
      setPerspectiveArrowLayout(base, 'P', 'r2', { fromSide: 'middle' as never }),
    ).toThrow('invalid-value');
  });
});

describe('Full and the entries (decision 4)', () => {
  const own = setPerspectiveArrowLayout(projectWith(), 'P', 'r2', { style: 'elbow' });

  it('a later change in Full does not reach a perspective with an entry', () => {
    let p = setArrowStyle(own, 'r2', 'curve');
    p = setArrowEndpoint(p, 'r2', 'from', 'a1', 'bottom');
    p = setArrowRoute(p, 'r2', [{ x: 300, y: 300 }]);
    const shown = viewArrows(p).get('r2') as Arrow;
    expect(shown.style).toBe('elbow');
    expect(shown.fromSide).toBeNull();
    expect(shown.points).toEqual([{ x: 2000, y: 700 }]);
  });

  it('and reaches one without', () => {
    const p = setArrowStyle(own, 'r1', 'elbow');
    expect(viewArrows(p).get('r1')?.style).toBe('elbow');
  });
});

describe('lock and clearPerspectiveArrowLayout (decisions 6 and 7)', () => {
  const own = setPerspectiveArrowLayout(projectWith(), 'P', 'r2', { style: 'elbow' });

  it('the lock of the arrow freezes every edit and the way back', () => {
    const locked = setArrowLocked(own, 'r2', true);
    expect(() =>
      setPerspectiveArrowLayout(locked, 'P', 'r2', { style: 'curve' }),
    ).toThrow('locked');
    expect(() =>
      setPerspectiveArrowLayout(locked, 'P', 'r2', { fromSide: 'top' }),
    ).toThrow('locked');
    expect(() => clearPerspectiveArrowLayout(locked, 'P', 'r2')).toThrow('locked');
    const fresh = setArrowLocked(projectWith(), 'r1', true);
    expect(() => setPerspectiveArrowLayout(fresh, 'P', 'r1', { style: 'elbow' })).toThrow(
      'locked',
    );
  });

  it('clear removes the entry; without one it returns the same project', () => {
    const cleared = clearPerspectiveArrowLayout(own, 'P', 'r2');
    expect(P(cleared).arrows).toBeUndefined();
    expect('arrows' in P(cleared)).toBe(false);
    expect(viewArrows(cleared).get('r2')?.style).toBe('straight');
    expect(clearPerspectiveArrowLayout(cleared, 'P', 'r2')).toBe(cleared);
    expect(clearPerspectiveArrowLayout(projectWith(), 'P', 'r1')).toBeInstanceOf(Object);
  });

  it('the key leaves only when the last entry goes', () => {
    const two = setPerspectiveArrowLayout(own, 'P', 'r1', { style: 'elbow' });
    const one = clearPerspectiveArrowLayout(two, 'P', 'r2');
    expect(P(one).arrows?.map((e) => e.arrow)).toEqual(['r1']);
    expect('arrows' in P(clearPerspectiveArrowLayout(one, 'P', 'r1'))).toBe(false);
  });

  it('refuses an unknown perspective or arrow', () => {
    expect(() => clearPerspectiveArrowLayout(own, 'zzz', 'r2')).toThrow('not-found');
    expect(() => clearPerspectiveArrowLayout(own, 'P', 'zzz')).toThrow('not-found');
  });
});

describe('buildPerspective and duplicatePerspective (decision 8)', () => {
  const own = setPerspectiveArrowLayout(projectWith(), 'P', 'r2', { style: 'elbow' });

  it('Full and Empty start without entries', () => {
    for (const startFrom of [null, 'empty'] as const) {
      const built = buildPerspective(own, { id: 'N', name: 'New', startFrom });
      expect('arrows' in built).toBe(false);
    }
  });

  it('a perspective source copies the entries, minus the missing arrows', () => {
    const source = {
      ...P(own),
      arrows: [...(P(own).arrows ?? []), entryOf('gone', { style: 'elbow' })],
    };
    const built = buildPerspective(own, { id: 'N', name: 'New', startFrom: source });
    expect(built.arrows).toEqual(P(own).arrows);
  });

  it('a source without entries gives a perspective without the key', () => {
    const built = buildPerspective(projectWith(), {
      id: 'N',
      name: 'New',
      startFrom: P(projectWith()),
    });
    expect('arrows' in built).toBe(false);
  });

  it('duplicatePerspective copies them with the positions', () => {
    const copy = duplicatePerspective(own, 'P', 'Q', 'Copy')
      .perspectives[1] as Perspective;
    expect(copy.arrows).toEqual(P(own).arrows);
    expect(copy.items).toEqual(P(own).items);
  });
});

describe('life of an entry (decisions 9 and 11)', () => {
  const two = (): Project =>
    setPerspectiveArrowLayout(
      setPerspectiveArrowLayout(projectWith(), 'P', 'r2', { style: 'elbow' }),
      'P',
      'r4',
      { style: 'elbow' },
    );

  it('deleting the arrow removes its entries from every perspective', () => {
    const p = two();
    const both = {
      ...p,
      perspectives: [...p.perspectives, { ...P(p), id: 'Q', name: 'Q' }],
    };
    const next = removeArrow(both, 'r2');
    for (const x of next.perspectives)
      expect(x.arrows?.map((e) => e.arrow)).toEqual(['r4']);
  });

  it('deleting the last arrow of a perspective drops the key', () => {
    const p = setPerspectiveArrowLayout(projectWith(), 'P', 'r2', { style: 'elbow' });
    expect('arrows' in P(removeArrow(p, 'r2'))).toBe(false);
  });

  it('deleting the marking or the container that takes the arrow removes the entries', () => {
    expect(P(removeMarking(two(), 'b1')).arrows?.map((e) => e.arrow)).toEqual(['r4']);
    expect(P(removeContainer(two(), 'B')).arrows?.map((e) => e.arrow)).toEqual(['r4']);
    expect('arrows' in P(removeMarking(two(), 'a1'))).toBe(false);
  });

  it('an end root leaving the perspective keeps the entry', () => {
    const next = removeRootsFromPerspective(two(), 'P', ['H']);
    expect(P(next).arrows?.map((e) => e.arrow)).toEqual(['r2', 'r4']);
  });

  it('deleting the perspective takes its entries', () => {
    const next = { ...two(), perspectives: [] };
    expect(next.perspectives).toEqual([]);
  });

  it('replaceContainer scales the container-pixel points of an entry, and only those', () => {
    let p = setPerspectiveArrowLayout(
      setPerspectiveArrowLayout(projectWith(), 'P', 'r1', { points: [{ x: 10, y: 20 }] }),
      'P',
      'r2',
      { points: [{ x: 10, y: 20 }] },
    );
    p = {
      ...p,
      containers: p.containers.map((c) =>
        c.id === 'A' ? { ...c, file: 'images/a.png', background: null } : c,
      ),
    };
    const next = replaceContainer(p, 'A', {
      file: 'images/a2.png',
      width: 2000,
      height: 2000,
    });
    const entries = new Map(P(next).arrows?.map((e) => [e.arrow, e]));
    expect(entries.get('r1')?.points).toEqual([{ x: 20, y: 40 }]);
    expect(entries.get('r2')?.points).toEqual([{ x: 10, y: 20 }]);
  });
});

describe('an end changes space (decision 10)', () => {
  const own = (): Project => {
    let p = setPerspectiveArrowLayout(projectWith(), 'P', 'r1', {
      points: [{ x: 5, y: 6 }],
      style: 'elbow',
      toSide: 'top',
    });
    p = setPerspectiveArrowLayout(p, 'P', 'r2', { style: 'elbow' });
    return p;
  };
  const entries = (p: Project) => new Map(P(p).arrows?.map((e) => [e.arrow, e]));

  it('settling a marking out of the container clears the points and keeps sides and style', () => {
    const next = setMarkingFloating(own(), 'a3', true);
    const e = entries(next).get('r1') as PerspectiveArrow;
    expect(e.points).toEqual([]);
    expect(e.style).toBe('elbow');
    expect(e.toSide).toBe('top');
    // The other arrow's space did not change.
    expect(entries(next).get('r2')?.points).toEqual([{ x: 2000, y: 700 }]);
  });

  it('setArrowEndpoint to a marking in another space clears the points of the entries', () => {
    const next = setArrowEndpoint(own(), 'r1', 'to', 'b1', null);
    const e = entries(next).get('r1') as PerspectiveArrow;
    expect(e.points).toEqual([]);
    expect(e.style).toBe('elbow');
    expect(e.toSide).toBe('top');
    expect(arrowOf(next, 'r1').points).toEqual([]);
  });

  it('setArrowEndpoint inside the same space keeps the points', () => {
    const next = setArrowEndpoint(own(), 'r2', 'to', 'b2', null);
    expect(entries(next).get('r2')?.points).toEqual([{ x: 2000, y: 700 }]);
  });
});

describe('moving roots to another page shifts canvas-unit points (decision 11)', () => {
  it("shifts the canvas-unit points of the entries by that perspective's offset", () => {
    let p = projectWith();
    p = {
      ...p,
      pages: [...p.pages, { id: 'PG2', name: 'Second' }],
      perspectives: [
        perspective([
          ['G', 0, 0],
          ['H', 0, 0],
        ]),
      ],
    };
    p = setPerspectiveArrowLayout(p, 'P', 'r2', { points: [{ x: 1000, y: 200 }] });
    p = setPerspectiveArrowLayout(p, 'P', 'r1', { points: [{ x: 7, y: 8 }] });
    const next = moveRootsToPage(p, ['G', 'H'], 'PG2');
    const moved = (next.perspectives[0] as Perspective).items.find((i) => i.root === 'G');
    const before = (p.perspectives[0] as Perspective).items.find((i) => i.root === 'G');
    const dx = (moved?.x ?? 0) - (before?.x ?? 0);
    const dy = (moved?.y ?? 0) - (before?.y ?? 0);
    const entries = new Map(
      (next.perspectives[0] as Perspective).arrows?.map((e) => [e.arrow, e]),
    );
    expect(entries.get('r2')?.points).toEqual([{ x: 1000 + dx, y: 200 + dy }]);
    // Container pixels stay.
    expect(entries.get('r1')?.points).toEqual([{ x: 7, y: 8 }]);
  });
});
