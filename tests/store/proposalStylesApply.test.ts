import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyStyle,
  buildRestoreProposal,
  createIconPack,
  deserialize,
  proposalIconPackPath,
  serializeIconPack,
  type Change,
  type Project,
  type Proposal,
  type RestoreInput,
} from '../../src/model';
import {
  ICONS_FORMAT,
  ICONS_FORMAT_VERSION,
  type IconSet,
} from '../../src/model/components/icons';
import { createFolderStorage } from '../../src/storage/folder';
import { clearReportedErrors } from '../../src/utils/report';
import { propose } from '../model/proposalFixtures';
import { addChip, addStyle, chipProject } from '../model/styleFixtures';
import { openHarness, type Harness } from './proposalHarness';

// Phase TS5 (stage #4147): a proposal that creates a style, applies it to an annotation and adds an icon pack. The
// pack file waits in `proposals/<id>/icons/<pack>.json` and, once the change is applied, the project has it at
// `icons/<id>.json` (written by the session from the pack in memory), with one undo entry.

beforeEach(() => localStorage.clear());
afterEach(() => clearReportedErrors());

const FROM = proposalIconPackPath('P1', 'icons/brand.json');
const TO = 'icons/brand.json';

const square = { paths: [{ d: 'M0 0h24v24H0z' }] };

function iconSet(names: readonly string[]): IconSet {
  return {
    format: ICONS_FORMAT,
    formatVersion: ICONS_FORMAT_VERSION,
    viewBox: [24, 24],
    icons: Object.fromEntries(names.map((n) => [n, square])),
  } as unknown as IconSet;
}

const SET = iconSet(['a', 'b']);

/** The base: a chip annotation `A1` with no style, no pack. */
function base(): Project {
  return addChip(chipProject(), 'A1');
}

/** The proposal: a style `S1`, `A1` using it and the pack `brand`; `edit` changes the pack's creation. */
function proposalOver(
  from: Project,
  edit?: (pack: Record<string, unknown>) => Record<string, unknown>,
): Proposal {
  let after = addStyle(from, 'S1', { tint: '#123456' }, 'Fresh');
  after = applyStyle(after, 'A1', 'S1', { newId: () => 'ROW1' });
  after = createIconPack(after, { id: 'brand', name: 'Brand', icons: SET });
  const proposal = propose(from, after, { id: 'P1' });
  if (!edit) return proposal;
  return {
    ...proposal,
    changes: proposal.changes.map((c): Change => {
      if (c.entity !== 'iconPack' || c.kind !== 'create') return c;
      return { ...c, to: edit(c.to as Record<string, unknown>) as Change['to'] };
    }),
  };
}

async function open(
  edit?: (pack: Record<string, unknown>) => Record<string, unknown>,
  file: string | null = serializeIconPack(SET),
): Promise<{ h: Harness; proposal: Proposal }> {
  const from = base();
  const proposal = proposalOver(from, edit);
  const h = await openHarness({
    project: from,
    proposals: [proposal],
    files: file === null ? {} : { [FROM]: file },
  });
  return { h, proposal };
}

async function projectOnDisk(h: Harness): Promise<Project> {
  await h.session.flush();
  const parsed = deserialize((await h.root.read('mapping.json')) ?? '');
  if (!parsed.ok) throw new Error('invalid mapping.json');
  return parsed.project;
}

async function acceptAndApply(h: Harness) {
  h.review.open('P1');
  await h.review.decide({ level: 'proposal', id: null }, 'accepted');
  return h.review.apply();
}

const settle = async (h: Harness) => {
  await h.session.proposals.settled();
  await h.session.flush();
};

describe('apply a proposal with a style, an annotation style and an icon pack', () => {
  it('the project gets the style, the pack and the annotation style, and the pack file is at icons/<id>.json', async () => {
    const { h } = await open();
    expect(await h.root.read(FROM)).not.toBeNull();
    expect(await acceptAndApply(h)).toMatchObject({ ok: true });

    const project = h.session.store.project.value;
    expect(project?.styles?.map((s) => s.id)).toEqual(['S1']);
    expect(project?.iconPacks?.map((x) => x.id)).toEqual(['brand']);
    expect(project?.annotations.find((a) => a.id === 'A1')?.style).toBe('S1');

    const disk = await projectOnDisk(h);
    expect(disk.iconPacks?.[0]?.file).toBe(TO);
    expect(JSON.parse((await h.root.read(TO)) ?? 'null')).toEqual(SET);
    // Moved, not copied: the proposal folder no longer holds the file.
    expect(await h.root.read(FROM)).toBeNull();
  });

  it('is one undo entry; undo brings the file back to the proposal and removes it from icons/, redo does the opposite', async () => {
    const { h } = await open();
    const before = h.session.store.project.value;
    expect(await acceptAndApply(h)).toMatchObject({ ok: true });
    await settle(h);
    expect(await h.root.read(TO)).not.toBeNull();

    h.session.store.undo();
    await settle(h);
    expect(h.session.store.project.value?.iconPacks).toBeUndefined();
    expect(h.session.store.project.value?.styles).toBeUndefined();
    expect(h.session.store.project.value?.annotations).toEqual(before?.annotations);
    expect(await h.root.read(TO)).toBeNull();
    expect(JSON.parse((await h.root.read(FROM)) ?? 'null')).toEqual(SET);
    // A single undo took everything back: nothing else to undo.
    expect(h.session.store.canUndo.value).toBe(false);

    h.session.store.redo();
    await settle(h);
    expect(h.session.store.project.value?.iconPacks?.map((x) => x.id)).toEqual(['brand']);
    expect(JSON.parse((await h.root.read(TO)) ?? 'null')).toEqual(SET);
    expect(await h.root.read(FROM)).toBeNull();
  });

  it('a pack created without content takes it from the file waiting in the proposal', async () => {
    const { h } = await open((pack) => ({ ...pack, icons: null }));
    expect(await acceptAndApply(h)).toMatchObject({ ok: true });
    await settle(h);
    expect(h.session.store.project.value?.iconPacks?.[0]?.icons).toEqual(SET);
    expect(JSON.parse((await h.root.read(TO)) ?? 'null')).toEqual(SET);
  });

  it('a pack created without content whose waiting file is invalid applies empty and keeps the file (the only copy)', async () => {
    const { h } = await open((pack) => ({ ...pack, icons: null }), '{ not json');
    expect(await acceptAndApply(h)).toMatchObject({ ok: true });
    await settle(h);
    expect(h.session.store.project.value?.iconPacks?.[0]?.icons ?? null).toBeNull();
    expect(await h.root.read(FROM)).toBe('{ not json');
  });

  it('a pack with its content in the change applies even if the file is gone from the proposal folder', async () => {
    const { h } = await open(undefined, null);
    expect(await acceptAndApply(h)).toMatchObject({ ok: true });
    await settle(h);
    expect(JSON.parse((await h.root.read(TO)) ?? 'null')).toEqual(SET);
  });

  it('is idempotent with a file already at icons/<id>.json: the pack of the project wins and the file is rewritten whole', async () => {
    const { h } = await open();
    await createFolderStorage(h.root).writeIconPack(TO, '{"stale":true}');
    expect(await acceptAndApply(h)).toMatchObject({ ok: true });
    await settle(h);
    expect(JSON.parse((await h.root.read(TO)) ?? 'null')).toEqual(SET);
  });

  it('rejecting the pack change leaves nothing in icons/, and removing the proposal removes the waiting file', async () => {
    const { h, proposal } = await open();
    const pack = proposal.changes.find(
      (c) => c.entity === 'iconPack' && c.kind === 'create',
    );
    expect(pack).toBeDefined();
    h.review.open('P1');
    await h.review.decide({ level: 'proposal', id: null }, 'accepted');
    await h.review.decide({ level: 'change', id: pack?.id ?? null }, 'rejected');
    expect(await h.review.apply()).toMatchObject({ ok: true });
    await settle(h);

    expect(h.session.store.project.value?.iconPacks).toBeUndefined();
    expect(await h.root.read(TO)).toBeNull();
    // The file still waits (nothing consumed it) until the proposal goes.
    expect(await h.root.read(FROM)).not.toBeNull();
    expect(await h.session.proposals.remove('P1')).toMatchObject({ ok: true });
    expect(await h.root.read(FROM)).toBeNull();
    expect(await h.root.read(TO)).toBeNull();
  });

  it('the export carries the pack file while the change has not been applied, and not afterwards', async () => {
    const { h } = await open();
    const exported = async () =>
      [...(await h.session.collectFiles()).proposalImages.keys()].filter((path) =>
        path.startsWith('proposals/P1/icons/'),
      );
    expect(await exported()).toEqual([FROM]);
    expect(await acceptAndApply(h)).toMatchObject({ ok: true });
    expect(await exported()).toEqual([]);
  });

  it('create() accepts the pack file of its own proposal and refuses one of another proposal', async () => {
    const h = await openHarness({ project: base() });
    const proposal = proposalOver(base());
    const other = proposalIconPackPath('P2', 'icons/brand.json');
    expect(
      await h.session.proposals.create(proposal, new Map([[other, new Blob(['{}'])]])),
    ).toEqual({ ok: false, error: 'invalid-path' });
    expect(
      await h.session.proposals.create(
        proposal,
        new Map([[FROM, new Blob([serializeIconPack(SET)])]]),
      ),
    ).toMatchObject({ ok: true });
    expect(await h.root.read(FROM)).toBe(serializeIconPack(SET));
  });
});

describe('the restore proposal and the pack files of created packs', () => {
  const input = (current: Project, snapshot: Project): RestoreInput => ({
    current,
    snapshot,
    commit: {
      hash: 'abcdef0123456789abcdef0123456789abcdef01',
      subject: 'Add the brand pack',
      author: null,
      date: '2026-10-09T12:00:00.000Z',
    },
    taken: new Set(),
    unreadable: new Set(),
    specFiles: [],
    id: 'restore-abcdef0',
    author: null,
    now: '2026-10-09T12:00:00.000Z',
    title: 'Restore',
    describe: () => 'Restored',
  });

  it('copies icons/<id>.json from the commit to proposals/<id>/icons/ for a pack the project lacks', () => {
    const current = base();
    const snapshot = createIconPack(base(), { id: 'brand', name: 'Brand', icons: SET });
    const build = buildRestoreProposal(input(current, snapshot));
    if (build.kind !== 'proposal') throw new Error('expected a proposal');
    expect(build.copies).toEqual([
      { from: 'icons/brand.json', to: 'proposals/restore-abcdef0/icons/brand.json' },
    ]);
  });

  it('copies nothing for a pack the project already has, or one the commit could not read', () => {
    const withPack = createIconPack(base(), { id: 'brand', name: 'Brand', icons: SET });
    const renamed = {
      ...withPack,
      iconPacks: [{ ...withPack.iconPacks![0]!, name: 'B2' }],
    };
    const same = buildRestoreProposal(input(renamed, withPack));
    expect(same.kind === 'proposal' ? same.copies : null).toEqual([]);
    const empty = {
      ...withPack,
      iconPacks: [{ ...withPack.iconPacks![0]!, icons: null }],
    };
    const unread = buildRestoreProposal(input(base(), empty));
    expect(unread.kind === 'proposal' ? unread.copies : null).toEqual([]);
  });
});
