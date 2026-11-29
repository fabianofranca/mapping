// Proposals compare the stored structure (stage #3087 MS5, decision 13): the marking field `parent`
// (`{ parentId, slot? }`) of a materialized marking, the stored `parentId` and `slot` of a created one
// applied as they come, the dependency on a created parent, the creation rule for a proposal at 14 or
// earlier and `formatVersion` 15, written only when the proposal uses it.
import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_STRUCTURE_FORMAT_VERSION,
  applyAccepted,
  approximateMeasurer,
  changeStatus,
  parseProposal,
  previewProject,
  removeAnnotation,
  proposalFormatVersionFor,
  requiredChanges,
  serializeProposal,
  setMarkingParent,
  usesStructure,
  validateAccepted,
  type Project,
  type Proposal,
} from '../../src/model';
import {
  SPEC_ID,
  addObservation,
  addStructured,
  rectOf,
  structureBase,
  structureCatalog,
} from '../support/structureLibrary';
import { AT, LATER, changeOf, decided, propose } from './proposalFixtures';

const toParent = (
  p: Project,
  id: string,
  parentId: string | null,
  slot?: string,
): Project =>
  setMarkingParent(
    p,
    structureCatalog,
    approximateMeasurer,
    id,
    parentId === null ? null : { parentId, ...(slot === undefined ? {} : { slot }) },
  );

/** `Area` (observation), a `panel` `P` and two loose `tile`s `T1`, `T2` (the creation rule gave `Area`). */
function baseProject(): Project {
  let p = addObservation(structureBase, 'Area', {
    x: 10,
    y: 10,
    width: 900,
    height: 700,
  });
  p = addStructured(p, 'P', 'panel', { center: { x: 300, y: 200 } });
  p = addStructured(p, 'T1', 'tile', { center: { x: 700, y: 500 } });
  p = addStructured(p, 'T2', 'tile', { center: { x: 700, y: 600 } });
  return toParent(toParent(p, 'T1', null), 'T2', null);
}

const acceptAll = (p: Proposal, project: Project): Proposal =>
  decided(p, project, { level: 'proposal', id: null }, 'accepted');

function apply(project: Project, p: Proposal): Project {
  const result = applyAccepted(project, acceptAll(p, project), LATER);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.project;
}

const markingOf = (p: Project, id: string) => {
  const m = p.markings.find((x) => x.id === id);
  if (!m) throw new Error(`marking ${id} not found`);
  return m;
};

describe('the parent field of a materialized marking', () => {
  it('a new parent and slot is one `parent` change with from and to, and applies', () => {
    const base = baseProject();
    const after = toParent(base, 'T1', 'P', 'left');
    const p = propose(base, after);
    const change = changeOf(p, 'marking', 'T1', 'parent');
    expect(change.kind).toBe('update');
    expect(change.from).toEqual({ parentId: null });
    expect(change.to).toEqual({ parentId: 'P', slot: 'left' });
    const result = apply(base, p);
    expect(markingOf(result, 'T1')).toMatchObject({ parentId: 'P', slot: 'left' });
    expect(result.markings.map((m) => [m.id, m.parentId, m.slot])).toEqual(
      after.markings.map((m) => [m.id, m.parentId, m.slot]),
    );
  });

  it('a change of slot only and a change to loose are also changes', () => {
    const inLeft = toParent(baseProject(), 'T1', 'P', 'left');
    const toRight = propose(inLeft, toParent(inLeft, 'T1', 'P', 'right'));
    expect(changeOf(toRight, 'marking', 'T1', 'parent')).toMatchObject({
      from: { parentId: 'P', slot: 'left' },
      to: { parentId: 'P', slot: 'right' },
    });
    const loose = propose(inLeft, toParent(inLeft, 'T1', null));
    expect(changeOf(loose, 'marking', 'T1', 'parent')).toMatchObject({
      from: { parentId: 'P', slot: 'left' },
      to: { parentId: null },
    });
    expect(markingOf(apply(inLeft, loose), 'T1')).toMatchObject({ parentId: null });
    expect(markingOf(apply(inLeft, loose), 'T1').slot).toBeUndefined();
  });

  it('an observation marking never has a parent change: its parent comes from the geometry', () => {
    const base = baseProject();
    const moved = { x: 20, y: 20, width: 100, height: 100 };
    const withObs = addObservation(base, 'O', moved);
    const p = propose(base, withObs);
    expect(p.changes.some((c) => c.field === 'parent')).toBe(false);
  });

  it('is a conflict when `from` is not the current parent, and accepting overwrites it', () => {
    const base = baseProject();
    const p = propose(base, toParent(base, 'T1', 'P', 'left'));
    const change = changeOf(p, 'marking', 'T1', 'parent');
    expect(changeStatus(p, change, base).conflict).toBe(false);
    const elsewhere = toParent(base, 'T1', 'P', 'right');
    expect(changeStatus(p, change, elsewhere)).toMatchObject({
      conflict: true,
      current: { parentId: 'P', slot: 'right' },
    });
    const result = apply(elsewhere, p);
    expect(markingOf(result, 'T1')).toMatchObject({ parentId: 'P', slot: 'left' });
  });

  it('the changed parent is required to exist: a created parent is required by the change', () => {
    const base = baseProject();
    const withNew = addStructured(base, 'P2', 'panel', { center: { x: 300, y: 500 } });
    const after = toParent(withNew, 'T1', 'P2', 'left');
    const p = propose(base, after);
    const parent = changeOf(p, 'marking', 'T1', 'parent');
    const created = p.changes.find((c) => c.kind === 'create' && c.entityId === 'P2');
    expect(created).toBeDefined();
    expect(requiredChanges(p, [parent.id])).toContain(created?.id);
  });
});

describe('a created materialized marking', () => {
  /** `Area`, a `panel` and two tiles born in its slots: the proposed structure. */
  function proposedTree(): { base: Project; after: Project } {
    const base = addObservation(structureBase, 'Area', {
      x: 10,
      y: 10,
      width: 900,
      height: 700,
    });
    let after = addStructured(base, 'P', 'panel', { center: { x: 300, y: 200 } });
    after = addStructured(after, 'T1', 'tile', { parentId: 'P', slot: 'left' });
    after = addStructured(after, 'T2', 'tile', { parentId: 'P', slot: 'right' });
    return { base, after };
  }

  it('keeps its stored parent and slot when applied', () => {
    const { base, after } = proposedTree();
    expect(markingOf(after, 'T1')).toMatchObject({ parentId: 'P', slot: 'left' });
    const p = propose(base, after);
    const created = changeOf(p, 'marking', 'T1', null);
    expect(created.to).toMatchObject({ parentId: 'P', slot: 'left' });
    const result = apply(base, p);
    for (const id of ['P', 'T1', 'T2']) {
      expect(markingOf(result, id).parentId).toBe(markingOf(after, id).parentId);
      expect(markingOf(result, id).slot).toBe(markingOf(after, id).slot);
    }
    expect(markingOf(result, 'T1')).toMatchObject({ parentId: 'P', slot: 'left' });
    expect(markingOf(result, 'T2')).toMatchObject({ parentId: 'P', slot: 'right' });
  });

  it('stays the child when it crosses the edge of its parent', () => {
    const { base, after } = proposedTree();
    const far = {
      ...after,
      markings: after.markings.map((m) =>
        m.id === 'T2' ? { ...m, rect: { ...m.rect, x: m.rect.x + 400 } } : m,
      ),
    };
    const result = apply(base, propose(base, far));
    expect(markingOf(result, 'T2')).toMatchObject({ parentId: 'P', slot: 'right' });
    expect(rectOf(result, 'T2')).toEqual(rectOf(far, 'T2'));
  });

  it('depends on the creation of its parent when both are created', () => {
    const { base, after } = proposedTree();
    const p = propose(base, after);
    const child = changeOf(p, 'marking', 'T1', null);
    const parent = changeOf(p, 'marking', 'P', null);
    expect(requiredChanges(p, [child.id])).toContain(parent.id);
  });

  it('the preview and the validation give the same structure as applying', () => {
    const { base, after } = proposedTree();
    const p = acceptAll(propose(base, after), base);
    const preview = previewProject(base, p).project;
    const validated = validateAccepted(base, p);
    expect(validated.ok).toBe(true);
    for (const project of [preview, validated.project]) {
      expect(markingOf(project, 'T1')).toMatchObject({ parentId: 'P', slot: 'left' });
    }
  });
});

describe('a proposal at 14 or earlier applies the creation rule', () => {
  /** A created materialized marking whose stored parent is not the one the geometry gives. */
  function storedAgainstGeometry(): { base: Project; after: Project } {
    const base = addObservation(structureBase, 'Area', {
      x: 10,
      y: 10,
      width: 900,
      height: 700,
    });
    // Created inside `Area`'s box, then dropped loose: the stored parent is `null`, the geometry says `Area`.
    const created = addStructured(base, 'T1', 'tile', { center: { x: 300, y: 300 } });
    return { base, after: toParent(created, 'T1', null) };
  }

  it('the stored parent needs 15; at 14 the same tree as today comes out (the geometry parent)', () => {
    const { base, after } = storedAgainstGeometry();
    expect(markingOf(after, 'T1').parentId).toBeNull();
    const p = propose(base, after);
    expect(p.formatVersion).toBe(PROPOSAL_STRUCTURE_FORMAT_VERSION);
    expect(markingOf(apply(base, p), 'T1').parentId).toBeNull();
    const old = { ...p, formatVersion: 14 } as Proposal;
    expect(markingOf(apply(base, old), 'T1').parentId).toBe('Area');
  });

  it('an old proposal with an observation parent in the value gives the geometry tree', () => {
    const base = addObservation(structureBase, 'Area', {
      x: 10,
      y: 10,
      width: 900,
      height: 700,
    });
    const after = addStructured(base, 'T1', 'tile', { center: { x: 300, y: 300 } });
    expect(markingOf(after, 'T1').parentId).toBe('Area');
    const old = { ...propose(base, after), formatVersion: 14 } as Proposal;
    expect(markingOf(apply(base, old), 'T1').parentId).toBe('Area');
  });
});

describe('the version is written only when the proposal uses it', () => {
  it('a parent change writes 15', () => {
    const base = baseProject();
    const p = propose(base, toParent(base, 'T1', 'P', 'left'));
    expect(p.formatVersion).toBe(PROPOSAL_STRUCTURE_FORMAT_VERSION);
    expect(usesStructure(p.changes)).toBe(true);
    expect(proposalFormatVersionFor(p.changes, 4)).toBe(15);
    expect(proposalFormatVersionFor([], 5, 15)).toBe(15);
  });

  it('a created materialized marking with a parent or a slot writes 15', () => {
    const base = addObservation(structureBase, 'Area', {
      x: 10,
      y: 10,
      width: 900,
      height: 700,
    });
    const inArea = addStructured(base, 'T1', 'tile', { center: { x: 300, y: 300 } });
    expect(propose(base, inArea).formatVersion).toBe(15);
    const withPanel = addStructured(base, 'P', 'panel', { center: { x: 300, y: 200 } });
    const withSlot = addStructured(withPanel, 'T2', 'tile', {
      parentId: 'P',
      slot: 'left',
    });
    expect(propose(base, withSlot).formatVersion).toBe(15);
  });

  it('a proposal that touches no structure keeps its version', () => {
    const base = baseProject();
    const moved = {
      ...base,
      markings: base.markings.map((m) =>
        m.id === 'T1' ? { ...m, rect: { ...m.rect, x: m.rect.x + 5 } } : m,
      ),
    };
    const p = propose(base, moved);
    expect(p.formatVersion).toBe(4);
    expect(usesStructure(p.changes)).toBe(false);
    // A created observation marking and a created loose materialized marking use no structure.
    const obs = propose(
      base,
      addObservation(base, 'O', { x: 20, y: 20, width: 40, height: 40 }),
    );
    expect(obs.formatVersion).toBe(4);
    const loose = addStructured(base, 'T3', 'tile', {
      center: { x: 950, y: 750 },
    });
    expect(markingOf(loose, 'T3').parentId).toBeNull();
    expect(propose(base, loose).formatVersion).toBe(4);
  });

  it('15 is a version that is read, and an earlier file with the structure is refused', () => {
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(15);
    const base = baseProject();
    const p = propose(base, toParent(base, 'T1', 'P', 'left'));
    const parsed = parseProposal(JSON.parse(serializeProposal(p)));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.proposal.formatVersion).toBe(15);
    const old = JSON.parse(serializeProposal(p)) as Record<string, unknown>;
    old.formatVersion = 14;
    const refused = parseProposal(old);
    expect(refused.ok).toBe(false);
    if (!refused.ok)
      expect(refused.errors.join('\n')).toContain('formatVersion 15 or later');
  });

  it('a specialization id is still the library one', () => {
    expect(SPEC_ID).toBe('structure');
    expect(AT < LATER).toBe(true);
  });
});

describe('an annotation that changes the nature settles the markings', () => {
  it('a child that stops being materialized takes its parent from the geometry again', () => {
    const base = toParent(baseProject(), 'T1', 'P', 'left');
    const after = removeAnnotation(base, 'A_T1');
    // The marking is an observation one now: no slot, and a parent only by geometry.
    expect(markingOf(after, 'T1').slot).toBeUndefined();
    expect(markingOf(after, 'T1').parentId).not.toBe('P');
    const p = propose(base, after);
    expect(p.changes.map((c) => [c.entity, c.kind])).toEqual([['annotation', 'remove']]);
    const result = apply(base, p);
    expect(markingOf(result, 'T1').parentId).toBe(markingOf(after, 'T1').parentId);
    expect(markingOf(result, 'T1').slot).toBeUndefined();
  });
});
