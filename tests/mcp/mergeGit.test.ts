import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deserialize,
  serialize,
  setMarkingRect,
  type Project,
  type Rect,
} from '../../src/model';
import { runMergeDriver } from '../../mcp/mergeDriver';
import { findSideCommits, type GitContext } from '../../mcp/mergeGit';
import { GitFixture } from '../support/gitFixture';
import { addStructured, structureBase } from '../support/structureLibrary';

// The merge driver reads each side's commit and library from git, read-only (stage #3231, MR2).
// Each test builds a real repository with the `git` CLI where `merge.mapping.driver` is a small
// capture script: it copies `%O %A %B %P` and the `GITHEAD_*` variables aside and exits 1. The test
// then runs `runMergeDriver` on the captured files with the repository as the working directory
// and the captured environment (the bundle is not needed).

const PROJECT = 'projects/demo/mapping.json';
const PROPOSALS = 'projects/demo/proposals';
const SPEC_DIR = 'projects/demo/specs/structure';
const FIXTURE_DIR = 'tests/fixtures/structure';
/** The one line a clean merge prints (exit 0). */
const MERGED =
  /^mapping-merge: projects\/demo\/mapping\.json: merged \d+ changes from theirs$/;
const NOW = new Date('2026-12-03T12:00:00.000Z');

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

const read = (path: string): string => readFileSync(join(FIXTURE_DIR, path), 'utf8');

/** The `structure` library files as the repository stores them (the spec and its components). */
function libraryFiles(version = 1): Record<string, string> {
  const spec = read('structure.spec.json').replace(
    '"version": 1,',
    `"version": ${version},`,
  );
  return {
    [`${SPEC_DIR}/structure.spec.json`]: spec,
    ...Object.fromEntries(
      ['panel', 'strip', 'tile'].map((id) => [
        `${SPEC_DIR}/components/${id}.json`,
        read(`components/${id}.json`),
      ]),
    ),
  };
}

const PANEL_1: Rect = { x: 40, y: 40, width: 400, height: 300 };
const PANEL_2: Rect = { x: 500, y: 40, width: 400, height: 300 };

/** Two panels in the container `I1`. */
function baseProject(): Project {
  let p = structureBase;
  p = addStructured(p, 'P1', 'panel', { rect: PANEL_1 });
  return addStructured(p, 'P2', 'panel', { rect: PANEL_2 });
}

/** Ours: moves the second panel. */
const movePanel = (p: Project): Project =>
  setMarkingRect(p, 'P2', { ...PANEL_2, y: 400 });

/** Theirs: adds a tile in the `left` slot of the first panel. */
const addTile = (p: Project): Project =>
  addStructured(p, 'T1', 'tile', { parentId: 'P1', slot: 'left' });

const withVersion = (p: Project, version: number): Project => ({
  ...p,
  specializations: p.specializations.map((s) => ({ ...s, version })),
});

interface Capture {
  readonly dir: string;
  readonly path: string;
  readonly env: NodeJS.ProcessEnv;
}

class Repo {
  readonly fixture = new GitFixture();
  private readonly captureDir = mkdtempSync(join(tmpdir(), 'mapping-capture-'));

  /** With `skipFirst`, the driver's first run merges nothing and exits 0 (ours stays), and only the next one is captured. */
  constructor(skipFirst = false) {
    folders.push(this.fixture.dir, this.captureDir);
    const script = join(this.captureDir, 'driver.sh');
    const out = join(this.captureDir, 'out');
    writeFileSync(
      script,
      [
        '#!/bin/sh',
        `mkdir -p "${out}"`,
        ...(skipFirst ? [`[ -e "${out}/seen" ] || { : > "${out}/seen"; exit 0; }`] : []),
        `cp "$1" "${out}/base"`,
        `cp "$2" "${out}/ours"`,
        `cp "$3" "${out}/theirs"`,
        `printf '%s' "$4" > "${out}/path"`,
        `env | grep '^GITHEAD_' > "${out}/githead" || true`,
        'exit 1',
        '',
      ].join('\n'),
    );
    this.fixture.git('config', 'merge.mapping.name', 'Mapping project merge');
    this.fixture.git('config', 'merge.mapping.driver', `sh "${script}" %O %A %B %P`);
    this.fixture.git('config', 'core.autocrlf', 'false');
  }

  get dir(): string {
    return this.fixture.dir;
  }

  commit(message: string, project: Project, libraryVersion = 1): string {
    return this.fixture.commit(message, {
      '.gitattributes': 'mapping.json merge=mapping\n',
      [PROJECT]: serialize(project),
      ...libraryFiles(libraryVersion),
    });
  }

  /** Runs a git command that is expected to stop at the conflict (the capture driver exits 1). */
  conflict(...args: string[]): void {
    try {
      this.fixture.git(...args);
    } catch {
      return;
    }
    throw new Error(`git ${args.join(' ')} did not stop at the conflict`);
  }

  /** What the capture driver saw, as the environment the real driver would have. */
  capture(): Capture {
    const dir = join(this.captureDir, 'out');
    const githead = existsSync(join(dir, 'githead'))
      ? readFileSync(join(dir, 'githead'), 'utf8')
      : '';
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' };
    for (const row of githead.split('\n').filter(Boolean)) {
      const at = row.indexOf('=');
      env[row.slice(0, at)] = row.slice(at + 1);
    }
    return { dir, path: readFileSync(join(dir, 'path'), 'utf8'), env };
  }

  /** The driver on the captured files, with the repository as git's working directory. */
  async runDriver(cap: Capture) {
    return runMergeDriver(
      {
        base: join(cap.dir, 'base'),
        ours: join(cap.dir, 'ours'),
        theirs: join(cap.dir, 'theirs'),
        path: cap.path,
      },
      NOW,
      { cwd: this.dir, env: cap.env },
    );
  }
}

const side = (cap: Capture, name: 'base' | 'ours' | 'theirs'): string =>
  readFileSync(join(cap.dir, name), 'utf8');

/** The merged `%A`, read with the library of the repository. */
function readMerged(cap: Capture): Project {
  const specs = new Map([
    [
      'specs/structure/structure.spec.json',
      libraryFiles()[`${SPEC_DIR}/structure.spec.json`]!,
    ],
  ]);
  const read = deserialize(side(cap, 'ours'), undefined, specs);
  if (!read.ok) throw new Error(`unreadable result: ${JSON.stringify(read.error)}`);
  return read.project;
}

const proposalsOf = (repo: Repo): string[] =>
  existsSync(join(repo.dir, PROPOSALS)) ? readdirSync(join(repo.dir, PROPOSALS)) : [];

/** main: base then ours; `theirs`: base then theirs (the sides built from the base project). */
function branches(
  repo: Repo,
  ours: (p: Project) => Project,
  theirs: (p: Project) => Project,
  theirsVersion = 1,
): { base: string; ours: string; theirs: string } {
  const base = baseProject();
  const baseSha = repo.commit('base', base);
  repo.fixture.git('checkout', '-q', '-b', 'theirs');
  const theirsSha = repo.commit('theirs', theirs(base), theirsVersion);
  repo.fixture.git('checkout', '-q', 'main');
  const oursSha = repo.commit('ours', ours(base));
  return { base: baseSha, ours: oursSha, theirs: theirsSha };
}

describe('the merge driver reads the sides from git', () => {
  it('git merge: the tile keeps its parent and slot, and no proposal is written', async () => {
    const repo = new Repo();
    branches(repo, movePanel, addTile);
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();
    expect(Object.keys(cap.env).some((k) => k.startsWith('GITHEAD_'))).toBe(true);

    const outcome = await repo.runDriver(cap);

    expect(outcome.code).toBe(0);
    expect(outcome.message).toMatch(MERGED);
    const tile = readMerged(cap).markings.find((m) => m.id === 'T1');
    expect(tile?.parentId).toBe('P1');
    expect(tile?.slot).toBe('left');
    expect(readMerged(cap).markings.find((m) => m.id === 'P2')?.rect.y).toBe(400);
    expect(proposalsOf(repo)).toEqual([]);
  });

  it('git rebase: theirs is the commit in rebase-merge/done, and the merge succeeds', async () => {
    const repo = new Repo();
    const sha = branches(repo, movePanel, addTile);
    repo.fixture.git('checkout', '-q', '-b', 'work', 'main');
    repo.conflict('rebase', 'theirs');
    const cap = repo.capture();
    expect(Object.keys(cap.env).some((k) => k.startsWith('GITHEAD_'))).toBe(false);

    const commits = await findSideCommits({ cwd: repo.dir, env: cap.env }, cap.path, {
      base: Buffer.from(side(cap, 'base')),
      ours: Buffer.from(side(cap, 'ours')),
      theirs: Buffer.from(side(cap, 'theirs')),
    });
    // HEAD is the upstream's tip; the picked commit is the one of `main`; the base is its parent.
    expect(commits).toEqual({ base: sha.base, ours: sha.theirs, theirs: sha.ours });

    const outcome = await repo.runDriver(cap);
    expect(outcome.code).toBe(0);
    expect(outcome.message).toMatch(MERGED);
    expect(readMerged(cap).markings.find((m) => m.id === 'T1')?.slot).toBe('left');
    expect(proposalsOf(repo)).toEqual([]);
  });

  it('git cherry-pick, all three sides share the library version: the content is borrowed', async () => {
    const repo = new Repo();
    const sha = branches(repo, movePanel, addTile);
    repo.conflict('cherry-pick', sha.theirs);
    const cap = repo.capture();

    const commits = await findSideCommits({ cwd: repo.dir, env: cap.env }, cap.path, {
      base: Buffer.from(side(cap, 'base')),
      ours: Buffer.from(side(cap, 'ours')),
      theirs: Buffer.from(side(cap, 'theirs')),
    });
    expect(commits).toEqual({ base: null, ours: sha.ours, theirs: null });

    const outcome = await repo.runDriver(cap);
    expect(outcome.code).toBe(0);
    expect(outcome.message).toMatch(MERGED);
    const tile = readMerged(cap).markings.find((m) => m.id === 'T1');
    expect(tile?.parentId).toBe('P1');
    expect(tile?.slot).toBe('left');
  });

  it('git cherry-pick, theirs has a library version no side can read: exit 1, ours untouched', async () => {
    const repo = new Repo();
    const sha = branches(repo, movePanel, (p) => withVersion(addTile(p), 2), 2);
    repo.conflict('cherry-pick', sha.theirs);
    const cap = repo.capture();
    const before = side(cap, 'ours');

    const outcome = await repo.runDriver(cap);

    expect(outcome).toEqual({
      code: 1,
      message: `mapping-merge: ${PROJECT}: cannot read the library structure (version 2) of theirs`,
    });
    expect(side(cap, 'ours')).toBe(before);
    expect(proposalsOf(repo)).toEqual([]);
  });

  it('a side whose blob differs from the file git handed over has no commit', async () => {
    const repo = new Repo();
    const sha = branches(repo, movePanel, addTile);
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();
    const git: GitContext = { cwd: repo.dir, env: cap.env };
    const files = {
      base: Buffer.from(side(cap, 'base')),
      ours: Buffer.from(side(cap, 'ours')),
      theirs: Buffer.from(side(cap, 'theirs')),
    };

    expect(await findSideCommits(git, cap.path, files)).toEqual({
      base: sha.base,
      ours: sha.ours,
      theirs: sha.theirs,
    });
    const changed = { ...files, theirs: Buffer.from(`${side(cap, 'theirs')}\n`) };
    expect(await findSideCommits(git, cap.path, changed)).toEqual({
      base: sha.base,
      ours: sha.ours,
      theirs: null,
    });
  });

  it('a theirs that matches no commit cannot borrow another version of the library', async () => {
    const repo = new Repo();
    branches(repo, movePanel, (p) => withVersion(addTile(p), 2), 2);
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();
    // The same project text with other indentation: git's blob is no longer the file handed over.
    const text = JSON.stringify(JSON.parse(side(cap, 'theirs')), null, 4);
    writeFileSync(join(cap.dir, 'theirs'), text);

    const outcome = await repo.runDriver(cap);

    expect(outcome.message).toBe(
      `mapping-merge: ${PROJECT}: cannot read the library structure (version 2) of theirs`,
    );
    expect(outcome.code).toBe(1);
  });

  it("git rebase stopped on a later commit: the base is the replayed commit's parent", async () => {
    const repo = new Repo(true);
    const base = baseProject();
    const baseSha = repo.commit('base', base);
    repo.fixture.git('checkout', '-q', '-b', 'work');
    const first = movePanel(base);
    const firstSha = repo.commit('work 1', first);
    const secondSha = repo.commit(
      'work 2',
      setMarkingRect(first, 'P2', { ...PANEL_2, y: 450 }),
    );
    repo.fixture.git('checkout', '-q', '-b', 'theirs', baseSha);
    const tipSha = repo.commit('tip', addTile(base));
    repo.fixture.git('checkout', '-q', 'work');
    repo.conflict('rebase', 'theirs');
    const cap = repo.capture();

    const commits = await findSideCommits({ cwd: repo.dir, env: cap.env }, cap.path, {
      base: Buffer.from(side(cap, 'base')),
      ours: Buffer.from(side(cap, 'ours')),
      theirs: Buffer.from(side(cap, 'theirs')),
    });

    // The merge base of `HEAD` and the second commit is the original base; its parent holds `%O`.
    expect(commits).toEqual({ base: firstSha, ours: tipSha, theirs: secondSha });
    expect(firstSha).not.toBe(baseSha);
  });

  it('a side that is not a valid project keeps its own message when a library is missing too', async () => {
    const repo = new Repo();
    branches(repo, movePanel, addTile);
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();
    const newer = { ...JSON.parse(side(cap, 'theirs')), schemaVersion: 9999 };
    writeFileSync(join(cap.dir, 'theirs'), JSON.stringify(newer, null, 2));

    // No git to read the libraries with: the library is missing, but the newer file is the cause to report.
    const outcome = await runMergeDriver(
      {
        base: join(cap.dir, 'base'),
        ours: join(cap.dir, 'ours'),
        theirs: join(cap.dir, 'theirs'),
        path: cap.path,
      },
      NOW,
      { cwd: repo.dir, env: { PATH: join(repo.dir, 'nowhere') } },
    );

    expect(outcome.code).toBe(1);
    expect(outcome.message).toMatch(/theirs has a newer schemaVersion/);
  });

  it('a git that cannot run gives no commit, never a throw', async () => {
    const repo = new Repo();
    branches(repo, movePanel, addTile);
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();
    const files = {
      base: Buffer.from(side(cap, 'base')),
      ours: Buffer.from(side(cap, 'ours')),
      theirs: Buffer.from(side(cap, 'theirs')),
    };
    const none = { base: null, ours: null, theirs: null };

    const noGit = { cwd: repo.dir, env: { PATH: join(repo.dir, 'nowhere') } };
    expect(await findSideCommits(noGit, cap.path, files)).toEqual(none);

    const elsewhere = mkdtempSync(join(tmpdir(), 'mapping-nogit-'));
    folders.push(elsewhere);
    const notARepo = { cwd: elsewhere, env: { ...cap.env, GIT_DIR: undefined } };
    expect(await findSideCommits(notARepo, cap.path, files)).toEqual(none);

    const outcome = await runMergeDriver(
      {
        base: join(cap.dir, 'base'),
        ours: join(cap.dir, 'ours'),
        theirs: join(cap.dir, 'theirs'),
        path: cap.path,
      },
      NOW,
      noGit,
    );
    expect(outcome.code).toBe(1);
    expect(outcome.message).toBe(
      `mapping-merge: ${PROJECT}: cannot read the library structure (version 1) of ours`,
    );
  });
});
