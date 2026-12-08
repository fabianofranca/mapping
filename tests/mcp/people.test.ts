import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SHARED_FORMAT_VERSION,
  SHARED_LINK_FORMAT,
  SHARED_MARKER_FORMAT,
  createPerson,
  personFilePath,
  serializePerson,
  serializeSharedLink,
  serializeSharedMarker,
} from '../../src/model';
import { ok } from './proposalSupport';
import { connect, createWorkspace } from './workspace';
import type { Connection, Workspace } from './workspace';

// `list_people` through dist-mcp/mapping-mcp.js, over stdio (stage #4378, SF6): the people loader
// reads the project's own `people/` or the shared folder it declares, only inside the client's
// working directory, and writes nothing.

interface Listed {
  source: 'shared' | 'project';
  shared: null | {
    path: string;
    status: 'found' | 'not-found';
    folder: string | null;
    fallback: boolean;
    reason?: string;
    hint?: string;
  };
  people: { name: string; email: string; role: string | null; color: string }[];
  invalid: number;
  warnings?: { code: string; message: string }[];
}

const AT = '2026-11-01T10:00:00.000Z';
const ID_ADA = '11111111-1111-4111-8111-111111111111';
const ID_BIA = '22222222-2222-4222-8222-222222222222';
const ID_CLO = '33333333-3333-4333-8333-333333333333';

let ws: Workspace;
let mcp: Connection;
let outside: string;

/** A project folder in the root: `mapping.json` copied from the shared fixture. */
function makeProject(name: string): string {
  const dir = join(ws.root, 'apps', name);
  mkdirSync(dir, { recursive: true });
  copyFileSync(
    join(ws.projectDir('apps/cadastro'), 'mapping.json'),
    join(dir, 'mapping.json'),
  );
  return dir;
}

function writePerson(
  folder: string,
  id: string,
  name: string,
  email: string,
  role: string | null,
): void {
  const dir = join(folder, 'people');
  mkdirSync(dir, { recursive: true });
  const person = createPerson({ id, name, email, role, at: AT });
  writeFileSync(join(folder, personFilePath(id)), serializePerson(person));
}

function writeLink(dir: string, id: string, path: string): void {
  writeFileSync(
    join(dir, 'shared.json'),
    serializeSharedLink({
      format: SHARED_LINK_FORMAT,
      formatVersion: SHARED_FORMAT_VERSION,
      id,
      path,
    }),
  );
}

function makeShared(folder: string, id: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, 'mapping-shared.json'),
    serializeSharedMarker({
      format: SHARED_MARKER_FORMAT,
      formatVersion: SHARED_FORMAT_VERSION,
      id,
      createdAt: AT,
    }),
  );
}

/** Hash of every file under `dir` (relative name and bytes): to prove nothing was written. */
function treeHash(dir: string): string {
  const hash = createHash('sha256');
  const walk = (current: string, prefix: string): void => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full, `${prefix}${name}/`);
      else hash.update(`${prefix}${name}\0`).update(readFileSync(full));
    }
  };
  walk(dir, '');
  return hash.digest('hex');
}

beforeAll(async () => {
  ws = createWorkspace();
  outside = mkdtempSync(join(tmpdir(), 'mapping-mcp-outside-'));

  // The team: `<base>/shared`, inside the working directory (`base`).
  const shared = join(ws.base, 'shared');
  makeShared(shared, 'team');
  writePerson(shared, ID_CLO, 'Clara Souza', 'clara@example.com', 'Designer');
  writePerson(shared, ID_ADA, 'Ada Lima', 'ada@example.com', null);
  writePerson(shared, ID_BIA, 'Bia Nunes', 'bia@example.com', 'PM');
  writeFileSync(join(shared, 'people', `${ID_ADA}.webp`), Buffer.from([1, 2, 3]));
  writeFileSync(join(shared, 'people', 'broken.json'), '{ not json');

  // A shared folder outside the working directory, reached through a symbolic link in the root.
  makeShared(join(outside, 'shared'), 'ext');
  writePerson(join(outside, 'shared'), ID_BIA, 'Leaked', 'leak@example.com', null);
  symlinkSync(join(outside, 'shared'), join(ws.root, 'team'));

  // A folder with the right place but another id.
  makeShared(join(ws.root, 'other'), 'someone-else');

  mcp = await connect([ws.root], { cwd: ws.base });
});

afterAll(async () => {
  await mcp?.close();
  rmSync(ws.base, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe('list_people', () => {
  it('a project without shared.json lists its own people/ (source project)', async () => {
    const dir = makeProject('own');
    writePerson(dir, ID_BIA, 'Bia Nunes', 'bia@example.com', 'PM');
    writePerson(dir, ID_ADA, 'Ada Lima', 'ada@example.com', null);
    const listed = ok(await mcp.call<Listed>('list_people', { project: 'own' }));
    expect(listed.source).toBe('project');
    expect(listed.shared).toBeNull();
    expect(listed.invalid).toBe(0);
    expect(listed.people.map((p) => p.name)).toEqual(['Ada Lima', 'Bia Nunes']);
    expect(listed.people[1]).toMatchObject({
      email: 'bia@example.com',
      role: 'PM',
      color: expect.any(String),
    });
    expect(Object.keys(listed.people[0]!).sort()).toEqual([
      'color',
      'email',
      'name',
      'role',
    ]);
  });

  it('a valid declaration lists the team, sorted by name, with no photos', async () => {
    const dir = makeProject('declared');
    writeLink(dir, 'team', '../../../shared');
    const listed = ok(await mcp.call<Listed>('list_people', { project: 'declared' }));
    expect(listed.source).toBe('shared');
    expect(listed.shared).toMatchObject({
      path: '../../../shared',
      status: 'found',
      folder: 'shared',
      fallback: false,
    });
    expect(listed.shared?.reason).toBeUndefined();
    expect(listed.people.map((p) => p.name)).toEqual([
      'Ada Lima',
      'Bia Nunes',
      'Clara Souza',
    ]);
    expect(listed.invalid).toBe(1);
    expect(JSON.stringify(listed)).not.toContain('webp');
  });

  it('a wrong path is found by the search above the project (fallback)', async () => {
    const dir = makeProject('moved');
    writeLink(dir, 'team', '../../../../elsewhere/shared');
    const listed = ok(await mcp.call<Listed>('list_people', { project: 'moved' }));
    expect(listed.source).toBe('shared');
    expect(listed.shared).toMatchObject({
      status: 'found',
      folder: 'shared',
      fallback: true,
    });
    expect(listed.people).toHaveLength(3);
  });

  it('a marker with another id is not-found (other-id)', async () => {
    const dir = makeProject('otherid');
    writeLink(dir, 'wanted', '../../other');
    const listed = ok(await mcp.call<Listed>('list_people', { project: 'otherid' }));
    expect(listed.source).toBe('shared');
    expect(listed.shared).toMatchObject({
      path: '../../other',
      status: 'not-found',
      folder: null,
      fallback: false,
      reason: 'other-id',
    });
    expect(listed.shared?.hint).toContain('Path from the project');
    expect(listed.people).toEqual([]);
  });

  it('a shared folder outside the working directory is never read, even through a link', async () => {
    const dir = makeProject('leaky');
    writeLink(dir, 'ext', '../../team');
    const listed = ok(await mcp.call<Listed>('list_people', { project: 'leaky' }));
    expect(listed.shared).toMatchObject({
      status: 'not-found',
      folder: null,
      reason: 'outside-working-directory',
    });
    expect(listed.people).toEqual([]);
    expect(JSON.stringify(listed)).not.toContain('Leaked');
  });

  it('no folder at all is not-found (missing), with the hint', async () => {
    const dir = makeProject('ghost');
    writeLink(dir, 'ghost', '../../../nowhere');
    const listed = ok(await mcp.call<Listed>('list_people', { project: 'ghost' }));
    expect(listed.shared).toMatchObject({
      status: 'not-found',
      folder: null,
      fallback: false,
      reason: 'missing',
    });
    expect(listed.shared?.hint).toContain('Path from the project');
    expect(listed.people).toEqual([]);
  });

  it('an invalid shared.json lists the own people with a shared-link-invalid warning', async () => {
    const dir = makeProject('badlink');
    writePerson(dir, ID_ADA, 'Ada Lima', 'ada@example.com', null);
    writeFileSync(join(dir, 'shared.json'), '{ "format": "mapping-shared-link" }');
    const listed = ok(await mcp.call<Listed>('list_people', { project: 'badlink' }));
    expect(listed.source).toBe('project');
    expect(listed.shared).toBeNull();
    expect(listed.people.map((p) => p.name)).toEqual(['Ada Lima']);
    expect(listed.warnings?.map((w) => w.code)).toEqual(['shared-link-invalid']);
  });

  it('writes nothing anywhere', async () => {
    const before = treeHash(ws.base) + treeHash(outside);
    for (const project of ['own', 'declared', 'moved', 'otherid', 'leaky', 'ghost']) {
      ok(await mcp.call('list_people', { project }));
    }
    expect(treeHash(ws.base) + treeHash(outside)).toBe(before);
  });
});
