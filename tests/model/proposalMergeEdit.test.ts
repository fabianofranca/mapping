// The edited value of a merge conflict (stage #5229, RV7, D8/D12/D29): `value` on an accepted decision of a merge
// proposal's editable field, formatVersion 21 (`PROPOSAL_MERGE_EDIT_FORMAT_VERSION`). Rules: docs/PROPOSAL-FORMAT.md.
import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
  PROPOSAL_MERGE_FORMAT_VERSION,
  addAnnotation,
  createMarking,
  applyAccepted,
  decide,
  decideEdited,
  parseProposal,
  previewProject,
  renameMarking,
  requiredChanges,
  reviewTree,
  serializeProposal,
  type Decision,
  withMergeEditFormat,
  type Project,
  type Proposal,
} from '../../src/model';
import { sampleProject } from './fixtures';
import { AT, LATER, changeOf, propose } from './proposalFixtures';

const ANA = { name: 'Ana Costa', email: 'ana@example.com' };

/** A merge proposal (16) with a rename of `M4`. */
function mergeProposal(): { base: Project; p: Proposal; id: string } {
  const base = sampleProject();
  const p = {
    ...propose(base, renameMarking(base, 'M4', 'Theirs')),
    formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
    merge: { kept: [] },
  } as Proposal;
  return { base, p, id: changeOf(p, 'marking', 'M4', 'name').id };
}

const withValue = (p: Proposal, id: string, value: unknown, state = 'accepted') => ({
  ...JSON.parse(serializeProposal(p)),
  formatVersion: PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
  decisions: { [id]: { state, at: AT, value } },
});

describe('merge edit format version', () => {
  it('is 21 provisionally and listed', () => {
    expect(PROPOSAL_MERGE_EDIT_FORMAT_VERSION).toBe(21);
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(PROPOSAL_MERGE_EDIT_FORMAT_VERSION);
  });

  it('accepts a value on an accepted decision of an editable field, round-tripping it', () => {
    const { p, id } = mergeProposal();
    const r = parseProposal(withValue(p, id, 'Mine'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.proposal.decisions[id]?.value).toBe('Mine');
    const again = parseProposal(JSON.parse(serializeProposal(r.proposal)));
    expect(again.ok && again.proposal.decisions[id]?.value).toBe('Mine');
  });

  it('refuses a value below 21, never dropping it', () => {
    const { p, id } = mergeProposal();
    const r = parseProposal({
      ...withValue(p, id, 'Mine'),
      formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues).toContainEqual({
        path: `decisions.${id}.value`,
        message: `the edited value only exists in formatVersion ${PROPOSAL_MERGE_EDIT_FORMAT_VERSION} or later`,
      });
    }
  });

  it('refuses a value outside a merge proposal', () => {
    const { p, id } = mergeProposal();
    const { merge, ...plain } = withValue(p, id, 'Mine');
    void merge;
    const r = parseProposal(plain);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.message).join()).toMatch(/merge proposal/);
  });

  it('refuses a value on a rejected decision', () => {
    const { p, id } = mergeProposal();
    const r = parseProposal(withValue(p, id, 'Mine', 'rejected'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.message).join()).toMatch(/accepted/);
  });

  it('refuses a value on rect and on a whole created or removed entity', () => {
    const base = sampleProject();
    const moved = {
      ...propose(base, {
        ...base,
        markings: base.markings.map((m) =>
          m.id === 'M4' ? { ...m, rect: { ...m.rect, x: m.rect.x + 5 } } : m,
        ),
      }),
      formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
      merge: { kept: [] },
    } as Proposal;
    const rect = moved.changes.find((c) => c.field === 'rect');
    expect(rect).toBeDefined();
    expect(parseProposal(withValue(moved, rect!.id, 'x')).ok).toBe(false);
    const created = propose(base, {
      ...base,
      markings: [...base.markings, { ...base.markings[0]!, id: 'MNEW' }],
    });
    const make = { ...created, formatVersion: 16, merge: { kept: [] } } as Proposal;
    const c = make.changes.find((x) => x.kind === 'create' && x.entity === 'marking');
    expect(c).toBeDefined();
    expect(parseProposal(withValue(make, c!.id, 'x')).ok).toBe(false);
  });
});

describe('writing and applying an edited decision', () => {
  it('the first write raises to 21 and 21 never goes down', () => {
    const { base, p, id } = mergeProposal();
    const r = decideEdited(p, id, 'Mine', AT, ANA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const next = { ...p, decisions: r.decisions };
    const raised = withMergeEditFormat(next);
    expect(raised.formatVersion).toBe(PROPOSAL_MERGE_EDIT_FORMAT_VERSION);
    expect(withMergeEditFormat(raised).formatVersion).toBe(
      PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
    );
    expect(r.decisions[id]).toEqual({
      state: 'accepted',
      at: AT,
      by: ANA,
      value: 'Mine',
    });
    expect(parseProposal(JSON.parse(serializeProposal(raised))).ok).toBe(true);
    void base;
  });

  it('refuses outside a merge proposal and on rect', () => {
    const base = sampleProject();
    const plain = propose(base, renameMarking(base, 'M4', 'Theirs'));
    const id = changeOf(plain, 'marking', 'M4', 'name').id;
    expect(decideEdited(plain, id, 'Mine', AT).ok).toBe(false);
  });

  it('applies the value in place of `to`, in the preview too', () => {
    const { base, p, id } = mergeProposal();
    const r = decideEdited(p, id, 'Mine', AT);
    if (!r.ok) throw new Error(r.reason);
    const edited = withMergeEditFormat({ ...p, decisions: r.decisions });
    const preview = previewProject(base, edited);
    expect(preview.project.markings.find((m) => m.id === 'M4')?.name).toBe('Mine');
    const applied = applyAccepted(base, edited, LATER);
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.project.markings.find((m) => m.id === 'M4')?.name).toBe('Mine');
    }
  });

  it('choosing a side afterwards drops the value', () => {
    const { p, id } = mergeProposal();
    const r = decideEdited(p, id, 'Mine', AT);
    if (!r.ok) throw new Error(r.reason);
    const edited = withMergeEditFormat({ ...p, decisions: r.decisions });
    const d = decide(
      edited,
      reviewTree(edited, sampleProject()),
      { level: 'change', id },
      'rejected',
      LATER,
    );
    expect(d.ok && d.decisions[id]).toEqual({ state: 'rejected', at: LATER });
  });
});

describe('a decision on another change keeps the edit (#5293)', () => {
  const EDIT = 'Mine';
  /**
   * `decide` reads the dependencies and the decisions, whatever the change is. No editable field is a strong
   * reference today (a `ref` value is weak), so the edited `value` sits on a creation that an annotation requires.
   */
  function scenario() {
    const base = sampleProject();
    const after = addAnnotation(
      createMarking(renameMarking(base, 'M4', 'Theirs'), {
        id: 'MNEW',
        containerId: 'I2',
        rect: { x: 0, y: 0, width: 10, height: 10 },
      }),
      { id: 'ANEW', markingId: 'MNEW', layerId: base.layers[0]!.id, name: 'Extra' },
    );
    const built = propose(base, after);
    const id = changeOf(built, 'marking', 'M4', 'name').id;
    const creation = changeOf(built, 'marking', 'MNEW').id;
    const dependent = changeOf(built, 'annotation', 'ANEW').id;
    const edited: Decision = { state: 'accepted', at: AT, value: EDIT };
    const p = {
      ...built,
      formatVersion: PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
      merge: { kept: [] },
      decisions: { [creation]: edited, [id]: edited },
    } as Proposal;
    return { base, p, id, creation, dependent, edited };
  }

  it('accepting what pulls in an edited dependency keeps its value and does not answer it', () => {
    const { base, p, creation, dependent, edited } = scenario();
    expect(requiredChanges(p, [dependent])).toContain(creation);
    const d = decide(
      p,
      reviewTree(p, base),
      { level: 'change', id: dependent },
      'accepted',
      LATER,
    );
    if (!d.ok) throw new Error(d.reason);
    expect(d.decisions[creation]).toEqual(edited);
    expect(d.changed).toEqual([dependent]);
    expect(d.cascaded).toEqual([]);
  });

  it('picking Theirs on the edited change drops the value and answers it as changed', () => {
    const { base, p, id } = scenario();
    const d = decide(p, reviewTree(p, base), { level: 'change', id }, 'accepted', LATER);
    if (!d.ok) throw new Error(d.reason);
    expect(d.decisions[id]).toEqual({ state: 'accepted', at: LATER });
    expect(d.changed).toEqual([id]);
    expect(d.cascaded).toEqual([]);
  });
});
