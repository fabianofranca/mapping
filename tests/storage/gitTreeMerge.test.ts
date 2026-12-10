// @vitest-environment node
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import { mergeTrees, type TreeMergeResult } from '../../src/storage/git/treeMerge';
import { GitFixture } from '../support/gitFixture';

// The three-way tree merge of decision 20 of stage #4763, checked against real git: where git
// merges cleanly and the app reports no conflict, the paths the app takes are the paths that
// change in ours' tree; every path git reports as conflicted is a conflict of the app too (the app
// may report MORE, never fewer).

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));

const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

interface Side {
  files?: Record<string, string | null>;
  /** Paths whose executable bit is turned on before the commit. */
  exec?: string[];
}

interface Scenario {
  fixture: GitFixture;
  repo: GitRepo;
  base: string;
  ours: string;
  theirs: string;
  commits: { base: string; ours: string; theirs: string };
}

async function scenario(
  baseFiles: Record<string, string>,
  oursSide: Side,
  theirsSide: Side,
): Promise<Scenario> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const base = fixture.commit('base', baseFiles);
  const apply = (name: string, side: Side): string => {
    fixture.git('checkout', '-q', '-b', name, base);
    for (const path of side.exec ?? []) chmodSync(join(fixture.dir, path), 0o755);
    return fixture.commit(name, side.files ?? {});
  };
  const ours = apply('ours', oursSide);
  const theirs = apply('theirs', theirsSide);
  const tree = (commit: string) => fixture.git('rev-parse', `${commit}^{tree}`).trim();
  const result = await openGitRepo(await fixture.toMemory(), { inflate });
  if (result.status !== 'ok') throw new Error('not ok');
  return {
    fixture,
    repo: result.repo,
    base: tree(base),
    ours: tree(ours),
    theirs: tree(theirs),
    commits: { base, ours, theirs },
  };
}

interface GitMerge {
  clean: boolean;
  tree: string;
  conflicted: string[];
}

function gitMerge(s: Scenario): GitMerge {
  const { base, ours, theirs } = s.commits;
  const args = ['merge-tree', '--write-tree', '--name-only', `--merge-base=${base}`];
  let output: string;
  let clean = true;
  try {
    output = s.fixture.git(...args, ours, theirs);
  } catch (error) {
    clean = false;
    output = String((error as { stdout?: Buffer }).stdout ?? '');
  }
  const [head = '', ...rest] = output.split('\n\n')[0]?.split('\n') ?? [];
  return { clean, tree: head.trim(), conflicted: clean ? [] : [...new Set(rest)] };
}

function diffNames(s: Scenario, merged: string): string[] {
  return s.fixture
    .git('diff-tree', '-r', '--name-only', s.ours, merged)
    .split('\n')
    .filter(Boolean)
    .sort();
}

/** Runs both and asserts the two comparisons with git; returns the app's result. */
async function compare(s: Scenario): Promise<TreeMergeResult> {
  const result = await mergeTrees(s.repo, s.base, s.ours, s.theirs);
  const git = gitMerge(s);
  if (git.clean && result.conflicts.length === 0) {
    expect(result.taken.map((t) => t.path)).toEqual(diffNames(s, git.tree));
  }
  const reported = result.conflicts.map((c) => c.path);
  for (const path of git.conflicted) {
    const bare = path.replace(/~[^/]*$/, '');
    const covered = reported.some(
      (r) => r === path || r === bare || bare.startsWith(`${r}/`),
    );
    expect(covered, `git conflict ${path} is reported (${reported.join(', ')})`).toBe(
      true,
    );
  }
  return result;
}

const taken = (r: TreeMergeResult) => r.taken.map((t) => `${t.change}:${t.path}`);
const conflicts = (r: TreeMergeResult) => r.conflicts.map((c) => `${c.kind}:${c.path}`);

describe('mergeTrees against git', () => {
  it('takes nothing when only ours changed', async () => {
    const s = await scenario(
      { 'a.txt': '1', 'd/b.txt': '1' },
      { files: { 'a.txt': 'ours', 'd/c.txt': 'new', 'd/b.txt': null } },
      {},
    );
    const r = await compare(s);
    expect(r).toEqual({ taken: [], conflicts: [] });
  });

  it('takes what only theirs added, changed and removed', async () => {
    const s = await scenario(
      { 'a.txt': '1', 'b.txt': '1', 'c.txt': '1' },
      { files: { 'c.txt': 'ours' } },
      { files: { 'a.txt': '2', 'b.txt': null, 'n.txt': 'new' } },
    );
    const r = await compare(s);
    expect(conflicts(r)).toEqual([]);
    expect(taken(r)).toEqual(['modify:a.txt', 'delete:b.txt', 'add:n.txt']);
    const added = r.taken.find((t) => t.path === 'n.txt');
    expect(added?.mode).toBe('100644');
    expect(added?.hash).toMatch(/^[0-9a-f]{40}$/);
    expect(r.taken.find((t) => t.path === 'b.txt')).toMatchObject({
      hash: null,
      mode: null,
    });
  });

  it('takes nothing when both sides made the same change', async () => {
    const s = await scenario(
      { 'a.txt': '1', 'b.txt': '1' },
      { files: { 'a.txt': 'same', 'b.txt': null, 'n.txt': 'x' } },
      { files: { 'a.txt': 'same', 'b.txt': null, 'n.txt': 'x' } },
    );
    expect(await compare(s)).toEqual({ taken: [], conflicts: [] });
  });

  it('reports a content conflict when both modified the file differently', async () => {
    const s = await scenario(
      { 'a.txt': 'line\n' },
      { files: { 'a.txt': 'ours\n' } },
      { files: { 'a.txt': 'theirs\n' } },
    );
    expect(conflicts(await compare(s))).toEqual(['content:a.txt']);
  });

  it('reports add-add when both added the same path with different content', async () => {
    const s = await scenario(
      { 'k.txt': '1' },
      { files: { 'n.txt': 'ours' } },
      { files: { 'n.txt': 'theirs' } },
    );
    expect(conflicts(await compare(s))).toEqual(['add-add:n.txt']);
  });

  it('reports modify-delete in both directions', async () => {
    const s = await scenario(
      { 'a.txt': '1', 'b.txt': '1' },
      { files: { 'a.txt': null, 'b.txt': 'ours' } },
      { files: { 'a.txt': 'theirs', 'b.txt': null } },
    );
    expect(conflicts(await compare(s))).toEqual([
      'modify-delete:a.txt',
      'modify-delete:b.txt',
    ]);
  });

  it('reports a file/folder conflict at the path where the types differ', async () => {
    const s = await scenario(
      { x: 'file', 'k.txt': '1' },
      { files: { x: null, 'x/y.txt': 'folder' } },
      { files: { x: 'changed' } },
    );
    expect(conflicts(await compare(s))).toEqual(['file-folder:x']);
  });

  it('reports a file/folder conflict when both added the same name with different types', async () => {
    const s = await scenario(
      { 'k.txt': '1' },
      { files: { 'z/a.txt': 'folder' } },
      { files: { z: 'file' } },
    );
    expect(conflicts(await compare(s))).toEqual(['file-folder:z']);
  });

  it('takes a mode change only theirs made', async () => {
    const s = await scenario(
      { 'run.sh': '#!/bin/sh\n', 'a.txt': '1' },
      { files: { 'a.txt': 'ours' } },
      { exec: ['run.sh'] },
    );
    const r = await compare(s);
    expect(conflicts(r)).toEqual([]);
    expect(r.taken).toEqual([
      expect.objectContaining({ path: 'run.sh', change: 'modify', mode: '100755' }),
    ]);
  });

  it('reports a mode conflict when both added the same blob with different modes', async () => {
    const s = await scenario(
      { 'k.txt': '1' },
      { files: { 'n.sh': 'echo\n' } },
      { files: { 'n.sh': 'echo\n' }, exec: [] },
    );
    // Make theirs executable after the fact: a second theirs commit.
    s.fixture.git('checkout', '-q', 'theirs');
    chmodSync(join(s.fixture.dir, 'n.sh'), 0o755);
    const theirs = s.fixture.commit('exec');
    const tree = s.fixture.git('rev-parse', `${theirs}^{tree}`).trim();
    const memory = await openGitRepo(await s.fixture.toMemory(), { inflate });
    if (memory.status !== 'ok') throw new Error('not ok');
    const r = await mergeTrees(memory.repo, s.base, s.ours, tree);
    expect(conflicts(r)).toEqual(['mode:n.sh']);
  });

  it('may report more than git for a rename git merges, never fewer', async () => {
    const s = await scenario(
      { 'old.txt': 'a long enough body\nline 2\nline 3\nline 4\n', 'k.txt': '1' },
      {
        files: {
          'old.txt': null,
          'new.txt': 'a long enough body\nline 2\nline 3\nline 4\n',
        },
      },
      { files: { 'old.txt': 'a long enough body\nline 2\nline 3\nline 4 changed\n' } },
    );
    const r = await compare(s);
    expect(conflicts(r)).toEqual(['modify-delete:old.txt']);
  });

  it('merges nested folders path by path', async () => {
    const s = await scenario(
      { 'a/b/c/d.txt': '1', 'a/b/e.txt': '1', 'a/f.txt': '1', 'g.txt': '1' },
      { files: { 'a/b/e.txt': 'ours', 'a/b/c/h.txt': 'ours new' } },
      { files: { 'a/b/c/d.txt': 'theirs', 'a/f.txt': null, 'a/b/c/i/j.txt': 'deep' } },
    );
    const r = await compare(s);
    expect(conflicts(r)).toEqual([]);
    expect(taken(r)).toEqual([
      'modify:a/b/c/d.txt',
      'add:a/b/c/i/j.txt',
      'delete:a/f.txt',
    ]);
  });

  it('lists every file of a subtree theirs added or removed', async () => {
    const s = await scenario(
      { 'gone/a.txt': '1', 'gone/sub/b.txt': '2', 'keep.txt': '1' },
      { files: { 'keep.txt': 'ours' } },
      {
        files: {
          'gone/a.txt': null,
          'gone/sub/b.txt': null,
          'fresh/x.txt': 'x',
          'fresh/deep/y.txt': 'y',
        },
      },
    );
    const r = await compare(s);
    expect(conflicts(r)).toEqual([]);
    expect(taken(r)).toEqual([
      'add:fresh/deep/y.txt',
      'add:fresh/x.txt',
      'delete:gone/a.txt',
      'delete:gone/sub/b.txt',
    ]);
  });

  it('keeps the deletion of a folder only ours removed', async () => {
    const s = await scenario(
      { 'gone/a.txt': '1', 'keep.txt': '1' },
      { files: { 'gone/a.txt': null } },
      { files: { 'keep.txt': 'theirs' } },
    );
    const r = await compare(s);
    expect(taken(r)).toEqual(['modify:keep.txt']);
  });

  it('treats every differing path present on both sides as add-add without a base', async () => {
    const s = await scenario(
      { 'k.txt': '1' },
      { files: { 'same.txt': 's', 'diff.txt': 'ours', 'only-ours.txt': 'o' } },
      { files: { 'same.txt': 's', 'diff.txt': 'theirs', 'only-theirs.txt': 't' } },
    );
    const r = await mergeTrees(s.repo, null, s.ours, s.theirs);
    expect(conflicts(r)).toEqual(['add-add:diff.txt']);
    expect(taken(r)).toEqual(['add:only-theirs.txt']);
  });
});

describe('the read budget of mergeTrees', () => {
  it('reads no blob and only the trees on the differing paths', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const files: Record<string, string> = {};
    for (let d = 0; d < 200; d++)
      for (let f = 0; f < 5; f++) files[`top/d${d}/f${f}.txt`] = `${d}-${f}`;
    fixture.bulkCommits(1, () => files);
    const base = fixture.git('rev-parse', 'HEAD').trim();
    fixture.git('checkout', '-q', '-b', 'ours');
    const ours = fixture.commit('ours', { 'top/d17/f1.txt': 'ours' });
    fixture.git('checkout', '-q', '-b', 'theirs', base);
    const theirs = fixture.commit('theirs', { 'top/d150/f3.txt': 'theirs' });
    const tree = (c: string) => fixture.git('rev-parse', `${c}^{tree}`).trim();
    const opened = await openGitRepo(await fixture.toMemory(), { inflate });
    if (opened.status !== 'ok') throw new Error('not ok');
    const { repo } = opened;

    const types: string[] = [];
    const original = repo.readObject.bind(repo);
    vi.spyOn(repo, 'readObject').mockImplementation(async (hash) => {
      const object = await original(hash);
      if (object) types.push(object.type);
      return object;
    });

    const r = await mergeTrees(repo, tree(base), tree(ours), tree(theirs));
    expect(taken(r)).toEqual(['modify:top/d150/f3.txt']);
    expect(conflicts(r)).toEqual([]);
    expect(types).not.toContain('blob');
    // Root and `top` on the three sides, plus the one differing folder on two: 8 trees at most
    // (12 allows slack); the 200 folders are never walked.
    expect(repo.stats.objectReads).toBeLessThanOrEqual(12);
    expect(types.filter((type) => type === 'tree').length).toBeLessThanOrEqual(12);
  });
});
