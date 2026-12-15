import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addAnnotation,
  createMarking,
  mergeProjects,
  PROPOSAL_MERGE_FORMAT_VERSION,
  PROPOSAL_REVIEWERS_FORMAT_VERSION,
  renameMarking,
  type Project,
  type Proposal,
} from '../../src/model';
import { buildMergeProposal } from '../../src/model/mergeProposal';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { sampleProject } from '../model/fixtures';
import { propose } from '../model/proposalFixtures';
import { diskProposal, openHarness, type Harness } from './proposalHarness';

// The app records who signs the review (stage #4168, DB3, decisions 9 to 11): every decision, note, apply and
// quick accept carries the effective identity as `by` and raises the file to formatVersion 19; with no identity
// every write is as before (owner P4).

const ANA = { name: 'Ana Costa', email: 'ana@example.com' };
const MARINA = { name: 'Marina Alves', email: 'marina@example.com' };
const WHOLE = { level: 'proposal', id: null } as const;

const base = sampleProject();

/** A rename (M1) and a rename (M4): two independent changes. */
function twoRenames(): Proposal {
  let after = renameMarking(base, 'M1', 'One');
  after = renameMarking(after, 'M4', 'Four');
  return propose(base, after, { id: 'P1' });
}

function creation(): Proposal {
  let after = createMarking(base, {
    id: 'M9',
    containerId: 'I1',
    rect: { x: 10, y: 10, width: 100, height: 50 },
    name: 'Button',
  });
  after = addAnnotation(after, { id: 'A9', markingId: 'M9', layerId: 'L1' });
  return propose(base, after, { id: 'P1' });
}

const asOld = (p: Proposal, formatVersion: Proposal['formatVersion'] = 4): Proposal => ({
  ...p,
  formatVersion,
});

async function open(p: Proposal): Promise<Harness> {
  return openHarness({ proposals: [p] });
}

beforeEach(() => {
  localStorage.clear();
  clearIdentity();
});
afterEach(() => clearIdentity());

describe('who signs the review', () => {
  it('a decision writes `by` and raises a 4 file to 19 with creationRule', async () => {
    const proposal = asOld(twoRenames());
    const [first] = proposal.changes;
    const h = await open(proposal);
    setIdentity(ANA.name, ANA.email);
    const result = await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: first!.id },
      'accepted',
    );
    expect(result.ok).toBe(true);
    const disk = await diskProposal(h.root);
    expect(disk.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    expect(disk.creationRule).toBe(true);
    expect(disk.decisions[first!.id]).toMatchObject({ state: 'accepted', by: ANA });
  });

  it('a later decision by another identity signs only the decisions whose state it changes', async () => {
    const proposal = twoRenames();
    const [first, second] = proposal.changes;
    const h = await open(proposal);
    setIdentity(ANA.name, ANA.email);
    await h.session.proposalActions.decideMany(
      'P1',
      [
        { level: 'change', id: first!.id },
        { level: 'change', id: second!.id },
      ],
      'accepted',
    );
    setIdentity(MARINA.name, MARINA.email);
    await h.session.proposalActions.decideMany(
      'P1',
      [
        { level: 'change', id: first!.id },
        { level: 'change', id: second!.id },
      ],
      'accepted',
    );
    let disk = await diskProposal(h.root);
    expect(disk.decisions[first!.id]?.by).toEqual(ANA);
    await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: second!.id },
      'rejected',
    );
    disk = await diskProposal(h.root);
    expect(disk.decisions[first!.id]?.by).toEqual(ANA);
    expect(disk.decisions[second!.id]).toMatchObject({ state: 'rejected', by: MARINA });
  });

  it('a note and an apply carry `by`; an edited note takes the editor', async () => {
    const proposal = twoRenames();
    const [first] = proposal.changes;
    const h = await open(proposal);
    setIdentity(ANA.name, ANA.email);
    const note = await h.session.proposalActions.addNote(
      'P1',
      { level: 'change', id: first!.id },
      'why',
    );
    expect(note.ok).toBe(true);
    let disk = await diskProposal(h.root);
    expect(disk.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    expect(disk.notes[0]?.by).toEqual(ANA);
    setIdentity(MARINA.name, MARINA.email);
    const noteId = disk.notes[0]!.id;
    await h.session.proposalActions.editNote('P1', noteId, 'because');
    disk = await diskProposal(h.root);
    expect(disk.notes[0]).toMatchObject({ text: 'because', by: MARINA });
    await h.session.proposalActions.decide('P1', WHOLE, 'accepted');
    const applied = await h.session.proposalActions.applyAccepted('P1');
    expect(applied.ok).toBe(true);
    disk = await diskProposal(h.root);
    expect(disk.applied[first!.id]?.by).toEqual(MARINA);
  });

  it('a quick accept signs the decisions and the apply', async () => {
    const proposal = creation();
    const h = await open(proposal);
    setIdentity(ANA.name, ANA.email);
    expect((await h.session.proposalActions.quickAccept('P1')).ok).toBe(true);
    const disk = await diskProposal(h.root);
    expect(disk.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    for (const c of proposal.changes) {
      expect(disk.decisions[c.id]?.by).toEqual(ANA);
      expect(disk.applied[c.id]?.by).toEqual(ANA);
    }
  });

  it('undo of a decision restores the previous decisions with their `by`, and the file stays 19', async () => {
    const proposal = twoRenames();
    const [first, second] = proposal.changes;
    const h = await open(proposal);
    setIdentity(ANA.name, ANA.email);
    await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: first!.id },
      'accepted',
    );
    setIdentity(MARINA.name, MARINA.email);
    const batch = await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: second!.id },
      'accepted',
    );
    if (!batch.ok) throw new Error('decide');
    const undone = await h.session.proposalActions.restoreDecisions(
      'P1',
      batch.previous,
      batch.decisions,
    );
    expect(undone.ok).toBe(true);
    const disk = await diskProposal(h.root);
    expect(disk.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    expect(disk.decisions[first!.id]?.by).toEqual(ANA);
    expect(disk.decisions[second!.id]).toBeUndefined();
  });

  it('without an identity every write is as today: no `by` and the version stays', async () => {
    const proposal = asOld(twoRenames());
    const [first] = proposal.changes;
    const h = await open(proposal);
    expect(h.session.who.effective.peek()).toBeNull();
    await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: first!.id },
      'accepted',
    );
    await h.session.proposalActions.addNote(
      'P1',
      { level: 'change', id: first!.id },
      'n',
    );
    await h.session.proposalActions.applyAccepted('P1');
    const disk = await diskProposal(h.root);
    expect(disk.formatVersion).toBe(4);
    expect(disk.creationRule).toBeUndefined();
    expect(disk.decisions[first!.id]?.by).toBeUndefined();
    expect(disk.notes[0]?.by).toBeUndefined();
    expect(disk.applied[first!.id]?.by).toBeUndefined();
  });

  it('a merge proposal reviewed with an identity becomes 19 and keeps `merge`', async () => {
    const edit = (p: Project, who: string): Project =>
      renameMarking(renameMarking(p, 'M4', `${who} M4`), 'M1', `${who} M1`);
    const merged = mergeProjects(base, edit(base, 'Ours'), edit(base, 'Theirs'));
    if ('refused' in merged) throw new Error('merge refused');
    const kept = [{ entity: 'perspective', id: 'P1', field: null }] as const;
    const proposal = {
      ...buildMergeProposal(
        { ...merged, kept: [...kept] },
        { id: 'MERGE', createdAt: '2026-11-29T12:00:00.000Z' },
      ),
      baseRevision: 3,
    };
    expect(proposal.formatVersion).toBe(PROPOSAL_MERGE_FORMAT_VERSION);
    const h = await openHarness({ project: merged.project, proposals: [proposal] });
    setIdentity(ANA.name, ANA.email);
    await h.session.proposalActions.decide('MERGE', WHOLE, 'accepted');
    const disk = await diskProposal(h.root, 'MERGE');
    expect(disk.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    expect(disk.merge).toEqual({ kept: [...kept] });
  });

  it('`ProposalRow.deciders` follows the file', async () => {
    const proposal = twoRenames();
    const [first, second] = proposal.changes;
    const h = await open(proposal);
    h.review.open('P1');
    expect(h.review.derived.rows.value[0]?.deciders).toEqual([]);
    setIdentity(ANA.name, ANA.email);
    await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: first!.id },
      'accepted',
    );
    setIdentity(MARINA.name, MARINA.email);
    await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: second!.id },
      'rejected',
    );
    const deciders = h.review.derived.rows.value[0]?.deciders ?? [];
    expect(deciders.map((d) => d.person.email).sort()).toEqual([ANA.email, MARINA.email]);
  });

  it('clearing a decision, an apply that applies nothing and an unchanged note edit raise nothing and re-sign nothing', async () => {
    const proposal = asOld(twoRenames());
    const [first] = proposal.changes;
    const h = await open({
      ...proposal,
      decisions: { [first!.id]: { state: 'accepted', at: '2026-10-09T13:00:00.000Z' } },
    });
    setIdentity(ANA.name, ANA.email);
    await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: first!.id },
      null,
    );
    expect((await diskProposal(h.root)).formatVersion).toBe(4);
    setIdentity(MARINA.name, MARINA.email);
    const note = await h.session.proposalActions.addNote('P1', WHOLE, 'text');
    if (!note.ok) throw new Error('note');
    setIdentity(ANA.name, ANA.email);
    await h.session.proposalActions.editNote('P1', note.noteId!, 'text');
    expect((await diskProposal(h.root)).notes[0]?.by).toEqual(MARINA);
  });
});

describe('the deciders in the live session (stage #5229, CL1: 3.5)', () => {
  it('rows carry the deciders right after each decision, with no reload', async () => {
    const proposal = twoRenames();
    const [first, second] = proposal.changes;
    const h = await open(proposal);
    expect(h.review.derived.rows.value[0]?.deciders).toEqual([]);
    setIdentity(ANA.name, ANA.email);
    await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: first!.id },
      'accepted',
    );
    expect(h.review.derived.rows.value[0]?.deciders.map((d) => d.person.email)).toEqual([
      ANA.email,
    ]);
    setIdentity(MARINA.name, MARINA.email);
    await h.session.proposalActions.decide(
      'P1',
      { level: 'change', id: second!.id },
      'rejected',
    );
    expect(
      h.review.derived.rows.value[0]?.deciders.map((d) => d.person.email).sort(),
    ).toEqual([ANA.email, MARINA.email]);
  });
});
