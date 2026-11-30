import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorDialogs } from '../../../src/app/useEditorDialogs';
import { useReviewSync } from '../../../src/app/useReviewSync';
import {
  addPerspective,
  moveRootsInPerspective,
  removePerspective,
  renamePerspective,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { PerspectivePicker } from '../../../src/ui/PerspectivePicker';
import { ReviewLevels } from '../../../src/ui/review/ReviewLevels';
import { propose } from '../../model/proposalFixtures';
import { pagesProject } from '../../store/pageHarness';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// The review over perspectives, the interface (stage #2802, PP5, decisions 10 and 16): the picker
// stays enabled in the review, tags the Proposed view's perspectives and disables a deleted one
// and the two actions; each perspective change tells its perspective and the list can be
// filtered to the open one.
//
// World (`pagesProject`): V "View" shows I1 and I3, W "Only I2" shows I2. The proposal renames V,
// moves I1 in V, deletes W and creates N "Mobile" with I1 at (50, 60).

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
  const h = await openReviewHarness({ project: base, proposals: [propose(base, after)] });
  expect(h.review.open('P1').ok).toBe(true);
  const dialogs = { show: vi.fn() } as unknown as EditorDialogs;
  renderInEditor(
    h,
    <>
      <Wired />
      <PerspectivePicker dialogs={dialogs} />
      <ReviewLevels />
    </>,
  );
  return h;
}

const trigger = () => screen.getByRole('button', { name: /^Perspective: / });
const openList = () => fireEvent.click(trigger());
const option = (name: string) =>
  within(screen.getByRole('listbox', { name: 'Perspectives' }))
    .getAllByRole('option')
    .find((o) => o.getAttribute('data-name') === name) as HTMLElement;

describe('the picker in the review (decision 10)', () => {
  it('stays enabled, with no tags in the Current view', async () => {
    const h = await openReview();
    act(() => h.review.setView('current'));
    expect((trigger() as HTMLButtonElement).disabled).toBe(false);
    openList();
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('data-name'))).toEqual(
      ['Full', 'View', 'Only I2'],
    );
    expect(screen.queryByText(/in this proposal/)).toBeNull();
  });

  it('tags the created, changed and deleted perspectives in the Proposed view', async () => {
    const h = await openReview();
    act(() => h.review.setView('proposed'));
    openList();
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('data-name'))).toEqual(
      ['Full', 'View renamed', 'Mobile', 'Only I2'],
    );
    expect(within(option('Mobile')).getByText('New in this proposal')).toBeTruthy();
    expect(
      within(option('View renamed')).getByText('Changed in this proposal'),
    ).toBeTruthy();
    expect(within(option('Only I2')).getByText('Deleted in this proposal')).toBeTruthy();
    expect(within(option('Full')).queryByText(/in this proposal/)).toBeNull();
  });

  it('a deleted perspective is disabled in the Proposed view; a created one opens', async () => {
    const h = await openReview();
    act(() => h.review.setView('proposed'));
    openList();
    expect((option('Only I2') as HTMLButtonElement).disabled).toBe(true);
    expect((option('Mobile') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(option('Mobile'));
    expect(h.session.perspective.id.value).toBe('N');
    expect(trigger().getAttribute('aria-label')).toBe(
      'Perspective: Mobile, for everyone',
    );
  });

  it('the two actions are disabled while the review is open', async () => {
    await openReview();
    openList();
    const create = screen.getByRole('button', { name: 'New perspective…' });
    const manage = screen.getByRole('button', { name: 'Manage perspectives…' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect((manage as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the list in a perspective (decision 16)', () => {
  it('a perspective change reads its text and tells its perspective', async () => {
    await openReview();
    expect(screen.getByText('Perspective “Mobile”: created')).toBeTruthy();
    const row = screen
      .getByText('Perspective “Mobile”: created')
      .closest('[role="treeitem"]');
    expect(within(row as HTMLElement).getByText('Perspective: Mobile')).toBeTruthy();
    expect(screen.getByText('Name: View → View renamed')).toBeTruthy();
  });

  it('the checkbox shows only with a perspective open and keeps its changes', async () => {
    const h = await openReview();
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.queryByRole('checkbox', { name: /^Only “/ })).toBeNull();
    act(() => {
      h.session.perspective.open('V');
    });
    const box = screen.getByRole('checkbox', { name: 'Only “View renamed”’s changes' });
    fireEvent.click(box);
    expect(screen.queryByText('Perspective “Mobile”: created')).toBeNull();
    expect(screen.getByText('Name: View → View renamed')).toBeTruthy();
  });

  it('switching to Full leaves the checkbox out and the filter uncounted, and it comes back with the perspective', async () => {
    const h = await openReview();
    act(() => {
      h.session.perspective.open('V');
    });
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Only “View renamed”’s changes' }),
    );
    expect(screen.getByRole('button', { name: 'Filters · 1' })).toBeTruthy();
    act(() => {
      h.session.perspective.open(null);
    });
    expect(screen.queryByRole('checkbox', { name: /^Only “/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    // Nothing is filtered in Full: the perspective changes of the others are still listed.
    expect(screen.getByText('Perspective “Mobile”: created')).toBeTruthy();
    act(() => {
      h.session.perspective.open('V');
    });
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Only “View renamed”’s changes',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });
});
