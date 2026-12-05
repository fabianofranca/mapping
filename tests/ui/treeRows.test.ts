import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  arrowsOf,
  createArrow,
  createMarking,
  projectIndex,
  type Marking,
  type Project,
} from '../../src/model';
import { treeKey } from '../../src/store/ui';
import { rowOffsets } from '../../src/ui/review/virtualRows';
import { treeRows, treeSegments, type TreeRow } from '../../src/ui/treeRows';
import { scenarioProject } from '../model/scenarioProject';
import { sampleProject } from '../model/fixtures';

// The flat rows of the Marking tree (stage #4083, LP2): the order and the depths of the nested tree
// that `MarkingTree` drew before, the siblings' position and the collapsed and removed rows.

const NONE: ReadonlySet<string> = new Set();

/** The sample (I1 › M1 › M2 › M3, I2 › M4) with the canvas marking C1 around both containers, a note, and arrows. */
function richProject(): Project {
  let p = sampleProject();
  p = createMarking(p, {
    id: 'C1',
    containerId: null,
    name: 'Group',
    rect: { x: -20000, y: -20000, width: 60000, height: 60000 },
  });
  p = createMarking(p, {
    id: 'F1',
    containerId: null,
    name: 'Note',
    floating: true,
    rect: { x: 50000, y: 50000, width: 300, height: 200 },
  });
  p = createArrow(p, { id: 'R1', from: 'M1', to: 'M2' });
  p = createArrow(p, { id: 'R2', from: 'M1', to: 'M3' });
  return addAnnotation(p, { id: 'AC', markingId: 'C1', layerId: 'L1' });
}

/** The nested tree as the old `MarkingTree` drew it, walked recursively: `[key, depth]` in order. */
function nestedReference(
  p: Project,
  collapsed: ReadonlySet<string>,
): { key: string; depth: number }[] {
  const index = projectIndex(p);
  const out: { key: string; depth: number }[] = [];
  const marking = (m: Marking, depth: number): void => {
    out.push({ key: treeKey('marking', m.id), depth });
    if (collapsed.has(treeKey('marking', m.id))) return;
    for (const c of index.children.get(m.id) ?? []) marking(c, depth + 1);
    if (!m.floating) {
      for (const image of index.containersByParent.get(m.id) ?? []) {
        container(image.id, depth + 1);
      }
    }
    for (const a of arrowsOf(p, m.id).outgoing) {
      out.push({ key: treeKey('arrow', a.id), depth: depth + 1 });
    }
  };
  const container = (id: string, depth: number): void => {
    out.push({ key: treeKey('image', id), depth });
    if (collapsed.has(treeKey('image', id))) return;
    for (const m of (index.children.get(null) ?? []).filter(
      (x) => x.containerId === id,
    )) {
      marking(m, depth + 1);
    }
  };
  const canvasRoots = (index.children.get(null) ?? []).filter(
    (m) => m.containerId === null,
  );
  if (canvasRoots.length > 0) {
    out.push({ key: treeKey('canvas', ''), depth: 0 });
    if (!collapsed.has(treeKey('canvas', ''))) {
      for (const m of canvasRoots) marking(m, 1);
    }
  }
  for (const image of index.containersByParent.get(null) ?? []) container(image.id, 0);
  return out;
}

const keys = (rows: readonly TreeRow[]) => rows.map((r) => r.key);
const row = (rows: readonly TreeRow[], key: string) => {
  const found = rows.find((r) => r.key === key);
  if (!found) throw new Error(`row ${key} not found`);
  return found;
};

describe('treeRows', () => {
  it('a project with no canvas markings starts at the containers', () => {
    const rows = treeRows(sampleProject(), NONE, NONE);
    expect(rows.map((r) => [r.key, r.depth])).toEqual([
      ['image:I1', 0],
      ['marking:M1', 1],
      ['marking:M2', 2],
      ['marking:M3', 3],
      ['image:I2', 0],
      ['marking:M4', 1],
    ]);
  });

  it('the Canvas node comes first, with its roots, then the containers and their roots', () => {
    // C1 holds both containers (they are its members) and F1 is a floating note: neither is a root of a container.
    const rows = treeRows(richProject(), NONE, NONE);
    expect(keys(rows).slice(0, 4)).toEqual([
      'canvas:',
      'marking:C1',
      'image:I1',
      'marking:M1',
    ]);
    expect(row(rows, 'canvas:')).toMatchObject({
      kind: 'canvas',
      depth: 0,
      expandable: true,
    });
    expect(row(rows, 'marking:C1').depth).toBe(1);
    expect(row(rows, 'marking:F1').depth).toBe(1);
  });

  it('under a marking: its children, then its member containers, then its outgoing arrows', () => {
    const rows = treeRows(richProject(), NONE, NONE);
    const underM1 = keys(rows).slice(
      keys(rows).indexOf('marking:M1') + 1,
      keys(rows).indexOf('image:I2'),
    );
    expect(underM1).toEqual(['marking:M2', 'marking:M3', 'arrow:R1', 'arrow:R2']);
    // The member containers of the canvas marking come right after it and before its arrows.
    const c1 = keys(rows).indexOf('marking:C1');
    expect(keys(rows).slice(c1 + 1, c1 + 3)).toEqual(['image:I1', 'marking:M1']);
    expect(row(rows, 'image:I1').depth).toBe(2);
    expect(row(rows, 'marking:M1').depth).toBe(3);
    expect(row(rows, 'arrow:R1')).toMatchObject({
      kind: 'arrow',
      depth: 4,
      expandable: false,
    });
  });

  it('matches the nested tree on the sample, the rich project and a large scenario', () => {
    const projects = [
      sampleProject(),
      richProject(),
      scenarioProject({ size: 400, arrows: 120, backgrounds: true }),
    ];
    for (const p of projects) {
      expect(
        treeRows(p, NONE, NONE).map((r) => ({ key: r.key, depth: r.depth })),
      ).toEqual(nestedReference(p, NONE));
    }
  });

  it('a collapsed node leaves out its subtree and keeps its own row', () => {
    const p = richProject();
    for (const collapsed of [
      new Set([treeKey('marking', 'M1')]),
      new Set([treeKey('canvas', '')]),
      new Set([treeKey('image', 'I1'), treeKey('marking', 'C1')]),
      new Set([treeKey('image', 'I2'), treeKey('marking', 'M2')]),
    ]) {
      const rows = treeRows(p, collapsed, NONE);
      expect(rows.map((r) => ({ key: r.key, depth: r.depth }))).toEqual(
        nestedReference(p, collapsed),
      );
    }
    expect(keys(treeRows(p, new Set([treeKey('canvas', '')]), NONE))).toEqual([
      'canvas:',
    ]);
  });

  it('expandable follows the children, the member containers and the outgoing arrows', () => {
    const rows = treeRows(richProject(), NONE, NONE);
    expect(row(rows, 'marking:M1').expandable).toBe(true); // children and arrows
    expect(row(rows, 'marking:M3').expandable).toBe(false);
    expect(row(rows, 'marking:C1').expandable).toBe(true); // member containers
    expect(row(rows, 'marking:F1').expandable).toBe(false); // floating: no members
    expect(row(rows, 'image:I2').expandable).toBe(true);
  });

  it('a marking with only an outgoing arrow is expandable', () => {
    const p = createArrow(sampleProject(), { id: 'R9', from: 'M3', to: 'M2' });
    const rows = treeRows(p, NONE, NONE);
    expect(row(rows, 'marking:M3').expandable).toBe(true);
    expect(keys(rows)).toContain('arrow:R9');
    expect(keys(treeRows(p, new Set(['marking:M3']), NONE))).not.toContain('arrow:R9');
  });

  it('posinset and setsize count the siblings of the same parent', () => {
    const rows = treeRows(richProject(), NONE, NONE);
    // Top level: the Canvas node and the top-level containers (here none: both are members of C1).
    expect(row(rows, 'canvas:')).toMatchObject({ posinset: 1, setsize: 1 });
    // Under the Canvas: C1 and F1.
    expect(row(rows, 'marking:C1')).toMatchObject({ posinset: 1, setsize: 2 });
    expect(row(rows, 'marking:F1')).toMatchObject({ posinset: 2, setsize: 2 });
    // Under C1: the two member containers.
    expect(row(rows, 'image:I1')).toMatchObject({ posinset: 1, setsize: 2 });
    expect(row(rows, 'image:I2')).toMatchObject({ posinset: 2, setsize: 2 });
    // Under M1: M2, then the two arrows (children, members and arrows are all its children).
    expect(row(rows, 'marking:M2')).toMatchObject({ posinset: 1, setsize: 3 });
    expect(row(rows, 'arrow:R1')).toMatchObject({ posinset: 2, setsize: 3 });
    expect(row(rows, 'arrow:R2')).toMatchObject({ posinset: 3, setsize: 3 });
  });

  it('top-level siblings include the Canvas node and the containers; a collapsed node keeps its setsize', () => {
    const p = sampleProject();
    const rows = treeRows(p, new Set([treeKey('marking', 'M1')]), NONE);
    expect(row(rows, 'image:I1')).toMatchObject({ posinset: 1, setsize: 2 });
    expect(row(rows, 'image:I2')).toMatchObject({ posinset: 2, setsize: 2 });
    expect(row(rows, 'marking:M1')).toMatchObject({ posinset: 1, setsize: 1 });
    const withCanvas = treeRows(richProject(), NONE, NONE);
    expect(withCanvas[0]).toMatchObject({ key: 'canvas:', posinset: 1, setsize: 1 });
  });

  it('marks the removed rows (the review Both view) and nothing else', () => {
    const rows = treeRows(
      sampleProject(),
      NONE,
      new Set(['marking:M2', 'image:I2', 'marking:nobody']),
    );
    expect(rows.filter((r) => r.removed).map((r) => r.key)).toEqual([
      'marking:M2',
      'image:I2',
    ]);
  });

  it('an empty project has no rows', () => {
    expect(
      treeRows(
        { ...sampleProject(), containers: [], markings: [], arrows: [] },
        NONE,
        NONE,
      ),
    ).toEqual([]);
  });
});

describe('treeSegments', () => {
  const offsets = rowOffsets(
    Array.from({ length: 10 }, (_, i) => `k${i}`),
    {
      base: 10,
      measured: new Map(),
      tall: new Set(),
      tallGuess: 0,
    },
  );

  it('draws the window between two spacers', () => {
    expect(treeSegments(offsets, 3, 6, -1)).toEqual([
      { spacer: 30, id: 0 },
      { row: 3 },
      { row: 4 },
      { row: 5 },
      { spacer: 40, id: 1 },
    ]);
  });

  it('omits the spacer at an edge of the list', () => {
    expect(treeSegments(offsets, 0, 2, -1)).toEqual([
      { row: 0 },
      { row: 1 },
      { spacer: 80, id: 0 },
    ]);
    expect(treeSegments(offsets, 8, 10, -1)).toEqual([
      { spacer: 80, id: 0 },
      { row: 8 },
      { row: 9 },
    ]);
  });

  it('a focused row outside the window stays drawn at its own offset', () => {
    expect(treeSegments(offsets, 6, 8, 1)).toEqual([
      { spacer: 10, id: 0 },
      { row: 1 },
      { spacer: 40, id: 1 },
      { row: 6 },
      { row: 7 },
      { spacer: 20, id: 2 },
    ]);
    expect(treeSegments(offsets, 1, 3, 8)).toEqual([
      { spacer: 10, id: 0 },
      { row: 1 },
      { row: 2 },
      { spacer: 50, id: 1 },
      { row: 8 },
      { spacer: 10, id: 2 },
    ]);
  });

  it('a focused row inside the window, or out of range, changes nothing', () => {
    expect(treeSegments(offsets, 3, 6, 4)).toEqual(treeSegments(offsets, 3, 6, -1));
    expect(treeSegments(offsets, 3, 6, 99)).toEqual(treeSegments(offsets, 3, 6, -1));
  });

  it('a focused row next to the window leaves no spacer between them', () => {
    expect(treeSegments(offsets, 3, 6, 6)).toEqual(treeSegments(offsets, 3, 7, -1));
    expect(treeSegments(offsets, 3, 6, 2)).toEqual(treeSegments(offsets, 2, 6, -1));
  });
});
