// @vitest-environment node
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inflateSync } from 'node:zlib';
import { createHistoryWalk } from '../../src/storage/git/history';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import { GitFixture } from '../support/gitFixture';

// The read budget of decision 15 of stage #3219: listing the first page of a long history reads at
// most the commits plus the trees of the path's segments for each, and no blob. The test counts
// object reads, never time.

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const COMMITS = 2000;
const PROJECT_EVERY = 40;

const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

async function longHistory(): Promise<{ repo: GitRepo; fixture: GitFixture }> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  fixture.bulkCommits(COMMITS, (i): Record<string, string | null> =>
    i % PROJECT_EVERY === 0
      ? { 'apps/projeto/mapping.json': `{"i":${i}}`, 'docs/n.txt': String(i) }
      : { 'docs/n.txt': String(i) },
  );
  const result = await openGitRepo(await fixture.toMemory(), { inflate });
  if (result.status !== 'ok') throw new Error('not ok');
  return { repo: result.repo, fixture };
}

describe('the read budget of the first page (decision 15)', () => {
  it('lists 50 rows out of 2,000 commits within commits × (1 + path trees) reads and no blob', async () => {
    const { repo } = await longHistory();
    const types: string[] = [];
    const original = repo.readObject.bind(repo);
    vi.spyOn(repo, 'readObject').mockImplementation(async (hash) => {
      const object = await original(hash);
      if (object) types.push(object.type);
      return object;
    });

    const path = ['apps', 'projeto'];
    const page = await createHistoryWalk(repo, path).nextPage(50);
    expect(page.entries).toHaveLength(COMMITS / PROJECT_EVERY);
    expect(page.done).toBe(true);

    // Every commit once, and for each: the root tree and the trees of the path's segments but the
    // last (the last segment is an entry of its parent tree, not a tree to read).
    const budget = COMMITS * (1 + path.length);
    expect(repo.stats.objectReads).toBeLessThanOrEqual(budget);
    expect(types.filter((type) => type === 'commit').length).toBe(COMMITS);
    expect(types).not.toContain('blob');
    expect(types).not.toContain('tag');
  }, 120_000);

  it('a skipped commit costs its commit and the trees up to the project folder, nothing more', async () => {
    const { repo } = await longHistory();
    // Only the first 200 commits: the walk below stops after one page of 3 rows.
    const walk = createHistoryWalk(repo, ['apps', 'projeto']);
    const before = repo.stats.objectReads;
    const page = await walk.nextPage(3);
    expect(page.entries).toHaveLength(3);
    const reads = repo.stats.objectReads - before;
    // 3 rows need about 3 × PROJECT_EVERY commits; each is 1 commit + 2 trees at most.
    expect(reads).toBeLessThanOrEqual((3 * PROJECT_EVERY + 2) * 3);
  }, 120_000);

  it('a second page does not read again what the first one read', async () => {
    const { repo } = await longHistory();
    const walk = createHistoryWalk(repo, ['apps', 'projeto']);
    await walk.nextPage(20);
    const afterFirst = repo.stats.objectReads;
    await walk.nextPage(20);
    // The second page reads only new commits: it never goes over the 2,000-commit budget in total.
    expect(repo.stats.objectReads).toBeLessThanOrEqual(COMMITS * 3);
    expect(repo.stats.objectReads).toBeGreaterThan(afterFirst);
  }, 120_000);
});
