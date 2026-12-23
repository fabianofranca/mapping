import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addAnnotation,
  buildMergeProposal,
  mergeProjects,
  renameMarking,
  type Project,
  type Proposal,
} from '../../../src/model';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { MergeSide } from '../../../src/ui/review/MergeSide';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import {
  openReviewHarness,
  renderInEditor,
  rv3OpenField,
  showReviewPanel,
} from './reviewHarness';

// Ours | Theirs of a merge review (stage #5229, RV6): no side preselected, Ours is `rejected`,
// Theirs is `accepted`, the item header decides every conflict of the item and the bar decides the
// whole merge ("All ours" / "All theirs").

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

/** Ours and theirs rename M1 and M4 differently: two conflicts, on two items. */
function mergeScenario(): { project: Project; proposal: Proposal } {
  const base = sampleProject();
  const result = mergeProjects(
    base,
    renameMarking(renameMarking(base, 'M1', 'Ours M1'), 'M4', 'Ours M4'),
    renameMarking(renameMarking(base, 'M1', 'Theirs M1'), 'M4', 'Theirs M4'),
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposal };
}

const states = (h: Awaited<ReturnType<typeof openReviewHarness>>) =>
  Object.values(h.review.derived.proposal.value?.decisions ?? {}).map((d) => d.state);

describe('MergeSide', () => {
  it('shows Ours | Theirs with the chosen side and clears it when pressed again', () => {
    const onDecide = vi.fn();
    const { rerender } = render(
      <MergeSide value={null} name="Name" onDecide={onDecide} />,
    );
    expect(
      document.querySelector('[data-merge-side]')?.getAttribute('data-merge-side'),
    ).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: 'Theirs' }));
    expect(onDecide).toHaveBeenLastCalledWith('accepted');
    fireEvent.click(screen.getByRole('button', { name: 'Ours' }));
    expect(onDecide).toHaveBeenLastCalledWith('rejected');
    rerender(<MergeSide value="rejected" name="Name" onDecide={onDecide} />);
    expect(
      screen.getByRole('button', { name: 'Ours' }).getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Ours' }));
    expect(onDecide).toHaveBeenLastCalledWith(null);
  });
});

describe('a conflicting field', () => {
  it('has no side preselected; Ours writes rejected and Theirs writes accepted', async () => {
    const { project, proposal } = mergeScenario();
    const h = await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const pop = rv3OpenField();
    expect(pop.querySelector('[data-merge-side]')?.getAttribute('data-merge-side')).toBe(
      'none',
    );
    expect(states(h)).toEqual([]);
    const side = pop.querySelector<HTMLElement>('[data-merge-side]') as HTMLElement;
    act(() => {
      (side.querySelectorAll('button')[1] as HTMLButtonElement).click();
    });
    await waitFor(() => expect(states(h)).toEqual(['accepted']));
    act(() => {
      (document.querySelectorAll('[data-merge-side]')[1] as HTMLElement)
        .querySelectorAll('button')[0]
        ?.click();
    });
    await waitFor(() => expect(states(h)).toEqual(['rejected']));
  });
});

describe('the item header', () => {
  it('decides every conflict of the item', async () => {
    const { project, proposal } = mergeScenario();
    const h = await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const header = document.querySelector('.review-header-actions') as HTMLElement;
    const side = header.querySelector('[data-merge-side]') as HTMLElement;
    expect(side.getAttribute('data-merge-side')).toBe('none');
    act(() => {
      (side.querySelectorAll('button')[1] as HTMLButtonElement).click();
    });
    await waitFor(() => expect(states(h)).toContain('accepted'));
    const conflicts = [...h.review.derived.conflictIds.value];
    const inItem = h.review.derived.tree.value?.changeIdsOf({ level: 'item', id: 'M1' });
    const decisions = h.review.derived.proposal.value?.decisions ?? {};
    for (const id of conflicts.filter((c) => inItem?.includes(c))) {
      expect(decisions[id]?.state).toBe('accepted');
    }
    expect(conflicts.filter((c) => !inItem?.includes(c) && decisions[c])).toEqual([]);
  });
});

describe('the bar', () => {
  async function openBar() {
    const { project, proposal } = mergeScenario();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    renderInEditor(h, <ReviewBar onExit={() => {}} />);
    return h;
  }

  it('counts the sides and decides the whole merge with All ours / All theirs', async () => {
    const h = await openBar();
    const conflicts = h.review.derived.conflictIds.value.size;
    expect(conflicts).toBeGreaterThan(1);
    expect(document.body.textContent).toContain('no choice');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'All theirs' }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(h.review.derived.counts.value.theirs).toBe(conflicts);
    expect(h.review.derived.counts.value.ours).toBe(0);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'All ours' }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(h.review.derived.counts.value.ours).toBe(conflicts);
    expect(h.review.derived.counts.value.theirs).toBe(0);
  });
});

// #5292, #5296 item 1: an edited conflict is no side, and the side buttons keep it and say so.
describe('an edited conflict', () => {
  const KEPT = '1 edited conflict kept';

  async function edit(h: Awaited<ReturnType<typeof openReviewHarness>>, count = 1) {
    const ids = [...h.review.derived.conflictIds.value];
    for (const id of ids.slice(0, count)) {
      await act(async () => {
        await h.review.decideEdited(id, `Mine ${id}`);
      });
    }
    return ids;
  }

  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

  const decisionOf = (h: Awaited<ReturnType<typeof openReviewHarness>>, id: string) =>
    h.review.derived.proposal.value?.decisions[id];

  const headerSide = () =>
    document.querySelector('.review-header-actions [data-merge-side]') as HTMLElement;

  async function openPanel() {
    const { project, proposal } = mergeScenario();
    return showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'proposal', id: null },
    );
  }

  it('leaves neither side pressed in the header, even when all are edited', async () => {
    const h = await openPanel();
    await edit(h, 2);
    expect(headerSide().getAttribute('data-merge-side')).toBe('none');
    expect(headerSide().querySelector('[aria-pressed="true"]')).toBeNull();
  });

  it('header Ours decides the others, keeps the edited one and says so', async () => {
    const h = await openPanel();
    const [first, second] = await edit(h);
    act(() => {
      (headerSide().querySelectorAll('button')[0] as HTMLButtonElement).click();
    });
    await settle();
    expect(decisionOf(h, second!)?.state).toBe('rejected');
    expect(decisionOf(h, first!)?.value).toBe(`Mine ${first}`);
    expect(h.ui.toast.value).toBe(KEPT);
  });

  it('header Theirs decides nothing when every conflict is edited, and says so', async () => {
    const h = await openPanel();
    const ids = await edit(h, 2);
    act(() => {
      (headerSide().querySelectorAll('button')[1] as HTMLButtonElement).click();
    });
    await settle();
    for (const id of ids) expect(decisionOf(h, id)?.value).toBe(`Mine ${id}`);
    expect(h.ui.toast.value).toBe('2 edited conflicts kept');
  });

  it.each([
    ['All ours', 'rejected'],
    ['All theirs', 'accepted'],
  ])('%s keeps it and says so', async (name, state) => {
    const { project, proposal } = mergeScenario();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    h.review.open('P1');
    renderInEditor(h, <ReviewBar onExit={() => {}} />);
    const [first, second] = await edit(h);
    fireEvent.click(screen.getByRole('button', { name }));
    await settle();
    expect(decisionOf(h, second!)?.state).toBe(state);
    expect(decisionOf(h, first!)?.value).toBe(`Mine ${first}`);
    expect(h.ui.toast.value).toBe(KEPT);
  });

  it.each([
    ['1', 'rejected'],
    ['2', 'accepted'],
  ])('the key %s on a level above a field keeps it and says so', async (key, state) => {
    const h = await openPanel();
    const [first, second] = await edit(h);
    fireEvent.keyDown(document.body, { key });
    await settle();
    expect(decisionOf(h, second!)?.state).toBe(state);
    expect(decisionOf(h, first!)?.value).toBe(`Mine ${first}`);
    expect(h.ui.toast.value).toBe(KEPT);
  });
});

/** Theirs creates the annotation `A9` on `M4`: a card with the decision of the whole creation. */
function creationScenario(): { project: Project; proposal: Proposal } {
  const base = sampleProject();
  const theirs = addAnnotation(base, { id: 'A9', markingId: 'M4', layerId: 'L1' });
  const marker = mergeProjects(
    base,
    renameMarking(base, 'M1', 'a'),
    renameMarking(base, 'M1', 'b'),
  );
  if ('refused' in marker) throw new Error('merge refused');
  const { merge } = buildMergeProposal(marker, {
    id: 'P1',
    createdAt: '2026-11-29T12:00:00.000Z',
  });
  return {
    project: base,
    proposal: { ...propose(base, theirs), formatVersion: 16, merge },
  };
}

const card = () => document.querySelector<HTMLElement>('[data-annotation="A9"]')!;
const sideButton = (root: ParentNode, name: 'Ours' | 'Theirs') =>
  [...root.querySelectorAll<HTMLButtonElement>('[data-merge-side] button')].find(
    (b) => b.textContent === name,
  )!;
const pressByKeyboard = (button: HTMLButtonElement) =>
  act(() => {
    button.focus();
    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.click(button);
  });

describe('a merge control keeps what the accept and reject pair does', () => {
  const show = (options: { project: Project; proposal: Proposal }) =>
    showReviewPanel(
      { project: options.project, proposals: [options.proposal] },
      { level: 'item', id: 'M4' },
    );

  it('returns focus to Ours when the card of a creation is redrawn', async () => {
    await show(creationScenario());
    const before = card();
    pressByKeyboard(sideButton(before, 'Ours'));
    await waitFor(() => expect(card()).not.toBe(before));
    expect(document.activeElement).toBe(sideButton(card(), 'Ours'));
  });

  it('returns focus to the side in the popover of the creation', async () => {
    await show(creationScenario());
    act(() => void fireEvent.click(card().querySelector('.change-mark')!));
    const popover = () => document.querySelector<HTMLElement>('.change-popover')!;
    const before = sideButton(popover(), 'Ours');
    pressByKeyboard(before);
    await waitFor(() => expect(before.isConnected).toBe(false));
    expect(document.activeElement).toBe(sideButton(popover(), 'Ours'));
  });

  it('says why it is disabled on an applied change', async () => {
    const { project, proposal } = creationScenario();
    const at = '2026-11-30T12:00:00.000Z';
    const id = proposal.changes.find((c) => c.entityId === 'A9')!.id;
    await show({
      project: addAnnotation(project, { id: 'A9', markingId: 'M4', layerId: 'L1' }),
      proposal: {
        ...proposal,
        decisions: { [id]: { state: 'accepted', at } },
        applied: { [id]: { at } },
      },
    });
    const button = sideButton(card(), 'Ours');
    expect(button.disabled).toBe(true);
    expect(
      button.closest('.tooltip-anchor')?.querySelector('[data-tooltip]')?.textContent,
    ).toContain(t('review.appliedReason'));
  });
});
