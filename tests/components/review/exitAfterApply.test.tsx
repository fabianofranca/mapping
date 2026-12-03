import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import type { EditorDialogs } from '../../../src/app/useEditorDialogs';
import { useExitReview } from '../../../src/app/useExitReview';
import { locale } from '../../../src/store/settings';
import { useDialogSlot } from '../../../src/ui/focus';
import { ExitReviewDialog } from '../../../src/ui/review/ExitReviewDialog';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { decided } from '../../model/proposalFixtures';
import { richScenario } from '../../store/proposalHarness';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// Finding from the #898 round (R25): leaving the review right after applying opened "Exit
// the review?" with "0 accepted, awaiting apply" and "Apply blocked". Since stage #3750 (RS2)
// the review cannot be left at all while the apply runs: the button and the dialog's "Exit
// anyway" are disabled with the "Applying…" reason, and the exit works once the apply ends.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function Shell() {
  const dialogs = useDialogSlot<{ readonly kind: 'exitReview' }>();
  const exit = useExitReview(dialogs as unknown as EditorDialogs);
  return (
    <>
      <main data-canvas-area tabIndex={-1} aria-label="canvas" />
      <ReviewBar onExit={exit} />
      {dialogs.current && <ExitReviewDialog onClose={dialogs.close} />}
    </>
  );
}

/** Holds the next write of `proposal.json` until `release()`. */
function holdWrite(h: Awaited<ReturnType<typeof openReviewHarness>>) {
  const original = h.storage.writeProposal.bind(h.storage);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let reachedNow: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => (reachedNow = resolve));
  vi.spyOn(h.storage, 'writeProposal').mockImplementationOnce(async (id, text) => {
    reachedNow();
    await held;
    return original(id, text);
  });
  return { reached, release };
}

describe('Exiting the review while and right after applying', () => {
  it('Exit review is disabled while the apply runs and exiting works once it ends (stage #3750)', async () => {
    const { base, proposal } = richScenario();
    const p = decided(proposal, base, { level: 'item', id: 'M1' }, 'accepted');
    const h = await openReviewHarness({ proposals: [p] });
    h.review.open('P1');
    renderInEditor(h, <Shell />);
    const hold = holdWrite(h);
    const applying = h.review.apply();
    await act(async () => {
      await hold.reached;
    });
    const exit = screen.getByRole('button', { name: 'Exit review' }) as HTMLButtonElement;
    expect(exit.disabled).toBe(true);
    expect(exit.getAttribute('title')).toBe(t('review.applying'));
    fireEvent.click(exit);
    expect(screen.queryByText(/accepted, awaiting apply/)).toBeNull();
    expect(h.review.proposalId.value).toBe('P1');
    await act(async () => {
      hold.release();
      await applying;
    });
    await waitFor(() => expect(exit.disabled).toBe(false));
    expect(screen.queryByText(/0 accepted/)).toBeNull();
    fireEvent.click(exit);
    await waitFor(() => expect(h.review.proposalId.value).toBeNull());
  });

  it('the dialog: Exit anyway is disabled while its Apply now runs, and it leaves by itself afterwards', async () => {
    const { base, proposal } = richScenario();
    const p = decided(proposal, base, { level: 'item', id: 'M1' }, 'accepted');
    const h = await openReviewHarness({ proposals: [p] });
    h.review.open('P1');
    renderInEditor(h, <Shell />);
    fireEvent.click(screen.getByRole('button', { name: 'Exit review' }));
    const hold = holdWrite(h);
    fireEvent.click(screen.getByRole('button', { name: /Apply now · 1/ }));
    await act(async () => {
      await hold.reached;
    });
    const exitAnyway = screen.getByRole('button', {
      name: 'Exit anyway',
    }) as HTMLButtonElement;
    expect(exitAnyway.disabled).toBe(true);
    expect(exitAnyway.getAttribute('title')).toBe(t('review.applying'));
    expect(screen.getByText(t('review.applying'), { selector: 'p.muted' })).toBeTruthy();
    expect(screen.queryByText(t('review.applyBlocked'))).toBeNull();
    fireEvent.click(exitAnyway);
    expect(h.review.proposalId.value).toBe('P1');

    // "Keep reviewing" still closes the dialog.
    fireEvent.click(screen.getByRole('button', { name: 'Keep reviewing' }));
    expect(screen.queryByRole('button', { name: 'Exit anyway' })).toBeNull();
    expect(h.review.proposalId.value).toBe('P1');

    await act(async () => {
      hold.release();
      await h.session.proposals.settled();
    });
  });
  it('the dialog leaves once after its Apply now: onClose runs one time', async () => {
    const { base, proposal } = richScenario();
    const p = decided(proposal, base, { level: 'item', id: 'M1' }, 'accepted');
    const h = await openReviewHarness({ proposals: [p] });
    h.review.open('P1');
    const onClose = vi.fn();
    renderInEditor(h, <ExitReviewDialog onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Apply now · 1/ }));
    await waitFor(() => expect(h.review.proposalId.value).toBeNull());
    await act(async () => {
      await h.session.proposals.settled();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
