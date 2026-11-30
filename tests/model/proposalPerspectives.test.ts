import { describe, expect, it } from 'vitest';
import {
  NO_FILTERS,
  PROPOSAL_FORMAT_VERSION,
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_MERGE_FORMAT_VERSION,
  PROPOSAL_PERSPECTIVES_FORMAT_VERSION,
  addContainer,
  addPerspective,
  applyAccepted,
  buildPerspective,
  changeStatus,
  changeType,
  compareProposals,
  computeChanges,
  effectiveFilters,
  filterChanges,
  hasActiveFilters,
  levelType,
  prepareRevision,
  quickReviewOf,
  reviewTree,
  reviseProposal,
  summarizeDecisions,
  createMarking,
  parseProposal,
  patchProject,
  perspectiveValue,
  previewProject,
  proposalFormatVersionFor,
  removeContainer,
  removePerspective,
  removeRootsFromPerspective,
  renamePerspective,
  sendRootsToPerspective,
  moveRootsInPerspective,
  serializeProposal,
  setImageLocked,
  setMarkingLocked,
  setMarkingRect,
  setPerspectiveHiddenLayers,
  usesPerspectives,
  validateAccepted,
  type Change,
  type Perspective,
  type Project,
  type Proposal,
} from '../../src/model';
import { currentValue } from '../../src/model/proposalValues';
import { sampleProject } from './fixtures';
import { AT, changeOf, decided, propose, stateOf } from './proposalFixtures';

// Perspectives in a proposal (stage #2802, PP1): the `perspective` entity (create, remove, `name` and
// `items.<rootId>`), written in `formatVersion` 17 only when the proposal carries one, computed
// against what reconciliation already explains, applied after `reconcilePerspectives`, with the
// perspective invariants mapped to the changes that cause them.

const rect = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});

/**
 * Sample (I1, I2) plus the canvas marking K; PS1 "Mobile" with every root at its Full position, PS2
 * "Empty" with none and PS3 "Gone" with none.
 */
function fixture(): Project {
  let p = createMarking(sampleProject(), {
    id: 'K',
    containerId: null,
    rect: rect(6000, 6000, 300, 300),
  });
  p = addPerspective(
    p,
    buildPerspective(p, { id: 'PS1', name: 'Mobile', startFrom: null }),
  );
  p = addPerspective(
    p,
    buildPerspective(p, { id: 'PS2', name: 'Empty', startFrom: 'empty' }),
  );
  return addPerspective(
    p,
    buildPerspective(p, { id: 'PS3', name: 'Gone', startFrom: 'empty' }),
  );
}

const perspectiveOf = (p: Project, id: string): Perspective => {
  const found = p.perspectives.find((x) => x.id === id);
  if (!found) throw new Error(`perspective ${id} not found`);
  return found;
};

const entryOf = (p: Project, id: string, root: string) => {
  const item = perspectiveOf(p, id).items.find((i) => i.root === root);
  return item ? { x: item.x, y: item.y } : null;
};

/** A new empty perspective PS4 "New" with the roots sent to it. */
function withNew(p: Project, roots: readonly string[]): Project {
  const made = addPerspective(
    p,
    buildPerspective(p, { id: 'PS4', name: 'New', startFrom: 'empty' }),
  );
  return roots.length === 0 ? made : sendRootsToPerspective(made, 'PS4', roots, null);
}

const label = (c: Change) => `${c.entityId} ${c.kind} ${c.field}`;
const perspectiveChanges = (proposal: Proposal) =>
  proposal.changes.filter((c) => c.entity === 'perspective');

const written = (proposal: Proposal) =>
  JSON.parse(serializeProposal(proposal)) as Record<string, unknown>;

function errorsOf(raw: unknown): string[] {
  const result = parseProposal(raw);
  return result.ok ? [] : result.errors;
}

/** Writes a proposal with `mutate` applied to the raw JSON of the change `index`. */
function mutated(
  proposal: Proposal,
  index: number,
  mutate: (change: Record<string, unknown>) => void,
): string[] {
  const raw = written(proposal);
  mutate((raw.changes as Record<string, unknown>[])[index] as Record<string, unknown>);
  return errorsOf(raw);
}

describe('format version of a proposal with perspectives', () => {
  it('17 is the newest readable version, listed, and goes first', () => {
    expect(PROPOSAL_PERSPECTIVES_FORMAT_VERSION).toBe(17);
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(17);
    expect(PROPOSAL_FORMAT_VERSIONS.at(-1)).toBe(17);
    expect(PROPOSAL_MERGE_FORMAT_VERSION).toBe(16);
  });

  it('a proposal with a perspective change is written at 17 and round trips', () => {
    const base = fixture();
    const proposal = propose(base, renamePerspective(base, 'PS1', 'Phone'));
    expect(usesPerspectives(proposal.changes)).toBe(true);
    expect(proposal.formatVersion).toBe(17);
    const parsed = parseProposal(written(proposal));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.proposal.changes).toEqual(proposal.changes);
  });

  it('a proposal without it keeps the version it had', () => {
    const base = fixture();
    const plain = propose(
      base,
      createMarking(base, { id: 'N', containerId: 'I1', rect: rect(10, 10, 20, 20) }),
    );
    expect(usesPerspectives(plain.changes)).toBe(false);
    expect(plain.formatVersion).toBe(PROPOSAL_FORMAT_VERSION);
    // Only the hidden layers of a perspective changed: not a perspective change.
    const hidden = propose(base, setPerspectiveHiddenLayers(base, 'PS1', ['L1']));
    expect(hidden.changes).toEqual([]);
    expect(hidden.formatVersion).toBe(PROPOSAL_FORMAT_VERSION);
  });

  it('a revision keeps 17, never goes down, and 17 includes the older features', () => {
    expect(proposalFormatVersionFor([], 5, 17)).toBe(17);
    expect(proposalFormatVersionFor([], 5, 16)).toBe(16);
    const base = fixture();
    const changes = propose(base, renamePerspective(base, 'PS1', 'Phone')).changes;
    expect(proposalFormatVersionFor(changes, 4)).toBe(17);
    expect(proposalFormatVersionFor(changes, 4, 16)).toBe(17);
  });
});

describe('the reader of the perspective entity', () => {
  const base = fixture();
  const renamed = () => propose(base, renamePerspective(base, 'PS1', 'Phone'));
  const sent = () =>
    propose(base, sendRootsToPerspective(base, 'PS2', ['I1', 'K'], null));

  it('refuses the entity under 17 with the version message at changes[i].entity', () => {
    for (const version of [4, 10, 16]) {
      const raw = written(renamed());
      raw.formatVersion = version;
      expect(errorsOf(raw)).toContain(
        'changes[0].entity: perspectives only exist in formatVersion 17 or later',
      );
    }
    const raw = written(sent());
    raw.formatVersion = 16;
    expect(errorsOf(raw)).toContain(
      'changes[1].entity: perspectives only exist in formatVersion 17 or later',
    );
  });

  it('refuses an empty name, in the name field and in a creation', () => {
    expect(
      mutated(renamed(), 0, (c) => {
        c.to = '   ';
      }).join('\n'),
    ).toContain('changes[0].to');
    const created = propose(base, withNew(base, []));
    expect(
      mutated(created, 0, (c) => {
        c.to = { id: 'PS4', name: '  ' };
      }).join('\n'),
    ).toContain('changes[0].to.name');
  });

  it('refuses an items field with no root id and a field that is not name or items', () => {
    const errors = mutated(sent(), 0, (c) => {
      c.field = 'items.';
    });
    expect(errors.join('\n')).toContain(
      'changes[0].field: "items." is not a field of perspective',
    );
    const other = mutated(renamed(), 0, (c) => {
      c.field = 'hiddenLayers';
    });
    expect(other.join('\n')).toContain(
      'changes[0].field: "hiddenLayers" is not a field of perspective',
    );
  });

  it('accepts only { x, y } with finite numbers or null in items.<root>, on both sides', () => {
    for (const bad of [{ x: 'a', y: 1 }, { x: 1 }, 5, 'x', { x: 1, y: 2, z: 3 }]) {
      for (const side of ['from', 'to'] as const) {
        const errors = mutated(sent(), 0, (c) => {
          c[side] = bad;
        });
        expect(errors.join('\n'), JSON.stringify(bad)).toContain(`changes[0].${side}`);
      }
    }
    const moved = propose(
      base,
      moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 5, dy: 5 }]),
    );
    expect(errorsOf(written(moved))).toEqual([]);
    const left = propose(base, removeRootsFromPerspective(base, 'PS1', ['I1']));
    expect(errorsOf(written(left))).toEqual([]);
  });

  it('create, remove and name sit at the project level; items at the root level', () => {
    const created = propose(base, withNew(base, ['I1']));
    const removed = propose(base, removePerspective(base, 'PS1'));
    for (const [proposal, index] of [
      [created, 0],
      [removed, 0],
      [renamed(), 0],
    ] as const) {
      expect(mutated(proposal, index, (c) => (c.imageId = 'I1')).join('\n')).toContain(
        'changes[0].imageId',
      );
      expect(mutated(proposal, index, (c) => (c.markingId = 'K')).join('\n')).toContain(
        'changes[0].imageId',
      );
    }
    // items.<root>: exactly one of imageId (container) or markingId (marking), equal to the root.
    const items = propose(base, withNew(base, ['I1', 'K']));
    expect(items.changes.map(label)).toEqual([
      'PS4 create null',
      'PS4 update items.I1',
      'PS4 update items.K',
    ]);
    expect(errorsOf(written(items))).toEqual([]);
    expect(
      mutated(items, 1, (c) => {
        c.imageId = null;
      }).join('\n'),
    ).toContain('changes[1].imageId');
    expect(
      mutated(items, 1, (c) => {
        c.markingId = 'K';
      }).join('\n'),
    ).toContain('changes[1].markingId');
    expect(
      mutated(items, 1, (c) => {
        c.imageId = 'I2';
      }).join('\n'),
    ).toContain('changes[1].imageId: must be "I1"');
    expect(
      mutated(items, 2, (c) => {
        c.markingId = 'M1';
      }).join('\n'),
    ).toContain('changes[2].markingId: must be "K"');
  });

  it('a create value has only id and name; a remove value only id, name and items', () => {
    const created = propose(base, withNew(base, []));
    expect(created.changes[0]?.to).toEqual({ id: 'PS4', name: 'New' });
    const extraItems = mutated(created, 0, (c) => {
      c.to = { id: 'PS4', name: 'New', items: [] };
    });
    expect(extraItems.length).toBeGreaterThan(0);
    const extraHidden = mutated(created, 0, (c) => {
      c.to = { id: 'PS4', name: 'New', hiddenLayers: [] };
    });
    expect(extraHidden.length).toBeGreaterThan(0);

    const removed = propose(base, removePerspective(base, 'PS1'));
    expect(removed.changes[0]?.from).toEqual(
      perspectiveValue(perspectiveOf(base, 'PS1')),
    );
    expect(removed.changes[0]?.from).not.toHaveProperty('hiddenLayers');
    expect(
      mutated(removed, 0, (c) => {
        c.from = { ...(c.from as object), hiddenLayers: [] };
      }).length,
    ).toBeGreaterThan(0);
    expect(
      mutated(removed, 0, (c) => {
        c.from = { id: 'PS1', name: 'Mobile' };
      }).length,
    ).toBeGreaterThan(0);
    expect(
      mutated(removed, 0, (c) => {
        c.from = { id: 'PS1', name: 'Mobile', items: [{ root: 'I1', x: 'a', y: 0 }] };
      }).length,
    ).toBeGreaterThan(0);
  });
});

describe('perspectiveValue', () => {
  it('is { id, name, items } with the items sorted by root and no hiddenLayers', () => {
    const value = perspectiveValue({
      id: 'X',
      name: 'N',
      hiddenLayers: ['L1'],
      items: [
        { root: 'b', x: 1, y: 2 },
        { root: 'a', x: 3, y: 4 },
      ],
    });
    expect(value).toEqual({
      id: 'X',
      name: 'N',
      items: [
        { root: 'a', x: 3, y: 4 },
        { root: 'b', x: 1, y: 2 },
      ],
    });
  });
});

describe('the changes between two projects (decision 3)', () => {
  const base = fixture();

  it('a perspective with two roots is one create plus one items change per root', () => {
    const after = withNew(base, ['I1', 'K']);
    const proposal = propose(base, after);
    expect(perspectiveChanges(proposal)).toHaveLength(3);
    expect(proposal.changes).toMatchObject([
      {
        entity: 'perspective',
        kind: 'create',
        entityId: 'PS4',
        imageId: null,
        markingId: null,
        field: null,
        from: null,
        to: { id: 'PS4', name: 'New' },
      },
      {
        entity: 'perspective',
        kind: 'update',
        entityId: 'PS4',
        imageId: 'I1',
        markingId: null,
        field: 'items.I1',
        from: null,
        to: entryOf(after, 'PS4', 'I1'),
      },
      {
        entity: 'perspective',
        kind: 'update',
        entityId: 'PS4',
        imageId: null,
        markingId: 'K',
        field: 'items.K',
        from: null,
        to: entryOf(after, 'PS4', 'K'),
      },
    ]);
  });

  it('deleting a root a perspective has gives no perspective change', () => {
    const proposal = propose(base, removeContainer(base, 'I2'));
    expect(proposal.changes.length).toBeGreaterThan(0);
    expect(perspectiveChanges(proposal)).toEqual([]);
  });

  it('wrapping a root a perspective has gives no perspective change', () => {
    const wrapped = createMarking(base, {
      id: 'W',
      containerId: null,
      rect: rect(5900, 5900, 500, 500),
    });
    expect(wrapped.markings.find((m) => m.id === 'K')?.parentId).toBe('W');
    const proposal = propose(base, wrapped);
    expect(proposal.changes.length).toBeGreaterThan(0);
    expect(perspectiveChanges(proposal)).toEqual([]);
  });

  it('a root reconciliation adds and the proposal leaves out is a null to null change, not a conflict', () => {
    let wrapped = createMarking(sampleProject(), {
      id: 'W',
      containerId: null,
      rect: rect(5900, 5900, 500, 500),
    });
    wrapped = createMarking(wrapped, {
      id: 'K',
      containerId: null,
      rect: rect(6000, 6000, 300, 300),
    });
    expect(wrapped.markings.find((m) => m.id === 'K')?.parentId).toBe('W');
    const held = addPerspective(
      wrapped,
      buildPerspective(wrapped, { id: 'PS1', name: 'Mobile', startFrom: null }),
    );
    expect(entryOf(held, 'PS1', 'K')).toBeNull();
    const unwrapped = setMarkingRect(held, 'K', rect(7000, 7000, 300, 300));
    expect(unwrapped.markings.find((m) => m.id === 'K')?.parentId).toBeNull();
    expect(entryOf(unwrapped, 'PS1', 'K')).not.toBeNull();
    const proposed = removeRootsFromPerspective(unwrapped, 'PS1', ['K']);
    expect(entryOf(proposed, 'PS1', 'K')).toBeNull();
    const proposal = propose(held, proposed);
    const leave = proposal.changes.find((c) => c.field === 'items.K');
    expect(leave).toMatchObject({ from: null, to: null });
    const result = patchProject(held, proposal.changes);
    expect(result.problems).toEqual([]);
    expect(result.project.perspectives).toEqual(proposed.perspectives);
    expect(changeStatus(proposal, leave as Change, proposed).conflict).toBe(false);
  });

  it('renaming gives exactly the name change', () => {
    const proposal = propose(base, renamePerspective(base, 'PS1', 'Phone'));
    expect(proposal.changes).toMatchObject([
      {
        entity: 'perspective',
        kind: 'update',
        entityId: 'PS1',
        imageId: null,
        markingId: null,
        field: 'name',
        from: 'Mobile',
        to: 'Phone',
      },
    ]);
  });

  it('moving, sending and removing a root give exactly their change', () => {
    const moved = propose(
      base,
      moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 40, dy: 10 }]),
    );
    expect(moved.changes).toMatchObject([
      {
        entityId: 'PS1',
        kind: 'update',
        field: 'items.I1',
        imageId: 'I1',
        markingId: null,
        from: entryOf(base, 'PS1', 'I1'),
        to: {
          x: (entryOf(base, 'PS1', 'I1')?.x ?? 0) + 40,
          y: (entryOf(base, 'PS1', 'I1')?.y ?? 0) + 10,
        },
      },
    ]);
    const afterSend = sendRootsToPerspective(base, 'PS2', ['K'], null);
    const sent = propose(base, afterSend);
    expect(sent.changes).toMatchObject([
      {
        entityId: 'PS2',
        field: 'items.K',
        imageId: null,
        markingId: 'K',
        from: null,
        to: entryOf(afterSend, 'PS2', 'K'),
      },
    ]);
    const removed = propose(base, removeRootsFromPerspective(base, 'PS1', ['K']));
    expect(removed.changes).toMatchObject([
      {
        entityId: 'PS1',
        field: 'items.K',
        markingId: 'K',
        from: entryOf(base, 'PS1', 'K'),
        to: null,
      },
    ]);
  });

  it('a removed perspective carries the whole { id, name, items } value', () => {
    const proposal = propose(base, removePerspective(base, 'PS1'));
    expect(proposal.changes).toMatchObject([
      {
        entity: 'perspective',
        kind: 'remove',
        entityId: 'PS1',
        imageId: null,
        markingId: null,
        field: null,
        from: perspectiveValue(perspectiveOf(base, 'PS1')),
        to: null,
      },
    ]);
  });

  it('only the hidden layers changed: no change at all', () => {
    expect(
      computeChanges(base, setPerspectiveHiddenLayers(base, 'PS1', ['L1', 'L2'])),
    ).toEqual([]);
  });

  it('the order: perspectives in the after order, name, items, roots that left; created, then removed last; between the arrows and the annotations', () => {
    let after = renamePerspective(base, 'PS2', 'Other');
    after = moveRootsInPerspective(after, 'PS1', [{ root: 'I1', dx: 100, dy: 0 }]);
    after = removeRootsFromPerspective(after, 'PS1', ['K']);
    after = sendRootsToPerspective(after, 'PS2', ['I2'], null);
    after = withNew(after, ['I1']);
    after = removePerspective(after, 'PS3');
    after = createMarking(after, {
      id: 'N',
      containerId: 'I1',
      rect: rect(10, 10, 20, 20),
    });
    const proposal = propose(base, after);
    expect(proposal.changes.filter((c) => c.entity === 'perspective').map(label)).toEqual(
      [
        'PS1 update items.I1',
        'PS1 update items.K',
        'PS2 update name',
        'PS2 update items.I2',
        'PS4 create null',
        'PS4 update items.I1',
        'PS3 remove null',
      ],
    );
    const entities = proposal.changes.map((c) => c.entity);
    expect(entities.indexOf('marking')).toBeLessThan(entities.indexOf('perspective'));
    expect(entities.at(-1)).toBe('perspective');
    expect(proposal.formatVersion).toBe(17);
  });

  it('applying all the changes to the base gives the proposed perspectives', () => {
    let after = renamePerspective(base, 'PS2', 'Other');
    after = moveRootsInPerspective(after, 'PS1', [{ root: 'I1', dx: 100, dy: 0 }]);
    after = removeRootsFromPerspective(after, 'PS1', ['K']);
    after = sendRootsToPerspective(after, 'PS2', ['I2'], null);
    after = withNew(after, ['I1', 'K']);
    after = removePerspective(after, 'PS3');
    const changes = computeChanges(base, after);
    const result = patchProject(base, changes);
    expect(result.problems).toEqual([]);
    expect(result.project.perspectives.map((x) => x.id)).toEqual(
      after.perspectives.map((x) => x.id),
    );
    for (const expected of after.perspectives) {
      const got = perspectiveOf(result.project, expected.id);
      expect(got.name).toBe(expected.name);
      expect(perspectiveValue(got)).toEqual(perspectiveValue(expected));
    }
  });
});

describe('applying perspective changes (decision 4)', () => {
  const base = fixture();

  it('a created perspective is appended with hiddenLayers [] and its roots come from the items changes', () => {
    const after = withNew(base, ['I1', 'K']);
    const proposal = propose(base, after);
    const create = proposal.changes.find((c) => c.kind === 'create') as Change;
    const only = patchProject(base, [create]);
    expect(only.problems).toEqual([]);
    expect(only.project.perspectives.at(-1)).toEqual({
      id: 'PS4',
      name: 'New',
      hiddenLayers: [],
      items: [],
    });
    expect(only.project.perspectives.slice(0, -1)).toEqual(base.perspectives);
    const full = patchProject(base, proposal.changes);
    expect(perspectiveOf(full.project, 'PS4').items).toEqual(
      perspectiveOf(after, 'PS4').items,
    );
  });

  it('names are trimmed on create and on rename, as the perspective operations do', () => {
    const create = changeOf(propose(base, withNew(base, [])), 'perspective', 'PS4');
    const padded: Change = { ...create, to: { id: 'PS4', name: ' Team ' } };
    expect(perspectiveOf(patchProject(base, [padded]).project, 'PS4').name).toBe('Team');
    const rename = changeOf(
      propose(base, renamePerspective(base, 'PS1', 'Phone')),
      'perspective',
      'PS1',
    );
    const crew: Change = { ...rename, to: ' Crew ' };
    expect(perspectiveOf(patchProject(base, [crew]).project, 'PS1').name).toBe('Crew');
    const blank: Change = { ...rename, to: '   ' };
    expect(patchProject(base, [blank]).problems).toEqual([
      { code: 'field-mismatch', changeId: rename.id },
    ]);
    const blankCreate: Change = { ...create, to: { id: 'PS4', name: ' ' } };
    expect(patchProject(base, [blankCreate]).problems).toEqual([
      { code: 'field-mismatch', changeId: create.id },
    ]);
  });

  it('create on an existing id is entity-exists; a missing perspective is entity-missing; a bad value field-mismatch', () => {
    const create = propose(base, withNew(base, [])).changes[0] as Change;
    const again = patchProject(withNew(base, []), [create]);
    expect(again.problems).toEqual([{ code: 'entity-exists', changeId: create.id }]);

    const rename = propose(base, renamePerspective(base, 'PS1', 'Phone'))
      .changes[0] as Change;
    const missing = patchProject(removePerspective(base, 'PS1'), [rename]);
    expect(missing.problems).toEqual([{ code: 'entity-missing', changeId: rename.id }]);

    const move = propose(
      base,
      moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 1, dy: 1 }]),
    ).changes[0] as Change;
    const missingItems = patchProject(removePerspective(base, 'PS1'), [move]);
    expect(missingItems.problems).toEqual([
      { code: 'entity-missing', changeId: move.id },
    ]);
    const bad = patchProject(base, [{ ...move, to: 'nope' }]);
    expect(bad.problems).toEqual([{ code: 'field-mismatch', changeId: move.id }]);
  });

  it('removing an absent perspective does nothing; removing deletes it', () => {
    const remove = propose(base, removePerspective(base, 'PS3')).changes[0] as Change;
    expect(patchProject(base, [remove]).project.perspectives.map((x) => x.id)).toEqual([
      'PS1',
      'PS2',
    ]);
    const gone = patchProject(removePerspective(base, 'PS3'), [remove]);
    expect(gone.problems).toEqual([]);
    expect(gone.project.perspectives.map((x) => x.id)).toEqual(['PS1', 'PS2']);
  });

  it('a move keeps the position of the entry in the list; a send appends; a leave removes', () => {
    let after = moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 7, dy: 3 }]);
    after = removeRootsFromPerspective(after, 'PS1', ['I2']);
    after = sendRootsToPerspective(after, 'PS2', ['I2', 'I1'], null);
    const result = patchProject(base, computeChanges(base, after));
    expect(result.problems).toEqual([]);
    expect(result.project.perspectives.map(perspectiveValue)).toEqual(
      after.perspectives.map(perspectiveValue),
    );
    expect(perspectiveOf(result.project, 'PS1').items.map((i) => i.root)).toEqual([
      'I1',
      'K',
    ]);
  });

  it('the hidden layers and the perspectives the proposal does not name are untouched', () => {
    const hidden = setPerspectiveHiddenLayers(base, 'PS1', ['L1']);
    const changes = computeChanges(hidden, renamePerspective(hidden, 'PS2', 'Other'));
    const result = patchProject(hidden, changes);
    expect(perspectiveOf(result.project, 'PS1')).toBe(perspectiveOf(hidden, 'PS1'));
    expect(perspectiveOf(result.project, 'PS1').hiddenLayers).toEqual(['L1']);
  });

  it('an "Only me" perspective of the in-memory project survives untouched', () => {
    const only: Perspective = {
      id: 'ONLY',
      name: 'Tablet',
      hiddenLayers: ['L2'],
      items: [{ root: 'I1', x: 5, y: 5 }],
    };
    const after = renamePerspective(withNew(base, ['I2']), 'PS1', 'Phone');
    const proposal = propose(base, after);
    const mine: Project = { ...base, perspectives: [...base.perspectives, only] };
    const result = patchProject(mine, proposal.changes);
    expect(result.problems).toEqual([]);
    expect(perspectiveOf(result.project, 'ONLY')).toEqual(only);
    expect(result.project.perspectives.map((x) => x.id)).toEqual([
      'PS1',
      'PS2',
      'PS3',
      'ONLY',
      'PS4',
    ]);
    const preview = previewProject(mine, proposal).project;
    expect(perspectiveOf(preview, 'ONLY')).toEqual(only);
  });

  it('accepting everything applies and applyAccepted agrees with patchProject', () => {
    const after = renamePerspective(withNew(base, ['I1']), 'PS2', 'Other');
    const proposal = propose(base, after);
    const accepted = decided(proposal, base, { level: 'proposal', id: null }, 'accepted');
    const result = applyAccepted(base, accepted, AT);
    if (!result.ok) throw new Error(result.issues.map((i) => i.code).join());
    expect(result.project.perspectives.map(perspectiveValue)).toEqual(
      after.perspectives.map(perspectiveValue),
    );
  });
});

describe('validation of the accepted set (decision 5)', () => {
  /** W holds the canvas marking K; PS2 is empty. K leaves W and is sent to PS2. */
  function unwrapAndSend() {
    let base = createMarking(fixture(), {
      id: 'W',
      containerId: null,
      rect: rect(5000, 5000, 1000, 1000),
    });
    base = createMarking(base, {
      id: 'KK',
      containerId: null,
      rect: rect(5100, 5100, 100, 100),
    });
    expect(base.markings.find((m) => m.id === 'KK')?.parentId).toBe('W');
    const moved = setMarkingRect(base, 'KK', rect(8000, 8000, 100, 100));
    const after = sendRootsToPerspective(moved, 'PS2', ['KK'], null);
    return { base, proposal: propose(base, after) };
  }

  it('a sent root whose unwrap was not accepted is perspective-root-not-root, on the send', () => {
    const { base, proposal } = unwrapAndSend();
    const send = changeOf(proposal, 'perspective', 'PS2', 'items.KK');
    const unwrap = proposal.changes.find((c) => c.entity === 'marking') as Change;
    expect(unwrap.entityId).toBe('KK');
    const onlySend = decided(
      proposal,
      base,
      { level: 'change', id: send.id },
      'accepted',
    );
    const check = validateAccepted(base, onlySend);
    expect(check.ok).toBe(false);
    expect(check.issues).toContainEqual({
      code: 'perspective-root-not-root',
      id: 'PS2',
      otherId: 'KK',
      changeIds: [send.id],
      related: [unwrap.id],
    });
    const both = decided(proposal, base, { level: 'proposal', id: null }, 'accepted');
    expect(validateAccepted(base, both).ok).toBe(true);
  });

  it('a sent root that only becomes a root because its wrapper shrinks points to the wrapper change', () => {
    let base = createMarking(fixture(), {
      id: 'W',
      containerId: null,
      rect: rect(5000, 5000, 1000, 1000),
    });
    base = createMarking(base, {
      id: 'C',
      containerId: null,
      rect: rect(5100, 5100, 100, 100),
    });
    expect(base.markings.find((m) => m.id === 'C')?.parentId).toBe('W');
    const shrunk = setMarkingRect(base, 'W', rect(5000, 5000, 50, 50));
    expect(shrunk.markings.find((m) => m.id === 'C')?.parentId).toBeNull();
    const proposal = propose(base, sendRootsToPerspective(shrunk, 'PS2', ['C'], null));
    const send = changeOf(proposal, 'perspective', 'PS2', 'items.C');
    const resize = changeOf(proposal, 'marking', 'W', 'rect');
    const onlySend = decided(
      proposal,
      base,
      { level: 'change', id: send.id },
      'accepted',
    );
    expect(validateAccepted(base, onlySend).issues).toContainEqual({
      code: 'perspective-root-not-root',
      id: 'PS2',
      otherId: 'C',
      changeIds: [send.id],
      related: [resize.id],
    });
    const both = decided(proposal, base, { level: 'proposal', id: null }, 'accepted');
    expect(validateAccepted(base, both).ok).toBe(true);
  });

  it('a name another perspective of the project already has is perspective-duplicate-name on the create', () => {
    const base = fixture();
    const proposal = propose(base, withNew(base, ['I1']));
    const create = changeOf(proposal, 'perspective', 'PS4', null);
    const items = changeOf(proposal, 'perspective', 'PS4', 'items.I1');
    const mine: Project = {
      ...base,
      perspectives: [
        ...base.perspectives,
        { id: 'ONLY', name: 'new', hiddenLayers: [], items: [] },
      ],
    };
    const all = decided(proposal, mine, { level: 'proposal', id: null }, 'accepted');
    const check = validateAccepted(mine, all);
    expect(check.ok).toBe(false);
    const issue = check.issues.find((i) => i.code === 'perspective-duplicate-name');
    expect(issue).toEqual({
      code: 'perspective-duplicate-name',
      id: 'PS4',
      otherId: 'ONLY',
      changeIds: [create.id],
      related: [],
    });
    expect(items.id).not.toBe(create.id);
    // The undecided create is related, not in changeIds.
    const none = validateAccepted(mine, proposal);
    expect(none.issues).toEqual([]);
  });

  it('a rename to a taken name is perspective-duplicate-name on the name change', () => {
    const base = fixture();
    const proposal = propose(base, renamePerspective(base, 'PS2', 'Other'));
    const rename = changeOf(proposal, 'perspective', 'PS2', 'name');
    const mine: Project = {
      ...base,
      perspectives: [
        ...base.perspectives,
        { id: 'ONLY', name: 'other', hiddenLayers: [], items: [] },
      ],
    };
    const check = validateAccepted(
      mine,
      decided(proposal, mine, { level: 'change', id: rename.id }, 'accepted'),
    );
    expect(check.issues).toEqual([
      {
        code: 'perspective-duplicate-name',
        id: 'ONLY',
        otherId: 'PS2',
        changeIds: [rename.id],
        related: [],
      },
    ]);
  });
});

describe('conflicts, locks and dependencies (decisions 6 and 7)', () => {
  const base = fixture();

  it('currentValue reads the whole perspective, its name and one root entry', () => {
    const create = propose(base, withNew(base, ['I1'])).changes;
    const rename = propose(base, renamePerspective(base, 'PS1', 'Phone'))
      .changes[0] as Change;
    expect(currentValue(base, rename)).toBe('Mobile');
    const remove = propose(base, removePerspective(base, 'PS1')).changes[0] as Change;
    expect(currentValue(base, remove)).toEqual(
      perspectiveValue(perspectiveOf(base, 'PS1')),
    );
    const send = create[1] as Change;
    expect(currentValue(base, send)).toBeUndefined();
    expect(currentValue(withNew(base, []), send)).toBeNull();
    const move = propose(
      base,
      moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 1, dy: 1 }]),
    ).changes[0] as Change;
    expect(currentValue(base, move)).toEqual(entryOf(base, 'PS1', 'I1'));
  });

  it('a name changed after the proposal, or a perspective that is gone, is a conflict', () => {
    const proposal = propose(base, renamePerspective(base, 'PS1', 'Phone'));
    const rename = proposal.changes[0] as Change;
    expect(changeStatus(proposal, rename, base).conflict).toBe(false);
    expect(
      changeStatus(proposal, rename, renamePerspective(base, 'PS1', 'Else')).conflict,
    ).toBe(true);
    expect(changeStatus(proposal, rename, removePerspective(base, 'PS1')).conflict).toBe(
      true,
    );
  });

  it('an items change conflicts when the entry changed after the proposal, not on a created perspective', () => {
    const proposal = propose(
      base,
      moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 30, dy: 0 }]),
    );
    const move = proposal.changes[0] as Change;
    expect(changeStatus(proposal, move, base).conflict).toBe(false);
    const later = moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 5, dy: 5 }]);
    expect(changeStatus(proposal, move, later).conflict).toBe(true);
    const gone = removeRootsFromPerspective(base, 'PS1', ['I1']);
    expect(changeStatus(proposal, move, gone).conflict).toBe(true);

    const created = propose(base, withNew(base, ['I1']));
    const send = changeOf(created, 'perspective', 'PS4', 'items.I1');
    expect(changeStatus(created, send, base).conflict).toBe(false);
    // A send is a conflict when the root is in the perspective already.
    const sent = propose(base, sendRootsToPerspective(base, 'PS2', ['I1'], null));
    expect(changeStatus(sent, sent.changes[0] as Change, base).conflict).toBe(false);
    expect(
      changeStatus(
        sent,
        sent.changes[0] as Change,
        sendRootsToPerspective(base, 'PS2', ['I1'], null),
      ).conflict,
    ).toBe(true);
  });

  it('a remove conflicts when the roots changed or it is gone, not when only hiddenLayers changed', () => {
    const proposal = propose(base, removePerspective(base, 'PS1'));
    const remove = proposal.changes[0] as Change;
    expect(changeStatus(proposal, remove, base).conflict).toBe(false);
    expect(
      changeStatus(proposal, remove, setPerspectiveHiddenLayers(base, 'PS1', ['L1']))
        .conflict,
    ).toBe(false);
    expect(
      changeStatus(
        proposal,
        remove,
        moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 1, dy: 1 }]),
      ).conflict,
    ).toBe(true);
    expect(
      changeStatus(proposal, remove, renamePerspective(base, 'PS1', 'Else')).conflict,
    ).toBe(true);
    expect(changeStatus(proposal, remove, removePerspective(base, 'PS1')).conflict).toBe(
      true,
    );
  });

  it('moving a locked root carries the locked warning; sending and removing do not', () => {
    const proposal = propose(
      base,
      moveRootsInPerspective(
        removeRootsFromPerspective(
          sendRootsToPerspective(base, 'PS2', ['I2'], null),
          'PS1',
          ['K'],
        ),
        'PS1',
        [
          { root: 'I1', dx: 9, dy: 9 },
          { root: 'I2', dx: 9, dy: 9 },
        ],
      ),
    );
    const move = changeOf(proposal, 'perspective', 'PS1', 'items.I1');
    const send = changeOf(proposal, 'perspective', 'PS2', 'items.I2');
    const leave = changeOf(proposal, 'perspective', 'PS1', 'items.K');
    const locked = setMarkingLocked(setImageLocked(base, 'I1', true), 'K', true);
    expect(changeStatus(proposal, move, base).locked).toBe(false);
    expect(changeStatus(proposal, move, locked).locked).toBe(true);
    const lockedI2 = setImageLocked(base, 'I2', true);
    expect(changeStatus(proposal, send, lockedI2).locked).toBe(false);
    expect(changeStatus(proposal, leave, locked).locked).toBe(false);

    const markingMove = propose(
      base,
      moveRootsInPerspective(base, 'PS1', [{ root: 'K', dx: 4, dy: 4 }]),
    );
    const km = markingMove.changes[0] as Change;
    expect(changeStatus(markingMove, km, base).locked).toBe(false);
    expect(changeStatus(markingMove, km, locked).locked).toBe(true);
  });

  it('sending a root the proposal creates requires its creation, and rejecting the creation rejects the send', () => {
    let after = addContainer(base, {
      id: 'I9',
      file: 'images/nova.jpg',
      width: 100,
      height: 100,
    });
    after = sendRootsToPerspective(after, 'PS2', ['I9'], null);
    const proposal = propose(base, after);
    const creation = changeOf(proposal, 'image', 'I9', null);
    const send = changeOf(proposal, 'perspective', 'PS2', 'items.I9');
    const accepted = decided(
      proposal,
      base,
      { level: 'change', id: send.id },
      'accepted',
    );
    expect(stateOf(accepted, creation.id)).toBe('accepted');
    const rejected = decided(
      proposal,
      base,
      { level: 'change', id: creation.id },
      'rejected',
    );
    expect(stateOf(rejected, send.id)).toBe('rejected');
  });

  it('rejecting the creation of a perspective rejects its roots, accepting a root accepts the creation', () => {
    const proposal = propose(base, withNew(base, ['I1', 'K']));
    const create = changeOf(proposal, 'perspective', 'PS4', null);
    const roots = [
      changeOf(proposal, 'perspective', 'PS4', 'items.I1'),
      changeOf(proposal, 'perspective', 'PS4', 'items.K'),
    ];
    const rejected = decided(
      proposal,
      base,
      { level: 'change', id: create.id },
      'rejected',
    );
    for (const c of roots) expect(stateOf(rejected, c.id)).toBe('rejected');
    const accepted = decided(
      proposal,
      base,
      { level: 'change', id: (roots[0] as Change).id },
      'accepted',
    );
    expect(stateOf(accepted, create.id)).toBe('accepted');
    expect(stateOf(accepted, (roots[1] as Change).id)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The review model (stage #2802, PP2): decisions 1, 15, 16 and 17

describe('the review tree (decision 1)', () => {
  const base = fixture();

  /** Creates PS4 "New" with a container root and a canvas root, and renames PS1 to "Phone". */
  function scenario() {
    const after = renamePerspective(withNew(base, ['I1', 'K']), 'PS1', 'Phone');
    const proposal = propose(base, after);
    return { after, proposal, tree: reviewTree(proposal, base) };
  }

  it('the creation and the rename are in the Project group; each items change is under its root', () => {
    const { proposal, tree } = scenario();
    const create = changeOf(proposal, 'perspective', 'PS4', null);
    const rename = changeOf(proposal, 'perspective', 'PS1', 'name');
    const container = changeOf(proposal, 'perspective', 'PS4', 'items.I1');
    const canvas = changeOf(proposal, 'perspective', 'PS4', 'items.K');
    expect(tree.nodes.get('project:')?.changeIds).toEqual([rename.id, create.id]);
    expect(tree.nodes.get('image:I1')?.changeIds).toEqual([container.id]);
    expect(tree.nodes.get('item:K')?.changeIds).toEqual([canvas.id]);
    expect(tree.nodes.get('canvas:')?.children.map((n) => n.id)).toEqual(['K']);
    expect(tree.changeIdsOf({ level: 'canvas', id: null })).toEqual([canvas.id]);
  });

  it('deciding a root level decides its perspective changes, and the counts and "partial" hold', () => {
    const { proposal, tree } = scenario();
    const create = changeOf(proposal, 'perspective', 'PS4', null);
    const container = changeOf(proposal, 'perspective', 'PS4', 'items.I1');
    const canvas = changeOf(proposal, 'perspective', 'PS4', 'items.K');
    const accepted = decided(proposal, base, { level: 'image', id: 'I1' }, 'accepted');
    expect(stateOf(accepted, container.id)).toBe('accepted');
    // The root's change requires the creation of the perspective it enters.
    expect(stateOf(accepted, create.id)).toBe('accepted');
    expect(stateOf(accepted, canvas.id)).toBeNull();
    const project = summarizeDecisions(
      accepted,
      tree.changeIdsOf({ level: 'project', id: null }),
    );
    expect(project).toMatchObject({
      state: 'partial',
      total: 2,
      accepted: 1,
      undecided: 1,
    });
    const item = decided(accepted, base, { level: 'item', id: 'K' }, 'rejected');
    expect(stateOf(item, canvas.id)).toBe('rejected');
    expect(
      summarizeDecisions(item, tree.changeIdsOf({ level: 'proposal', id: null })),
    ).toMatchObject({
      state: 'partial',
      total: 4,
      accepted: 2,
      rejected: 1,
    });
  });

  it('rejecting the creation rejects the items changes that depend on it', () => {
    const { proposal } = scenario();
    const create = changeOf(proposal, 'perspective', 'PS4', null);
    const rejected = decided(
      proposal,
      base,
      { level: 'change', id: create.id },
      'rejected',
    );
    expect(
      stateOf(rejected, changeOf(proposal, 'perspective', 'PS4', 'items.I1').id),
    ).toBe('rejected');
    expect(
      stateOf(rejected, changeOf(proposal, 'perspective', 'PS4', 'items.K').id),
    ).toBe('rejected');
    expect(
      stateOf(rejected, changeOf(proposal, 'perspective', 'PS1', 'name').id),
    ).toBeNull();
  });

  it('a level that only has perspective changes is "changed"; one with a single move is too', () => {
    const { proposal, tree } = scenario();
    const own = (key: string) =>
      tree.nodes
        .get(key)
        ?.changeIds.map((id) => proposal.changes.find((c) => c.id === id) as Change) ??
      [];
    expect(levelType('image', 'I1', own('image:I1'))).toBe('changed');
    expect(levelType('item', 'K', own('item:K'))).toBe('changed');
    expect(levelType('project', null, own('project:'))).toBe('created');
    const moved = propose(
      base,
      moveRootsInPerspective(base, 'PS1', [{ root: 'I1', dx: 40, dy: 0 }]),
    );
    const only = moved.changes.filter((c) => c.imageId === 'I1');
    expect(only).toHaveLength(1);
    expect(levelType('image', 'I1', only)).toBe('changed');
  });
});

describe('the change type and the filter (decision 16)', () => {
  const base = fixture();

  it('changeType: create, remove, rename, send, leave and move', () => {
    const created = propose(base, withNew(base, ['I1']));
    expect(changeType(changeOf(created, 'perspective', 'PS4', null))).toBe('created');
    expect(changeType(changeOf(created, 'perspective', 'PS4', 'items.I1'))).toBe(
      'changed',
    );
    const removed = propose(base, removePerspective(base, 'PS3'));
    expect(changeType(changeOf(removed, 'perspective', 'PS3', null))).toBe('removed');
    const renamed = propose(base, renamePerspective(base, 'PS1', 'Phone'));
    expect(changeType(changeOf(renamed, 'perspective', 'PS1', 'name'))).toBe('changed');
    const left = propose(base, removeRootsFromPerspective(base, 'PS1', ['K']));
    expect(changeType(changeOf(left, 'perspective', 'PS1', 'items.K'))).toBe('changed');
    const moved = propose(
      base,
      moveRootsInPerspective(base, 'PS1', [{ root: 'K', dx: 20, dy: 0 }]),
    );
    expect(changeType(changeOf(moved, 'perspective', 'PS1', 'items.K'))).toBe('moved');
  });

  it('onlyPerspective with the open perspective id keeps only its changes', () => {
    let after = renamePerspective(base, 'PS1', 'Phone');
    after = sendRootsToPerspective(after, 'PS2', ['K'], null);
    const proposal = propose(base, after);
    expect(proposal.changes.filter((c) => c.entity === 'perspective')).toHaveLength(2);
    const filters = { ...NO_FILTERS, onlyPerspective: true };
    const ids = (open: string | null) =>
      filterChanges(proposal, base, filters, new Set(), new Set(), open).map(
        (c) => c.entityId,
      );
    expect(ids('PS1')).toEqual(['PS1']);
    expect(ids('PS2')).toEqual(['PS2']);
    // With the Main one open there is no perspective to narrow to: the filter does not restrict.
    expect(ids(null)).toEqual(['PS1', 'PS2']);
    expect(
      filterChanges(proposal, base, NO_FILTERS, new Set(), new Set(), 'PS1'),
    ).toHaveLength(2);
  });

  it('effectiveFilters turns onlyPerspective off with the Main one open and keeps the rest', () => {
    const on = { ...NO_FILTERS, onlyPerspective: true, types: ['removed' as const] };
    expect(effectiveFilters(on, null)).toEqual({ ...on, onlyPerspective: false });
    expect(
      hasActiveFilters(effectiveFilters({ ...NO_FILTERS, onlyPerspective: true }, null)),
    ).toBe(false);
    expect(effectiveFilters(on, 'PS1')).toBe(on);
  });

  it('onlyPerspective keeps the other filters working with it and counts as an active filter', () => {
    expect(hasActiveFilters(NO_FILTERS)).toBe(false);
    expect(NO_FILTERS.onlyPerspective).toBe(false);
    expect(hasActiveFilters({ ...NO_FILTERS, onlyPerspective: true })).toBe(true);
    let after = renamePerspective(base, 'PS1', 'Phone');
    after = removePerspective(after, 'PS3');
    const proposal = propose(base, after);
    const kept = filterChanges(
      proposal,
      base,
      { ...NO_FILTERS, onlyPerspective: true, types: ['removed'] },
      new Set(),
      new Set(),
      'PS1',
    );
    expect(kept).toEqual([]);
  });
});

describe('the quick review (decision 15)', () => {
  it('a proposal with one perspective change is not eligible', () => {
    const base = fixture();
    const proposal = propose(base, renamePerspective(base, 'PS1', 'Phone'));
    expect(proposal.changes).toHaveLength(1);
    expect(quickReviewOf(proposal, base)).toEqual({ ok: false, reason: 'entity' });
  });
});

describe('comparison and revision of superseding proposals (decision 17)', () => {
  const base = fixture();

  /** PS<id> "Mobile2" with I1 and K, built with another perspective id each time. */
  const recreated = (id: string) =>
    sendRootsToPerspective(
      addPerspective(
        base,
        buildPerspective(base, { id, name: 'Mobile2', startFrom: 'empty' }),
      ),
      id,
      ['I1', 'K'],
      null,
    );

  it('a perspective recreated with another id, and its items changes, count as the same change', () => {
    const first = propose(base, recreated('PSA'));
    const second = propose(base, recreated('PSB'), { id: 'P2' });
    const result = compareProposals(first, second);
    expect([...result.values()]).toEqual(['same', 'same', 'same']);
  });

  it('two created roots with the same path pair one by one, in order', () => {
    const two = (a: string, b: string) => {
      let p = createMarking(base, {
        id: a,
        containerId: null,
        rect: rect(7000, 7000, 50, 50),
        name: 'Same',
      });
      p = createMarking(p, {
        id: b,
        containerId: null,
        rect: rect(7300, 7000, 50, 50),
        name: 'Same',
      });
      return sendRootsToPerspective(p, 'PS2', [a, b], null);
    };
    const first = propose(base, two('N1', 'N2'));
    const second = propose(base, two('N3', 'N4'), { id: 'P2' });
    const items = first.changes.filter((c) => c.entity === 'perspective');
    expect(items).toHaveLength(2);
    const result = compareProposals(first, second);
    expect(items.map((c) => result.get(c.id))).toEqual(['same', 'same']);
  });

  it('another name, another root or another position is different or missing', () => {
    const first = propose(base, recreated('PSA'));
    const other = sendRootsToPerspective(
      addPerspective(
        base,
        buildPerspective(base, { id: 'PSB', name: 'Mobile2', startFrom: 'empty' }),
      ),
      'PSB',
      ['I1'],
      null,
    );
    const result = compareProposals(first, propose(base, other, { id: 'P2' }));
    const byField = (field: string | null) =>
      result.get(changeOf(first, 'perspective', 'PSA', field).id);
    expect(byField(null)).toBe('same');
    expect(byField('items.I1')).toBe('same');
    expect(byField('items.K')).toBe('different');
    const renamed = propose(base, renamePerspective(base, 'PS1', 'Phone'));
    const otherName = propose(base, renamePerspective(base, 'PS1', 'Tablet'), {
      id: 'P2',
    });
    expect(compareProposals(renamed, otherName).get(renamed.changes[0]?.id ?? '')).toBe(
      'different',
    );
    expect(
      compareProposals(renamed, propose(base, base, { id: 'P2' })).get(
        renamed.changes[0]?.id ?? '',
      ),
    ).toBe('missing');
  });

  it('the proposed state of a revision has the perspective changes; an accepted one is frozen', () => {
    const after = recreated('PSA');
    const proposal = propose(base, after);
    const prep = prepareRevision(base, proposal, []);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    expect(prep.proposed.perspectives.map((x) => perspectiveValue(x))).toEqual(
      after.perspectives.map((x) => perspectiveValue(x)),
    );
    const key = changeOf(proposal, 'perspective', 'PSA', 'items.K');
    const dropped = prepareRevision(base, proposal, [key.id]);
    expect(dropped.ok && dropped.dropped).toEqual([key.id]);
    const accepted = decided(proposal, base, { level: 'change', id: key.id }, 'accepted');
    const frozen = prepareRevision(base, accepted, [key.id]);
    expect(frozen.ok).toBe(false);
    // The creation is accepted with it, so the creation cannot go either.
    const asCreate = prepareRevision(base, accepted, [
      changeOf(proposal, 'perspective', 'PSA', null).id,
    ]);
    expect(asCreate.ok).toBe(false);
  });

  it('a batch that removes a root or sends one retires or adds the perspective changes', () => {
    const proposal = propose(
      base,
      sendRootsToPerspective(base, 'PS2', ['K', 'I1'], null),
    );
    const [first, second] = proposal.changes;
    expect(proposal.changes).toHaveLength(2);
    // Dropping `items.K` and sending I2 as well.
    const result = reviseProposal(base, proposal, {
      drop: [first?.id ?? ''],
      at: AT,
      after: sendRootsToPerspective(base, 'PS2', ['I1', 'I2'], null),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.dropped).toEqual([first?.id]);
    expect(result.summary.added).toHaveLength(1);
    expect(result.proposal.changes.some((c) => c.id === second?.id)).toBe(true);
  });

  it('a batch that deletes a sent root retires its items change', () => {
    const proposal = propose(base, sendRootsToPerspective(base, 'PS2', ['K'], null));
    const result = reviseProposal(base, proposal, {
      drop: [],
      at: AT,
      after: removeContainer(sendRootsToPerspective(base, 'PS2', ['K'], null), 'I2'),
    });
    expect(result.ok).toBe(true);
    // The removal of I2 is new; K is still a root, so its change stays.
    if (result.ok) expect(result.summary.dropped).toEqual([]);
    const gone = reviseProposal(base, proposal, {
      drop: [],
      at: AT,
      after: createMarking(sendRootsToPerspective(base, 'PS2', ['K'], null), {
        id: 'W',
        containerId: null,
        rect: rect(5900, 5900, 600, 600),
      }),
    });
    expect(gone.ok).toBe(true);
    // W wraps K: K is no longer a root, so the perspective entry for it is retired.
    if (gone.ok) expect(gone.summary.dropped).toHaveLength(1);
  });
});
