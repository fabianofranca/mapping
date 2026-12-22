import { signal, type Signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  decideEdited,
  layoutTrees,
  NO_FILTERS,
  previewProject,
  PROPOSAL_MERGE_FORMAT_VERSION,
  withMergeEditFormat,
  setFieldValue,
  type Project,
  type Proposal,
  type Rect,
} from '../../src/model';
import { createReviewDerived, type ReviewView } from '../../src/store/derived';
import { createProjectStore } from '../../src/store/history';
import {
  addSized,
  rectOf,
  sizeBase,
  sizeCatalog,
} from '../support/materializedSizeLibrary';
import { changeOf, decided, propose } from '../model/proposalFixtures';

// The review preview (stage #3750, RS3, decisions 4 to 6): it is keyed on what it depends on (the project,
// the changes, the set of changes not rejected and not applied, the catalogs), so accepting a change or leaving
// it undecided again does not rebuild it; it is held while the apply runs; the full preview is the same result
// when nothing is rejected; and a set with nothing to preview is the committed project itself.

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const LONG = 'A much longer label that makes its box and its sibling move';

/** Two laid-out boxes with a label each (two trees), on the image `I1`. */
function laidProject(): Project {
  const lib = { catalog: sizeCatalog, base: sizeBase };
  let p = addSized(lib, sizeBase, 'B', 'box', r(20, 20, 10, 10));
  p = addSized(lib, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B' });
  p = addSized(lib, p, 'C', 'box', r(20, 300, 10, 10));
  p = addSized(lib, p, 'L3', 'label', r(28, 308, 5, 5), { parentId: 'C' });
  return layoutTrees(p, sizeCatalog, approximateMeasurer).project;
}

/** The proposal edits the text of the label of each tree. */
function scenario() {
  const base = laidProject();
  let after = setFieldValue(base, 'A_L1', 'text', LONG);
  after = setFieldValue(after, 'A_L3', 'text', LONG);
  const proposal = propose(base, after);
  return {
    base,
    proposal,
    first: changeOf(proposal, 'annotation', 'A_L1').id,
    second: changeOf(proposal, 'annotation', 'A_L3').id,
  };
}

function reviewing(base: Project, proposal: Proposal, withComponents = true) {
  const store = createProjectStore({ now: () => '2026-12-03T00:00:00.000Z' });
  store.load(base);
  const proposals: Signal<readonly Proposal[]> = signal([proposal]);
  const derived = createReviewDerived(store, {
    proposals,
    proposalId: signal('P1'),
    view: signal<ReviewView>('both'),
    filters: signal(NO_FILTERS),
    seen: signal(new Set<string>()),
    settleCatalog: signal(sizeCatalog),
    ...(withComponents
      ? { components: { catalog: signal(sizeCatalog), fontsEpoch: signal(0) } }
      : {}),
  });
  /** Another decision map on the same proposal, as the session publishes it. */
  const decide = (state: 'accepted' | 'rejected' | null, changeId: string) => {
    const current = proposals.peek()[0] as Proposal;
    proposals.value = [
      decided(
        current,
        store.committed.peek() as Project,
        { level: 'change', id: changeId },
        state,
      ),
    ];
  };
  return { store, proposals, derived, decide };
}

describe('the review preview is keyed on what it depends on', () => {
  it('accepting a change, and leaving it undecided again, keep the same preview and proposed base', () => {
    const { base, proposal, first } = scenario();
    const { derived, decide } = reviewing(base, proposal);
    const preview = derived.preview.value;
    const proposedBase = derived.proposedBase.value;
    expect(preview).not.toBeNull();
    decide('accepted', first);
    expect(derived.preview.value).toBe(preview);
    expect(derived.proposedBase.value).toBe(proposedBase);
    decide(null, first);
    expect(derived.preview.value).toBe(preview);
    expect(derived.proposedBase.value).toBe(proposedBase);
  });

  it('shows the laid-out tree of every undecided change', () => {
    const { base, proposal } = scenario();
    const { derived } = reviewing(base, proposal);
    const shown = derived.preview.value?.project as Project;
    expect(rectOf(shown, 'L1').width).toBeGreaterThan(rectOf(base, 'L1').width);
    expect(rectOf(shown, 'L3').width).toBeGreaterThan(rectOf(base, 'L3').width);
  });

  it('after a reject, the preview equals one computed from zero for the same decisions', () => {
    const { base, proposal, first } = scenario();
    const { derived, decide } = reviewing(base, proposal);
    const before = derived.preview.value;
    decide('rejected', first);
    const after = derived.preview.value;
    expect(after).not.toBe(before);
    // The first tree stays as it is, the second one is laid out.
    expect(rectOf(after?.project as Project, 'L1')).toEqual(rectOf(base, 'L1'));
    expect(rectOf(after?.project as Project, 'L3').width).toBeGreaterThan(
      rectOf(base, 'L3').width,
    );
    // From zero: a fresh derived state over the proposal with the same decision.
    const rejected = decided(proposal, base, { level: 'change', id: first }, 'rejected');
    const fresh = reviewing(base, rejected).derived.preview.value;
    expect(after?.project.markings).toEqual(fresh?.project.markings);
    expect(after?.problems).toEqual(fresh?.problems);
    // Bringing it back is the preview of the start again.
    decide(null, first);
    expect(derived.preview.value?.project.markings).toEqual(before?.project.markings);
    expect(derived.preview.value?.problems).toEqual(before?.problems);
  });

  it('without components it is the plain preview, and an accept keeps it', () => {
    const { base, proposal, first } = scenario();
    const { derived, decide } = reviewing(base, proposal, false);
    const preview = derived.preview.value;
    decide('accepted', first);
    expect(derived.preview.value).toBe(preview);
  });
});

describe('the full preview', () => {
  it('is the preview’s laid-out project when nothing is rejected', () => {
    const { base, proposal, first } = scenario();
    const { derived, decide } = reviewing(base, proposal);
    expect(derived.fullPreview.value).toBe(derived.preview.value?.project);
    decide('accepted', first);
    expect(derived.fullPreview.value).toBe(derived.preview.value?.project);
  });

  it('is its own result when a change is rejected (it ignores the decisions)', () => {
    const { base, proposal, first } = scenario();
    const { derived, decide } = reviewing(base, proposal);
    const full = derived.fullPreview.value as Project;
    decide('rejected', first);
    expect(derived.preview.value?.project).not.toBe(derived.fullPreview.value);
    expect(derived.fullPreview.value).toBe(full);
    expect(rectOf(full, 'L1').width).toBeGreaterThan(rectOf(base, 'L1').width);
  });
});

describe('the preview while the apply runs, and after it', () => {
  it('keeps what it had while the apply is held, and recomputes on release', () => {
    const { base, proposal, first } = scenario();
    const { store, derived, decide } = reviewing(base, proposal);
    const preview = derived.preview.value;
    const proposedBase = derived.proposedBase.value;
    const full = derived.fullPreview.value;
    const release = derived.hold();
    expect(derived.applying.value).toBe(true);
    // What happens between the apply and the proposal.json write: the project already has the accepted
    // change, and the proposal only has the new decision.
    decide('accepted', first);
    store.apply((p) => setFieldValue(p, 'A_L1', 'text', LONG));
    expect(derived.preview.value).toBe(preview);
    expect(derived.proposedBase.value).toBe(proposedBase);
    expect(derived.fullPreview.value).toBe(full);
    release();
    expect(derived.applying.value).toBe(false);
    expect(derived.preview.value).not.toBe(preview);
    expect(derived.proposedBase.value).not.toBe(proposedBase);
  });

  it('computes a value that was never read as usual while held', () => {
    const { base, proposal } = scenario();
    const { derived } = reviewing(base, proposal);
    const release = derived.hold();
    const shown = derived.preview.value?.project as Project;
    expect(rectOf(shown, 'L1').width).toBeGreaterThan(rectOf(base, 'L1').width);
    release();
  });

  it('previews the committed project itself when nothing is left', () => {
    const { base, proposal, first, second } = scenario();
    const { store, derived, decide } = reviewing(base, proposal);
    decide('rejected', first);
    decide('rejected', second);
    expect(derived.preview.value?.project).toBe(store.committed.value);
    expect(derived.proposedBase.value).toBe(store.committed.value);
    // The shortcut is what patching nothing gives.
    const nothing = previewProject(
      base,
      { ...proposal, changes: [] },
      { catalog: sizeCatalog },
    );
    expect(derived.preview.value?.project).toEqual(nothing.project);
    expect(derived.preview.value?.problems).toEqual(nothing.problems);
  });

  it('does not keep a snapshot older than the last decision on the set', () => {
    const { base, proposal, first } = scenario();
    const { derived, decide } = reviewing(base, proposal);
    const preview = derived.preview.value;
    // Read before, rejected after, and not read again before the apply starts holding.
    decide('rejected', first);
    const release = derived.hold();
    const held = derived.preview.value;
    expect(held).not.toBe(preview);
    expect(rectOf(held?.project as Project, 'L1')).toEqual(rectOf(base, 'L1'));
    release();
  });
});

describe('the preview carries the merge review’s edited value (stage #5731, D1)', () => {
  const EDIT = 'Edited text';
  const textOf = (p: Project | null | undefined) =>
    p?.annotations.find((a) => a.id === 'A_L1')?.values?.text;

  function editing() {
    const { base, proposal, first } = scenario();
    const merge = {
      ...proposal,
      formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
      merge: { kept: [] },
    } as Proposal;
    const h = reviewing(base, merge);
    const edit = (value: string) => {
      const current = h.proposals.peek()[0] as Proposal;
      const r = decideEdited(current, first, value, '2026-12-03T00:00:00.000Z');
      if (!r.ok) throw new Error(r.reason);
      h.proposals.value = [withMergeEditFormat({ ...current, decisions: r.decisions })];
    };
    return { ...h, first, edit };
  }

  it('right after the save, after a second edit, and theirs again after Theirs', () => {
    const { derived, edit, decide, first } = editing();
    expect(textOf(derived.preview.value?.project)).toBe(LONG);
    const full = derived.fullPreview.value;
    edit(EDIT);
    expect(textOf(derived.preview.value?.project)).toBe(EDIT);
    expect(textOf(derived.shownProject.value)).toBe(EDIT);
    expect(textOf(derived.fullPreview.value)).toBe(LONG);
    edit('Again');
    expect(textOf(derived.preview.value?.project)).toBe('Again');
    expect(textOf(derived.shownProject.value)).toBe('Again');
    decide('accepted', first);
    expect(textOf(derived.preview.value?.project)).toBe(LONG);
    expect(textOf(derived.shownProject.value)).toBe(LONG);
    expect(textOf(derived.fullPreview.value)).toBe(textOf(full));
  });

  it('a full preview first read while there is an edit is still theirs', () => {
    const { derived, edit } = editing();
    edit(EDIT);
    expect(textOf(derived.preview.value?.project)).toBe(EDIT);
    expect(textOf(derived.fullPreview.value)).toBe(LONG);
  });

  it('shares the full preview again once the edited change is applied', () => {
    const { derived, edit, first, proposals, store } = editing();
    edit(EDIT);
    store.apply((p) => setFieldValue(p, 'A_L1', 'text', EDIT));
    const current = proposals.peek()[0] as Proposal;
    proposals.value = [
      { ...current, applied: { [first]: '2026-12-03T00:00:00.000Z' } } as Proposal,
    ];
    expect(derived.fullPreview.value).toBe(derived.preview.value?.project);
  });
});
