import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PROPOSAL_ID_RE,
  PROPOSAL_STYLES_FORMAT_VERSION,
  addPackIcons,
  addPerspective,
  createIconPack,
  deleteIconPack,
  deserialize,
  iconPackFiles,
  renameIconPack,
  mergeProjects,
  parseProposalText,
  renameMarking,
  renamePerspective,
  serialize,
  setMarkingRect,
  specFiles,
  updateStyle,
  type Project,
} from '../../src/model';
import { runMergeDriver } from '../../mcp/mergeDriver';
import { ICONS_FORMAT, ICONS_FORMAT_VERSION } from '../../src/model/components/icons';
import { expectValid, sampleProject } from '../model/fixtures';
import { addChip, addStyle, chipProject } from '../model/styleFixtures';

// The git merge driver in the real bundle (stage #3220, MG3): `mapping-mcp.js --merge-driver %O
// %A %B %P` run by a real `git merge` and `git rebase` in a temporary repository. The bundle is
// built by `tests/mcp/globalSetup.ts`, as `bundle.test.ts` uses it.

const bundle = resolve('dist-mcp/mapping-mcp.js');
const PROJECT = 'projects/demo/mapping.json';
const PROPOSALS = 'projects/demo/proposals';

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): Run {
  const run = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
    },
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

function gitOk(cwd: string, ...args: string[]): string {
  const run = git(cwd, ...args);
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

/** The base: the sample project with one perspective (to have something both sides can keep). */
function baseProject(): Project {
  const base = expectValid(sampleProject());
  return expectValid(
    addPerspective(base, {
      id: 'P1',
      name: 'Original',
      items: base.containers.map((c, i) => ({ root: c.id, x: i * 6000, y: 0 })),
    }),
  );
}

interface Repo {
  readonly dir: string;
  readonly base: Project;
}

/** A repository on `main` with the base committed, the driver registered and `theirs` branched from it. */
function makeRepo(
  ours: (p: Project) => Project | string,
  theirs: (p: Project) => Project | string,
  options: { driver?: boolean } = {},
): Repo {
  const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-driver-'));
  folders.push(dir);
  const base = baseProject();
  const write = (value: Project | string) => {
    const text = typeof value === 'string' ? value : serialize(value);
    mkdirSync(join(dir, 'projects/demo'), { recursive: true });
    writeFileSync(join(dir, PROJECT), text);
  };
  gitOk(dir, 'init', '-q', '-b', 'main');
  gitOk(dir, 'config', 'user.name', 'Test');
  gitOk(dir, 'config', 'user.email', 'test@example.com');
  gitOk(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, '.gitattributes'), 'mapping.json merge=mapping\n');
  if (options.driver !== false) {
    gitOk(dir, 'config', 'merge.mapping.name', 'Mapping project merge');
    gitOk(
      dir,
      'config',
      'merge.mapping.driver',
      `node "${bundle}" --merge-driver %O %A %B %P`,
    );
  }
  write(base);
  gitOk(dir, 'add', '-A');
  gitOk(dir, 'commit', '-q', '-m', 'base');
  gitOk(dir, 'checkout', '-q', '-b', 'theirs');
  write(theirs(base));
  gitOk(dir, 'commit', '-q', '-am', 'theirs');
  gitOk(dir, 'checkout', '-q', 'main');
  write(ours(base));
  gitOk(dir, 'commit', '-q', '-am', 'ours');
  return { dir, base };
}

const readMerged = (dir: string): Project => {
  const read = deserialize(readFileSync(join(dir, PROJECT), 'utf8'));
  if (!read.ok) throw new Error(`unreadable result: ${JSON.stringify(read.error)}`);
  return read.project;
};

const mergeProposals = (dir: string): string[] =>
  existsSync(join(dir, PROPOSALS))
    ? readdirSync(join(dir, PROPOSALS)).filter((name) => name.startsWith('merge-'))
    : [];

const readProposal = (dir: string, id: string) => {
  const parsed = parseProposalText(
    readFileSync(join(dir, PROPOSALS, id, 'proposal.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return parsed.proposal;
};

/** A conflicting pair: the name of M1 on both sides, M2's rectangle by theirs, P1's name on both sides. */
const conflictingOurs = (b: Project): Project =>
  renamePerspective(renameMarking(b, 'M1', 'Ours door'), 'P1', 'Ours view');
const conflictingTheirs = (b: Project): Project =>
  renamePerspective(
    setMarkingRect(renameMarking(b, 'M1', 'Theirs door'), 'M2', {
      x: 1250,
      y: 1250,
      width: 300,
      height: 150,
    }),
    'P1',
    'Theirs view',
  );

describe('the merge driver under git (real bundle, real git)', () => {
  it('a clean merge exits 0, merges both sides into the working tree and writes no proposal', () => {
    const { dir, base } = makeRepo(
      (b) => renameMarking(b, 'M1', 'Ours door'),
      (b) => setMarkingRect(b, 'M2', { x: 1250, y: 1250, width: 300, height: 150 }),
    );
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(0);
    const merged = readMerged(dir);
    expect(merged.markings.find((m) => m.id === 'M1')?.name).toBe('Ours door');
    expect(merged.markings.find((m) => m.id === 'M2')?.rect).toEqual({
      x: 1250,
      y: 1250,
      width: 300,
      height: 150,
    });
    expect(merged.revision).toBe(base.revision + 1);
    expect(mergeProposals(dir)).toEqual([]);
    expect(readFileSync(join(dir, PROJECT), 'utf8')).not.toContain('<<<<<<<');
    expect(git(dir, 'status', '--porcelain').stdout).toBe('');
  });

  it('a conflicting merge exits 1, leaves the file unmerged but valid, and writes the merge proposal', () => {
    const { dir } = makeRepo(conflictingOurs, conflictingTheirs);
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(1);
    expect(git(dir, 'status', '--porcelain').stdout).toContain(`UU ${PROJECT}`);
    const text = readFileSync(join(dir, PROJECT), 'utf8');
    expect(text).not.toContain('<<<<<<<');
    const merged = readMerged(dir);
    // Ours at the conflicting points, theirs where nothing conflicts.
    expect(merged.markings.find((m) => m.id === 'M1')?.name).toBe('Ours door');
    expect(merged.markings.find((m) => m.id === 'M2')?.rect.width).toBe(300);
    expect(merged.perspectives[0]?.name).toBe('Ours view');
    const ids = mergeProposals(dir);
    expect(ids).toHaveLength(1);
    const id = ids[0]!;
    expect(id).toMatch(/^merge-\d{8}-\d{6}-[0-9a-f]{4}$/);
    expect(id).toMatch(PROPOSAL_ID_RE);
    const proposal = readProposal(dir, id);
    expect(proposal.merge).toEqual({
      kept: [{ entity: 'perspective', id: 'P1', field: null }],
    });
    expect(proposal.status).toBe('open');
    expect(proposal.baseRevision).toBe(merged.revision);
    expect(proposal.changes.map((c) => [c.entity, c.entityId, c.field])).toEqual([
      ['marking', 'M1', 'name'],
    ]);
  });

  it('the result matches mergeProjects over the three sides', () => {
    const { dir, base } = makeRepo(conflictingOurs, conflictingTheirs);
    git(dir, 'merge', 'theirs', '--no-edit');
    const result = mergeProjects(base, conflictingOurs(base), conflictingTheirs(base));
    if ('refused' in result) throw new Error('refused');
    expect(readFileSync(join(dir, PROJECT), 'utf8')).toBe(serialize(result.project));
  });

  it('prints one stderr line with the counts, the proposal path and the kept items', () => {
    const { dir } = makeRepo(conflictingOurs, conflictingTheirs);
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    const [id] = mergeProposals(dir);
    const lines = run.stderr.split('\n').filter((l) => l.startsWith('mapping-merge:'));
    expect(lines).toEqual([
      `mapping-merge: ${PROJECT}: merged 1 changes from theirs; 1 conflicts in ` +
        `${PROPOSALS}/${id}/ (review them in the app, then git add projects/demo); ` +
        '1 kept from ours: perspective P1',
    ]);
    expect(run.stdout).not.toContain('mapping-merge');
  });

  it('a side with a newer schemaVersion leaves the file as ours, exits 1 and writes no proposal', () => {
    const newer = (b: Project) =>
      JSON.stringify({ ...JSON.parse(serialize(b)), schemaVersion: 9999 }, null, 2);
    const { dir } = makeRepo((b) => renameMarking(b, 'M1', 'Ours door'), newer);
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(1);
    expect(git(dir, 'status', '--porcelain').stdout).toContain(`UU ${PROJECT}`);
    expect(readFileSync(join(dir, PROJECT), 'utf8')).toBe(
      gitOk(dir, 'show', `:2:${PROJECT}`),
    );
    expect(mergeProposals(dir)).toEqual([]);
    expect(run.stderr).toMatch(new RegExp(`mapping-merge: ${PROJECT}: .*theirs`));
  });

  it('a side with invalid JSON leaves the file as ours, exits 1 and writes no proposal', () => {
    const { dir } = makeRepo(
      (b) => renameMarking(b, 'M1', 'Ours door'),
      () => '{ nope',
    );
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(1);
    expect(readFileSync(join(dir, PROJECT), 'utf8')).toBe(
      gitOk(dir, 'show', `:2:${PROJECT}`),
    );
    expect(mergeProposals(dir)).toEqual([]);
    expect(run.stderr).toContain('mapping-merge:');
    expect(run.stderr).toContain('not valid JSON');
  });

  it('git rebase runs the driver the same way', () => {
    const { dir } = makeRepo(conflictingOurs, conflictingTheirs);
    gitOk(dir, 'checkout', '-q', '-b', 'work', 'main');
    const run = git(dir, 'rebase', 'theirs');
    expect(run.status).toBe(1);
    expect(git(dir, 'status', '--porcelain').stdout).toContain(PROJECT);
    expect(readFileSync(join(dir, PROJECT), 'utf8')).not.toContain('<<<<<<<');
    expect(readMerged(dir).markings.find((m) => m.id === 'M2')?.rect.width).toBe(300);
    expect(mergeProposals(dir)).toHaveLength(1);
  });

  it('without merge.mapping.driver in the config, git falls back to its text merge', () => {
    const { dir } = makeRepo(conflictingOurs, conflictingTheirs, { driver: false });
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(1);
    expect(readFileSync(join(dir, PROJECT), 'utf8')).toContain('<<<<<<<');
    expect(mergeProposals(dir)).toEqual([]);
  });

  it('only ours kept: exits 1 with the merged file and no proposal', () => {
    const { dir } = makeRepo(
      (b) => renamePerspective(b, 'P1', 'Ours view'),
      (b) => renamePerspective(b, 'P1', 'Theirs view'),
    );
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(1);
    expect(mergeProposals(dir)).toEqual([]);
    expect(readMerged(dir).perspectives[0]?.name).toBe('Ours view');
    expect(run.stderr).toContain(
      '1 kept from ours: perspective P1 (review the kept items, then git add projects/demo)',
    );
    expect(run.stderr).not.toContain('conflicts in');
  });
});

describe('the merge driver summary line names the project folder (stage #3231, MR3)', () => {
  const NOW = new Date('2026-12-03T12:00:00.000Z');

  async function run(ours: Project, theirs: Project) {
    const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-driver-'));
    folders.push(dir);
    const base = baseProject();
    writeFileSync(join(dir, 'base'), serialize(base));
    writeFileSync(join(dir, 'ours'), serialize(ours));
    writeFileSync(join(dir, 'theirs'), serialize(theirs));
    return runMergeDriver(
      {
        base: join(dir, 'base'),
        ours: join(dir, 'ours'),
        theirs: join(dir, 'theirs'),
        path: 'a/b/mapping.json',
      },
      NOW,
      { cwd: dir, env: { PATH: join(dir, 'nowhere') } },
    );
  }

  it('with a proposal: one git add of the project folder, not of the file and the proposal', async () => {
    const base = baseProject();
    const outcome = await run(
      renameMarking(base, 'M1', 'Ours door'),
      renameMarking(base, 'M1', 'Theirs door'),
    );
    expect(outcome.code).toBe(1);
    expect(outcome.message).toMatch(
      /^mapping-merge: a\/b\/mapping\.json: 1 conflicts in a\/b\/proposals\/merge-[0-9]{8}-[0-9]{6}-[0-9a-f]{4}\/ \(review them in the app, then git add a\/b\)$/,
    );
  });

  it('only kept items: the hint names the project folder', async () => {
    const base = baseProject();
    const outcome = await run(
      renamePerspective(base, 'P1', 'Ours view'),
      renamePerspective(base, 'P1', 'Theirs view'),
    );
    expect(outcome).toEqual({
      code: 1,
      message:
        'mapping-merge: a/b/mapping.json: 1 kept from ours: perspective P1 (review the kept items, then git add a/b)',
    });
  });
});

describe('the merge driver, run by hand', () => {
  function runDriver(args: string[], cwd: string): Run {
    const run = spawnSync(process.execPath, [bundle, '--merge-driver', ...args], {
      cwd,
      encoding: 'utf8',
    });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  }

  it('a wrong count is a usage error: exit 2, stdout empty', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-driver-'));
    folders.push(dir);
    const run = runDriver(['a', 'b', 'c'], dir);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('--merge-driver needs <base> <ours> <theirs> <path>');
  });

  it('sides of different projects: ours untouched, exit 1, no proposal', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-driver-'));
    folders.push(dir);
    const base = baseProject();
    const other = { ...base, project: { ...base.project, id: 'another-project' } };
    writeFileSync(join(dir, 'base'), serialize(base));
    writeFileSync(join(dir, 'ours'), serialize(base));
    writeFileSync(join(dir, 'theirs'), serialize(other));
    const run = runDriver(['base', 'ours', 'theirs', 'p/mapping.json'], dir);
    expect(run.status).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('mapping-merge: p/mapping.json: ');
    expect(run.stderr).toContain('different projects');
    expect(readFileSync(join(dir, 'ours'), 'utf8')).toBe(serialize(base));
    expect(existsSync(join(dir, 'p'))).toBe(false);
  });

  it('a project with no specialization merges outside git, with no git to run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-driver-'));
    folders.push(dir);
    const base = baseProject();
    writeFileSync(join(dir, 'base'), serialize(base));
    writeFileSync(join(dir, 'ours'), serialize(renameMarking(base, 'M1', 'Ours door')));
    writeFileSync(
      join(dir, 'theirs'),
      serialize(
        setMarkingRect(base, 'M2', { x: 1250, y: 1250, width: 300, height: 150 }),
      ),
    );
    // No `git` on the PATH: a project that cites no library never asks git for anything.
    const outcome = await runMergeDriver(
      {
        base: join(dir, 'base'),
        ours: join(dir, 'ours'),
        theirs: join(dir, 'theirs'),
        path: 'p/mapping.json',
      },
      new Date('2026-12-03T12:00:00.000Z'),
      { cwd: dir, env: { PATH: join(dir, 'nowhere') } },
    );
    expect(outcome.code).toBe(0);
    expect(outcome.message).toBe(
      'mapping-merge: p/mapping.json: merged 1 changes from theirs',
    );
    const merged = deserialize(readFileSync(join(dir, 'ours'), 'utf8'));
    if (!merged.ok) throw new Error('unreadable result');
    expect(merged.project.markings.find((m) => m.id === 'M1')?.name).toBe('Ours door');
    expect(merged.project.markings.find((m) => m.id === 'M2')?.rect.width).toBe(300);
  });
});

describe('the merge driver with no common base (stage #3283)', () => {
  const NOW = new Date('2026-12-03T12:00:00.000Z');

  for (const [label, content] of [
    ['a 0-byte base', ''],
    ['a base with only a line break', '\n'],
  ] as const) {
    it(`${label}: ours stays, one line, no proposal, exit 1`, async () => {
      const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-driver-'));
      folders.push(dir);
      const base = baseProject();
      const ours = serialize(renameMarking(base, 'M1', 'Ours door'));
      writeFileSync(join(dir, 'base'), content);
      writeFileSync(join(dir, 'ours'), ours);
      writeFileSync(
        join(dir, 'theirs'),
        serialize(renameMarking(base, 'M1', 'Theirs door')),
      );
      const outcome = await runMergeDriver(
        {
          base: join(dir, 'base'),
          ours: join(dir, 'ours'),
          theirs: join(dir, 'theirs'),
          path: 'projects/x/mapping.json',
        },
        NOW,
        { cwd: dir, env: { PATH: join(dir, 'nowhere') } },
      );
      expect(outcome).toEqual({
        code: 1,
        message:
          'mapping-merge: projects/x/mapping.json: no common base (both branches created this file); ours stays',
      });
      expect(readFileSync(join(dir, 'ours'), 'utf8')).toBe(ours);
      expect(existsSync(join(dir, 'proposals'))).toBe(false);
    });
  }
});

// Type styles and icon packs (stage #4147, TS5): the driver merges them by entity, writes a merge proposal in
// formatVersion 18 when it carries one, and copies theirs' pack file into it like a package file.
describe('the merge driver with type styles and icon packs (real bundle, real git)', () => {
  const PROJECT_DIR = 'projects/demo';
  const square = { paths: [{ d: 'M0 0h24v24H0z' }] };
  const circle = { paths: [{ d: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z' }] };
  const iconSet = (icons: Record<string, unknown>) =>
    ({
      format: ICONS_FORMAT,
      formatVersion: ICONS_FORMAT_VERSION,
      viewBox: [24, 24],
      icons,
    }) as never;

  /** The style `S0` used by the annotation `A1`, and the pack `brand` with the icon `a`. */
  function styledBase(): Project {
    let p = chipProject();
    p = addStyle(p, 'S0', { tint: '#ff0000' }, 'Base');
    p = addChip(p, 'A1', { style: 'S0' });
    return createIconPack(p, {
      id: 'brand',
      name: 'Brand',
      icons: iconSet({ a: square }),
    });
  }

  /** Writes what a commit holds: `mapping.json`, the specialization copies and the pack files of the project. */
  function snapshot(dir: string, p: Project): void {
    const folder = join(dir, PROJECT_DIR);
    rmSync(join(folder, 'icons'), { recursive: true, force: true });
    const files = new Map<string, string>([
      ['mapping.json', serialize(p)],
      ...specFiles(p),
      ...iconPackFiles(p),
    ]);
    for (const [file, text] of files) {
      mkdirSync(join(folder, file, '..'), { recursive: true });
      writeFileSync(join(folder, file), text);
    }
  }

  function makeStyledRepo(
    ours: (p: Project) => Project,
    theirs: (p: Project) => Project,
  ): string {
    const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-driver-'));
    folders.push(dir);
    const base = styledBase();
    gitOk(dir, 'init', '-q', '-b', 'main');
    gitOk(dir, 'config', 'user.name', 'Test');
    gitOk(dir, 'config', 'user.email', 'test@example.com');
    gitOk(dir, 'config', 'commit.gpgsign', 'false');
    writeFileSync(join(dir, '.gitattributes'), 'mapping.json merge=mapping\n');
    gitOk(dir, 'config', 'merge.mapping.name', 'Mapping project merge');
    gitOk(
      dir,
      'config',
      'merge.mapping.driver',
      `node "${bundle}" --merge-driver %O %A %B %P`,
    );
    snapshot(dir, base);
    gitOk(dir, 'add', '-A');
    gitOk(dir, 'commit', '-q', '-m', 'base');
    gitOk(dir, 'checkout', '-q', '-b', 'theirs');
    snapshot(dir, theirs(base));
    gitOk(dir, 'add', '-A');
    gitOk(dir, 'commit', '-q', '-m', 'theirs');
    gitOk(dir, 'checkout', '-q', 'main');
    snapshot(dir, ours(base));
    gitOk(dir, 'add', '-A');
    gitOk(dir, 'commit', '-q', '-m', 'ours');
    return dir;
  }

  const mergedProject = (dir: string): Project => {
    const folder = join(dir, PROJECT_DIR);
    const read = deserialize(
      readFileSync(join(folder, 'mapping.json'), 'utf8'),
      undefined,
      new Map(
        [...specFiles(styledBase())].map(([file]) => [
          file,
          readFileSync(join(folder, file), 'utf8'),
        ]),
      ),
    );
    if (!read.ok) throw new Error(`unreadable result: ${JSON.stringify(read.error)}`);
    return read.project;
  };

  it('a style added on each branch merges cleanly: exit 0, both styles, no proposal', () => {
    const dir = makeStyledRepo(
      (b) => addStyle(b, 'S1', { tint: '#00ff00' }, 'Ours'),
      (b) => addStyle(b, 'S2', { tint: '#0000ff' }, 'Theirs'),
    );
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(0);
    const merged = mergedProject(dir);
    expect(merged.styles?.map((s) => s.id)).toEqual(['S0', 'S1', 'S2']);
    expect(mergeProposals(dir)).toEqual([]);
  });

  it('a pack added on each branch merges cleanly and the files are both there', () => {
    const dir = makeStyledRepo(
      (b) =>
        createIconPack(b, { id: 'ours', name: 'Ours', icons: iconSet({ x: square }) }),
      (b) =>
        createIconPack(b, {
          id: 'theirs',
          name: 'Theirs',
          icons: iconSet({ y: circle }),
        }),
    );
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(0);
    expect(mergedProject(dir).iconPacks?.map((x) => x.id)).toEqual([
      'brand',
      'ours',
      'theirs',
    ]);
    expect(existsSync(join(dir, PROJECT_DIR, 'icons/theirs.json'))).toBe(true);
    expect(mergeProposals(dir)).toEqual([]);
  });

  it('the same style value changed on both branches: a merge proposal in formatVersion 18, no icons folder', () => {
    const change = (to: string) => (b: Project) =>
      updateStyle(b, 'S0', { values: { tint: to } });
    const dir = makeStyledRepo(change('#111111'), change('#222222'));
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(1);
    expect(mergedProject(dir).styles?.[0]?.values.tint).toBe('#111111');
    const [id] = mergeProposals(dir);
    const proposal = readProposal(dir, id!);
    expect(proposal.formatVersion).toBe(PROPOSAL_STYLES_FORMAT_VERSION);
    expect(proposal.changes).toMatchObject([
      {
        entity: 'style',
        entityId: 'S0',
        field: 'values.tint',
        from: '#ff0000',
        to: '#222222',
      },
    ]);
    expect(existsSync(join(dir, PROPOSALS, id!, 'icons'))).toBe(false);
  });

  const readPack = (dir: string): { icons: Record<string, unknown> } =>
    JSON.parse(readFileSync(join(dir, PROJECT_DIR, 'icons/brand.json'), 'utf8'));

  it('TS5-b: a pack file changed on theirs only (mapping.json changed on both) is merged', () => {
    const dir = makeStyledRepo(
      (b) => addStyle(b, 'S1', { tint: '#00ff00' }, 'Ours'),
      (b) =>
        addStyle(
          addPackIcons(b, 'brand', iconSet({ b: circle })),
          'S2',
          { tint: '#0000ff' },
          'Theirs',
        ),
    );
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(0);
    expect(Object.keys(readPack(dir).icons)).toEqual(['a', 'b']);
  });

  it('TS5-b: a pack file changed on ours only (mapping.json changed on both) keeps ours', () => {
    const dir = makeStyledRepo(
      (b) =>
        addStyle(
          addPackIcons(b, 'brand', iconSet({ b: circle })),
          'S1',
          { tint: '#00ff00' },
          'Ours',
        ),
      (b) => addStyle(b, 'S2', { tint: '#0000ff' }, 'Theirs'),
    );
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(0);
    expect(Object.keys(readPack(dir).icons)).toEqual(['a', 'b']);
  });

  it('ours deletes a pack and theirs renames and edits it: the pack comes back in the proposal with theirs file', () => {
    const dir = makeStyledRepo(
      (b) => deleteIconPack(b, 'brand'),
      (b) =>
        renameIconPack(
          addPackIcons(b, 'brand', iconSet({ b: circle })),
          'brand',
          'Theirs',
        ),
    );
    const run = git(dir, 'merge', 'theirs', '--no-edit');
    expect(run.status).toBe(1);
    expect(mergedProject(dir).iconPacks).toBeUndefined();
    const [id] = mergeProposals(dir);
    const proposal = readProposal(dir, id!);
    expect(proposal.formatVersion).toBe(PROPOSAL_STYLES_FORMAT_VERSION);
    expect(proposal.merge?.kept).toEqual([]);
    const created = proposal.changes.find((c) => c.entity === 'iconPack');
    expect(created).toMatchObject({ kind: 'create', entityId: 'brand' });
    expect(created?.to).toMatchObject({ id: 'brand', file: 'icons/brand.json' });
    const copied = readFileSync(join(dir, PROPOSALS, id!, 'icons/brand.json'), 'utf8');
    expect(copied).toBe(gitOk(dir, 'show', `theirs:${PROJECT_DIR}/icons/brand.json`));
    expect(JSON.parse(copied).icons).toHaveProperty('b');
  });
});

describe('the merge driver merges authorship (stage #4196, AU2)', () => {
  it('writes the merged `created` and `edited` stamps to the result file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-driver-'));
    folders.push(dir);
    const base = baseProject();
    const stamp = {
      by: { name: 'Bruno Lima', email: 'bruno@example.com' },
      at: '2026-12-10T11:00:00.000Z',
    };
    const stamped = (p: Project): Project => ({
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'M1' ? { ...m, created: stamp, edited: stamp } : m,
      ),
    });
    writeFileSync(join(dir, 'base'), serialize(base));
    writeFileSync(join(dir, 'ours'), serialize(renameMarking(base, 'M2', 'Ours handle')));
    writeFileSync(join(dir, 'theirs'), serialize(stamped(base)));
    const outcome = await runMergeDriver(
      {
        base: join(dir, 'base'),
        ours: join(dir, 'ours'),
        theirs: join(dir, 'theirs'),
        path: 'p/mapping.json',
      },
      new Date('2026-12-03T12:00:00.000Z'),
      { cwd: dir, env: { PATH: join(dir, 'nowhere') } },
    );
    expect(outcome.code).toBe(0);
    const merged = deserialize(readFileSync(join(dir, 'ours'), 'utf8'));
    if (!merged.ok) throw new Error('unreadable result');
    const m1 = merged.project.markings.find((m) => m.id === 'M1');
    expect(m1?.created).toEqual(stamp);
    expect(m1?.edited).toEqual(stamp);
  });
});
