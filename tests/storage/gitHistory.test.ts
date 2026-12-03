// @vitest-environment node
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inflateSync } from 'node:zlib';
import {
  createHistoryWalk,
  resolveProjectTree,
  shortHash,
  commitSubject,
  type HistoryEntry,
  type HistoryPage,
} from '../../src/storage/git/history';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import type { MemoryDirectory } from './memoryFs';
import { GitFixture } from '../support/gitFixture';

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

function newRepo(): GitFixture {
  const repo = new GitFixture();
  fixtures.push(repo);
  return repo;
}

async function open(dir: MemoryDirectory): Promise<GitRepo> {
  const result = await openGitRepo(dir, { inflate });
  if (result.status !== 'ok') throw new Error(`not ok: ${JSON.stringify(result)}`);
  return result.repo;
}

const PROJECT = ['projeto'];

async function listAll(
  fixture: GitFixture,
  path: readonly string[] = PROJECT,
  pageSize?: number,
): Promise<{ entries: HistoryEntry[]; pages: HistoryPage[] }> {
  const repo = await open(await fixture.toMemory());
  const walk = createHistoryWalk(repo, path);
  const pages: HistoryPage[] = [];
  const entries: HistoryEntry[] = [];
  for (;;) {
    const page = await walk.nextPage(pageSize);
    pages.push(page);
    entries.push(...page.entries);
    if (page.done) break;
  }
  return { entries, pages };
}

const subjects = (entries: readonly HistoryEntry[]) =>
  entries.map((e) => commitSubject(e.commit.message));

describe('the listing rule (decision 3 of stage #3219)', () => {
  it('skips a commit that touched only another folder, newest first', async () => {
    const repo = newRepo();
    repo.commit('Old format', {
      'projeto/mapping.json': '{"a":1}\n',
      'other/a.txt': '1',
    });
    repo.commit('Readme only', { 'README.md': 'x\n' });
    repo.commit('Other folder', { 'other/a.txt': '2' });
    repo.commit('Rename and delete', { 'projeto/mapping.json': '{"a":2}\n' });
    repo.commit('Docs again', { 'docs/n.md': 'n' });
    repo.commit('Add banner', { 'projeto/images/a.png': 'png' });
    const { entries } = await listAll(repo);
    expect(subjects(entries)).toEqual(['Add banner', 'Rename and delete', 'Old format']);
  });

  it('lists a root commit only when the project folder exists in it', async () => {
    const repo = newRepo();
    repo.commit('No project yet', { 'README.md': 'x\n' });
    repo.commit('First project commit', { 'projeto/mapping.json': '{}\n' });
    const { entries } = await listAll(repo);
    // The first commit has no project folder and no parent: not listed.
    expect(subjects(entries)).toEqual(['First project commit']);
    expect(entries[0]?.commit.parents).toHaveLength(1);
  });

  it('lists a commit that removes the project folder', async () => {
    const repo = newRepo();
    repo.commit('Create', { 'projeto/mapping.json': '{}\n' });
    repo.commit('Remove', { 'projeto/mapping.json': null });
    const { entries } = await listAll(repo);
    expect(subjects(entries)).toEqual(['Remove', 'Create']);
    expect(entries[0]?.projectTree).toBeNull();
    expect(entries[1]?.projectTree).not.toBeNull();
  });

  it('skips a merge that changed nothing and lists the branch commit it brought in', async () => {
    const repo = newRepo();
    repo.commit('base', { 'projeto/mapping.json': '{"v":0}\n', 'other/a.txt': '0' });
    repo.git('switch', '-q', '-c', 'side');
    repo.commit('side: other folder', { 'other/b.txt': 'b' });
    repo.commit('side: project', { 'projeto/images/side.png': 'png' });
    repo.git('switch', '-q', 'main');
    repo.commit('main: project', { 'projeto/mapping.json': '{"v":1}\n' });
    repo.merge('side', 'Merge side');
    const { entries } = await listAll(repo);
    // The merge's project folder differs from both parents (it has both changes), so it IS listed.
    expect(subjects(entries)).toContain('Merge side');
    expect(subjects(entries)).toContain('side: project');
    expect(subjects(entries)).not.toContain('side: other folder');
  });

  it('skips a merge whose project folder equals one parent (nothing changed by the merge)', async () => {
    const repo = newRepo();
    repo.commit('base', { 'projeto/mapping.json': '{"v":0}\n', 'other/a.txt': '0' });
    repo.git('switch', '-q', '-c', 'side');
    repo.commit('side: other folder', { 'other/b.txt': 'b' });
    repo.git('switch', '-q', 'main');
    repo.commit('main: project', { 'projeto/mapping.json': '{"v":1}\n' });
    repo.merge('side', 'Merge side');
    const { entries } = await listAll(repo);
    expect(subjects(entries)).toEqual(['main: project', 'base']);
  });

  it('lists a merge that resolved a conflict (it differs from every parent)', async () => {
    const repo = newRepo();
    repo.commit('base', { 'projeto/mapping.json': '{"v":0}\n' });
    repo.git('switch', '-q', '-c', 'side');
    repo.commit('side edit', { 'projeto/mapping.json': '{"v":"side"}\n' });
    repo.git('switch', '-q', 'main');
    repo.commit('main edit', { 'projeto/mapping.json': '{"v":"main"}\n' });
    const merge = repo.merge('side', 'Resolve', {
      'projeto/mapping.json': '{"v":"both"}\n',
    });
    const { entries } = await listAll(repo);
    expect(subjects(entries)[0]).toBe('Resolve');
    expect(entries[0]?.hash).toBe(merge);
    expect(subjects(entries)).toEqual(['Resolve', 'main edit', 'side edit', 'base']);
  });

  it('still lists a branch commit whose change the merge discarded (no history simplification)', async () => {
    const repo = newRepo();
    repo.commit('base', { 'projeto/mapping.json': '{"v":0}\n' });
    repo.git('switch', '-q', '-c', 'side');
    repo.commit('side edit', { 'projeto/mapping.json': '{"v":"side"}\n' });
    repo.git('switch', '-q', 'main');
    repo.commit('main edit', { 'projeto/mapping.json': '{"v":"main"}\n' });
    repo.merge('side', 'Merge ours', {}, ['-s', 'ours']);
    const { entries } = await listAll(repo);
    // `-s ours` keeps main's tree: the merge equals its first parent, so it is skipped, but
    // `git log -- projeto` would also drop `side edit`; this walk keeps it.
    expect(subjects(entries)).toEqual(['main edit', 'side edit', 'base']);
  });

  it('follows git on a repository with several branches and merges (oracle)', async () => {
    const repo = newRepo();
    repo.commit('c0', { 'projeto/mapping.json': '0', 'o/a': '0' });
    repo.git('switch', '-q', '-c', 'a');
    repo.commit('a1', { 'projeto/a.txt': '1' });
    repo.commit('a2', { 'o/a': 'a2' });
    repo.git('switch', '-q', 'main');
    repo.commit('m1', { 'projeto/mapping.json': '1' });
    repo.git('switch', '-q', '-c', 'b');
    repo.commit('b1', { 'projeto/b.txt': '1' });
    repo.git('switch', '-q', 'main');
    repo.merge('a', 'merge a');
    repo.commit('m2', { 'o/a': 'm2' });
    repo.merge('b', 'merge b');
    repo.commit('m3', { 'projeto/mapping.json': '3' });

    const hashes = repo.git('log', '--format=%H').split('\n').filter(Boolean);
    const treeOf = (commit: string): string | null => {
      try {
        return repo.git('rev-parse', `${commit}:projeto`).trim();
      } catch {
        return null;
      }
    };
    const expected = hashes.filter((hash) => {
      const parents = repo
        .git('log', '-1', '--format=%P', hash)
        .trim()
        .split(' ')
        .filter(Boolean);
      const tree = treeOf(hash);
      if (parents.length === 0) return tree !== null;
      return parents.every((parent) => treeOf(parent) !== tree);
    });
    const { entries } = await listAll(repo);
    expect(new Set(entries.map((e) => e.hash))).toEqual(new Set(expected));
    expect(entries).toHaveLength(expected.length);
    // The order is by committer date, newest first.
    const times = entries.map((e) => e.commit.committer.timestamp);
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it('works when the project folder is deeper than one level, and at the repository root', async () => {
    const repo = newRepo();
    repo.commit('one', { 'apps/mapa/mapping.json': '1', x: '1' });
    repo.commit('other', { x: '2' });
    repo.commit('two', { 'apps/mapa/mapping.json': '2' });
    expect(subjects((await listAll(repo, ['apps', 'mapa'])).entries)).toEqual([
      'two',
      'one',
    ]);
    // An empty path is the repository root: every commit that changed anything.
    expect(subjects((await listAll(repo, [])).entries)).toEqual(['two', 'other', 'one']);
  });

  it('a tie in the committer date keeps the order in which the commits were found', async () => {
    const repo = newRepo();
    repo.commit('base', { 'projeto/mapping.json': '0' });
    repo.git('switch', '-q', '-c', 'side');
    repo.commit('side', { 'projeto/s.txt': 's' }, { sameDate: true });
    repo.git('switch', '-q', 'main');
    repo.commit('main', { 'projeto/m.txt': 'm' }, { sameDate: true });
    repo.merge('side', 'Merge');
    const { entries } = await listAll(repo);
    // The merge, `main` and `side` share a date: the first parent is found first.
    expect(subjects(entries)).toEqual(['Merge', 'main', 'side', 'base']);
  });
});

describe('paging and the walk state', () => {
  it('pages by 50 by default and stops with done', async () => {
    const repo = newRepo();
    repo.bulkCommits(120, (i) => ({ 'projeto/mapping.json': String(i) }));
    const { pages, entries } = await listAll(repo);
    expect(pages.map((p) => p.entries.length)).toEqual([50, 50, 20]);
    expect(pages.map((p) => p.done)).toEqual([false, false, true]);
    expect(new Set(entries.map((e) => e.hash)).size).toBe(120);
    // Newest first.
    expect(commitSubject(entries[0]!.commit.message)).toBe('bulk 119');
  });

  it('an explicit page size and an empty page after the end', async () => {
    const repo = newRepo();
    repo.bulkCommits(7, (i) => ({ 'projeto/mapping.json': String(i) }));
    const reader = await open(await repo.toMemory());
    const walk = createHistoryWalk(reader, PROJECT);
    expect((await walk.nextPage(3)).entries).toHaveLength(3);
    expect((await walk.nextPage(3)).entries).toHaveLength(3);
    const last = await walk.nextPage(3);
    expect(last.entries).toHaveLength(1);
    expect(last.done).toBe(true);
    const after = await walk.nextPage(3);
    expect(after.entries).toEqual([]);
    expect(after.done).toBe(true);
  });

  it('two pages asked at once do not overlap', async () => {
    const repo = newRepo();
    repo.bulkCommits(10, (i) => ({ 'projeto/mapping.json': String(i) }));
    const reader = await open(await repo.toMemory());
    const walk = createHistoryWalk(reader, PROJECT);
    const [one, two] = await Promise.all([walk.nextPage(4), walk.nextPage(4)]);
    const hashes = [...one.entries, ...two.entries].map((e) => e.hash);
    expect(new Set(hashes).size).toBe(8);
  });

  it('an unborn branch lists nothing', async () => {
    const repo = newRepo();
    const reader = await open(await repo.toMemory());
    const page = await createHistoryWalk(reader, PROJECT).nextPage();
    expect(page).toMatchObject({ entries: [], done: true, shallow: false });
  });

  it('a row carries the parent project tree (for "Changes in this commit")', async () => {
    const repo = newRepo();
    repo.commit('one', { 'projeto/mapping.json': '1' });
    repo.commit('two', { 'projeto/mapping.json': '2' });
    const { entries } = await listAll(repo);
    const [two, one] = entries;
    expect(two?.parentProjectTree).toBe(one?.projectTree);
    expect(one?.parentProjectTree).toBeNull();
    expect(shortHash(two!.hash)).toBe(two!.hash.slice(0, 7));
    expect(repo.git('rev-parse', `${two!.hash}:projeto`).trim()).toBe(two!.projectTree);
  });
});

describe('a shallow clone', () => {
  it('stops at the commits listed in .git/shallow and says so', async () => {
    const source = newRepo();
    for (let i = 0; i < 6; i++)
      source.commit(`c${i}`, { 'projeto/mapping.json': `${i}` });
    const clone = source.shallowClone(3);
    fixtures.push(clone);
    const { entries, pages } = await listAll(clone);
    expect(subjects(entries)).toEqual(['c5', 'c4', 'c3']);
    expect(pages[pages.length - 1]).toMatchObject({ done: true, shallow: true });
  });

  it('a full history is not shallow', async () => {
    const source = newRepo();
    source.commit('c0', { 'projeto/mapping.json': '0' });
    const { pages } = await listAll(source);
    expect(pages[pages.length - 1]?.shallow).toBe(false);
  });

  it('the boundary commit is listed as a root only if the project exists in it', async () => {
    const source = newRepo();
    source.commit('c0', { 'projeto/mapping.json': '0' });
    source.commit('c1', { 'other/a': '1' });
    source.commit('c2', { 'other/a': '2' });
    source.commit('c3', { 'projeto/mapping.json': '3' });
    const clone = source.shallowClone(2);
    fixtures.push(clone);
    const { entries } = await listAll(clone);
    // Depth 2 = c3 and c2; c2 is the boundary (a root here) and has the project folder.
    expect(subjects(entries)).toEqual(['c3', 'c2']);
  });
});

describe('resolveProjectTree', () => {
  it('gives the hash of the project folder in a commit, or null', async () => {
    const repo = newRepo();
    const first = repo.commit('one', { 'apps/mapa/mapping.json': '1', x: '1' });
    const reader = await open(await repo.toMemory());
    const commit = await reader.readCommit(first);
    const expected = repo.git('rev-parse', `${first}:apps/mapa`).trim();
    expect(await resolveProjectTree(reader, commit!.tree, ['apps', 'mapa'])).toBe(
      expected,
    );
    expect(await resolveProjectTree(reader, commit!.tree, ['apps', 'none'])).toBeNull();
    expect(await resolveProjectTree(reader, commit!.tree, ['x'])).toBeNull();
    expect(await resolveProjectTree(reader, commit!.tree, [])).toBe(commit!.tree);
  });
});

describe('a failed read does not leave a hole in the history', () => {
  it('a read error in the middle of a page loses no commit on the retry', async () => {
    const repo = newRepo();
    repo.bulkCommits(10, (i) => ({ 'projeto/mapping.json': String(i) }));
    const reader = await open(await repo.toMemory());
    const original = reader.readTree.bind(reader);
    let calls = 0;
    vi.spyOn(reader, 'readTree').mockImplementation(async (hash) => {
      if (++calls === 6) throw new Error('transient');
      return original(hash);
    });
    const walk = createHistoryWalk(reader, PROJECT);
    await expect(walk.nextPage(20)).rejects.toThrow('transient');
    const retry = await walk.nextPage(20);
    expect(retry.entries.map((e) => commitSubject(e.commit.message))).toEqual(
      Array.from({ length: 10 }, (_, i) => `bulk ${9 - i}`),
    );
    expect(retry.done).toBe(true);
  });

  it('a failed first read (HEAD) is tried again, not remembered as an empty history', async () => {
    const repo = newRepo();
    repo.commit('one', { 'projeto/mapping.json': '1' });
    const reader = await open(await repo.toMemory());
    const original = reader.readHead.bind(reader);
    let calls = 0;
    vi.spyOn(reader, 'readHead').mockImplementation(async () => {
      if (++calls === 1) throw new Error('permission');
      return original();
    });
    const walk = createHistoryWalk(reader, PROJECT);
    await expect(walk.nextPage()).rejects.toThrow('permission');
    expect((await walk.nextPage()).entries).toHaveLength(1);
  });
});

describe('a partial clone (a parent that is not in the repository)', () => {
  it('a missing first parent is incomplete and is not diffed against the second one', async () => {
    const repo = newRepo();
    repo.commit('base', { 'projeto/mapping.json': '0' });
    repo.git('switch', '-q', '-c', 'side');
    repo.commit('side', { 'projeto/s.txt': 's' });
    repo.git('switch', '-q', 'main');
    const first = repo.commit('main', { 'projeto/m.txt': 'm' });
    repo.merge('side', 'Merge');
    const memory = await repo.toMemory();
    const objects = memory.dirs.get('.git')!.dirs.get('objects')!;
    objects.dirs.get(first.slice(0, 2))!.files.delete(first.slice(2));
    const reader = await open(memory);
    const page = await createHistoryWalk(reader, PROJECT).nextPage();
    const merge = page.entries[0]!;
    expect(commitSubject(merge.commit.message)).toBe('Merge');
    expect(page.incomplete).toBe(true);
    expect(merge.parentProjectTree).toBeNull();
  });
});
