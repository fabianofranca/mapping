import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addPerspective,
  moveRootsInPerspective,
  removePerspective,
  renamePerspective,
  type Project,
} from '../../src/model';
import { createOpenPerspective } from '../../src/store/perspectiveShown';
import { locale } from '../../src/store/settings';
import { propose } from '../model/proposalFixtures';
import { pagesProject } from './pageHarness';
import { openHarness } from './proposalHarness';

// The review over perspectives (stage #2802, PP4, decisions 10 to 12 and 15): the review opens on
// Full with the picker free; the Proposed view lists and opens the preview's perspectives (a
// perspective only the proposal creates is never kept) and shows the deleted ones after them; the
// shown project follows the open perspective in each view; the review stays read-only.
//
// World (`pagesProject`): V "View" shows I1 (PG1) and I3 (PG2) at the origin, W "Only I2" shows I2.
// The proposal renames V, moves I1 in V, deletes W and creates N "Mobile" with I1 at (50, 60).

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(() => localStorage.clear());

function scenario(): { base: Project; after: Project } {
  const base = pagesProject();
  let after = renamePerspective(base, 'V', 'View renamed');
  after = moveRootsInPerspective(after, 'V', [{ root: 'I1', dx: 30, dy: 40 }]);
  after = removePerspective(after, 'W');
  after = addPerspective(after, {
    id: 'N',
    name: 'Mobile',
    hiddenLayers: [],
    items: [{ root: 'I1', x: 50, y: 60 }],
  });
  return { base, after };
}

async function open() {
  const { base, after } = scenario();
  const h = await openHarness({ project: base, proposals: [propose(base, after)] });
  return { ...h, base, after };
}

const keptChoice = (): string | null => localStorage.getItem('mapping.openPerspective');

describe('the review opens on Full with the picker free (decision 10)', () => {
  it('shows Full with the review notice, keeps the kept choice and accepts a switch', async () => {
    const { session, review } = await open();
    expect(session.perspective.open('W')).toBe(true);
    const kept = keptChoice();
    expect(kept).not.toBeNull();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.id.value).toBeNull();
    expect(session.perspective.notice.value).toEqual({ kind: 'review' });
    expect(keptChoice()).toBe(kept);
    expect(session.perspective.open('V')).toBe(true);
    expect(session.perspective.id.value).toBe('V');
  });

  it('opening from Full leaves no notice', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.notice.value).toBeNull();
    expect(session.perspective.id.value).toBeNull();
  });

  it('exiting the review leaves the open perspective as it is', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.open('V')).toBe(true);
    review.close();
    expect(session.perspective.id.value).toBe('V');
    expect(session.perspective.open('W')).toBe(true);
  });
});

describe('a perspective only the proposal creates (decision 10)', () => {
  it('opens in the Proposed view and is never kept', async () => {
    const { session, review } = await open();
    expect(session.perspective.open('V')).toBe(true);
    const kept = keptChoice();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.open('N')).toBe(true);
    expect(session.perspective.id.value).toBe('N');
    expect(keptChoice()).toBe(kept);
  });

  it('is refused while the Current view shows', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    review.setView('current');
    expect(session.perspective.open('N')).toBe(false);
  });

  it('the Current view brings back the one open before, with no notice', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.open('V')).toBe(true);
    expect(session.perspective.open('N')).toBe(true);
    session.perspective.notice.value = null;
    review.setView('current');
    expect(session.perspective.id.value).toBe('V');
    expect(session.perspective.notice.value).toBeNull();
    review.setView('proposed');
    expect(session.perspective.id.value).toBe('V');
  });

  it('exiting the review brings back the one open before', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.open('V')).toBe(true);
    expect(session.perspective.open('N')).toBe(true);
    review.close();
    expect(session.perspective.id.value).toBe('V');
    expect(session.perspective.notice.value).toBeNull();
  });
});

describe('a perspective the proposal deletes (decision 10)', () => {
  it('the Current view shows it and the Proposed view shows Full with the notice', async () => {
    const { session, review } = await open();
    expect(session.perspective.open('W')).toBe(true);
    expect(review.open('P1').ok).toBe(true);
    // Opening on Full dropped it from memory: pick it again inside the review.
    review.setView('current');
    expect(session.perspective.open('W')).toBe(true);
    expect(session.perspective.id.value).toBe('W');
    session.perspective.notice.value = null;
    review.setView('proposed');
    expect(session.perspective.id.value).toBeNull();
    expect(session.perspective.notice.value).toEqual({
      kind: 'deletedInProposal',
      name: 'Only I2',
    });
    review.setView('current');
    expect(session.perspective.id.value).toBe('W');
  });

  it('a deleted one cannot be opened in the Proposed view', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.open('W')).toBe(false);
  });
});

describe('the list and the ids the picker reads', () => {
  it('the Proposed view lists the preview, then the deleted ones, with the three id sets', async () => {
    const { session, review } = await open();
    const p = session.perspective;
    expect(p.perspectives.value.map((x) => x.id)).toEqual(['V', 'W']);
    expect([...p.createdByProposal.value]).toEqual([]);
    expect(review.open('P1').ok).toBe(true);
    expect(p.perspectives.value.map((x) => x.id)).toEqual(['V', 'N', 'W']);
    expect(p.perspectives.value.find((x) => x.id === 'V')?.name).toBe('View renamed');
    expect([...p.createdByProposal.value]).toEqual(['N']);
    expect([...p.changedByProposal.value]).toEqual(['V']);
    expect([...p.deletedByProposal.value]).toEqual(['W']);
  });

  it('the Current view lists the committed perspectives with no ids', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    review.setView('current');
    const p = session.perspective;
    expect(p.perspectives.value.map((x) => x.id)).toEqual(['V', 'W']);
    expect(p.perspectives.value.find((x) => x.id === 'V')?.name).toBe('View');
    expect(p.createdByProposal.value.size).toBe(0);
    expect(p.changedByProposal.value.size).toBe(0);
    expect(p.deletedByProposal.value.size).toBe(0);
  });

  it('a rejected change leaves the perspective out of the sets', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    const removal = review.derived.proposal.value?.changes.find(
      (c) => c.entity === 'perspective' && c.kind === 'remove',
    );
    expect(removal).toBeDefined();
    await review.decide({ level: 'change', id: removal?.id ?? '' }, 'rejected');
    expect(session.perspective.deletedByProposal.value.size).toBe(0);
  });
});

describe('the shown project follows the open perspective (decision 10, 11)', () => {
  it('the Proposed view shows the proposed positions, the Current view the committed ones', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.open('V')).toBe(true);
    const at = (id: string) =>
      review.derived.shownProject.value?.perspectives
        .find((x) => x.id === 'V')
        ?.items.find((i) => i.root === id);
    expect(at('I1')).toMatchObject({ x: 30, y: 40 });
    review.setView('current');
    expect(at('I1')).toMatchObject({ x: 0, y: 0 });
  });

  it('a perspective only the proposal creates shows its roots in the Proposed view', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.open('N')).toBe(true);
    const roots = review.derived.shownProject.value?.containers.map((c) => c.id);
    expect(roots).toEqual(['I1']);
  });

  it('the hidden layers stay the committed perspective’s in both views', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    const committedOpen = createOpenPerspective(session.store, session.perspective.id);
    expect(session.perspective.open('N')).toBe(true);
    // A perspective only the proposal creates hides what Full hides: no committed perspective is open.
    expect(committedOpen.value).toBeNull();
    expect(session.perspective.open('V')).toBe(true);
    const proposedView = committedOpen.value?.hiddenLayers;
    review.setView('current');
    expect(committedOpen.value?.hiddenLayers).toEqual(proposedView);
  });
});

describe('the review stays read-only (decisions 12 and 15)', () => {
  it('a project action during the review in a perspective returns reviewing', async () => {
    const { session, review } = await open();
    expect(review.open('P1').ok).toBe(true);
    expect(session.perspective.open('V')).toBe(true);
    const before = session.store.project.value;
    expect(session.actions.renameMarking('M1', 'x')).toEqual({
      ok: false,
      error: 'reviewing',
    });
    expect(session.store.project.value).toBe(before);
  });
});
