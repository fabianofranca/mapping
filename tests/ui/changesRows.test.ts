import { beforeEach, describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addLayer,
  changeType,
  createMarking,
  deletePage,
  moveRootsToPage,
  renameMarking,
  renamePage,
  setMarkingRect,
  type Project,
} from '../../src/model';
import { changesByPage } from '../../src/store/changePages';
import type { HistorySource, HistoryTarget } from '../../src/store/historySession';
import { locale } from '../../src/store/settings';
import {
  changesCountText,
  changesRows,
  comparedText,
  CONFLICTS_KEY,
  groupKeys,
  kindCounts,
  kindsText,
  decisionStateOf,
  mergeSideOf,
  visibleKey,
  type ChangesRow,
} from '../../src/ui/history/changesRows';
import { changeSummary, changeTitle } from '../../src/ui/review/changeText';
import { joinParts } from '../../src/ui/review/format';
import { propose } from '../model/proposalFixtures';
import { pagesProject, rectOf } from '../store/pageHarness';

// The rows and the header texts of the Changes window (stage #4338, HC4, decisions 19 and 20).

beforeEach(() => {
  locale.value = 'en-US';
});

function rowsFor(base: Project, after: Project, collapsed: string[] = []) {
  const proposal = propose(base, after);
  const names = { current: base, preview: after, proposal };
  const types = new Map(proposal.changes.map((c) => [c.id, changeType(c)]));
  const pages = changesByPage(base, after, proposal.changes);
  const rows = changesRows({
    names,
    pages,
    proposed: after,
    types,
    collapsed: new Set(collapsed),
  });
  return { rows, proposal, names, pages, types };
}

const kinds = (rows: readonly ChangesRow[]) => rows.map((r) => r.kind);

describe('changesRows', () => {
  it('lists the pages in the proposed order, a page then its containers then its changes', () => {
    const base = pagesProject();
    // M5 is in I3 (page 2); M1 is in I1 (page 1).
    const after = renameMarking(renameMarking(base, 'M5', 'Five'), 'M1', 'One');
    const { rows } = rowsFor(base, after);
    const pages = rows.filter((r) => r.kind === 'page');
    expect(pages.map((r) => (r.kind === 'page' ? r.pageId : null))).toEqual([
      'PG1',
      'PG2',
    ]);
    expect(kinds(rows)).toEqual([
      'page',
      'container',
      'change',
      'page',
      'container',
      'change',
    ]);
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 2, 0, 1, 2]);
  });

  it("puts a page's own changes before its containers and the canvas group last", () => {
    const base = pagesProject();
    // The canvas marking K sits on page 2 with I3 (and its M5); renaming the page too.
    let after = renamePage(base, 'PG2', 'Second');
    after = renameMarking(after, 'M5', 'Five');
    after = renameMarking(after, 'K', 'Kay');
    const { rows } = rowsFor(base, after);
    const page2 = rows.slice(rows.findIndex((r) => r.key === 'page:PG2'));
    expect(kinds(page2)).toEqual([
      'page',
      'change', // the page's own rename
      'container', // I3
      'change',
      'container', // the canvas
      'change',
    ]);
    const containers = page2.filter((r) => r.kind === 'container');
    expect(containers[containers.length - 1]?.name).toBe('Canvas');
    const own = page2[1];
    expect(own?.kind === 'change' && own.pageChange).toBe(true);
    expect(own?.depth).toBe(1);
  });

  it("the page row's count is the length of the page's list in changePages", () => {
    const base = pagesProject();
    const after = renameMarking(renameMarking(base, 'M5', 'Five'), 'K', 'Kay');
    const { rows, pages } = rowsFor(base, after);
    for (const row of rows) {
      if (row.kind !== 'page' || row.pageId === null) continue;
      expect(row.count).toBe(pages.byPage.get(row.pageId)?.length);
    }
    const changeRows = rows.filter((r) => r.kind === 'change');
    expect(changeRows).toHaveLength(2);
  });

  it("a page's count leaves out an id that has no change, so it matches the rows under it", () => {
    const base = pagesProject();
    const after = renameMarking(renameMarking(base, 'M5', 'Five'), 'K', 'Kay');
    const { proposal, names, pages, types } = rowsFor(base, after);
    const kept = proposal.changes.slice(1);
    const rows = changesRows({
      names: { ...names, proposal: { ...proposal, changes: kept } },
      pages,
      proposed: after,
      types,
      collapsed: new Set(),
    });
    const page = rows.filter((r) => r.kind === 'page');
    const under = rows.filter((r) => r.kind === 'change');
    expect(page.reduce((n, r) => n + r.count, 0)).toBe(under.length);
    expect(under).toHaveLength(1);
  });

  it('a move between pages appears under both pages', () => {
    const base = pagesProject();
    const after = moveRootsToPage(base, ['I3'], 'PG3');
    const { rows, proposal } = rowsFor(base, after);
    const move = proposal.changes.find((c) => c.entity === 'image' && c.field === 'page');
    expect(move).toBeDefined();
    const under = rows.filter((r) => r.kind === 'change' && r.changeId === move?.id);
    expect(under.map((r) => (r.kind === 'change' ? r.pageId : null)).sort()).toEqual([
      'PG2',
      'PG3',
    ]);
    // The keys stay unique although the change is listed twice.
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it('tells each change row as `joinParts([changeTitle, changeSummary])`', () => {
    const base = pagesProject();
    const after = renameMarking(base, 'M5', 'Five');
    const { rows, proposal, names } = rowsFor(base, after);
    const row = rows.find((r) => r.kind === 'change');
    const change = proposal.changes[0];
    expect(change).toBeDefined();
    if (!change) return;
    expect(row?.kind === 'change' && row.text).toBe(
      joinParts([changeTitle(names, change), changeSummary(names, change)]),
    );
    expect(row?.kind === 'change' && row.type).toBe('changed');
  });

  it('a marking and its annotation are one row (D21)', () => {
    const base = pagesProject();
    const layerId = base.layers[0]?.id ?? '';
    let after = createMarking(base, {
      id: 'MX',
      containerId: 'I3',
      rect: rectOf(200, 200, 50, 50),
    });
    after = addAnnotation(after, { id: 'AX', markingId: 'MX', layerId, name: 'Note' });
    const { rows, proposal } = rowsFor(base, after);
    const mine = proposal.changes.filter((c) => c.markingId === 'MX');
    expect(mine.length).toBeGreaterThan(1);
    const changeRows = rows.filter((r) => r.kind === 'change');
    expect(changeRows).toHaveLength(1);
    expect(changeRows[0]?.kind === 'change' && changeRows[0].type).toBe('created');
  });

  it('lists a deleted page after the others, tagged, then Other changes last', () => {
    const base = pagesProject();
    const after = deletePage(base, 'PG2', { discard: true });
    const { rows } = rowsFor(base, after);
    const pageRows = rows.filter((r) => r.kind === 'page');
    const deleted = pageRows.find((r) => r.kind === 'page' && r.deleted);
    expect(deleted?.kind === 'page' && deleted.pageId).toBe('PG2');
    const order = pageRows.map((r) => (r.kind === 'page' ? r.pageId : null));
    expect(order.indexOf('PG2')).toBeGreaterThan(order.indexOf('PG1'));
    // Other changes, if the diff has any, is the last group and holds the project's changes.
    const other = pageRows.find((r) => r.kind === 'page' && r.pageId === null);
    if (other) expect(pageRows[pageRows.length - 1]).toBe(other);
    // Every row of a deleted page says so.
    const underDeleted = rows.filter((r) => r.kind === 'change' && r.pageId === 'PG2');
    expect(underDeleted.length).toBeGreaterThan(0);
    expect(underDeleted.every((r) => r.kind === 'change' && r.deleted)).toBe(true);
  });

  it('collapsed groups hide their rows', () => {
    const base = pagesProject();
    const after = renameMarking(renameMarking(base, 'M5', 'Five'), 'M1', 'One');
    const open = rowsFor(base, after);
    expect(open.rows).toHaveLength(6);
    const page = rowsFor(base, after, ['page:PG1']).rows;
    expect(page).toHaveLength(4);
    expect(page[0]?.kind === 'page' && page[0].expanded).toBe(false);
    const container = rowsFor(base, after, [
      open.rows.find((r) => r.kind === 'container')?.key ?? '',
    ]).rows;
    expect(container).toHaveLength(5);
    expect(groupKeys(open.rows)).toHaveLength(4);
  });

  it('has no rows for a diff with no change', () => {
    const base = pagesProject();
    expect(rowsFor(base, base).rows).toEqual([]);
  });
});

describe('the header texts', () => {
  const source = (id: string, tree: string | null = 'T'): HistorySource =>
    ({ id, tree, at: 0 }) as unknown as HistorySource;

  it('a commit reads against its parent', () => {
    const target: HistoryTarget = {
      kind: 'snapshot',
      source: source('a1b2c3d'),
      parent: source('e4f5a6b'),
    };
    expect(comparedText(target)).toBe('a1b2c3d against its parent e4f5a6b');
    const changes: HistoryTarget = {
      kind: 'compare',
      before: source('e4f5a6b'),
      after: source('a1b2c3d'),
      selectFirst: true,
    };
    expect(comparedText(changes)).toBe('a1b2c3d against its parent e4f5a6b');
  });

  it('a root commit, and an empty Before, read against an empty project', () => {
    expect(
      comparedText({ kind: 'snapshot', source: source('a1b2c3d'), parent: 'empty' }),
    ).toBe('a1b2c3d against an empty project');
    expect(
      comparedText({ kind: 'compare', before: 'empty', after: source('a1b2c3d') }),
    ).toBe('a1b2c3d against an empty project');
  });

  it('a pair reads a → b', () => {
    expect(
      comparedText({
        kind: 'compare',
        before: source('1111111'),
        after: source('2222222'),
      }),
    ).toBe('1111111 → 2222222');
  });

  it('Uncommitted changes read against the head', () => {
    expect(
      comparedText({
        kind: 'compare',
        before: source('1111111'),
        after: source('working', null),
      }),
    ).toBe('Uncommitted changes against 1111111');
  });

  it('a commit with no parent to read has nothing to compare', () => {
    expect(comparedText({ kind: 'snapshot', source: source('a1b2c3d') })).toBeNull();
  });

  it('counts the total and the kinds', () => {
    expect(changesCountText(1)).toBe('1 change');
    expect(changesCountText(3)).toBe('3 changes');
    const entry = (key: string, kind: 'new' | 'removed' | 'changed') => ({
      key,
      kind,
      entity: 'layer' as const,
      entityId: key,
      markingId: null,
      imageId: null,
      changeIds: [key],
    });
    const counts = kindCounts([
      entry('a', 'new'),
      entry('b', 'new'),
      entry('c', 'removed'),
    ]);
    expect(kindsText(counts)).toBe('2 created, 1 removed');
  });
});

describe('visibleKey', () => {
  it('keeps a drawn row, and stands on the closed group that hides the cursor', () => {
    const base = pagesProject();
    const after = renameMarking(base, 'M1', 'One');
    const { rows: all } = rowsFor(base, after);
    const change = all.find((r) => r.kind === 'change');
    const container = all.find((r) => r.kind === 'container');
    const page = all.find((r) => r.kind === 'page');
    if (!change || !container || !page) throw new Error('missing rows');
    expect(visibleKey(all, all, change.key)).toBe(change.key);
    expect(visibleKey(all, all, null)).toBeNull();
    const closedContainer = rowsFor(base, after, [container.key]).rows;
    expect(visibleKey(all, closedContainer, change.key)).toBe(container.key);
    const closedPage = rowsFor(base, after, [page.key]).rows;
    expect(visibleKey(all, closedPage, change.key)).toBe(page.key);
    expect(visibleKey(all, closedPage, 'gone')).toBeNull();
  });
});

// Stage #5229, RV6 (D13, D15, D37): the state of a row of a merge review.
describe('mergeSideOf', () => {
  const conflictIds = new Set(['c1', 'c2']);
  const at = '2026-12-01T00:00:00.000Z';
  const decisions = (d: Record<string, 'accepted' | 'rejected'>) =>
    Object.fromEntries(Object.entries(d).map(([id, state]) => [id, { state, at }]));
  const side = (ids: string[], d: Record<string, 'accepted' | 'rejected'> = {}) =>
    mergeSideOf(ids, { conflictIds, decisions: decisions(d) });

  it('is null for a row with no conflict', () => {
    expect(side(['x'])).toBeNull();
  });

  it('is none for a conflict without a decision', () => {
    expect(side(['c1'])).toBe('none');
  });

  it('is ours for rejected and theirs for accepted', () => {
    expect(side(['c1'], { c1: 'rejected' })).toBe('ours');
    expect(side(['c1'], { c1: 'accepted' })).toBe('theirs');
  });

  it('is the shared side when every conflict agrees', () => {
    expect(side(['c1', 'c2'], { c1: 'accepted', c2: 'accepted' })).toBe('theirs');
  });

  it('is mixed when the conflicts differ', () => {
    expect(side(['c1', 'c2'], { c1: 'accepted', c2: 'rejected' })).toBe('mixed');
  });

  it('is none when one conflict has no side, even if the others differ', () => {
    expect(side(['c1', 'c2', 'x'], { c1: 'accepted' })).toBe('none');
  });

  it('ignores the changes that are not conflicts', () => {
    expect(side(['c1', 'x'], { c1: 'rejected', x: 'accepted' })).toBe('ours');
  });

  // #5292: an edited conflict is neither Ours nor Theirs.
  it('is edited for an accepted conflict with its own value', () => {
    const edited = { c1: { state: 'accepted' as const, at, value: 'Mine' } };
    expect(mergeSideOf(['c1'], { conflictIds, decisions: edited })).toBe('edited');
  });

  it('is mixed with edited and ours, and none while another conflict has no side', () => {
    const edited = { state: 'accepted' as const, at, value: 'Mine' };
    const ours = { state: 'rejected' as const, at };
    expect(
      mergeSideOf(['c1', 'c2'], { conflictIds, decisions: { c1: edited, c2: ours } }),
    ).toBe('mixed');
    expect(mergeSideOf(['c1', 'c2'], { conflictIds, decisions: { c1: edited } })).toBe(
      'none',
    );
  });
});

// Stage #5731, decisions 42 and 43: a merge has no page tree, and each row says where it is.
describe('changesRows of a merge', () => {
  function mergeRows(
    base: Project,
    after: Project,
    merge: (ids: string[]) => string[] = (ids) => ids,
    collapsed: string[] = [],
  ) {
    const { proposal, names, pages, types } = rowsFor(base, after);
    const ids = proposal.changes.map((c) => c.id);
    const rows = changesRows({
      names,
      pages,
      proposed: after,
      types,
      collapsed: new Set(collapsed),
      merge: { conflictIds: new Set(merge(ids)), decisions: {} },
    });
    return { rows, proposal };
  }

  const changeRowsOf = (rows: readonly ChangesRow[]) =>
    rows.flatMap((r) => (r.kind === 'change' ? [r] : []));
  const places = (rows: readonly ChangesRow[]) => changeRowsOf(rows).map((r) => r.place);

  it('gives only the Conflicts group, every entry once, with its place', () => {
    const base = pagesProject();
    const after = renameMarking(renameMarking(base, 'M5', 'Five'), 'M1', 'One');
    const { rows } = mergeRows(base, after);
    expect(kinds(rows)).toEqual(['conflicts', 'change', 'change']);
    expect(rows[0]).toMatchObject({ depth: 0, side: 'none', count: 2 });
    expect(changeRowsOf(rows).every((r) => r.depth === 1 && r.side === 'none')).toBe(
      true,
    );
    expect(places(rows).sort()).toEqual([
      'Page 1 › images/lateral.jpg',
      'Page 2 › images/back.jpg',
    ]);
  });

  it('keeps an entry that no longer conflicts, without a side', () => {
    const base = pagesProject();
    const after = renameMarking(renameMarking(base, 'M5', 'Five'), 'M1', 'One');
    const { rows } = mergeRows(base, after, (ids) => ids.slice(0, 1));
    const list = changeRowsOf(rows);
    expect(list).toHaveLength(2);
    expect(list.filter((r) => r.side === undefined)).toHaveLength(1);
  });

  it("says the page alone for a page's own change and a canvas marking, Project with no page", () => {
    const base = pagesProject();
    let after = renamePage(base, 'PG3', 'Spare');
    after = renameMarking(after, 'K', 'Kay');
    after = addLayer(after, { id: 'LX', name: 'Extra', color: '#FF0000' });
    const { rows } = mergeRows(base, after);
    expect(places(rows).sort()).toEqual(['Page 2', 'Project', 'Spare']);
  });

  it('keeps the old name of a removed page', () => {
    const base = pagesProject();
    const after = deletePage(base, 'PG2', { discard: true });
    const { rows } = mergeRows(base, after);
    expect(places(rows).length).toBeGreaterThan(0);
    expect(places(rows).every((p) => p?.startsWith('Page 2'))).toBe(true);
  });

  it('gives one row for a move between pages, placed where the item ends up', () => {
    const base = pagesProject();
    const after = moveRootsToPage(base, ['I3'], 'PG3');
    const { rows, proposal } = mergeRows(base, after);
    const move = proposal.changes.find((c) => c.entity === 'image' && c.field === 'page');
    const under = changeRowsOf(rows).filter((r) => r.changeId === move?.id);
    expect(under).toHaveLength(1);
    expect(under[0]?.place).toBe('Page 3 › images/back.jpg');
  });

  it('collapses its group and keeps the header', () => {
    const base = pagesProject();
    const after = renameMarking(base, 'M1', 'One');
    const { rows } = mergeRows(base, after, undefined, [CONFLICTS_KEY]);
    expect(kinds(rows)).toEqual(['conflicts']);
  });

  it('keeps the page tree, with no place, without merge states', () => {
    const base = pagesProject();
    const { rows } = rowsFor(base, renameMarking(base, 'M1', 'One'));
    expect(kinds(rows)).toEqual(['page', 'container', 'change']);
    expect(rows.some((r) => 'side' in r || 'place' in r)).toBe(false);
  });
});

// Stage #5229, CL1 (4.4): a renamed item's row names it by the new name.
describe('changesRows › a renamed item', () => {
  it('a row of several changes of one item leads with the new name', () => {
    const base = pagesProject();
    let after = renameMarking(base, 'M1', 'Renamed one');
    const rect = base.markings.find((m) => m.id === 'M1')!.rect;
    after = setMarkingRect(after, 'M1', {
      ...rect,
      x: rect.x + 3,
      width: rect.width + 5,
    });
    const { rows } = rowsFor(base, after);
    const change = rows.find((r) => r.kind === 'change');
    expect(change?.kind === 'change' && change.text).toMatch(/^Renamed one/);
  });
});

// Stage #5731, decision 39: a restore keeps the History page tree, each row with its decision.
describe('changesRows of a restore', () => {
  function restoreRows(
    decide: (ids: string[]) => Record<string, 'accepted' | 'rejected'>,
  ) {
    const base = pagesProject();
    const after = renameMarking(renameMarking(base, 'M5', 'Five'), 'M1', 'One');
    const { proposal, names, pages, types } = rowsFor(base, after);
    const decided = decide(proposal.changes.map((c) => c.id));
    const restore = Object.fromEntries(
      Object.entries(decided).map(([id, state]) => [id, { state, at: '' }]),
    );
    return changesRows({
      names,
      pages,
      proposed: after,
      types,
      collapsed: new Set(),
      restore,
    });
  }
  const states = (rows: readonly ChangesRow[]) => rows.map((r) => r.state);

  it('is the page tree, every row undecided, with no Conflicts nor Coming in directly', () => {
    const rows = restoreRows(() => ({}));
    expect(kinds(rows)).toEqual([
      'page',
      'container',
      'change',
      'page',
      'container',
      'change',
    ]);
    expect(states(rows).every((s) => s === 'undecided')).toBe(true);
  });

  it('gives each change its decision, up to its container and page', () => {
    const rows = restoreRows(([a, b]) => ({
      [a ?? '']: 'accepted',
      [b ?? '']: 'rejected',
    }));
    const byPage = states(rows);
    expect(new Set(byPage.slice(0, 3)).size).toBe(1);
    expect(new Set(byPage.slice(3)).size).toBe(1);
    expect([byPage[0], byPage[3]].sort()).toEqual(['accepted', 'rejected']);
  });

  it('keeps no state outside a restore', () => {
    const base = pagesProject();
    const { rows } = rowsFor(base, renameMarking(base, 'M1', 'One'));
    expect(states(rows).every((s) => s === undefined)).toBe(true);
  });

  it('is Mixed when the changes under a row differ', () => {
    const accepted = { state: 'accepted' as const, at: '' };
    expect(decisionStateOf(['a', 'b'], { a: accepted })).toBe('mixed');
    expect(decisionStateOf(['a'], { a: accepted })).toBe('accepted');
    expect(decisionStateOf(['a', 'b'], {})).toBe('undecided');
  });
});
