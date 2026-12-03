import { act, cleanup, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../../src/i18n';
import { createMarking, removeMarking, type Project } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { openReviewHarness, renderInEditor, type ReviewHarness } from './reviewHarness';

// Apply with a replacement warning (stage #3206, RV7, decision 13): the confirmation opens only
// when a pair is decided separately into a child of the kept marking.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

function heroProject(): { base: Project; after: Project } {
  let base: Project = { ...sampleProject(), markings: [], annotations: [] };
  base = createMarking(base, {
    id: 'Hero',
    containerId: 'I1',
    rect: { x: 100, y: 100, width: 400, height: 300 },
    name: 'Hero',
  });
  const after = createMarking(removeMarking(base, 'Hero'), {
    id: 'Promo',
    containerId: 'I1',
    rect: { x: 150, y: 150, width: 100, height: 80 },
    name: 'Promo',
  });
  return { base, after };
}

async function open(decisions: {
  readonly Hero: 'accepted' | 'rejected';
  readonly Promo: 'accepted' | 'rejected';
}): Promise<ReviewHarness> {
  const { base, after } = heroProject();
  const h = await openReviewHarness({ project: base, proposals: [propose(base, after)] });
  expect(h.review.open('P1').ok).toBe(true);
  await act(async () => {
    await h.review.decide({ level: 'item', id: 'Hero' }, decisions.Hero);
    await h.review.decide({ level: 'item', id: 'Promo' }, decisions.Promo);
  });
  renderInEditor(h, <ReviewBar onExit={() => {}} />);
  return h;
}

const applyButton = () =>
  within(screen.getByRole('region', { name: 'Proposal review' })).getByRole('button', {
    name: /Apply accepted/,
  });
const appliedCount = (h: ReviewHarness) =>
  Object.keys(h.review.derived.proposal.value?.applied ?? {}).length;

describe('Apply with a replacement warning', () => {
  it('asks first, and Back applies nothing', async () => {
    const h = await open({ Hero: 'rejected', Promo: 'accepted' });
    const revision = h.session.store.committed.value?.revision;
    await userEvent.click(applyButton());
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        t('review.replacement.warning', { new: 'Promo', old: 'Hero' }),
      ),
    ).toBeTruthy();
    await userEvent.click(
      within(dialog).getByRole('button', { name: t('review.replacementApply.back') }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(appliedCount(h)).toBe(0);
    expect(h.session.store.committed.value?.revision).toBe(revision);
  });

  it('Apply anyway applies the accepted set', async () => {
    const h = await open({ Hero: 'rejected', Promo: 'accepted' });
    await userEvent.click(applyButton());
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: t('review.replacementApply.apply'),
      }),
    );
    await waitFor(() => expect(appliedCount(h)).toBeGreaterThan(0));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens no dialog without a warning: Apply is one click', async () => {
    const h = await open({ Hero: 'accepted', Promo: 'accepted' });
    await userEvent.click(applyButton());
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(appliedCount(h)).toBeGreaterThan(0));
  });
});
