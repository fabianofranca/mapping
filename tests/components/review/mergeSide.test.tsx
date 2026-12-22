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
  buildMergeProposal,
  mergeProjects,
  renameMarking,
  type Project,
  type Proposal,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { MergeSide } from '../../../src/ui/review/MergeSide';
import { sampleProject } from '../../model/fixtures';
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
