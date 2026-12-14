// @vitest-environment node
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import type { GitWriteRefusal } from '../../src/storage/git/errors';
import {
  planSwitch,
  type SwitchPlan,
  type SwitchPlanResult,
} from '../../src/storage/git/switchPlan';
import { GitFixture } from '../support/gitFixture';
import { chromeGitPolicy } from '../support/chromeGitPolicy';

// The switch plan (decisions 4 and 10 to 13 of stage #5063): what a switch to a branch would write,
// what blocks "Take the changes along", what is in the way and what refuses. Every fixture is real
// git: the plan is compared with `git switch` run on a copy of the same repository.

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const PROJECT = ['proj'];

const cleanups: string[] = [];
const fixtures: GitFixture[] = [];
afterAll(() => {
  fixtures.forEach((f) => f.remove());
  cleanups.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function newFixture(): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  return fixture;
}

/** Writes in the working tree directly (not committed). */
function put(f: GitFixture, path: string, content: string): void {
  mkdirSync(dirname(join(f.dir, path)), { recursive: true });
  writeFileSync(join(f.dir, path), content);
}

interface Outcome {
  readonly result: SwitchPlanResult;
  /** Did `git switch` succeed on a copy of the repository? */
  readonly git: boolean;
  /** `git status --porcelain` on the copy after `git switch` ran, `null` when it failed. */
  readonly after: string | null;
}

async function planFor(
  f: GitFixture,
  target = 'feature',
  options: { onCopy?: (copy: GitFixture) => void; maxFileBytes?: number } = {},
): Promise<Outcome> {
  const copyDir = mkdtempSync(join(tmpdir(), 'mapping-switch-'));
  cleanups.push(copyDir);
  cpSync(f.dir, copyDir, { recursive: true });
  const copy = new GitFixture({ existingDir: copyDir });
  options.onCopy?.(copy);
  let git = true;
  let after: string | null = null;
  try {
    copy.git('switch', '-q', target);
    after = copy.git('status', '--porcelain');
  } catch {
    git = false;
  }
  const root = await f.toMemory();
  const commit = f.git('rev-parse', `refs/heads/${target}`).trim();
  const result = await planSwitch({
    root,
    target: { branch: target, commit },
    project: PROJECT,
    inflate,
    ...(options.maxFileBytes === undefined ? {} : { maxFileBytes: options.maxFileBytes }),
  });
  return { result, git, after };
}

function okPlan(outcome: Outcome): SwitchPlan {
  if (!outcome.result.ok) throw new Error(`refused: ${JSON.stringify(outcome.result)}`);
  return outcome.result.plan;
}

function refusal(outcome: Outcome): GitWriteRefusal {
  if (outcome.result.ok) throw new Error('expected a refusal');
  return outcome.result.refusal;
}

/** `main` with a.txt, b.txt and the project; `feature` changes b.txt, adds c.txt, deletes d.txt. */
function twoBranches(f: GitFixture): void {
  f.commit('base', {
    'a.txt': 'a\n',
    'b.txt': 'b\n',
    'd.txt': 'd\n',
    'proj/mapping.json': '{}',
  });
  f.git('switch', '-q', '-c', 'feature');
  f.commit('feature', { 'b.txt': 'b feature\n', 'c.txt': 'c\n', 'd.txt': null });
  f.git('switch', '-q', 'main');
}

describe('planSwitch of a remote-only target (E1, decision 23)', () => {
  it('refuses it as config-write: a branch from a remote needs a .git/config write', async () => {
    const f = newFixture();
    twoBranches(f);
    f.git('update-ref', 'refs/remotes/origin/from-remote', 'refs/heads/feature');
    const calls: string[] = [];
    const root = chromeGitPolicy(await f.toMemory(), [], false, calls);
    const result = await planSwitch({
      root,
      target: {
        branch: 'from-remote',
        commit: f.git('rev-parse', 'refs/heads/feature').trim(),
        remote: 'origin',
      },
      project: PROJECT,
      inflate,
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'config-write' },
    });
    expect(calls).toEqual([]);
  });
});

describe('planSwitch against git switch', () => {
  it('lists what the target changed and allows take-along on a clean tree', async () => {
    const f = newFixture();
    twoBranches(f);
    const out = await planFor(f);
    const plan = okPlan(out);
    expect(out.git).toBe(true);
    expect(plan.choices).toEqual({ takeAlong: true, discard: true });
    expect(plan.paths.map((p) => [p.path, p.change])).toEqual([
      ['b.txt', 'modify'],
      ['c.txt', 'add'],
      ['d.txt', 'delete'],
    ]);
    expect(plan.uncommitted).toEqual([]);
    expect(plan.blocking).toEqual([]);
    expect(plan.inTheWay).toEqual([]);
    expect(plan.projectInTarget).toBe(true);
  });

  it('carries a modified file the target does not change', async () => {
    const f = newFixture();
    twoBranches(f);
    put(f, 'a.txt', 'a edited\n');
    const out = await planFor(f);
    const plan = okPlan(out);
    expect(out.git).toBe(true);
    expect(plan.choices.takeAlong).toBe(true);
    expect(plan.uncommitted.map((u) => u.path)).toEqual(['a.txt']);
    expect(plan.blocking).toEqual([]);
  });

  it('carries a staged file the target does not change', async () => {
    const f = newFixture();
    twoBranches(f);
    put(f, 'a.txt', 'a staged\n');
    f.git('add', 'a.txt');
    const out = await planFor(f);
    const plan = okPlan(out);
    expect(out.git).toBe(true);
    expect(plan.choices.takeAlong).toBe(true);
    expect(plan.uncommitted).toEqual([
      expect.objectContaining({ path: 'a.txt', staged: 'modified' }),
    ]);
  });

  it.each([
    ['modified', 'b.txt', (f: GitFixture) => put(f, 'b.txt', 'b edited\n'), false],
    [
      'staged',
      'b.txt',
      (f: GitFixture) => {
        put(f, 'b.txt', 'b staged\n');
        f.git('add', 'b.txt');
      },
      true,
    ],
    ['staged deletion', 'b.txt', (f: GitFixture) => f.git('rm', '-q', 'b.txt'), true],
    [
      'staged addition the target also adds',
      'c.txt',
      (f: GitFixture) => {
        put(f, 'c.txt', 'mine\n');
        f.git('add', 'c.txt');
      },
      true,
    ],
  ])(
    'refuses take-along for a %s file the target changes, as git does',
    async (_name, path, change, staged) => {
      const f = newFixture();
      twoBranches(f);
      change(f);
      const out = await planFor(f);
      const plan = okPlan(out);
      expect(out.git).toBe(false);
      expect(plan.choices.takeAlong).toBe(false);
      expect(plan.blocking.map((b) => b.path)).toEqual([path]);
      expect(Boolean(plan.blocking[0]?.staged)).toBe(staged);
      // Discarding is still possible: nothing untracked stands in the way of the write.
      expect(plan.choices.discard).toBe(true);
    },
  );

  it('blocks take-along for a file deleted in the folder that the target changes (stricter than git)', async () => {
    const f = newFixture();
    twoBranches(f);
    rmSync(join(f.dir, 'b.txt'));
    const plan = okPlan(await planFor(f));
    expect(plan.choices).toEqual({ takeAlong: false, discard: true });
    expect(plan.blocking).toEqual([{ path: 'b.txt', staged: null, worktree: 'deleted' }]);
  });

  it('names an untracked file where the target modifies a file the index dropped (git rm --cached)', async () => {
    const f = newFixture();
    twoBranches(f);
    f.git('rm', '-q', '--cached', 'b.txt');
    const out = await planFor(f);
    const plan = okPlan(out);
    expect(out.git).toBe(false);
    expect(plan.inTheWay).toEqual(['b.txt']);
    expect(plan.choices).toEqual({ takeAlong: false, discard: false });
  });

  it('names an empty folder where the target adds a file as in the way', async () => {
    const f = newFixture();
    twoBranches(f);
    mkdirSync(join(f.dir, 'c.txt'));
    const plan = okPlan(await planFor(f));
    expect(plan.inTheWay).toEqual(['c.txt']);
    expect(plan.choices.discard).toBe(false);
  });

  it('does not let a big file the switch does not write refuse the plan', async () => {
    const f = newFixture();
    twoBranches(f);
    put(f, 'big.bin', 'x'.repeat(5000));
    f.git('add', 'big.bin');
    f.git('commit', '-q', '-m', 'big');
    f.git('switch', '-q', '-c', 'feature2');
    f.commit('feature2', { 'b.txt': 'b feature2\n' });
    f.git('switch', '-q', 'main');
    // Make its stat differ from the index so the plan would have to hash it.
    put(f, 'big.bin', 'y'.repeat(5000));
    const out = await planFor(f, 'feature2', { maxFileBytes: 1000 });
    const plan = okPlan(out);
    expect(plan.unchecked).toEqual(['big.bin']);
    expect(plan.choices.takeAlong).toBe(true);
    // A big file the switch writes still refuses.
    put(f, 'b.txt', 'z\n');
    const writes = await planFor(f, 'feature2', { maxFileBytes: 1 });
    expect(refusal(writes)).toMatchObject({ reason: 'too-large', path: 'b.txt' });
  });

  it('names an untracked file where the target adds one as in the way, for every choice', async () => {
    const f = newFixture();
    twoBranches(f);
    put(f, 'c.txt', 'untracked\n');
    const out = await planFor(f);
    const plan = okPlan(out);
    expect(out.git).toBe(false);
    expect(plan.inTheWay).toEqual(['c.txt']);
    expect(plan.choices).toEqual({ takeAlong: false, discard: false });
  });

  it('names a folder where the target adds a file, and a file where it adds a folder', async () => {
    const f = newFixture();
    f.commit('base', { 'a.txt': 'a\n', 'proj/mapping.json': '{}' });
    f.git('switch', '-q', '-c', 'feature');
    f.commit('feature', { 'c.txt': 'c\n', 'dir/inner.txt': 'i\n' });
    f.git('switch', '-q', 'main');
    put(f, 'c.txt/under.txt', 'a folder where a file comes\n');
    put(f, 'dir', 'a file where a folder comes\n');
    const out = await planFor(f);
    const plan = okPlan(out);
    expect(out.git).toBe(false);
    expect(plan.inTheWay).toEqual(['c.txt', 'dir']);
    expect(plan.choices.discard).toBe(false);
  });

  it('refuses an ignored file in the way, though git overwrites it', async () => {
    const f = newFixture();
    f.commit('base', {
      '.gitignore': '*.log\n',
      'a.txt': 'a\n',
      'proj/mapping.json': '{}',
    });
    f.git('switch', '-q', '-c', 'feature');
    put(f, 'x.log', 'tracked there\n');
    f.git('add', '-f', 'x.log');
    f.git('commit', '-q', '-m', 'feature');
    f.git('switch', '-q', 'main');
    put(f, 'x.log', 'ignored here\n');
    const out = await planFor(f);
    expect(out.git).toBe(true);
    expect(okPlan(out).inTheWay).toEqual(['x.log']);
    expect(okPlan(out).choices).toEqual({ takeAlong: false, discard: false });
  });

  it('does not call an untracked file elsewhere in the way', async () => {
    const f = newFixture();
    twoBranches(f);
    put(f, 'notes.txt', 'mine\n');
    const out = await planFor(f);
    expect(out.git).toBe(true);
    expect(okPlan(out).inTheWay).toEqual([]);
    expect(okPlan(out).choices.takeAlong).toBe(true);
    expect(okPlan(out).uncommitted).toEqual([]);
  });

  it('refuses a path that is a file in one branch and a folder in the other', async () => {
    const f = newFixture();
    f.commit('base', { x: 'file\n', 'proj/mapping.json': '{}' });
    f.git('switch', '-q', '-c', 'feature');
    f.commit('feature', { x: null, 'x/y.txt': 'in a folder\n' });
    f.git('switch', '-q', 'main');
    const out = await planFor(f);
    expect(refusal(out)).toEqual({
      kind: 'unsupported-write',
      reason: 'file-folder',
      path: 'x',
    });
  });

  it('says the project is not in a target without its mapping.json', async () => {
    const f = newFixture();
    f.commit('base', { 'a.txt': 'a\n', 'proj/mapping.json': '{}' });
    f.git('switch', '-q', '-c', 'feature');
    f.commit('feature', { 'proj/mapping.json': null, 'a.txt': 'a2\n' });
    f.git('switch', '-q', '-c', 'bare', 'main');
    f.commit('bare', { 'proj/mapping.json': null, 'proj/other.txt': 'x\n' });
    f.git('switch', '-q', 'main');
    expect(okPlan(await planFor(f, 'feature')).projectInTarget).toBe(false);
    expect(okPlan(await planFor(f, 'bare')).projectInTarget).toBe(false);
    f.git('branch', 'same', 'main');
    expect(okPlan(await planFor(f, 'same')).projectInTarget).toBe(true);
  });
});

describe('planSwitch refuses what the browser cannot write', () => {
  const makers: Array<[string, string, (f: GitFixture) => void]> = [
    [
      'lfs',
      'filter',
      (f) => put(f, 'big.bin', 'version https://git-lfs.github.com/spec/v1\n'),
    ],
    ['symlink', 'symlink', (f) => symlinkSync('changed.txt', join(f.dir, 'link'))],
    [
      'executable',
      'executable',
      (f) => {
        put(f, 'run.sh', '#!/bin/sh\n');
        chmodSync(join(f.dir, 'run.sh'), 0o755);
      },
    ],
    [
      'submodule',
      'submodule',
      (f) => {
        const head = f.git('rev-parse', 'HEAD').trim();
        mkdirSync(join(f.dir, 'sub'));
        f.git('update-index', '--add', '--cacheinfo', `160000,${head},sub`);
      },
    ],
  ];

  it.each(makers)('refuses a %s the target writes', async (_name, reason, make) => {
    // The special entry exists only on the target: the switch would write it.
    const f = newFixture();
    f.commit('base', {
      '.gitattributes': '*.bin filter=lfs diff=lfs merge=lfs -text\n',
      'changed.txt': '1\n',
      'proj/mapping.json': '{}',
    });
    f.git('switch', '-q', '-c', 'feature');
    make(f);
    writeFileSync(join(f.dir, 'changed.txt'), '2\n');
    f.git('add', '-A');
    f.git('commit', '-q', '-m', 'feature');
    f.git('switch', '-q', 'main');
    const out = await planFor(f);
    expect(refusal(out)).toMatchObject({ kind: 'unsupported-write', reason });
  });

  it.each(makers)(
    'does not refuse a %s the switch does not touch',
    async (_name, _reason, make) => {
      const f = newFixture();
      f.commit('base', {
        '.gitattributes': '*.bin filter=lfs diff=lfs merge=lfs -text\n',
        'changed.txt': '1\n',
        'proj/mapping.json': '{}',
      });
      make(f);
      f.git('add', '-A');
      f.git('commit', '-q', '-m', 'special');
      f.git('switch', '-q', '-c', 'feature');
      writeFileSync(join(f.dir, 'changed.txt'), '2\n');
      f.git('add', '-A');
      f.git('commit', '-q', '-m', 'feature');
      f.git('switch', '-q', 'main');
      const out = await planFor(f);
      expect(okPlan(out).paths.map((p) => p.path)).toEqual(['changed.txt']);
      expect(okPlan(out).choices.takeAlong).toBe(true);
    },
  );
});

describe('planSwitch checks the mode the file has now too', () => {
  it('refuses a symbolic link the target replaces with a plain file', async () => {
    const f = newFixture();
    f.commit('base', { 'real.txt': 'r\n', 'proj/mapping.json': '{}' });
    symlinkSync('real.txt', join(f.dir, 'link'));
    f.git('add', '-A');
    f.git('commit', '-q', '-m', 'link');
    f.git('switch', '-q', '-c', 'feature');
    rmSync(join(f.dir, 'link'));
    f.commit('plain', { link: 'plain now\n' });
    f.git('switch', '-q', 'main');
    expect(refusal(await planFor(f))).toMatchObject({ reason: 'symlink', path: 'link' });
  });
});

describe('planSwitch refuses the state of the repository', () => {
  it('refuses a branch checked out in a linked worktree, as git does', async () => {
    const f = newFixture();
    twoBranches(f);
    const base = mkdtempSync(join(tmpdir(), 'mapping-wt-'));
    cleanups.push(base);
    f.git('worktree', 'add', '-q', join(base, 'wt'), 'feature');
    const out = await planFor(f);
    expect(out.git).toBe(false);
    expect(refusal(out)).toMatchObject({
      kind: 'unsupported-write',
      reason: 'checked-out-elsewhere',
    });
  });

  it('refuses a branch a linked worktree is rebasing, as git does', async () => {
    const f = newFixture();
    twoBranches(f);
    const base = mkdtempSync(join(tmpdir(), 'mapping-wt-'));
    cleanups.push(base);
    const linked = join(base, 'wt');
    f.git('worktree', 'add', '-q', linked, 'feature');
    const wt = new GitFixture({ existingDir: linked });
    wt.git('checkout', '-q', '--detach');
    // What a stopped `git rebase` of `feature` leaves in the worktree's own git folder.
    const gitDir = wt.git('rev-parse', '--absolute-git-dir').trim();
    mkdirSync(join(gitDir, 'rebase-merge'));
    writeFileSync(join(gitDir, 'rebase-merge', 'head-name'), 'refs/heads/feature\n');
    const out = await planFor(f);
    expect(refusal(out)).toMatchObject({ reason: 'checked-out-elsewhere' });
  });

  it('refuses the branch that is already current', async () => {
    const f = newFixture();
    twoBranches(f);
    const out = await planFor(f, 'main');
    expect(refusal(out)).toMatchObject({ reason: 'current-branch' });
  });

  it('refuses with index.lock, as git does', async () => {
    const f = newFixture();
    twoBranches(f);
    writeFileSync(join(f.dir, '.git', 'index.lock'), '');
    const out = await planFor(f);
    expect(out.git).toBe(false);
    expect(refusal(out)).toMatchObject({ reason: 'index-lock' });
  });

  it('refuses a merge in progress', async () => {
    const f = newFixture();
    twoBranches(f);
    writeFileSync(
      join(f.dir, '.git', 'MERGE_HEAD'),
      `${f.git('rev-parse', 'feature').trim()}\n`,
    );
    const out = await planFor(f);
    expect(refusal(out)).toMatchObject({ reason: 'merge-in-progress' });
  });

  it('refuses a sparse checkout, as the other writes do', async () => {
    const f = newFixture();
    twoBranches(f);
    f.git('sparse-checkout', 'init', '--cone');
    const out = await planFor(f);
    expect(refusal(out)).toMatchObject({ reason: 'sparse-checkout' });
  });

  it('refuses a conflicted index', async () => {
    const f = newFixture();
    f.commit('base', { 'a.txt': '1\n', 'proj/mapping.json': '{}' });
    f.git('switch', '-q', '-c', 'other');
    f.commit('other', { 'a.txt': '2\n' });
    f.git('switch', '-q', 'main');
    f.commit('main', { 'a.txt': '3\n' });
    f.git('switch', '-q', '-c', 'feature', 'main~1');
    f.commit('feature', { 'z.txt': 'z\n' });
    f.git('switch', '-q', 'main');
    try {
      f.git('merge', '-q', 'other');
    } catch {
      // The conflict is what the fixture wants.
    }
    rmSync(join(f.dir, '.git', 'MERGE_HEAD'));
    const out = await planFor(f);
    expect(out.git).toBe(false);
    expect(refusal(out)).toMatchObject({ reason: 'unmerged', path: 'a.txt' });
  });
});

describe('planSwitch writes nothing and reads little', () => {
  it('leaves git status and the .git file list as they were', async () => {
    const f = newFixture();
    twoBranches(f);
    put(f, 'a.txt', 'edited\n');
    const root = await f.toMemory();
    const list = async (dir: typeof root, prefix = ''): Promise<string[]> => {
      const out: string[] = [];
      for await (const entry of dir.values()) {
        out.push(`${prefix}${entry.name}`);
        if (entry.kind === 'directory') {
          out.push(...(await list(entry as typeof root, `${prefix}${entry.name}/`)));
        }
      }
      return out.sort();
    };
    const before = await list(root);
    const modified = new Map([...root.modified].map(([name, ms]) => [name, ms] as const));
    const commit = f.git('rev-parse', 'feature').trim();
    await planSwitch({
      root,
      target: { branch: 'feature', commit },
      project: PROJECT,
      inflate,
    });
    expect(await list(root)).toEqual(before);
    expect(new Map(root.modified)).toEqual(modified);
    expect(f.git('status', '--porcelain')).toBe(' M a.txt\n');
  });

  it('reads no blob and only the trees that differ', async () => {
    const f = newFixture();
    const files: Record<string, string> = { 'proj/mapping.json': '{}' };
    for (let i = 0; i < 20; i++) files[`pkg${i}/f.txt`] = `${i}\n`;
    f.commit('base', files);
    f.git('switch', '-q', '-c', 'feature');
    f.commit('feature', { 'pkg3/f.txt': 'changed\n' });
    f.git('switch', '-q', 'main');
    const root = await f.toMemory();
    const commit = f.git('rev-parse', 'feature').trim();
    const plan = okPlan({
      result: await planSwitch({
        root,
        target: { branch: 'feature', commit },
        project: PROJECT,
        inflate,
      }),
      git: true,
      after: null,
    });
    // Two commits, the two root trees, the two `pkg3` trees and the project's folder on the target
    // side: no blob and none of the 19 trees that are equal.
    expect(plan.objectReads).toBeLessThanOrEqual(8);
    expect(plan.objectReads).toBeGreaterThan(0);
  });
});
