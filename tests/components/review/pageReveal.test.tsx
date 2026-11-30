import { act, cleanup, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useReviewSync } from '../../../src/app/useReviewSync';
import {
  addContainer,
  createArrow,
  createMarking,
  createPage,
  renameMarking,
  setArrowName,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { StatusBar } from '../../../src/ui/StatusBar';
import { propose } from '../../model/proposalFixtures';
import { pagesProject } from '../../store/pageHarness';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// The review across pages (stage #883, PG2, decisions 12 and 16): choosing a level of the review
// whose item is on another page opens that page (the review keeps the Completa locked) and
// selects the item there.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function Wired() {
  useReviewSync();
  return null;
}

async function openReview() {
  const base = createArrow(pagesProject(), { id: 'R1', from: 'M5', to: 'K' });
  let after = renameMarking(base, 'M5', 'Renamed on page 2');
  after = renameMarking(after, 'M1', 'Renamed on page 1');
  after = setArrowName(after, 'R1', 'Flow');
  const h = await openReviewHarness({
    project: base,
    proposals: [propose(base, after, { id: 'P1' })],
  });
  expect(h.review.open('P1').ok).toBe(true);
  renderInEditor(h, <Wired />);
  return h;
}

describe('review: items on other pages', () => {
  it('choosing an item of another page opens that page and selects the item', async () => {
    const h = await openReview();
    const { page } = h.session;
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    expect(page.id.value).toBe('PG1');
    expect(h.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });

    act(() => h.review.select({ level: 'item', id: 'M5' }));
    expect(page.id.value).toBe('PG2');
    expect(h.ui.selection.value).toEqual({ kind: 'marking', id: 'M5' });
  });

  it('an arrow of another page is selected as an arrow', async () => {
    const h = await openReview();
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    act(() => h.review.select({ level: 'item', id: 'R1' }));
    expect(h.session.page.id.value).toBe('PG2');
    expect(h.ui.selection.value).toEqual({ kind: 'arrow', id: 'R1' });
  });

  it('a change of another page selects its item on its page; the Completa stays open', async () => {
    const h = await openReview();
    const change = h.review.derived.proposal.value?.changes.find(
      (c) => c.entity === 'marking' && c.entityId === 'M5',
    );
    if (!change) throw new Error('no change on M5');
    act(() => h.review.select({ level: 'change', id: change.id }));
    expect(h.session.page.id.value).toBe('PG2');
    expect(h.ui.selection.value).toEqual({ kind: 'marking', id: 'M5' });
    expect(h.session.perspective.id.value).toBeNull();
  });

  it('an item the open perspective does not show opens the Completa with the outside notice (stage #2802, decision 10)', async () => {
    const h = await openReview();
    // W shows only I2: M1 (I1) is not in it, so choosing M1 goes back to the Completa.
    expect(h.session.perspective.open('W')).toBe(true);
    expect(h.session.perspective.id.value).toBe('W');
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    expect(h.session.page.id.value).toBe('PG1');
    expect(h.session.perspective.id.value).toBeNull();
    expect(h.session.perspective.notice.value).toEqual({
      kind: 'outside',
      name: 'Only I2',
    });
    expect(h.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
  });

  it('the switch to the Completa that the review forces does not overwrite the kept choice', async () => {
    const h = await openReview();
    expect(h.session.perspective.open('W')).toBe(true);
    const kept = localStorage.getItem('mapping.openPerspective');
    expect(kept).toContain('"W"');
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    expect(h.session.perspective.id.value).toBeNull();
    expect(h.session.perspective.notice.value).toMatchObject({ kind: 'outside' });
    expect(localStorage.getItem('mapping.openPerspective')).toBe(kept);
  });

  it('an item only the proposal creates, outside the open perspective, opens the Completa too', async () => {
    const base = pagesProject();
    const after = createMarking(base, {
      id: 'M9',
      containerId: 'I1',
      rect: { x: 10, y: 10, width: 50, height: 50 },
    });
    const h = await openReviewHarness({
      project: base,
      proposals: [propose(base, after, { id: 'P1' })],
    });
    expect(h.review.open('P1').ok).toBe(true);
    renderInEditor(h, <Wired />);
    expect(h.session.perspective.open('W')).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'M9' }));
    expect(h.session.perspective.id.value).toBeNull();
    expect(h.session.perspective.notice.value).toEqual({
      kind: 'outside',
      name: 'Only I2',
    });
  });

  it('an item the shown view does not have does not drop the open perspective (Current view)', async () => {
    const base = pagesProject();
    const after = addContainer(base, {
      id: 'I9',
      file: 'images/new.png',
      width: 500,
      height: 500,
      pageId: 'PG2',
    });
    const h = await openReviewHarness({
      project: base,
      proposals: [propose(base, after, { id: 'P1' })],
    });
    expect(h.review.open('P1').ok).toBe(true);
    renderInEditor(h, <Wired />);
    act(() => h.review.setView('current'));
    expect(h.session.perspective.open('W')).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'I9' }));
    expect(h.session.perspective.id.value).toBe('W');
    expect(h.session.perspective.notice.value).toBeNull();
  });

  it('an arrow the open perspective hides is still selected as an arrow', async () => {
    const base = createArrow(pagesProject(), { id: 'R1', from: 'M5', to: 'K' });
    const after = renameMarking(base, 'M1', 'Renamed on page 1');
    const h = await openReviewHarness({
      project: base,
      proposals: [propose(base, after, { id: 'P1' })],
    });
    expect(h.review.open('P1').ok).toBe(true);
    renderInEditor(h, <Wired />);
    expect(h.session.perspective.open('W')).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'R1' }));
    expect(h.ui.selection.value).toEqual({ kind: 'arrow', id: 'R1' });
  });

  it('an item the open perspective shows keeps it open', async () => {
    const h = await openReview();
    expect(h.session.perspective.open('V')).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    expect(h.session.perspective.id.value).toBe('V');
    expect(h.session.perspective.notice.value).toBeNull();
  });

  it('an item on the open page does not switch', async () => {
    const h = await openReview();
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    expect(h.session.page.id.value).toBe('PG1');
  });
});

// A page the proposal itself creates (stage #2177, PF3, decision 13): the Proposed view opens it
// from the creation row; the canvas host's `data-page` follows `session.page.id`
// (tests/canvas/CanvasControllerPages.test.ts), so the id and the status bar are what is read here.
describe('review: a page the proposal creates', () => {
  async function openCreating() {
    const base = pagesProject();
    let after = createPage(base, { id: 'PGD', name: 'Drafts' });
    after = addContainer(after, {
      id: 'ID',
      file: 'images/draft.png',
      width: 500,
      height: 500,
      pageId: 'PGD',
    });
    const h = await openReviewHarness({
      project: base,
      proposals: [propose(base, after, { id: 'P1' })],
    });
    expect(h.review.open('P1').ok).toBe(true);
    renderInEditor(
      h,
      <>
        <Wired />
        <StatusBar />
      </>,
    );
    return h;
  }

  it('the row of the creation opens the new page and the status bar names it', async () => {
    const h = await openCreating();
    act(() => h.review.setView('proposed'));
    act(() => h.review.select({ level: 'item', id: 'ID' }));
    expect(h.session.page.id.value).toBe('PGD');
    expect(await screen.findByText('Page Drafts')).toBeTruthy();
  });

  it('the Current view goes back to the page before, with no "no longer exists" notice', async () => {
    const h = await openCreating();
    act(() => h.review.setView('proposed'));
    act(() => h.review.select({ level: 'item', id: 'ID' }));
    act(() => h.review.setView('current'));
    expect(h.session.page.id.value).toBe('PG1');
    expect(h.session.page.notice.value).toBeNull();
    expect(await screen.findByText('Page Page 1')).toBeTruthy();
  });
});
