import 'fake-indexeddb/auto';
import { act, cleanup, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorDialogs } from '../../src/app/useEditorDialogs';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import {
  addContainer,
  createPage,
  deletePage,
  moveRootsToPage,
  renameMarking,
  type Project,
} from '../../src/model';
import { PageMenu } from '../../src/ui/PageMenu';
import { propose } from '../model/proposalFixtures';
import { pagesProject } from '../store/pageHarness';
import { renderLive } from './harness';
import { setupPages } from './pageUiHarness';
import { openReviewHarness, renderInEditor } from './review/reviewHarness';

// Page menu of the canvas bar (stage #883, PG2, decision 9).

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

async function setup() {
  const { harness, ids, session } = await setupPages(['Second']);
  const show = vi.fn();
  renderLive(harness, () => <PageMenu dialogs={{ show } as unknown as EditorDialogs} />);
  return { harness, session, second: ids[0] as string, show };
}

// With another page's changes the name gains " (other pages have changes)" (stage #4338, HC1).
const trigger = (name: string) =>
  screen.getByRole('button', {
    name: (accessible) =>
      accessible === `Page: ${name}` || accessible.startsWith(`Page: ${name} (`),
  });

describe('PageMenu', () => {
  it('is always visible: the button shows the open page', async () => {
    await setup();
    expect(trigger('Page 1')).toBeTruthy();
  });

  it('is visible with a single page too', async () => {
    const { harness } = await setupPages([]);
    renderLive(harness, () => (
      <PageMenu dialogs={{ show: vi.fn() } as unknown as EditorDialogs} />
    ));
    expect(trigger('Page 1')).toBeTruthy();
  });

  it('lists the pages in order with their root counts and the open one marked', async () => {
    await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    const list = screen.getByRole('listbox', { name: 'Pages' });
    const options = within(list).getAllByRole('option');
    expect(options.map((o) => o.getAttribute('data-name'))).toEqual(['Page 1', 'Second']);
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    expect(options[1]?.getAttribute('aria-selected')).toBe('false');
    expect(within(options[0] as HTMLElement).getByText('1 item')).toBeTruthy();
    expect(within(options[1] as HTMLElement).getByText('empty')).toBeTruthy();
  });

  it('the count follows the project (plural form)', async () => {
    const { harness, session, second } = await setup();
    const moved = harness.actions.moveRootsToPage(['I1'], second);
    expect(moved.ok).toBe(true);
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    const options = screen.getAllByRole('option');
    expect(within(options[0] as HTMLElement).getByText('empty')).toBeTruthy();
    expect(within(options[1] as HTMLElement).getByText('1 item')).toBeTruthy();
    expect(session.page.rootCounts.value.get(second)).toBe(1);
  });

  it('with many pages, opening the menu scrolls the selected (last) row into view', async () => {
    const extra = Array.from({ length: 29 }, (_, i) => `Extra ${String(i + 1)}`);
    const { harness, ids, session } = await setupPages(extra);
    session.page.open(ids[ids.length - 1] as string);
    renderLive(harness, () => (
      <PageMenu dialogs={{ show: vi.fn() } as unknown as EditorDialogs} />
    ));
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView');
    const user = userEvent.setup();
    await user.click(trigger('Extra 29'));
    const selected = screen
      .getAllByRole('option')
      .find((o) => o.getAttribute('aria-selected') === 'true') as HTMLElement;
    expect(selected.getAttribute('data-name')).toBe('Extra 29');
    expect(spy.mock.contexts).toContain(selected);
    spy.mockRestore();
  });

  it('choosing a row opens the page and closes the list', async () => {
    const { session, second } = await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.click(screen.getByRole('option', { name: /Second/ }));
    expect(session.page.id.value).toBe(second);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger('Second')).toBeTruthy();
  });

  it('New page… opens Manage pages with the create field focused', async () => {
    const { show } = await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.click(screen.getByRole('button', { name: 'New page…' }));
    expect(show).toHaveBeenLastCalledWith({
      kind: 'managePages',
      focus: { kind: 'create' },
    });
  });

  it('Manage pages… opens the dialog', async () => {
    const { show } = await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.click(screen.getByRole('button', { name: 'Manage pages…' }));
    expect(show).toHaveBeenLastCalledWith({ kind: 'managePages' });
  });

  it('Esc closes and returns the focus to the button; arrows move', async () => {
    await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    const options = screen.getAllByRole('option');
    expect(document.activeElement).toBe(options[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(options[1]);
    // The filter field is the stop above the first row (stage #4341, decision 4).
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(document.activeElement?.textContent).toContain('Manage');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger('Page 1'));
  });

  it('follows the language', async () => {
    locale.value = 'pt-BR';
    await setup();
    expect(t('page.picker.list')).not.toBe('Pages');
    const user = userEvent.setup();
    await user.click(
      screen.getByRole('button', { name: t('page.picker.label', { name: 'Page 1' }) }),
    );
    expect(screen.getByRole('listbox', { name: t('page.picker.list') })).toBeTruthy();
    expect(screen.getByRole('button', { name: t('page.picker.new') })).toBeTruthy();
    expect(screen.getByRole('button', { name: t('page.picker.manage') })).toBeTruthy();
  });
});

describe('PageMenu filter (stage #4341, PN1)', () => {
  const field = () => screen.getByRole('searchbox', { name: 'Filter pages' });
  const names = () =>
    screen.getAllByRole('option').map((o) => o.getAttribute('data-name'));

  it('shows the field on opening, with the focus still on the open page row', async () => {
    await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    expect(field()).toBeTruthy();
    expect(document.activeElement).toBe(screen.getAllByRole('option')[0]);
  });

  it('a letter typed on a row goes into the field and filters, with no editor shortcut', async () => {
    await setup();
    const onWindow = vi.fn();
    window.addEventListener('keydown', onWindow);
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.keyboard('s');
    // The first key was taken by the menu; the rest is typed in the field like in any input.
    expect(onWindow).not.toHaveBeenCalled();
    window.removeEventListener('keydown', onWindow);
    await user.keyboard('ec');
    expect((field() as HTMLInputElement).value).toBe('sec');
    expect(document.activeElement).toBe(field());
    expect(names()).toEqual(['Second']);
  });

  it('Enter in the field opens the first match and closes the menu', async () => {
    const { session, second } = await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.keyboard('seco');
    expect(screen.getAllByRole('option')[0]?.hasAttribute('data-first-match')).toBe(true);
    await user.keyboard('{Enter}');
    expect(session.page.id.value).toBe(second);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('↑/↓ go over the field, the filtered rows and the actions', async () => {
    await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.keyboard('p');
    expect(document.activeElement).toBe(field());
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getAllByRole('option')[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toContain('New page');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(field());
  });

  it('Esc with text clears it and keeps the menu open; a second Esc closes', async () => {
    await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.keyboard('sec{Escape}');
    expect((field() as HTMLInputElement).value).toBe('');
    expect(names()).toEqual(['Page 1', 'Second']);
    expect(document.activeElement).toBe(field());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger('Page 1'));
  });

  it('with no match shows the empty line and the actions still work', async () => {
    const { show } = await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.keyboard('zzz');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('No page matches “zzz”.');
    await user.click(screen.getByRole('button', { name: 'Manage pages…' }));
    expect(show).toHaveBeenLastCalledWith({ kind: 'managePages' });
  });

  it('reopening starts with an empty field', async () => {
    await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.keyboard('sec{Escape}{Escape}');
    await user.click(trigger('Page 1'));
    expect((field() as HTMLInputElement).value).toBe('');
    expect(names()).toEqual(['Page 1', 'Second']);
  });

  it('in the review\'s Proposed view the "New in this proposal" row filters too', async () => {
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
      <PageMenu dialogs={{ show: vi.fn() } as unknown as EditorDialogs} />,
    );
    act(() => h.review.setView('both'));
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    await user.keyboard('draf');
    expect(names()).toEqual(['Drafts']);
    expect(screen.getByText('New in this proposal')).toBeTruthy();
  });
});

// The Page menu in the review (stage #2177, PF3, decision 14): the pages of the view being shown.
describe('PageMenu in the review', () => {
  async function setupReview() {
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
      <PageMenu dialogs={{ show: vi.fn() } as unknown as EditorDialogs} />,
    );
    return h;
  }
  const names = () =>
    screen.getAllByRole('option').map((o) => o.getAttribute('data-name'));

  it('the Proposed view lists the proposal\'s page with the "New in this proposal" tag', async () => {
    const h = await setupReview();
    act(() => h.review.setView('both'));
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    expect(names()).toEqual(['Page 1', 'Page 2', 'Page 3', 'Drafts']);
    const drafts = screen.getAllByRole('option')[3] as HTMLElement;
    expect(within(drafts).getByText('New in this proposal')).toBeTruthy();
    expect(within(drafts).getByText('1 item')).toBeTruthy();
    expect(screen.getAllByText('New in this proposal')).toHaveLength(1);
    await user.click(drafts);
    expect(h.session.page.id.value).toBe('PGD');
    expect(trigger('Drafts')).toBeTruthy();
  });

  it('the Current view lists only the committed pages', async () => {
    const h = await setupReview();
    act(() => h.review.setView('before'));
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    expect(names()).toEqual(['Page 1', 'Page 2', 'Page 3']);
    expect(screen.queryByText('New in this proposal')).toBeNull();
  });
});

describe('PageMenu outside the review', () => {
  it('lists only the committed pages, with no tag', async () => {
    await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    expect(screen.queryByText('New in this proposal')).toBeNull();
  });
});

// The review's per-page count, the deleted rows and the button's dot (stage #4338, HC1).
describe('PageMenu changes by page in the review', () => {
  async function open(
    after: (base: Project) => Project,
    view: 'both' | 'before' | 'after',
  ) {
    const base = pagesProject();
    const h = await openReviewHarness({
      project: base,
      proposals: [propose(base, after(base), { id: 'P1' })],
    });
    expect(h.review.open('P1').ok).toBe(true);
    renderInEditor(
      h,
      <PageMenu dialogs={{ show: vi.fn() } as unknown as EditorDialogs} />,
    );
    act(() => h.review.setView(view));
    return h;
  }
  const rowOf = (name: string) =>
    screen
      .getAllByRole('option')
      .find((o) => o.getAttribute('data-name') === name) as HTMLElement;
  const renamed = (base: Project): Project => {
    let p = renameMarking(base, 'M1', 'One');
    p = renameMarking(p, 'M5', 'Five');
    return renameMarking(p, 'K', 'Kay');
  };

  it('each row shows the count of its changes, and none without changes', async () => {
    await open(renamed, 'both');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Page: Page 1/ }));
    expect(rowOf('Page 1').getAttribute('data-page-changes')).toBe('1');
    expect(within(rowOf('Page 1')).getByText('1 change')).toBeTruthy();
    expect(rowOf('Page 2').getAttribute('data-page-changes')).toBe('2');
    expect(within(rowOf('Page 2')).getByText('2 changes')).toBeTruthy();
    expect(rowOf('Page 3').hasAttribute('data-page-changes')).toBe(false);
    expect(within(rowOf('Page 3')).queryByText(/change/)).toBeNull();
  });

  it('the count ignores a rejected change', async () => {
    const h = await open(renamed, 'both');
    await act(async () => {
      await h.review.decide({ level: 'proposal', id: null }, 'rejected');
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Page: Page 1/ }));
    expect(rowOf('Page 2').getAttribute('data-page-changes')).toBe('2');
  });

  it('a move between pages counts on both pages', async () => {
    await open((base) => moveRootsToPage(base, ['I3'], 'PG3'), 'both');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Page: Page 1/ }));
    expect(rowOf('Page 2').getAttribute('data-page-changes')).toBe('1');
    expect(rowOf('Page 3').getAttribute('data-page-changes')).toBe('1');
  });

  it('the dot and the accessible name appear only while another listed page has changes', async () => {
    await open(renamed, 'both');
    const dotted = screen.getByRole('button', {
      name: 'Page: Page 1 (other pages have changes)',
    });
    expect(dotted.getAttribute('data-other-page-changes')).toBe('true');
    expect(dotted.querySelector('.page-trigger-dot')).not.toBeNull();
  });

  it('no dot when only the open page has changes', async () => {
    await open((base) => renameMarking(base, 'M1', 'One'), 'both');
    const button = screen.getByRole('button', { name: 'Page: Page 1' });
    expect(button.hasAttribute('data-other-page-changes')).toBe(false);
    expect(button.querySelector('.page-trigger-dot')).toBeNull();
  });

  it('lists the deleted page last, disabled and tagged, in Both and After; normal in Before', async () => {
    const remove = (base: Project) => deletePage(base, 'PG3', { discard: true });
    const h = await open(remove, 'both');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Page: Page 1/ }));
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('data-name'))).toEqual(
      ['Page 1', 'Page 2', 'Page 3'],
    );
    const gone = rowOf('Page 3') as HTMLButtonElement;
    expect(gone.disabled).toBe(true);
    expect(within(gone).getByText('Deleted in this proposal')).toBeTruthy();
    expect(gone.getAttribute('data-page-changes')).toBe('1');
    act(() => h.review.setView('after'));
    expect((rowOf('Page 3') as HTMLButtonElement).disabled).toBe(true);
    act(() => h.review.setView('before'));
    expect((rowOf('Page 3') as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText('Deleted in this proposal')).toBeNull();
  });

  it('shows nothing of this outside the review', async () => {
    await setup();
    const user = userEvent.setup();
    await user.click(trigger('Page 1'));
    for (const o of screen.getAllByRole('option')) {
      expect(o.hasAttribute('data-page-changes')).toBe(false);
    }
    expect(trigger('Page 1').hasAttribute('data-other-page-changes')).toBe(false);
  });
});
