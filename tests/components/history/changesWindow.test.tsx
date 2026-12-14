import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addLayer,
  deletePage,
  renameMarking,
  renamePage,
  type Project,
} from '../../../src/model';
import { useReviewSync } from '../../../src/app/useReviewSync';
import type { CanvasController } from '../../../src/canvas/CanvasController';
import { locale } from '../../../src/store/settings';
import { EditorContext } from '../../../src/ui/EditorContext';
import { ChangesWindow } from '../../../src/ui/history/ChangesWindow';
import { propose } from '../../model/proposalFixtures';
import { pagesProject } from '../../store/pageHarness';
import { COMMIT_TARGET, PAIR_TARGET, openHistoryContext } from './commitView';

// The Changes window of a History view (stage #4338, HC4, decisions 19 to 22).

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

function Sync() {
  useReviewSync();
  return null;
}

/** M1 (page 1), M5 and the canvas marking K (page 2), the rename of page 3 and a new layer. */
function scenario() {
  const base = pagesProject();
  let after = renameMarking(base, 'M1', 'One');
  after = renameMarking(after, 'M5', 'Five');
  after = renameMarking(after, 'K', 'Kay');
  after = renamePage(after, 'PG3', 'Spare');
  after = addLayer(after, { id: 'LX', name: 'Extra', color: '#FF0000' });
  return { base, proposal: propose(base, after) };
}

async function mount(
  made: { base: Project; proposal: ReturnType<typeof propose> },
  target = COMMIT_TARGET,
  proposalId?: string | null,
) {
  const view = await openHistoryContext(made.base, made.proposal, target, proposalId);
  const centerSelection = vi.fn();
  view.context.canvas.current = { centerSelection } as unknown as CanvasController;
  act(() => {
    if (view.review.proposalId.value !== null) view.review.setView('after');
  });
  render(
    <EditorContext.Provider value={view.context}>
      <Sync />
      <ChangesWindow />
    </EditorContext.Provider>,
  );
  return { ...view, centerSelection };
}

const rowOf = (changeId: string): HTMLElement => {
  const row = document.querySelector<HTMLElement>(`[data-change="${changeId}"]`);
  if (!row) throw new Error(`no row for ${changeId}`);
  return row;
};
const changeRows = () => [...document.querySelectorAll<HTMLElement>('[data-change]')];
const tree = () => screen.getByRole('tree');

// Stage #5229, RV1 (D18): the created badge says "New in this commit" only for a single commit.
describe('the created badge', () => {
  const badges = () =>
    [...document.querySelectorAll('[data-changes-new]')].map((n) => n.textContent);

  it('says New in this commit for a single commit', async () => {
    await mount(scenario());
    expect(badges().length).toBeGreaterThan(0);
    expect(new Set(badges())).toEqual(new Set(['New in this commit']));
  });

  it('says New for a pair of commits', async () => {
    await mount(scenario(), PAIR_TARGET);
    expect(badges().length).toBeGreaterThan(0);
    expect(new Set(badges())).toEqual(new Set(['New']));
  });
});

describe('the header and the groups', () => {
  it('says the total, what is compared and the counts by kind', async () => {
    const made = scenario();
    await mount(made);
    const total = made.proposal.changes.length;
    expect(document.querySelector('[data-changes-count]')?.textContent).toBe(
      `${total} changes`,
    );
    expect(document.querySelector('.changes-head-compared')?.textContent).toBe(
      'bbbbbbb against its parent aaaaaaa',
    );
    expect(document.querySelector('.changes-head-kinds')?.textContent).toMatch(/changed/);
  });

  it('reads a pair as a → b', async () => {
    await mount(scenario(), PAIR_TARGET);
    expect(document.querySelector('.changes-head-compared')?.textContent).toBe(
      'aaaaaaa → bbbbbbb',
    );
  });

  it('groups by page, with Other changes last, and counts each page', async () => {
    const made = scenario();
    await mount(made);
    const pages = [...document.querySelectorAll<HTMLElement>('[data-changes-page]')];
    expect(pages.map((p) => p.dataset.changesPage)).toEqual([
      'PG1',
      'PG2',
      'PG3',
      'other',
    ]);
    const counts = pages.map((p) => p.querySelector('.changes-row-count')?.textContent);
    // PG1: M1; PG2: M5 and K; PG3: its own rename; Other: the layer's changes.
    expect(counts.slice(0, 3)).toEqual(['1', '2', '1']);
    expect(tree().getAttribute('aria-label')).toBe('Changes by page');
    const items = [...document.querySelectorAll('[role="treeitem"]')];
    expect(items.length).toBeGreaterThan(pages.length);
    expect(items.every((i) => i.getAttribute('aria-level') !== null)).toBe(true);
    expect(items.every((i) => i.getAttribute('aria-posinset') !== null)).toBe(true);
  });
});

describe('going to a change', () => {
  it('a click selects the change, opens its page and frames it', async () => {
    const made = scenario();
    const view = await mount(made);
    const change = made.proposal.changes.find((c) => c.entityId === 'M5');
    expect(change).toBeDefined();
    if (!change) return;
    fireEvent.click(rowOf(change.id));
    expect(view.review.selected.value).toEqual({ level: 'change', id: change.id });
    expect(view.session.page.id.value).toBe('PG2');
    expect(view.centerSelection).toHaveBeenCalledTimes(1);
    expect(rowOf(change.id).getAttribute('aria-selected')).toBe('true');
  });

  it('a page change row opens its page; an Other changes row only selects', async () => {
    const made = scenario();
    const view = await mount(made);
    const page = made.proposal.changes.find((c) => c.entity === 'page');
    const layer = made.proposal.changes.find((c) => c.entity === 'layer');
    expect(page && layer).toBeTruthy();
    if (!page || !layer) return;
    fireEvent.click(rowOf(page.id));
    expect(view.session.page.id.value).toBe('PG3');
    fireEvent.click(rowOf(layer.id));
    expect(view.review.selected.value).toEqual({ level: 'change', id: layer.id });
    expect(view.session.page.id.value).toBe('PG3');
  });

  it("a deleted page's row shows Before first", async () => {
    const base = pagesProject();
    const after = deletePage(base, 'PG2', { discard: true });
    const proposal = propose(base, after);
    const view = await mount({ base, proposal }, PAIR_TARGET);
    expect(view.review.view.value).toBe('after');
    const row = [...document.querySelectorAll<HTMLElement>('[data-change]')].find(
      (r) => r.closest('[data-row]') && r.textContent !== '',
    );
    expect(row).toBeDefined();
    const deleted = document.querySelector('[data-changes-page="PG2"]');
    expect(deleted?.querySelector('.changes-row-tag')?.textContent).toBe('Deleted');
    const underDeleted = proposal.changes.find((c) => c.entity === 'marking');
    expect(underDeleted).toBeDefined();
    if (!underDeleted) return;
    fireEvent.click(rowOf(underDeleted.id));
    expect(view.review.view.value).toBe('before');
  });

  it('in the commit view a row on an existing page sets After first', async () => {
    const made = scenario();
    const view = await mount(made);
    act(() => view.review.setView('before'));
    const change = made.proposal.changes.find((c) => c.entityId === 'M1');
    if (!change) throw new Error('no change');
    fireEvent.click(rowOf(change.id));
    expect(view.review.view.value).toBe('after');
  });

  it("in a pair, the row after a deleted page's gives the view back", async () => {
    const base = pagesProject();
    let after = deletePage(base, 'PG2', { discard: true });
    after = renameMarking(after, 'M1', 'One');
    const proposal = propose(base, after);
    const view = await mount({ base, proposal }, PAIR_TARGET);
    act(() => view.review.setView('both'));
    const gone = proposal.changes.find(
      (c) => c.entity === 'marking' && c.entityId !== 'M1',
    );
    const kept = proposal.changes.find((c) => c.entityId === 'M1');
    if (!gone || !kept) throw new Error('no change');
    fireEvent.click(rowOf(gone.id));
    expect(view.review.view.value).toBe('before');
    fireEvent.click(rowOf(kept.id));
    expect(view.review.view.value).toBe('both');
  });

  it('in a pair, a row on an existing page leaves the view alone', async () => {
    const made = scenario();
    const view = await mount(made, PAIR_TARGET);
    act(() => view.review.setView('both'));
    const change = made.proposal.changes.find((c) => c.entityId === 'M1');
    if (!change) throw new Error('no change');
    fireEvent.click(rowOf(change.id));
    expect(view.review.view.value).toBe('both');
  });
});

describe('the keys', () => {
  it('↓ and ↑ go to the next and previous change; Home and End to the first and last', async () => {
    const made = scenario();
    const view = await mount(made);
    const ids = changeRows().map((r) => r.dataset.change ?? '');
    fireEvent.click(rowOf(ids[0] ?? ''));
    const selected = () => view.review.selected.value?.id;
    fireEvent.keyDown(tree(), { key: 'ArrowDown' });
    expect(selected()).toBe(ids[1]);
    fireEvent.keyDown(tree(), { key: 'ArrowDown' });
    expect(selected()).toBe(ids[2]);
    fireEvent.keyDown(tree(), { key: 'ArrowUp' });
    expect(selected()).toBe(ids[1]);
    fireEvent.keyDown(tree(), { key: 'End' });
    expect(selected()).toBe(ids[ids.length - 1]);
    fireEvent.keyDown(tree(), { key: 'Home' });
    expect(selected()).toBe(ids[0]);
    expect(view.centerSelection).toHaveBeenCalled();
    // The focus stays on the list.
    expect(tree().getAttribute('aria-activedescendant')).toBe(rowOf(ids[0] ?? '').id);
  });

  it('← goes up to the group and closes it; → opens it again', async () => {
    const made = scenario();
    await mount(made);
    const first = changeRows()[0];
    if (!first) throw new Error('no row');
    fireEvent.click(first);
    const before = changeRows().length;
    // The change's container, then the container closes.
    fireEvent.keyDown(tree(), { key: 'ArrowLeft' });
    fireEvent.keyDown(tree(), { key: 'ArrowLeft' });
    expect(changeRows().length).toBe(before - 1);
    const closed = document.querySelector('[aria-expanded="false"]');
    expect(closed).not.toBeNull();
    fireEvent.keyDown(tree(), { key: 'ArrowRight' });
    expect(changeRows().length).toBe(before);
    expect(document.querySelector('[aria-expanded="false"]')).toBeNull();
  });

  it('a cursor row hidden by a collapse continues from the closed group', async () => {
    const view = await mount(scenario());
    const ids = changeRows().map((r) => r.dataset.change ?? '');
    fireEvent.click(rowOf(ids[0] ?? ''));
    const page = document.querySelector<HTMLElement>('[data-changes-page="PG1"]');
    const button = page?.querySelector('button');
    if (!button) throw new Error('no chevron');
    fireEvent.click(button);
    expect(page?.getAttribute('aria-expanded')).toBe('false');
    expect(tree().getAttribute('aria-activedescendant')).toBe(page?.id);
    // ↓ goes to the next change after the closed page, not to the first of the list.
    fireEvent.keyDown(tree(), { key: 'ArrowDown' });
    expect(view.review.selected.value?.id).toBe(ids[1]);
  });

  it('a chevron closes its group and opens it again', async () => {
    await mount(scenario());
    const page = document.querySelector<HTMLElement>('[data-changes-page="PG1"]');
    const before = changeRows().length;
    const button = page?.querySelector('button');
    if (!button) throw new Error('no chevron');
    fireEvent.click(button);
    expect(changeRows().length).toBeLessThan(before);
    expect(page?.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(changeRows().length).toBe(before);
  });

  it("aria-selected follows the review's selection, an item's changes included", async () => {
    const made = scenario();
    const view = await mount(made);
    const change = made.proposal.changes.find((c) => c.entityId === 'M5');
    if (!change) throw new Error('no change');
    act(() => view.review.select({ level: 'item', id: 'M5' }));
    expect(rowOf(change.id).getAttribute('aria-selected')).toBe('true');
    act(() => view.review.select({ level: 'change', id: change.id }));
    expect(
      changeRows().filter((r) => r.getAttribute('aria-selected') === 'true'),
    ).toHaveLength(1);
    act(() => view.review.select(null));
    expect(
      changeRows().filter((r) => r.getAttribute('aria-selected') === 'true'),
    ).toHaveLength(0);
  });
});

describe('the empty states', () => {
  it('a diff with no change says so', async () => {
    const base = pagesProject();
    await mount({ base, proposal: propose(base, base) });
    expect(screen.getByText('No changes in the project.')).toBeTruthy();
    expect(document.querySelector('[role="tree"]')).toBeNull();
  });

  it('a commit whose parent cannot be read says there is nothing to compare', async () => {
    await mount(scenario(), COMMIT_TARGET, null);
    expect(
      screen.getByText(
        "This commit's parent cannot be read, so there is nothing to compare.",
      ),
    ).toBeTruthy();
  });
});

describe('a large diff', () => {
  it('draws only the visible rows above 150', async () => {
    const base = pagesProject();
    let after: Project = base;
    // One rename per marking is too few: many layers go to Other changes, one row each.
    for (let i = 0; i < 200; i++) {
      after = addLayer(after, { id: `LX${i}`, name: `Layer ${i}`, color: '#FF0000' });
    }
    const proposal = propose(base, after);
    expect(proposal.changes.length).toBeGreaterThan(150);
    await mount({ base, proposal });
    const drawn = changeRows().length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(proposal.changes.length);
  });
});
