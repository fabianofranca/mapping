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
import { webcrypto } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  parseProposalText,
  renameMarking,
  type Proposal,
  replaceContainer,
  serialize,
  serializeProposal,
  setMarkingRect,
  type Project,
  type Rect,
} from '../../src/model';
import { runMergeDriver } from '../../mcp/mergeDriver';
import { createAheadCounter } from '../../src/storage/git/mergeBase';
import { openGitRepo, type GitObject, type GitRepo } from '../../src/storage/git/repo';
import {
  computeMergePlan,
  discardMerge,
  mergeRowInfoOf,
  planMergeSafely,
  prepareMerge,
  type MergeCandidate,
  type MergeDeps,
  type MergeEnv,
  type MergeHooks,
  type MergePlan,
  type PreparedMerge,
} from '../../src/store/gitMerge';
import { commitSafely } from '../../src/store/gitCommit';
import { parseMergeMessage } from '../../src/storage/git/mergeWrite';
import { GitFixture } from '../support/gitFixture';
import { sampleProject } from '../model/fixtures';
import { addStructured, structureBase } from '../support/structureLibrary';
import type { MemoryDirectory } from '../storage/memoryFs';

// The merge plan (stage #4763, GW4, decisions 19 to 22 and 24): what merging a branch into the
// current one would do, computed from a real git repository, with nothing written.

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
const temps: string[] = [];
afterAll(() => {
  fixtures.forEach((f) => f.remove());
  temps.forEach((d) => rmSync(d, { recursive: true, force: true }));
});

const NOW = new Date('2026-12-03T12:00:00.000Z');
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

type Files = Record<string, string | Uint8Array | null>;

function envOf(root: MemoryDirectory, projectPath: readonly string[]): MergeEnv {
  return {
    root,
    projectPath,
    inflate,
    flush: () => Promise.resolve(),
    now: () => NOW,
    suffix: () => 'abcd',
  };
}

function candidateOf(name: string, hash: string): MergeCandidate {
  return { name, ref: `refs/heads/${name}`, hash, remote: null };
}

// ---------------------------------------------------------------------------- the plain repository

const PROJECT = 'proj';
const MAPPING = 'proj/mapping.json';

interface Built {
  readonly fixture: GitFixture;
  readonly base: Project;
  readonly baseSha: string;
  readonly oursSha: string;
  readonly theirsSha: string;
}

interface BuildOptions {
  readonly ours?: (p: Project) => Project;
  readonly theirs?: (p: Project) => Project;
  readonly baseFiles?: Files;
  readonly oursFiles?: Files;
  readonly theirsFiles?: Files;
  /** The `.gitattributes` line that routes the project's `mapping.json` to the driver. Default: yes. */
  readonly attributes?: boolean;
  /** Ours has no commit of its own: `HEAD` stays on the base. */
  readonly noOurs?: boolean;
  /** `merge.mapping.driver` in `.git/config`. Default: no. */
  readonly driver?: boolean;
}

/** `main`: base then ours; `theirs`: base then theirs. The working tree ends on `main`. */
function build(options: BuildOptions = {}): Built {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  if (options.driver)
    fixture.git('config', 'merge.mapping.driver', 'mapping-merge %O %A %B %P');
  const base = sampleProject();
  const attributes: Files =
    options.attributes === false
      ? {}
      : { '.gitattributes': 'mapping.json merge=mapping\n' };
  const baseSha = fixture.commit('base', {
    ...attributes,
    'README.md': 'readme\n',
    [MAPPING]: serialize(base),
    'proj/images/lateral.jpg': PNG,
    'proj/conversations/t1.json': '{"t":1}\n',
    'other/a.txt': 'a\n',
    'other/b.txt': 'b\n',
    ...options.baseFiles,
  });
  fixture.git('checkout', '-q', '-b', 'theirs');
  const theirsSha = fixture.commit('theirs', {
    ...(options.theirs ? { [MAPPING]: serialize(options.theirs(base)) } : {}),
    ...options.theirsFiles,
  });
  fixture.git('checkout', '-q', 'main');
  const oursSha = options.noOurs
    ? baseSha
    : fixture.commit('ours', {
        ...(options.ours ? { [MAPPING]: serialize(options.ours(base)) } : {}),
        ...options.oursFiles,
      });
  return { fixture, base, baseSha, oursSha, theirsSha };
}

const theirsOf = (b: Built): MergeCandidate => candidateOf('theirs', b.theirsSha);

async function planOf(
  b: Built,
  tweak: (root: MemoryDirectory) => Promise<void> | void = () => undefined,
  projectPath: readonly string[] = [PROJECT],
) {
  const root = await b.fixture.toMemory();
  await tweak(root);
  return computeMergePlan(envOf(root, projectPath), theirsOf(b));
}

function ready(result: { plan: MergePlan }) {
  if (result.plan.status !== 'ready') {
    throw new Error(`not ready: ${JSON.stringify(result.plan)}`);
  }
  return result.plan;
}

function terminal(result: { plan: MergePlan }) {
  if (result.plan.status !== 'terminal') {
    throw new Error(`not terminal: ${JSON.stringify(result.plan)}`);
  }
  return result.plan;
}

const rename = (id: string, name: string) => (p: Project) => renameMarking(p, id, name);

// ------------------------------------------------------------------- (a) parity with the merge driver

const DEMO = 'projects/demo';
const DEMO_MAPPING = `${DEMO}/mapping.json`;
const FIXTURE_DIR = 'tests/fixtures/structure';
const readFixture = (path: string): string =>
  readFileSync(join(FIXTURE_DIR, path), 'utf8');

/** The `structure` library files as the repository stores them. */
function libraryFiles(version: number): Files {
  const spec = readFixture('structure.spec.json').replace(
    '"version": 1,',
    `"version": ${version},`,
  );
  return {
    [`${DEMO}/specs/structure/structure.spec.json`]: spec,
    ...Object.fromEntries(
      ['panel', 'strip', 'tile'].map((id) => [
        `${DEMO}/specs/structure/components/${id}.json`,
        readFixture(`components/${id}.json`),
      ]),
    ),
  };
}

const PANEL_1: Rect = { x: 40, y: 40, width: 400, height: 300 };
const PANEL_2: Rect = { x: 500, y: 40, width: 400, height: 300 };

function structureProject(): Project {
  const one = addStructured(structureBase, 'P1', 'panel', { rect: PANEL_1 });
  return addStructured(one, 'P2', 'panel', { rect: PANEL_2 });
}

const withVersion = (p: Project, version: number): Project => ({
  ...p,
  specializations: p.specializations.map((s) => ({ ...s, version })),
});

const imageBytes = (tag: string): Buffer =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]),
    Buffer.from(tag),
  ]);

interface Demo {
  readonly fixture: GitFixture;
  readonly baseSha: string;
  readonly oursSha: string;
  readonly theirsSha: string;
}

interface DemoSide {
  readonly project: Project;
  readonly version?: number;
  readonly files?: Files;
}

/** The structure library project in `projects/demo`: base, ours on `main`, theirs on `theirs`. */
function buildDemo(base: DemoSide, ours: DemoSide, theirs: DemoSide): Demo {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const commit = (message: string, side: DemoSide): string =>
    fixture.commit(message, {
      '.gitattributes': 'mapping.json merge=mapping\n',
      [DEMO_MAPPING]: serialize(side.project),
      ...libraryFiles(side.version ?? 1),
      ...side.files,
    });
  const baseSha = commit('base', base);
  fixture.git('checkout', '-q', '-b', 'theirs');
  const theirsSha = commit('theirs', theirs);
  fixture.git('checkout', '-q', 'main');
  const oursSha = commit('ours', ours);
  return { fixture, baseSha, oursSha, theirsSha };
}

interface DriverRun {
  readonly code: 0 | 1;
  readonly message: string | null;
  readonly merged: string;
  readonly proposal: ReturnType<typeof parseProposalText> | null;
  readonly proposalFiles: Map<string, Buffer>;
}

/** Every file under `dir`, by path from `dir`. */
function filesIn(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesIn(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  );
}

/** Runs the real driver over the three versions of the demo project (theirs known by `GITHEAD_*`). */
async function runDriverOn(d: Demo): Promise<DriverRun> {
  const dir = mkdtempSync(join(tmpdir(), 'mapping-merge-parity-'));
  temps.push(dir);
  const show = (sha: string): string => d.fixture.git('show', `${sha}:${DEMO_MAPPING}`);
  writeFileSync(join(dir, 'base'), show(d.baseSha));
  writeFileSync(join(dir, 'ours'), show(d.oursSha));
  writeFileSync(join(dir, 'theirs'), show(d.theirsSha));
  const outcome = await runMergeDriver(
    {
      base: join(dir, 'base'),
      ours: join(dir, 'ours'),
      theirs: join(dir, 'theirs'),
      path: DEMO_MAPPING,
    },
    NOW,
    {
      cwd: d.fixture.dir,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        [`GITHEAD_${d.theirsSha}`]: 'theirs',
      },
    },
  );
  const proposals = join(d.fixture.dir, DEMO, 'proposals');
  const [id] = existsSync(proposals) ? readdirSync(proposals) : [];
  const proposalFiles = new Map<string, Buffer>();
  let proposal: DriverRun['proposal'] = null;
  if (id !== undefined) {
    const folder = join(proposals, id);
    proposal = parseProposalText(
      readFileSync(join(folder, 'proposal.json'), 'utf8').replace(id, 'ID'),
    );
    for (const file of filesIn(folder)) {
      if (file !== 'proposal.json')
        proposalFiles.set(file, readFileSync(join(folder, file)));
    }
  }
  return {
    code: outcome.code,
    message: outcome.message,
    merged: readFileSync(join(dir, 'ours'), 'utf8'),
    proposal,
    proposalFiles,
  };
}

async function demoPlan(d: Demo) {
  const root = await d.fixture.toMemory();
  return computeMergePlan(
    envOf(root, ['projects', 'demo']),
    candidateOf('theirs', d.theirsSha),
  );
}

function preparedOf(result: { prepared: PreparedMerge | null }): PreparedMerge {
  if (result.prepared === null) throw new Error('no prepared merge');
  return result.prepared;
}

/** The planned proposal as the driver would have stored it, with the id normalized. */
function normalized(
  prepared: PreparedMerge,
): ReturnType<typeof parseProposalText> | null {
  if (prepared.proposal === null) return null;
  return parseProposalText(serializeProposal({ ...prepared.proposal, id: 'ID' }));
}

describe('the plan equals what the merge driver produces (decision 20)', () => {
  const ours = (p: Project) => setMarkingRect(p, 'P2', { ...PANEL_2, y: 400 });
  const theirsTile = (p: Project) =>
    addStructured(p, 'T1', 'tile', { parentId: 'P1', slot: 'left' });

  it('a clean merge: the same project and the same count of changes', async () => {
    const base = structureProject();
    const d = buildDemo(
      { project: base },
      { project: ours(base) },
      { project: theirsTile(base) },
    );
    const result = await demoPlan(d);
    const driver = await runDriverOn(d);
    const plan = ready(result);
    const prepared = preparedOf(result);
    expect(driver.code).toBe(0);
    expect(serialize(prepared.project as Project)).toBe(driver.merged);
    expect(prepared.proposal).toBeNull();
    expect(driver.message).toBe(
      `mapping-merge: ${DEMO_MAPPING}: merged ${plan.direct} changes from theirs`,
    );
    expect(plan.conflicts).toBe(0);
  });

  it('conflicting changes: the same project and the same proposal', async () => {
    const base = structureProject();
    const d = buildDemo(
      { project: base },
      { project: setMarkingRect(base, 'P2', { ...PANEL_2, y: 400 }) },
      { project: setMarkingRect(base, 'P2', { ...PANEL_2, y: 500 }) },
    );
    const result = await demoPlan(d);
    const driver = await runDriverOn(d);
    const plan = ready(result);
    const prepared = preparedOf(result);
    expect(driver.code).toBe(1);
    expect(serialize(prepared.project as Project)).toBe(driver.merged);
    expect(normalized(prepared)).toEqual(driver.proposal);
    expect(plan.conflicts).toBeGreaterThan(0);
    expect(plan.conflicts).toBe(prepared.proposal?.changes.length);
    expect(prepared.proposal?.id).toBe('merge-20261203-120000-abcd');
    expect(prepared.proposal?.createdAt).toBe(NOW.toISOString());
  });

  it('both replaced a container image: theirs image is carried with the proposal', async () => {
    const base = structureProject();
    const withImage = (file: string) =>
      replaceContainer(base, 'I1', { file, width: 1000, height: 800 });
    const d = buildDemo(
      { project: base, files: { [`${DEMO}/images/screen.png`]: imageBytes('base') } },
      {
        project: withImage('images/ours.png'),
        files: { [`${DEMO}/images/ours.png`]: imageBytes('ours') },
      },
      {
        project: withImage('images/theirs.png'),
        files: { [`${DEMO}/images/theirs.png`]: imageBytes('theirs') },
      },
    );
    const result = await demoPlan(d);
    const driver = await runDriverOn(d);
    const plan = ready(result);
    const prepared = preparedOf(result);
    expect(serialize(prepared.project as Project)).toBe(driver.merged);
    expect(normalized(prepared)).toEqual(driver.proposal);
    expect([...prepared.proposalFiles.images.keys()]).toEqual(['images/theirs-I1.png']);
    expect(
      Buffer.from(
        prepared.proposalFiles.images.get('images/theirs-I1.png') as Uint8Array,
      ),
    ).toEqual(imageBytes('theirs'));
    expect(driver.proposalFiles.get('images/theirs-I1.png')).toEqual(
      imageBytes('theirs'),
    );
    expect(plan.conflicts).toBeGreaterThan(0);
  });

  it('both updated the library: the package files are carried and its tree conflict is covered', async () => {
    const base = structureProject();
    const d = buildDemo(
      { project: base },
      { project: withVersion(base, 2), version: 2 },
      { project: withVersion(base, 3), version: 3 },
    );
    const result = await demoPlan(d);
    const driver = await runDriverOn(d);
    // Git itself conflicts on the spec file both branches changed; the proposal covers it.
    const plan = ready(result);
    const prepared = preparedOf(result);
    expect(serialize(prepared.project as Project)).toBe(driver.merged);
    expect(normalized(prepared)).toEqual(driver.proposal);
    const carried = [...prepared.proposalFiles.packages.keys()].sort();
    expect(carried).toEqual(
      [...driver.proposalFiles.keys()].filter((f) => f.startsWith('specs/')).sort(),
    );
    expect(carried).toContain('specs/structure/structure.spec.json');
    for (const [file, bytes] of prepared.proposalFiles.packages) {
      expect(driver.proposalFiles.get(file)).toEqual(Buffer.from(bytes));
    }
    expect(plan.conflicts).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------------------------ (b) base cases

describe('histories with no usable base (decision 19)', () => {
  it('unrelated histories: terminal no-base', async () => {
    const b = build();
    b.fixture.git('checkout', '-q', '--orphan', 'other');
    b.fixture.git('rm', '-rf', '-q', '.');
    const sha = b.fixture.commit('unrelated', { 'x.txt': 'x\n' });
    b.fixture.git('checkout', '-q', 'main');
    const root = await b.fixture.toMemory();
    const result = await computeMergePlan(
      envOf(root, [PROJECT]),
      candidateOf('other', sha),
    );
    expect(terminal(result).reasons).toEqual([{ kind: 'no-base' }]);
    expect(result.prepared).toBeNull();
    expect(terminal(result).projectFolder).toBe(PROJECT);
  });

  it('a criss-cross: terminal criss-cross', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    fixture.commit('base', { 'a.txt': 'a\n', [MAPPING]: serialize(sampleProject()) });
    fixture.git('checkout', '-q', '-b', 'side');
    fixture.commit('c2', { 'b.txt': 'b\n' });
    fixture.git('checkout', '-q', 'main');
    const c1 = fixture.commit('c1', { 'c.txt': 'c\n' });
    fixture.merge('side', 'm1');
    fixture.git('checkout', '-q', 'side');
    fixture.merge(c1, 'm2');
    const tip = fixture.git('rev-parse', 'HEAD').trim();
    fixture.git('checkout', '-q', 'main');
    const root = await fixture.toMemory();
    const result = await computeMergePlan(
      envOf(root, [PROJECT]),
      candidateOf('side', tip),
    );
    expect(terminal(result).reasons).toEqual([{ kind: 'criss-cross' }]);
  });

  it('a shallow clone that lacks the commit: terminal shallow', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    fixture.commit('one', { [MAPPING]: serialize(sampleProject()) });
    const two = fixture.commit('two', { 'x.txt': '2\n' });
    fixture.commit('three', { 'x.txt': '3\n' });
    const clone = fixture.shallowClone(1);
    fixtures.push(clone);
    const root = await clone.toMemory();
    const result = await computeMergePlan(
      envOf(root, [PROJECT]),
      candidateOf('old', two),
    );
    expect(terminal(result).reasons).toEqual([{ kind: 'shallow' }]);
  });
});

// ------------------------------------------------------------------------- (c) conflicts that stop

describe('conflicts the app does not resolve (decision 22)', () => {
  it('a file outside the project both changed: terminal, outside', async () => {
    const b = build({
      oursFiles: { 'README.md': 'ours readme\n' },
      theirsFiles: { 'README.md': 'theirs readme\n' },
    });
    const plan = terminal(await planOf(b));
    expect(plan.reasons).toEqual([
      { kind: 'conflict', path: 'README.md', inside: false, conflict: 'content' },
    ]);
  });

  it('a conversation of the project both changed: terminal, inside', async () => {
    const b = build({
      oursFiles: { 'proj/conversations/t1.json': '{"ours":1}\n' },
      theirsFiles: { 'proj/conversations/t1.json': '{"theirs":1}\n' },
    });
    const plan = terminal(await planOf(b));
    expect(plan.reasons).toEqual([
      {
        kind: 'conflict',
        path: 'proj/conversations/t1.json',
        inside: true,
        conflict: 'content',
      },
    ]);
  });

  it('collects every reason, not only the first', async () => {
    const b = build({
      oursFiles: { 'README.md': 'o\n', 'other/a.txt': null },
      theirsFiles: { 'README.md': 't\n', 'other/a.txt': 'changed\n' },
    });
    const plan = terminal(await planOf(b));
    expect(
      plan.reasons.map((r) => (r.kind === 'conflict' ? [r.path, r.conflict] : r)),
    ).toEqual([
      ['README.md', 'content'],
      ['other/a.txt', 'modify-delete'],
    ]);
  });

  it.each([
    { driver: false, attributes: false, set: false },
    { driver: true, attributes: false, set: false },
    { driver: false, attributes: true, set: false },
    { driver: true, attributes: true, set: true },
  ])(
    'driverSet needs the config and the attribute: %j',
    async ({ driver, attributes, set }) => {
      const b = build({
        driver,
        attributes,
        oursFiles: { 'README.md': 'o\n' },
        theirsFiles: { 'README.md': 't\n' },
      });
      expect(terminal(await planOf(b)).driverSet).toBe(set);
    },
  );

  it('the project at the repository root: its folder is "."', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    fixture.commit('base', {
      'mapping.json': serialize(sampleProject()),
      'a.txt': 'a\n',
    });
    fixture.git('checkout', '-q', '-b', 'theirs');
    const theirs = fixture.commit('theirs', { 'a.txt': 't\n' });
    fixture.git('checkout', '-q', 'main');
    fixture.commit('ours', { 'a.txt': 'o\n' });
    const root = await fixture.toMemory();
    const plan = terminal(
      await computeMergePlan(envOf(root, []), candidateOf('theirs', theirs)),
    );
    expect(plan.projectFolder).toBe('.');
    expect(plan.reasons).toEqual([
      { kind: 'conflict', path: 'a.txt', inside: true, conflict: 'content' },
    ]);
  });

  it('different project ids: terminal different-projects', async () => {
    const b = build({
      ours: rename('M1', 'Ours'),
      theirs: (p) => ({
        ...rename('M1', 'Theirs')(p),
        project: { ...p.project, id: 'another' },
      }),
    });
    expect(terminal(await planOf(b)).reasons).toEqual([{ kind: 'different-projects' }]);
  });

  it('theirs removes mapping.json and ours left it alone: terminal project-removed, not a conflict', async () => {
    const b = build({ ours: undefined, theirsFiles: { [MAPPING]: null } });
    expect(terminal(await planOf(b)).reasons).toEqual([{ kind: 'project-removed' }]);
  });

  it('a side that is not a project: terminal unreadable-project with the side', async () => {
    const b = build({
      ours: rename('M1', 'Ours'),
      theirsFiles: { [MAPPING]: 'not json' },
    });
    expect(terminal(await planOf(b)).reasons).toEqual([
      { kind: 'unreadable-project', side: 'theirs' },
    ]);
  });
});

// ----------------------------------------------------------------------------------- (d) covered

describe('conflicts the project merge covers (decision 22)', () => {
  it('an image both changed in place: kept or in the proposal, not terminal', async () => {
    const resize = (width: number, height: number) => (p: Project) =>
      replaceContainer(p, 'I1', { file: 'images/lateral.jpg', width, height });
    const b = build({
      ours: resize(2000, 1500),
      theirs: resize(1000, 750),
      oursFiles: { 'proj/images/lateral.jpg': imageBytes('ours') },
      theirsFiles: { 'proj/images/lateral.jpg': imageBytes('theirs') },
    });
    const result = await planOf(b);
    const plan = ready(result);
    expect(plan.conflicts + plan.kept).toBeGreaterThan(0);
    // The image itself is not written: the working tree keeps ours.
    expect(preparedOf(result).taken.map((t) => t.path)).not.toContain(
      'proj/images/lateral.jpg',
    );
  });

  it('the same image changed with nothing in the project to cover it: terminal inside', async () => {
    const b = build({
      oursFiles: { 'proj/images/lateral.jpg': imageBytes('ours') },
      theirsFiles: { 'proj/images/lateral.jpg': imageBytes('theirs') },
    });
    expect(terminal(await planOf(b)).reasons).toEqual([
      {
        kind: 'conflict',
        path: 'proj/images/lateral.jpg',
        inside: true,
        conflict: 'content',
      },
    ]);
  });
});

// ------------------------------------------------------------------------------------- (e) ready

describe('a merge the app can prepare (decision 24)', () => {
  it('theirs-only changes: the project comes in whole, files outside are counted, no proposal', async () => {
    const b = build({
      noOurs: true,
      theirs: rename('M1', 'Theirs door'),
      theirsFiles: {
        'README.md': 'new readme\n',
        'docs/guide.md': 'guide\n',
        'other/b.txt': null,
      },
    });
    const result = await planOf(b);
    const plan = ready(result);
    expect(plan).toMatchObject({
      status: 'ready',
      direct: 1,
      conflicts: 0,
      outside: 3,
      kept: 0,
      fastForward: true,
      base: { hash: b.baseSha },
    });
    expect(plan.base.subject).toBe('base');
    const prepared = preparedOf(result);
    expect(prepared.proposal).toBeNull();
    expect(prepared.headHash).toBe(b.oursSha);
    expect(prepared.theirsHash).toBe(b.theirsSha);
    expect(prepared.baseHash).toBe(b.baseSha);
    expect(prepared.taken.map((t) => [t.path, t.change])).toEqual([
      ['README.md', 'modify'],
      ['docs/guide.md', 'add'],
      ['other/b.txt', 'delete'],
      [MAPPING, 'modify'],
    ]);
    expect(prepared.project?.markings.find((m) => m.id === 'M1')?.name).toBe(
      'Theirs door',
    );
  });

  it('both changed the project without a conflict: not a fast forward, direct counts theirs', async () => {
    const b = build({
      ours: rename('M1', 'Ours door'),
      theirs: (p) => setMarkingRect(p, 'M4', { x: 10, y: 10, width: 50, height: 50 }),
    });
    const result = await planOf(b);
    const plan = ready(result);
    expect(plan.fastForward).toBe(false);
    expect(plan.direct).toBe(1);
    expect(plan.conflicts).toBe(0);
    const project = preparedOf(result).project as Project;
    expect(project.markings.find((m) => m.id === 'M1')?.name).toBe('Ours door');
    expect(project.markings.find((m) => m.id === 'M4')?.rect.width).toBe(50);
  });

  it('conflicts go to a merge proposal with the planned id', async () => {
    const b = build({ ours: rename('M1', 'Ours'), theirs: rename('M1', 'Theirs') });
    const result = await planOf(b);
    const plan = ready(result);
    expect(plan.conflicts).toBe(1);
    const prepared = preparedOf(result);
    expect(prepared.proposal?.id).toBe('merge-20261203-120000-abcd');
    expect(prepared.proposal?.origin).toBe('git merge');
    expect(prepared.proposal?.changes).toHaveLength(1);
  });

  it('theirs changed nothing in the project: no project to write', async () => {
    const b = build({ ours: rename('M1', 'Ours'), theirsFiles: { 'docs/x.md': 'x\n' } });
    const result = await planOf(b);
    expect(ready(result)).toMatchObject({ direct: 0, conflicts: 0, outside: 1 });
    expect(preparedOf(result).project).toBeNull();
  });

  it('the tip is already merged into HEAD: nothing to take', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    b.fixture.git('merge', '-q', '--no-edit', 'theirs');
    const root = await b.fixture.toMemory();
    const result = await computeMergePlan(envOf(root, [PROJECT]), theirsOf(b));
    expect(ready(result)).toMatchObject({ direct: 0, outside: 0, fastForward: false });
  });
});

// ----------------------------------------------------------------------------------- (f) refusals

describe('what stops the plan before it starts (decision 24)', () => {
  it('a detached HEAD', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    b.fixture.git('checkout', '-q', '--detach');
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({ status: 'refused', refusal: { kind: 'detached-head' } });
  });

  it('a merge in progress', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    writeFileSync(join(b.fixture.dir, '.git', 'MERGE_HEAD'), `${b.theirsSha}\n`);
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: { kind: 'merge-in-progress' },
    });
  });

  it('an index lock is a repository refusal', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    writeFileSync(join(b.fixture.dir, '.git', 'index.lock'), '');
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: {
        kind: 'repo',
        refusal: { kind: 'unsupported-write', reason: 'index-lock' },
      },
    });
  });

  it('a project file that is modified in the working tree', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    writeFileSync(join(b.fixture.dir, MAPPING), '{"edited":true}\n');
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: { kind: 'dirty', paths: [MAPPING], project: true },
    });
  });

  it('a project file that is staged', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    writeFileSync(join(b.fixture.dir, MAPPING), '{"edited":true}\n');
    b.fixture.git('add', MAPPING);
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: { kind: 'dirty', paths: [MAPPING], project: true },
    });
  });

  it('a file outside the project that is modified: project is false', async () => {
    const b = build({ theirsFiles: { 'README.md': 'theirs readme\n' } });
    writeFileSync(join(b.fixture.dir, 'README.md'), 'my local edit\n');
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: { kind: 'dirty', paths: ['README.md'], project: false },
    });
  });

  it('a file theirs deletes that is gone from the working tree', async () => {
    const b = build({ theirsFiles: { 'other/b.txt': null } });
    rmSync(join(b.fixture.dir, 'other/b.txt'));
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: { kind: 'dirty', paths: ['other/b.txt'] },
    });
  });

  it('a change on a path the merge does not write is fine', async () => {
    const b = build({ theirsFiles: { 'docs/x.md': 'x\n' } });
    writeFileSync(join(b.fixture.dir, 'README.md'), 'my local edit\n');
    expect((await planOf(b)).plan.status).toBe('ready');
  });

  it('an untracked file where theirs adds one', async () => {
    const b = build({ theirsFiles: { 'docs/x.md': 'x\n' } });
    b.fixture.git('checkout', '-q', 'theirs');
    const added = b.fixture.commit('adds notes', { 'notes.txt': 'theirs\n' });
    b.fixture.git('checkout', '-q', 'main');
    writeFileSync(join(b.fixture.dir, 'notes.txt'), 'mine\n');
    const root = await b.fixture.toMemory();
    const { plan } = await computeMergePlan(
      envOf(root, [PROJECT]),
      candidateOf('theirs', added),
    );
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: { kind: 'untracked', paths: ['notes.txt'] },
    });
  });

  it('a folder where theirs adds a file', async () => {
    const b = build({ theirsFiles: { docs: 'a file named docs\n' } });
    mkdirSyncIn(b.fixture.dir, 'docs/inner');
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: { kind: 'untracked', paths: ['docs'] },
    });
  });

  it('a file where theirs adds a folder', async () => {
    const b = build({ theirsFiles: { 'docs/x.md': 'x\n' } });
    writeFileSync(join(b.fixture.dir, 'docs'), 'a file in the way\n');
    const { plan } = await planOf(b);
    expect(plan).toMatchObject({
      status: 'refused',
      refusal: { kind: 'untracked', paths: ['docs/x.md'] },
    });
  });

  it('a flush that fails stops the plan', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    const root = await b.fixture.toMemory();
    const env = {
      ...envOf(root, [PROJECT]),
      flush: () => Promise.resolve({ ok: false }),
    };
    expect((await computeMergePlan(env, theirsOf(b))).plan.status).toBe('error');
  });

  it('planMergeSafely turns an unexpected throw into an error plan', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    const root = await b.fixture.toMemory();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const env = {
      ...envOf(root, [PROJECT]),
      flush: () => Promise.reject(new Error('boom')),
    };
    expect(await planMergeSafely(env, theirsOf(b))).toEqual({
      status: 'error',
      candidate: theirsOf(b),
    });
    error.mockRestore();
  });

  it('planMergeSafely returns the plan alone', async () => {
    const b = build({ theirs: rename('M1', 'T') });
    const root = await b.fixture.toMemory();
    const plan = await planMergeSafely(envOf(root, [PROJECT]), theirsOf(b));
    expect(plan.status).toBe('ready');
  });
});

function mkdirSyncIn(dir: string, path: string): void {
  // `docs/inner` is a folder in the working tree that nothing tracks.
  const full = join(dir, path);
  mkdirSync(full, { recursive: true });
  writeFileSync(join(full, 'file.txt'), 'untracked\n');
}

// ------------------------------------------------------------------------------------- (g) row info

describe('the row info of the branch list (decision 19)', () => {
  async function rowSetup() {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    fixture.commit('base', { 'README.md': 'r\n', [MAPPING]: serialize(sampleProject()) });
    const merged = fixture.commit('old work', { 'a.txt': 'a\n' });
    fixture.git('checkout', '-q', '-b', 'docs');
    fixture.commit('docs one', { 'README.md': 'r2\n' });
    fixture.commit('docs two\n\nbody', { 'README.md': 'r3\n' });
    fixture.git('checkout', '-q', '-b', 'edits', 'main');
    fixture.commit('edit the project', {
      [MAPPING]: serialize(renameMarking(sampleProject(), 'M1', 'X')),
    });
    fixture.git('checkout', '-q', 'main');
    fixture.commit('head', { 'b.txt': 'b\n' });
    const root = await fixture.toMemory();
    const opened = await openGitRepo(root, { inflate });
    if (opened.status !== 'ok') throw new Error('no repo');
    const head = (await opened.repo.readHead()).hash as string;
    return { fixture, merged, repo: opened.repo, head };
  }

  const rowOf = async (
    s: Awaited<ReturnType<typeof rowSetup>>,
    name: string,
    hash = s.fixture.git('rev-parse', name).trim(),
  ) =>
    mergeRowInfoOf(
      { repo: s.repo, headHash: s.head, projectPath: [PROJECT] },
      createAheadCounter(s.repo, s.head),
      candidateOf(name, hash),
    );

  it('ahead equals git rev-list --count HEAD..tip', async () => {
    const s = await rowSetup();
    for (const name of ['docs', 'edits']) {
      const info = await rowOf(s, name);
      const count = Number(s.fixture.git('rev-list', '--count', `HEAD..${name}`).trim());
      expect(info?.ahead).toBe(count);
      expect(info?.capped).toBe(false);
      expect(info?.merged).toBe(false);
    }
  });

  it('ahead equals git rev-list --count for every branch of a busy history, commits in one second (F4)', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const same = { sameDate: true };
    fixture.commit(
      'c1',
      { 'README.md': 'r\n', [MAPPING]: serialize(sampleProject()) },
      same,
    );
    fixture.git('branch', 'from-base');
    fixture.commit('c2', { 'a.txt': 'a\n' }, same);
    fixture.git('checkout', '-q', '-b', 'merged-already');
    fixture.commit('c3', { 'b.txt': 'b\n' }, same);
    fixture.git('checkout', '-q', 'main');
    fixture.git('merge', '-q', '--no-ff', '-m', 'merge c3', 'merged-already');
    fixture.git('checkout', '-q', '-b', 'ahead', 'from-base');
    fixture.commit('d1', { 'd1.txt': '1\n' }, same);
    fixture.commit('d2', { 'd2.txt': '2\n' }, same);
    fixture.git('checkout', '-q', 'main');
    for (const n of ['e1', 'e2', 'e3']) fixture.commit(n, { [`${n}.txt`]: n }, same);
    fixture.git('merge', '-q', '--no-ff', '-m', 'merge ahead', 'ahead');
    fixture.git('checkout', '-q', '-b', 'late', 'main~2');
    fixture.commit('l1', { 'l1.txt': '1\n' }, same);
    fixture.git('checkout', '-q', 'main');
    fixture.commit('after', { 'z.txt': 'z\n' }, same);
    const opened = await openGitRepo(await fixture.toMemory(), { inflate });
    if (opened.status !== 'ok') throw new Error('no repo');
    const head = (await opened.repo.readHead()).hash as string;
    const s = { fixture, merged: head, repo: opened.repo, head };
    for (const name of ['from-base', 'merged-already', 'ahead', 'late', 'main']) {
      const info = await rowOf(s, name);
      const count = Number(fixture.git('rev-list', '--count', `HEAD..${name}`).trim());
      expect({ name, ahead: info?.ahead }).toEqual({ name, ahead: count });
    }
  });

  it('an ancestor tip is merged', async () => {
    const s = await rowSetup();
    const info = await rowOf(s, 'old', s.merged);
    expect(info).toMatchObject({ ahead: 0, merged: true, touchesProject: false });
    const head = await rowOf(s, 'main', s.head);
    expect(head?.merged).toBe(true);
  });

  it('touchesProject compares the project folder at the base and the tip', async () => {
    const s = await rowSetup();
    expect((await rowOf(s, 'docs'))?.touchesProject).toBe(false);
    expect((await rowOf(s, 'edits'))?.touchesProject).toBe(true);
  });

  it('author, date and subject are the tip commit', async () => {
    const s = await rowSetup();
    const info = await rowOf(s, 'docs');
    expect(info?.author).toBe('Ana Souza');
    expect(info?.subject).toBe('docs two');
    const iso = s.fixture.git('log', '-1', '--format=%aI', 'docs').trim();
    expect(new Date(info?.at as string).getTime()).toBe(new Date(iso).getTime());
  });

  it('an unreadable tip is null', async () => {
    const s = await rowSetup();
    expect(await rowOf(s, 'ghost', 'f'.repeat(40))).toBeNull();
  });
});

// ------------------------------------------------------------------------- (h) the plan against git

interface GitMerge {
  readonly clean: boolean;
  readonly conflicted: string[];
  readonly changed: string[];
}

/** What `git merge-tree --write-tree` says about merging `theirs` into `main`. */
function gitMergeTree(dir: string): GitMerge {
  const run = (args: string[]) =>
    spawnSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      },
    });
  const merged = run([
    'merge-tree',
    '--write-tree',
    '--name-only',
    '--no-messages',
    'main',
    'theirs',
  ]);
  const [tree = '', ...rest] = merged.stdout.split('\n');
  const conflicted = rest.filter(Boolean);
  const changed = run(['diff-tree', '-r', '--name-only', '--no-renames', 'main', tree])
    .stdout.split('\n')
    .filter(Boolean);
  return { clean: merged.status === 0, conflicted, changed };
}

describe('the plan never disagrees with git (decision 21)', () => {
  const cases: { name: string; options: BuildOptions }[] = [
    {
      name: 'files added and changed on both sides, apart',
      options: {
        oursFiles: { 'other/a.txt': 'ours\n', 'x/new.txt': 'n\n' },
        theirsFiles: {
          'other/b.txt': 'theirs\n',
          'docs/x.md': 'd\n',
          'proj/images/new.png': PNG,
        },
      },
    },
    {
      name: 'theirs deletes what ours left alone',
      options: { theirsFiles: { 'other/a.txt': null, 'README.md': null } },
    },
    {
      name: 'the same change on both sides',
      options: {
        oursFiles: { 'README.md': 'same\n' },
        theirsFiles: { 'README.md': 'same\n' },
      },
    },
    {
      name: 'both changed a file',
      options: {
        oursFiles: { 'README.md': 'o\n' },
        theirsFiles: { 'README.md': 't\n' },
      },
    },
    {
      name: 'modify and delete',
      options: {
        oursFiles: { 'other/a.txt': 'o\n' },
        theirsFiles: { 'other/a.txt': null },
      },
    },
    {
      name: 'both added a file',
      options: {
        oursFiles: { 'new.txt': 'o\n' },
        theirsFiles: { 'new.txt': 't\n' },
      },
    },
    {
      name: 'a conversation both changed',
      options: {
        oursFiles: { 'proj/conversations/t1.json': 'o\n' },
        theirsFiles: { 'proj/conversations/t1.json': 't\n' },
      },
    },
    {
      name: 'only theirs changed the project',
      options: { theirs: rename('M1', 'T'), theirsFiles: { 'docs/x.md': 'd\n' } },
    },
  ];

  it.each(cases)('$name', async ({ options }) => {
    const b = build({ ...options, attributes: false });
    const git = gitMergeTree(b.fixture.dir);
    const result = await planOf(b);
    const others = (paths: readonly string[]) =>
      paths.filter((p) => p !== MAPPING).sort();
    if (git.clean) {
      const prepared = preparedOf(result);
      expect(others(prepared.taken.map((t) => t.path))).toEqual(others(git.changed));
      return;
    }
    const plan = terminal(result);
    const reasons = plan.reasons.flatMap((r) => (r.kind === 'conflict' ? [r.path] : []));
    expect(others(reasons)).toEqual(others(git.conflicted));
  });
});

// ------------------------------------------------------------------------------------ (i) the budget

describe('the plan reads little (decision 33)', () => {
  it('reads the commits of the walk, the trees that differ and only the mapping.json blobs', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const files: Files = { [MAPPING]: serialize(sampleProject()), 'README.md': 'r\n' };
    for (let i = 0; i < 30; i++) files[`lib/d${i}/f.txt`] = `f${i}\n`;
    const baseSha = fixture.commit('base', files);
    fixture.git('checkout', '-q', '-b', 'theirs');
    const theirs = fixture.commit('theirs', {
      [MAPPING]: serialize(renameMarking(sampleProject(), 'M1', 'T')),
      'docs/x.md': 'x\n',
    });
    fixture.git('checkout', '-q', 'main');
    const HISTORY = 120;
    fixture.bulkCommits(HISTORY, (i) => ({ [`lib/d${i % 30}/f.txt`]: `edit ${i}\n` }));
    const mapping = (rev: string) => fixture.git('rev-parse', `${rev}:${MAPPING}`).trim();
    const allowed = new Set([mapping(baseSha), mapping(theirs), mapping('main')]);
    const root = await fixture.toMemory();
    const probe = await openGitRepo(root, { inflate });
    if (probe.status !== 'ok') throw new Error('no repo');
    const proto = Object.getPrototypeOf(probe.repo) as {
      readObject(this: GitRepo, hash: string): Promise<GitObject | null>;
    };
    const original = proto.readObject;
    const seen = new Map<string, string>();
    proto.readObject = async function (hash: string) {
      const object = await original.call(this, hash);
      if (object) seen.set(hash, object.type);
      return object;
    };
    let plan: MergePlan;
    try {
      plan = (
        await computeMergePlan(envOf(root, [PROJECT]), candidateOf('theirs', theirs))
      ).plan;
    } finally {
      proto.readObject = original;
    }
    expect(plan.status).toBe('ready');
    const byType = (type: string) =>
      [...seen].filter(([, t]) => t === type).map(([h]) => h);
    expect(byType('commit').length).toBeLessThanOrEqual(HISTORY + 6);
    expect(byType('tree').length).toBeLessThanOrEqual(10);
    const blobs = byType('blob');
    expect(blobs.length).toBeGreaterThan(0);
    for (const blob of blobs) expect(allowed.has(blob)).toBe(true);
  });
});

// -------------------------------------------------------------------------------- (j) nothing written

async function snapshotOf(dir: MemoryDirectory, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const [name, blob] of dir.files) {
    out.push(`${prefix}${name}:${blob.size}:${dir.modified.get(name) ?? ''}`);
  }
  for (const [name, child] of dir.dirs) {
    out.push(...(await snapshotOf(child, `${prefix}${name}/`)));
  }
  return out.sort();
}

describe('the plan writes nothing', () => {
  it.each([
    {
      name: 'a ready merge with a proposal',
      options: { ours: rename('M1', 'O'), theirs: rename('M1', 'T') },
    },
    {
      name: 'a terminal one',
      options: { oursFiles: { 'README.md': 'o\n' }, theirsFiles: { 'README.md': 't\n' } },
    },
    { name: 'a refused one', options: { theirsFiles: { 'README.md': 't\n' } } },
  ])('$name leaves the folder as it was', async ({ options }) => {
    const b = build(options);
    if (options.theirsFiles && !options.oursFiles) {
      writeFileSync(join(b.fixture.dir, 'README.md'), 'local\n');
    }
    const root = await b.fixture.toMemory();
    const before = await snapshotOf(root);
    await computeMergePlan(envOf(root, [PROJECT]), theirsOf(b));
    expect(await snapshotOf(root)).toEqual(before);
  });
});

// ------------------------------------------------------------ Prepare and Discard (GW5, decisions 25 to 32)

const AUTHOR = { name: 'Bia Lima', email: 'bia@example.com' };

interface Harness {
  readonly root: MemoryDirectory;
  readonly deps: MergeDeps;
  readonly created: Proposal[];
  readonly adopted: Project[];
  readonly removed: string[];
  readonly createdFiles: string[];
  /** The session's calls in order: `suspend`, `resume`, `reopen`, `close` and the proposal's `remove`. */
  readonly events: string[];
}

/** The session's adoptProject and the proposal store, as far as the merge needs: they write into the folder copy. */
function harnessOf(
  root: MemoryDirectory,
  options: { adopt?: 'conflict'; suspend?: 'busy'; reopen?: 'throw' } = {},
): Harness {
  const events: string[] = [];
  const created: Proposal[] = [];
  const adopted: Project[] = [];
  const removed: string[] = [];
  const createdFiles: string[] = [];
  const deps: MergeDeps = {
    adoptProject: async (project) => {
      if (options.adopt === 'conflict') return { ok: false, error: 'conflict' };
      root.put(MAPPING, serialize(project));
      adopted.push(project);
      // Not the project's own: the outcome must carry what the session answered.
      return { ok: true, revision: project.revision + 1 };
    },
    proposals: {
      create: async (proposal, files) => {
        created.push(proposal);
        createdFiles.push(...(files?.keys() ?? []));
        root.put(
          `${PROJECT}/proposals/${proposal.id}/proposal.json`,
          serializeProposal(proposal),
        );
        return { ok: true, proposal };
      },
      remove: async (id) => {
        events.push('remove-proposal');
        removed.push(id);
        if ((await root.read(`${PROJECT}/proposals/${id}/proposal.json`)) === null) {
          return { ok: false, error: 'unknown-proposal' };
        }
        const folder = (await root.getDirectoryHandle(PROJECT)) as MemoryDirectory;
        const proposals = (await folder.getDirectoryHandle(
          'proposals',
        )) as MemoryDirectory;
        await proposals.removeEntry(id);
        return { ok: true, proposal: created.find((p) => p.id === id) as Proposal };
      },
    },
    switch: {
      suspend: async () => {
        events.push('suspend');
        return options.suspend === 'busy'
          ? { ok: false, error: 'busy' as const }
          : { ok: true as const };
      },
      resume: () => {
        events.push('resume');
      },
      reopen: async () => {
        events.push('reopen');
        if (options.reopen === 'throw') throw new Error('reopen failed');
        return { status: 'failed' as const };
      },
      close: async () => {
        events.push('close');
      },
    },
  };
  return { root, deps, created, adopted, removed, createdFiles, events };
}

const CONFLICT_MERGE: BuildOptions = {
  ours: rename('M1', 'Ours'),
  theirs: rename('M1', 'Theirs'),
};
const CLEAN_MERGE: BuildOptions = {
  ours: rename('M1', 'Ours door'),
  theirs: (p) => setMarkingRect(p, 'M4', { x: 10, y: 10, width: 50, height: 50 }),
  oursFiles: { 'ours-only.txt': 'o\n' },
  theirsFiles: { 'docs/new.md': 'new\n', 'other/b.txt': null },
};

async function prepared(
  b: Built,
  hooks: MergeHooks = {},
  tweak: (root: MemoryDirectory) => Promise<void> | void = () => undefined,
  options: { readonly review?: boolean } = {},
) {
  const root = await b.fixture.toMemory();
  await tweak(root);
  const harness = harnessOf(root);
  const outcome = await prepareMerge(
    envOf(root, [PROJECT]),
    theirsOf(b),
    harness.deps,
    hooks,
    options,
  );
  return { harness, outcome };
}

async function toDisk(b: Built, h: Harness): Promise<void> {
  await b.fixture.fromMemory(h.root);
}

const gitText = (b: Built, name: string): string =>
  readFileSync(join(b.fixture.dir, '.git', name), 'utf8');
const hasGitFile = (b: Built, name: string): boolean =>
  existsSync(join(b.fixture.dir, '.git', name));

/** `git status` refreshes the index (the browser knows no ctime or inode: its entries look stat-dirty). */
function refreshed(b: Built): void {
  b.fixture.git('status', '--porcelain=v2');
}

describe('prepareMerge, decision 25', () => {
  it('with conflicts: writes the merge, the proposal and the merged project; git sees unmerged paths', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness, outcome } = await prepared(b);
    expect(outcome).toEqual({
      status: 'prepared',
      conflicts: 1,
      proposalId: 'merge-20261203-120000-abcd',
      noConflict: false,
      fastForward: false,
      review: false,
      revision: (harness.adopted[0]?.revision ?? 0) + 1,
    });
    expect(harness.created.map((p) => p.id)).toEqual(['merge-20261203-120000-abcd']);
    expect(harness.adopted).toHaveLength(1);
    await toDisk(b, harness);
    b.fixture.git('fsck', '--strict', '--no-dangling');
    expect(b.fixture.git('status')).toContain('You have unmerged paths');
    expect(b.fixture.git('ls-files', '-u').trim().split('\n')).toHaveLength(3);
    expect(gitText(b, 'MERGE_HEAD').trim()).toBe(b.theirsSha);
    expect(gitText(b, 'ORIG_HEAD').trim()).toBe(b.oursSha);
    expect(parseMergeMessage(gitText(b, 'MERGE_MSG'))).toMatchObject({
      own: true,
      proposalId: 'merge-20261203-120000-abcd',
    });
    // The merged project keeps ours for the conflict.
    const project = JSON.parse(
      readFileSync(join(b.fixture.dir, MAPPING), 'utf8'),
    ) as Project;
    expect(project.markings.find((m) => m.id === 'M1')?.name).toBe('Ours');
  });

  it('git merge --abort restores HEAD after a conflicting Prepare', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    refreshed(b);
    const aborted = spawnSync('git', ['merge', '--abort'], {
      cwd: b.fixture.dir,
      encoding: 'utf8',
    });
    expect(aborted.status, aborted.stderr).toBe(0);
    expect(b.fixture.git('rev-parse', 'HEAD').trim()).toBe(b.oursSha);
    expect(
      b.fixture
        .git('status', '--porcelain=v2')
        .split('\n')
        .filter((l) => !l.includes('proposals/') && l !== ''),
    ).toEqual([]);
  });

  it('with no conflict: no proposal, mapping.json staged at stage 0, noConflict', async () => {
    const b = build(CLEAN_MERGE);
    const { harness, outcome } = await prepared(b);
    expect(outcome).toMatchObject({
      status: 'prepared',
      conflicts: 0,
      proposalId: null,
      noConflict: true,
    });
    expect(harness.created).toEqual([]);
    await toDisk(b, harness);
    b.fixture.git('fsck', '--strict', '--no-dangling');
    expect(b.fixture.git('ls-files', '-u')).toBe('');
    expect(b.fixture.git('ls-files', '-s', MAPPING).trim().split(/\s+/)[2]).toBe('0');
    expect(parseMergeMessage(gitText(b, 'MERGE_MSG'))).toMatchObject({
      own: true,
      proposalId: null,
    });
    // git itself can finish it.
    refreshed(b);
    b.fixture.git('commit', '-q', '--no-edit');
    expect(b.fixture.git('log', '-1', '--format=%P').trim().split(' ')).toEqual([
      b.oursSha,
      b.theirsSha,
    ]);
  });

  // Stage #5229, RV8 (D9, D31): asked to review, the merge is prepared the same way and stops before the commit.
  it('asked to review a merge with no conflict: the same writes, review set, nothing committed or proposed', async () => {
    const b = build(CLEAN_MERGE);
    const { harness, outcome } = await prepared(b, {}, undefined, { review: true });
    expect(outcome).toMatchObject({
      status: 'prepared',
      conflicts: 0,
      proposalId: null,
      noConflict: true,
      review: true,
    });
    expect(harness.created).toEqual([]);
    expect(harness.adopted).toHaveLength(1);
    await toDisk(b, harness);
    expect(gitText(b, 'MERGE_HEAD').trim()).toBe(b.theirsSha);
    expect(b.fixture.git('rev-parse', 'HEAD').trim()).toBe(b.oursSha);
    expect(b.fixture.git('ls-files', '-u')).toBe('');
  });

  it('without the request a merge with no conflict has review false', async () => {
    const { outcome } = await prepared(build(CLEAN_MERGE));
    expect(outcome).toMatchObject({ noConflict: true, review: false });
  });

  it('asked to review a merge with conflicts: its proposal review as always, review false', async () => {
    const { outcome } = await prepared(build(CONFLICT_MERGE), {}, undefined, {
      review: true,
    });
    expect(outcome).toMatchObject({ noConflict: false, review: false });
  });

  it('passes a terminal, refused or failed plan through and writes nothing', async () => {
    const terminalCase = build({
      oursFiles: { 'README.md': 'o\n' },
      theirsFiles: { 'README.md': 't\n' },
    });
    const t = await prepared(terminalCase);
    expect(t.outcome).toMatchObject({ status: 'plan', plan: { status: 'terminal' } });
    const dirty = build({ theirsFiles: { 'README.md': 't\n' } });
    const d = await prepared(dirty, {}, (root) => root.put('README.md', 'local\n'));
    expect(d.outcome).toMatchObject({
      status: 'plan',
      plan: { status: 'refused', refusal: { kind: 'dirty' } },
    });
    await toDisk(dirty, d.harness);
    expect(hasGitFile(dirty, 'MERGE_HEAD')).toBe(false);
    expect(d.harness.adopted).toEqual([]);
  });

  it('refuses ref-moved when HEAD moves between the plan and the write: nothing written', async () => {
    const b = build(CONFLICT_MERGE);
    const root = await b.fixture.toMemory();
    const harness = harnessOf(root);
    // The merge id is drawn while the plan is made: a commit in the terminal lands right then.
    const env: MergeEnv = {
      ...envOf(root, [PROJECT]),
      suffix: () => {
        root.put('.git/refs/heads/main', `${b.baseSha}\n`);
        return 'abcd';
      },
    };
    const outcome = await prepareMerge(env, theirsOf(b), harness.deps);
    expect(outcome).toEqual({
      status: 'refused',
      refusal: { kind: 'ref-moved', ref: 'refs/heads/main' },
    });
    expect(harness.created).toEqual([]);
    expect(harness.adopted).toEqual([]);
    expect(await root.read('.git/MERGE_HEAD')).toBeNull();
  });

  it('a prepared merge carries the revision the session adopted', async () => {
    const b = build(CLEAN_MERGE);
    const { harness, outcome } = await prepared(b, {}, undefined, { review: true });
    expect(harness.adopted).toHaveLength(1);
    expect(outcome).toMatchObject({
      status: 'prepared',
      revision: (harness.adopted[0]?.revision ?? 0) + 1,
    });
  });

  it('an adopt that fails leaves the merge in progress and says which step', async () => {
    const b = build(CLEAN_MERGE);
    const root = await b.fixture.toMemory();
    const harness = harnessOf(root, { adopt: 'conflict' });
    const outcome = await prepareMerge(envOf(root, [PROJECT]), theirsOf(b), harness.deps);
    expect(outcome).toEqual({
      status: 'incomplete',
      step: 'project',
      proposalId: null,
      error: 'conflict',
    });
    await toDisk(b, harness);
    expect(hasGitFile(b, 'MERGE_HEAD')).toBe(true);
    expect(b.fixture.git('ls-files', '-u').trim().split('\n')).toHaveLength(3);
  });

  it('a throw anywhere is the error outcome', async () => {
    const b = build(CLEAN_MERGE);
    const { outcome } = await prepared(b, {
      write: () => {
        throw new Error('disk');
      },
    });
    expect(outcome).toEqual({ status: 'error' });
  });
});

describe('prepare, then the app commits the merge (decisions 29 and 32)', () => {
  it('a merge commit with two parents, a clean repository and the tree git merge --no-ff makes', async () => {
    const b = build(CLEAN_MERGE);
    const { harness } = await prepared(b);
    const commit = await commitSafely(
      {
        root: harness.root,
        projectPath: [PROJECT],
        inflate,
        flush: () => Promise.resolve(),
      },
      { message: "Merge branch 'theirs' into main\n", author: AUTHOR },
    );
    if (commit.status !== 'committed') throw new Error(JSON.stringify(commit));
    expect(commit.merge).toBe(true);
    await toDisk(b, harness);
    b.fixture.git('fsck', '--strict');
    expect(b.fixture.git('log', '--graph', '--format=%s').split('\n')[0]).toContain('*');
    expect(b.fixture.git('log', '-1', '--format=%P').trim().split(' ')).toEqual([
      b.oursSha,
      b.theirsSha,
    ]);
    refreshed(b);
    expect(b.fixture.git('status', '--porcelain=v2')).toBe('');
    for (const name of ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE'])
      expect(hasGitFile(b, name)).toBe(false);
    expect(hasGitFile(b, 'ORIG_HEAD')).toBe(true);
    expect(b.fixture.git('reflog', '-1', '--format=%gs').trim()).toBe(
      "commit (merge): Merge branch 'theirs' into main",
    );

    const reference = build(CLEAN_MERGE);
    reference.fixture.git('merge', '-q', '--no-ff', '-m', 'x', 'theirs');
    const tree = (x: Built) =>
      x.fixture
        .git('ls-tree', '-r', 'HEAD')
        .trim()
        .split('\n')
        .filter((l) => !l.endsWith(MAPPING));
    expect(tree(b)).toEqual(tree(reference));
    const mapping = (x: Built) => {
      const project = JSON.parse(x.fixture.git('show', `HEAD:${MAPPING}`)) as Project;
      return { ...project, revision: 0 };
    };
    expect(mapping(b)).toEqual(mapping(reference));
  });
});

describe('an interrupted Prepare (decision 25, last paragraph)', () => {
  const STEPS = [
    'worktree',
    'orig-head',
    'merge-msg',
    'merge-mode',
    'index',
    'merge-head',
    'proposal',
    'adopt',
  ] as const;

  it.each(STEPS)(
    'after %s the repository is one git understands, and Discard (or git) clears it',
    async (step) => {
      const b = build(CONFLICT_MERGE);
      const stop = (): never => {
        throw new Error('interrupted');
      };
      const hooks: MergeHooks =
        step === 'proposal'
          ? { afterProposal: stop }
          : step === 'adopt'
            ? { afterAdopt: stop }
            : { write: (name) => (name === step ? stop() : undefined) };
      const { harness, outcome } = await prepared(b, hooks);
      expect(outcome).toEqual({ status: 'error' });
      await toDisk(b, harness);
      b.fixture.git('fsck', '--strict', '--no-dangling');
      refreshed(b);
      if (!hasGitFile(b, 'MERGE_HEAD')) {
        // No merge yet: staged changes `git reset --hard` undoes.
        b.fixture.git('reset', '-q', '--hard');
        expect(b.fixture.git('status', '--porcelain=v2')).toBe('');
        return;
      }
      const copy = await b.fixture.toMemory();
      const fresh = harnessOf(copy);
      for (const proposal of harness.created) fresh.created.push(proposal);
      const discarded = await discardMerge(envOf(copy, [PROJECT]), fresh.deps);
      expect(discarded).toEqual({ status: 'discarded' });
      await b.fixture.fromMemory(copy);
      refreshed(b);
      expect(b.fixture.git('status', '--porcelain=v2')).toBe('');
      expect(b.fixture.git('rev-parse', 'HEAD').trim()).toBe(b.oursSha);
      expect(hasGitFile(b, 'MERGE_HEAD')).toBe(false);
    },
  );
});

describe('discardMerge, decision 31', () => {
  it('brings the working tree, the index and mapping.json back to HEAD and removes the proposal', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const again = harnessOf(copy);
    again.created.push(harness.created[0] as Proposal);
    const outcome = await discardMerge(envOf(copy, [PROJECT]), again.deps);
    expect(outcome).toEqual({ status: 'discarded' });
    expect(again.removed).toEqual(['merge-20261203-120000-abcd']);
    // Decision 18: the git writer puts `HEAD`'s blob back; the session adopts nothing.
    expect(again.adopted).toHaveLength(0);
    await b.fixture.fromMemory(copy);
    refreshed(b);
    expect(b.fixture.git('status', '--porcelain')).toBe('');
    expect(b.fixture.git('diff', 'HEAD', '--', MAPPING)).toBe('');
    expect(readFileSync(join(b.fixture.dir, MAPPING), 'utf8')).toBe(
      b.fixture.git('show', `HEAD:${MAPPING}`),
    );
    expect(b.fixture.git('status', '--porcelain=v2')).toBe('');
    expect(b.fixture.git('rev-parse', 'HEAD').trim()).toBe(b.oursSha);
    expect(b.fixture.git('ls-files', '-u')).toBe('');
    expect(
      existsSync(join(b.fixture.dir, PROJECT, 'proposals', 'merge-20261203-120000-abcd')),
    ).toBe(false);
    for (const name of ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE'])
      expect(hasGitFile(b, name)).toBe(false);
    b.fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('with no conflict it also discards: the marker line makes the merge the app’s own', async () => {
    const b = build(CLEAN_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const outcome = await discardMerge(envOf(copy, [PROJECT]), harnessOf(copy).deps);
    expect(outcome).toEqual({ status: 'discarded' });
    await b.fixture.fromMemory(copy);
    refreshed(b);
    expect(b.fixture.git('status', '--porcelain=v2')).toBe('');
    expect(existsSync(join(b.fixture.dir, 'docs/new.md'))).toBe(false);
    expect(existsSync(join(b.fixture.dir, 'other/b.txt'))).toBe(true);
  });

  it('a merge that never touched mapping.json leaves the project edits made before it alone', async () => {
    const b = build({ theirsFiles: { 'docs/x.md': 'x\n' } });
    const edited = '{"uncommitted":"work"}\n';
    const { harness, outcome } = await prepared(b, {}, (root) =>
      root.put(MAPPING, edited),
    );
    expect(outcome).toMatchObject({ status: 'prepared', noConflict: true });
    expect(harness.adopted).toHaveLength(0);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const again = harnessOf(copy);
    expect(await discardMerge(envOf(copy, [PROJECT]), again.deps)).toEqual({
      status: 'discarded',
    });
    // The merge did not write the project: Discard neither adopts HEAD's project nor resets the file.
    expect(again.adopted).toHaveLength(0);
    await b.fixture.fromMemory(copy);
    expect(readFileSync(join(b.fixture.dir, MAPPING), 'utf8')).toBe(edited);
    expect(existsSync(join(b.fixture.dir, 'docs/x.md'))).toBe(false);
  });

  it('refuses a merge made in the terminal: not-own, nothing changed', async () => {
    const b = build(CLEAN_MERGE);
    b.fixture.git('merge', '-q', '--no-ff', '--no-commit', 'theirs');
    expect(hasGitFile(b, 'MERGE_HEAD')).toBe(true);
    const root = await b.fixture.toMemory();
    const before = await snapshotOf(root);
    const outcome = await discardMerge(envOf(root, [PROJECT]), harnessOf(root).deps);
    expect(outcome).toEqual({ status: 'not-own' });
    expect(await snapshotOf(root)).toEqual(before);
  });

  it('refuses when no merge is in progress', async () => {
    const b = build(CLEAN_MERGE);
    const root = await b.fixture.toMemory();
    expect(await discardMerge(envOf(root, [PROJECT]), harnessOf(root).deps)).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'no-merge' },
    });
  });

  it('follows decision 19: the proposal, suspend, .git and the working tree, MERGE_* last, reopen', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const again = harnessOf(copy);
    again.created.push(harness.created[0] as Proposal);
    const steps: string[] = [];
    const outcome = await discardMerge(envOf(copy, [PROJECT]), again.deps, {
      write: (step) => {
        steps.push(`${again.events.length}:${step}`);
      },
    });
    expect(outcome).toEqual({ status: 'discarded' });
    expect(again.events).toEqual(['remove-proposal', 'suspend', 'reopen']);
    expect(steps.map((x) => x.split(':')[1])).toEqual([
      'index',
      'worktree',
      'merge-mode',
      'merge-msg',
      'merge-head',
    ]);
    // Every `.git` and working-tree step ran after `suspend` and before `reopen`.
    for (const step of steps) expect(step.startsWith('2:')).toBe(true);
    expect(again.adopted).toHaveLength(0);
  });

  it('a busy session refuses with nothing written to .git or the working tree', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const busy = harnessOf(copy, { suspend: 'busy' });
    busy.created.push(harness.created[0] as Proposal);
    const outsideProposals = async () =>
      (await snapshotOf(copy)).filter((entry) => !entry.includes('/proposals/'));
    const before = await outsideProposals();
    const outcome = await discardMerge(envOf(copy, [PROJECT]), busy.deps);
    expect(outcome).toEqual({ status: 'busy' });
    expect(busy.events).toEqual(['remove-proposal', 'suspend']);
    expect(await outsideProposals()).toEqual(before);
    // The merge is still in progress, and a Discard with a free session finishes it.
    const free = harnessOf(copy);
    expect(await discardMerge(envOf(copy, [PROJECT]), free.deps)).toEqual({
      status: 'discarded',
    });
  });

  it('an interrupted Discard resumes the session, stays a merge in progress and a rerun finishes it', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const first = harnessOf(copy);
    first.created.push(harness.created[0] as Proposal);
    const stop = new Error('interrupted after the working tree');
    const outcome = await discardMerge(envOf(copy, [PROJECT]), first.deps, {
      write: (step) => {
        if (step === 'worktree') throw stop;
      },
    });
    expect(outcome).toEqual({ status: 'error' });
    expect(first.events).toEqual(['remove-proposal', 'suspend', 'resume']);
    await b.fixture.fromMemory(copy);
    expect(hasGitFile(b, 'MERGE_HEAD')).toBe(true);
    const copy2 = await b.fixture.toMemory();
    const again = harnessOf(copy2);
    expect(await discardMerge(envOf(copy2, [PROJECT]), again.deps)).toEqual({
      status: 'discarded',
    });
    // The proposal is already gone: `unknown-proposal` is fine.
    expect(again.events).toEqual(['remove-proposal', 'suspend', 'reopen']);
    await b.fixture.fromMemory(copy2);
    refreshed(b);
    expect(b.fixture.git('status', '--porcelain')).toBe('');
    expect(hasGitFile(b, 'MERGE_HEAD')).toBe(false);
  });

  it('a refused write resumes the session and writes nothing', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    // A lock another process holds: the git writer refuses before it changes the tree.
    copy.put('.git/MERGE_HEAD.lock', '');
    const refusing = harnessOf(copy);
    const outcome = await discardMerge(envOf(copy, [PROJECT]), refusing.deps);
    expect(outcome.status).toBe('refused');
    expect(refusing.events).toEqual(['remove-proposal', 'suspend', 'resume']);
  });

  it('a failure after the files were written reopens the project instead of resuming the stale session', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const failing = harnessOf(copy);
    failing.created.push(harness.created[0] as Proposal);
    const outcome = await discardMerge(envOf(copy, [PROJECT]), failing.deps, {
      // A lock another process takes after the working tree was written: `MERGE_*` cannot go.
      write: (step) => {
        if (step === 'worktree') copy.put('.git/MERGE_MSG.lock', '');
      },
    });
    expect(outcome.status).toBe('refused');
    expect(failing.events).toEqual(['remove-proposal', 'suspend', 'reopen']);
    await b.fixture.fromMemory(copy);
    expect(hasGitFile(b, 'MERGE_HEAD')).toBe(true);
    // mapping.json is already HEAD's: the project reopens from it.
    expect(readFileSync(join(b.fixture.dir, MAPPING), 'utf8')).toBe(
      b.fixture.git('show', `HEAD:${MAPPING}`),
    );
  });

  it('a step that throws after the files were written reopens the project and answers error, never resuming the stale session', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const failing = harnessOf(copy);
    failing.created.push(harness.created[0] as Proposal);
    const outcome = await discardMerge(envOf(copy, [PROJECT]), failing.deps, {
      // An I/O error while `MERGE_*` are removed, after the working tree was restored.
      write: (step) => {
        if (step === 'merge-mode') throw new Error('disk error');
      },
    });
    expect(outcome).toEqual({ status: 'error' });
    expect(failing.events).toEqual(['remove-proposal', 'suspend', 'reopen']);
  });

  it('a reopen that throws closes the project; the merge is discarded all the same', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const throwing = harnessOf(copy, { reopen: 'throw' });
    expect(await discardMerge(envOf(copy, [PROJECT]), throwing.deps)).toEqual({
      status: 'discarded',
    });
    expect(throwing.events).toEqual(['remove-proposal', 'suspend', 'reopen', 'close']);
  });

  it('a proposal that cannot be removed leaves the merge in progress, before anything is suspended', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const failing = harnessOf(copy);
    failing.created.push(harness.created[0] as Proposal);
    const remove = vi.fn(async () => ({
      ok: false as const,
      error: 'read-only' as const,
    }));
    const outcome = await discardMerge(envOf(copy, [PROJECT]), {
      ...failing.deps,
      proposals: { ...failing.deps.proposals, remove },
    });
    expect(outcome).toMatchObject({ status: 'incomplete', step: 'proposal' });
    expect(failing.events).toEqual([]);
  });

  it('a session with no switch hooks answers error and writes nothing', async () => {
    const b = build(CONFLICT_MERGE);
    const { harness } = await prepared(b);
    await toDisk(b, harness);
    const copy = await b.fixture.toMemory();
    const bare = harnessOf(copy);
    const { switch: omitted, ...deps } = bare.deps;
    void omitted;
    expect(await discardMerge(envOf(copy, [PROJECT]), deps)).toEqual({ status: 'error' });
    await b.fixture.fromMemory(copy);
    expect(hasGitFile(b, 'MERGE_HEAD')).toBe(true);
  });
});
