import { act, cleanup, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import {
  addAnnotation,
  bulkDecidable,
  createArrow,
  createMarking,
  createPage,
  moveRootsToPage,
  removeMarking,
  setMarkingLocked,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { IssueNotices } from '../../../src/ui/review/ReviewHeader';
import { ReviewPanel } from '../../../src/ui/review/ReviewPanel';
import { sampleProject } from '../../model/fixtures';
import { changeOf, propose } from '../../model/proposalFixtures';
import { pagesProject } from '../../store/pageHarness';
import { openReviewHarness, renderInEditor, type ReviewHarness } from './reviewHarness';

// `bulkDecidable` is spied on: keeping a change out of it stands for an edited conflict, which only a
// merge holds (#5296, item 2).
vi.mock('../../../src/model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/model')>();
  return { ...actual, bulkDecidable: vi.fn(actual.bulkDecidable) };
});

// The Replacement card (stage #3206, RV7, decision 12): either side of a pair shows one card with
// one decision; "Decide each side" goes to the side's own summary and back.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

/** `Hero` (400×300, with an annotation) is removed and `Promo` is created inside its area. */
function heroProject(): { base: Project; after: Project } {
  let base: Project = { ...sampleProject(), markings: [], annotations: [] };
  base = createMarking(base, {
    id: 'Hero',
    containerId: 'I1',
    rect: { x: 100, y: 100, width: 400, height: 300 },
    name: 'Hero',
  });
  base = addAnnotation(base, {
    id: 'AH',
    markingId: 'Hero',
    layerId: 'L1',
    name: 'Card',
    entries: [
      { id: 'EH1', key: 'tone', value: 'dark' },
      { id: 'EH2', key: 'size', value: 'big' },
    ],
  });
  let after = createMarking(removeMarking(base, 'Hero'), {
    id: 'Promo',
    containerId: 'I1',
    rect: { x: 150, y: 150, width: 100, height: 80 },
    name: 'Promo',
  });
  after = addAnnotation(after, {
    id: 'AP',
    markingId: 'Promo',
    layerId: 'L1',
    name: 'Banner',
    entries: [{ id: 'EP1', key: 'tone', value: 'light' }],
  });
  return { base, after };
}

async function showCard(
  select: 'Hero' | 'Promo' = 'Hero',
  lockHero = false,
): Promise<ReviewHarness> {
  const heroes = heroProject();
  const { after } = heroes;
  const base = lockHero ? setMarkingLocked(heroes.base, 'Hero', true) : heroes.base;
  const h = await openReviewHarness({ project: base, proposals: [propose(base, after)] });
  expect(h.review.open('P1').ok).toBe(true);
  act(() => h.review.select({ level: 'item', id: select }));
  renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />, { form: false });
  return h;
}

const card = () => screen.getByRole('region', { name: t('review.replacement.title') });

/** The ids of every change of both items of the pair. */
function pairChangeIds(h: ReviewHarness): readonly string[] {
  const pair = h.review.derived.replacements.value.pairs[0];
  if (!pair) throw new Error('no pair');
  return pair.changeIds;
}

const stateOf = (h: ReviewHarness, id: string) =>
  h.review.derived.proposal.value?.decisions[id]?.state ?? null;

describe('the Replacement card', () => {
  it('shows one card for the removed side and for the created side', async () => {
    const removed = await showCard('Hero');
    expect(card()).toBeTruthy();
    expect(
      within(card()).getAllByText(t('review.preview.before')).length,
    ).toBeGreaterThan(0);
    expect(within(card()).getAllByText(t('review.preview.after')).length).toBeGreaterThan(
      0,
    );
    expect(
      within(card()).getByRole('button', { name: t('review.replacement.accept') }),
    ).toBeTruthy();
    expect(
      within(card()).getByRole('button', {
        name: t('review.replacement.keep', { name: 'Hero' }),
      }),
    ).toBeTruthy();
    // The summary of the item (its own decision card) is not shown in place of it.
    expect(document.querySelector('.review-summary')).toBeNull();
    expect(removed.review.derived.replacements.value.pairs).toHaveLength(1);
    cleanup();
    await showCard('Promo');
    expect(card()).toBeTruthy();
  });

  it('keeps the lock notice of the header on the card, so Accept replacement is not blind', async () => {
    await showCard('Hero', true);
    expect(within(card()).getByText(t('review.locked.title'))).toBeTruthy();
  });

  it('has the Before | After table: name, position and size first, then the annotation rows', async () => {
    await showCard('Hero');
    const rows = [...card().querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((cell) => cell.textContent?.trim()),
    );
    expect(rows[0]).toEqual([t('review.replacement.row.name'), 'Hero', 'Promo']);
    expect(rows[1]?.[0]).toBe(t('review.replacement.row.position'));
    expect(rows[1]?.slice(1)).toEqual(['100, 100', '150, 150']);
    expect(rows[2]?.[0]).toBe(t('review.replacement.row.size'));
    expect(rows[2]?.slice(1)).toEqual(['400 × 300', '100 × 80']);
    const free = t('review.replacement.freeType');
    const field = (name: string) =>
      t('review.replacement.row.field', { type: free, field: name });
    expect(rows.slice(3)).toEqual([
      [field('tone'), 'dark', 'light'],
      // A field only one side has shows "—" on the other.
      [field('size'), 'big', '—'],
    ]);
  });

  it('Accept replacement decides every change of both sides in one Undo', async () => {
    const h = await showCard('Hero');
    const ids = pairChangeIds(h);
    expect(ids.length).toBeGreaterThan(2);
    await userEvent.click(
      within(card()).getByRole('button', { name: t('review.replacement.accept') }),
    );
    for (const id of ids) expect(stateOf(h, id)).toBe('accepted');
    expect(within(card()).getByText(t('review.replacement.state.accepted'))).toBeTruthy();
    await act(async () => {
      expect(await h.review.undoLastDecision()).toBe(true);
    });
    for (const id of ids) expect(stateOf(h, id)).toBeNull();
  });

  it('Keep rejects every change of both sides in one Undo', async () => {
    const h = await showCard('Promo');
    const ids = pairChangeIds(h);
    await userEvent.click(
      within(card()).getByRole('button', {
        name: t('review.replacement.keep', { name: 'Hero' }),
      }),
    );
    for (const id of ids) expect(stateOf(h, id)).toBe('rejected');
    expect(within(card()).getByText(t('review.replacement.state.kept'))).toBeTruthy();
    await act(async () => {
      expect(await h.review.undoLastDecision()).toBe(true);
    });
    for (const id of ids) expect(stateOf(h, id)).toBeNull();
  });

  it('Decide each side shows the side summary, and Back returns to the replacement', async () => {
    await showCard('Hero');
    await userEvent.click(
      within(card()).getByRole('button', { name: t('review.replacement.decideEach') }),
    );
    expect(
      screen.queryByRole('region', { name: t('review.replacement.title') }),
    ).toBeNull();
    expect(document.querySelector('.review-summary')).not.toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: t('review.replacement.back') }),
    );
    expect(card()).toBeTruthy();
    expect(document.querySelector('.review-summary')).toBeNull();
  });

  it('an accepted creation with a rejected removal warns in the card, decided separately', async () => {
    const h = await showCard('Hero');
    expect(within(card()).queryByText(/becomes a child of/)).toBeNull();
    await act(async () => {
      await h.review.decide({ level: 'item', id: 'Promo' }, 'accepted');
      await h.review.decide({ level: 'item', id: 'Hero' }, 'rejected');
    });
    expect(within(card()).getByText(t('review.replacement.state.separate'))).toBeTruthy();
    expect(
      within(card()).getByText(
        t('review.replacement.warning', { new: 'Promo', old: 'Hero' }),
      ),
    ).toBeTruthy();
  });
});

describe('the side buttons never overwrite an edited value', () => {
  const keepFirst = () =>
    vi.mocked(bulkDecidable).mockImplementationOnce((_p, ids) => [...ids].slice(1));

  it.each([
    ['review.replacement.accept', 'accepted'],
    ['review.replacement.keep', 'rejected'],
  ] as const)('the replacement card (%s) keeps it and says so', async (key, state) => {
    const h = await showCard('Hero');
    const [kept, ...others] = pairChangeIds(h);
    keepFirst();
    await userEvent.click(
      within(card()).getByRole('button', { name: t(key, { name: 'Hero' }) }),
    );
    expect(stateOf(h, others[0]!)).toBe(state);
    expect(h.ui.toast.value).toBe('1 edited conflict kept');
    expect(kept).toBeDefined();
  });

  it('a problem notice keeps it and says so', async () => {
    let base = createPage(pagesProject(), { id: 'PG4', name: 'Page 4' });
    for (const [id, x] of [
      ['A', 6000],
      ['B', 6500],
    ] as const) {
      base = createMarking(base, {
        id,
        containerId: null,
        rect: { x, y: 100, width: 300, height: 300 },
      });
    }
    base = createArrow(base, { id: 'AR', from: 'A', to: 'B' });
    const proposal = propose(base, moveRootsToPage(base, ['A', 'B'], 'PG4'));
    const a = changeOf(proposal, 'marking', 'A', 'page');
    const b = changeOf(proposal, 'marking', 'B', 'page');
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    h.review.open('P1');
    await h.review.decide({ level: 'change', id: a.id }, 'accepted');
    renderInEditor(
      h,
      <IssueNotices target={{ level: 'proposal', id: null }} ids={[]} open />,
      { form: false },
    );
    vi.mocked(bulkDecidable).mockImplementationOnce(() => []);
    const [accept] = screen.getAllByRole('button');
    await userEvent.click(accept!);
    expect(stateOf(h, b.id)).toBeNull();
    expect(h.ui.toast.value).toBe('1 edited conflict kept');
  });
});
