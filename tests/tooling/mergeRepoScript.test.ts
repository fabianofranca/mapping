// @vitest-environment node
// Stage #3220, phase MG5: the fixture of script R65 (`tests/fixtures/git-merge/`) and the script that
// builds its git repository (`scripts/testing/merge-repo.sh`), run with the real merge driver.
// Stage #3231, phase MR6: the second project `projects/files` (an image and the `structure` library)
// and its branches `files-slot`, `files-theirs` and `files-image`.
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
const FILES = 'projects/files/mapping.json';
const STRUCTURE = resolve('tests/fixtures/structure');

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
    expect(branches).toEqual([
      'clean',
      'files-image',
      'files-slot',
      'files-theirs',
      'main',
      'newer',
      'theirs',
    ]);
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
    expect(git(dir, 'show', `ours~1:${PROJECT}`).stdout).toBe(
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

// ---------------------------------------------------------------------------
// The second project, `projects/files` (stage #3231, MR6).

const SPEC = 'specs/structure/structure.spec.json';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const text = (path: string): string => readFileSync(path, 'utf8');

/** The `files` project at `text`, with the `structure` library of `version`. */
function readFiles(source: string, version: number): Project {
  const specs = new Map([
    [SPEC, text(`${FIXTURES}/files-structure-${version}.spec.json`)],
  ]);
  const result = deserialize(source, undefined, specs);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.project;
}

/** The files a branch changed from where it left `main`, as `git diff --name-status` prints them. */
const changedOn = (dir: string, branch: string): string[] => {
  const base = git(dir, 'merge-base', 'main', branch).stdout.trim();
  return git(dir, 'diff', '--name-status', '--no-renames', base, branch)
    .stdout.split('\n')
    .filter(Boolean)
    .sort();
};

const filesIn = (dir: string, prefix = ''): string[] =>
  readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesIn(dir, `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  );

const container = (p: Project) => p.containers.find((c) => c.id === 'I1');

describe('the fixture of the files project (tests/fixtures/git-merge/files-*)', () => {
  const versions: Record<string, number> = {
    base: 1,
    lib: 2,
    ours: 2,
    slot: 1,
    theirs: 3,
    image: 2,
  };
  const projects = Object.fromEntries(
    Object.entries(versions).map(([name, version]) => [
      name,
      readFiles(text(`${FIXTURES}/files-${name}.json`), version),
    ]),
  ) as Record<keyof typeof versions, Project>;

  it('deserializes with its library, from one project, each at its library version', () => {
    for (const [name, p] of Object.entries(projects)) {
      expect(p.project.id, name).toBe(projects.base!.project.id);
      expect(
        p.specializations.map((s) => s.version),
        name,
      ).toEqual([versions[name]]);
    }
    expect(projects.base!.project.id).not.toBe(read(`${FIXTURES}/base.json`).project.id);
  });

  it('holds the cases: a panel with a tile in a slot, and each branch changes what it should', () => {
    const slotOf = (p: Project, id: string) => {
      const m = p.markings.find((x) => x.id === id);
      return m === undefined ? null : `${m.parentId}/${m.slot}`;
    };
    expect(slotOf(projects.base!, 'T1')).toBe('P1/left');
    expect(projects.base!.markings.some((m) => m.id === 'T2')).toBe(false);
    expect(slotOf(projects.slot!, 'T2')).toBe('P1/right');
    expect(slotOf(projects.slot!, 'T1')).toBe('P1/left');
    expect(container(projects.base!)?.file).toBe('images/screen.png');
    expect(container(projects.lib!)?.file).toBe('images/screen.png');
    expect(container(projects.slot!)?.file).toBe('images/screen.png');
    expect(container(projects.ours!)?.file).toBe('images/screen-ours.png');
    expect(container(projects.theirs!)?.file).toBe('images/screen-theirs.png');
    expect(container(projects.image!)?.file).toBe('images/screen-theirs.png');
    // The same size everywhere: replacing the image moves no marking.
    for (const p of Object.values(projects)) {
      expect([container(p)?.width, container(p)?.height]).toEqual([1000, 800]);
    }
  });

  it('the three library variants are the structure library with only the version and one type label changed', () => {
    const original = text(`${STRUCTURE}/structure.spec.json`);
    for (const version of [1, 2, 3]) {
      const variant = text(`${FIXTURES}/files-structure-${version}.spec.json`);
      const expected = original
        .replace('"version": 1,', `"version": ${version},`)
        .replace(
          version === 3 ? '"name": "Tile"' : '',
          version === 3 ? '"name": "Chip"' : '',
        );
      expect(variant).toBe(expected);
    }
    expect(text(`${FIXTURES}/files-structure-3.spec.json`)).not.toBe(
      text(`${FIXTURES}/files-structure-2.spec.json`),
    );
  });

  it('the three screens are small real PNGs of the container size and of different byte sizes', () => {
    const sizes = new Set<number>();
    for (const name of ['screen', 'screen-ours', 'screen-theirs']) {
      const bytes = readFileSync(`${FIXTURES}/files-${name}.png`);
      expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE), name).toBe(true);
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], name).toEqual([1000, 800]);
      expect(bytes.length, name).toBeLessThan(20_000);
      sizes.add(bytes.length);
    }
    expect(sizes.size).toBe(3);
  });
});

describe('scripts/testing/merge-repo.sh: the files project', () => {
  it('puts it in the base commit, with the structure library copied from tests/fixtures/structure', () => {
    const dir = makeRepo(false);
    const base = git(dir, 'rev-list', '--max-parents=0', 'main').stdout.trim();
    const tracked = git(dir, 'ls-tree', '-r', '--name-only', base)
      .stdout.split('\n')
      .filter(Boolean)
      .sort();
    expect(tracked).toEqual([
      '.gitattributes',
      'projects/demo/mapping.json',
      'projects/files/images/screen.png',
      'projects/files/mapping.json',
      'projects/files/specs/structure/components/panel.json',
      'projects/files/specs/structure/components/strip.json',
      'projects/files/specs/structure/components/tile.json',
      'projects/files/specs/structure/structure.spec.json',
    ]);
    const at = (path: string) => git(dir, 'show', `${base}:${path}`).stdout;
    expect(at(FILES)).toBe(text(`${FIXTURES}/files-base.json`));
    expect(at(`projects/files/${SPEC}`)).toBe(
      text(`${FIXTURES}/files-structure-1.spec.json`),
    );
    for (const id of ['panel', 'strip', 'tile']) {
      expect(at(`projects/files/specs/structure/components/${id}.json`)).toBe(
        text(`${STRUCTURE}/components/${id}.json`),
      );
    }
    expect(git(dir, 'rev-parse', `${base}:projects/files/images/screen.png`).stdout).toBe(
      git(dir, 'hash-object', `${FIXTURES}/files-screen.png`).stdout,
    );
  });

  it('ours changes the image and raises the library; the three files branches start where they should', () => {
    const dir = makeRepo(false);
    const base = git(dir, 'rev-list', '--max-parents=0', 'main').stdout.trim();
    expect(git(dir, 'show', `main:${FILES}`).stdout).toBe(
      text(`${FIXTURES}/files-ours.json`),
    );
    expect(git(dir, 'show', `main:projects/files/${SPEC}`).stdout).toBe(
      text(`${FIXTURES}/files-structure-2.spec.json`),
    );
    expect(
      git(dir, 'ls-tree', '-r', '--name-only', 'main', 'projects/files/images').stdout,
    ).toBe('projects/files/images/screen-ours.png\n');
    // `files-slot` and `files-theirs` start at the base commit; `files-image` at the commit that raised the library.
    for (const branch of ['files-slot', 'files-theirs']) {
      expect(git(dir, 'merge-base', 'main', branch).stdout.trim(), branch).toBe(base);
    }
    const lib = git(dir, 'merge-base', 'main', 'files-image').stdout.trim();
    expect(git(dir, 'log', '-1', '--format=%s', lib).stdout.trim()).toBe('files-lib');
    expect(git(dir, 'rev-parse', `${lib}^`).stdout.trim()).toBe(base);
    expect(git(dir, 'show', `${lib}:${PROJECT}`).stdout).toBe(
      text(`${FIXTURES}/base.json`),
    );
  });

  it('each branch touches only what it should', () => {
    const dir = makeRepo(false);
    const f = 'projects/files';
    expect(changedOn(dir, 'files-slot')).toEqual([`M\t${FILES}`]);
    expect(changedOn(dir, 'files-theirs')).toEqual(
      [
        `D\t${f}/images/screen.png`,
        `A\t${f}/images/screen-theirs.png`,
        `M\t${FILES}`,
        `M\t${f}/${SPEC}`,
      ].sort(),
    );
    expect(changedOn(dir, 'files-image')).toEqual(
      [
        `D\t${f}/images/screen.png`,
        `A\t${f}/images/screen-theirs.png`,
        `M\t${FILES}`,
      ].sort(),
    );
    // The existing branches do not touch the files project, so R65.1 to R65.12 keep their results.
    for (const branch of ['theirs', 'clean', 'newer']) {
      expect(changedOn(dir, branch), branch).toEqual([`M\t${PROJECT}`]);
    }
    // Theirs' screen is the same blob on both branches that carry it.
    expect(
      git(dir, 'rev-parse', 'files-theirs:projects/files/images/screen-theirs.png')
        .stdout,
    ).toBe(
      git(dir, 'rev-parse', 'files-image:projects/files/images/screen-theirs.png').stdout,
    );
  });

  it('builds the same trees in a new folder, reads the library without changing it, and the files fixture is required', () => {
    const before = readdirSync(STRUCTURE, { recursive: true }).map(String).sort();
    const sums = before.map((f) => statSync(join(STRUCTURE, f)).mtimeMs);
    const first = makeRepo(false);
    const second = makeRepo(false);
    for (const ref of ['main', 'theirs', 'files-slot', 'files-theirs', 'files-image']) {
      expect(git(first, 'rev-parse', `${ref}^{tree}`).stdout, ref).toBe(
        git(second, 'rev-parse', `${ref}^{tree}`).stdout,
      );
    }
    expect(readdirSync(STRUCTURE, { recursive: true }).map(String).sort()).toEqual(
      before,
    );
    expect(before.map((f) => statSync(join(STRUCTURE, f)).mtimeMs)).toEqual(sums);
    // A fixture folder without the files project stops the script before it writes anything.
    const bare = join(newFolder(), 'fixtures');
    run('cp', ['-r', FIXTURES, bare]);
    rmSync(join(bare, 'files-ours.json'));
    const target = join(newFolder(), 'repo');
    const stopped = run('bash', [SCRIPT, target, bare]);
    expect(stopped.status).toBe(1);
    expect(stopped.stderr).toContain('missing fixture');
    expect(existsSync(target)).toBe(false);
  });
});

describe('the merges of the files project, with the real merge driver', () => {
  const projectDir = (dir: string) => join(dir, 'projects/files');
  const proposals = (dir: string): string[] =>
    existsSync(join(projectDir(dir), 'proposals'))
      ? readdirSync(join(projectDir(dir), 'proposals')).filter((n) =>
          n.startsWith('merge-'),
        )
      : [];

  it('files-slot merges alone, with the library: exit 0, one line, the new tile keeps its slot', () => {
    const dir = makeRepo();
    const merge = git(dir, 'merge', 'files-slot', '--no-edit');
    expect(merge.status, merge.stderr).toBe(0);
    const lines = merge.stderr.split('\n').filter((l) => l.startsWith('mapping-merge:'));
    expect(lines).toEqual([
      'mapping-merge: projects/files/mapping.json: merged 2 changes from theirs',
    ]);
    expect(proposals(dir)).toEqual([]);
    expect(git(dir, 'status', '--porcelain').stdout).toBe('');
    const merged = readFiles(text(join(dir, FILES)), 2);
    const tile = merged.markings.find((m) => m.id === 'T2');
    expect([tile?.parentId, tile?.slot]).toEqual(['P1', 'right']);
    expect(container(merged)?.file).toBe('images/screen-ours.png');
    expect(merged.specializations[0]?.version).toBe(2);
  });

  it('files-theirs: exit 1, one line to git add the folder, a proposal with the image and the library, theirs files copied', () => {
    const dir = makeRepo();
    const merge = git(dir, 'merge', 'files-theirs', '--no-edit');
    expect(merge.status).toBe(1);
    const lines = merge.stderr.split('\n').filter((l) => l.startsWith('mapping-merge:'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^mapping-merge: projects\/files\/mapping\.json: 2 conflicts in projects\/files\/proposals\/merge-\d{8}-\d{6}-[0-9a-f]{4}\/ \(review them in the app, then git add projects\/files\)$/,
    );
    expect(git(dir, 'status', '--porcelain').stdout).toContain(`UU ${FILES}`);
    const [id] = proposals(dir);
    expect(proposals(dir)).toHaveLength(1);
    const folder = join(projectDir(dir), 'proposals', id!);
    const parsed = parseProposalText(text(join(folder, 'proposal.json')));
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    expect(parsed.proposal.merge).toEqual({ kept: [] });
    const changes = parsed.proposal.changes
      .map((c) => `${c.entity}:${c.entityId}`)
      .sort();
    expect(changes).toEqual(['image:I1', 'specialization:structure']);
    // Theirs' image is a byte-for-byte copy of its blob, under the name the change points to.
    const blob = readFileSync(`${FIXTURES}/files-screen-theirs.png`);
    expect(
      readFileSync(join(folder, 'images', 'screen-theirs-I1.png')).equals(blob),
    ).toBe(true);
    // And theirs' package (library version 3) is under `specs/structure/`.
    expect(filesIn(join(folder, 'specs', 'structure')).sort()).toEqual([
      'components/panel.json',
      'components/strip.json',
      'components/tile.json',
      'structure.spec.json',
    ]);
    expect(text(join(folder, 'specs/structure/structure.spec.json'))).toBe(
      text(`${FIXTURES}/files-structure-3.spec.json`),
    );
    // Ours stays in `%A`: its image and library version.
    const merged = readFiles(text(join(dir, FILES)), 2);
    expect(container(merged)?.file).toBe('images/screen-ours.png');
  });

  it('merge-tree from the tag ours with files-image: the image stays kept from ours and nothing is copied', () => {
    const dir = makeRepo();
    // The driver reads ours from HEAD, so HEAD must be the tag (R65.17 detaches it first).
    expect(git(dir, 'switch', '-q', '--detach', 'ours').status).toBe(0);
    const tree = git(dir, 'merge-tree', '--write-tree', 'ours', 'files-image');
    expect(tree.status).toBe(1);
    const lines = tree.stderr.split('\n').filter((l) => l.startsWith('mapping-merge:'));
    expect(lines).toEqual([
      'mapping-merge: projects/files/mapping.json: 1 kept from ours: image I1 (file) (review the kept items, then git add projects/files)',
    ]);
    expect(proposals(dir)).toEqual([]);
    expect(git(dir, 'status', '--porcelain').stdout).toBe('');
    // Nothing was copied: the merged tree has no proposal and no `-I1` copy of theirs' image.
    const files = git(
      dir,
      'ls-tree',
      '-r',
      '--name-only',
      tree.stdout.split('\n')[0]!,
      'projects/files',
    ).stdout;
    expect(files).not.toContain('proposals');
    expect(files).not.toContain('-I1.png');
  });
});
