import { afterAll, describe, expect, it, vi } from 'vitest';
import { inflateSync } from 'node:zlib';
import {
  addContainer,
  applySpecialization,
  createMarking,
  removeContainer,
  removeSpecialization,
  renameMarking,
  serialize,
  specFiles,
  type Project,
  type Proposal,
} from '../../src/model';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import {
  restoreHistoryVersion,
  type RestoreSource,
} from '../../src/store/historyRestore';
import { openHistorySession } from '../../src/store/historySession';
import { idGen } from '../model/specFixtures';
import { libSpec } from '../model/libraryMigrationFixtures';

/** A type small enough for the library validation to accept (the shared one has a table without `rowLabel`). */
const buttonType = () => ({
  id: 'button',
  name: 'Button',
  fields: [{ key: 'label', type: 'string' as const }],
});
import { sampleProject } from '../model/fixtures';
import { GitFixture } from '../support/gitFixture';
import { diskProposal, openHarness, REVIEW_AT } from './proposalHarness';

// "Restore this version" over a real git repository (stage #3229, GR1, decision 7): the commit's
// project becomes a proposal `restore-<7-hex>` in `proposals/`, with the images and packages it
// needs, and accepting every change brings the open project back to the commit.

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 1, 1]);
const LFS_POINTER = `version https://git-lfs.github.com/spec/v1\noid sha256:${'a'.repeat(64)}\nsize 4096\n`;

/** What a commit holds: the project, and the files next to it. */
function treeOf(project: Project, extra: Record<string, string | Uint8Array> = {}) {
  const files: Record<string, string | Uint8Array | null> = {
    'projeto/mapping.json': serialize(project),
  };
  for (const [path, text] of specFiles(project)) files[`projeto/${path}`] = text;
  for (const [path, content] of Object.entries(extra)) files[`projeto/${path}`] = content;
  return files;
}

/** The project at the commit: two images, a library package and a third image `new.png`. */
function committed(): Project {
  let p = sampleProject();
  p = applySpecialization(p, libSpec(1, { c: [buttonType()] }), {
    newId: idGen('S'),
    packageSpecName: 'lib.spec.json',
  });
  p = addContainer(p, { id: 'I3', file: 'images/new.png', width: 800, height: 600 });
  p = createMarking(p, {
    id: 'M9',
    containerId: 'I3',
    rect: { x: 10, y: 10, width: 100, height: 100 },
    name: 'Button',
  });
  return { ...p, revision: 2 };
}

/** The open project later: the library and two containers are gone, a marking was renamed. */
function later(base: Project): Project {
  let p = removeContainer(base, 'I3');
  if (p.containers.some((c) => c.id === 'I4')) p = removeContainer(p, 'I4');
  p = removeContainer(p, 'I2');
  p = removeSpecialization(p, 'lib', 'delete');
  p = renameMarking(p, 'M1', 'Renamed');
  return { ...p, revision: 5 };
}

interface Seed {
  readonly repo: GitRepo;
  readonly base: Project;
  readonly source: RestoreSource;
  readonly head: RestoreSource;
}

const sourceOf = (
  fixture: GitFixture,
  commit: string,
  subject: string,
  at: string,
): RestoreSource => ({
  id: commit.slice(0, 7),
  hash: commit,
  subject,
  tree: fixture.git('rev-parse', `${commit}:projeto`).trim(),
  author: 'Ana Souza',
  at,
});

async function seed(
  options: {
    readonly base?: Project;
    readonly extra?: Record<string, string | Uint8Array>;
  } = {},
): Promise<Seed> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const base = options.base ?? committed();
  const c1 = fixture.commit(
    'Add the door',
    treeOf(base, {
      'images/lateral.jpg': PNG,
      'images/frente.jpg': PNG,
      'images/new.png': PNG,
      ...options.extra,
    }),
  );
  const c2 = fixture.commit('Remove it', {
    'projeto/mapping.json': serialize(later(base)),
    'projeto/images/frente.jpg': null,
    'projeto/images/new.png': null,
  });
  const opened = await openGitRepo(await fixture.toMemory(), { inflate });
  if (opened.status !== 'ok') throw new Error('not ok');
  return {
    repo: opened.repo,
    base,
    source: sourceOf(fixture, c1, 'Add the door', '2026-11-01T10:00:00.000Z'),
    head: sourceOf(fixture, c2, 'Remove it', '2026-11-02T10:00:00.000Z'),
  };
}

/** The open project (`later`), in a folder that holds only what it cites. */
async function openLater(s: Seed, files: Record<string, string> = {}) {
  return openHarness({
    project: later(s.base),
    files: { 'images/lateral.jpg': 'L', ...files },
  });
}

const sortedById = <T extends { id: string }>(items: readonly T[]) =>
  [...items].sort((a, b) => a.id.localeCompare(b.id));

/** A `mapping.json` as data, with what a restore does not bring back (and the order) set aside. */
function comparable(text: string | null) {
  if (text === null) throw new Error('no mapping.json');
  const data = JSON.parse(text) as Record<string, unknown> & {
    project: Record<string, unknown>;
  };
  const keep = ['containers', 'markings', 'layers', 'annotations', 'specializations'];
  const out: Record<string, unknown> = { ...data };
  // A restore is applied through the store, so the person who applies it signs the markings (stage #4196, decision 14).
  const unsigned = (items: { id: string }[]) =>
    items.map((item) => {
      const rest: Record<string, unknown> = { ...item };
      delete rest.created;
      delete rest.edited;
      return rest as { id: string };
    });
  for (const key of keep) out[key] = sortedById(unsigned(data[key] as { id: string }[]));
  out.project = { ...data.project, name: null, updatedAt: null };
  out.revision = null;
  out.arrivals = null;
  return out;
}

async function acceptAndApply(h: Awaited<ReturnType<typeof openLater>>, id: string) {
  const decided = await h.session.proposalActions.decide(
    id,
    { level: 'proposal', id: null },
    'accepted',
  );
  expect(decided.ok).toBe(true);
  return h.session.proposalActions.applyAccepted(id);
}

describe('restoreHistoryVersion: the proposal it writes', () => {
  it('writes proposals/restore-<hash>/ with its identity, the missing images and the package, and nothing else', async () => {
    const s = await seed();
    const h = await openLater(s);
    const before = new Set(h.root.files.keys());

    const result = await restoreHistoryVersion(h.session, s.repo, s.source, 'Bia Lima');

    const id = `restore-${s.source.hash.slice(0, 7)}`;
    expect(result).toEqual({ ok: true, proposalId: id });
    const proposal = await diskProposal(h.root, id);
    expect(proposal).toMatchObject({
      id,
      title: `Restore ${s.source.hash.slice(0, 7)} · Add the door`,
      origin: `git ${s.source.hash.slice(0, 7)}`,
      author: 'Bia Lima',
      status: 'open',
      revision: 0,
      createdAt: REVIEW_AT,
      description: `Restored from commit ${s.source.hash} (2026-11-01T10:00:00.000Z, Ana Souza).`,
    });
    expect(h.session.proposals.list.value.map((p) => p.id)).toEqual([id]);
    expect(h.session.proposals.notices.value).toEqual([]);
    // The images and the package wait in the proposal; the project itself is untouched.
    const written = (await h.storage.listProposalFiles(id)).sort();
    expect(written).toEqual(
      [
        `proposals/${id}/proposal.json`,
        `proposals/${id}/images/frente.jpg`,
        `proposals/${id}/images/new.png`,
        `proposals/${id}/specs/lib/lib.spec.json`,
      ].sort(),
    );
    expect(h.root.files.has('mapping.json')).toBe(true);
    expect([...h.root.files.keys()].sort()).toEqual([...before].sort());
    expect(await h.root.read('images/frente.jpg')).toBeNull();
    expect(await h.root.read('specs/lib/lib.spec.json')).toBeNull();
    expect(h.session.store.project.value?.revision).toBe(3);
  });

  it('restoring again takes the next free id; the author is null without an identity', async () => {
    const s = await seed();
    const h = await openLater(s);
    const first = await restoreHistoryVersion(h.session, s.repo, s.source, null);
    const second = await restoreHistoryVersion(h.session, s.repo, s.source, null);
    const third = await restoreHistoryVersion(h.session, s.repo, s.source, null);
    const base = `restore-${s.source.hash.slice(0, 7)}`;
    expect([first, second, third]).toEqual([
      { ok: true, proposalId: base },
      { ok: true, proposalId: `${base}-2` },
      { ok: true, proposalId: `${base}-3` },
    ]);
    expect((await diskProposal(h.root, base)).author).toBeNull();
  });

  it('accepting every change brings the commit back: its mapping.json, its images and its package, with revision + 1', async () => {
    const s = await seed();
    const h = await openLater(s);
    const restored = await restoreHistoryVersion(h.session, s.repo, s.source, 'Bia Lima');
    if (!restored.ok) throw new Error(restored.error);

    const applied = await acceptAndApply(h, restored.proposalId);

    expect(applied).toMatchObject({ ok: true });
    const disk = await h.root.read('mapping.json');
    const onDisk = JSON.parse(disk ?? '{}') as { revision: number };
    // The harness opens the project at revision 3.
    expect(onDisk.revision).toBe(4);
    expect(comparable(disk)).toEqual(comparable(serialize(s.base)));
    expect(await h.root.read('images/frente.jpg')).not.toBeNull();
    expect(await h.root.read('images/new.png')).not.toBeNull();
    expect(await h.root.read('images/lateral.jpg')).toBe('L');
    expect(await h.root.read('specs/lib/lib.spec.json')).toBe(
      specFiles(s.base).get('specs/lib/lib.spec.json'),
    );
    expect((await diskProposal(h.root, restored.proposalId)).status).toBe('applied');
  });

  it('a name that is taken now: the commit file comes back under a free name and the project cites it', async () => {
    const s = await seed();
    // `new.png` sits in the folder, cited by nothing (an orphan the person kept).
    const h = await openLater(s, { 'images/new.png': 'ORPHAN' });
    const restored = await restoreHistoryVersion(h.session, s.repo, s.source, null);
    if (!restored.ok) throw new Error(restored.error);
    const proposal = await diskProposal(h.root, restored.proposalId);
    const created = proposal.changes.find(
      (c) => c.entity === 'image' && c.entityId === 'I3',
    );
    expect(created?.to).toMatchObject({ file: 'images/new-2.png' });
    expect(await h.storage.listProposalFiles(restored.proposalId)).toContain(
      `proposals/${restored.proposalId}/images/new-2.png`,
    );

    expect(await acceptAndApply(h, restored.proposalId)).toMatchObject({ ok: true });
    expect(await h.root.read('images/new.png')).toBe('ORPHAN');
    expect(await h.root.read('images/new-2.png')).not.toBeNull();
    expect(
      h.session.store.project.value?.containers.find((c) => c.id === 'I3')?.file,
    ).toBe('images/new-2.png');
  });

  it('an image kept in Git LFS that this clone does not have: the container comes back with no file and the description lists it', async () => {
    const base = committed();
    const withLfs = addContainer(base, {
      id: 'I4',
      file: 'images/big.png',
      width: 500,
      height: 500,
    });
    const s = await seed({ base: withLfs, extra: { 'images/big.png': LFS_POINTER } });
    const h = await openLater(s);

    const restored = await restoreHistoryVersion(h.session, s.repo, s.source, null);
    if (!restored.ok) throw new Error(restored.error);

    const proposal: Proposal = await diskProposal(h.root, restored.proposalId);
    expect(proposal.description?.split('\n')).toEqual([
      `Restored from commit ${s.source.hash} (2026-11-01T10:00:00.000Z, Ana Souza).`,
      'The image images/big.png could not be read at that commit, so it was not restored.',
    ]);
    const created = proposal.changes.find(
      (c) => c.entity === 'image' && c.entityId === 'I4',
    );
    expect(created?.to).toMatchObject({ file: null });
    const files = await h.storage.listProposalFiles(restored.proposalId);
    expect(files.some((f) => f.endsWith('big.png'))).toBe(false);
  });
});

describe('restoreHistoryVersion: what it refuses', () => {
  it('nothing-to-restore: the commit equals the open project', async () => {
    const s = await seed();
    const h = await openHarness({
      project: { ...later(s.base) },
      files: { 'images/lateral.jpg': 'L' },
    });
    const result = await restoreHistoryVersion(h.session, s.repo, s.head, null);
    expect(result).toEqual({ ok: false, error: 'nothing-to-restore' });
    expect(await h.storage.listProposals()).toEqual([]);
  });

  it('read-only: a past version in the History view restores nothing', async () => {
    const s = await seed();
    const opened = await openHistorySession(
      { repo: s.repo, folderName: 'projeto' },
      { kind: 'snapshot', source: s.head },
    );
    if (!opened.ok) throw new Error(opened.reason);
    const result = await restoreHistoryVersion(opened.session, s.repo, s.source, null);
    expect(result).toEqual({ ok: false, error: 'read-only' });
    await opened.session.close();
  });

  it('reviewing: a proposal under review restores nothing and writes nothing', async () => {
    const s = await seed();
    const h = await openLater(s);
    h.session.store.setReviewing('review-1');
    const result = await restoreHistoryVersion(h.session, s.repo, s.source, null);
    expect(result).toEqual({ ok: false, error: 'reviewing' });
    expect(await h.storage.listProposals()).toEqual([]);
  });

  it('save-failed: what is pending could not be saved first, so nothing is created', async () => {
    const s = await seed();
    const h = await openLater(s);
    expect(h.session.actions.renameMarking('M2', 'Dirty').ok).toBe(true);
    vi.spyOn(h.storage, 'saveMapping').mockRejectedValue(new Error('quota'));
    const result = await restoreHistoryVersion(h.session, s.repo, s.source, null);
    expect(result).toEqual({ ok: false, error: 'save-failed' });
    expect(await h.storage.listProposals()).toEqual([]);
  });

  it('write-failed: a failing write leaves no folder behind', async () => {
    const s = await seed();
    const h = await openLater(s);
    vi.spyOn(h.storage, 'writeProposal').mockRejectedValue(new Error('quota'));
    const result = await restoreHistoryVersion(h.session, s.repo, s.source, null);
    expect(result).toEqual({ ok: false, error: 'write-failed' });
    expect(await h.storage.listProposals()).toEqual([]);
    expect(h.session.proposals.list.value).toEqual([]);
  });

  it('write-failed: a storage read that throws while preparing is an answer, not a rejection', async () => {
    const s = await seed();
    const h = await openLater(s);
    vi.spyOn(h.storage, 'listProposals').mockRejectedValue(new Error('gone'));
    await expect(
      restoreHistoryVersion(h.session, s.repo, s.source, null),
    ).resolves.toEqual({ ok: false, error: 'write-failed' });
  });

  it('unreadable: the commit project cannot be read', async () => {
    const s = await seed();
    const h = await openLater(s);
    const result = await restoreHistoryVersion(
      h.session,
      s.repo,
      { ...s.source, tree: null },
      null,
    );
    expect(result).toMatchObject({ ok: false, error: 'unreadable' });
  });
});
