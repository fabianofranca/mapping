import { act, cleanup, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { useExternalChanges } from '../../../src/app/useExternalChanges';
import { useReviewSync } from '../../../src/app/useReviewSync';
import { addContainer, createMarking, removeMarking } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { Breadcrumbs } from '../../../src/ui/Breadcrumbs';
import { ReviewPanel } from '../../../src/ui/review/ReviewPanel';
import { StatusBar } from '../../../src/ui/StatusBar';
import { AT, propose } from '../../model/proposalFixtures';
import { openReviewHarness, renderInEditor } from './reviewHarness';
import { projectWithLayer } from '../../support/projectWithLayer';

// Stage #3206, RV4 (decision 7): a live removed marking is selectable in the Both view (the canvas
// and the Tree select it). The "how it would look" no longer has it, so the selection resolves by the
// committed project: the breadcrumb and the status bar name it, the selection survives the cleanup of
// a selection that left the project in view, and Details shows its summary with no "not in this view"
// notice (the item is drawn in Both).

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

/** A screen with "Hero card" and a "Footer"; the proposal removes "Hero card". */
async function openRemoval() {
  let base = projectWithLayer({
    name: 'Home',
    now: AT,
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
  });
  base = addContainer(base, {
    id: 'I1',
    file: 'images/home.webp',
    width: 390,
    height: 844,
  });
  base = createMarking(base, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 16, y: 88, width: 358, height: 300 },
    name: 'Hero card',
  });
  base = createMarking(base, {
    id: 'M2',
    containerId: 'I1',
    rect: { x: 16, y: 500, width: 100, height: 40 },
    name: 'Footer',
  });
  const proposal = propose(base, removeMarking(base, 'M1'), {
    id: 'P1',
    title: 'Remove',
  });
  const h = await openReviewHarness({ project: base, proposals: [proposal] });
  expect(h.review.open('P1').ok).toBe(true);
  expect(h.review.view.value).toBe('both');
  act(() => {
    h.ui.selection.value = { kind: 'marking', id: 'M1' };
  });
  return h;
}

const crumbs = () =>
  [...document.querySelectorAll<HTMLElement>('button.crumb')].map((c) =>
    c.getAttribute('aria-label'),
  );

describe('a removed marking selected in Both (stage #3206, RV4)', () => {
  it('the breadcrumb and the status bar name it', async () => {
    const h = await openRemoval();
    renderInEditor(
      h,
      <>
        <Breadcrumbs onSelect={vi.fn()} />
        <StatusBar />
      </>,
    );
    expect(crumbs()).toEqual([
      t('crumbs.image', { name: 'images/home.webp' }),
      t('crumbs.marking', { name: 'Hero card' }),
    ]);
    const bar = screen.getByRole('contentinfo');
    expect(within(bar).getByTitle(t('status.selectionLabel', { name: 'Hero card' })));
  });

  it('the selection stays through the sync and the cleanup of a selection that left the project in view', async () => {
    const h = await openRemoval();
    function Wired() {
      useReviewSync();
      useExternalChanges();
      return <Breadcrumbs onSelect={vi.fn()} />;
    }
    renderInEditor(h, <Wired />);
    expect(h.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    // The review follows the canvas selection: the removal of the marking (its only change).
    expect(h.review.selected.value).toMatchObject({ level: 'change' });
    expect(h.review.selected.value?.id).not.toBeNull();
    expect(crumbs()).toHaveLength(2);
  });

  it('Details shows the removed marking in Both with no "not in this view" notice', async () => {
    const h = await openRemoval();
    renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
    expect(screen.getByText(t('review.header.kind.markingRemove'))).toBeTruthy();
    expect(screen.queryByText(t('review.panel.notInView.after'))).toBeNull();
    expect(screen.queryByText(t('review.panel.notInView.before'))).toBeNull();
  });

  it('in Before the item is an ordinary one; in After it is not in the view (the notice says so)', async () => {
    const h = await openRemoval();
    renderInEditor(
      h,
      <>
        <Breadcrumbs onSelect={vi.fn()} />
        <ReviewPanel onGoToAnnotation={() => {}} />
      </>,
    );
    act(() => h.review.setView('before'));
    expect(crumbs()).toHaveLength(2);
    expect(screen.queryByText(t('review.panel.notInView.before'))).toBeNull();
    act(() => h.review.setView('after'));
    expect(crumbs()).toHaveLength(0);
    expect(screen.getByText(t('review.panel.notInView.after'))).toBeTruthy();
  });
});
