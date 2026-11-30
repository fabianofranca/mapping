import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createMarking,
  layoutChanged,
  layoutDelta,
  layoutTrees,
  moveMarking,
  removeMarking,
  setMarkingAnchor,
  setMarkingRect,
  setFieldValue,
  setProjectDirection,
  setProjectDrawingAxis,
  type Project,
  type Rect,
} from '../../src/model';
import { int, pick, rng } from './proposalFuzzSupport';
import {
  addSized,
  libraryWith,
  rectOf,
  sizeBase,
  sizeCatalog,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// The trees whose inputs changed (stage #3136, MZ1, decision 9): `layoutDelta` names the roots of the
// materialized trees to lay out again, by identity of the markings, annotations, specializations and containers.

const std: SizeLibrary = { catalog: sizeCatalog, base: sizeBase };
const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const full = (lib: SizeLibrary, p: Project): Project =>
  layoutTrees(p, lib.catalog, approximateMeasurer).project;
const roots = (before: Project, after: Project): string[] =>
  [...layoutDelta(before, after)].sort();

/** Two trees (box `B1` with a label, box `B2` with a label), a loose label `F` and an observation `O`. */
function scene(): Project {
  let p = createMarking(std.base, {
    id: 'O',
    containerId: 'I1',
    rect: r(600, 500, 300, 250),
  });
  p = addSized(std, p, 'B1', 'box', r(20, 20, 10, 10));
  p = addSized(std, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B1' });
  p = addSized(std, p, 'B2', 'box', r(300, 20, 10, 10));
  p = addSized(std, p, 'L2', 'label', r(308, 28, 5, 5), { parentId: 'B2' });
  p = addSized(std, p, 'F', 'label', r(20, 300, 5, 5));
  p = addSized(std, p, 'IN', 'label', r(620, 520, 5, 5), { parentId: 'O' });
  return full(std, p);
}

describe('layoutDelta: each input of decision 9 marks its tree', () => {
  const base = scene();

  it('marks nothing for the same project', () => {
    expect(roots(base, base)).toEqual([]);
  });

  it('a value of a member marks the root of its tree', () => {
    expect(roots(base, setFieldValue(base, 'A_L1', 'text', 'changed'))).toEqual(['B1']);
    expect(roots(base, setFieldValue(base, 'A_B2', 'padding', 3))).toEqual(['B2']);
    expect(roots(base, setFieldValue(base, 'A_F', 'text', 'x'))).toEqual(['F']);
  });

  it('a parent change marks the tree that lost the child and the one that got it', () => {
    const moved: Project = {
      ...base,
      markings: base.markings.map((m) => (m.id === 'L1' ? { ...m, parentId: 'B2' } : m)),
    };
    expect(roots(base, moved)).toEqual(['B1', 'B2']);
  });

  it('a new member, a removed member and a different order mark the tree', () => {
    const added = addSized(std, base, 'L3', 'label', r(40, 28, 5, 5), { parentId: 'B1' });
    expect(roots(base, added)).toEqual(['B1']);
    expect(roots(added, removeMarking(added, 'L3'))).toEqual(['B1']);
    const swapped: Project = {
      ...added,
      markings: [...added.markings].sort((a, b) =>
        a.id === 'L3' ? -1 : b.id === 'L3' ? 1 : 0,
      ),
    };
    expect(roots(added, swapped)).toEqual(['B1']);
  });

  it('the position of the root marks the tree', () => {
    expect(roots(base, moveMarking(base, 'B2', 5, 5))).toEqual(['B2']);
  });

  it('the container size and density mark the trees of the container', () => {
    const wider: Project = {
      ...base,
      containers: base.containers.map((c) => ({ ...c, width: c.width + 10 })),
    };
    expect(roots(base, wider)).toEqual(['B1', 'B2', 'F', 'IN']);
    const dense: Project = {
      ...base,
      containers: base.containers.map((c) => ({ ...c, density: 2 })),
    };
    expect(roots(base, dense)).toEqual(['B1', 'B2', 'F', 'IN']);
  });

  it('a change of the observation parent box marks the tree under it', () => {
    expect(roots(base, setMarkingRect(base, 'O', r(600, 500, 280, 250)))).toEqual(['IN']);
  });

  it('a library version change marks the trees of that library', () => {
    const bumped: Project = {
      ...base,
      specializations: base.specializations.map((s) => ({
        ...s,
        spec: s.spec === null ? s.spec : { ...s.spec, version: s.spec.version + 1 },
      })),
    };
    expect(roots(base, bumped)).toEqual(['B1', 'B2', 'F', 'IN']);
  });

  it('the project direction and drawing mode mark every tree', () => {
    const all = ['B1', 'B2', 'F', 'IN'];
    expect(roots(base, setProjectDirection(base, 'rtl'))).toEqual(all);
    expect(roots(base, setProjectDrawingAxis(base, 'theme', 'dark'))).toEqual(all);
  });

  it('a change of the box of an anchor target marks the trees anchored to it', () => {
    const anchored = setMarkingAnchor(base, 'F', {
      to: 'O',
      side: 'top',
      align: 'center',
    });
    expect(roots(anchored, setMarkingRect(anchored, 'O', r(600, 500, 280, 250)))).toEqual(
      ['F', 'IN'],
    );
  });

  it('a change outside every tree marks none', () => {
    const outside = createMarking(base, {
      id: 'O2',
      containerId: 'I1',
      rect: r(5, 700, 40, 40),
    });
    expect(roots(base, outside)).toEqual([]);
    const renamed: Project = {
      ...base,
      markings: base.markings.map((m) => (m.id === 'O' ? { ...m, name: 'renamed' } : m)),
    };
    expect(roots(base, renamed)).toEqual([]);
  });
});

describe('layoutChanged equals laying out the marked trees of the new project', () => {
  const base = scene();

  it('on a value edit', () => {
    const after = setFieldValue(base, 'A_L1', 'text', 'a much longer text for the label');
    const result = layoutChanged(base, after, std.catalog, approximateMeasurer).project;
    expect(result).toEqual(
      layoutTrees(after, std.catalog, approximateMeasurer, [...layoutDelta(base, after)])
        .project,
    );
    expect(rectOf(result, 'L2').x).toBe(rectOf(base, 'L2').x);
    expect(rectOf(result, 'B1').width).toBeGreaterThan(rectOf(base, 'B1').width);
  });

  it('laid out in full, the project does not move (an edit that changes nothing)', () => {
    const after = setFieldValue(base, 'A_L1', 'text', 'Label');
    const same = layoutChanged(base, after, std.catalog, approximateMeasurer).project;
    expect(layoutTrees(same, std.catalog, approximateMeasurer).project).toBe(same);
  });
});

describe('laying out a laid-out project is the identity, on random sequences of operations', () => {
  const TEXTS = ['', 'Ok', 'A longer label', 'An even longer label that goes on and on'];

  it.each([3, 17, 91])(
    'seed %i: incremental equals full, and a second pass changes nothing',
    (seed) => {
      const next = rng(seed);
      let p = scene();
      let count = 0;
      for (let step = 0; step < 40; step++) {
        const before = p;
        const ids = p.markings.map((m) => m.id);
        const labels = ids.filter((id) => id.startsWith('L') || id === 'F');
        const boxes = ids.filter((id) => id.startsWith('B'));
        let after: Project;
        switch (int(next, 6)) {
          case 0:
            after = setFieldValue(
              p,
              `A_${pick(next, labels)}`,
              'text',
              pick(next, TEXTS),
            );
            break;
          case 1:
            after = setFieldValue(p, `A_${pick(next, boxes)}`, 'padding', int(next, 20));
            break;
          case 2:
            after = moveMarking(p, pick(next, boxes), int(next, 9) - 4, int(next, 9) - 4);
            break;
          case 3:
            count += 1;
            after = addSized(std, p, `L_n${count}`, 'label', r(30, 30, 5, 5), {
              parentId: pick(next, boxes),
            });
            break;
          case 4:
            after = labels.length > 2 ? removeMarking(p, pick(next, labels)) : p;
            break;
          default:
            after = setFieldValue(p, `A_${pick(next, boxes)}`, 'spacing', int(next, 12));
        }
        const incremental = layoutChanged(
          before,
          after,
          std.catalog,
          approximateMeasurer,
        ).project;
        const whole = layoutTrees(after, std.catalog, approximateMeasurer).project;
        expect(incremental.markings.map((m) => [m.id, m.rect])).toEqual(
          whole.markings.map((m) => [m.id, m.rect]),
        );
        expect(layoutTrees(incremental, std.catalog, approximateMeasurer).project).toBe(
          incremental,
        );
        p = incremental;
      }
    },
  );
});

describe('a library with another version', () => {
  it('keeps the helper honest', () => {
    expect(libraryWith().base.containers).toHaveLength(1);
  });
});
