import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addContainer,
  addLayer,
  buildProposal,
  createIconPack,
  imageCanvasRect,
  parseProposalText,
  rectsOverlap,
  proposalFilePath,
  serializeProposal,
  type Change,
  type Project,
  type Proposal,
  type ProjectContainer,
  type Rect,
} from '../../src/model';
import {
  ICONS_FORMAT,
  ICONS_FORMAT_VERSION,
  type IconSet,
} from '../../src/model/components/icons';
import { Refs } from '../../mcp/items';
import type { LoadedProject } from '../../mcp/projects';
import { ProposalLabels } from '../../mcp/proposalViews';
import { ToolError } from '../../mcp/errors';
import { Roots } from '../../mcp/paths';
import {
  listStored,
  newProposalReserve,
  newProposalReserveAt,
  placeHolder,
  reservedContainers,
  standInOwner,
  type ReservedCreation,
  reservedImages,
  reviseStored,
  updateStored,
  writeMergeProposal,
  writeNewProposal,
} from '../../mcp/proposalStore';
import type { ProjectLocation } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// The `revision` check of the proposal file (like the mapping.json one): whoever updates
// rereads the file right before writing and writes `revision + 1`.

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'mapping-store-'));
  const dir = join(root, 'p');
  mkdirSync(dir);
  const location: ProjectLocation = { name: 'p', dir, root, path: 'p' };
  const base = projectWithLayer({
    name: 'P',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
  });
  const after = addLayer(base, { id: 'L2', name: 'New', color: '#112233' });
  const proposal = buildProposal(base, after, {
    id: 'prop-1',
    title: 'Test',
    createdAt: NOW,
  });
  return { roots: new Roots([root]), dir, location, proposal };
}

const read = (dir: string, id: string): Proposal => {
  const parsed = parseProposalText(readFileSync(join(dir, proposalFilePath(id)), 'utf8'));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.proposal;
};

describe('writeNewProposal and listStored', () => {
  it('writes the folder, the images and the proposal.json; a repeated id is refused', async () => {
    const { roots, dir, location, proposal } = setup();
    const result = await writeNewProposal(
      roots,
      location,
      proposal,
      new Map([['images/a.webp', new Uint8Array([1, 2, 3])]]),
    );
    expect(result.written).toEqual(['proposals/prop-1/images/a.webp']);
    expect(readdirSync(join(dir, 'proposals', 'prop-1')).sort()).toEqual([
      'images',
      'proposal.json',
    ]);
    expect(read(dir, 'prop-1')).toEqual(proposal);
    await expect(
      writeNewProposal(roots, location, proposal, new Map()),
    ).rejects.toThrow();
    // The failure does not delete the proposal that already existed.
    expect(read(dir, 'prop-1').id).toBe('prop-1');

    const stored = await listStored(roots, location);
    expect(stored.proposals.map((s) => s.id)).toEqual(['prop-1']);
    expect(stored.broken).toEqual([]);
  });

  it('a folder whose id does not match the file one is listed as broken', async () => {
    const { roots, dir, location, proposal } = setup();
    mkdirSync(join(dir, 'proposals', 'outra'), { recursive: true });
    writeFileSync(
      join(dir, 'proposals', 'outra', 'proposal.json'),
      serializeProposal(proposal),
    );
    const stored = await listStored(roots, location);
    expect(stored.proposals).toEqual([]);
    expect(stored.broken).toEqual([
      { id: 'outra', error: expect.stringContaining("does not match the folder's") },
    ]);
  });
});

describe('updateStored', () => {
  it('writes with revision + 1 and does not write if nothing changed', async () => {
    const { roots, dir, location, proposal } = setup();
    await writeNewProposal(roots, location, proposal, new Map());
    const same = await updateStored(roots, location, 'prop-1', (p) => p);
    expect(same.revision).toBe(0);
    const updated = await updateStored(roots, location, 'prop-1', (p) => ({
      ...p,
      status: 'withdrawn',
    }));
    expect(updated).toMatchObject({ status: 'withdrawn', revision: 1 });
    expect(read(dir, 'prop-1')).toMatchObject({ status: 'withdrawn', revision: 1 });
  });

  it('if the app writes in between, rereads and tries again, without losing its decision', async () => {
    const { roots, dir, location, proposal } = setup();
    await writeNewProposal(roots, location, proposal, new Map());
    const change = proposal.changes[0]!;
    let attempts = 0;
    const updated = await updateStored(roots, location, 'prop-1', (p) => {
      attempts++;
      if (attempts === 1) {
        // The app writes a decision (revision 1) between the server read and the server write.
        const decided: Proposal = {
          ...p,
          revision: 1,
          decisions: { [change.id]: { state: 'accepted', at: NOW } },
        };
        writeFileSync(join(dir, proposalFilePath('prop-1')), serializeProposal(decided));
      }
      return { ...p, status: 'superseded' };
    });
    expect(attempts).toBe(2);
    expect(updated).toMatchObject({ status: 'superseded', revision: 2 });
    expect(read(dir, 'prop-1').decisions[change.id]).toMatchObject({ state: 'accepted' });
  });

  it('refuses with revision-conflict if the file keeps changing', async () => {
    const { roots, dir, location, proposal } = setup();
    await writeNewProposal(roots, location, proposal, new Map());
    let revision = 0;
    const result = updateStored(roots, location, 'prop-1', (p) => {
      revision++;
      writeFileSync(
        join(dir, proposalFilePath('prop-1')),
        serializeProposal({ ...p, revision }),
      );
      return { ...p, status: 'withdrawn' };
    });
    await expect(result).rejects.toMatchObject({ code: 'revision-conflict' });
    await expect(result).rejects.toBeInstanceOf(ToolError);
    // Nothing from the server was written over the external change.
    expect(read(dir, 'prop-1').status).toBe('open');
  });

  it('nonexistent proposal', async () => {
    const { roots, location } = setup();
    await expect(
      updateStored(roots, location, 'nao-existe', (p) => p),
    ).rejects.toMatchObject({ code: 'proposal-not-found' });
  });
});

// Proposal with four image creations: accepted, pending, rejected and applied.
function withImages(): Proposal {
  const base = projectWithLayer({
    name: 'P',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
  });
  let after = base;
  for (const [id, file] of [
    ['I1', 'images/accepted.webp'],
    ['I2', 'images/pending.webp'],
    ['I3', 'images/rejected.webp'],
    ['I4', 'images/applied.webp'],
  ] as const) {
    after = addContainer(after, { id, file, width: 100, height: 100 });
  }
  const proposal = buildProposal(base, after, {
    id: 'prop-img',
    title: 'Images',
    createdAt: NOW,
  });
  const changeOf = (id: string) => proposal.changes.find((c) => c.entityId === id)!.id;
  return {
    ...proposal,
    decisions: {
      [changeOf('I1')]: { state: 'accepted', at: NOW },
      [changeOf('I3')]: { state: 'rejected', at: NOW },
      [changeOf('I4')]: { state: 'accepted', at: NOW },
    },
    applied: { [changeOf('I4')]: { at: NOW } },
  };
}

// Names in `images/` that a proposal still reserves (phase 8.5, M5): what can still be
// applied. In a `superseded` one, only the accepted ones (PROPOSAL-FORMAT.md, "States").
describe('reservedImages', () => {
  it('open: pending and accepted not applied', () => {
    expect(reservedImages(withImages()).sort()).toEqual([
      'images/accepted.webp',
      'images/pending.webp',
    ]);
  });

  it('superseded: only the accepted ones not applied (the pending ones can no longer be applied)', () => {
    const superseded = { ...withImages(), status: 'superseded' as const };
    expect(reservedImages(superseded)).toEqual(['images/accepted.webp']);
    // The previous one of a `supersedes`, still open on disk, goes in by the state it will have.
    expect(reservedImages(withImages(), 'superseded')).toEqual(['images/accepted.webp']);
  });

  it('applied, withdrawn or rejected: nothing', () => {
    // `rejected` (stage #2085): the review finished with nothing applied, so nothing is reserved.
    for (const status of ['applied', 'withdrawn', 'rejected'] as const) {
      expect(reservedImages({ ...withImages(), status })).toEqual([]);
    }
  });
});

// Stage #2924, moved to the disk in stage #3283: what a held creation reserves is its whole stand-in
// and the ids of the containers the same proposal deletes (`deletes`); the batch carves the stand-in
// against the rectangles it reads from the project it starts from (`placeHolder`).
describe('reservedContainers names the containers the proposal deletes (#2924, #3283)', () => {
  const PAGE = 'pg';
  const box = (
    id: string,
    rect: Rect,
    extra: Partial<ProjectContainer> = {},
  ): ProjectContainer => ({
    id,
    name: null,
    file: null,
    width: rect.width,
    height: rect.height,
    placement: { x: rect.x, y: rect.y, scale: 1 },
    parentId: null,
    pageId: PAGE,
    markingColor: null,
    locked: false,
    source: null,
    background: '#FFFFFF',
    ...extra,
  });

  /** A proposal that deletes `deleted` and creates `created` (the diff of two projects). */
  function swap(
    deleted: readonly ProjectContainer[],
    created: readonly ProjectContainer[],
    id = 'swap',
  ): Proposal {
    const empty = projectWithLayer({
      name: 'P',
      now: NOW,
      firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
    });
    return buildProposal(
      { ...empty, containers: [...deleted] },
      { ...empty, containers: [...created] },
      { id, title: 'Swap', createdAt: NOW },
    );
  }

  const A: Rect = { x: 100, y: 100, width: 100, height: 100 };
  const stored = (proposal: Proposal) => ({ id: proposal.id, proposal, text: '' });
  const rectOf = (c: ProjectContainer) => imageCanvasRect(c, c.placement);
  const area = (r: Rect) => r.width * r.height;
  const changeOfDeleted = (p: Proposal, id: string) =>
    p.changes.find(
      (c) => c.entity === 'image' && c.kind === 'remove' && c.entityId === id,
    )!;

  /**
   * What the batch holds: each stand-in carved by the rectangles of `onDisk` that its `deletes`
   * name (the containers the base still has), as `withReserved` does.
   */
  const carved = (
    reserved: readonly ReservedCreation[],
    onDisk: readonly ProjectContainer[],
  ): ProjectContainer[] =>
    reserved.flatMap(({ standIn, deletes }) =>
      placeHolder(
        standIn,
        onDisk
          .filter((c) => deletes.includes(c.id))
          .map((c) => ({ pageId: c.pageId, rect: rectOf(c) })),
      ),
    );

  /** The proposal that deletes `deleted` and creates `created`, held against `deleted` as on disk. */
  const held = (
    deleted: readonly ProjectContainer[],
    created: readonly ProjectContainer[],
  ): ProjectContainer[] => carved(reservedContainers(swap(deleted, created)), deleted);

  it('a creation holds its whole stand-in and the ids the proposal deletes', () => {
    const big: Rect = { x: 50, y: 50, width: 200, height: 200 };
    const reserved = reservedContainers(swap([box('A', A)], [box('B', big)]));
    expect(reserved).toHaveLength(1);
    expect(reserved[0]!.deletes).toEqual(['A']);
    // Whole, not split, and plain: only its place matters.
    expect(reserved[0]!.standIn).toMatchObject({
      id: 'B',
      name: null,
      parentId: null,
      file: null,
      background: '#FFFFFF',
      pageId: PAGE,
    });
    expect(rectOf(reserved[0]!.standIn)).toEqual(big);
  });

  it('a creation entirely inside the deleted container holds nothing', () => {
    expect(
      held([box('A', A)], [box('B', { x: 110, y: 120, width: 50, height: 40 })]),
    ).toEqual([]);
    // The same place, and a deleted one that is scaled: its canvas rectangle is what counts.
    expect(held([box('A', A)], [box('B', A)])).toEqual([]);
    const scaled = box('A', { x: 0, y: 0, width: 50, height: 50 });
    expect(
      held(
        [{ ...scaled, placement: { x: 0, y: 0, scale: 2 } }],
        [box('B', { x: 10, y: 10, width: 60, height: 60 })],
      ),
    ).toEqual([]);
  });

  it('a larger creation holds only what is outside the deleted one, in disjoint pieces', () => {
    const big: Rect = { x: 50, y: 50, width: 200, height: 200 };
    const pieces = held([box('A', A)], [box('B', big)]);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.length).toBeLessThanOrEqual(4);
    const rects = pieces.map(rectOf);
    expect(rects.reduce((sum, r) => sum + area(r), 0)).toBe(area(big) - area(A));
    rects.forEach((r, i) => {
      expect(rectsOverlap(r, A)).toBe(false);
      rects.slice(i + 1).forEach((other) => expect(rectsOverlap(r, other)).toBe(false));
    });
    // Plain background containers on the creation's page; the first keeps the id, the others `~n`.
    expect(pieces.map((c) => c.id)).toEqual([
      'B',
      ...pieces.slice(1).map((_, i) => `B~${i + 2}`),
    ]);
    for (const c of pieces) {
      expect(c).toMatchObject({
        name: null,
        parentId: null,
        file: null,
        background: '#FFFFFF',
        pageId: PAGE,
      });
      expect(c.placement.scale).toBe(1);
    }
  });

  it('a partial overlap holds the rest of the creation', () => {
    const half: Rect = { x: 150, y: 150, width: 100, height: 100 };
    const pieces = held([box('A', A)], [box('B', half)]);
    expect(pieces.reduce((sum, c) => sum + area(rectOf(c)), 0)).toBe(7500);
    pieces.forEach((c) => expect(rectsOverlap(rectOf(c), A)).toBe(false));
  });

  it('a creation that only touches the deleted one, or is away from it, keeps its single stand-in', () => {
    const beside: Rect = { x: 200, y: 100, width: 100, height: 100 };
    const away: Rect = { x: 500, y: 500, width: 80, height: 60 };
    for (const rect of [beside, away]) {
      expect(held([box('A', A)], [box('B', rect)]).map((c) => [c.id, rectOf(c)])).toEqual(
        [['B', rect]],
      );
    }
  });

  it('a creation that sticks out of the deleted one by float noise holds no sliver', () => {
    // The rectangles overlap (more than EPSILON), but 1e-9 of width is not a place to hold.
    expect(held([box('A', A)], [box('B', { ...A, width: A.width + 1e-9 })])).toEqual([]);
  });

  it('a deleted container on another page, or gone from the base, carves nothing', () => {
    const proposal = swap([box('A', A)], [box('B', A)]);
    const reserved = reservedContainers(proposal);
    // On another page than the stand-in's: its space is not the stand-in's.
    const elsewhere = carved(reserved, [box('A', A, { pageId: 'other' })]);
    expect(elsewhere.map((c) => [c.id, rectOf(c)])).toEqual([['B', A]]);
    // No longer in the base (another proposal removed it): the creation holds its whole rectangle.
    expect(carved(reserved, []).map((c) => [c.id, rectOf(c)])).toEqual([['B', A]]);
    // On disk elsewhere than the proposal saw it: the current rectangle is what counts.
    const moved = box('A', { x: 400, y: 400, width: 100, height: 100 });
    expect(carved(reserved, [moved]).map((c) => [c.id, rectOf(c)])).toEqual([['B', A]]);
  });

  it('a delete already applied is not in deletes', () => {
    const proposal = swap([box('A', A)], [box('B', A)]);
    const del = changeOfDeleted(proposal, 'A');
    const applied = { ...proposal, applied: { [del.id]: { at: NOW } } };
    expect(reservedContainers(applied)[0]!.deletes).toEqual([]);
  });

  it('a delete counts whatever its decision (the container stays on disk until applied)', () => {
    const proposal = swap([box('A', A)], [box('B', A)]);
    const del = changeOfDeleted(proposal, 'A');
    for (const state of ['accepted', 'rejected'] as const) {
      const decided = { ...proposal, decisions: { [del.id]: { state, at: NOW } } };
      expect(reservedContainers(decided)[0]!.deletes).toEqual(['A']);
    }
  });

  it('the delete of another proposal is not in deletes', () => {
    const deleting = swap([box('A', A)], [], 'deleting');
    const creating = swap([], [box('B', A)], 'creating');
    const reserve = newProposalReserve([stored(deleting), stored(creating)], null);
    expect(reserve.reservedContainers.map((c) => [c.standIn.id, c.deletes])).toEqual([
      ['B', []],
    ]);
    // And the same proposal does name it.
    expect(
      newProposalReserve(
        [stored(swap([box('A', A)], [box('B', A)]))],
        null,
      ).reservedContainers.map((c) => [c.standIn.id, c.deletes]),
    ).toEqual([['B', ['A']]]);
  });

  it('a stand-in piece names its creation', () => {
    expect(standInOwner('B~3')).toBe('B');
    expect(standInOwner('B~12')).toBe('B');
    expect(standInOwner('B')).toBe('B');
    const uuid = '734d79b6-5799-496d-87b5-f91f0b214bb3';
    expect(standInOwner(`${uuid}~2`)).toBe(uuid);
    expect(standInOwner(uuid)).toBe(uuid);
    // A tilde that is not the piece suffix stays.
    expect(standInOwner('B~x')).toBe('B~x');
    expect(standInOwner('B~2~3')).toBe('B~2');
  });
});

// The reserve of a new proposal (stage #2523): what `propose_changes`, `plan_changes` and the
// batch-only preview keep free: the `images/` names and the canvas space of the proposals that
// can still be applied.
describe('newProposalReserve', () => {
  const stored = (proposal: Proposal) => ({ id: proposal.id, proposal, text: '' });
  const open = () => withImages();
  const ACCEPTED = 'images/accepted.webp';
  const PENDING = 'images/pending.webp';

  it('an open proposal reserves its pending and accepted files and creations', () => {
    const reserve = newProposalReserve([stored(open())], null);
    expect([...reserve.reservedImages].sort()).toEqual([ACCEPTED, PENDING]);
    expect(reserve.reservedContainers.map((c) => c.standIn.id).sort()).toEqual([
      'I1',
      'I2',
    ]);
  });

  it('with its id as `supersededId`, only the accepted ones stay reserved', () => {
    const reserve = newProposalReserve([stored(open())], 'prop-img');
    expect([...reserve.reservedImages]).toEqual([ACCEPTED]);
    expect(reserve.reservedContainers.map((c) => c.standIn.id)).toEqual(['I1']);
  });

  it('another id as `supersededId` changes nothing', () => {
    const reserve = newProposalReserve([stored(open())], 'other');
    expect([...reserve.reservedImages].sort()).toEqual([ACCEPTED, PENDING]);
    expect(reserve.reservedContainers).toHaveLength(2);
  });

  it('a withdrawn or applied proposal reserves nothing, even when it is the superseded one', () => {
    for (const status of ['withdrawn', 'applied'] as const) {
      const done = stored({ ...open(), status });
      for (const supersededId of [null, 'prop-img']) {
        const reserve = newProposalReserve([done], supersededId);
        expect(reserve.reservedImages.size).toBe(0);
        expect(reserve.reservedContainers).toEqual([]);
      }
    }
  });

  it('a superseded proposal on disk keeps only its accepted ones', () => {
    const reserve = newProposalReserve(
      [stored({ ...open(), status: 'superseded' as const })],
      null,
    );
    expect([...reserve.reservedImages]).toEqual([ACCEPTED]);
    expect(reserve.reservedContainers.map((c) => c.standIn.id)).toEqual(['I1']);
  });

  it('gathers every proposal and no stored proposal gives an empty reserve', () => {
    const other = withImages();
    const second = {
      ...other,
      id: 'prop-2',
      changes: other.changes.map((c) =>
        c.entity === 'image' && c.kind === 'create'
          ? {
              ...c,
              to: {
                ...(c.to as object),
                file: `${String((c.to as { file: string }).file)}`.replace(
                  'images/',
                  'images/b-',
                ),
              },
            }
          : c,
      ),
    };
    const reserve = newProposalReserve([stored(open()), stored(second)], 'prop-img');
    expect(reserve.reservedImages.has(ACCEPTED)).toBe(true);
    expect(reserve.reservedImages.has(PENDING)).toBe(false);
    expect(reserve.reservedImages.has('images/b-pending.webp')).toBe(true);
    expect(newProposalReserve([], null)).toEqual({
      reservedImages: new Set(),
      reservedContainers: [],
    });
  });

  it('newProposalReserveAt reads the stored proposals of the project (a broken one reserves nothing)', async () => {
    const { roots, dir, location } = setup();
    const proposal = open();
    await writeNewProposal(roots, location, proposal, new Map());
    mkdirSync(join(dir, 'proposals', 'broken'), { recursive: true });
    writeFileSync(join(dir, 'proposals', 'broken', 'proposal.json'), '{ not json');
    const reserve = await newProposalReserveAt(roots, location);
    expect([...reserve.reservedImages].sort()).toEqual([ACCEPTED, PENDING]);
    expect(reserve.reservedContainers.map((c) => c.standIn.id).sort()).toEqual([
      'I1',
      'I2',
    ]);
  });
});

describe('symbolic link in proposals/<id>/images and specs (stage #942, phase 2)', () => {
  it('reviseStored refuses the folder that points outside the roots and neither deletes nor writes in it', async () => {
    const { roots, dir, location, proposal } = setup();
    await writeNewProposal(roots, location, proposal, new Map());
    const outside = mkdtempSync(join(tmpdir(), 'mapping-out-'));
    writeFileSync(join(outside, 'segredo.txt'), 'do not delete');
    symlinkSync(outside, join(dir, 'proposals', 'prop-1', 'images'), 'dir');
    await expect(
      reviseStored(roots, location, 'prop-1', true, async (p) => ({
        proposal: p,
        images: new Map([['images/new.webp', new Uint8Array([1])]]),
        check: async () => {},
        result: null,
      })),
    ).rejects.toMatchObject({ code: 'outside-roots' });
    expect(readdirSync(outside)).toEqual(['segredo.txt']);
  });

  it('the same for specs', async () => {
    const { roots, dir, location, proposal } = setup();
    await writeNewProposal(roots, location, proposal, new Map());
    const outside = mkdtempSync(join(tmpdir(), 'mapping-out-'));
    writeFileSync(join(outside, 'segredo.txt'), 'do not delete');
    symlinkSync(outside, join(dir, 'proposals', 'prop-1', 'specs'), 'dir');
    await expect(
      reviseStored(roots, location, 'prop-1', true, async (p) => ({
        proposal: p,
        images: new Map(),
        check: async () => {},
        result: null,
      })),
    ).rejects.toMatchObject({ code: 'outside-roots' });
    expect(readdirSync(outside)).toEqual(['segredo.txt']);
  });
});

describe('tolerant listStored (stage #942, phase 2)', () => {
  it('a proposal.json that is too large goes to broken and the others carry on', async () => {
    const { roots, dir, location, proposal } = setup();
    await writeNewProposal(roots, location, proposal, new Map());
    mkdirSync(join(dir, 'proposals', 'grande'));
    const big = join(dir, 'proposals', 'grande', 'proposal.json');
    writeFileSync(big, '');
    truncateSync(big, 65 * 1024 * 1024);
    const listed = await listStored(roots, location);
    expect(listed.proposals.map((p) => p.id)).toEqual(['prop-1']);
    expect(listed.broken).toHaveLength(1);
    expect(listed.broken[0]).toMatchObject({ id: 'grande' });
    expect(listed.broken[0]!.error).toContain('file-too-large');
  });
});

describe('writeMergeProposal with theirs files (stage #3231, MR3)', () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  const files = {
    images: new Map([['images/theirs-I1.png', bytes(1, 2, 3)]]),
    packages: new Map([
      ['specs/lib/lib.spec.json', bytes(123, 125)],
      ['specs/lib/components/a.json', bytes(91, 93)],
    ]),
    iconPacks: new Map([['icons/brand.json', bytes(123, 125)]]),
  };

  it('writes the images and the package files under the new folder, proposal.json last', async () => {
    const { dir, proposal } = setup();
    const id = await writeMergeProposal(
      dir,
      () => 'merge-1',
      (proposalId) => ({ ...proposal, id: proposalId }),
      files,
    );
    const folder = join(dir, 'proposals', id);
    expect(readFileSync(join(folder, 'images', 'theirs-I1.png'))).toEqual(
      Buffer.from([1, 2, 3]),
    );
    expect(readFileSync(join(folder, 'specs', 'lib', 'components', 'a.json'))).toEqual(
      Buffer.from([91, 93]),
    );
    expect(read(dir, id).id).toBe('merge-1');
    expect(readFileSync(join(folder, 'icons', 'brand.json'))).toEqual(
      Buffer.from([123, 125]),
    );
    expect(readdirSync(folder).sort()).toEqual([
      'icons',
      'images',
      'proposal.json',
      'specs',
    ]);
  });

  it('a failure while writing a file removes the new folder whole, with proposals/ if it was the only one', async () => {
    const { dir, proposal } = setup();
    // A file path that leaves the folder is refused after the first file was already written.
    const bad = {
      images: files.images,
      packages: new Map([['specs/../escape.json', bytes(1)]]),
      iconPacks: new Map<string, Uint8Array>(),
    };
    await expect(
      writeMergeProposal(
        dir,
        () => 'merge-1',
        (proposalId) => ({ ...proposal, id: proposalId }),
        bad,
      ),
    ).rejects.toThrow(/invalid path/);
    expect(existsSync(join(dir, 'proposals'))).toBe(false);
  });

  it('a failing build removes the folder with the copies in it', async () => {
    const { dir } = setup();
    await expect(
      writeMergeProposal(
        dir,
        () => 'merge-1',
        () => {
          throw new Error('build failed');
        },
        files,
      ),
    ).rejects.toThrow('build failed');
    expect(existsSync(join(dir, 'proposals'))).toBe(false);
  });

  it('an image outside images/ is refused and leaves nothing behind', async () => {
    const { dir, proposal } = setup();
    await expect(
      writeMergeProposal(
        dir,
        () => 'merge-1',
        (proposalId) => ({ ...proposal, id: proposalId }),
        {
          images: new Map([['elsewhere/x.png', bytes(1)]]),
          packages: new Map(),
          iconPacks: new Map(),
        },
      ),
    ).rejects.toThrow(/invalid path/);
    expect(existsSync(join(dir, 'proposals'))).toBe(false);
  });

  it('a taken folder is never reused: another id is drawn, and its files stay untouched', async () => {
    const { dir, proposal } = setup();
    const build = (proposalId: string) => ({ ...proposal, id: proposalId });
    mkdirSync(join(dir, 'proposals', 'merge-1', 'images'), { recursive: true });
    writeFileSync(join(dir, 'proposals', 'merge-1', 'images', 'theirs-I1.png'), 'mine');
    const ids = ['merge-1', 'merge-2'];
    const id = await writeMergeProposal(dir, () => ids.shift()!, build, files);
    expect(id).toBe('merge-2');
    expect(
      readFileSync(join(dir, 'proposals', 'merge-1', 'images', 'theirs-I1.png'), 'utf8'),
    ).toBe('mine');
  });
});

describe('icon pack files of a proposal (stage #4147, TS5)', () => {
  const pack = {
    format: ICONS_FORMAT,
    formatVersion: ICONS_FORMAT_VERSION,
    viewBox: [24, 24],
    icons: { a: { paths: [{ d: 'M0 0h24v24H0z' }] } },
  } as unknown as IconSet;
  const packBytes = new Uint8Array(Buffer.from(JSON.stringify(pack)));

  /** The proposal that creates the pack `brand`, and the same one with that change withdrawn. */
  function packSetup() {
    const base = setup();
    const baseProject = projectWithLayer({
      name: 'P',
      now: NOW,
      firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
    });
    const withPack = createIconPack(baseProject, {
      id: 'brand',
      name: 'Brand',
      icons: pack,
    });
    const proposal = buildProposal(baseProject, withPack, {
      id: 'prop-1',
      title: 'Pack',
      createdAt: NOW,
    });
    const without: Proposal = {
      ...proposal,
      changes: proposal.changes.filter((c) => c.entity !== 'iconPack'),
    };
    return { ...base, proposal, without };
  }

  const revise = ({ roots, location }: ReturnType<typeof packSetup>, next: Proposal) =>
    reviseStored(roots, location, 'prop-1', true, async () => ({
      proposal: next,
      images: new Map(),
      check: async () => {},
      result: null,
    }));

  it('writes the pack file at proposals/<id>/icons/<id>.json, before the proposal.json', async () => {
    const { roots, dir, location, proposal } = packSetup();
    expect(proposal.formatVersion).toBe(18);
    const result = await writeNewProposal(
      roots,
      location,
      proposal,
      new Map(),
      new Map(),
      new Map([['icons/brand.json', packBytes]]),
    );
    expect(result.writtenIconPack).toEqual(['proposals/prop-1/icons/brand.json']);
    expect(readFileSync(join(dir, 'proposals', 'prop-1', 'icons', 'brand.json'))).toEqual(
      Buffer.from(packBytes),
    );
    expect(readdirSync(join(dir, 'proposals', 'prop-1')).sort()).toEqual([
      'icons',
      'proposal.json',
    ]);
  });

  it('refuses a path that is not icons/<id>.json with a valid id, and leaves nothing behind', async () => {
    const { roots, dir, location, proposal } = packSetup();
    for (const bad of [
      'icons/Brand.json',
      'icons/../escape.json',
      'icons/a/b.json',
      'icons/brand.png',
      'images/brand.json',
      'specs/lib/brand.json',
      '../icons/brand.json',
      'icons/brand\\x.json',
      'icons/.json',
    ]) {
      await expect(
        writeNewProposal(
          roots,
          location,
          proposal,
          new Map(),
          new Map(),
          new Map([[bad, packBytes]]),
        ),
      ).rejects.toThrow(/invalid path/);
      expect(existsSync(join(dir, 'proposals', 'prop-1'))).toBe(false);
    }
  });

  it('a revision that still cites the pack keeps its file; one that drops the change removes it', async () => {
    const ctx = packSetup();
    await writeNewProposal(
      ctx.roots,
      ctx.location,
      ctx.proposal,
      new Map(),
      new Map(),
      new Map([['icons/brand.json', packBytes]]),
    );
    const file = join(ctx.dir, 'proposals', 'prop-1', 'icons', 'brand.json');
    await revise(ctx, ctx.proposal);
    expect(existsSync(file)).toBe(true);
    await revise(ctx, ctx.without);
    expect(existsSync(file)).toBe(false);
  });

  it('names the style and the icon pack in the text of a change: the proposed name, else the current one', () => {
    const refsOf = (project: Project) =>
      new Refs({ project, location: { name: 'p' } } as unknown as LoadedProject);
    const current = createIconPack(
      projectWithLayer({
        name: 'P',
        now: NOW,
        firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
      }),
      { id: 'old', name: 'Old pack', icons: pack },
    );
    const proposed = createIconPack(current, { id: 'brand', name: 'Brand', icons: pack });
    const labels = ProposalLabels.ofRefs(refsOf(proposed), refsOf(current));
    const target = (entity: 'style' | 'iconPack', entityId: string) =>
      labels.target({ entity, entityId } as Change);
    expect(target('iconPack', 'brand')).toBe('icon pack "Brand"');
    expect(target('iconPack', 'old')).toBe('icon pack "Old pack"');
    expect(target('iconPack', 'nope')).toBe('icon pack "nope"');
    expect(target('style', 'S9')).toBe('style "S9"');
  });

  it('reviseStored refuses an icons folder that points outside the roots', async () => {
    const ctx = packSetup();
    await writeNewProposal(ctx.roots, ctx.location, ctx.without, new Map());
    const outside = mkdtempSync(join(tmpdir(), 'mapping-out-'));
    writeFileSync(join(outside, 'segredo.txt'), 'do not delete');
    symlinkSync(outside, join(ctx.dir, 'proposals', 'prop-1', 'icons'), 'dir');
    await expect(revise(ctx, ctx.without)).rejects.toMatchObject({
      code: 'outside-roots',
    });
    expect(readdirSync(outside)).toEqual(['segredo.txt']);
  });
});
