import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inflateSync } from 'node:zlib';
import {
  addPerspective,
  buildPerspective,
  createMarking,
  createPage,
  removeMarking,
  renameMarking,
  serialize,
  type Project,
  type Rect,
} from '../../src/model';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import { HistoryReadOnlyError } from '../../src/storage/git/snapshotStorage';
import {
  historyProposalId,
  openHistorySession,
  type HistorySource,
  type OpenHistoryResult,
} from '../../src/store/historySession';
import { createReviewState } from '../../src/store/review';
import { selectFirstChangedItem } from '../../src/store/historyFirstItem';
import { sampleProject } from '../model/fixtures';
import { GitFixture } from '../support/gitFixture';
import { openHarness } from './proposalHarness';

// The snapshot session of the History view (stage #3219, GH3, decisions 6 to 9): read-only, writes
// nothing (not to the storage, not to `localStorage`), and the diff of two commits is a synthetic
// proposal that the review shows at Both and in which nothing can be decided.

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));
beforeEach(() => localStorage.clear());

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 1, 1]);

/** Two pages and a perspective: what the History view must not leave behind in this browser. */
function baseProject(): Project {
  let p: Project = { ...sampleProject(), markings: [], annotations: [], revision: 3 };
  p = createPage(p, { id: 'PG2', name: 'Second' });
  p = createMarking(p, {
    id: 'Hero',
    containerId: 'I1',
    rect: rect(100, 100, 400, 300),
    name: 'Hero',
  });
  p = createMarking(p, {
    id: 'Keep',
    containerId: 'I2',
    rect: rect(10, 10, 50, 50),
    name: 'Keep',
  });
  return addPerspective(
    p,
    buildPerspective(p, { id: 'V1', name: 'Mobile', startFrom: 'empty' }),
  );
}

/** `Hero` replaced by `Promo` (inside its area), `Keep` renamed. */
function nextProject(base: Project): Project {
  let p = renameMarking(base, 'Keep', 'Kept');
  p = removeMarking(p, 'Hero');
  p = createMarking(p, {
    id: 'Promo',
    containerId: 'I1',
    rect: rect(150, 150, 100, 80),
    name: 'Promo',
  });
  return { ...p, revision: 4 };
}

interface Seed {
  readonly fixture: GitFixture;
  readonly repo: GitRepo;
  readonly base: Project;
  readonly next: Project;
  readonly a: HistorySource;
  readonly b: HistorySource;
}

const sourceOf = (fixture: GitFixture, commit: string): HistorySource => ({
  id: commit.slice(0, 7),
  tree: fixture.git('rev-parse', `${commit}:projeto`).trim(),
  author: 'Ana Souza',
  at: '2026-11-01T10:00:00.000Z',
});

async function seed(): Promise<Seed> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const base = baseProject();
  const next = nextProject(base);
  const c1 = fixture.commit('One', {
    'projeto/mapping.json': serialize(base),
    'projeto/images/lateral.jpg': PNG,
    'projeto/images/frente.jpg': PNG,
  });
  const c2 = fixture.commit('Two', {
    'projeto/mapping.json': serialize(next),
    'projeto/images/novo.png': PNG,
  });
  const opened = await openGitRepo(await fixture.toMemory(), { inflate });
  if (opened.status !== 'ok') throw new Error('not ok');
  return {
    fixture,
    repo: opened.repo,
    base,
    next,
    a: sourceOf(fixture, c1),
    b: sourceOf(fixture, c2),
  };
}

async function openSnapshot(s: Seed, source: HistorySource) {
  const result = await openHistorySession(
    { repo: s.repo, folderName: 'projeto' },
    { kind: 'snapshot', source },
  );
  if (!result.ok) throw new Error(result.reason);
  return result;
}

async function openCompare(s: Seed) {
  const result = await openHistorySession(
    { repo: s.repo, folderName: 'projeto' },
    { kind: 'compare', before: s.a, after: s.b },
  );
  if (!result.ok) throw new Error(result.reason);
  return result;
}

const proposalOf = (result: Extract<OpenHistoryResult, { ok: true }>) => {
  if (result.proposalId === null) throw new Error('no proposal');
  return result.proposalId;
};

const dump = (): Record<string, string | null> =>
  Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, i) => {
      const key = localStorage.key(i) as string;
      return [key, localStorage.getItem(key)];
    }),
  );

describe('a snapshot session writes nothing', () => {
  it('opens one commit read-only, with its own project and no proposals', async () => {
    const s = await seed();
    const { session, proposalId } = await openSnapshot(s, s.a);
    expect(session.store.readOnly.value).toBe(true);
    expect(session.store.project.value?.markings.map((m) => m.id).sort()).toEqual([
      'Hero',
      'Keep',
    ]);
    expect(proposalId).toBeNull();
    expect(session.proposals.list.value).toEqual([]);
    expect(session.storage.copyId).toBe(`history:${s.a.id}`);
    await session.close();
  });

  it('never calls a write method of the storage, whatever the person does', async () => {
    const s = await seed();
    const { session, storage } = await openSnapshot(s, s.a);
    const writes = [
      'saveMapping',
      'writeImage',
      'removeImage',
      'writeSpec',
      'removeSpec',
      'writeSpecFile',
      'removeSpecFile',
      'removeSpecDir',
      'writeProposal',
      'removeProposal',
      'writeThread',
      'removeThread',
      'writeBackup',
    ] as const;
    const spies = writes.map((name) => vi.spyOn(storage, name));
    // Every attempt to edit is refused, and the pages and perspectives can be navigated.
    expect(session.page.open('PG2')).toBe(true);
    expect(session.perspective.open('V1')).toBe(true);
    const renamed = session.actions.renameMarking('Hero', 'Changed');
    expect(renamed.ok).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    await expect(storage.saveMapping('x')).rejects.toBeInstanceOf(HistoryReadOnlyError);
    await session.close();
  });

  it('writes nothing to localStorage: not the perspective, the page or the review resume', async () => {
    const s = await seed();
    const before = dump();
    const compare = await openCompare(s);
    const { session } = compare;
    expect(session.page.open('PG2')).toBe(true);
    expect(session.perspective.open('V1')).toBe(true);
    const review = createReviewState(session);
    expect(review.open(proposalOf(compare)).ok).toBe(true);
    review.select({ level: 'proposal', id: null });
    review.setView('before');
    review.close();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(dump()).toEqual(before);
    await session.close();
  });

  it('does not read the open project memory either: it starts at Main and the first page', async () => {
    const s = await seed();
    localStorage.setItem(
      'mapping.openPerspective',
      JSON.stringify({
        v: 1,
        open: { [s.base.project.id]: { id: 'V1', name: 'Mobile' } },
      }),
    );
    localStorage.setItem(
      'mapping.openPage',
      JSON.stringify({
        v: 1,
        open: { [s.base.project.id]: { id: 'PG2', name: 'Second' } },
      }),
    );
    const before = dump();
    const { session } = await openSnapshot(s, s.a);
    expect(session.perspective.openId()).toBeNull();
    expect(session.page.openId()).toBe('PG1');
    expect(dump()).toEqual(before);
    await session.close();
  });

  it('has no "Only me" perspectives', async () => {
    const s = await seed();
    const { session } = await openSnapshot(s, s.a);
    expect(session.perspective.localAvailable).toBe(false);
    await session.close();
  });
});

describe('the open project is untouched by the History view', () => {
  it('keeps its perspective, page and review resume, and keeps saving meanwhile', async () => {
    const s = await seed();
    const harness = await openHarness({ project: s.base, copyId: 'open-copy' });
    const { session: open } = harness;
    expect(open.page.open('PG2')).toBe(true);
    expect(open.perspective.open('V1')).toBe(true);
    localStorage.setItem('mapping.reviewResume', '{"sentinel":1}');
    const before = dump();

    const compare = await openCompare(s);
    const history = compare.session;
    history.page.open('PG2');
    history.perspective.open('V1');
    const review = createReviewState(history);
    review.open(proposalOf(compare));
    review.select({ level: 'proposal', id: null });
    review.close();

    // The open project saves while the History view is open.
    const saved = open.actions.renameMarking('Keep', 'Autosaved');
    expect(saved.ok).toBe(true);
    await open.flush();
    const disk = JSON.parse((await harness.root.read('mapping.json')) ?? '{}') as {
      revision: number;
      markings: { id: string; name: string }[];
    };
    expect(disk.revision).toBe(4);
    expect(disk.markings.find((m) => m.id === 'Keep')?.name).toBe('Autosaved');

    expect(open.page.openId()).toBe('PG2');
    expect(open.perspective.openId()).toBe('V1');
    expect(localStorage.getItem('mapping.reviewResume')).toBe('{"sentinel":1}');
    expect(dump()).toEqual(before);
    await history.close();
    await open.close();
  });
});

describe('the review of a pair', () => {
  it('opens a synthetic proposal at Both, with the origin and the author of B', async () => {
    const s = await seed();
    const compare = await openCompare(s);
    const id = proposalOf(compare);
    expect(id).toBe(`history-${s.a.id}-${s.b.id}`);
    const proposal = compare.session.proposals.get(id);
    expect(proposal?.origin).toBe('git');
    expect(proposal?.author).toBe('Ana Souza');
    expect(proposal?.status).toBe('open');
    expect(proposal?.title).toContain(s.a.id);
    expect(proposal?.title).toContain(s.b.id);
    expect(proposal?.decisions).toEqual({});
    expect(compare.session.storage.copyId).toBe(`history:${s.a.id}:${s.b.id}`);
    const review = createReviewState(compare.session);
    expect(review.open(id).ok).toBe(true);
    expect(review.view.value).toBe('both');
    expect(review.selected.value).toEqual({ level: 'proposal', id: null });
    await compare.session.close();
  });

  it('selects the first changed item of the comparison, on request (Changes in this commit)', async () => {
    const s = await seed();
    const compare = await openCompare(s);
    const review = createReviewState(compare.session);
    review.open(proposalOf(compare));
    expect(review.selected.value).toEqual({ level: 'proposal', id: null });
    expect(selectFirstChangedItem(review)).toBe(true);
    const target = review.selected.value;
    expect(target?.level).toBe('item');
    expect(review.derived.tree.peek()?.nodes.has(`item:${target?.id}`)).toBe(true);
    await compare.session.close();
  });

  it('shows A in Before and B in Both and After, through reviewSide', async () => {
    const s = await seed();
    const compare = await openCompare(s);
    const review = createReviewState(compare.session);
    review.open(proposalOf(compare));
    const names = () =>
      (review.derived.shownProject.value?.markings ?? []).map((m) => m.name).sort();
    review.setView('before');
    expect(names()).toEqual(['Hero', 'Keep']);
    review.setView('both');
    expect(names()).toEqual(['Kept', 'Promo']);
    review.setView('after');
    expect(names()).toEqual(['Kept', 'Promo']);
    await compare.session.close();
  });

  it('lists the replacement pair from geometry, as for any proposal', async () => {
    const s = await seed();
    const compare = await openCompare(s);
    const review = createReviewState(compare.session);
    review.open(proposalOf(compare));
    expect(
      review.derived.replacements.value.pairs.map((x) => [x.removed, x.created]),
    ).toEqual([['Hero', 'Promo']]);
    await compare.session.close();
  });

  it('serves B’s new image from the synthetic proposal folder', async () => {
    const s = await seed();
    const compare = await openCompare(s);
    const id = proposalOf(compare);
    const blob = await compare.session.storage.readImage(
      `proposals/${id}/images/novo.png`,
    );
    expect(blob).not.toBeNull();
    await compare.session.close();
  });

  it('is not decidable: decisions, notes, apply and conclude say read-only', async () => {
    const s = await seed();
    const compare = await openCompare(s);
    const review = createReviewState(compare.session);
    review.open(proposalOf(compare));
    expect(review.decidable.value).toBe(false);
    const change = review.derived.proposal.value?.changes[0];
    if (!change) throw new Error('no change');
    const target = { level: 'change', id: change.id } as const;
    expect(await review.decide(target, 'accepted')).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await review.decideMany([target], 'rejected')).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await review.decideVisible('accepted')).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await review.addNote(target, 'a note')).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await review.apply()).toEqual({ ok: false, error: 'read-only' });
    expect(await review.conclude()).toEqual({ ok: false, error: 'read-only' });
    expect(review.derived.proposal.value?.decisions).toEqual({});
    expect(review.derived.proposal.value?.notes).toEqual([]);
    await compare.session.close();
  });

  it('turns the quick review off', async () => {
    const s = await seed();
    const compare = await openCompare(s);
    expect(compare.session.store.readOnly.value).toBe(true);
    await compare.session.close();
  });
});

describe('what cannot be opened', () => {
  it('reports an unreadable project at that commit instead of throwing', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const c1 = fixture.commit('Broken', { 'projeto/mapping.json': '{ not json' });
    const opened = await openGitRepo(await fixture.toMemory(), { inflate });
    if (opened.status !== 'ok') throw new Error('not ok');
    const result = await openHistorySession(
      { repo: opened.repo, folderName: 'projeto' },
      { kind: 'snapshot', source: sourceOf(fixture, c1) },
    );
    expect(result.ok).toBe(false);
  });

  it('compares a root commit against an empty project', async () => {
    const s = await seed();
    const result = await openHistorySession(
      { repo: s.repo, folderName: 'projeto' },
      { kind: 'compare', before: 'empty', after: s.a },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const proposal = result.session.proposals.get(proposalOf(result));
    const created = proposal?.changes.filter(
      (c) => c.entity === 'marking' && c.kind === 'create',
    );
    expect(created?.map((c) => c.entityId).sort()).toEqual(['Hero', 'Keep']);
    await result.session.close();
  });
});

describe('a commit view: one commit opens as its diff against its parent (HC2, decisions 8 and 9)', () => {
  async function openCommit(
    s: Seed,
    source: HistorySource,
    parent: HistorySource | 'empty',
  ) {
    const result = await openHistorySession(
      { repo: s.repo, folderName: 'projeto' },
      { kind: 'snapshot', source, parent },
    );
    if (!result.ok) throw new Error(result.reason);
    return result;
  }

  it('opens the parent project with the synthetic proposal of the commit, and returns its id', async () => {
    const s = await seed();
    const result = await openCommit(s, s.b, s.a);
    const id = historyProposalId(s.a.id, s.b.id);
    expect(result.proposalId).toBe(id);
    const { session } = result;
    expect(session.store.readOnly.value).toBe(true);
    // The session holds the parent's project; the proposal's preview is the commit's.
    expect(session.store.project.value?.markings.map((m) => m.id).sort()).toEqual([
      'Hero',
      'Keep',
    ]);
    const proposal = session.proposals.get(id);
    expect(proposal?.origin).toBe('git');
    expect(proposal?.author).toBe(s.b.author);
    const review = createReviewState(session);
    expect(review.open(id).ok).toBe(true);
    expect(
      review.derived.proposedProject.value?.markings.map((m) => m.id).sort(),
    ).toEqual(['Keep', 'Promo']);
    expect(review.decidable.value).toBe(false);
    review.dispose();
    await session.close();
  });

  it('gives the same proposal as Changes in this commit', async () => {
    const s = await seed();
    const commit = await openCommit(s, s.b, s.a);
    const compare = await openCompare(s);
    const a = commit.session.proposals.get(proposalOf(commit));
    const b = compare.session.proposals.get(proposalOf(compare));
    expect(commit.proposalId).toBe(compare.proposalId);
    expect(a?.changes.map((c) => `${c.entity}/${c.entityId}/${c.kind}`)).toEqual(
      b?.changes.map((c) => `${c.entity}/${c.entityId}/${c.kind}`),
    );
    await commit.session.close();
    await compare.session.close();
  });

  it('compares a root commit against an empty project', async () => {
    const s = await seed();
    const result = await openCommit(s, s.a, 'empty');
    expect(result.proposalId).toBe(historyProposalId('empty', s.a.id));
    const proposal = result.session.proposals.get(proposalOf(result));
    const created = proposal?.changes.filter(
      (c) => c.entity === 'marking' && c.kind === 'create',
    );
    expect(created?.map((c) => c.entityId).sort()).toEqual(['Hero', 'Keep']);
    await result.session.close();
  });

  /** A tree with no `mapping.json`: the images folder of the first commit. */
  const noProject = (s: Seed): string =>
    s.fixture.git('rev-parse', `${s.a.id}:projeto/images`).trim();

  it('an unreadable parent falls back to the plain snapshot, with no proposal', async () => {
    const s = await seed();
    const result = await openCommit(s, s.b, { ...s.a, tree: noProject(s) });
    expect(result.proposalId).toBeNull();
    expect(result.session.proposals.list.value).toEqual([]);
    expect(result.session.store.project.value?.markings.map((m) => m.id).sort()).toEqual([
      'Keep',
      'Promo',
    ]);
    await result.session.close();
  });

  it('an unreadable commit is still unreadable, whatever the parent', async () => {
    const s = await seed();
    const result = await openHistorySession(
      { repo: s.repo, folderName: 'projeto' },
      { kind: 'snapshot', source: { ...s.b, tree: noProject(s) }, parent: s.a },
    );
    expect(result.ok).toBe(false);
  });

  it('writes nothing, like every snapshot session', async () => {
    const s = await seed();
    const before = dump();
    const result = await openCommit(s, s.b, s.a);
    const writeSpy = vi.spyOn(result.storage, 'writeProposal');
    expect(result.session.page.open('PG2')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(writeSpy).not.toHaveBeenCalled();
    await expect(result.storage.saveMapping('x')).rejects.toBeInstanceOf(
      HistoryReadOnlyError,
    );
    expect(dump()).toEqual(before);
    await result.session.close();
  });
});
