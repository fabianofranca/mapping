// @vitest-environment node
import { afterAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import {
  AHEAD_CAP,
  countAhead,
  createAheadCounter,
  findMergeBase,
  isAncestor,
  touchesProject,
  uniqueCommits,
  type MergeBaseResult,
} from '../../src/storage/git/mergeBase';
import { GitFixture } from '../support/gitFixture';

// The merge base and the ahead counts of the git writer (decision 19 of stage #4763), checked
// against the real `git merge-base --all`, `git rev-list --count` and `git merge-base
// --is-ancestor` on small histories, and against a read budget on a long one (decision 33).

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));

const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

function newFixture(): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  return fixture;
}

async function open(fixture: GitFixture): Promise<GitRepo> {
  const result = await openGitRepo(await fixture.toMemory(), { inflate });
  if (result.status !== 'ok') throw new Error('not ok');
  return result.repo;
}

function gitBases(fixture: GitFixture, a: string, b: string): string[] {
  try {
    return fixture.git('merge-base', '--all', a, b).split('\n').filter(Boolean).sort();
  } catch {
    return [];
  }
}

function gitIsAncestor(fixture: GitFixture, a: string, b: string): boolean {
  try {
    fixture.git('merge-base', '--is-ancestor', a, b);
    return true;
  } catch {
    return false;
  }
}

function expected(bases: string[]): MergeBaseResult {
  if (bases.length === 0) return { kind: 'none' };
  if (bases.length === 1) return { kind: 'base', hash: bases[0] as string };
  return { kind: 'multiple', hashes: bases };
}

function normalized(result: MergeBaseResult): MergeBaseResult {
  return result.kind === 'multiple'
    ? { kind: 'multiple', hashes: [...result.hashes].sort() }
    : result;
}

function allCommits(fixture: GitFixture): string[] {
  return fixture.git('rev-list', '--all').split('\n').filter(Boolean);
}

// ------------------------------------------------------------------------------------- fixtures

function linear(): GitFixture {
  const f = newFixture();
  f.commit('c1', { 'a.txt': '1' });
  f.commit('c2', { 'a.txt': '2' });
  f.commit('c3', { 'a.txt': '3' });
  return f;
}

function branched(): GitFixture {
  const f = newFixture();
  f.commit('c0', { 'a.txt': '0' });
  f.git('checkout', '-q', '-b', 'side');
  f.commit('s1', { 's.txt': '1' });
  f.commit('s2', { 's.txt': '2' });
  f.git('checkout', '-q', 'main');
  f.commit('m1', { 'm.txt': '1' });
  return f;
}

function mergedThenDiverged(): GitFixture {
  const f = branched();
  f.merge('side', 'merge side');
  f.git('checkout', '-q', 'side');
  f.commit('s3', { 's.txt': '3' });
  f.git('checkout', '-q', 'main');
  f.commit('m2', { 'm.txt': '2' });
  return f;
}

/** Two merges of the same two lines: `main` and `side` both have two best common ancestors. */
function crissCross(): GitFixture {
  const f = newFixture();
  f.commit('c0', { 'a.txt': '0' });
  f.git('checkout', '-q', '-b', 'side');
  f.commit('s1', { 's.txt': '1' });
  f.git('checkout', '-q', 'main');
  f.commit('m1', { 'm.txt': '1' });
  f.git('branch', 'm1');
  f.merge('side', 'merge side into main');
  f.git('checkout', '-q', 'side');
  f.merge('m1', 'merge main into side');
  return f;
}

function unrelated(): GitFixture {
  const f = newFixture();
  f.commit('c1', { 'a.txt': '1' });
  f.commit('c2', { 'a.txt': '2' });
  f.git('checkout', '-q', '--orphan', 'other');
  f.git('rm', '-rfq', '.');
  f.commit('o1', { 'o.txt': '1' });
  f.commit('o2', { 'o.txt': '2' });
  return f;
}

const HISTORIES: [string, () => GitFixture][] = [
  ['linear', linear],
  ['branched', branched],
  ['merged then diverged', mergedThenDiverged],
  ['criss-cross', crissCross],
  ['unrelated', unrelated],
];

// ------------------------------------------------------------------------------- against real git

describe('findMergeBase equals git merge-base --all', () => {
  for (const [name, build] of HISTORIES) {
    it(`gives git's answer for every pair of commits of the ${name} history`, async () => {
      const fixture = build();
      const repo = await open(fixture);
      const commits = allCommits(fixture);
      for (const a of commits) {
        for (const b of commits) {
          const result = await findMergeBase(repo, a, b);
          expect(normalized(result), `${a} ${b}`).toEqual(
            expected(gitBases(fixture, a, b)),
          );
        }
      }
    }, 60_000);
  }

  it('finds the older commit when ours is ahead, theirs is ahead and when they are equal', async () => {
    const fixture = linear();
    const repo = await open(fixture);
    const [c3, , c1] = allCommits(fixture) as [string, string, string];
    expect(await findMergeBase(repo, c3, c1)).toEqual({ kind: 'base', hash: c1 });
    expect(await findMergeBase(repo, c1, c3)).toEqual({ kind: 'base', hash: c1 });
    expect(await findMergeBase(repo, c3, c3)).toEqual({ kind: 'base', hash: c3 });
  });

  it('reports a criss-cross as multiple bases, the two git finds', async () => {
    const fixture = crissCross();
    const repo = await open(fixture);
    const ours = fixture.git('rev-parse', 'main').trim();
    const theirs = fixture.git('rev-parse', 'side').trim();
    const bases = gitBases(fixture, ours, theirs);
    expect(bases).toHaveLength(2);
    expect(normalized(await findMergeBase(repo, ours, theirs))).toEqual({
      kind: 'multiple',
      hashes: bases,
    });
  });

  it('reports unrelated histories as none', async () => {
    const fixture = unrelated();
    const repo = await open(fixture);
    const main = fixture.git('rev-parse', 'main').trim();
    const other = fixture.git('rev-parse', 'other').trim();
    expect(await findMergeBase(repo, main, other)).toEqual({ kind: 'none' });
  });
});

describe('countAhead equals git rev-list --count', () => {
  for (const [name, build] of HISTORIES) {
    it(`counts every ordered pair of the ${name} history`, async () => {
      const fixture = build();
      const repo = await open(fixture);
      const commits = allCommits(fixture);
      for (const head of commits) {
        for (const tip of commits) {
          const count = Number(fixture.git('rev-list', '--count', `${head}..${tip}`));
          expect(await countAhead(repo, head, tip), `${head}..${tip}`).toEqual({
            count,
            capped: false,
          });
        }
      }
    }, 60_000);
  }

  it('stops at the cap: 1,200 commits ahead give {count: 1000, capped: true}', async () => {
    const fixture = newFixture();
    const first = fixture.commit('first', { 'f.txt': 'x' });
    fixture.bulkCommits(1200, (i) => ({ 'f.txt': String(i) }));
    const repo = await open(fixture);
    const tip = fixture.git('rev-parse', 'HEAD').trim();
    expect(AHEAD_CAP).toBe(1000);
    expect(await countAhead(repo, first, tip)).toEqual({ count: 1000, capped: true });
  }, 120_000);

  it('counts as git rev-list --count when a shared ancestor has a newer date than head (clock skew)', async () => {
    const fixture = newFixture();
    const tree = fixture.git('mktree').trim();
    const commitAt = (parents: string[], at: number, message: string): string =>
      execFileSync(
        'git',
        ['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', message],
        {
          cwd: fixture.dir,
          encoding: 'utf8',
          env: {
            PATH: process.env.PATH,
            HOME: fixture.dir,
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_AUTHOR_NAME: 'T',
            GIT_AUTHOR_EMAIL: 't@example.com',
            GIT_COMMITTER_NAME: 'T',
            GIT_COMMITTER_EMAIL: 't@example.com',
            GIT_AUTHOR_DATE: `@${at} +0000`,
            GIT_COMMITTER_DATE: `@${at} +0000`,
          },
        },
      ).trim();
    const root = commitAt([], 1_000_000_000, 'root');
    const shared = commitAt([root], 1_000_100_000, 'shared, dated in the future');
    const head = commitAt([shared], 1_000_005_000, 'head');
    const tip = commitAt([shared], 1_000_050_000, 'tip');
    fixture.git('update-ref', 'refs/heads/main', head);
    const repo = await open(fixture);
    const real = Number(fixture.git('rev-list', '--count', `${head}..${tip}`).trim());
    expect(real).toBe(1);
    expect(await countAhead(repo, head, tip)).toEqual({ count: real, capped: false });
  });

  it('is not capped when the count is exactly the cap, and is when it is one more', async () => {
    const fixture = newFixture();
    const first = fixture.commit('first', { 'f.txt': 'x' });
    const commits = fixture.bulkCommits(6, (i) => ({ 'f.txt': String(i) }));
    const repo = await open(fixture);
    const tip = commits[5] as string;
    expect(await countAhead(repo, first, tip, 6)).toEqual({ count: 6, capped: false });
    expect(await countAhead(repo, first, tip, 5)).toEqual({ count: 5, capped: true });
  });
});

describe('isAncestor equals git merge-base --is-ancestor', () => {
  for (const [name, build] of HISTORIES) {
    it(`answers every ordered pair of the ${name} history`, async () => {
      const fixture = build();
      const repo = await open(fixture);
      const commits = allCommits(fixture);
      for (const a of commits) {
        for (const b of commits) {
          expect(await isAncestor(repo, a, b), `${a} ${b}`).toBe(
            gitIsAncestor(fixture, a, b),
          );
        }
      }
    }, 60_000);
  }
});

describe('createAheadCounter', () => {
  it('counts per tip and reads each pair once', async () => {
    const fixture = branched();
    const repo = await open(fixture);
    const head = fixture.git('rev-parse', 'main').trim();
    const side = fixture.git('rev-parse', 'side').trim();
    const counter = createAheadCounter(repo, head);
    const expectedCount = Number(fixture.git('rev-list', '--count', `${head}..${side}`));
    expect(await counter(side)).toEqual({ count: expectedCount, capped: false });
    const reads = repo.stats.objectReads;
    const hits = repo.stats.cacheHits;
    expect(await counter(side)).toEqual({ count: expectedCount, capped: false });
    expect(repo.stats.objectReads).toBe(reads);
    expect(repo.stats.cacheHits).toBe(hits);
  });

  it('runs overlapping calls one after the other', async () => {
    const fixture = mergedThenDiverged();
    const repo = await open(fixture);
    const head = fixture.git('rev-parse', 'main').trim();
    const tips = allCommits(fixture);
    const counter = createAheadCounter(repo, head);
    const counts = await Promise.all(tips.map((tip) => counter(tip)));
    tips.forEach((tip, i) => {
      const count = Number(fixture.git('rev-list', '--count', `${head}..${tip}`));
      expect(counts[i]).toEqual({ count, capped: false });
    });
  });
});

// --------------------------------------------------------------------------------------- shallow

describe('a shallow clone', () => {
  /** `main` is a merge of two lines; a depth-2 clone has the merge and its two parents. */
  function source(): {
    fixture: GitFixture;
    merge: string;
    mainSide: string;
    side: string;
  } {
    const f = newFixture();
    f.commit('b0', { 'a.txt': '0' });
    f.git('checkout', '-q', '-b', 'side');
    const side = f.commit('s1', { 's.txt': '1' });
    f.git('checkout', '-q', 'main');
    f.commit('m1', { 'm.txt': '1' });
    const mainSide = f.commit('m2', { 'm.txt': '2' });
    const merge = f.merge('side', 'merge side');
    return { fixture: f, merge, mainSide, side };
  }

  it('answers shallow when the base is beyond the cut', async () => {
    const { fixture, mainSide, side } = source();
    const clone = fixture.shallowClone(2);
    fixtures.push(clone);
    const repo = await open(clone);
    expect(repo.shallow.size).toBeGreaterThan(0);
    expect(await findMergeBase(repo, mainSide, side)).toEqual({ kind: 'shallow' });
  });

  it('answers the base, as git does, when it is inside the clone', async () => {
    const { fixture, merge, side } = source();
    const clone = fixture.shallowClone(2);
    fixtures.push(clone);
    const repo = await open(clone);
    expect(gitBases(clone, merge, side)).toEqual([side]);
    expect(await findMergeBase(repo, merge, side)).toEqual({ kind: 'base', hash: side });
    expect(await findMergeBase(repo, side, merge)).toEqual({ kind: 'base', hash: side });
  });

  it('answers shallow when a commit is not in the repository', async () => {
    const { fixture, merge, side } = source();
    const clone = fixture.shallowClone(2);
    fixtures.push(clone);
    const repo = await open(clone);
    const missing = 'f'.repeat(40);
    expect(await findMergeBase(repo, merge, missing)).toEqual({ kind: 'shallow' });
    expect(await findMergeBase(repo, missing, side)).toEqual({ kind: 'shallow' });
  });
});

// ---------------------------------------------------------------------------------- read budget

describe('the read budget (decision 33)', () => {
  const COMMITS = 2000;

  async function diverged(): Promise<{
    repo: GitRepo;
    types: string[];
    main: string;
    side: string;
    base: string;
  }> {
    const fixture = newFixture();
    fixture.bulkCommits(COMMITS, (i) => ({
      [`dir${i % 20}/file.txt`]: String(i),
      'docs/n.txt': String(i),
    }));
    const base = fixture.git('rev-parse', 'HEAD').trim();
    fixture.git('checkout', '-q', '-b', 'side');
    for (let i = 0; i < 3; i++) fixture.commit(`s${i}`, { 'side.txt': String(i) });
    fixture.git('checkout', '-q', 'main');
    for (let i = 0; i < 2; i++) fixture.commit(`m${i}`, { 'main.txt': String(i) });
    const repo = await open(fixture);
    const types: string[] = [];
    const original = repo.readObject.bind(repo);
    vi.spyOn(repo, 'readObject').mockImplementation(async (hash) => {
      const object = await original(hash);
      if (object) types.push(object.type);
      return object;
    });
    return {
      repo,
      types,
      main: fixture.git('rev-parse', 'main').trim(),
      side: fixture.git('rev-parse', 'side').trim(),
      base,
    };
  }

  // 5 commits on the two sides, the base, and one parent of the base that ends the walk.
  const BOUND = 8;

  it('findMergeBase reads only the commits near the tips, never a tree or a blob', async () => {
    const { repo, types, main, side, base } = await diverged();
    expect(await findMergeBase(repo, main, side)).toEqual({ kind: 'base', hash: base });
    expect(types.length).toBeGreaterThan(0);
    expect(types.every((type) => type === 'commit')).toBe(true);
    expect(repo.stats.objectReads).toBeLessThanOrEqual(BOUND);
    expect(repo.stats.objectReads).toBeLessThan(COMMITS / 100);
  }, 120_000);

  it('countAhead reads only the commits near the tips, never a tree or a blob', async () => {
    const { repo, types, main, side } = await diverged();
    expect(await countAhead(repo, main, side)).toEqual({ count: 3, capped: false });
    expect(types.length).toBeGreaterThan(0);
    expect(types.every((type) => type === 'commit')).toBe(true);
    expect(repo.stats.objectReads).toBeLessThanOrEqual(BOUND);
  }, 120_000);

  it('isAncestor reads only commits', async () => {
    const { repo, types, main, base } = await diverged();
    expect(await isAncestor(repo, base, main)).toBe(true);
    expect(types.every((type) => type === 'commit')).toBe(true);
    expect(repo.stats.objectReads).toBeLessThanOrEqual(BOUND);
  }, 120_000);
});

// ------------------------------------------------------------------------------ touchesProject

describe('touchesProject', () => {
  async function history() {
    const f = newFixture();
    const c1 = f.commit('c1', { 'apps/p/mapping.json': '1', 'docs/x.txt': '1' });
    const c2 = f.commit('c2', { 'docs/x.txt': '2' });
    const c3 = f.commit('c3', { 'apps/p/mapping.json': '3' });
    const c4 = f.commit('c4', { 'apps/q/mapping.json': '1' });
    const c5 = f.commit('c5', { 'apps/q/mapping.json': null });
    return { repo: await open(f), c1, c2, c3, c4, c5 };
  }

  it('is true when the project folder changed between the base and the tip', async () => {
    const { repo, c1, c2, c3 } = await history();
    expect(await touchesProject(repo, c1, c3, ['apps', 'p'])).toBe(true);
    expect(await touchesProject(repo, c2, c3, ['apps', 'p'])).toBe(true);
  });

  it('is false when only something else changed', async () => {
    const { repo, c1, c2 } = await history();
    expect(await touchesProject(repo, c1, c2, ['apps', 'p'])).toBe(false);
    expect(await touchesProject(repo, c1, c1, ['apps', 'p'])).toBe(false);
  });

  it('is true when the folder exists on one side only, false when on neither', async () => {
    const { repo, c3, c4, c5 } = await history();
    expect(await touchesProject(repo, c3, c4, ['apps', 'q'])).toBe(true);
    expect(await touchesProject(repo, c4, c5, ['apps', 'q'])).toBe(true);
    expect(await touchesProject(repo, c3, c5, ['apps', 'q'])).toBe(false);
  });

  it('with no base, is true when the tip has the folder', async () => {
    const { repo, c3, c5 } = await history();
    expect(await touchesProject(repo, null, c3, ['apps', 'p'])).toBe(true);
    expect(await touchesProject(repo, null, c5, ['apps', 'q'])).toBe(false);
  });
});

describe('uniqueCommits', () => {
  function revList(fixture: GitFixture, tip: string, others: string[]): string[] {
    return fixture
      .git('rev-list', tip, '--not', ...others)
      .split('\n')
      .filter(Boolean);
  }

  it('equals git rev-list on linear, branched and merged histories', async () => {
    const f = newFixture();
    f.commit('c1', { a: '1' });
    f.git('branch', 'side');
    f.commit('c2', { a: '2' });
    f.git('switch', '-q', 'side');
    f.commit('s1', { s: '1' });
    f.commit('s2', { s: '2' });
    f.git('switch', '-q', 'main');
    f.git('branch', 'old', 'main');
    f.merge('side', 'merge side');
    f.git('branch', 'merged');
    f.commit('c3', { a: '3' });
    const repo = await open(f);
    const hash = (name: string) => f.git('rev-parse', name).trim();
    const cases: Array<[string, string[]]> = [
      ['main', ['side']],
      ['side', ['main']],
      ['main', ['side', 'old']],
      ['merged', ['main']],
      ['main', ['merged']],
      ['main', []],
      ['old', ['side', 'merged']],
    ];
    for (const [tip, others] of cases) {
      const result = await uniqueCommits(repo, others.map(hash), hash(tip));
      expect(result.commits, `${tip} --not ${others.join(' ')}`).toEqual(
        revList(f, tip, others),
      );
      expect(result.capped).toBe(false);
      expect(result.cut).toBe(false);
    }
  });

  it('stops at the cap and says so', async () => {
    const f = newFixture();
    f.commit('base', { a: '0' });
    f.git('branch', 'other');
    f.bulkCommits(30, (i) => ({ a: String(i) }));
    const repo = await open(f);
    const other = f.git('rev-parse', 'other').trim();
    const tip = f.git('rev-parse', 'main').trim();
    const all = revList(f, 'main', ['other']);
    const result = await uniqueCommits(repo, [other], tip, 10);
    expect(result).toMatchObject({ capped: true });
    expect(result.commits).toEqual(all.slice(0, 10));
    expect((await uniqueCommits(repo, [other], tip, 30)).capped).toBe(false);
  });

  it('is empty for a tip the others already reach, and reads commits only', async () => {
    const f = newFixture();
    f.commit('c1', { a: '1' });
    f.commit('c2', { a: '2' });
    const repo = await open(f);
    const head = f.git('rev-parse', 'HEAD').trim();
    const before = repo.stats.objectReads;
    const result = await uniqueCommits(repo, [head], head);
    expect(result).toEqual({ commits: [], capped: false, cut: false });
    expect(repo.stats.objectReads - before).toBeLessThanOrEqual(2);
  });

  it('reports a walk cut by a shallow clone as cut', async () => {
    const f = newFixture();
    for (let i = 0; i < 5; i++) f.commit(`c${i}`, { a: String(i) });
    const clone = f.shallowClone(2);
    fixtures.push(clone);
    const repo = await open(clone);
    const tip = clone.git('rev-parse', 'HEAD').trim();
    const result = await uniqueCommits(repo, [], tip);
    expect(result.commits).toEqual(revList(clone, 'HEAD', []));
    expect(result.cut).toBe(true);
    // Another tip reaching the boundary commit makes it not unique, and nothing is cut.
    const parent = clone.git('rev-parse', 'HEAD~1').trim();
    expect((await uniqueCommits(repo, [parent], tip)).cut).toBe(false);
  });

  it('counts a missing parent as cut', async () => {
    const f = newFixture();
    const c1 = f.commit('c1', { a: '1' });
    f.commit('c2', { a: '2' });
    const repo = await open(f);
    const stub = new Proxy(repo, {
      get: (target, key, receiver) =>
        key === 'readCommit'
          ? async (hash: string) => (hash === c1 ? null : target.readCommit(hash))
          : Reflect.get(target, key, receiver),
    });
    const tip = f.git('rev-parse', 'HEAD').trim();
    const result = await uniqueCommits(stub, [], tip);
    expect(result.cut).toBe(true);
    expect(result.commits).toEqual([tip]);
  });
});
