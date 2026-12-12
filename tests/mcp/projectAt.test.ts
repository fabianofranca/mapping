import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../../mcp/server';
import {
  addContainer,
  createMarking,
  removeContainer,
  renameMarking,
  serialize,
  specFiles,
  type Project,
} from '../../src/model';
import { GitFixture } from '../support/gitFixture';
import { cadastroProject } from '../model/specFixtures';
import { allIds, uuidFor, withUuids } from './workspace';
import { SCHEMA_VERSION } from '../../src/model/types';

// `get_project_at` (stage #3229, GR2): a project in a subfolder of a real git repository, read at an earlier
// commit (an older schema, migrated), compared with the saved project and with another commit. In process
// (`InMemoryTransport`, the SDK `Client`), over repositories built with the `git` CLI (`GitFixture`).

type Data = Record<string, unknown> & {
  commit?: { hash: string; short: string; subject: string; author: string; date: string };
  compare?: {
    to: unknown;
    counts: { total: number; create: number; update: number; remove: number };
    limit: number;
    offset: number;
    total: number;
    returned: number;
    truncated?: boolean;
    nextOffset?: number;
    changes: Record<string, unknown>[];
  };
  containers?: { name: string | null }[];
  error?: { code: string; hint?: string; message: string };
};

const SUBFOLDER = 'apps/cadastro';
/** The marking the head commit renames, and the name it gets. */
const TITLE_ID = 'MT';
const RENAMED = 'Heading';
const fixtures: GitFixture[] = [];
const folders: string[] = [];
const clients: Client[] = [];

/** A server whose only root is `root`. */
async function connectTo(root: string): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [root] }).connect(serverSide);
  const client = new Client({ name: 'project-at', version: '0' });
  await client.connect(clientSide);
  clients.push(client);
  return client;
}

async function call(client: Client, args: Record<string, unknown>): Promise<Data> {
  const result = await client.callTool({ name: 'get_project_at', arguments: args });
  const content = result.content as { type: string; text: string }[];
  const data = JSON.parse(content[0]!.text) as Data;
  if (result.isError === true) expect(data.error).toBeDefined();
  return data;
}

const ids = (project: Project): Map<string, string> =>
  new Map([...allIds(project)].map((id) => [id, uuidFor(id)]));

/** `cadastro` plus a second container with a marking, with the ids written as UUIDs. */
function source(): Project {
  let p = cadastroProject();
  p = addContainer(p, { id: 'I2', file: 'images/extra.png', width: 400, height: 300 });
  return createMarking(p, {
    id: 'MX',
    containerId: 'I2',
    rect: { x: 10, y: 10, width: 100, height: 50 },
    name: 'Extra',
  });
}

function textOf(project: Project, edit?: (doc: Record<string, unknown>) => void): string {
  const text = withUuids(serialize(project), ids(project).keys());
  if (!edit) return text;
  const doc = JSON.parse(text) as Record<string, unknown>;
  edit(doc);
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/** The files of a library copy (`specs/…`) under the project's folder. */
function specTexts(project: Project): Record<string, string> {
  return Object.fromEntries(
    [...specFiles(project)].map(([file, text]) => [`${SUBFOLDER}/${file}`, text]),
  );
}

interface Repo {
  readonly fixture: GitFixture;
  /** The commit before the project existed. */
  readonly before: string;
  /** The project in schema 5, with the extra container. */
  readonly legacy: string;
  /** The project in the current schema: its title renamed, the extra container removed. */
  readonly head: string;
}

function buildRepo(): Repo {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const project = source();
  const before = fixture.commit('Start the repository', { 'README.md': 'cadastro\n' });
  const legacy = fixture.commit('Add the cadastro project', {
    [`${SUBFOLDER}/mapping.json`]: textOf(project, (doc) => {
      doc.schemaVersion = 5;
      delete doc.revision;
      delete doc.platformRepos;
    }),
    ...specTexts(project),
  });
  const renamed = removeContainer(renameMarking(project, TITLE_ID, RENAMED), 'I2');
  const head = fixture.commit('Rename the title, drop the extra screen', {
    [`${SUBFOLDER}/mapping.json`]: textOf(renamed),
    ...specTexts(renamed),
  });
  return { fixture, before, legacy, head };
}

let repo: Repo;
let client: Client;

beforeAll(async () => {
  repo = buildRepo();
  client = await connectTo(repo.fixture.dir);
});

afterAll(async () => {
  await Promise.all(clients.map((c) => c.close()));
  for (const fixture of fixtures) fixture.remove();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

describe('get_project_at: the project at a commit', () => {
  it('gives the get_project summary of an older schema, migrated, with the commit', async () => {
    const data = await call(client, { project: 'cadastro', commit: 'HEAD~1' });
    expect(data).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      migratedFrom: 5,
      readOnly: false,
      commit: {
        hash: repo.legacy,
        short: repo.legacy.slice(0, 7),
        subject: 'Add the cadastro project',
        author: 'Ana Souza',
      },
    });
    // Strict ISO 8601: `Z` or an offset, whichever the installed git writes for UTC.
    expect(data.commit?.date).toMatch(
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(Z|[+-]\d\d:\d\d)$/,
    );
    // The extra container is there at that commit and gone from the working folder.
    expect(data.containers).toHaveLength(2);
    const now = await call(client, { project: 'cadastro', commit: 'HEAD' });
    expect(now.containers).toHaveLength(1);
    expect(now.migratedFrom).toBeUndefined();
    expect(data.counts).not.toEqual(now.counts);
  });

  it('takes a hash, an abbreviated hash and a branch name as the commit', async () => {
    const full = await call(client, { project: 'cadastro', commit: repo.legacy });
    const short = await call(client, {
      project: 'cadastro',
      commit: repo.legacy.slice(0, 9),
    });
    const branch = await call(client, { project: 'cadastro', commit: 'main~1' });
    expect(short.commit?.hash).toBe(repo.legacy);
    expect(branch.commit?.hash).toBe(repo.legacy);
    expect(full.containers).toEqual(short.containers);
  });

  it('writes nothing: the working folder and the repository stay as they were', async () => {
    const before = repo.fixture.git('status', '--porcelain');
    await call(client, { project: 'cadastro', commit: 'HEAD~1', compare: 'current' });
    expect(repo.fixture.git('status', '--porcelain')).toBe(before);
  });
});

describe('get_project_at: compare', () => {
  it('lists what takes the project at the commit to the saved one, as get_proposal reads it', async () => {
    const data = await call(client, {
      project: 'cadastro',
      commit: 'HEAD~1',
      compare: 'current',
    });
    expect(data.compare).toMatchObject({ to: 'current', offset: 0 });
    const rows = data.compare!.changes;
    expect(rows).toContainEqual(
      expect.objectContaining({
        kind: 'update',
        entity: 'marking',
        field: 'name',
        from: source().markings.find((m) => m.id === TITLE_ID)?.name,
        to: RENAMED,
      }),
    );
    expect(rows).toContainEqual(
      expect.objectContaining({ kind: 'remove', entity: 'image' }),
    );
    for (const row of rows) {
      expect(row).toMatchObject({ id: expect.any(String), target: expect.any(String) });
      for (const key of ['state', 'conflict', 'locked', 'revised'])
        expect(row).not.toHaveProperty(key);
    }
    const counts = data.compare!.counts;
    expect(counts.total).toBe(data.compare!.total);
    expect(counts.create + counts.update + counts.remove).toBe(counts.total);
    expect(counts.remove).toBeGreaterThanOrEqual(1);
  });

  it('compares with another commit and reads the removed item at the commit it was in', async () => {
    const data = await call(client, {
      project: 'cadastro',
      commit: 'HEAD~1',
      compare: repo.head,
    });
    expect(data.compare?.to).toMatchObject({
      hash: repo.head,
      subject: expect.any(String),
    });
    const removed = data.compare!.changes.find((c) => c.kind === 'remove');
    // A container that exists only at the commit: its target is a reference of the project at the commit.
    expect(removed?.target).toMatch(/^mapping:\/\/cadastro\/i\/[0-9a-f]{8}$/);
    // The same change in the other direction creates it.
    const back = await call(client, {
      project: 'cadastro',
      commit: 'HEAD',
      compare: repo.legacy,
    });
    expect(back.compare!.changes).toContainEqual(
      expect.objectContaining({ kind: 'create', entity: 'image' }),
    );
  });

  it('cites an item on both sides with the reference it has at the commit', async () => {
    const data = await call(client, {
      project: 'cadastro',
      commit: 'HEAD~1',
      compare: 'current',
    });
    const rename = data.compare!.changes.find(
      (c) => c.kind === 'update' && c.entity === 'marking' && c.field === 'name',
    );
    const [, code] = /\/m\/([0-9a-f]+)$/.exec(String(rename?.target)) ?? [];
    expect(code).toBe(uuidFor(TITLE_ID).replaceAll('-', '').slice(0, code!.length));
  });

  it('is empty when the two sides are the same commit', async () => {
    const data = await call(client, {
      project: 'cadastro',
      commit: 'HEAD',
      compare: 'HEAD',
    });
    expect(data.compare).toMatchObject({ total: 0, returned: 0, changes: [] });
    expect(data.compare?.truncated).toBeUndefined();
  });

  it('pages the rows with limit and offset', async () => {
    const all = await call(client, {
      project: 'cadastro',
      commit: 'HEAD~1',
      compare: 'current',
    });
    const total = all.compare!.total;
    expect(total).toBeGreaterThan(2);
    const first = await call(client, {
      project: 'cadastro',
      commit: 'HEAD~1',
      compare: 'current',
      limit: 2,
    });
    expect(first.compare).toMatchObject({
      limit: 2,
      offset: 0,
      returned: 2,
      total,
      truncated: true,
      nextOffset: 2,
    });
    const rest = await call(client, {
      project: 'cadastro',
      commit: 'HEAD~1',
      compare: 'current',
      limit: 2,
      offset: 2,
    });
    expect([...first.compare!.changes, ...rest.compare!.changes].slice(0, total)).toEqual(
      all.compare!.changes.slice(0, first.compare!.returned + rest.compare!.returned),
    );
    const last = await call(client, {
      project: 'cadastro',
      commit: 'HEAD~1',
      compare: 'current',
      limit: 1000,
      offset: total - 1,
    });
    expect(last.compare).toMatchObject({ returned: 1, offset: total - 1 });
    expect(last.compare?.truncated).toBeUndefined();
  });
});

describe('get_project_at: errors', () => {
  it('commit-not-found for an unknown revision, and for the compare side', async () => {
    const unknown = await call(client, { project: 'cadastro', commit: 'no-such-branch' });
    expect(unknown.error).toMatchObject({ code: 'commit-not-found' });
    expect(unknown.error?.hint).toBeUndefined();
    const other = await call(client, {
      project: 'cadastro',
      commit: 'HEAD',
      compare: '0123456789abcdef',
    });
    expect(other.error).toMatchObject({ code: 'commit-not-found' });
  });

  it('commit-not-found in a shallow clone says the commit may only be missing', async () => {
    const clone = repo.fixture.shallowClone(1);
    fixtures.push(clone);
    const shallow = await connectTo(clone.dir);
    const data = await call(shallow, { project: 'cadastro', commit: repo.legacy });
    expect(data.error).toMatchObject({ code: 'commit-not-found' });
    expect(data.error?.hint).toContain('git fetch --unshallow');
    // HEAD is there.
    const head = await call(shallow, { project: 'cadastro', commit: 'HEAD' });
    expect(head.commit?.hash).toBe(repo.head);
  });

  it('project-not-in-commit when the commit has no mapping.json in that folder', async () => {
    const data = await call(client, { project: 'cadastro', commit: repo.before });
    expect(data.error).toMatchObject({
      code: 'project-not-in-commit',
      commit: repo.before,
    });
    const compared = await call(client, {
      project: 'cadastro',
      commit: 'HEAD',
      compare: repo.before,
    });
    expect(compared.error).toMatchObject({ code: 'project-not-in-commit' });
  });

  it('project-not-in-commit, not git-unavailable, when the folder name has spaces', async () => {
    const spaced = new GitFixture();
    fixtures.push(spaced);
    spaced.commit('Before the project', { 'README.md': 'x\n' });
    spaced.commit('The project', {
      'My Mappings/cadastro/mapping.json': textOf(source()),
      ...Object.fromEntries(
        [...specFiles(source())].map(([file, text]) => [
          `My Mappings/cadastro/${file}`,
          text,
        ]),
      ),
    });
    const at = await connectTo(spaced.dir);
    const missing = await call(at, { project: 'cadastro', commit: 'HEAD~1' });
    expect(missing.error).toMatchObject({ code: 'project-not-in-commit' });
    const present = await call(at, { project: 'cadastro', commit: 'HEAD' });
    expect(present.error).toBeUndefined();
    expect(present.containers).toHaveLength(2);
  });

  it('not-a-repository for a project outside any git work tree', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mapping-no-git-'));
    folders.push(root);
    mkdirSync(join(root, 'cadastro'));
    writeFileSync(join(root, 'cadastro', 'mapping.json'), textOf(source()));
    const alone = await connectTo(root);
    const data = await call(alone, { project: 'cadastro', commit: 'HEAD' });
    expect(data.error).toMatchObject({ code: 'not-a-repository' });
  });

  it('invalid-arguments for a revision that starts with "-" or holds a line break', async () => {
    for (const commit of ['-x', '--output=/tmp/x', 'a\nb', 'a\0b']) {
      const data = await call(client, { project: 'cadastro', commit });
      expect(data.error, JSON.stringify(commit)).toMatchObject({
        code: 'invalid-arguments',
      });
    }
    const compare = await call(client, {
      project: 'cadastro',
      commit: 'HEAD',
      compare: '-x',
    });
    expect(compare.error).toMatchObject({ code: 'invalid-arguments' });
  });

  it('invalid-project for a mapping.json that does not load at the commit', async () => {
    const broken = new GitFixture();
    fixtures.push(broken);
    broken.commit('Broken project', { [`${SUBFOLDER}/mapping.json`]: '{ not json' });
    // The working folder must hold a loadable project for the root to list it.
    const data = await call(await connectTo(broken.dir), {
      project: 'cadastro',
      commit: 'HEAD',
    });
    expect(data.error).toMatchObject({ code: 'invalid-project' });
  });

  it('git-unavailable when git is not in the PATH', async () => {
    const saved = process.env.PATH;
    process.env.PATH = '';
    try {
      const data = await call(client, { project: 'cadastro', commit: 'HEAD' });
      expect(data.error).toMatchObject({ code: 'git-unavailable', reason: 'missing' });
    } finally {
      process.env.PATH = saved;
    }
    const again = await call(client, { project: 'cadastro', commit: 'HEAD' });
    expect(again.error).toBeUndefined();
  });
});

describe('get_project_at: the tool', () => {
  it('is read-only and listed', async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'get_project_at');
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
  });
});
