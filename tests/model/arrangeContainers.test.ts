// `arrangeContainers` (stage #4002, E2, decision 35): the grid layout of the containers of a page.
import { describe, expect, it } from 'vitest';
import {
  addBackgroundContainer,
  createPage,
  arrangeContainers,
  createArrow,
  createMarking,
  imageCanvasRect,
  setImageLocked,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

const SIZES: [string, number, number][] = [
  ['A', 100, 50],
  ['B', 300, 80],
  ['C', 120, 200],
  ['D', 90, 60],
  ['E', 150, 40],
  ['F', 80, 120],
];

/** Six containers of different sizes at scale 1, one row, far apart so none overlaps. */
function sixContainers(): Project {
  let p = emptyProject();
  SIZES.forEach(([id, width, height], i) => {
    p = addBackgroundContainer(p, { id, width, height, background: '#FFFFFF' });
    p = {
      ...p,
      containers: p.containers.map((c) =>
        c.id === id ? { ...c, placement: { x: i * 1000, y: 0, scale: 1 } } : c,
      ),
    };
  });
  return p;
}

const at = (p: Project, id: string) => {
  const c = p.containers.find((x) => x.id === id)!;
  return { x: c.placement.x, y: c.placement.y, scale: c.placement.scale };
};

describe('arrangeContainers', () => {
  it('lays 6 containers in 3 columns, row-major, by the widest of each column and the tallest of each row', () => {
    const p = arrangeContainers(sixContainers(), {
      containers: ['A', 'B', 'C', 'D', 'E', 'F'],
      columns: 3,
      gap: 10,
      origin: { x: 5, y: 7 },
    });
    // Column widths: max(100, 90)=100, max(300, 150)=300, max(120, 80)=120. Row heights: max(50, 80, 200)=200, max(60, 40, 120)=120.
    expect(at(p, 'A')).toEqual({ x: 5, y: 7, scale: 1 });
    expect(at(p, 'B')).toEqual({ x: 115, y: 7, scale: 1 });
    expect(at(p, 'C')).toEqual({ x: 425, y: 7, scale: 1 });
    expect(at(p, 'D')).toEqual({ x: 5, y: 217, scale: 1 });
    expect(at(p, 'E')).toEqual({ x: 115, y: 217, scale: 1 });
    expect(at(p, 'F')).toEqual({ x: 425, y: 217, scale: 1 });
  });

  it('follows the given order, not the order of the project', () => {
    const p = arrangeContainers(sixContainers(), {
      containers: ['F', 'E'],
      columns: 2,
      gap: 0,
      origin: { x: 0, y: 500 },
    });
    expect(at(p, 'F')).toMatchObject({ x: 0, y: 500 });
    expect(at(p, 'E')).toMatchObject({ x: 80, y: 500 });
    expect(at(p, 'A')).toEqual(at(sixContainers(), 'A'));
  });

  it('defaults to a gap of 200 and to the first container as the origin', () => {
    const p = arrangeContainers(sixContainers(), { containers: ['B', 'A'], columns: 2 });
    expect(at(p, 'B')).toMatchObject({ x: 1000, y: 0 });
    expect(at(p, 'A')).toMatchObject({ x: 1500, y: 0 });
  });

  it('counts the displayed size (scale) in the cells', () => {
    let p = sixContainers();
    p = {
      ...p,
      containers: p.containers.map((c) =>
        c.id === 'A' ? { ...c, placement: { ...c.placement, scale: 2 } } : c,
      ),
    };
    const out = arrangeContainers(p, {
      containers: ['A', 'D'],
      columns: 1,
      gap: 10,
      origin: { x: 0, y: 0 },
    });
    expect(at(out, 'D')).toMatchObject({ x: 0, y: 110 });
    expect(at(out, 'A').scale).toBe(2);
  });

  it('leaves no overlap among the arranged containers', () => {
    const p = arrangeContainers(sixContainers(), {
      containers: ['A', 'B', 'C', 'D', 'E', 'F'],
      columns: 2,
      gap: 0,
    });
    const rects = p.containers.map((c) => imageCanvasRect(c, c.placement));
    rects.forEach((a, i) =>
      rects.forEach((b, j) => {
        if (i < j) {
          const apart =
            a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y;
          expect(apart).toBe(true);
        }
      }),
    );
  });

  it('keeps the ends of the arrows: they still point at the same markings', () => {
    let p = sixContainers();
    const rect = { x: 0, y: 0, width: 10, height: 10 };
    p = createMarking(p, { id: 'MA', containerId: 'A', rect });
    p = createMarking(p, { id: 'MB', containerId: 'B', rect });
    p = createArrow(p, { id: 'R1', from: 'MA', to: 'MB', name: 'next' });
    const out = arrangeContainers(p, { containers: ['A', 'B'], columns: 1 });
    expect(out.arrows).toEqual(p.arrows);
    expect(out.markings).toEqual(p.markings);
    expect(at(out, 'B').y).toBeGreaterThan(at(p, 'B').y - 1);
  });

  it('changes nothing when the containers are already there', () => {
    const once = arrangeContainers(sixContainers(), {
      containers: ['A', 'B', 'C'],
      columns: 3,
    });
    expect(arrangeContainers(once, { containers: ['A', 'B', 'C'], columns: 3 })).toBe(
      once,
    );
  });

  it('refuses a repeated container', () => {
    expect(() =>
      arrangeContainers(sixContainers(), { containers: ['A', 'A'], columns: 2 }),
    ).toThrow(expect.objectContaining({ code: 'invalid-arguments' }));
  });

  it('refuses a container of another page', () => {
    let p = createPage(sixContainers(), { id: 'PG2', name: 'Page 2' });
    p = addBackgroundContainer(p, {
      id: 'Z',
      width: 10,
      height: 10,
      background: '#FFFFFF',
      pageId: 'PG2',
    });
    expect(() => arrangeContainers(p, { containers: ['A', 'Z'], columns: 2 })).toThrow(
      expect.objectContaining({ code: 'invalid-arguments' }),
    );
    expect(() =>
      arrangeContainers(p, { containers: ['A'], columns: 1, pageId: 'PG2' }),
    ).toThrow(expect.objectContaining({ code: 'invalid-arguments' }));
  });

  it('refuses a locked container, as update_container does', () => {
    const p = setImageLocked(sixContainers(), 'B', true);
    expect(() => arrangeContainers(p, { containers: ['A', 'B'], columns: 2 })).toThrow(
      expect.objectContaining({ code: 'locked' }),
    );
  });

  it('refuses a layout that would land over a container outside the list', () => {
    expect(() =>
      arrangeContainers(sixContainers(), {
        containers: ['A'],
        columns: 1,
        origin: { x: 950, y: 0 },
      }),
    ).toThrow(expect.objectContaining({ code: 'image-overlap' }));
  });

  it('refuses empty lists, bad columns and a negative gap', () => {
    const p = sixContainers();
    for (const args of [
      { containers: [], columns: 1 },
      { containers: ['A'], columns: 0 },
      { containers: ['A'], columns: 1.5 },
      { containers: ['A'], columns: 1, gap: -1 },
    ]) {
      expect(() => arrangeContainers(p, args)).toThrow(
        expect.objectContaining({ code: 'invalid-arguments' }),
      );
    }
  });
});
