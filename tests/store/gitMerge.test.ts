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
  mergeRowInfoOf,
  planMergeSafely,
  type MergeCandidate,
  type MergeEnv,
  type MergePlan,
  type PreparedMerge,
} from '../../src/store/gitMerge';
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
