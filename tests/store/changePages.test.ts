import { describe, expect, it } from 'vitest';
import {
  addContainer,
  addLayer,
  createMarking,
  createPage,
  moveRootsToPage,
  removeMarking,
  renameMarking,
  renamePage,
  type Project,
} from '../../src/model';
import { changesByPage } from '../../src/store/changePages';
import { changeOf, propose } from '../model/proposalFixtures';
import { pagesProject, rectOf } from './pageHarness';

// Changes grouped by page for the review's Page menu (stage #4338, HC1, decision 2).

function run(base: Project, after: Project) {
  const proposal = propose(base, after);
  return { proposal, result: changesByPage(base, after, proposal.changes) };
}

describe('changesByPage', () => {
  it("puts a field change of a marking on the marking's page", () => {
    const base = pagesProject();
    const after = renameMarking(base, 'M5', 'Renamed');
    const { proposal, result } = run(base, after);
    const change = changeOf(proposal, 'marking', 'M5', 'name');
    expect(result.byPage.get('PG2')).toEqual([change.id]);
    expect(result.byPage.size).toBe(1);
    expect(result.other).toEqual([]);
  });

  it('puts a created container on its page in `after`', () => {
    const base = pagesProject();
    const after = addContainer(base, {
      id: 'I9',
      file: 'images/x.jpg',
      width: 100,
      height: 100,
      pageId: 'PG3',
    });
    const { proposal, result } = run(base, after);
    const ids = proposal.changes.map((c) => c.id);
    expect(result.byPage.get('PG3')).toEqual(ids);
    expect(result.other).toEqual([]);
  });

  it('puts a removed marking on its page in `current`', () => {
    const base = pagesProject();
    const after = removeMarking(base, 'M5');
    const { proposal, result } = run(base, after);
    const ids = result.byPage.get('PG2') ?? [];
    expect(ids).toContain(changeOf(proposal, 'marking', 'M5').id);
    expect([...result.byPage.keys()]).toEqual(['PG2']);
  });

  it('counts a container moved between pages on both pages, once each', () => {
    const base = pagesProject();
    const after = moveRootsToPage(base, ['I3'], 'PG3');
    const { proposal, result } = run(base, after);
    const move = proposal.changes.find((c) => c.entity === 'image' && c.field === 'page');
    expect(move).toBeDefined();
    expect(result.byPage.get('PG2')).toContain(move?.id);
    expect(result.byPage.get('PG3')).toContain(move?.id);
    expect(result.byPage.get('PG2')?.filter((id) => id === move?.id)).toHaveLength(1);
    expect(result.byPage.get('PG3')?.filter((id) => id === move?.id)).toHaveLength(1);
  });

  it('puts a created, renamed or removed page on that page', () => {
    const base = pagesProject();
    const renamed = renamePage(base, 'PG3', 'Spare');
    const a = run(base, renamed);
    expect(a.result.byPage.get('PG3')).toEqual([
      changeOf(a.proposal, 'page', 'PG3', 'name').id,
    ]);
    const created = createPage(base, { id: 'PG9', name: 'Fresh' });
    const b = run(base, created);
    expect(b.result.byPage.get('PG9')).toHaveLength(1);
    expect(b.result.other).toEqual([]);
  });

  it('sends layer changes to `other`', () => {
    const base = pagesProject();
    const after = addLayer(base, { id: 'LX', name: 'Extra', color: '#FF0000' });
    const { proposal, result } = run(base, after);
    expect(result.byPage.size).toBe(0);
    expect(result.other).toEqual(proposal.changes.map((c) => c.id));
  });

  it('keeps proposal order inside each list', () => {
    const base = pagesProject();
    let after = renameMarking(base, 'M5', 'A');
    after = createMarking(after, {
      id: 'MZ',
      containerId: 'I3',
      rect: rectOf(200, 200, 50, 50),
    });
    after = renameMarking(after, 'K', 'B');
    const { proposal, result } = run(base, after);
    const order = proposal.changes.map((c) => c.id);
    const list = result.byPage.get('PG2') ?? [];
    expect(list.length).toBeGreaterThan(2);
    expect(list).toEqual(order.filter((id) => list.includes(id)));
  });

  it('falls back to `current` when `after` is null', () => {
    const base = pagesProject();
    const after = renameMarking(base, 'M5', 'Renamed');
    const proposal = propose(base, after);
    const result = changesByPage(base, null, proposal.changes);
    expect(result.byPage.get('PG2')).toHaveLength(1);
  });

  it('uses the carried page when the item is in neither project', () => {
    const base = pagesProject();
    const proposal = propose(base, renameMarking(base, 'M5', 'Renamed'));
    const ghost = proposal.changes.map((c) => ({
      ...c,
      markingId: 'GONE',
      entityId: 'GONE',
      to: { pageId: 'PG3' },
    }));
    const result = changesByPage(base, null, ghost);
    expect(result.byPage.get('PG3')).toEqual(ghost.map((c) => c.id));
    const orphan = changesByPage(
      base,
      null,
      proposal.changes.map((c) => ({ ...c, markingId: 'GONE', entityId: 'GONE' })),
    );
    expect(orphan.byPage.size).toBe(0);
    expect(orphan.other).toHaveLength(proposal.changes.length);
  });
});
