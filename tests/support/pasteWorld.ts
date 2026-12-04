// A plain (no specialization) project for the copy and paste tests of stage #3249:
// - `I1` (1000 × 800 px) at the canvas origin, scale 1; `I2` (400 × 300 px) at (1200, 0), scale 2 (footprint 800 × 600);
// - in `I1`: `A` (100,100,200×100) holding `a1` (150,120,50×50), `B` (600,100,100×100), `S` (700,300,20×20);
// - in `I2`: `C` (50,50,100×100); a container `I3` (300 × 100 px) far to the right with a marking `T` that fills it;
// - on the canvas of `PG1`: `K` (-500,0,300×100) and `BIG` (3000,3000,1200×1000).
import {
  addAnnotation,
  addContainer,
  addLayer,
  createMarking,
  settleHierarchy,
  type Marking,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';

export const rc = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

export const ids = () => {
  let n = 0;
  return { newId: () => `copy${++n}` };
};

export function getMarking(p: Project, id: string): Marking {
  const m = p.markings.find((x) => x.id === id);
  if (!m) throw new Error(`no marking ${id}`);
  return m;
}

/** Replaces one marking's fields (the model has no operation for some of them: the tests set them directly). */
export function patchMarking(p: Project, id: string, patch: Partial<Marking>): Project {
  return {
    ...p,
    markings: p.markings.map((m) => (m.id === id ? { ...m, ...patch } : m)),
  };
}

export const copiesOf = (p: Project): Marking[] =>
  p.markings.filter((m) => m.id.startsWith('copy'));

export function world(): Project {
  let p = emptyProject();
  p = addLayer(p, { id: 'L2', name: 'Glass', color: '#1E88E5' });
  p = addContainer(p, { id: 'I1', file: 'images/one.png', width: 1000, height: 800 });
  p = addContainer(p, { id: 'I2', file: 'images/two.png', width: 400, height: 300 });
  p = addContainer(p, { id: 'I3', file: 'images/three.png', width: 300, height: 100 });
  const placement = (id: string, x: number, y: number, scale: number) => ({
    ...p,
    containers: p.containers.map((c) =>
      c.id === id ? { ...c, placement: { x, y, scale } } : c,
    ),
  });
  p = placement('I1', 0, 0, 1);
  p = placement('I2', 1200, 0, 2);
  p = placement('I3', 4000, 0, 1);
  const mark = (id: string, containerId: string | null, rect: Rect) =>
    createMarking(p, { id, containerId, rect });
  p = mark('A', 'I1', rc(100, 100, 200, 100));
  p = mark('a1', 'I1', rc(150, 120, 50, 50));
  p = mark('B', 'I1', rc(600, 100, 100, 100));
  p = mark('S', 'I1', rc(700, 300, 20, 20));
  p = mark('C', 'I2', rc(50, 50, 100, 100));
  p = mark('T', 'I3', rc(0, 0, 300, 100));
  p = mark('K', null, rc(-500, 0, 300, 100));
  p = mark('BIG', null, rc(3000, 3000, 1200, 1000));
  return settleHierarchy(p);
}

/** `world()` with a free annotation (a name and two entries) on `A`. */
export function withAnnotation(p: Project): Project {
  return addAnnotation(p, {
    id: 'AN1',
    markingId: 'A',
    layerId: 'L1',
    name: 'notes',
    entries: [
      { id: 'E1', key: 'k1', value: 'v1' },
      { id: 'E2', key: 'k2', value: 'v2' },
    ],
  });
}
