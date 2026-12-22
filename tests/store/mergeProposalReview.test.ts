import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildMergeProposal,
  mergeProjects,
  PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
  PROPOSAL_MERGE_FORMAT_VERSION,
  renameMarking,
  setMarkingRect,
  validateProject,
  type MergeResult,
  type Project,
  type Proposal,
} from '../../src/model';
import { locale } from '../../src/store/settings';
import { sampleProject } from '../model/fixtures';
import { diskProposal, openHarness } from './proposalHarness';

// The review of a merge proposal in the app (stage #3220, MG2, decision 17): it reads like any
// proposal with conflicts, its changes show as conflicts, Overwrite (accept) gives theirs and Keep
// current (reject) gives ours, and the rewritten file keeps `merge` and its `formatVersion`.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(() => localStorage.clear());

const KEPT = [{ entity: 'perspective', id: 'P1', field: null }] as const;

/** Ours and theirs rename M4 and M1 differently: two conflicts, merged project = ours. */
function mergeScenario(): { project: Project; proposal: Proposal; result: MergeResult } {
  const base = sampleProject();
  const edit = (p: Project, who: string): Project =>
    renameMarking(renameMarking(p, 'M4', `${who} M4`), 'M1', `${who} M1`);
  const result = mergeProjects(base, edit(base, 'Ours'), edit(base, 'Theirs'));
  if ('refused' in result) throw new Error('merge refused');
  // The harness opens the project at revision 3.
  const proposal = {
    ...buildMergeProposal(
      { ...result, kept: [...KEPT] },
      { id: 'MERGE', createdAt: '2026-11-29T12:00:00.000Z' },
    ),
    baseRevision: 3,
  };
  return { project: result.project, proposal, result };
}

const nameOf = (p: Project | null, id: string) =>
  p?.markings.find((m) => m.id === id)?.name;

describe('review of a merge proposal', () => {
  it('the app reads it and its changes show as conflicts', async () => {
    const { project, proposal } = mergeScenario();
    expect(proposal.changes).toHaveLength(2);
    const h = await openHarness({ project, proposals: [proposal] });
    const listed = h.session.proposals.list.value.find((p) => p.id === 'MERGE');
    expect(listed?.merge).toEqual({ kept: [...KEPT] });
    expect(listed?.formatVersion).toBe(PROPOSAL_MERGE_FORMAT_VERSION);
    expect(h.review.open('MERGE').ok).toBe(true);
    expect([...h.review.derived.conflictIds.value].sort()).toEqual(
      proposal.changes.map((c) => c.id).sort(),
    );
  });

  it('accepting (Overwrite) and applying gives theirs; the file keeps `merge` and the version', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openHarness({ project, proposals: [proposal] });
    expect(h.review.open('MERGE').ok).toBe(true);
    expect((await h.review.decide({ level: 'proposal', id: null }, 'accepted'))?.ok).toBe(
      true,
    );
    expect(await h.review.apply()).toMatchObject({ ok: true });
    const after = h.session.store.project.value;
    expect(nameOf(after, 'M4')).toBe('Theirs M4');
    expect(nameOf(after, 'M1')).toBe('Theirs M1');
    expect(validateProject(after as Project)).toEqual([]);
    const disk = await diskProposal(h.root, 'MERGE');
    expect(disk.merge).toEqual({ kept: [...KEPT] });
    expect(disk.formatVersion).toBe(PROPOSAL_MERGE_FORMAT_VERSION);
    expect(Object.keys(disk.applied)).toHaveLength(2);
  });

  it('rejecting (Keep current) one change and accepting the other gives ours and theirs', async () => {
    const { project, proposal } = mergeScenario();
    const [first, second] = proposal.changes;
    const h = await openHarness({ project, proposals: [proposal] });
    expect(h.review.open('MERGE').ok).toBe(true);
    await h.review.decide({ level: 'change', id: first!.id }, 'rejected');
    await h.review.decide({ level: 'change', id: second!.id }, 'accepted');
    expect(await h.review.apply()).toMatchObject({ ok: true });
    const after = h.session.store.project.value;
    const byChange = (id: string) => proposal.changes.find((c) => c.id === id)!.entityId;
    expect(nameOf(after, byChange(first!.id))).toMatch(/^Ours /);
    expect(nameOf(after, byChange(second!.id))).toMatch(/^Theirs /);
    const disk = await diskProposal(h.root, 'MERGE');
    expect(disk.merge).toEqual({ kept: [...KEPT] });
    expect(disk.formatVersion).toBe(PROPOSAL_MERGE_FORMAT_VERSION);
    expect(disk.decisions[first!.id]?.state).toBe('rejected');
  });

  it('rejecting everything keeps ours and the marker survives the rewrite', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openHarness({ project, proposals: [proposal] });
    expect(h.review.open('MERGE').ok).toBe(true);
    await h.review.decide({ level: 'proposal', id: null }, 'rejected');
    expect(nameOf(h.session.store.project.value, 'M4')).toBe('Ours M4');
    expect(nameOf(h.session.store.project.value, 'M1')).toBe('Ours M1');
    const disk = await diskProposal(h.root, 'MERGE');
    expect(disk.merge).toEqual({ kept: [...KEPT] });
    expect(disk.formatVersion).toBe(PROPOSAL_MERGE_FORMAT_VERSION);
    expect(Object.keys(disk.decisions)).toHaveLength(2);
  });
});

describe('Editar: the edited value of a conflict (stage #5229, RV7, D12)', () => {
  it('is saved in the proposal at formatVersion 21, applies in place of theirs and is kept on reload', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openHarness({ project, proposals: [proposal] });
    expect(h.review.open('MERGE').ok).toBe(true);
    const id = proposal.changes.find((c) => c.entityId === 'M4')!.id;
    expect((await h.review.decideEdited(id, 'Mine M4'))?.ok).toBe(true);
    const disk = await diskProposal(h.root, 'MERGE');
    expect(disk.formatVersion).toBe(PROPOSAL_MERGE_EDIT_FORMAT_VERSION);
    expect(disk.decisions[id]).toMatchObject({ state: 'accepted', value: 'Mine M4' });
    const other = proposal.changes.find((c) => c.entityId === 'M1')!.id;
    await h.review.decide({ level: 'change', id: other }, 'rejected');
    expect(await h.review.apply()).toMatchObject({ ok: true });
    const after = h.session.store.project.value;
    expect(nameOf(after, 'M4')).toBe('Mine M4');
    expect(nameOf(after, 'M1')).toBe('Ours M1');
    expect((await diskProposal(h.root, 'MERGE')).formatVersion).toBe(
      PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
    );
  });
});

describe('the edited value is checked (stage #5731, D1)', () => {
  it('answers invalid-value and writes nothing', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openHarness({ project, proposals: [proposal] });
    expect(h.review.open('MERGE').ok).toBe(true);
    const id = proposal.changes.find((c) => c.entityId === 'M4')!.id;
    expect(await h.review.decideEdited(id, '   ')).toEqual({
      ok: false,
      error: 'invalid-value',
    });
    const disk = await diskProposal(h.root, 'MERGE');
    expect(disk.decisions[id]).toBeUndefined();
    expect(disk.formatVersion).toBe(PROPOSAL_MERGE_FORMAT_VERSION);
  });

  it('saves a name without the spaces around it', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openHarness({ project, proposals: [proposal] });
    expect(h.review.open('MERGE').ok).toBe(true);
    const id = proposal.changes.find((c) => c.entityId === 'M4')!.id;
    expect((await h.review.decideEdited(id, '  Door '))?.ok).toBe(true);
    const disk = await diskProposal(h.root, 'MERGE');
    expect(disk.decisions[id]).toMatchObject({ value: 'Door' });
  });

  it('keeps unknown-target for a change that cannot be edited', async () => {
    const base = sampleProject();
    const move = (x: number) =>
      setMarkingRect(base, 'M4', { x, y: 0, width: 100, height: 100 });
    const result = mergeProjects(base, move(10), move(20));
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, {
        id: 'MERGE',
        createdAt: '2026-11-29T12:00:00.000Z',
      }),
      baseRevision: 3,
    };
    const h = await openHarness({ project: result.project, proposals: [proposal] });
    expect(h.review.open('MERGE').ok).toBe(true);
    const change = proposal.changes.find((c) => c.entityId === 'M4')!;
    expect(change.field).toBe('rect');
    expect(await h.review.decideEdited(change.id, 'x')).toEqual({
      ok: false,
      error: 'unknown-target',
    });
  });
});

describe('a merge proposal and the Proposals window counts (stage #5229, D27)', () => {
  it('is never fresh but stays openable', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openHarness({ project, proposals: [proposal] });
    expect(h.review.derived.freshIds.value).toEqual([]);
    expect(h.review.open('MERGE').ok).toBe(true);
  });
});
