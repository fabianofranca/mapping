import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addLayer,
  createMarking,
  buildMergeProposal,
  deletePage,
  renameContainer,
  mergeProjects,
  removeMarking,
  renameMarking,
  renamePage,
  type Project,
} from '../../../src/model';
import { useReviewSync } from '../../../src/app/useReviewSync';
import type { CanvasController } from '../../../src/canvas/CanvasController';
import { EditorPanel } from '../../../src/app/EditorPanel';
import type { EditorDialogs } from '../../../src/app/useEditorDialogs';
import { locale } from '../../../src/store/settings';
import {
  isToolWindowAvailable,
  openWindowsOf,
  leaveChangesReviewLayout,
} from '../../../src/store/toolWindows';
import { EditorContext } from '../../../src/ui/EditorContext';
import { ChangesWindow } from '../../../src/ui/history/ChangesWindow';
import { IncomingReader } from '../../../src/ui/history/IncomingReader';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { openReviewHarness } from '../review/reviewHarness';
import { pagesProject } from '../../store/pageHarness';
import { COMMIT_TARGET, PAIR_TARGET, openHistoryContext } from './commitView';
import { fakeHistory } from './historyFake';

const mocks = vi.hoisted(() => ({ history: null as unknown }));
vi.mock('../../../src/app/historyView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/app/historyView')>()),
  projectHistory: () => mocks.history,
}));

// The Changes window of a History view (stage #4338, HC4, decisions 19 to 22).

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  mocks.history = null;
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
    [...document.querySelectorAll('[data-badge="new"]')].map((n) => n.textContent);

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

// Finding 1.2 of #5229 (CL2, R132.3): the open Before / After panel is part of its row.
describe('a row that expands in place', () => {
  it('a click inside the open panel closes it, a click on a marking row still selects', async () => {
    const base = pagesProject();
    const after = renameMarking(renameContainer(base, 'I1', 'Sign in'), 'M1', 'One');
    const made = { base, proposal: propose(base, after) };
    const view = await mount(made);
    const container = made.proposal.changes.find(
      (c) => c.entityId === 'I1' && c.kind === 'update',
    );
    const marking = made.proposal.changes.find((c) => c.entityId === 'M1');
    expect(container && marking).toBeTruthy();
    if (!container || !marking) return;
    fireEvent.click(rowOf(container.id));
    expect(rowOf(container.id).getAttribute('data-open')).toBe('true');
    const panel = rowOf(container.id).querySelector('.changes-row-inline');
    expect(panel).not.toBeNull();
    // The middle of an open row is inside its panel (a real click lands there): it toggles.
    fireEvent.click(panel as Element);
    expect(rowOf(container.id).getAttribute('data-open')).toBeNull();
    expect(rowOf(container.id).querySelector('.changes-row-inline')).toBeNull();
    fireEvent.click(rowOf(container.id));
    expect(rowOf(container.id).getAttribute('data-open')).toBe('true');
    fireEvent.click(rowOf(marking.id));
    expect(view.review.selected.value).toEqual({ level: 'change', id: marking.id });
    expect(rowOf(marking.id).getAttribute('aria-selected')).toBe('true');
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

// Stage #5229, RV6 (D13, D15, D37): the Changes window also serves a merge review of the live project.
describe('a merge review', () => {
  /** Ours and theirs rename M1 and M4 differently: two conflicts. */
  function mergeScenario() {
    const base = sampleProject();
    const result = mergeProjects(
      base,
      renameMarking(renameMarking(base, 'M1', 'Ours M1'), 'M4', 'Ours M4'),
      renameMarking(renameMarking(base, 'M1', 'Theirs M1'), 'M4', 'Theirs M4'),
    );
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    return { project: result.project, proposal };
  }

  async function mountMerge() {
    const { project, proposal } = mergeScenario();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    render(
      <EditorContext.Provider value={h.context}>
        <Sync />
        <ChangesWindow />
      </EditorContext.Provider>,
    );
    return h;
  }

  const sideOfRow = (el: Element | null) =>
    el?.querySelector<HTMLElement>('[data-merge-side]')?.textContent ?? null;
  const conflictsRow = () =>
    document.querySelector<HTMLElement>('[data-changes-conflicts]');
  const conflictIds = (h: Awaited<ReturnType<typeof mountMerge>>) => [
    ...h.review.derived.conflictIds.value,
  ];

  it('lists the entries with a Conflicts group on top', async () => {
    const h = await mountMerge();
    expect(conflictIds(h).length).toBe(2);
    expect(conflictsRow()?.textContent).toContain('Conflicts');
    expect(document.querySelector('.changes-list [role="treeitem"]')).toBe(
      conflictsRow(),
    );
    expect(changeRows()).toHaveLength(2);
    expect(document.querySelector('[data-changes-page]')).toBeNull();
  });

  // Stage #5731, CL1 (finding 3.3): the rows are memoized; the language is part of what they say.
  it('a language change redraws the group label and the row texts', async () => {
    await mountMerge();
    expect(conflictsRow()?.textContent).toContain('Conflicts');
    act(() => {
      locale.value = 'pt-BR';
    });
    expect(conflictsRow()?.textContent).toContain('Conflitos');
    expect(conflictsRow()?.textContent).not.toContain('Conflicts');
  });

  // Stage #5731, decisions 42 to 44: each change once, with its place on a second line.
  it('draws two lines per entry, the side badge at the end of the second', async () => {
    await mountMerge();
    for (const row of changeRows()) {
      const second = row.querySelector('.changes-row-line2');
      const place = second?.querySelector<HTMLElement>('.changes-row-place');
      expect(place?.textContent).toMatch(/^Page 1 › /);
      expect(place?.getAttribute('title')).toBe(place?.textContent);
      expect(second?.lastElementChild?.getAttribute('data-merge-side')).toBe('none');
      expect(row.getAttribute('aria-label')).toContain(place?.textContent);
      expect(row.classList.contains('changes-row-two')).toBe(true);
    }
  });

  it('↑ ↓ Home End ← → work over the flat list', async () => {
    const h = await mountMerge();
    const [a, b] = changeRows().map((r) => r.dataset.change);
    const selected = () => h.review.selected.value?.id;
    const press = (key: string) => fireEvent.keyDown(tree(), { key });
    // Opening the review selects the first conflict.
    expect(selected()).toBe(a);
    press('ArrowDown');
    expect(selected()).toBe(b);
    press('ArrowUp');
    expect(selected()).toBe(a);
    press('End');
    expect(selected()).toBe(b);
    press('Home');
    expect(selected()).toBe(a);
    press('ArrowLeft'); // up to the group
    press('ArrowLeft'); // closes it
    expect(changeRows()).toHaveLength(0);
    press('ArrowRight');
    expect(changeRows()).toHaveLength(2);
  });

  it('opens its group and keeps the row of a change selected elsewhere', async () => {
    const h = await mountMerge();
    const [, b] = changeRows().map((r) => r.dataset.change);
    // From the first conflict: up to the group, then close it.
    fireEvent.keyDown(tree(), { key: 'ArrowLeft' });
    fireEvent.keyDown(tree(), { key: 'ArrowLeft' });
    expect(changeRows()).toHaveLength(0);
    act(() => {
      h.review.select({ level: 'change', id: b ?? '' });
    });
    expect(rowOf(b ?? '').classList.contains('is-selected')).toBe(true);
    expect(rowOf(b ?? '').classList.contains('is-cursor')).toBe(true);
  });

  it('measures the tall rows of a list above the virtual limit', async () => {
    let base = sampleProject();
    for (let i = 0; i < 200; i++) {
      base = addLayer(base, { id: `LX${i}`, name: `L${i}`, color: '#FF0000' });
    }
    const rename = (p: Project, by: string) => ({
      ...p,
      layers: p.layers.map((l) => ({ ...l, name: `${by} ${l.name}` })),
    });
    const result = mergeProjects(base, rename(base, 'Ours'), rename(base, 'Theirs'));
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    expect(proposal.changes.length).toBeGreaterThan(150);
    // jsdom has no layout: a two-line row is 48 px, a group header 24 px, the list 240 px.
    const size = (name: string, get: (el: HTMLElement) => number) =>
      vi
        .spyOn(HTMLElement.prototype, name as 'offsetHeight', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return get(this);
        });
    const heights = size('offsetHeight', (el) => {
      if (!el.classList.contains('changes-row')) return 0;
      return el.classList.contains('changes-row-two') ? 48 : 24;
    });
    const client = vi
      .spyOn(Element.prototype, 'clientHeight', 'get')
      .mockReturnValue(240);
    try {
      const h = await openReviewHarness({
        project: result.project,
        proposals: [proposal],
      });
      expect(h.review.open('P1').ok).toBe(true);
      render(
        <EditorContext.Provider value={h.context}>
          <Sync />
          <ChangesWindow />
        </EditorContext.Provider>,
      );
      const list = tree();
      Object.defineProperty(list, 'scrollTop', { value: 4800, writable: true });
      act(() => {
        fireEvent.scroll(list);
      });
      // Only tall rows are drawn there: the window still knows the ordinary height.
      act(() => {
        fireEvent.scroll(list);
      });
      const drawn = changeRows();
      expect(drawn.length).toBeGreaterThan(0);
      // The rows in view plus the overscan, out of more than 200.
      expect(drawn.length).toBeLessThan(40);
      expect(drawn.map((r) => r.getAttribute('aria-posinset'))).toContain('101');
    } finally {
      heights.mockRestore();
      client.mockRestore();
    }
  });

  it('shows only a state badge on each row: No choice first, never a control', async () => {
    const h = await mountMerge();
    const [id] = conflictIds(h);
    const row = rowOf(id ?? '');
    expect(sideOfRow(row)).toBe('No choice');
    expect(sideOfRow(conflictsRow())).toBe('No choice');
    expect(row.querySelector('button')).toBeNull();
    expect(row.querySelector('[data-decision]')).toBeNull();
  });

  it('a decision shows Ours or Theirs; the upper rows are Mixed when the sides differ', async () => {
    const h = await mountMerge();
    const [a, b] = conflictIds(h);
    await act(async () => {
      await h.review.decide({ level: 'change', id: a ?? '' }, 'accepted');
    });
    expect(sideOfRow(rowOf(a ?? ''))).toBe('Theirs');
    // One conflict still without a side: the upper row has no side.
    expect(sideOfRow(conflictsRow())).toBe('No choice');
    await act(async () => {
      await h.review.decide({ level: 'change', id: b ?? '' }, 'rejected');
    });
    expect(sideOfRow(rowOf(b ?? ''))).toBe('Ours');
    expect(sideOfRow(conflictsRow())).toBe('Mixed');
    await act(async () => {
      await h.review.decide({ level: 'change', id: a ?? '' }, 'rejected');
    });
    expect(sideOfRow(conflictsRow())).toBe('Ours');
  });

  it('pt-BR: Sem escolha, Nosso, Deles, Misto', async () => {
    locale.value = 'pt-BR';
    const h = await mountMerge();
    const [a, b] = conflictIds(h);
    expect(conflictsRow()?.textContent).toContain('Conflitos');
    expect(sideOfRow(conflictsRow())).toBe('Sem escolha');
    await act(async () => {
      await h.review.decide({ level: 'change', id: a ?? '' }, 'accepted');
      await h.review.decide({ level: 'change', id: b ?? '' }, 'rejected');
    });
    expect(sideOfRow(rowOf(a ?? ''))).toBe('Deles');
    expect(sideOfRow(rowOf(b ?? ''))).toBe('Nosso');
    expect(sideOfRow(conflictsRow())).toBe('Misto');
  });

  it('opening the Details of a merge review shows the Changes window; closing it takes it away', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    const panel = (
      <EditorContext.Provider value={h.context}>
        <EditorPanel
          busy={false}
          dialogs={{} as unknown as EditorDialogs}
          onReplace={() => undefined}
          onGoToAnnotation={() => undefined}
        />
      </EditorContext.Provider>
    );
    expect(isToolWindowAvailable('changes')).toBe(false);
    const view = render(panel);
    expect(isToolWindowAvailable('changes')).toBe(false);
    act(() => {
      expect(h.review.open('P1').ok).toBe(true);
    });
    expect(isToolWindowAvailable('changes')).toBe(true);
    expect(openWindowsOf('left')).toContain('changes');
    act(() => {
      h.review.close();
    });
    expect(isToolWindowAvailable('changes')).toBe(false);
    view.unmount();
    leaveChangesReviewLayout();
  });

  it('a History view keeps its rows free of state badges', async () => {
    await mount(scenario());
    expect(document.querySelector('[data-merge-side]')).toBeNull();
    expect(conflictsRow()).toBeNull();
  });
});

// Stage #5229, RV8 (D9, D15, D30): "Only conflicts | All" adds what enters without a conflict.
describe('the merge filter: Only conflicts | All', () => {
  const NEW = {
    id: 'M9',
    containerId: 'I2',
    rect: { x: 200, y: 200, width: 100, height: 100 },
    name: 'Brought by theirs',
  };

  /** Ours and theirs rename M1 and M4; theirs also adds M9, which enters with no conflict. */
  function incomingScenario() {
    const base = sampleProject();
    const ours = renameMarking(renameMarking(base, 'M1', 'Ours M1'), 'M4', 'Ours M4');
    const theirs = createMarking(
      renameMarking(renameMarking(base, 'M1', 'Theirs M1'), 'M4', 'Theirs M4'),
      NEW,
    );
    const result = mergeProjects(base, ours, theirs);
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    return { head: ours, project: result.project, proposal };
  }

  async function mountIncoming(withHistory = true) {
    const { head, project, proposal } = incomingScenario();
    const history = fakeHistory();
    history.spies.readHeadProject.mockResolvedValue(head);
    mocks.history = withHistory ? history : null;
    const h = await openReviewHarness({ project, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    render(
      <EditorContext.Provider value={h.context}>
        <Sync />
        <IncomingReader />
        <ChangesWindow />
      </EditorContext.Provider>,
    );
    return { h, history };
  }

  // The two segments, in order: Only conflicts, All.
  const filterButton = (value: 'conflicts' | 'all') =>
    document.querySelectorAll<HTMLButtonElement>('[data-merge-filter] button')[
      value === 'conflicts' ? 0 : 1
    ] as HTMLButtonElement;
  const incomingGroup = () =>
    document.querySelector<HTMLElement>('[data-changes-incoming]');
  const incomingRows = () => [
    ...document.querySelectorAll<HTMLElement>('[data-incoming-change]'),
  ];
  const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

  it('starts on Only conflicts: no section, though HEAD is already read', async () => {
    const { history } = await mountIncoming();
    await flush();
    expect(filterButton('conflicts').getAttribute('aria-pressed')).toBe('true');
    expect(filterButton('all').getAttribute('aria-pressed')).toBe('false');
    expect(incomingGroup()).toBeNull();
    expect(history.spies.readHeadProject).toHaveBeenCalledTimes(1);
  });

  it('All adds "Coming in directly (N)" with New rows, above nothing the conflicts lose', async () => {
    await mountIncoming();
    fireEvent.click(filterButton('all'));
    await flush();
    const group = incomingGroup();
    expect(group?.textContent).toContain('Coming in directly');
    const rows = incomingRows();
    expect(rows.length).toBeGreaterThan(0);
    expect(group?.querySelector('.changes-row-count')?.textContent).toBe(
      String(rows.length),
    );
    const m9 = rows.find((r) => r.textContent?.includes('Brought by theirs'));
    expect(m9?.querySelector('[data-badge="new"]')?.textContent).toBe('New');
    expect(m9?.querySelector('.row-chevron')).not.toBeNull();
    // The conflicts stay, with their state badges; the incoming rows have none.
    expect(document.querySelector('[data-changes-conflicts]')).not.toBeNull();
    expect(m9?.querySelector('[data-merge-side]')).toBeNull();
    expect(m9?.querySelector('.changes-row-place')?.textContent).toMatch(/^Page 1 › /);
    // Each change once, with its place, and no page tree on All either.
    expect(document.querySelector('[data-changes-page]')).toBeNull();
    for (const row of changeRows()) {
      expect(row.querySelectorAll('.changes-row-place')).toHaveLength(1);
    }
    expect(changeRows()).toHaveLength(2);
    // The conflicting renames never come in twice.
    expect(rows.some((r) => r.textContent?.includes('Theirs M1'))).toBe(false);
  });

  it('going back to Only conflicts takes the section away', async () => {
    await mountIncoming();
    fireEvent.click(filterButton('all'));
    await flush();
    expect(incomingGroup()).not.toBeNull();
    fireEvent.click(filterButton('conflicts'));
    expect(incomingGroup()).toBeNull();
  });

  it('a marking row selects the item on the canvas and decides nothing', async () => {
    const { h } = await mountIncoming();
    fireEvent.click(filterButton('all'));
    await flush();
    const m9 = incomingRows().find((r) => r.textContent?.includes('Brought by theirs'));
    fireEvent.click(m9 as HTMLElement);
    expect(h.ui.selection.value).toMatchObject({ kind: 'marking', id: 'M9' });
    expect(m9?.querySelector('[data-decision]')).toBeNull();
    expect(h.review.derived.proposal.value?.decisions).toEqual({});
  });

  it('without History connected All is unavailable and the tooltip says why', async () => {
    await mountIncoming(false);
    expect(filterButton('all').disabled).toBe(true);
    expect(document.querySelector('[data-merge-filter] .tooltip')?.textContent).toContain(
      'Needs the History connected',
    );
    fireEvent.click(filterButton('all'));
    expect(incomingGroup()).toBeNull();
  });

  it('a removed item expands inline with its own name, read from HEAD', async () => {
    const base = sampleProject();
    const ours = renameMarking(renameMarking(base, 'M1', 'Ours M1'), 'M4', 'Ours M4');
    const theirs = removeMarking(
      renameMarking(renameMarking(base, 'M1', 'Theirs M1'), 'M4', 'Theirs M4'),
      'M3',
    );
    const result = mergeProjects(base, ours, theirs);
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    const history = fakeHistory();
    history.spies.readHeadProject.mockResolvedValue(ours);
    mocks.history = history;
    const h = await openReviewHarness({ project: result.project, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    render(
      <EditorContext.Provider value={h.context}>
        <Sync />
        <IncomingReader />
        <ChangesWindow />
      </EditorContext.Provider>,
    );
    fireEvent.click(filterButton('all'));
    await flush();
    const removed = incomingRows().find((r) => r.querySelector('[data-badge="removed"]'));
    expect(removed).toBeDefined();
    fireEvent.click(removed as HTMLElement);
    const title = removed?.querySelector('.change-inline-title')?.textContent ?? '';
    expect(title).toContain('Fechadura');
    expect(title).not.toContain('Unnamed');
  });

  it('pt-BR: the filter and the group in Portuguese', async () => {
    locale.value = 'pt-BR';
    await mountIncoming();
    expect(filterButton('conflicts').textContent).toBe('S\u00F3 conflitos');
    expect(filterButton('all').textContent).toBe('Tudo');
    fireEvent.click(filterButton('all'));
    await flush();
    expect(incomingGroup()?.textContent).toContain('Entram direto');
  });

  // #5295: the group stays while the merged project changes and HEAD is compared again.
  it('a change applied during the merge does not remove the group between two reads', async () => {
    const { h, history } = await mountIncoming();
    fireEvent.click(filterButton('all'));
    await flush();
    const rows = incomingRows().length;
    expect(rows).toBeGreaterThan(0);
    // Whatever reads HEAD again from here on never answers.
    history.spies.readHeadProject.mockReturnValue(new Promise<never>(() => undefined));
    history.spies.readHeadId.mockReturnValue(new Promise<never>(() => undefined));
    const before = h.session.store.committed.peek();
    await act(async () => {
      const all = { level: 'proposal', id: null } as const;
      await h.review.decide(all, 'accepted');
      expect(await h.review.apply()).toMatchObject({ ok: true });
    });
    await flush();
    expect(h.session.store.committed.peek()).not.toBe(before);
    expect(incomingGroup()).not.toBeNull();
    expect(incomingRows()).toHaveLength(rows);
  });

  it('a History view has no filter', async () => {
    await mount(scenario());
    expect(document.querySelector('[data-merge-filter]')).toBeNull();
  });
});

// Stage #5731, decisions 4, 39 to 41: a restore is reviewed here, with the History page tree.
describe('a restore review', () => {
  const RID = 'restore-abc1234';

  async function mountRestore(accept = true) {
    const made = scenario();
    const proposal = { ...made.proposal, id: RID };
    const h = await openReviewHarness({ project: made.base, proposals: [proposal] });
    if (accept) expect(h.review.open(RID).ok).toBe(true);
    render(
      <EditorContext.Provider value={h.context}>
        <Sync />
        <ChangesWindow />
      </EditorContext.Provider>,
    );
    return { ...h, proposal };
  }

  const stateOfRow = (el: Element | null) =>
    el?.querySelector<HTMLElement>('[data-decision]')?.textContent ?? null;
  const layer = (p: { changes: readonly { id: string; entity: string }[] }) =>
    p.changes.find((c) => c.entity === 'layer')?.id ?? '';
  const otherRow = () =>
    document.querySelector<HTMLElement>('[data-changes-page="other"]');

  it('draws the page tree with no filter bar and no merge groups', async () => {
    await mountRestore();
    expect(document.querySelector('[data-merge-filter]')).toBeNull();
    expect(document.querySelector('[data-changes-conflicts]')).toBeNull();
    expect(document.querySelector('[data-changes-incoming]')).toBeNull();
    expect(document.querySelectorAll('[data-changes-page]').length).toBeGreaterThan(1);
  });

  it('badges every row and follows each decision', async () => {
    const h = await mountRestore();
    const id = layer(h.proposal);
    expect(stateOfRow(rowOf(id))).toBe('Undecided');
    expect(stateOfRow(otherRow())).toBe('Undecided');
    await act(async () => {
      await h.review.decide({ level: 'change', id }, 'accepted');
    });
    expect(stateOfRow(rowOf(id))).toBe('Accepted');
    expect(stateOfRow(otherRow())).toBe('Accepted');
    await act(async () => {
      await h.review.decide({ level: 'change', id }, 'rejected');
    });
    expect(stateOfRow(rowOf(id))).toBe('Rejected');
  });

  it('pt-BR: Sem decisão, Aceita, Rejeitada', async () => {
    locale.value = 'pt-BR';
    const h = await mountRestore();
    const id = layer(h.proposal);
    expect(stateOfRow(rowOf(id))).toBe('Sem decisão');
    await act(async () => {
      await h.review.decide({ level: 'change', id }, 'accepted');
    });
    expect(stateOfRow(rowOf(id))).toBe('Aceita');
  });

  it('a row that is not an item expands with Accept and Reject', async () => {
    const h = await mountRestore();
    const id = layer(h.proposal);
    fireEvent.click(rowOf(id));
    const panel = rowOf(id).querySelector('[data-change-inline]') as HTMLElement;
    const control = panel.querySelector('[data-decision-control]') as HTMLElement;
    await act(async () => {
      fireEvent.click(within(control).getByRole('button', { name: /^Accept/ }));
      await new Promise<void>((r) => setTimeout(r, 0));
    });
    // Deciding is not a click on the row: the panel stays open.
    expect(rowOf(id).querySelector('[data-change-inline]')).not.toBeNull();
    expect(h.proposal.id).toBe(RID);
    expect(stateOfRow(rowOf(id))).toBe('Accepted');
  });

  it('Enter on Accept presses it and leaves the panel open', async () => {
    const h = await mountRestore();
    const id = layer(h.proposal);
    fireEvent.click(rowOf(id));
    const accept = within(rowOf(id)).getByRole('button', { name: /^Accept/ });
    // Not prevented by the tree: the browser turns it into the button's click.
    expect(fireEvent.keyDown(accept, { key: 'Enter' })).toBe(true);
    expect(rowOf(id).querySelector('[data-change-inline]')).not.toBeNull();
  });

  it('a page row of its own expands too', async () => {
    const h = await mountRestore();
    const id = h.proposal.changes.find((c) => c.entity === 'page')?.id ?? '';
    fireEvent.click(rowOf(id));
    expect(rowOf(id).querySelector('[data-decision-control]')).not.toBeNull();
  });

  it('an item row selects the item, and does not expand', async () => {
    const h = await mountRestore();
    const id = h.proposal.changes.find((c) => c.entity === 'marking')?.id ?? '';
    fireEvent.click(rowOf(id));
    expect(h.review.selected.value?.level).toBe('item');
    expect(rowOf(id).querySelector('[data-change-inline]')).toBeNull();
  });

  it('lists the accept and reject keys at the foot', async () => {
    await mountRestore();
    const foot = document.querySelector('.review-footer') as HTMLElement;
    const keys = [...foot.querySelectorAll('kbd')].map((k) => k.textContent);
    expect(keys).toContain('A');
    expect(keys).toContain('R');
  });
});
