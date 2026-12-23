import { act, cleanup, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMergeProposal,
  mergeProjects,
  removeMarking,
  renameMarking,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { sampleProject } from '../../model/fixtures';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { openReviewHarness, renderInEditor, showReviewPanel } from './reviewHarness';

// The header's Ours | Theirs of a removal (stage #5731, finding 1.1) decides everything its card counts: the
// removed marking and the annotations that go with it, which are not conflicts by themselves.

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function removalScenario() {
  const base = sampleProject();
  const result = mergeProjects(
    base,
    renameMarking(base, 'M1', 'Ours M1'),
    removeMarking(base, 'M1'),
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposals: [proposal] };
}

describe('the header side of a removal in a merge', () => {
  it.each([
    [0, 'rejected'],
    [1, 'accepted'],
  ] as const)('button %i decides the annotations too', async (index, state) => {
    const h = await showReviewPanel(removalScenario(), { level: 'item', id: 'M1' });
    const changes = h.review.derived.proposal.value!.changes;
    expect(changes.length).toBeGreaterThan(h.review.derived.conflictIds.value.size);
    const buttons = () =>
      document.querySelectorAll<HTMLButtonElement>(
        '.review-header-actions [data-merge-side] button',
      );
    act(() => buttons()[index]!.click());
    await waitFor(() => {
      const decisions = h.review.derived.proposal.value!.decisions;
      expect(changes.map((c) => decisions[c.id]?.state)).toEqual(
        changes.map(() => state),
      );
    });
    expect(buttons()[index]!.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('All ours and All theirs with a removal in a merge', () => {
  it.each([
    ['ours', 'rejected'],
    ['theirs', 'accepted'],
  ] as const)('All %s decides the annotations too', async (side, state) => {
    const h = await openReviewHarness(removalScenario());
    act(() => {
      h.review.open('P1');
    });
    renderInEditor(h, <ReviewBar onExit={() => {}} />, { form: false });
    act(() =>
      document.querySelector<HTMLButtonElement>(`[data-merge-all="${side}"]`)!.click(),
    );
    await waitFor(() => {
      const { changes, decisions } = h.review.derived.proposal.value!;
      expect(changes.map((c) => decisions[c.id]?.state)).toEqual(
        changes.map(() => state),
      );
    });
  });
});
