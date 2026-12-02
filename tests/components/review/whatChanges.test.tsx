import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addAnnotation,
  renameAnnotation,
  renameMarking,
  setMarkingRect,
  updateEntry,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { showReviewPanel } from './reviewHarness';

// What changes (stage #3206, RV5, decision 8): the item's changes in Details, with the old
// value struck and the new one beside it, in groups that collapse and page. pt-BR kept:
// shared fixture data (names Porta, Amassado of sampleProject).

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

/** Scenario 3's changed button: the name and the position (item) and three annotation fields. */
function fiveChanges() {
  const base = sampleProject();
  let after = renameMarking(base, 'M1', 'Porta nova');
  after = setMarkingRect(after, 'M1', { x: 1100, y: 1000, width: 1000, height: 1000 });
  after = renameAnnotation(after, 'A1', 'Amassado fundo');
  after = updateEntry(after, 'A1', 'E1', { key: 'tipo', value: 'risco' });
  after = updateEntry(after, 'A1', 'E2', { key: 'gravidade', value: 'alta' });
  return { base, proposal: propose(base, after) };
}

const section = () => screen.getByRole('region', { name: /^What changes/ });

describe('What changes', () => {
  it('shows the five changes of the button in two groups, with old and new side by side', async () => {
    const { base, proposal } = fiveChanges();
    await showReviewPanel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    expect(section().getAttribute('aria-label')).toBe('What changes (5)');
    expect(within(section()).getAllByRole('button', { expanded: true })).toHaveLength(2);
    expect(section().querySelectorAll('.what-changes-row')).toHaveLength(5);
    const name = section().querySelector('.what-changes-row') as HTMLElement;
    expect(within(name).getByText('Name')).toBeTruthy();
    expect(name.querySelector('del')?.textContent).toBe('Porta');
    expect(name.querySelector('ins')?.textContent).toBe('Porta nova');
    // Each row decides its own change with ✓ ✕ and has the note button.
    expect(within(name).getByRole('button', { name: /^Accept Name/ })).toBeTruthy();
    expect(within(name).getByRole('button', { name: 'Add note' })).toBeTruthy();
  });

  it('a group collapses and opens through its header', async () => {
    const { base, proposal } = fiveChanges();
    await showReviewPanel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const headers = within(section()).getAllByRole('button', { expanded: true });
    const first = headers[0] as HTMLElement;
    fireEvent.click(first);
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(section().querySelectorAll('.what-changes-row')).toHaveLength(3);
    fireEvent.click(first);
    expect(section().querySelectorAll('.what-changes-row')).toHaveLength(5);
  });

  it('a row decides its change and the decision shows on the control', async () => {
    const { base, proposal } = fiveChanges();
    const h = await showReviewPanel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const row = section().querySelector('.what-changes-row') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: /^Accept Name/ }), {
      detail: 1,
    });
    const id = row.getAttribute('data-change') ?? '';
    await waitFor(() =>
      expect(h.review.derived.proposal.value?.decisions[id]?.state).toBe('accepted'),
    );
  });

  it('a creation shows only the new values; a removal only the old ones struck', async () => {
    const base = sampleProject();
    const created = addAnnotation(base, {
      id: 'A9',
      markingId: 'M3',
      layerId: 'L1',
      name: 'onClick',
    });
    await showReviewPanel(
      { project: base, proposals: [propose(base, created)] },
      { level: 'item', id: 'M3' },
      { form: false },
    );
    const added = section().querySelector('.what-changes-row') as HTMLElement;
    expect(added.querySelector('del')).toBeNull();
    expect(added.querySelector('ins')).not.toBeNull();
    cleanup();
    await showReviewPanel(
      { project: created, proposals: [propose(created, base)] },
      { level: 'item', id: 'M3' },
      { form: false },
    );
    const gone = section().querySelector('.what-changes-row') as HTMLElement;
    expect(gone.querySelector('ins')).toBeNull();
    expect(gone.querySelector('del')).not.toBeNull();
  });

  it('30 changes in one group show 12 and "Show 18 more"; each click adds up to 20', async () => {
    let base: Project = sampleProject();
    const entries = Array.from({ length: 30 }, (_, i) => ({
      id: `X${i}`,
      key: `k${i}`,
      value: 'a',
    }));
    base = addAnnotation(base, { id: 'A8', markingId: 'M3', layerId: 'L1', entries });
    let after = base;
    for (const e of entries)
      after = updateEntry(after, 'A8', e.id, { key: e.key, value: 'b' });
    await showReviewPanel(
      { project: base, proposals: [propose(base, after)] },
      { level: 'item', id: 'M3' },
      { form: false },
    );
    expect(section().getAttribute('aria-label')).toBe('What changes (30)');
    expect(section().querySelectorAll('.what-changes-row')).toHaveLength(12);
    fireEvent.click(within(section()).getByRole('button', { name: 'Show 18 more' }));
    expect(section().querySelectorAll('.what-changes-row')).toHaveLength(30);
    expect(
      within(section()).queryByRole('button', { name: /^Show \d+ more/ }),
    ).toBeNull();
  });

  it('choosing a change in the Proposals list focuses its row, even past the first page', async () => {
    let base: Project = sampleProject();
    const entries = Array.from({ length: 30 }, (_, i) => ({
      id: `X${i}`,
      key: `k${i}`,
      value: 'a',
    }));
    base = addAnnotation(base, { id: 'A8', markingId: 'M3', layerId: 'L1', entries });
    let after = base;
    for (const e of entries)
      after = updateEntry(after, 'A8', e.id, { key: e.key, value: 'b' });
    const proposal = propose(base, after);
    const h = await showReviewPanel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M3' },
      { form: false },
    );
    const last = proposal.changes[proposal.changes.length - 1];
    act(() => {
      h.review.select({ level: 'change', id: last?.id ?? '' });
      // A click or Enter in the list asks for focus (the arrows only scroll and highlight).
      h.review.requestMark(last?.id ?? '');
    });
    await waitFor(() => {
      const row = document.querySelector(`.what-changes-row[data-change="${last?.id}"]`);
      expect(row).not.toBeNull();
      expect(document.activeElement).toBe(row);
      expect(row?.classList.contains('is-target')).toBe(true);
    });
  });

  it('keeps the place of the reader: paging or collapsing does not scroll the selected row back', async () => {
    let base: Project = sampleProject();
    const entries = Array.from({ length: 30 }, (_, i) => ({
      id: `X${i}`,
      key: `k${i}`,
      value: 'a',
    }));
    base = addAnnotation(base, { id: 'A8', markingId: 'M3', layerId: 'L1', entries });
    let after = base;
    for (const e of entries)
      after = updateEntry(after, 'A8', e.id, { key: e.key, value: 'b' });
    const proposal = propose(base, after);
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const h = await showReviewPanel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M3' },
      { form: false },
    );
    act(() => h.review.select({ level: 'change', id: proposal.changes[0]?.id ?? '' }));
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
    fireEvent.click(within(section()).getByRole('button', { name: 'Show 18 more' }));
    expect(section().querySelectorAll('.what-changes-row')).toHaveLength(30);
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it('is in Portuguese in pt-BR', async () => {
    locale.value = 'pt-BR';
    const { base, proposal } = fiveChanges();
    await showReviewPanel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    expect(screen.getByRole('region', { name: 'O que muda (5)' })).toBeTruthy();
  });
});
