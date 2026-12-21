import { webcrypto } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inflateSync } from 'node:zlib';
import { signal, type Signal } from '@preact/signals';
import {
  addAnnotation,
  createMarking,
  removeMarking,
  renameMarking,
  serialize,
  type Project,
  type Rect,
} from '../../src/model';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import type { GitRepoFolders, RepoFolderResult } from '../../src/storage/gitRepoFolders';
import type { SnapshotFiles } from '../../src/storage/git/snapshotStorage';
import {
  createGitHistory,
  historyProposalId,
  type GitHistory,
} from '../../src/store/gitHistory';
import { sampleProject } from '../model/fixtures';
import { GitFixture } from '../support/gitFixture';
import { MemoryDirectory } from '../storage/memoryFs';

// The History state of stage #3219 (GH3, decisions 3, 4, 7, 10 and 11): the rows and their
// summaries, Uncommitted changes, the selection rules and the synthetic proposal's id.

// jsdom has neither `crypto.subtle` nor `CompressionStream`; the writer is the same code as the app's.
beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());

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

function baseProject(): Project {
  let p: Project = { ...sampleProject(), markings: [], annotations: [], revision: 3 };
  p = createMarking(p, {
    id: 'Hero',
    containerId: 'I1',
    rect: rect(100, 100, 400, 300),
    name: 'Hero',
  });
  return createMarking(p, {
    id: 'Keep',
    containerId: 'I2',
    rect: rect(10, 10, 50, 50),
    name: 'Keep',
  });
}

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
  memory: MemoryDirectory;
  readonly base: Project;
  readonly next: Project;
  readonly c1: string;
  readonly c2: string;
  readonly c3: string;
}

async function seed(): Promise<Seed> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const base = baseProject();
  const next = nextProject(base);
  const c1 = fixture.commit('First', { 'projeto/mapping.json': serialize(base) });
  const c2 = fixture.commit('Readme only', { 'README.md': 'readme\n' });
  const c3 = fixture.commit('Rename and replace', {
    'projeto/mapping.json': serialize(next),
  });
  return { fixture, memory: await fixture.toMemory(), base, next, c1, c2, c3 };
}

const NO_FILES: SnapshotFiles = {
  readFile: async () => null,
  listFiles: async () => [],
};

function fakeFolders(
  result: RepoFolderResult,
  write: {
    can?: 'granted' | 'prompt' | 'denied' | 'unavailable';
    allow?: boolean;
  } = {},
): GitRepoFolders {
  return {
    supported: () => true,
    locate: async () => result,
    pick: async () => result,
    request: async () => true,
    canWrite: async () => write.can ?? 'unavailable',
    allowWrite: async () => write.allow ?? false,
  };
}

function connected(
  s: Seed,
  open: Signal<Project | null>,
  extra: { folders?: GitRepoFolders; inflate?: typeof inflate } = {},
): GitHistory {
  return createGitHistory({
    projectId: s.base.project.id,
    projectHandle: {} as DirectoryHandleLike,
    folders:
      extra.folders ?? fakeFolders({ status: 'ok', root: s.memory, path: ['projeto'] }),
    inflate: extra.inflate ?? inflate,
    openProject: open,
    workingFiles: NO_FILES,
    delay: 0,
  });
}

async function ready(s: Seed, open = signal<Project | null>(s.next)) {
  const history = connected(s, open);
  await history.connect();
  await history.idle();
  return { history, open };
}

describe('connecting', () => {
  it('lists the commits that changed the project folder, newest first', async () => {
    const s = await seed();
    const { history } = await ready(s);
    expect(history.connection.value.status).toBe('ready');
    expect(history.rows.value.map((r) => r.hash)).toEqual([s.c3, s.c1]);
    expect(history.done.value).toBe(true);
  });

  it('keeps the reason a repository cannot be read', async () => {
    const s = await seed();
    for (const status of ['no-folder', 'permission', 'no-repo', 'not-inside'] as const) {
      const history = connected(s, signal(s.next), {
        folders: fakeFolders({ status }),
      });
      await history.connect();
      expect(history.connection.value.status).toBe(status);
      expect(history.rows.value).toEqual([]);
    }
  });

  it('asks for the permission again, then connects', async () => {
    const s = await seed();
    const request = vi.fn(async () => true);
    const results: RepoFolderResult[] = [
      { status: 'permission' },
      { status: 'ok', root: s.memory, path: ['projeto'] },
    ];
    const folders: GitRepoFolders = {
      supported: () => true,
      locate: async () => results.shift() ?? { status: 'permission' },
      pick: async () => ({ status: 'permission' }),
      request,
      canWrite: async () => 'unavailable',
      allowWrite: async () => false,
    };
    const history = connected(s, signal(s.next), { folders });
    await history.connect();
    expect(history.connection.value.status).toBe('permission');
    await history.allow();
    expect(request).toHaveBeenCalledOnce();
    expect(history.connection.value.status).toBe('ready');
  });
});

describe('the summaries of the rows (decision 4)', () => {
  it('counts the changes by type against the first parent, in the background', async () => {
    const s = await seed();
    const { history } = await ready(s);
    const at = (hash: string) => history.summaries.value.get(hash);
    expect(at(s.c3)).toMatchObject({ status: 'ready' });
    const replaced = at(s.c3);
    if (replaced?.status !== 'ready') throw new Error('not ready');
    expect(replaced.counts.created).toBeGreaterThanOrEqual(1);
    expect(replaced.counts.removed).toBeGreaterThanOrEqual(1);
    expect(replaced.counts.changed).toBeGreaterThanOrEqual(1);
    // The root commit is compared against an empty project: everything is created.
    const first = at(s.c1);
    if (first?.status !== 'ready') throw new Error('not ready');
    expect(first.counts.created).toBeGreaterThan(0);
    expect(first.counts.removed).toBe(0);
    expect(first.counts.changed).toBe(0);
  });

  it('counts entries: a new marking and its annotation are one created (stage #5229, D21)', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const base = baseProject();
    let next = createMarking(base, {
      id: 'Extra',
      containerId: 'I1',
      rect: rect(300, 300, 40, 40),
      name: 'Extra',
    });
    next = addAnnotation(next, {
      id: 'AnnX',
      markingId: 'Extra',
      layerId: base.layers[0]?.id ?? '',
      name: 'Note',
    });
    fixture.commit('First', { 'projeto/mapping.json': serialize(base) });
    const c2 = fixture.commit('Add', { 'projeto/mapping.json': serialize(next) });
    const s: Seed = {
      fixture,
      memory: await fixture.toMemory(),
      base,
      next,
      c1: '',
      c2,
      c3: c2,
    };
    const { history } = await ready(s, signal<Project | null>(next));
    const summary = history.summaries.value.get(c2);
    if (summary?.status !== 'ready') throw new Error('not ready');
    expect(summary.counts).toMatchObject({ created: 1, changed: 0, removed: 0 });
  });

  it('shows a row as pending until its summary is computed', async () => {
    const s = await seed();
    const history = connected(s, signal(s.next));
    await history.connect();
    // `connect` lists the rows; the summaries come after, one at a time.
    expect(history.summaries.value.get(s.c3)?.status ?? 'pending').toBe('pending');
    await history.idle();
    expect(history.summaries.value.get(s.c3)?.status).toBe('ready');
  });

  it('caches by the pair of mapping.json blobs: the same pair is summarized once', async () => {
    const s = await seed();
    // C4 goes back to C1's content and C5 forward to C3's again: (C3 → C4) is (C3 → C1) and
    // (C4 → C5) is (C1 → C3), the pair of C3 itself, so C5 reuses C3's summary.
    s.fixture.commit('Back', { 'projeto/mapping.json': serialize(s.base) });
    const c5 = s.fixture.commit('Forward again', {
      'projeto/mapping.json': serialize(s.next),
    });
    const memory = await s.fixture.toMemory();
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders({ status: 'ok', root: memory, path: ['projeto'] }),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
    });
    await history.connect();
    await history.idle();
    const again = history.summaries.value.get(c5);
    const first = history.summaries.value.get(s.c3);
    expect(again?.status).toBe('ready');
    // The same object: the second row did not compute it again.
    expect(again).toBe(first);
  });

  it('marks a commit that cannot be read, with the reason, and refuses to select it', async () => {
    const s = await seed();
    s.fixture.commit('Broken', { 'projeto/mapping.json': '{ not json' });
    const memory = await s.fixture.toMemory();
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders({ status: 'ok', root: memory, path: ['projeto'] }),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
    });
    await history.connect();
    await history.idle();
    const broken = history.rows.value[0];
    if (!broken) throw new Error('no rows');
    const summary = history.summaries.value.get(broken.hash);
    expect(summary?.status).toBe('unreadable');
    expect(history.select(broken.hash)).toBe(false);
    expect(history.selection.value).toEqual({ kind: 'none' });
  });
});

describe('reconnecting', () => {
  it('lists the first page again when it reconnects while a page is loading', async () => {
    const s = await seed();
    s.fixture.bulkCommits(60, (i) => ({
      'projeto/mapping.json': serialize({ ...s.next, revision: 10 + i }),
    }));
    const memory = await s.fixture.toMemory();
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders({ status: 'ok', root: memory, path: ['projeto'] }),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
    });
    await history.connect();
    expect(history.done.value).toBe(false);
    const more = history.loadMore();
    await history.connect();
    await more;
    await history.idle();
    expect(history.rows.value.length).toBeGreaterThan(0);
  });

  it('never leaves a readable row marked unreadable by a summary that finished after the reconnect', async () => {
    const s = await seed();
    const history = connected(s, signal(s.next));
    await history.connect();
    await history.connect();
    await history.idle();
    for (const row of history.rows.value) {
      expect(history.summaries.value.get(row.hash)?.status).toBe('ready');
    }
  });
});

describe('Uncommitted changes (decision 11)', () => {
  it('is none, not "everything created", when the project at HEAD cannot be read', async () => {
    const s = await seed();
    s.fixture.commit('Broken', { 'projeto/mapping.json': '{ not json' });
    const memory = await s.fixture.toMemory();
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders({ status: 'ok', root: memory, path: ['projeto'] }),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
    });
    await history.connect();
    await history.idle();
    expect(history.uncommitted.value.status).toBe('none');
  });

  it('is empty while the open project equals HEAD', async () => {
    const s = await seed();
    const { history } = await ready(s, signal<Project | null>(s.next));
    expect(history.uncommitted.value.status).toBe('none');
  });

  it('lists the changes between HEAD and the open project, and follows its revision', async () => {
    const s = await seed();
    const open = signal<Project | null>(s.next);
    const { history } = await ready(s, open);
    open.value = { ...renameMarking(s.next, 'Promo', 'Banner'), revision: 5 };
    await history.idle();
    const state = history.uncommitted.value;
    if (state.status !== 'changes') throw new Error(state.status);
    expect(state.counts.changed).toBe(1);
    expect(state.total).toBe(1);
    // Back to HEAD's content: the row goes away.
    open.value = { ...s.next, revision: 6 };
    await history.idle();
    expect(history.uncommitted.value.status).toBe('none');
  });

  it('ignores the write counters: revision and updatedAt are not changes', async () => {
    const s = await seed();
    const open = signal<Project | null>({
      ...s.next,
      revision: 9,
      project: { ...s.next.project, updatedAt: '2030-01-01T00:00:00.000Z' },
    });
    const { history } = await ready(s, open);
    expect(history.uncommitted.value.status).toBe('none');
  });
});

describe('Uncommitted changes and the files a commit takes (stage #4763, GW3, decision 18)', () => {
  it('counts the changed files on disk next to the model changes', async () => {
    const s = await seed();
    mkdirSync(join(s.fixture.dir, 'projeto/comments'), { recursive: true });
    writeFileSync(join(s.fixture.dir, 'projeto/comments/c1.json'), '{}\n');
    s.memory = await s.fixture.toMemory();
    const { history } = await ready(s, signal<Project | null>(s.next));
    const state = history.uncommitted.value;
    if (state.status !== 'changes') throw new Error(state.status);
    expect(state.total).toBe(0);
    expect(state.files).toBe(1);
  });

  it('shows the row for a file staged outside the project, with no model change', async () => {
    const s = await seed();
    writeFileSync(join(s.fixture.dir, 'README.md'), 'edited\n');
    s.fixture.git('add', 'README.md');
    s.memory = await s.fixture.toMemory();
    const { history } = await ready(s, signal<Project | null>(s.next));
    const state = history.uncommitted.value;
    if (state.status !== 'changes') throw new Error(state.status);
    expect([state.total, state.files]).toEqual([0, 1]);
  });

  it('has the model changes and no files when the folder equals HEAD', async () => {
    const s = await seed();
    const open = signal<Project | null>({
      ...renameMarking(s.next, 'Promo', 'Banner'),
      revision: 5,
    });
    const { history } = await ready(s, open);
    const state = history.uncommitted.value;
    if (state.status !== 'changes') throw new Error(state.status);
    expect([state.total, state.files]).toEqual([1, 0]);
  });
});

describe('Uncommitted changes review fixes (PR #4900, P4 and P5)', () => {
  it('P4: the row with changes only in files outside the project cannot be selected', async () => {
    const s = await seed();
    writeFileSync(join(s.fixture.dir, 'README.md'), 'edited\n');
    s.fixture.git('add', 'README.md');
    s.memory = await s.fixture.toMemory();
    const { history } = await ready(s, signal<Project | null>(s.next));
    const state = history.uncommitted.value;
    if (state.status !== 'changes') throw new Error(state.status);
    expect([state.total, state.files]).toEqual([0, 1]);
    expect(history.select('working')).toBe(false);
    expect(history.selection.value.kind).toBe('none');
  });

  it('P5: a first commit that has no project folder lists everything as new', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const base = baseProject();
    fixture.commit('Readme only', { 'README.md': 'readme\n' });
    mkdirSync(join(fixture.dir, 'projeto'), { recursive: true });
    writeFileSync(join(fixture.dir, 'projeto/mapping.json'), serialize(base) + '\n');
    const s: Seed = {
      fixture,
      memory: await fixture.toMemory(),
      base,
      next: base,
      c1: '',
      c2: '',
      c3: '',
    };
    const { history } = await ready(s, signal<Project | null>(base));
    const state = history.uncommitted.value;
    if (state.status !== 'changes') throw new Error(state.status);
    expect(state.total).toBeGreaterThan(0);
  });

  it('P5: an unborn branch with project files lists them as uncommitted', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const base = baseProject();
    mkdirSync(join(fixture.dir, 'projeto'), { recursive: true });
    writeFileSync(join(fixture.dir, 'projeto/mapping.json'), serialize(base) + '\n');
    const s: Seed = {
      fixture,
      memory: await fixture.toMemory(),
      base,
      next: base,
      c1: '',
      c2: '',
      c3: '',
    };
    const { history } = await ready(s, signal<Project | null>(base));
    expect(history.connection.value.status).toBe('ready');
    const state = history.uncommitted.value;
    if (state.status !== 'changes') throw new Error(state.status);
    expect(state.total).toBeGreaterThan(0);
  });
});

describe('Commit… (stage #4763, GW3)', () => {
  const AUTHOR = { name: 'Bia Lima', email: 'bia@example.com' };

  async function writable(allow = true) {
    const s = await seed();
    writeFileSync(join(s.fixture.dir, 'projeto/mapping.json'), serialize(s.next) + '\n');
    s.memory = await s.fixture.toMemory();
    const flush = vi.fn(() => Promise.resolve());
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders(
        { status: 'ok', root: s.memory, path: ['projeto'] },
        { can: 'granted', allow },
      ),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
      flush,
    });
    await history.connect();
    await history.idle();
    return { s, history, flush };
  }

  it('plans the files and the author before anything is written', async () => {
    const { history, flush } = await writable();
    const result = await history.commitPlan();
    if (result.status !== 'plan') throw new Error(result.status);
    expect(result.plan.branch).toBe('main');
    expect(result.plan.files.map((f) => f.path)).toEqual(['projeto/mapping.json']);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('commits, then the new commit is on top and the Uncommitted row is gone', async () => {
    const { s, history } = await writable();
    expect(history.uncommitted.value.status).toBe('changes');
    const before = history.rows.value.length;
    const outcome = await history.commit({ message: 'Save the map\n', author: AUTHOR });
    if (outcome.status !== 'committed') throw new Error(outcome.status);
    await history.idle();
    expect(history.rows.value.length).toBe(before + 1);
    expect(history.rows.value[0]?.hash).toBe(outcome.hash);
    expect(history.rows.value[0]?.commit.message).toBe('Save the map\n');
    expect(history.branch.value?.hash).toBe(outcome.hash);
    expect(history.uncommitted.value.status).toBe('none');
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('status', '--porcelain', 'projeto').trim()).toBe('');
  });

  it('does not write when the folder permission is refused', async () => {
    const { s, history } = await writable(false);
    const head = s.fixture.git('rev-parse', 'HEAD');
    const outcome = await history.commit({ message: 'x', author: AUTHOR });
    expect(outcome).toEqual({ status: 'permission' });
    expect(s.fixture.git('rev-parse', 'HEAD')).toBe(head);
  });

  it('leaves the rows alone when the commit is refused', async () => {
    const { history } = await writable();
    const before = history.rows.value.length;
    const outcome = await history.commit({ message: '', author: AUTHOR });
    expect(outcome).toEqual({ status: 'invalid', field: 'message' });
    expect(history.rows.value.length).toBe(before);
  });
});

describe('the selection (decision 10)', () => {
  it('a click shows that commit; a Ctrl/⌘+click on a second row compares the two', async () => {
    const s = await seed();
    const { history } = await ready(s);
    history.select(s.c3);
    expect(history.target.value).toMatchObject({
      kind: 'snapshot',
      source: { id: s.c3.slice(0, 7) },
    });
    history.select(s.c1, true);
    // The older of the two (the lower row) is Before.
    expect(history.target.value).toMatchObject({
      kind: 'compare',
      before: { id: s.c1.slice(0, 7) },
      after: { id: s.c3.slice(0, 7) },
    });
    expect(history.selection.value).toEqual({ kind: 'rows', keys: [s.c3, s.c1] });
  });

  it('a commit row carries its parent, and a root commit the empty project (HC2, decision 8)', async () => {
    const s = await seed();
    const { history } = await ready(s);
    history.select(s.c3);
    expect(history.target.value).toMatchObject({
      kind: 'snapshot',
      source: { id: s.c3.slice(0, 7) },
      parent: { id: s.c2.slice(0, 7) },
    });
    history.select(s.c1);
    expect(history.target.value).toMatchObject({ kind: 'snapshot', parent: 'empty' });
  });

  it('is Before the lower row whichever was clicked first', async () => {
    const s = await seed();
    const { history } = await ready(s);
    history.select(s.c1);
    history.select(s.c3, true);
    expect(history.selection.value).toEqual({ kind: 'rows', keys: [s.c3, s.c1] });
  });

  it('a third Ctrl/⌘+click replaces the older of the two', async () => {
    const s = await seed();
    s.fixture.commit('Another', {
      'projeto/mapping.json': serialize({ ...s.next, revision: 5 }),
    });
    const memory = await s.fixture.toMemory();
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders({ status: 'ok', root: memory, path: ['projeto'] }),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
    });
    await history.connect();
    await history.idle();
    const [newest, middle, oldest] = history.rows.value.map((r) => r.hash);
    if (!newest || !middle || !oldest) throw new Error('rows');
    history.select(middle);
    history.select(oldest, true);
    expect(history.selection.value).toEqual({ kind: 'rows', keys: [middle, oldest] });
    history.select(newest, true);
    expect(history.selection.value).toEqual({ kind: 'rows', keys: [newest, middle] });
  });

  it('a plain click goes back to one row; Ctrl/⌘+click on a selected row takes it out', async () => {
    const s = await seed();
    const { history } = await ready(s);
    history.select(s.c3);
    history.select(s.c1, true);
    history.select(s.c1, true);
    expect(history.selection.value).toEqual({ kind: 'rows', keys: [s.c3] });
    history.select(s.c1);
    expect(history.selection.value).toEqual({ kind: 'rows', keys: [s.c1] });
  });

  it('Changes in this commit compares the first parent with the commit', async () => {
    const s = await seed();
    const { history } = await ready(s);
    expect(history.selectChanges(s.c3)).toBe(true);
    const target = history.target.value;
    if (target?.kind !== 'compare') throw new Error('not a compare');
    expect(target.after.id).toBe(s.c3.slice(0, 7));
    // Only this entry point opens with its first changed item selected (stage #3219, CL1).
    expect(target.selectFirst).toBe(true);
    // The parent commit (the readme one) has the same project folder as the one before it: C1's.
    expect(target.before).not.toBe('empty');
    if (target.before === 'empty') return;
    expect(target.before.tree).toBe(s.fixture.git('rev-parse', `${s.c1}:projeto`).trim());
  });

  it('a pair or Uncommitted changes does not ask for the first item to be selected', async () => {
    const s = await seed();
    const { history } = await ready(s);
    history.select(s.c3);
    history.select(s.c1, true);
    const pair = history.target.value;
    if (pair?.kind !== 'compare') throw new Error('not a compare');
    expect(pair.selectFirst).toBeUndefined();
  });

  it('Changes in this commit of a root commit compares against an empty project', async () => {
    const s = await seed();
    const { history } = await ready(s);
    history.selectChanges(s.c1);
    expect(history.target.value).toMatchObject({ kind: 'compare', before: 'empty' });
  });

  it('keeps the same time on the working side while rows load, so the view key is stable', async () => {
    const s = await seed();
    s.fixture.bulkCommits(60, (i) => ({
      'projeto/mapping.json': serialize({ ...s.next, revision: 10 + i }),
    }));
    const memory = await s.fixture.toMemory();
    let tick = 0;
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders({ status: 'ok', root: memory, path: ['projeto'] }),
      inflate,
      openProject: signal<Project | null>(renameMarking(s.next, 'Promo', 'Banner')),
      workingFiles: NO_FILES,
      delay: 0,
      now: () => `t${++tick}`,
    });
    await history.connect();
    await history.idle();
    history.select('working');
    const first = history.target.value;
    // Loading more rows rebuilds the target (it reads the rows) without a new click.
    await history.loadMore();
    const second = history.target.value;
    if (first?.kind !== 'compare' || second?.kind !== 'compare')
      throw new Error('not a compare');
    expect(second).not.toBe(first);
    expect(second.after.at).toBe(first.after.at);
  });

  it('Uncommitted changes always compares HEAD with the open project as it is at the click', async () => {
    const s = await seed();
    const open = signal<Project | null>(renameMarking(s.next, 'Promo', 'Banner'));
    const { history } = await ready(s, open);
    history.select('working');
    const clicked = history.target.value;
    if (clicked?.kind !== 'compare') throw new Error('not a compare');
    expect(clicked.after.id).toBe('working');
    expect(clicked.after.project?.markings.find((m) => m.id === 'Promo')?.name).toBe(
      'Banner',
    );
    expect(clicked.before).toMatchObject({ id: s.c3.slice(0, 7) });
    // A later edit of the open project does not move the comparison already chosen.
    open.value = renameMarking(s.next, 'Promo', 'Later');
    const again = history.target.value;
    if (again?.kind !== 'compare') throw new Error('not a compare');
    expect(again.after.project?.markings.find((m) => m.id === 'Promo')?.name).toBe(
      'Banner',
    );
  });

  it('Uncommitted changes is After when it is selected with a commit', async () => {
    const s = await seed();
    const { history } = await ready(
      s,
      signal<Project | null>(renameMarking(s.next, 'Promo', 'B')),
    );
    history.select(s.c1);
    history.select('working', true);
    const target = history.target.value;
    if (target?.kind !== 'compare') throw new Error('not a compare');
    expect(target.after.id).toBe('working');
    expect(target.before).toMatchObject({ id: s.c1.slice(0, 7) });
  });

  it('clears the selection', async () => {
    const s = await seed();
    const { history } = await ready(s);
    history.select(s.c3);
    history.clearSelection();
    expect(history.selection.value).toEqual({ kind: 'none' });
    expect(history.target.value).toBeNull();
  });
});

describe('refresh (stage #3742, decisions 2 and 3)', () => {
  /** The next commit of the project: a rename on top of `s.next`. */
  const renamed = (s: Seed): Project => ({
    ...renameMarking(s.next, 'Promo', 'Promo2'),
    revision: 5,
  });

  const commitRenamed = (s: Seed): string =>
    s.fixture.commit('Rename Promo', { 'projeto/mapping.json': serialize(renamed(s)) });

  it('does nothing while the stamp is unchanged: the same repository, no reload', async () => {
    const s = await seed();
    const { history } = await ready(s);
    const repo = history.repo();
    await history.refresh();
    expect(history.repo()).toBe(repo);
    expect(history.refreshing.value).toBe(false);
  });

  it('a new commit appears on top and Uncommitted changes diffs against it', async () => {
    const s = await seed();
    const open = signal<Project | null>(renamed(s));
    const { history } = await ready(s, open);
    expect(history.uncommitted.value.status).toBe('changes');
    const repo = history.repo();
    const c4 = commitRenamed(s);
    await s.fixture.syncInto(s.memory);
    // The folder the app saved is the committed one: the working copy follows the open project.
    const folder = await s.memory.getDirectoryHandle('projeto');
    const file = await (await folder.getFileHandle('mapping.json')).createWritable();
    await file.write(serialize(renamed(s)));
    await file.close();
    await history.refresh();
    await history.idle();
    expect(history.repo()).not.toBe(repo);
    expect(history.rows.value.map((r) => r.hash)).toEqual([c4, s.c3, s.c1]);
    expect(history.uncommitted.value.status).toBe('none');
    expect(history.connection.value.status).toBe('ready');
  });

  it('a git gc keeps the summaries of the listed rows and reads them as before', async () => {
    const s = await seed();
    const { history } = await ready(s);
    const before = history.summaries.value;
    s.fixture.gc();
    await s.fixture.syncInto(s.memory);
    await history.refresh();
    await history.idle();
    for (const row of history.rows.value) {
      const summary = history.summaries.value.get(row.hash);
      expect(summary?.status).toBe('ready');
      expect(summary).toBe(before.get(row.hash));
    }
    // The new repository reads the packs: a click opens the commit.
    expect(history.select(s.c1)).toBe(true);
  });

  it('turns a row made unreadable by a repack back into a summary', async () => {
    const s = await seed();
    // The blob of the first commit's mapping.json is gone from disk, as a repack leaves a stale reader.
    const blob = s.fixture.git('rev-parse', `${s.c1}:projeto/mapping.json`).trim();
    const objects = (await (
      (await s.memory.getDirectoryHandle('.git')) as MemoryDirectory
    ).getDirectoryHandle('objects')) as MemoryDirectory;
    const fan = (await objects.getDirectoryHandle(blob.slice(0, 2))) as MemoryDirectory;
    fan.files.delete(blob.slice(2));
    const { history } = await ready(s);
    expect(history.summaries.value.get(s.c1)?.status).toBe('unreadable');
    s.fixture.gc();
    await s.fixture.syncInto(s.memory);
    await history.refresh();
    await history.idle();
    expect(history.summaries.value.get(s.c1)?.status).toBe('ready');
    expect(history.summaries.value.get(s.c3)?.status).toBe('ready');
  });

  it('keeps the selected keys that are still listed and drops the ones that are gone', async () => {
    const s = await seed();
    const { history } = await ready(s);
    history.select(s.c3);
    history.select(s.c1, true);
    const c4 = commitRenamed(s);
    await s.fixture.syncInto(s.memory);
    await history.refresh();
    expect(history.rows.value[0]?.hash).toBe(c4);
    expect(history.selection.value).toEqual({ kind: 'rows', keys: [s.c3, s.c1] });
    // The branch goes back: c4 and c3 are no longer listed.
    history.select(c4);
    s.fixture.git('reset', '-q', '--hard', s.c1);
    await s.fixture.syncInto(s.memory);
    await history.refresh();
    expect(history.rows.value.map((r) => r.hash)).toEqual([s.c1]);
    expect(history.selection.value).toEqual({ kind: 'none' });
  });

  it('keeps Uncommitted changes selected while HEAD stays, and drops it when HEAD moves', async () => {
    const s = await seed();
    const open = signal<Project | null>(renamed(s));
    const { history } = await ready(s, open);
    expect(history.select('working')).toBe(true);
    await history.refresh({ force: true });
    expect(history.selection.value).toEqual({ kind: 'rows', keys: ['working'] });
    commitRenamed(s);
    await s.fixture.syncInto(s.memory);
    await history.refresh();
    expect(history.selection.value).toEqual({ kind: 'none' });
    expect(history.target.value).toBeNull();
  });

  it('with force reloads even when the stamp is equal', async () => {
    const s = await seed();
    const { history } = await ready(s);
    const repo = history.repo();
    await history.refresh({ force: true });
    expect(history.repo()).not.toBe(repo);
    expect(history.rows.value.map((r) => r.hash)).toEqual([s.c3, s.c1]);
  });

  it('two calls share one reload and refreshing is true while it runs', async () => {
    const s = await seed();
    const { history } = await ready(s);
    const first = history.refresh({ force: true });
    const second = history.refresh({ force: true });
    expect(second).toBe(first);
    expect(history.refreshing.value).toBe(true);
    await first;
    expect(history.refreshing.value).toBe(false);
  });

  it('a failed reload ends in error with the selection cleared', async () => {
    const s = await seed();
    let broken = false;
    const folders: GitRepoFolders = {
      supported: () => true,
      locate: async () => {
        if (broken) throw new Error('boom');
        return { status: 'ok', root: s.memory, path: ['projeto'] };
      },
      pick: async () => ({ status: 'cancelled' }) as never,
      request: async () => true,
      canWrite: async () => 'unavailable',
      allowWrite: async () => false,
    };
    const history = connected(s, signal(s.next), { folders });
    await history.connect();
    await history.idle();
    history.select(s.c3);
    broken = true;
    await history.refresh({ force: true });
    expect(history.connection.value.status).toBe('error');
    expect(history.selection.value).toEqual({ kind: 'none' });
    expect(history.refreshing.value).toBe(false);
    // Try again: the same call reconnects once the repository reads again.
    broken = false;
    await history.refresh({ force: true });
    expect(history.connection.value.status).toBe('ready');
    expect(history.rows.value.length).toBe(2);
  });

  it('a refresh outside the ready state connects, and one while connecting is that attach', async () => {
    const s = await seed();
    const history = connected(s, signal(s.next));
    await history.refresh();
    expect(history.connection.value.status).toBe('ready');
    const other = connected(s, signal(s.next));
    const attach = other.connect();
    await other.refresh();
    await attach;
    expect(other.connection.value.status).toBe('ready');
  });

  it('dispose() during a reload leaves nothing behind', async () => {
    const s = await seed();
    const { history } = await ready(s);
    const pending = history.refresh({ force: true });
    history.dispose();
    await pending;
    expect(history.repo()).toBeNull();
    expect(history.rows.value).toEqual([]);
    expect(history.connection.value.status).toBe('idle');
    expect(history.refreshing.value).toBe(false);
  });
});

describe('the synthetic proposal', () => {
  it('has the id history-<a7>-<b7>, and working for the working copy', () => {
    expect(historyProposalId('aaaaaaa1111', 'bbbbbbb2222')).toBe(
      'history-aaaaaaa-bbbbbbb',
    );
    expect(historyProposalId('aaaaaaa1111', 'working')).toBe('history-aaaaaaa-working');
    expect(historyProposalId('empty', 'bbbbbbb2222')).toBe('history-empty-bbbbbbb');
  });
});

describe('branches and writing (stage #4763, GW2)', () => {
  const writable = (s: Seed, allow = true) =>
    fakeFolders(
      { status: 'ok', root: s.memory, path: ['projeto'] },
      { can: 'granted', allow },
    );

  async function open(s: Seed, allow = true) {
    const history = connected(s, signal<Project | null>(s.next), {
      folders: writable(s, allow),
    });
    await history.connect();
    await history.idle();
    return history;
  }

  it('reads the current branch and the branch list after connecting', async () => {
    const s = await seed();
    s.fixture.git('branch', 'other', s.c1);
    const history = await open(s);
    expect(history.branch.value).toEqual({
      ref: 'refs/heads/main',
      name: 'main',
      hash: s.c3,
    });
    expect(history.branches.value.local.map((b) => b.name)).toEqual(['main']);
  });

  it('lists a branch made on disk after a refresh', async () => {
    const s = await seed();
    const history = await open(s);
    s.fixture.git('branch', 'later', s.c1);
    await s.fixture.syncInto(s.memory);
    await history.refresh({ force: true });
    expect(history.branches.value.local.map((b) => b.name)).toEqual(['later', 'main']);
  });

  it('gives null ref and name on a detached HEAD', async () => {
    const s = await seed();
    s.fixture.git('checkout', '-q', '--detach', 'HEAD~1');
    s.memory = await s.fixture.toMemory();
    const history = await open(s);
    expect(history.branch.value).toEqual({ ref: null, name: null, hash: s.c2 });
  });

  it('follows the folder permission: unknown, then granted', async () => {
    const s = await seed();
    const history = connected(s, signal<Project | null>(s.next), {
      folders: writable(s),
    });
    expect(history.writeAccess.value).toBe('unknown');
    expect(history.canWrite.value).toBe(false);
    await history.connect();
    await history.idle();
    expect(history.writeAccess.value).toBe('granted');
    expect(history.canWrite.value).toBe(true);
  });

  it('is not writable when the folder says unavailable or denied; prompt can ask', async () => {
    const s = await seed();
    const result: RepoFolderResult = { status: 'ok', root: s.memory, path: ['projeto'] };
    const expected = [
      ['unavailable', false],
      ['denied', false],
      ['prompt', true],
    ] as const;
    for (const [can, writes] of expected) {
      const history = connected(s, signal<Project | null>(s.next), {
        folders: fakeFolders(result, { can }),
      });
      await history.connect();
      expect(history.writeAccess.value).toBe(can);
      expect(history.canWrite.value).toBe(writes);
    }
  });

  it('shows the new branch even when a reload that began before the write is in flight', async () => {
    const s = await seed();
    let gate: Promise<void> | null = null;
    let release = (): void => undefined;
    let stale: MemoryDirectory | null = null;
    const base = writable(s);
    const folders: GitRepoFolders = {
      ...base,
      // The slow reload read the repository before the write: it holds the old copy.
      locate: async () => {
        if (!gate) return { status: 'ok', root: s.memory, path: ['projeto'] };
        stale ??= await s.fixture.toMemory();
        const root = stale;
        await gate;
        return { status: 'ok', root, path: ['projeto'] };
      },
    };
    const history = connected(s, signal<Project | null>(s.next), { folders });
    await history.connect();
    await history.idle();
    gate = new Promise<void>((resolve) => (release = resolve));
    const slow = history.refresh({ force: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const created = history.createBranch({
      name: 'during',
      from: { kind: 'current' },
      switchTo: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    gate = null;
    release();
    await Promise.all([slow, created]);
    await history.idle();
    expect(history.branch.value?.name).toBe('during');
    expect(history.branches.value.local.map((b) => b.name)).toContain('during');
  });

  it('creates a branch at HEAD without switching', async () => {
    const s = await seed();
    const history = await open(s);
    const outcome = await history.createBranch({
      name: 'feature/x',
      from: { kind: 'current' },
      switchTo: false,
    });
    expect(outcome).toEqual({ status: 'created', name: 'feature/x', switched: false });
    expect(history.branches.value.local.map((b) => b.name)).toEqual([
      'feature/x',
      'main',
    ]);
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('branch', '-v')).toMatch(
      new RegExp(`feature/x\\s+${s.c3.slice(0, 7)}`),
    );
    expect(s.fixture.git('branch', '--show-current').trim()).toBe('main');
  });

  it('switches HEAD to the new branch when asked, from the current commit', async () => {
    const s = await seed();
    const history = await open(s);
    const outcome = await history.createBranch({
      name: 'topic',
      from: { kind: 'current' },
      switchTo: true,
    });
    expect(outcome).toEqual({ status: 'created', name: 'topic', switched: true });
    expect(history.branch.value?.name).toBe('topic');
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('branch', '--show-current').trim()).toBe('topic');
  });

  it('never switches when created from another commit', async () => {
    const s = await seed();
    const history = await open(s);
    const outcome = await history.createBranch({
      name: 'old',
      from: { kind: 'commit', hash: s.c1 },
      switchTo: true,
    });
    expect(outcome).toEqual({ status: 'created', name: 'old', switched: false });
    expect(history.branch.value?.name).toBe('main');
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('rev-parse', 'old').trim()).toBe(s.c1);
    expect(s.fixture.git('branch', '--show-current').trim()).toBe('main');
  });

  it('creates a branch at the tip of a local branch, never switching', async () => {
    const s = await seed();
    s.fixture.git('branch', 'feature/x', s.c1);
    s.memory = await s.fixture.toMemory();
    const history = await open(s);
    const outcome = await history.createBranch({
      name: 'copy',
      from: { kind: 'branch', ref: 'refs/heads/feature/x' },
      switchTo: true,
    });
    expect(outcome).toEqual({ status: 'created', name: 'copy', switched: false });
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('rev-parse', 'copy').trim()).toBe(s.c1);
    expect(s.fixture.git('branch', '--show-current').trim()).toBe('main');
    expect(s.fixture.git('reflog', 'show', 'copy').trim()).toMatch(
      /branch: Created from feature\/x/,
    );
  });

  it('creates a branch at the tip of a remote-tracking branch', async () => {
    const s = await seed();
    s.fixture.git('update-ref', 'refs/remotes/origin/topic', s.c2);
    s.memory = await s.fixture.toMemory();
    const history = await open(s);
    const outcome = await history.createBranch({
      name: 'local-topic',
      from: { kind: 'branch', ref: 'refs/remotes/origin/topic' },
      switchTo: false,
    });
    expect(outcome).toEqual({ status: 'created', name: 'local-topic', switched: false });
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('rev-parse', 'local-topic').trim()).toBe(s.c2);
    expect(s.fixture.git('reflog', 'show', 'local-topic').trim()).toMatch(
      /branch: Created from origin\/topic/,
    );
  });

  it('answers an unknown branch ref with error', async () => {
    const s = await seed();
    const history = await open(s);
    const outcome = await history.createBranch({
      name: 'ghost',
      from: { kind: 'branch', ref: 'refs/heads/nope' },
      switchTo: false,
    });
    expect(outcome).toEqual({ status: 'error' });
  });

  it('answers an unknown commit with error', async () => {
    const s = await seed();
    const history = await open(s);
    const outcome = await history.createBranch({
      name: 'ghost',
      from: { kind: 'commit', hash: 'f'.repeat(40) },
      switchTo: false,
    });
    expect(outcome).toEqual({ status: 'error' });
  });

  it('refuses an invalid name and an existing one, writing nothing', async () => {
    const s = await seed();
    const history = await open(s);
    const bad = await history.createBranch({
      name: 'a b',
      from: { kind: 'current' },
      switchTo: false,
    });
    expect(bad).toEqual({ status: 'invalid', error: { rule: 'space', name: 'a b' } });
    const same = await history.createBranch({
      name: 'main',
      from: { kind: 'current' },
      switchTo: false,
    });
    expect(same).toEqual({ status: 'invalid', error: { rule: 'exists', name: 'main' } });
    expect(history.branches.value.local.map((b) => b.name)).toEqual(['main']);
  });

  it('answers permission and writes nothing when the write permission is refused', async () => {
    const s = await seed();
    const history = await open(s, false);
    const outcome = await history.createBranch({
      name: 'nope',
      from: { kind: 'current' },
      switchTo: false,
    });
    expect(outcome).toEqual({ status: 'permission' });
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('branch', '--list', 'nope').trim()).toBe('');
  });

  it('asks for the permission before anything else is awaited', async () => {
    const s = await seed();
    const history = await open(s);
    const allow = vi.fn(async () => true);
    const folders = { ...writable(s), allowWrite: allow };
    const again = connected(s, signal<Project | null>(s.next), { folders });
    await again.connect();
    const pending = again.createBranch({
      name: 'sync',
      from: { kind: 'current' },
      switchTo: false,
    });
    expect(allow).toHaveBeenCalledTimes(1);
    await pending;
    expect(history).toBeDefined();
  });

  it('refuses on a repository with index.lock', async () => {
    const s = await seed();
    const history = await open(s);
    const git = history.repo()?.gitDir;
    if (!git) throw new Error('no repo');
    await git.getFileHandle('index.lock', { create: true });
    const outcome = await history.createBranch({
      name: 'locked',
      from: { kind: 'current' },
      switchTo: false,
    });
    expect(outcome).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'index-lock' },
    });
  });
});

describe('the merge in progress (stage #4763, GW5, decisions 28 and 25 to 32)', () => {
  const AUTHOR = { name: 'Bia Lima', email: 'bia@example.com' };

  /** `main` is at c3; `other` branches at c2 and adds a file outside the project. */
  async function branched() {
    const s = await seed();
    s.fixture.git('checkout', '-q', '-b', 'other', s.c2);
    const other = s.fixture.commit('other work', { 'notes.txt': 'n\n' });
    s.fixture.git('checkout', '-q', 'main');
    s.memory = await s.fixture.toMemory();
    return { s, other };
  }

  /** `other` changes the project's `mapping.json` (its name), so the merge touches it: Discard suspends and reopens. */
  async function branchedWithProject() {
    const s = await seed();
    s.fixture.git('checkout', '-q', '-b', 'other', s.c3);
    const renamed = { ...s.next, project: { ...s.next.project, name: 'Other name' } };
    const other = s.fixture.commit('other renames', {
      'projeto/mapping.json': serialize(renamed),
    });
    s.fixture.git('checkout', '-q', 'main');
    s.memory = await s.fixture.toMemory();
    return { s, other };
  }

  function mergeHistory(s: Seed, allow = true, busy = false) {
    const adopted: Project[] = [];
    const calls: string[] = [];
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders(
        { status: 'ok', root: s.memory, path: ['projeto'] },
        { can: 'granted', allow },
      ),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
      // The session's switch hooks, which Discard merge suspends and reopens through (decision 19).
      switch: {
        suspend: async () => {
          calls.push('suspend');
          return busy ? ({ ok: false, error: 'busy' } as const) : ({ ok: true } as const);
        },
        resume: () => void calls.push('resume'),
        project: () => s.next,
        reopen: async () => {
          calls.push('reopen');
          return { status: 'opened', project: s.next } as const;
        },
        close: async () => void calls.push('close'),
      },
      merge: {
        proposals: {
          get: () => null,
          create: async (proposal) => ({ ok: true, proposal }),
          remove: async () => ({ ok: false, error: 'unknown-proposal' }),
        },
        adoptProject: async (project) => {
          adopted.push(project);
          return { ok: true, revision: project.revision };
        },
      },
    });
    return { history, adopted, calls };
  }

  it('is null and unblocked with no merge', async () => {
    const { s } = await branched();
    const { history } = mergeHistory(s);
    await history.connect();
    await history.idle();
    expect(history.mergeInProgress.value).toBeNull();
    expect(history.branchActionsBlocked.value).toBe(false);
  });

  it('sees a merge started in the terminal on Refresh: its branch, no Discard, New branch and Merge blocked', async () => {
    const { s, other } = await branched();
    const { history } = mergeHistory(s);
    await history.connect();
    await history.idle();
    s.fixture.git('merge', '-q', '--no-ff', '--no-commit', 'other');
    await s.fixture.syncInto(s.memory);
    await history.refresh();
    expect(history.mergeInProgress.value).toEqual({
      mergeHead: other,
      branchLabel: 'other',
      subject: "Merge branch 'other'",
      ownMerge: false,
      proposalId: null,
    });
    expect(history.branchActionsBlocked.value).toBe(true);
    expect(await history.discardMerge()).toEqual({ status: 'not-own' });
  });

  it('Prepare merge starts the app’s own merge, then Commit merge ends it with a merge commit', async () => {
    const { s, other } = await branched();
    const { history } = mergeHistory(s);
    await history.connect();
    await history.idle();
    const candidate = {
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    };
    const prepared = await history.prepareMerge(candidate);
    expect(prepared).toMatchObject({
      status: 'prepared',
      noConflict: true,
      conflicts: 0,
    });
    expect(history.mergeInProgress.value).toMatchObject({
      branchLabel: 'other',
      ownMerge: true,
      proposalId: null,
      mergeHead: other,
    });
    expect(history.branchActionsBlocked.value).toBe(true);
    const plan = await history.commitPlan();
    if (plan.status !== 'plan') throw new Error(plan.status);
    expect(plan.plan.merge?.message).toBe("Merge branch 'other' into main");
    const outcome = await history.commitMerge({
      message: plan.plan.merge?.message ?? '',
      author: AUTHOR,
    });
    if (outcome.status !== 'committed') throw new Error(JSON.stringify(outcome));
    await history.idle();
    expect(history.mergeInProgress.value).toBeNull();
    expect(history.branchActionsBlocked.value).toBe(false);
    // The list only has commits that changed the project folder: this merge changed none.
    expect(history.branch.value?.hash).toBe(outcome.hash);
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('log', '-1', '--format=%P').trim().split(' ')).toEqual([
      s.c3,
      other,
    ]);
    s.fixture.git('fsck', '--strict');
    s.fixture.git('status', '--porcelain=v2');
    expect(s.fixture.git('status', '--porcelain=v2')).toBe('');
  });

  it('Discard merge undoes the app’s own merge and unblocks the branch actions', async () => {
    const { s, other } = await branched();
    const { history: plain, calls: plainCalls } = mergeHistory(s);
    await plain.connect();
    await plain.idle();
    await plain.prepareMerge({
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    });
    // A merge that never touched `mapping.json` keeps the session: no suspend, no reopen.
    expect(await plain.discardMerge()).toEqual({ status: 'discarded' });
    expect(plainCalls).toEqual([]);
  });

  it('Discard merge of a merge that touched mapping.json suspends, writes HEAD’s file and reopens', async () => {
    const { s, other } = await branchedWithProject();
    const { history, adopted, calls } = mergeHistory(s);
    await history.connect();
    await history.idle();
    const candidate = {
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    };
    await history.prepareMerge(candidate);
    expect(history.mergeInProgress.value?.ownMerge).toBe(true);
    const adoptedByPrepare = adopted.length;
    expect(await history.discardMerge()).toEqual({ status: 'discarded' });
    // Discard does not adopt a project: the git writer writes `mapping.json`, and the project reopens.
    expect(adopted).toHaveLength(adoptedByPrepare);
    expect(calls).toEqual(['suspend', 'reopen']);
    expect(history.mergeInProgress.value).toBeNull();
    expect(history.branchActionsBlocked.value).toBe(false);
    await s.fixture.fromMemory(s.memory);
    s.fixture.git('status', '--porcelain=v2');
    expect(s.fixture.git('status', '--porcelain=v2')).toBe('');
    expect(s.fixture.git('rev-parse', 'HEAD').trim()).toBe(s.c3);
  });

  it('Discard merge with a busy session writes nothing and keeps the merge in progress', async () => {
    const { s, other } = await branchedWithProject();
    const { history, calls } = mergeHistory(s, true, true);
    await history.connect();
    await history.idle();
    await history.prepareMerge({
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    });
    expect(await history.discardMerge()).toEqual({ status: 'busy' });
    expect(calls).toEqual(['suspend']);
    expect(history.mergeInProgress.value?.ownMerge).toBe(true);
    await s.fixture.fromMemory(s.memory);
    expect(existsSync(join(s.fixture.dir, '.git', 'MERGE_HEAD'))).toBe(true);
  });

  it('a second Discard while one is running answers busy', async () => {
    const { s, other } = await branchedWithProject();
    const { history, calls } = mergeHistory(s);
    await history.connect();
    await history.idle();
    await history.prepareMerge({
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    });
    const first = history.discardMerge();
    expect(await history.discardMerge()).toEqual({ status: 'busy' });
    expect(await first).toEqual({ status: 'discarded' });
    expect(calls).toEqual(['suspend', 'reopen']);
  });

  it('a branch switch while a Discard is running answers busy', async () => {
    const { s, other } = await branchedWithProject();
    const { history } = mergeHistory(s);
    await history.connect();
    await history.idle();
    await history.prepareMerge({
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    });
    const first = history.discardMerge();
    expect(await history.switchBranch({ kind: 'local', name: 'other' }, {})).toEqual({
      status: 'busy',
    });
    expect(await first).toEqual({ status: 'discarded' });
  });

  it('asks the handle the writes go through, not only the stored one, and writes nothing when it refuses', async () => {
    const { s, other } = await branched();
    let requests = 0;
    // The browser's permission of the repository folder the writer uses: "prompt", and the person says no.
    Object.assign(s.memory, {
      isSameEntry: async () => false,
      queryPermission: async () => 'prompt',
      requestPermission: async () => {
        requests++;
        return 'denied';
      },
    });
    const { history } = mergeHistory(s, true);
    await history.connect();
    await history.idle();
    const candidate = {
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    };
    expect(await history.prepareMerge(candidate)).toEqual({ status: 'permission' });
    expect(requests).toBe(1);
    expect(history.mergeInProgress.value).toBeNull();
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('status', '--porcelain=v2')).toBe('');
    expect(s.fixture.git('rev-parse', 'HEAD').trim()).toBe(s.c3);
  });

  it('goes on when the handle the writes go through is granted by the request', async () => {
    const { s, other } = await branched();
    let granted = false;
    Object.assign(s.memory, {
      isSameEntry: async () => false,
      queryPermission: async () => (granted ? 'granted' : 'prompt'),
      requestPermission: async () => {
        granted = true;
        return 'granted';
      },
    });
    const { history } = mergeHistory(s, true);
    await history.connect();
    await history.idle();
    const candidate = {
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    };
    const outcome = await history.prepareMerge(candidate);
    expect(outcome.status).toBe('prepared');
    expect(granted).toBe(true);
  });

  it('writes nothing without the folder permission', async () => {
    const { s, other } = await branched();
    const { history } = mergeHistory(s, false);
    await history.connect();
    await history.idle();
    const candidate = {
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    };
    expect(await history.prepareMerge(candidate)).toEqual({ status: 'permission' });
    expect(await history.discardMerge()).toEqual({ status: 'permission' });
    expect(history.mergeInProgress.value).toBeNull();
  });

  it('answers error, not a throw, when the merge deps were not given', async () => {
    const { s, other } = await branched();
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: fakeFolders(
        { status: 'ok', root: s.memory, path: ['projeto'] },
        { can: 'granted', allow: true },
      ),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
    });
    await history.connect();
    const candidate = {
      name: 'other',
      ref: 'refs/heads/other',
      hash: other,
      remote: null,
    };
    expect(await history.prepareMerge(candidate)).toEqual({ status: 'error' });
  });
});

describe('the switch and the branch rows (stage #5063, BR3)', () => {
  const writable = (s: Seed, allow = true) =>
    fakeFolders(
      { status: 'ok', root: s.memory, path: ['projeto'] },
      { can: 'granted', allow },
    );

  function hooks(calls: string[], project: Project) {
    return {
      suspend: async () => {
        calls.push('suspend');
        return { ok: true } as const;
      },
      resume: () => void calls.push('resume'),
      project: () => project,
      reopen: async () => {
        calls.push('reopen');
        return { status: 'opened', project } as const;
      },
      close: async () => void calls.push('close'),
    };
  }

  async function open(s: Seed, calls: string[], allow = true) {
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: writable(s, allow),
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
      switch: hooks(calls, s.next),
    });
    await history.connect();
    await history.idle();
    return history;
  }

  it('asks for the write permission first: a denied one touches nothing', async () => {
    const s = await seed();
    s.fixture.git('branch', 'other', s.c1);
    s.memory = await s.fixture.toMemory();
    const calls: string[] = [];
    const history = await open(s, calls, false);
    const outcome = await history.switchBranch({ kind: 'local', name: 'other' }, {});
    expect(outcome).toEqual({ status: 'permission' });
    expect(calls).toEqual([]);
  });

  it('plans without a permission and reports `ready`', async () => {
    const s = await seed();
    s.fixture.git('branch', 'other', s.c1);
    s.memory = await s.fixture.toMemory();
    const history = await open(s, [], false);
    const outcome = await history.planSwitch({ kind: 'local', name: 'other' });
    expect(outcome.status).toBe('ready');
  });

  it('switches: the progress line runs and ends, and the project reopens', async () => {
    const s = await seed();
    s.fixture.git('branch', 'other', s.c1);
    s.memory = await s.fixture.toMemory();
    const calls: string[] = [];
    const history = await open(s, calls);
    const seen: Array<string | null> = [];
    history.switching.subscribe((p) =>
      seen.push(p && `${p.branch} ${p.done}/${p.total}`),
    );
    const outcome = await history.switchBranch({ kind: 'local', name: 'other' }, {});
    expect(outcome).toMatchObject({
      status: 'switched',
      branch: 'other',
      previous: 'main',
    });
    expect(calls).toEqual(['suspend', 'reopen']);
    expect(seen.some((p) => p?.startsWith('other '))).toBe(true);
    expect(history.switching.value).toBeNull();
    await s.fixture.fromMemory(s.memory);
    expect(s.fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/other');
  });

  it('answers `busy` to a second switch while the first one runs', async () => {
    const s = await seed();
    s.fixture.git('branch', 'other', s.c1);
    s.memory = await s.fixture.toMemory();
    const calls: string[] = [];
    const history = await open(s, calls);
    const target = { kind: 'local', name: 'other' } as const;
    const first = history.switchBranch(target, {});
    const second = await history.switchBranch(target, {});
    expect(second).toEqual({ status: 'busy' });
    expect((await first).status).toBe('switched');
    expect(calls).toEqual(['suspend', 'reopen']);
  });

  it('branchRowInfo gives ahead, behind and merged against HEAD, once per pair of tips', async () => {
    const s = await seed();
    s.fixture.git('switch', '-q', '-c', 'feat', s.c1);
    const feat = s.fixture.commit('on feat', { 'feat.txt': 'f\n' });
    s.fixture.git('switch', '-q', 'main');
    s.fixture.git('branch', 'old', s.c1);
    s.memory = await s.fixture.toMemory();
    const history = await open(s, []);
    expect(await history.branchRowInfo({ ref: 'refs/heads/feat', hash: feat })).toEqual({
      ahead: 1,
      aheadCapped: false,
      behind: 2,
      behindCapped: false,
      merged: false,
    });
    expect(
      await history.branchRowInfo({ ref: 'refs/heads/old', hash: s.c1 }),
    ).toMatchObject({
      ahead: 0,
      behind: 2,
      merged: true,
    });
  });
});

describe('the pending conclusions (stage #5290, B2, decision 16)', () => {
  function pendingHistory(s: Seed, result: { current: RepoFolderResult }) {
    const removed: string[] = [];
    const history = createGitHistory({
      projectId: s.base.project.id,
      projectHandle: {} as DirectoryHandleLike,
      folders: {
        ...fakeFolders({ status: 'permission' }),
        locate: async () => result.current,
      },
      inflate,
      openProject: signal<Project | null>(s.next),
      workingFiles: NO_FILES,
      delay: 0,
      merge: {
        proposals: {
          get: (id: string) => ({ id, status: 'applied' }) as never,
          create: async (proposal) => ({ ok: true, proposal }),
          remove: async (id) => {
            removed.push(id);
            return { ok: true } as never;
          },
        },
        adoptProject: async (project) => ({ ok: true, revision: project.revision }),
      },
    });
    return { history, removed };
  }

  it('an ended review while the History is not ready waits in the list and removes nothing', async () => {
    const s = await seed();
    const result = { current: { status: 'permission' } as RepoFolderResult };
    const { history, removed } = pendingHistory(s, result);
    await history.connect();
    history.addPendingConclusion('P1', false);
    expect(history.connection.value.status).toBe('permission');
    expect(history.pendingConclusions.value).toEqual([{ id: 'P1', own: false }]);
    expect(removed).toEqual([]);
  });

  it('the same proposal is listed once', async () => {
    const s = await seed();
    const { history } = pendingHistory(s, { current: { status: 'no-folder' } });
    await history.connect();
    history.addPendingConclusion('P1', false);
    history.addPendingConclusion('P1', false);
    expect(history.pendingConclusions.value).toHaveLength(1);
  });

  it('once ready, the folder (in no commit) is removed with rule 2 and leaves the list', async () => {
    const s = await seed();
    const result = { current: { status: 'permission' } as RepoFolderResult };
    const { history, removed } = pendingHistory(s, result);
    await history.connect();
    history.addPendingConclusion('P1', false);
    result.current = { status: 'ok', root: s.memory, path: ['projeto'] };
    await history.connect();
    await history.idle();
    await vi.waitFor(() => expect(history.pendingConclusions.value).toEqual([]));
    expect(removed).toEqual(['P1']);
  });

  it('while ready an ended review is concluded at once', async () => {
    const s = await seed();
    const { history, removed } = pendingHistory(s, {
      current: { status: 'ok', root: s.memory, path: ['projeto'] },
    });
    await history.connect();
    await history.idle();
    history.addPendingConclusion('P2', false);
    await vi.waitFor(() => expect(removed).toEqual(['P2']));
    expect(history.pendingConclusions.value).toEqual([]);
  });

  it('closing the project drops the list: the folder stays', async () => {
    const s = await seed();
    const { history, removed } = pendingHistory(s, { current: { status: 'permission' } });
    await history.connect();
    history.addPendingConclusion('P1', false);
    history.dispose();
    expect(history.pendingConclusions.value).toEqual([]);
    expect(removed).toEqual([]);
  });

  it('a review added while another is being concluded is concluded too', async () => {
    const s = await seed();
    const { history, removed } = pendingHistory(s, {
      current: { status: 'ok', root: s.memory, path: ['projeto'] },
    });
    await history.connect();
    await history.idle();
    history.addPendingConclusion('A', false);
    history.addPendingConclusion('B', false);
    await vi.waitFor(() => expect(removed.sort()).toEqual(['A', 'B']));
    await vi.waitFor(() => expect(history.pendingConclusions.value).toEqual([]));
  });

  it('a review that ends while the History is idle starts the connection', async () => {
    const s = await seed();
    const { history, removed } = pendingHistory(s, {
      current: { status: 'ok', root: s.memory, path: ['projeto'] },
    });
    history.addPendingConclusion('P1', false);
    await vi.waitFor(() => expect(removed).toEqual(['P1']));
    expect(history.pendingConclusions.value).toEqual([]);
  });
});
