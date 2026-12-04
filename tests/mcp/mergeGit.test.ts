import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyAccepted,
  decide,
  deserialize,
  isTextPackageFile,
  parseProposalText,
  replaceContainer,
  reviewTree,
  serialize,
  serializeSpec,
  toLibraryFiles,
  setMarkingRect,
  type Change,
  type Project,
  type Proposal,
  type Rect,
} from '../../src/model';
import { validateLibrary } from '../../src/model/library';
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

  /** `extra`: more files of the commit (screen images), by path from the repository's top level. */
  commit(
    message: string,
    project: Project,
    libraryVersion = 1,
    extra: Record<string, string | Uint8Array> = {},
  ): string {
    return this.fixture.commit(message, {
      '.gitattributes': 'mapping.json merge=mapping\n',
      [PROJECT]: serialize(project),
      ...libraryFiles(libraryVersion),
      ...extra,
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

/** The merged `%A`, read with the library of the repository (`version`: the one `%A`'s project cites). */
function readMerged(cap: Capture, version = 1): Project {
  const specs = new Map([
    [
      'specs/structure/structure.spec.json',
      libraryFiles(version)[`${SPEC_DIR}/structure.spec.json`]!,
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

// ---------------------------------------------------------------------------
// Images and libraries in the merge proposal (stage #3231, MR3)

const IMAGES = 'projects/demo/images';

/** Bytes that look like an image file and differ per `tag`. */
const imageBytes = (tag: string): Buffer =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]),
    Buffer.from(tag),
  ]);

/** The container `I1` pointing to another image (same size, so no marking moves). */
const withImage = (p: Project, file: string): Project =>
  replaceContainer(p, 'I1', { file, width: 1000, height: 800 });

const readProposal = (repo: Repo, id: string): Proposal => {
  const parsed = parseProposalText(
    readFileSync(join(repo.dir, PROPOSALS, id, 'proposal.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('unreadable proposal');
  return parsed.proposal;
};

/** Every file under `dir`, by path from `dir`. */
function filesIn(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesIn(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  );
}

/** Both branches replace the container's image under different paths. */
function imageBranches(repo: Repo): { oursSha: string; theirsSha: string } {
  const base = baseProject();
  repo.commit('base', base, 1, { [`${IMAGES}/screen.png`]: imageBytes('base') });
  repo.fixture.git('checkout', '-q', '-b', 'theirs');
  const theirsSha = repo.commit('theirs', withImage(base, 'images/theirs.png'), 1, {
    [`${IMAGES}/theirs.png`]: imageBytes('theirs'),
  });
  repo.fixture.git('checkout', '-q', 'main');
  const oursSha = repo.commit('ours', withImage(base, 'images/ours.png'), 1, {
    [`${IMAGES}/ours.png`]: imageBytes('ours'),
  });
  return { oursSha, theirsSha };
}

/** Accepts the changes `pick` chooses and applies them over the merged project. */
function acceptChanges(
  proposal: Proposal,
  project: Project,
  pick: (c: Change) => boolean = () => true,
) {
  const at = '2026-12-03T12:00:00.000Z';
  let next = proposal;
  for (const c of next.changes.filter(pick)) {
    const decided = decide(
      next,
      reviewTree(next, project),
      { level: 'change', id: c.id },
      'accepted',
      at,
    );
    if (!decided.ok) throw new Error(decided.reason);
    next = { ...next, decisions: decided.decisions };
  }
  return applyAccepted(project, next, at);
}

describe('images and libraries both branches changed (theirs has a commit)', () => {
  it('git merge, both replace a container image: a reviewable change with theirs copy in the proposal', async () => {
    const repo = new Repo();
    imageBranches(repo);
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();

    const outcome = await repo.runDriver(cap);

    expect(outcome.code).toBe(1);
    const [id] = proposalsOf(repo);
    expect(proposalsOf(repo)).toHaveLength(1);
    const proposal = readProposal(repo, id!);
    expect(proposal.merge?.kept).toEqual([]);
    const change = proposal.changes.find(
      (c) => c.entity === 'image' && c.field === 'file',
    );
    expect(change).toMatchObject({ entityId: 'I1', kind: 'update' });
    expect(change?.to).toMatchObject({ file: 'images/theirs-I1.png' });
    expect(outcome.message).toContain(
      `1 conflicts in ${PROPOSALS}/${id}/ (review them in the app, then git add projects/demo)`,
    );
    // Theirs' blob, byte for byte, waits in the proposal folder; nothing else is copied.
    expect(
      readFileSync(join(repo.dir, PROPOSALS, id!, 'images', 'theirs-I1.png')),
    ).toEqual(imageBytes('theirs'));
    expect(filesIn(join(repo.dir, PROPOSALS, id!)).sort()).toEqual([
      'images/theirs-I1.png',
      'proposal.json',
    ]);
    // `%A` keeps ours' image.
    expect(readMerged(cap).containers.find((c) => c.id === 'I1')?.file).toBe(
      'images/ours.png',
    );
  });

  it('accepting it through applyAccepted moves the copy to a free name (no image-exists)', async () => {
    const repo = new Repo();
    imageBranches(repo);
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();
    await repo.runDriver(cap);
    const [id] = proposalsOf(repo);
    const proposal = readProposal(repo, id!);

    const accepted = acceptChanges(proposal, readMerged(cap));

    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.project.containers.find((c) => c.id === 'I1')?.file).toBe(
      'images/theirs-I1.png',
    );
    expect(accepted.files).toEqual([
      {
        from: `proposals/${id}/images/theirs-I1.png`,
        to: 'images/theirs-I1.png',
      },
    ]);
    // The target name is free in the work tree (git brought `theirs.png`, not `theirs-I1.png`).
    expect(existsSync(join(repo.dir, 'projects/demo/images/theirs-I1.png'))).toBe(false);
  });

  it('git merge, both update the structure library: one specialization change, theirs package files in the proposal', async () => {
    const repo = new Repo();
    const base = baseProject();
    repo.commit('base', base, 1);
    repo.fixture.git('checkout', '-q', '-b', 'theirs');
    repo.commit('theirs', withVersion(base, 3), 3);
    repo.fixture.git('checkout', '-q', 'main');
    repo.commit('ours', withVersion(base, 2), 2);
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();

    const outcome = await repo.runDriver(cap);

    expect(outcome.code).toBe(1);
    const [id] = proposalsOf(repo);
    const proposal = readProposal(repo, id!);
    expect(proposal.merge?.kept).toEqual([]);
    const changes = proposal.changes.filter((c) => c.entity === 'specialization');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ entityId: 'structure' });
    // Theirs' package files (version 3) are under proposals/<id>/specs/structure/…
    const folder = join(repo.dir, PROPOSALS, id!, 'specs', 'structure');
    expect(filesIn(folder).sort()).toEqual([
      'components/panel.json',
      'components/strip.json',
      'components/tile.json',
      'structure.spec.json',
    ]);
    const theirsLibrary = libraryFiles(3);
    for (const file of filesIn(folder)) {
      expect(readFileSync(join(folder, file), 'utf8')).toBe(
        theirsLibrary[`${SPEC_DIR}/${file}`],
      );
    }
    // The app's package check passes on them, the way applying the change reads the package.
    const files = new Map<string, string>(
      filesIn(folder)
        .filter(isTextPackageFile)
        .map((file) => [file, readFileSync(join(folder, file), 'utf8')] as const),
    );
    const to = changes[0]!.to as unknown as { spec: Parameters<typeof serializeSpec>[0] };
    files.set('structure.spec.json', serializeSpec(to.spec));
    const previous = readMerged(cap, 2).specializations[0]?.spec ?? undefined;
    const entries = [...files].map(([path, text]) => ({ path: `pkg/${path}`, text }));
    const report = validateLibrary({
      files: toLibraryFiles('pkg', entries),
      ...(previous ? { previous } : {}),
      level: 3,
    });
    expect(report.ok).toBe(true);
    // `%A` keeps ours' version.
    expect(readMerged(cap, 2).specializations[0]?.version).toBe(2);
  });

  it('a git rebase brings theirs commit too: the image is copied from it', async () => {
    const repo = new Repo();
    imageBranches(repo);
    repo.fixture.git('checkout', '-q', '-b', 'work', 'main');
    repo.conflict('rebase', 'theirs');
    const cap = repo.capture();

    const outcome = await repo.runDriver(cap);

    expect(outcome.code).toBe(1);
    const [id] = proposalsOf(repo);
    // In a rebase "ours" is the branch being rebased onto (`theirs`) and "theirs" is the replayed commit (`main`'s).
    expect(readFileSync(join(repo.dir, PROPOSALS, id!, 'images', 'ours-I1.png'))).toEqual(
      imageBytes('ours'),
    );
  });
});

describe('images both branches changed, no theirs commit', () => {
  it('git cherry-pick: the image change stays kept and nothing is copied', async () => {
    const repo = new Repo();
    const sha = imageBranches(repo);
    repo.conflict('cherry-pick', sha.theirsSha);
    const cap = repo.capture();

    const outcome = await repo.runDriver(cap);

    expect(outcome.code).toBe(1);
    expect(outcome.message).toBe(
      `mapping-merge: ${PROJECT}: 1 kept from ours: image I1 (file) (review the kept items, then git add projects/demo)`,
    );
    expect(proposalsOf(repo)).toEqual([]);
    expect(existsSync(join(repo.dir, PROPOSALS))).toBe(false);
  });

  it('git merge-tree --write-tree: the same, kept and nothing copied', async () => {
    const repo = new Repo();
    imageBranches(repo);
    repo.conflict('merge-tree', '--write-tree', 'main', 'theirs');
    const cap = repo.capture();
    expect(Object.keys(cap.env).some((k) => k.startsWith('GITHEAD_'))).toBe(false);

    const outcome = await repo.runDriver(cap);

    expect(outcome.code).toBe(1);
    expect(outcome.message).toContain('1 kept from ours: image I1 (file)');
    expect(outcome.message).not.toContain('conflicts in');
    expect(proposalsOf(repo)).toEqual([]);
  });

  it('a theirs image git cannot give (not in its commit) stays kept: nothing is half copied', async () => {
    const repo = new Repo();
    const base = baseProject();
    repo.commit('base', base, 1, { [`${IMAGES}/screen.png`]: imageBytes('base') });
    repo.fixture.git('checkout', '-q', '-b', 'theirs');
    // Theirs cites `images/theirs.png` but never committed it.
    repo.commit('theirs', withImage(base, 'images/theirs.png'), 1);
    repo.fixture.git('checkout', '-q', 'main');
    repo.commit('ours', withImage(base, 'images/ours.png'), 1, {
      [`${IMAGES}/ours.png`]: imageBytes('ours'),
    });
    repo.conflict('merge', '--no-edit', 'theirs');
    const cap = repo.capture();

    const outcome = await repo.runDriver(cap);

    expect(outcome.code).toBe(1);
    expect(outcome.message).toContain('1 kept from ours: image I1 (file)');
    expect(proposalsOf(repo)).toEqual([]);
  });
});
