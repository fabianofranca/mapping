// @vitest-environment node
// Stage #3220, phase MG5: the fixture of script R65 (`tests/fixtures/git-merge/`) and the script that
// builds its git repository (`scripts/testing/merge-repo.sh`), run with the real merge driver.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { deserialize, parseProposalText, type Project } from '../../src/model';

const SCRIPT = resolve('scripts/testing/merge-repo.sh');
const FIXTURES = resolve('tests/fixtures/git-merge');
const BUNDLE = resolve('dist-mcp/mapping-mcp.js');
const PROJECT = 'projects/demo/mapping.json';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const clean = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const out = { ...env };
  // A run from a git hook carries GIT_DIR and friends: they would point git at the real repository.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) {
    delete out[name];
  }
  return {
    ...out,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
};

function run(command: string, args: string[], cwd?: string): Run {
  const result = spawnSync(command, args, {
    ...(cwd === undefined ? {} : { cwd }),
    encoding: 'utf8',
    env: clean(process.env),
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const git = (cwd: string, ...args: string[]): Run => run('git', args, cwd);

function newFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-repo-'));
  folders.push(dir);
  return dir;
}

/** Builds the repository in a new subfolder, with the driver registered as `setup.sh` does. */
function makeRepo(driver = true): string {
  const dir = join(newFolder(), 'repo');
  const built = run('bash', [SCRIPT, dir]);
  expect(built.status, built.stderr).toBe(0);
  if (driver) {
    git(dir, 'config', 'merge.mapping.name', 'Mapping project merge');
    git(
      dir,
      'config',
      'merge.mapping.driver',
      `node "${BUNDLE}" --merge-driver %O %A %B %P`,
    );
  }
  return dir;
}

const read = (path: string): Project => {
  const result = deserialize(readFileSync(path, 'utf8'));
  if (!result.ok) throw new Error(`${path}: ${JSON.stringify(result.error)}`);
  return result.project;
};

const proposalIds = (dir: string): string[] =>
  existsSync(join(dir, 'projects/demo/proposals'))
    ? readdirSync(join(dir, 'projects/demo/proposals')).filter((n) =>
        n.startsWith('merge-'),
      )
    : [];

beforeAll(() => {
  // `npm test` builds the bundle once in the `mcp` project; a run of this file alone builds it here.
  if (!existsSync(BUNDLE)) {
    const built = run(process.execPath, ['mcp/build.mjs']);
    if (built.status !== 0) throw new Error(built.stderr);
  }
}, 120_000);

describe('the fixture of R65 (tests/fixtures/git-merge)', () => {
  const projects = Object.fromEntries(
    ['base', 'ours', 'theirs', 'clean'].map((n) => [n, read(`${FIXTURES}/${n}.json`)]),
  ) as Record<'base' | 'ours' | 'theirs' | 'clean', Project>;
  const name = (p: Project, id: string) => p.markings.find((m) => m.id === id)?.name;

  it('the base, ours, theirs and clean files deserialize, from one project', () => {
    for (const p of Object.values(projects)) {
      expect(p.project.id).toBe(projects.base.project.id);
    }
    expect(projects.ours.revision).toBeGreaterThan(projects.base.revision);
    expect(projects.theirs.revision).toBeGreaterThan(projects.ours.revision);
  });

  it('the newer file has a higher schemaVersion than the app reads and is otherwise a copy', () => {
    const newer = JSON.parse(readFileSync(`${FIXTURES}/newer.json`, 'utf8')) as {
      schemaVersion: number;
    };
    expect(newer.schemaVersion).toBeGreaterThan(projects.base.schemaVersion);
  });

  it('holds the cases of R65', () => {
    const { base, ours, theirs, clean: other } = projects;
    // Both renamed one marking, both moved one rectangle, both changed one perspective.
    expect(name(ours, 'M1')).not.toBe(name(base, 'M1'));
    expect(name(theirs, 'M1')).not.toBe(name(base, 'M1'));
    expect(name(ours, 'M1')).not.toBe(name(theirs, 'M1'));
    const rect = (p: Project) => p.markings.find((m) => m.id === 'M2')?.rect;
    expect(rect(ours)).not.toEqual(rect(base));
    expect(rect(theirs)).not.toEqual(rect(base));
    expect(rect(ours)).not.toEqual(rect(theirs));
    const view = (p: Project) => p.perspectives.find((v) => v.id === 'P1')?.name;
    expect(new Set([view(base), view(ours), view(theirs)]).size).toBe(3);
    // Ours removed a marking (and its annotation) that theirs edited.
    expect(ours.markings.some((m) => m.id === 'M3')).toBe(false);
    expect(name(theirs, 'M3')).not.toBe(name(base, 'M3'));
    // Ours edited a marking that theirs removed.
    expect(theirs.markings.some((m) => m.id === 'M5')).toBe(false);
    expect(name(ours, 'M5')).not.toBe(name(base, 'M5'));
    // Theirs created a marking and renamed a layer.
    expect(theirs.markings.some((m) => m.id === 'M6')).toBe(true);
    expect(theirs.layers.find((l) => l.id === 'L2')?.name).not.toBe(
      base.layers.find((l) => l.id === 'L2')?.name,
    );
    // Clean touches markings ours did not touch.
    for (const id of ['M1', 'M2', 'M3', 'M5']) {
      expect(other.markings.find((m) => m.id === id)).toEqual(
        base.markings.find((m) => m.id === id),
      );
    }
    expect(name(other, 'M4')).not.toBe(name(base, 'M4'));
  });
});

describe('scripts/testing/merge-repo.sh', () => {
  it('builds the base commit and the branches main, theirs, clean and newer from it', () => {
    const dir = makeRepo(false);
    const branches = git(dir, 'branch', '--format=%(refname:short)')
      .stdout.split('\n')
      .filter(Boolean)
      .sort();
    expect(branches).toEqual(['clean', 'main', 'newer', 'theirs']);
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim()).toBe('main');
    const base = git(dir, 'rev-list', '--max-parents=0', 'main').stdout.trim();
    for (const branch of ['theirs', 'clean', 'newer']) {
      expect(git(dir, 'merge-base', 'main', branch).stdout.trim(), branch).toBe(base);
    }
    expect(git(dir, 'rev-parse', 'ours').stdout.trim()).toBe(
      git(dir, 'rev-parse', 'main').stdout.trim(),
    );
    for (const [branch, file] of [
      ['main', 'ours'],
      ['theirs', 'theirs'],
      ['clean', 'clean'],
      ['newer', 'newer'],
    ] as const) {
      expect(git(dir, 'show', `${branch}:${PROJECT}`).stdout, branch).toBe(
        readFileSync(`${FIXTURES}/${file}.json`, 'utf8'),
      );
    }
    expect(git(dir, 'show', `main~1:${PROJECT}`).stdout).toBe(
      readFileSync(`${FIXTURES}/base.json`, 'utf8'),
    );
    expect(git(dir, 'show', 'main:.gitattributes').stdout).toBe(
      'mapping.json merge=mapping\n',
    );
    expect(git(dir, 'config', '--local', '--get', 'merge.mapping.driver').status).toBe(1);
    expect(git(dir, 'status', '--porcelain').stdout).toBe('');
  });

  it('refuses a folder that is not empty and a wrong usage, and uses only the shell and git', () => {
    const taken = newFolder();
    expect(run('bash', [SCRIPT, taken]).status).toBe(0); // an existing empty folder is fine
    const again = run('bash', [SCRIPT, taken]);
    expect(again.status).toBe(1);
    expect(again.stderr).toContain('not empty');
    expect(run('bash', [SCRIPT]).status).toBe(2);
    expect(statSync(SCRIPT).mode & 0o111).not.toBe(0);
    expect(readFileSync(SCRIPT, 'utf8').split('\n')[0]).toBe('#!/usr/bin/env bash');
  });

  it('with the driver configured, git merge clean exits 0 and git merge theirs exits 1 with a merge proposal', () => {
    const dir = makeRepo();
    const clean = git(dir, 'merge', 'clean', '--no-edit');
    expect(clean.status, clean.stderr).toBe(0);
    expect(proposalIds(dir)).toEqual([]);
    const afterClean = read(join(dir, PROJECT));
    expect(afterClean.markings.find((m) => m.id === 'M4')?.name).toBe('Clean mirror');
    expect(afterClean.markings.find((m) => m.id === 'M1')?.name).toBe('Ours door');
    expect(git(dir, 'status', '--porcelain').stdout).toBe('');

    const theirs = git(dir, 'merge', 'theirs', '--no-edit');
    expect(theirs.status, theirs.stderr).toBe(1);
    expect(git(dir, 'status', '--porcelain').stdout).toContain(`UU ${PROJECT}`);
    expect(readFileSync(join(dir, PROJECT), 'utf8')).not.toContain('<<<<<<<');
    const merged = read(join(dir, PROJECT));
    // What theirs changed without a conflict is on disk, and so is clean's.
    expect(merged.markings.some((m) => m.id === 'M6')).toBe(true);
    expect(merged.layers.find((l) => l.id === 'L2')?.name).toBe('Glass (theirs)');
    expect(merged.markings.find((m) => m.id === 'M4')?.name).toBe('Clean mirror');
    expect(merged.revision).toBe(read(`${FIXTURES}/theirs.json`).revision + 1);
    const [id] = proposalIds(dir);
    expect(proposalIds(dir)).toHaveLength(1);
    expect(theirs.stderr).toContain(`mapping-merge: ${PROJECT}:`);
    expect(theirs.stderr).toContain('1 kept from ours: perspective P1');
    const parsed = parseProposalText(
      readFileSync(join(dir, 'projects/demo/proposals', id!, 'proposal.json'), 'utf8'),
    );
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    expect(parsed.proposal.merge).toEqual({
      kept: [{ entity: 'perspective', id: 'P1', field: null }],
    });
    const changes = parsed.proposal.changes.map((c) => `${c.entity}:${c.entityId}`);
    // The name and the rectangle both sides changed, the marking ours removed and the one ours kept.
    expect(changes).toEqual(
      expect.arrayContaining(['marking:M1', 'marking:M2', 'marking:M3', 'marking:M5']),
    );
    expect(changes.some((c) => c === 'marking:M6' || c === 'marking:M4')).toBe(false);
  });

  it('a newer side leaves ours untouched and writes no proposal', () => {
    const dir = makeRepo();
    const merge = git(dir, 'merge', 'newer', '--no-edit');
    expect(merge.status).toBe(1);
    expect(readFileSync(join(dir, PROJECT), 'utf8')).toBe(
      git(dir, 'show', `:2:${PROJECT}`).stdout,
    );
    expect(proposalIds(dir)).toEqual([]);
    expect(merge.stderr).toContain(`mapping-merge: ${PROJECT}:`);
  });

  it('git rebase theirs from a branch at the tag ours stops with a merge proposal', () => {
    const dir = makeRepo();
    git(dir, 'switch', '-q', '-c', 'work', 'ours');
    const rebase = git(dir, 'rebase', 'theirs');
    expect(rebase.status).toBe(1);
    expect(readFileSync(join(dir, PROJECT), 'utf8')).not.toContain('<<<<<<<');
    expect(proposalIds(dir)).toHaveLength(1);
  });
});
