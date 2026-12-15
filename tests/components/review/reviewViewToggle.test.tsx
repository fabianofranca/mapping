import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../../src/i18n';
import { reviewSide } from '../../../src/store/derived';
import { locale } from '../../../src/store/settings';
import { EditorContext } from '../../../src/ui/EditorContext';
import { ReviewCanvasControls } from '../../../src/ui/review/ReviewCanvasControls';
import { richScenario } from '../../store/proposalHarness';
import { COMMIT_TARGET, PAIR_TARGET, openHistoryContext } from '../history/commitView';
import { PanelWithShortcuts, firstImport, openReviewHarness } from './reviewHarness';

// Stage #3206 (RV1): the review canvas shows Both / Before / After; P toggles Before ↔ After
// (from Both it goes to Before); the "not in this view" notices of Details.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

async function mount() {
  const { proposal } = richScenario();
  const h = await openReviewHarness({ proposals: [proposal] });
  expect(h.review.open('P1').ok).toBe(true);
  render(
    <EditorContext.Provider value={h.context}>
      <ReviewCanvasControls />
      <PanelWithShortcuts />
    </EditorContext.Provider>,
  );
  return h;
}

describe('review view toggle', () => {
  it('opens on Both and has three segments', async () => {
    const h = await mount();
    expect(h.review.view.value).toBe('both');
    const group = screen.getByRole('group', { name: t('review.view.label') });
    const labels = [...group.querySelectorAll('button')].map((el) =>
      el.textContent?.trim(),
    );
    expect(labels).toEqual(['Both', 'Before', 'After']);
  });

  it('clicking a segment sets the view', async () => {
    const h = await mount();
    fireEvent.click(screen.getByRole('button', { name: /^Before$/ }));
    expect(h.review.view.value).toBe('before');
    fireEvent.click(screen.getByRole('button', { name: /^After$/ }));
    expect(h.review.view.value).toBe('after');
  });

  it('P goes Both → Before → After → Before', async () => {
    const h = await mount();
    const press = () => {
      fireEvent.keyDown(document.body, { key: 'p' });
    };
    act(press);
    expect(h.review.view.value).toBe('before');
    act(press);
    expect(h.review.view.value).toBe('after');
    act(press);
    expect(h.review.view.value).toBe('before');
  });

  it('reviewSide: Before shows the current project; Both and After the proposed one', () => {
    expect(reviewSide('before')).toBe('current');
    expect(reviewSide('both')).toBe('proposed');
    expect(reviewSide('after')).toBe('proposed');
  });
});

describe('"not in this view" notices', () => {
  it('Before: an item only the proposal creates says "Not in Before" with See After', async () => {
    const { base, proposal } = firstImport();
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    render(
      <EditorContext.Provider value={h.context}>
        <PanelWithShortcuts />
      </EditorContext.Provider>,
    );
    act(() => h.review.setView('before'));
    expect(screen.getByText(t('review.panel.notInView.before'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('review.panel.seeAfter') }));
    expect(h.review.view.value).toBe('after');
  });
});

describe('the selector in the History view (HC2, decision 11)', () => {
  const groupName = () => screen.queryByRole('group', { name: t('review.view.label') });

  it('a commit view has no Both/Before/After group; the legend button stays', async () => {
    const { base, proposal } = firstImport();
    const view = await openHistoryContext(base, proposal, COMMIT_TARGET);
    render(
      <EditorContext.Provider value={view.context}>
        <ReviewCanvasControls />
      </EditorContext.Provider>,
    );
    expect(groupName()).toBeNull();
    expect(screen.queryByRole('button', { name: /^Both$/ })).toBeNull();
    expect(screen.getByRole('button', { name: t('review.legend.open') })).toBeTruthy();
  });

  it('a pair keeps the group as before', async () => {
    const { base, proposal } = firstImport();
    const view = await openHistoryContext(base, proposal, PAIR_TARGET);
    render(
      <EditorContext.Provider value={view.context}>
        <ReviewCanvasControls />
      </EditorContext.Provider>,
    );
    expect(groupName()).toBeTruthy();
  });

  it('a snapshot with no diff has no review controls at all', async () => {
    const { base, proposal } = firstImport();
    const view = await openHistoryContext(base, proposal, COMMIT_TARGET, null);
    render(
      <EditorContext.Provider value={view.context}>
        <ReviewCanvasControls />
      </EditorContext.Provider>,
    );
    expect(groupName()).toBeNull();
  });

  it("a proposal's review (no History view) keeps the group", async () => {
    const h = await mount();
    expect(groupName()).toBeTruthy();
    expect(h.review.view.value).toBe('both');
  });
});

describe('side labels per review origin (D17)', () => {
  async function labelsOf(id: string, history: boolean): Promise<(string | undefined)[]> {
    const { base, proposal } = richScenario();
    const renamed = { ...proposal, id };
    const h = history
      ? await openHistoryContext(base, renamed, PAIR_TARGET)
      : await openReviewHarness({ project: base, proposals: [renamed] });
    expect(h.review.open(id).ok).toBe(true);
    render(
      <EditorContext.Provider value={h.context}>
        <ReviewCanvasControls />
      </EditorContext.Provider>,
    );
    const group = screen.getByRole('group', { name: t('review.view.label') });
    return [...group.querySelectorAll('button')].map((el) => el.textContent?.trim());
  }

  it('History: Both / Before / After', async () => {
    expect(await labelsOf('history-aaaaaaa-bbbbbbb', true)).toEqual([
      'Both',
      'Before',
      'After',
    ]);
  });

  it('restore: Both / Current / Restored', async () => {
    expect(await labelsOf('restore-aaaaaaa', false)).toEqual([
      'Both',
      'Current',
      'Restored',
    ]);
  });
});
