// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { SCHEMA_VERSION, serialize } from '../../src/model';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import {
  HistoryReadOnlyError,
  createGitSnapshot,
  type SnapshotStorage,
} from '../../src/storage/git/snapshotStorage';
import { parseLfsPointer } from '../../src/storage/git/lfs';
import { loadProject } from '../../src/storage/loadProject';
import { sampleProject } from '../model/fixtures';
import { MemoryDirectory } from './memoryFs';
import { GitFixture } from '../support/gitFixture';

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

const OLD_FORMAT = readFileSync(
  new URL('../fixtures/mapping-v1.json', import.meta.url),
  'utf8',
);
const PNG_A = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 1, 1]);
const PNG_B = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 2, 2, 2]);
const OID = 'a'.repeat(64);
const POINTER = `version https://git-lfs.github.com/spec/v1\noid sha256:${OID}\nsize 1234\n`;

interface Seed {
  fixture: GitFixture;
  memory: MemoryDirectory;
  repo: GitRepo;
  c1: string;
  c2: string;
  c3: string;
  tree: (commit: string) => string;
}

async function seed(): Promise<Seed> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const c1 = fixture.commit('Old format', { 'projeto/mapping.json': OLD_FORMAT });
  const c2 = fixture.commit('Full', {
    'projeto/mapping.json': serialize({ ...sampleProject(), revision: 4 }),
    'projeto/images/lateral.jpg': PNG_A,
    'projeto/images/frente.jpg': PNG_B,
    'projeto/specs/pkg/pkg.spec.json': '{"id":"pkg"}\n',
    'projeto/specs/pkg/fonts/a.ttf': 'font',
    'projeto/icons/x.json': '{"format":"mapping-icons"}\n',
    'projeto/proposals/old/proposal.json': '{"stored":"in A"}\n',
    'projeto/comments/t1.json': '{"thread":1}\n',
    'README.md': 'readme\n',
  });
  const c3 = fixture.commit('Next', {
    'projeto/mapping.json': serialize({ ...sampleProject(), revision: 5 }),
    'projeto/images/novo.png': PNG_B,
    'projeto/specs/pkg/pkg.spec.json': '{"id":"pkg","v":2}\n',
    'projeto/specs/pkg/docs/a.md': '# A\n',
  });
  const memory = await fixture.toMemory();
  const result = await openGitRepo(memory, { inflate });
  if (result.status !== 'ok') throw new Error('not ok');
  const tree = (commit: string) => fixture.git('rev-parse', `${commit}:projeto`).trim();
  return { fixture, memory, repo: result.repo, c1, c2, c3, tree };
}

const text = async (blob: Blob | null) => (blob === null ? null : blob.text());
const bytes = async (blob: Blob | null) =>
  blob === null ? null : new Uint8Array(await blob.arrayBuffer());

describe('one commit', () => {
  it('loadProject over a schema v1 commit gives the migrated project', async () => {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, { a: { id: 'c1', tree: s.tree(s.c1) } });
    const loaded = await loadProject(snapshot);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.migratedFrom).toBe(1);
    expect(loaded.project.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.text).toBe(OLD_FORMAT);
  });

  it('loadProject over a current commit reads mapping.json as stored', async () => {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, { a: { id: 'c2', tree: s.tree(s.c2) } });
    const loaded = await loadProject(snapshot);
    expect(loaded.ok && loaded.project.revision).toBe(4);
    expect(loaded.ok && loaded.migratedFrom).toBeNull();
  });

  it('serves mapping, images, specs and package files from the commit', async () => {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, { a: { id: 'c2', tree: s.tree(s.c2) } });
    expect(await snapshot.loadMapping()).toBe(
      serialize({ ...sampleProject(), revision: 4 }),
    );
    expect(await bytes(await snapshot.readImage('images/lateral.jpg'))).toEqual(PNG_A);
    expect(await snapshot.readImage('images/novo.png')).toBeNull();
    expect(await snapshot.listImages()).toEqual([
      'images/frente.jpg',
      'images/lateral.jpg',
    ]);
    expect(await snapshot.readSpec('specs/pkg/pkg.spec.json')).toBe('{"id":"pkg"}\n');
    expect(await snapshot.readSpec('specs/missing.json')).toBeNull();
    expect(await snapshot.readIconPack('icons/x.json')).toBe(
      '{"format":"mapping-icons"}\n',
    );
    expect(await snapshot.readIconPack('icons/missing.json')).toBeNull();
    expect(await snapshot.listSpecDir('specs/pkg')).toEqual([
      'specs/pkg/fonts/a.ttf',
      'specs/pkg/pkg.spec.json',
    ]);
    expect(await text(await snapshot.readSpecFile('specs/pkg/fonts/a.ttf'))).toBe('font');
    expect(await snapshot.listSpecDir('specs/none')).toEqual([]);
  });

  it('a commit with no mapping.json gives null; paths with .. give null, never a throw', async () => {
    const s = await seed();
    const empty = createGitSnapshot(s.repo, { a: { id: 'x', tree: null } });
    expect(await empty.loadMapping()).toBeNull();
    expect(await empty.listImages()).toEqual([]);
    const snapshot = createGitSnapshot(s.repo, { a: { id: 'c2', tree: s.tree(s.c2) } });
    expect(await snapshot.readImage('images/../mapping.json')).toBeNull();
    expect(await snapshot.readImage('')).toBeNull();
  });

  it('has no proposals, no threads and none of the polling methods', async () => {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, { a: { id: 'c2', tree: s.tree(s.c2) } });
    // The commit stores a proposal and a thread: neither is shown (decision 13).
    expect(await snapshot.listProposals()).toEqual([]);
    expect(await snapshot.readProposal('old')).toBeNull();
    expect(await snapshot.listProposalFiles('old')).toEqual([]);
    expect(await snapshot.listThreads(false)).toEqual([]);
    expect(await snapshot.listThreads(true)).toEqual([]);
    expect(await snapshot.readThread('t1', false)).toBeNull();
    for (const name of [
      'statMapping',
      'statImage',
      'statProposal',
      'stampProposals',
      'statThread',
      'stampThreads',
      'rootAvailable',
      'loadMappingStamped',
    ] as const) {
      expect(snapshot[name], name).toBeUndefined();
    }
  });

  it('copyId is history:<a> for one commit and kind is a folder', async () => {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, {
      a: { id: 'abc1234', tree: s.tree(s.c2) },
    });
    expect(snapshot.copyId).toBe('history:abc1234');
    expect(snapshot.kind).toBe('folder');
  });
});

describe('a pair (A, B)', () => {
  async function pair(): Promise<{ snapshot: SnapshotStorage; s: Seed }> {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, {
      a: { id: 'aaaaaaa', tree: s.tree(s.c2) },
      b: { id: 'bbbbbbb', tree: s.tree(s.c3) },
      proposal: { id: 'history-aaaaaaa-bbbbbbb', text: '{"synthetic":true}' },
    });
    return { snapshot, s };
  }

  it('reads A everywhere except the proposal, which comes from B', async () => {
    const { snapshot, s } = await pair();
    expect(await snapshot.loadMapping()).toBe(
      serialize({ ...sampleProject(), revision: 4 }),
    );
    expect(await snapshot.readImage('images/novo.png')).toBeNull();
    const id = 'history-aaaaaaa-bbbbbbb';
    expect(
      await bytes(await snapshot.readImage(`proposals/${id}/images/novo.png`)),
    ).toEqual(PNG_B);
    // B's images that A also has are served from B too, under the proposal.
    expect(
      await bytes(await snapshot.readImage(`proposals/${id}/images/lateral.jpg`)),
    ).toEqual(PNG_A);
    expect(await snapshot.readImage(`proposals/${id}/images/none.png`)).toBeNull();
    expect(s.c2).not.toBe(s.c3);
  });

  it('returns the synthetic proposal from listProposals and readProposal, and only it', async () => {
    const { snapshot } = await pair();
    const id = 'history-aaaaaaa-bbbbbbb';
    expect(await snapshot.listProposals()).toEqual([id]);
    expect(await snapshot.readProposal(id)).toBe('{"synthetic":true}');
    // The proposal stored in A's own commit is not shown.
    expect(await snapshot.readProposal('old')).toBeNull();
    expect(await snapshot.readImage('proposals/old/proposal.json')).toBeNull();
    expect(await snapshot.listThreads(false)).toEqual([]);
  });

  it("lists the proposal files: proposal.json, B's images and B's package files", async () => {
    const { snapshot } = await pair();
    const id = 'history-aaaaaaa-bbbbbbb';
    expect(await snapshot.listProposalFiles(id)).toEqual(
      [
        `proposals/${id}/images/frente.jpg`,
        `proposals/${id}/images/lateral.jpg`,
        `proposals/${id}/images/novo.png`,
        `proposals/${id}/proposal.json`,
        `proposals/${id}/specs/pkg/docs/a.md`,
        `proposals/${id}/specs/pkg/fonts/a.ttf`,
        `proposals/${id}/specs/pkg/pkg.spec.json`,
      ].sort(),
    );
    expect(await snapshot.listProposalFiles('other')).toEqual([]);
    expect(
      await text(await snapshot.readSpecFile(`proposals/${id}/specs/pkg/docs/a.md`)),
    ).toBe('# A\n');
  });

  it('every listed proposal file can be read, proposal.json included', async () => {
    const { snapshot } = await pair();
    const id = 'history-aaaaaaa-bbbbbbb';
    for (const path of await snapshot.listProposalFiles(id)) {
      expect(await snapshot.readImage(path), path).not.toBeNull();
    }
    expect(await text(await snapshot.readImage(`proposals/${id}/proposal.json`))).toBe(
      '{"synthetic":true}',
    );
  });

  it('copyId is history:<a>:<b>', async () => {
    const { snapshot } = await pair();
    expect(snapshot.copyId).toBe('history:aaaaaaa:bbbbbbb');
  });

  it('a pair with a side that has no project folder serves null for its files', async () => {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, {
      a: { id: 'a', tree: s.tree(s.c2) },
      b: { id: 'working', tree: null },
      proposal: { id: 'history-a-working', text: '{}' },
    });
    expect(
      await snapshot.readImage('proposals/history-a-working/images/novo.png'),
    ).toBeNull();
    expect(await snapshot.listProposalFiles('history-a-working')).toEqual([
      'proposals/history-a-working/proposal.json',
    ]);
  });
});

describe('every write is refused', () => {
  it('throws HistoryReadOnlyError from each write method', async () => {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, {
      a: { id: 'a', tree: s.tree(s.c2) },
      b: { id: 'b', tree: s.tree(s.c3) },
      proposal: { id: 'history-a-b', text: '{}' },
    });
    const blob = new Blob(['x']);
    const writes: Record<string, () => Promise<unknown>> = {
      saveMapping: () => snapshot.saveMapping('{}'),
      writeImage: () => snapshot.writeImage('images/a.png', blob),
      removeImage: () => snapshot.removeImage('images/lateral.jpg'),
      writeSpec: () => snapshot.writeSpec('specs/a.json', '{}'),
      removeSpec: () => snapshot.removeSpec('specs/a.json'),
      writeSpecFile: () => snapshot.writeSpecFile('specs/pkg/a.md', 'x'),
      writeIconPack: () => snapshot.writeIconPack('icons/a.json', '{}'),
      removeIconPack: () => snapshot.removeIconPack('icons/x.json'),
      removeSpecFile: () => snapshot.removeSpecFile('specs/pkg/a.md'),
      removeSpecDir: () => snapshot.removeSpecDir('specs/pkg'),
      writeProposal: () => snapshot.writeProposal('history-a-b', '{}'),
      removeProposal: () => snapshot.removeProposal('history-a-b'),
      writeThread: () => snapshot.writeThread('t1', false, '{}'),
      removeThread: () => snapshot.removeThread('t1', false),
      writeBackup: () => snapshot.writeBackup('b.json', '{}'),
    };
    for (const [name, call] of Object.entries(writes)) {
      await expect(call(), name).rejects.toBeInstanceOf(HistoryReadOnlyError);
    }
    // And nothing changed: the repository folder has no new file.
    expect(await snapshot.loadMapping()).toBe(
      serialize({ ...sampleProject(), revision: 4 }),
    );
    expect(s.fixture.git('status', '--short').trim()).toBe('');
  });

  it('the error says it is read-only and is an Error', () => {
    const error = new HistoryReadOnlyError('saveMapping');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('HistoryReadOnlyError');
    expect(error.message).toContain('saveMapping');
  });
});

describe('Git LFS', () => {
  async function lfsSeed(withObject: boolean): Promise<{
    snapshot: SnapshotStorage;
    memory: MemoryDirectory;
  }> {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const commit = fixture.commit('LFS pointer', {
      'projeto/mapping.json': serialize({ ...sampleProject(), revision: 1 }),
      'projeto/images/login.png': POINTER,
      'projeto/images/other.png': POINTER.replace('a'.repeat(64), 'b'.repeat(64)),
      'projeto/images/plain.png': PNG_A,
    });
    const memory = await fixture.toMemory();
    if (withObject) {
      const folder = `.git/lfs/objects/${OID.slice(0, 2)}/${OID.slice(2, 4)}`;
      memory.put(`${folder}/${OID}`, 'REAL IMAGE BYTES');
    }
    const result = await openGitRepo(memory, { inflate });
    if (result.status !== 'ok') throw new Error('not ok');
    const tree = fixture.git('rev-parse', `${commit}:projeto`).trim();
    return {
      snapshot: createGitSnapshot(result.repo, { a: { id: 'lfs', tree } }),
      memory,
    };
  }

  it('parses a pointer, and nothing else', () => {
    expect(parseLfsPointer(new TextEncoder().encode(POINTER))).toEqual({
      oid: OID,
      size: 1234,
    });
    expect(parseLfsPointer(PNG_A)).toBeNull();
    expect(
      parseLfsPointer(
        new TextEncoder().encode('version https://git-lfs.github.com/spec/v1\n'),
      ),
    ).toBeNull();
    expect(parseLfsPointer(new TextEncoder().encode('oid sha256:' + OID))).toBeNull();
    expect(parseLfsPointer(new Uint8Array(5000))).toBeNull();
    // A pointer without a size is still a pointer.
    expect(
      parseLfsPointer(
        new TextEncoder().encode(
          `version https://git-lfs.github.com/spec/v1\noid sha256:${OID}\n`,
        ),
      ),
    ).toEqual({ oid: OID, size: null });
  });

  it('a pointer whose object is in .git/lfs/objects reads the real bytes', async () => {
    const { snapshot } = await lfsSeed(true);
    expect(await text(await snapshot.readImage('images/login.png'))).toBe(
      'REAL IMAGE BYTES',
    );
    expect(await bytes(await snapshot.readImage('images/plain.png'))).toEqual(PNG_A);
  });

  it('a commit whose image became a pointer missing from the clone does not show the parent image (finding 1.2)', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const parent = fixture.commit('Real image', {
      'projeto/mapping.json': serialize({ ...sampleProject(), revision: 1 }),
      'projeto/images/login.png': PNG_A,
      'projeto/images/plain.png': PNG_B,
    });
    const child = fixture.commit('Pointer', {
      'projeto/mapping.json': serialize({ ...sampleProject(), revision: 2 }),
      'projeto/images/login.png': POINTER,
    });
    const memory = await fixture.toMemory();
    const result = await openGitRepo(memory, { inflate });
    if (result.status !== 'ok') throw new Error('not ok');
    const tree = (c: string) => fixture.git('rev-parse', `${c}:projeto`).trim();
    const snapshot = createGitSnapshot(result.repo, {
      a: { id: 'parent', tree: tree(parent) },
      b: { id: 'child', tree: tree(child) },
      proposal: { id: 'history-parent-child', text: '{}' },
    });
    // The commit's own image is the pointer, whose object is not in this clone: missing.
    expect(await snapshot.readImage('images/login.png')).toBeNull();
    // An image the commit did not touch still reads from the parent.
    expect(await bytes(await snapshot.readImage('images/plain.png'))).toEqual(PNG_B);
  });

  it('a pointer with no object gives null (the canvas shows "Missing image")', async () => {
    const { snapshot } = await lfsSeed(false);
    expect(await snapshot.readImage('images/login.png')).toBeNull();
    expect(await bytes(await snapshot.readImage('images/plain.png'))).toEqual(PNG_A);
  });

  it('counts the images that are in LFS and not in this clone', async () => {
    const without = await lfsSeed(false);
    expect(await without.snapshot.lfsReport()).toEqual({ pointers: 2, missing: 2 });
    const withObject = await lfsSeed(true);
    expect(await withObject.snapshot.lfsReport()).toEqual({ pointers: 2, missing: 1 });
  });

  /** Three 200 KB images (incompressible, so a loose object is as big as its content) and one pointer. */
  async function bigImagesSeed(): Promise<{
    fixture: GitFixture;
    repo: GitRepo;
    tree: string;
  }> {
    const noise = (seedValue: number): Uint8Array => {
      const out = new Uint8Array(200 * 1024);
      let state = seedValue;
      for (let i = 0; i < out.length; i++) {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        out[i] = (state >> 16) & 255;
      }
      return out;
    };
    const fixture = new GitFixture();
    fixtures.push(fixture);
    fixture.commit('Images', {
      'projeto/mapping.json': serialize({ ...sampleProject(), revision: 1 }),
      'projeto/images/a.png': noise(1),
      'projeto/images/b.png': noise(2),
      'projeto/images/c.png': noise(3),
      'projeto/images/pointer.png': POINTER,
    });
    fixture.commit('Same pointer again', {
      'projeto/images/pointer-copy.png': POINTER,
    });
    const result = await openGitRepo(await fixture.toMemory(), { inflate });
    if (result.status !== 'ok') throw new Error('not ok');
    const tree = fixture.git('rev-parse', 'HEAD~1:projeto').trim();
    return { fixture, repo: result.repo, tree };
  }

  it('reads no image blob for the notice: only the trees and the small blob grow objectReads', async () => {
    const { repo, tree } = await bigImagesSeed();
    const snapshot = createGitSnapshot(repo, { a: { id: 'big', tree } });
    const before = repo.stats.objectReads;
    expect(await snapshot.lfsReport()).toEqual({ pointers: 1, missing: 1 });
    // projeto/, images/ (two trees) and the pointer blob; none of the three 200 KB images.
    expect(repo.stats.objectReads - before).toBeLessThanOrEqual(3);
    expect(repo.stats.cacheBytes).toBeLessThan(10 * 1024);
  });

  it('two sides that share the pointer count it once', async () => {
    const { fixture, repo, tree } = await bigImagesSeed();
    const second = fixture.git('rev-parse', 'HEAD:projeto').trim();
    const snapshot = createGitSnapshot(repo, {
      a: { id: 'a', tree },
      b: { id: 'b', tree: second },
    });
    expect(await snapshot.lfsReport()).toEqual({ pointers: 1, missing: 1 });
  });

  it('a side with working files is skipped', async () => {
    const { repo, tree } = await bigImagesSeed();
    const listed: string[] = [];
    const snapshot = createGitSnapshot(repo, {
      a: { id: 'a', tree },
      b: {
        id: 'working',
        tree: null,
        files: {
          readFile: async (path) => {
            listed.push(`read ${path}`);
            return new Blob([POINTER.replace('a'.repeat(64), 'c'.repeat(64))]);
          },
          listFiles: async (dir) => {
            listed.push(`list ${dir}`);
            return ['images/work.png'];
          },
        },
      },
    });
    // The working side holds another pointer, but it is not counted and none of its files is read.
    expect(await snapshot.lfsReport()).toEqual({ pointers: 1, missing: 1 });
    expect(listed).toEqual([]);
  });

  it('a snapshot without pointers reports zero', async () => {
    const s = await seed();
    const snapshot = createGitSnapshot(s.repo, { a: { id: 'c2', tree: s.tree(s.c2) } });
    expect(await snapshot.lfsReport()).toEqual({ pointers: 0, missing: 0 });
  });
});
