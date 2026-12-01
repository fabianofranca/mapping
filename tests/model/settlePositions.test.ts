import { describe, expect, it } from 'vitest';
import {
  createMarking,
  moveMarking,
  setMarkingRect,
  setMarkingFloating,
  settleHierarchy,
  type Marking,
  type Project,
} from '../../src/model';
import { knownPositions } from '../../src/model/settlePositions';
import {
  find,
  materialize,
  raw,
  r,
  structureProject,
} from '../support/structureFixtures';
import { emptyProject } from './fixtures';

// Decision 12 of #1971: a move or resize inside one space keeps the space's entry of the position
// table (the box is copied on write), so the next operation does not rescan the markings array;
// the entry of the previous array stays intact, so undo and redo branches keep their own.

function mk(id: string, x: number, size: number, containerId: string): Marking {
  return {
    id,
    containerId,
    parentId: null,
    pageId: null,
    name: null,
    rect: { x, y: x, width: size, height: size },
    needsReview: false,
    locked: false,
    floating: false,
    decorative: false,
    source: null,
  };
}

function container(id: string): Project['containers'][number] {
  return {
    id,
    name: null,
    file: null,
    width: 1000,
    height: 1000,
    placement: { x: id === 'A' ? 0 : 2000, y: 0, scale: 1 },
    parentId: null,
    pageId: 'PG1',
    markingColor: null,
    locked: false,
    source: null,
    background: '#FFFFFF',
  };
}

function settledProject(): Project {
  const base = emptyProject();
  return settleHierarchy({
    ...base,
    containers: [container('A'), container('B')],
    markings: [
      mk('outer', 10, 300, 'A'),
      mk('inner', 50, 50, 'A'),
      mk('far', 600, 100, 'A'),
      mk('other', 20, 40, 'B'),
      // Enough markings that an operation touching a few of them is clipped (not settled in full).
      ...[1, 2, 3, 4, 5, 6].map((k) => mk(`fill${k}`, k * 100, 30, 'B')),
    ],
  });
}

/** One move, so the position table of the result exists (the first operation fills it by scanning). */
function warm(): Project {
  const warmed = moveMarking(settledProject(), 'far', 1, 0);
  expect(knownPositions(warmed.markings)?.has('A')).toBe(true);
  return warmed;
}

function boxAt(project: Project, space: string, id: string): number[] {
  const entry = knownPositions(project.markings)?.get(space);
  const slot = entry?.positions
    .slice(0, entry.count)
    .indexOf(project.markings.findIndex((m) => m.id === id));
  if (!entry || slot === undefined || slot < 0) return [];
  return [...entry.boxes.subarray(slot * 4, slot * 4 + 4)];
}

describe('advancePositions: a move inside a space keeps the entry', () => {
  it('keeps the entry of the space with the new box after a move', () => {
    const before = warm();
    const after = moveMarking(before, 'far', 20, 5);
    const entry = knownPositions(after.markings)?.get('A');
    expect(entry).toBeDefined();
    expect(entry?.count).toBe(3);
    expect(boxAt(after, 'A', 'far')).toEqual([621, 605, 721, 705]);
    // The other markings keep their boxes.
    expect(boxAt(after, 'A', 'outer')).toEqual([10, 10, 310, 310]);
  });

  it("leaves the previous array's entry intact", () => {
    const before = warm();
    const entryBefore = knownPositions(before.markings)?.get('A');
    const boxesBefore = [...(entryBefore?.boxes ?? [])];
    const moved = moveMarking(before, 'far', 20, 5);
    expect(knownPositions(before.markings)?.get('A')).toBe(entryBefore);
    expect([...(entryBefore?.boxes ?? [])]).toEqual(boxesBefore);
    expect(boxAt(before, 'A', 'far')).toEqual([601, 600, 701, 700]);
    // A second branch from the same `before` (undo then another move) has its own box.
    const branch = moveMarking(before, 'far', -30, 0);
    expect(boxAt(branch, 'A', 'far')).toEqual([571, 600, 671, 700]);
    expect(boxAt(moved, 'A', 'far')).toEqual([621, 605, 721, 705]);
  });

  it('keeps the entries of the other spaces', () => {
    const before = warm();
    const entryB = knownPositions(before.markings)?.get('B');
    const after = moveMarking(before, 'far', 20, 5);
    expect(knownPositions(after.markings)?.get('B')).toBe(entryB);
  });

  it('keeps the entry through a sequence of moves', () => {
    let current = warm();
    for (let k = 0; k < 5; k++) {
      current = moveMarking(current, 'far', 3, 0);
      expect(knownPositions(current.markings)?.has('A')).toBe(true);
    }
    expect(boxAt(current, 'A', 'far')).toEqual([616, 600, 716, 700]);
  });

  it("keeps today's behavior when the marking leaves the space (floating)", () => {
    const before = warm();
    const after = setMarkingFloating(before, 'far', true);
    // The entry of the space is dropped (unknown again), not updated.
    expect(knownPositions(after.markings)?.has('A') ?? false).toBe(false);
  });

  it('moves a marking with its members in one call', () => {
    const before = warm();
    // `outer` holds `inner`: both are swapped in the same operation.
    const after = moveMarking(before, 'outer', 7, 3);
    expect(boxAt(after, 'A', 'outer')).toEqual([17, 13, 317, 313]);
    expect(boxAt(after, 'A', 'inner')).toEqual([57, 53, 107, 103]);
    expect(boxAt(after, 'A', 'far')).toEqual([601, 600, 701, 700]);
    expect(boxAt(before, 'A', 'outer')).toEqual([10, 10, 310, 310]);
    expect(boxAt(before, 'A', 'inner')).toEqual([50, 50, 100, 100]);
  });

  it('moves after a creation on the same table, and each branch keeps its own boxes', () => {
    const before = warm();
    const created = createMarking(before, {
      id: 'N',
      containerId: 'A',
      rect: { x: 400, y: 400, width: 20, height: 20 },
    });
    expect(knownPositions(created.markings)?.get('A')?.count).toBe(4);
    const movedAfter = moveMarking(created, 'N', 5, 5);
    expect(boxAt(movedAfter, 'A', 'N')).toEqual([405, 405, 425, 425]);
    expect(boxAt(created, 'A', 'N')).toEqual([400, 400, 420, 420]);
    // Undo branch: from `before`, a move and then a creation (the shared positions are copied).
    const branchMoved = moveMarking(before, 'far', 9, 0);
    const branchCreated = createMarking(branchMoved, {
      id: 'M',
      containerId: 'A',
      rect: { x: 800, y: 800, width: 10, height: 10 },
    });
    expect(boxAt(branchCreated, 'A', 'far')).toEqual([610, 600, 710, 700]);
    expect(boxAt(branchCreated, 'A', 'M')).toEqual([800, 800, 810, 810]);
    expect(boxAt(before, 'A', 'far')).toEqual([601, 600, 701, 700]);
    expect(boxAt(created, 'A', 'N')).toEqual([400, 400, 420, 420]);
    expect(knownPositions(before.markings)?.get('A')?.count).toBe(3);
  });

  it('keeps the spare capacity of the buffer through a move: the next append writes in place', () => {
    const before = warm();
    const afterMove = moveMarking(before, 'far', 20, 5);
    const movedBoxes = knownPositions(afterMove.markings)?.get('A')?.boxes;
    // The copy keeps the length of the original buffer (room to grow), not just the used prefix.
    expect(movedBoxes?.length).toBe(
      knownPositions(before.markings)?.get('A')?.boxes.length,
    );
    const created = createMarking(afterMove, {
      id: 'N',
      containerId: 'A',
      rect: { x: 400, y: 400, width: 20, height: 20 },
    });
    const createdEntry = knownPositions(created.markings)?.get('A');
    expect(createdEntry?.count).toBe(4);
    expect(createdEntry?.boxes).toBe(movedBoxes);
    expect(boxAt(created, 'A', 'far')).toEqual([621, 605, 721, 705]);
    expect(boxAt(created, 'A', 'N')).toEqual([400, 400, 420, 420]);
  });

  it('two appends from the same moved entry (undo and redo branches) keep their own boxes', () => {
    const afterMove = moveMarking(warm(), 'far', 20, 5);
    const first = createMarking(afterMove, {
      id: 'P',
      containerId: 'A',
      rect: { x: 400, y: 400, width: 20, height: 20 },
    });
    const second = createMarking(afterMove, {
      id: 'Q',
      containerId: 'A',
      rect: { x: 800, y: 800, width: 10, height: 10 },
    });
    expect(boxAt(first, 'A', 'P')).toEqual([400, 400, 420, 420]);
    expect(boxAt(second, 'A', 'Q')).toEqual([800, 800, 810, 810]);
    expect(boxAt(first, 'A', 'far')).toEqual([621, 605, 721, 705]);
    expect(boxAt(second, 'A', 'far')).toEqual([621, 605, 721, 705]);
    expect(knownPositions(afterMove.markings)?.get('A')?.count).toBe(3);
    expect(boxAt(afterMove, 'A', 'far')).toEqual([621, 605, 721, 705]);
  });

  it('resizes a marking and keeps the entry with the new box', () => {
    const before = warm();
    const after = setMarkingRect(before, 'far', {
      x: 601,
      y: 600,
      width: 50,
      height: 60,
    });
    expect(boxAt(after, 'A', 'far')).toEqual([601, 600, 651, 660]);
    expect(boxAt(before, 'A', 'far')).toEqual([601, 600, 701, 700]);
  });
});

// Stage #3087 (decision 3): the stored structure of a materialized marking moves with it, and a
// marking that only sits over a materialized one (an observation) is not its member.

describe('advancePositions: materialized markings', () => {
  function structured(): Project {
    const p = structureProject(
      [
        raw('card', r(10, 10, 300, 300)),
        raw('child', r(50, 50, 80, 40), { parentId: 'card' }),
        raw('bare', r(200, 200, 40, 40)),
        raw('far', r(600, 600, 100, 100)),
        // Enough markings that an operation touching a few of them is clipped (not settled in full).
        ...[1, 2, 3, 4, 5, 6, 7, 8].map((k) =>
          raw(`fill${k}`, r(320 + k * 40, 400, 30, 30)),
        ),
      ],
      ['card', 'child'],
    );
    return settleHierarchy(p);
  }

  it('keeps the stored parent of a materialized child through the settle', () => {
    const p = structured();
    expect(find(p, 'child').parentId).toBe('card');
    // An observation marking over a materialized one does not become its member.
    expect(find(p, 'bare').parentId).toBeNull();
  });

  it('moves a materialized marking with its stored member and keeps the entry of the space', () => {
    const before = moveMarking(structured(), 'far', 1, 0);
    expect(knownPositions(before.markings)?.has('I1')).toBe(true);
    const after = moveMarking(before, 'card', 7, 3);
    expect(boxAt(after, 'I1', 'card')).toEqual([17, 13, 317, 313]);
    expect(boxAt(after, 'I1', 'child')).toEqual([57, 53, 137, 93]);
    // The bare marking over the card is not a member: it stays where it was.
    expect(boxAt(after, 'I1', 'bare')).toEqual([200, 200, 240, 240]);
    expect(find(after, 'child').parentId).toBe('card');
    expect(find(after, 'bare').parentId).toBeNull();
    expect(boxAt(before, 'I1', 'card')).toEqual([10, 10, 310, 310]);
  });

  it('a marking that turns materialized is no candidate and keeps the stored child of the card', () => {
    const p = materialize(structured(), 'bare');
    const settled = settleHierarchy(p);
    // `bare` is materialized now: it is no candidate, and the free child of the card stays free.
    expect(find(settled, 'bare').parentId).toBeNull();
    expect(find(settled, 'child').parentId).toBe('card');
  });
});
