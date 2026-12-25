import { randomBytes } from 'node:crypto';
import {
  link,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  PROPOSALS_DIR,
  PROPOSAL_FILE,
  PROPOSAL_ID_RE,
  parseProposalText,
  proposalDir,
  proposalFilePath,
  proposalImagePath,
  EPSILON,
  changeImageFile,
  imageCanvasRect,
  createdIconPackFile,
  isProposalIconPackFile,
  packageDirOf,
  proposalIconPackPath,
  rectsOverlap,
  serializeProposal,
  type Change,
  type Proposal,
  type ProposalStatus,
  type ProjectContainer,
  type Rect,
} from '../src/model';
import { ToolError } from './errors';
import { Roots, hasParentSegment, resolveProjectFile, writeFileAtomic } from './paths';
import type { ProjectLocation } from './projects';
import { compareByCreated, failureReason, warnStderr } from './shared';

// Proposals on disk (stage 4.2): `proposals/<id>/proposal.json` and `proposals/<id>/images/…`.
// The server only writes here; the `mapping.json` belongs to the app's session. The proposal file has
// its own `revision`, with the same check as the `mapping.json`: whoever writes checks what
// is on disk immediately before and writes `revision + 1`.

/** A `proposal.json` larger than this is refused, so memory is not exhausted. */
const MAX_PROPOSAL_BYTES = 64 * 1024 * 1024;
/** Attempts of an update when the file changes between the read and the write. */
const MAX_ATTEMPTS = 3;

export interface StoredProposal {
  /** Folder name (equal to `proposal.id`). */
  readonly id: string;
  readonly proposal: Proposal;
  /** Text of the file as it was on disk. */
  readonly text: string;
  /** Warnings from the read (e.g. `inherit` of an old proposal, ignored). */
  readonly warnings?: readonly string[];
}

export interface BrokenProposal {
  readonly id: string;
  readonly error: string;
}

export interface StoredProposals {
  readonly proposals: readonly StoredProposal[];
  readonly broken: readonly BrokenProposal[];
}

async function readProposalText(
  roots: Roots,
  location: ProjectLocation,
  id: string,
): Promise<{ real: string; text: string } | null> {
  const real = await resolveProjectFile(roots, location.dir, proposalFilePath(id));
  if (real === null) return null;
  if ((await stat(real)).size > MAX_PROPOSAL_BYTES) {
    throw new ToolError('file-too-large', `proposal.json too large: ${id}`);
  }
  return { real, text: await readFile(real, 'utf8') };
}

/** The read error of an item, with the code, for the `broken` list. */
function readFailure(error: unknown): string {
  if (error instanceof ToolError) return `${error.code}: ${error.message}`;
  const code = errnoCode(error);
  return code ?? (error instanceof Error ? error.message : String(error));
}

function parseStored(id: string, text: string): StoredProposal | BrokenProposal {
  const parsed = parseProposalText(text);
  if (!parsed.ok) {
    const shown = parsed.errors.slice(0, 5).join('; ');
    const more = parsed.errors.length - 5;
    return { id, error: more > 0 ? `${shown}; …(+${more} error(s))` : shown };
  }
  if (parsed.proposal.id !== id) {
    return {
      id,
      error: `the file's id ("${parsed.proposal.id}") does not match the folder's ("${id}")`,
    };
  }
  return {
    id,
    proposal: parsed.proposal,
    text,
    ...(parsed.warnings.length > 0 ? { warnings: parsed.warnings } : {}),
  };
}

/** All proposals in the project folder, in creation order; the unreadable ones come in `broken`. */
export async function listStored(
  roots: Roots,
  location: ProjectLocation,
): Promise<StoredProposals> {
  let names: string[];
  try {
    const entries = await readdir(join(location.dir, PROPOSALS_DIR), {
      withFileTypes: true,
    });
    // `isDirectory()` is false for symbolic links: they are never followed.
    names = entries
      .filter((entry) => entry.isDirectory() && PROPOSAL_ID_RE.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return { proposals: [], broken: [] };
  }
  const proposals: StoredProposal[] = [];
  const broken: BrokenProposal[] = [];
  for (const id of names) {
    let read;
    try {
      read = await readProposalText(roots, location, id);
    } catch (error) {
      broken.push({ id, error: readFailure(error) });
      continue;
    }
    if (read === null) {
      broken.push({ id, error: `no ${PROPOSAL_FILE}` });
      continue;
    }
    const stored = parseStored(id, read.text);
    if ('proposal' in stored) proposals.push(stored);
    else broken.push(stored);
  }
  proposals.sort((a, b) =>
    compareByCreated(
      { createdAt: a.proposal.createdAt, id: a.id },
      { createdAt: b.proposal.createdAt, id: b.id },
    ),
  );
  return { proposals, broken };
}

/**
 * Files in `images/` that the proposal still reserves: those of the image changes (creating or
 * replacing the file, `changeImageFile`) that can still be applied. On an `open` one, those not
 * applied and not rejected; on a `superseded` one, only those accepted and not applied (the pending ones
 * can no longer be decided or applied: PROPOSAL-FORMAT.md, "States"); on the others,
 * none. `status` is the state to consider: `propose` passes `superseded` for the previous one of
 * a `supersedes`, which is still open on disk but stops being so in this call.
 */
export function reservedImages(p: Proposal, status: ProposalStatus = p.status): string[] {
  if (status !== 'open' && status !== 'superseded') return [];
  const files: string[] = [];
  for (const c of p.changes) {
    if (Object.hasOwn(p.applied, c.id)) continue;
    const state = p.decisions[c.id]?.state;
    if (status === 'open' ? state === 'rejected' : state !== 'accepted') continue;
    const file = changeImageFile(c);
    if (file !== null) files.push(file);
  }
  return files;
}

/**
 * What an open proposal reserves of one creation: the plain stand-in of the container it creates
 * (whole, not split), and the ids of the containers the **same proposal** deletes and has not
 * applied (`deletes`). The pieces are not computed here: the batch carves the stand-in against the
 * project it starts from (`withReserved`), so a deleted container that moved on disk carves its
 * current spot, and one that is gone carves nothing (stage #3283, decision 6).
 */
export interface ReservedCreation {
  readonly standIn: ProjectContainer;
  readonly deletes: readonly string[];
}

/**
 * The containers that the proposal still reserves in the canvas: those its `image` creations bring
 * that can still be applied (the same rule as `reservedImages`). A new proposal counts them as
 * occupied space, so that its own containers do not land on the same place (they would block the
 * apply of the second). They are drawn as plain background containers: only the place matters.
 * What a creation holds leaves out the containers that **the same proposal** deletes and has not
 * applied (`deletes`): the old container stays on disk, and in the batch's project, until the
 * proposal is applied, so its own space is already taken by it (stage #2924).
 */
export function reservedContainers(
  p: Proposal,
  status: ProposalStatus = p.status,
): ReservedCreation[] {
  if (status !== 'open' && status !== 'superseded') return [];
  const deletes = deletedIds(p);
  return p.changes.flatMap((c) => {
    if (c.entity !== 'image' || c.kind !== 'create' || !stillApplicable(p, c, status)) {
      return [];
    }
    const standIn = plainStandIn(c.to);
    return standIn === null ? [] : [{ standIn, deletes }];
  });
}

/**
 * The ids of the containers that the proposal deletes and has not applied, whatever their decision
 * (a rejected or pending delete leaves the container on disk, so its space stays taken by the
 * container itself).
 */
function deletedIds(p: Proposal): string[] {
  return p.changes.flatMap((c) =>
    c.entity === 'image' && c.kind === 'remove' && !Object.hasOwn(p.applied, c.id)
      ? [c.entityId]
      : [],
  );
}

/** What a new proposal keeps free: the `images/` names and the canvas space of the others. */
export interface ProposalReserve {
  readonly reservedImages: Set<string>;
  readonly reservedContainers: ReservedCreation[];
}

/**
 * The reserve of a new proposal: the files in `images/` and the containers that the stored
 * proposals can still apply (`reservedImages` and `reservedContainers` of each one). The open
 * proposal whose id is `supersededId` counts as `superseded`, the state it will have: its accepted
 * ones stay reserved and the pending ones are released. A proposal of another status does not change.
 * `propose_changes` uses it with the previous one of `supersedes`; `plan_changes` and the batch-only
 * preview use it without one (`newProposalReserveAt`).
 */
export function newProposalReserve(
  stored: readonly StoredProposal[],
  supersededId: string | null,
): ProposalReserve {
  const reservedImagesSet = new Set<string>();
  const reservedSpace: ReservedCreation[] = [];
  for (const item of stored) {
    const becomesSuperseded = item.id === supersededId && item.proposal.status === 'open';
    const status = becomesSuperseded ? 'superseded' : item.proposal.status;
    for (const file of reservedImages(item.proposal, status)) reservedImagesSet.add(file);
    reservedSpace.push(...reservedContainers(item.proposal, status));
  }
  return { reservedImages: reservedImagesSet, reservedContainers: reservedSpace };
}

/**
 * The reserve of a batch that is not (yet) a proposal: that of a `propose_changes` without
 * `supersedes`, from the proposals stored in the project. One that cannot be read (`broken`) reserves nothing.
 */
export async function newProposalReserveAt(
  roots: Roots,
  location: ProjectLocation,
): Promise<ProposalReserve> {
  const { proposals } = await listStored(roots, location);
  return newProposalReserve(proposals, null);
}

/** Can the change still be applied, for a proposal in `status` (the rule of `reservedImages`)? */
function stillApplicable(p: Proposal, c: Change, status: ProposalStatus): boolean {
  if (Object.hasOwn(p.applied, c.id)) return false;
  const state = p.decisions[c.id]?.state;
  return status === 'open' ? state !== 'rejected' : state === 'accepted';
}

/**
 * The created container as a plain background container (only its place matters), whole. Without a
 * `placement` there is no place to hold. It is no mirror: it holds canvas space only, and the delete
 * count must not take it for one.
 */
function plainStandIn(to: unknown): ProjectContainer | null {
  const c = to as Partial<ProjectContainer> | null;
  if (c?.placement === undefined) return null;
  const plain: ProjectContainer = { ...(c as ProjectContainer) };
  Reflect.deleteProperty(plain, 'mirrorOf');
  return {
    ...plain,
    pageId: c.pageId ?? '',
    name: null,
    parentId: null,
    markingColor: null,
    locked: false,
    source: null,
    file: null,
    background: '#FFFFFF',
  };
}

/** The canvas space of a container that the proposal deletes, read from the project it starts from. */
export interface DeletedSpace {
  readonly pageId: string;
  readonly rect: Rect;
}

/**
 * The stand-in as plain background containers: one, as it is, when it does not overlap what the
 * proposal deletes on its page (`cuts`, the rectangles read from the project the batch starts
 * from), otherwise one per piece of what is left (none when the deleted ones cover it all). The
 * first piece keeps the creation's id and the others get `<id>~<n>`, from 2 (`standInOwner` gives
 * the creation's id back).
 */
export function placeHolder(
  standIn: ProjectContainer,
  cuts: readonly DeletedSpace[],
): ProjectContainer[] {
  const rect = imageCanvasRect(standIn, standIn.placement);
  const here = cuts.filter(
    (d) => d.pageId === standIn.pageId && rectsOverlap(rect, d.rect),
  );
  if (here.length === 0) return [standIn];
  return here
    .reduce<Rect[]>(
      (pieces, cut) => pieces.flatMap((r) => subtractRect(r, cut.rect)),
      [rect],
    )
    .map((piece, index) => ({
      ...standIn,
      id: index === 0 ? standIn.id : `${standIn.id}~${index + 1}`,
      width: piece.width,
      height: piece.height,
      placement: { x: piece.x, y: piece.y, scale: 1 },
    }));
}

/**
 * The id of the creation that a stand-in piece stands for: `<id>~<n>` is `<id>`, any other id is
 * itself. A message never names a piece (it exists in no project or proposal), only its creation.
 */
export function standInOwner(id: string): string {
  return id.replace(/~\d+$/, '');
}

/** `piece` minus `cut`: up to four disjoint rectangles (pieces that only touch do not overlap). */
function subtractRect(piece: Rect, cut: Rect): Rect[] {
  if (!rectsOverlap(piece, cut)) return [piece];
  const [pRight, pBottom] = [piece.x + piece.width, piece.y + piece.height];
  const [cRight, cBottom] = [cut.x + cut.width, cut.y + cut.height];
  // The band of the cut's rows inside `piece` is split to the left and right of the cut.
  const [rowTop, rowBottom] = [Math.max(piece.y, cut.y), Math.min(pBottom, cBottom)];
  const pieces: Rect[] = [
    { x: piece.x, y: piece.y, width: piece.width, height: cut.y - piece.y },
    { x: piece.x, y: cBottom, width: piece.width, height: pBottom - cBottom },
    { x: piece.x, y: rowTop, width: cut.x - piece.x, height: rowBottom - rowTop },
    { x: cRight, y: rowTop, width: pRight - cRight, height: rowBottom - rowTop },
  ];
  // Float noise is not a place to hold: `rectsOverlap` already ignores up to `EPSILON`.
  return pieces.filter((r) => r.width > EPSILON && r.height > EPSILON);
}

/**
 * Codes with which `link` fails on a file system without hard links (exFAT on a USB stick or
 * external drive, some network shares and synced folders).
 */
const NO_HARD_LINK: ReadonlySet<string> = new Set([
  'EPERM',
  'ENOTSUP',
  'EOPNOTSUPP',
  'ENOSYS',
  'EXDEV',
]);

export const errnoCode = (error: unknown): string | undefined =>
  (error as NodeJS.ErrnoException | null)?.code;

/**
 * Deletes the temporary file on a best-effort basis: on a mounted folder or with antivirus (Windows), the
 * system may refuse (`EPERM`, `EBUSY`) after the file has been written. The cleanup never
 * decides the result: the error becomes a warning on stderr and the temporary file stays (nobody reads it; it can
 * be deleted by hand). Without this, the agent received `internal-error` with the proposal already written and
 * resent it, duplicating it (gate return, 0.3.4).
 */
async function removeTemp(temp: string): Promise<void> {
  try {
    await rm(temp, { force: true });
  } catch (error) {
    warnStderr(
      `could not delete the temporary file ${temp} (${failureReason(error)}); it can be deleted by hand`,
    );
  }
}

/**
 * Writes a new file without ever overwriting: temporary file + `link` (fails with `EEXIST` if the
 * destination already exists). Without hard links, writes directly with `wx`, which also fails if the destination
 * exists; it loses only atomicity, and the proposal folder is removed whole if anything fails. On both
 * paths, the temporary file is deleted at the end, best effort (`removeTemp`).
 */
export async function writeNewFile(
  path: string,
  data: Uint8Array | string,
): Promise<void> {
  const temp = join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await writeFile(temp, data, { flag: 'wx' });
    try {
      await link(temp, path);
    } catch (error) {
      if (!NO_HARD_LINK.has(errnoCode(error) ?? '')) throw error;
      await writeFile(path, data, { flag: 'wx' });
    }
  } finally {
    await removeTemp(temp);
  }
}

/** How many times a taken id is replaced by a new one before `writeMergeProposal` gives up. */
const MERGE_ID_ATTEMPTS = 5;

/**
 * The files a merge proposal carries besides `proposal.json` (stage #3231, MR3): theirs' images
 * (`images/<name>`), library package files (`specs/<folder>/<relative>`) and icon pack files
 * (`icons/<id>.json`, stage #4147), by the final path they have in the project; they wait under
 * `proposals/<id>/` plus that path.
 */
export interface MergeProposalFiles {
  readonly images: ReadonlyMap<string, Uint8Array>;
  readonly packages: ReadonlyMap<string, Uint8Array>;
  readonly iconPacks: ReadonlyMap<string, Uint8Array>;
}

const NO_MERGE_FILES: MergeProposalFiles = {
  images: new Map(),
  packages: new Map(),
  iconPacks: new Map(),
};

/** Path of an icon pack file of a merge proposal: exactly `icons/<id>.json` under the proposal folder. */
function mergeIconPackPath(proposalId: string, file: string): string {
  if (!isProposalIconPackFile(file)) {
    throw new Error(`merge icon pack with an invalid path: ${file}`);
  }
  return proposalIconPackPath(proposalId, file);
}

/** Path of an image of a merge proposal: `images/<name>` under the proposal folder, never leaving it. */
function mergeImagePath(proposalId: string, file: string): string {
  if (
    !file.startsWith('images/') ||
    file.includes('\0') ||
    file.includes('\\') ||
    hasParentSegment(file)
  ) {
    throw new Error(`merge image with an invalid path: ${file}`);
  }
  return proposalImagePath(proposalId, file);
}

/** Writes a file under the project folder, creating its folders, and never replaces one that exists. */
async function putNewFile(
  projectDir: string,
  relative: string,
  data: Uint8Array,
): Promise<void> {
  await mkdir(dirname(join(projectDir, relative)), { recursive: true });
  await writeNewFile(join(projectDir, relative), data);
}

/**
 * The git merge driver's proposal (stage #3220): creates a NEW `proposals/<id>/` folder under
 * `projectDir`, copies theirs' `files` into it without overwriting and, last, writes its
 * `proposal.json` without overwriting. An existing folder is never reused (`mkdir` without
 * `recursive` fails on it, and `newId` draws another id). On a failure the new folder is removed
 * whole. Returns the id.
 */
export async function writeMergeProposal(
  projectDir: string,
  newId: () => string,
  build: (id: string) => Proposal,
  files: MergeProposalFiles = NO_MERGE_FILES,
): Promise<string> {
  await mkdir(join(projectDir, PROPOSALS_DIR), { recursive: true });
  for (let attempt = 0; attempt < MERGE_ID_ATTEMPTS; attempt++) {
    const id = newId();
    const dir = join(projectDir, proposalDir(id));
    try {
      await mkdir(dir);
    } catch (error) {
      if (errnoCode(error) === 'EEXIST') continue;
      throw error;
    }
    try {
      for (const [file, data] of files.images) {
        await putNewFile(projectDir, mergeImagePath(id, file), data);
      }
      for (const [file, data] of files.packages) {
        await putNewFile(projectDir, packageFilePath(id, file), data);
      }
      for (const [file, data] of files.iconPacks) {
        await putNewFile(projectDir, mergeIconPackPath(id, file), data);
      }
      await writeNewFile(join(dir, PROPOSAL_FILE), serializeProposal(build(id)));
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      await removeEmptyProposals(projectDir);
      throw error;
    }
    return id;
  }
  await removeEmptyProposals(projectDir);
  throw new Error('could not find a free proposal id');
}

/** Removes `proposals/` when a failed merge leaves it empty (no noise in the work tree). */
async function removeEmptyProposals(projectDir: string): Promise<void> {
  const folder = join(projectDir, PROPOSALS_DIR);
  const entries = await readdir(folder).catch(() => null);
  if (entries !== null && entries.length === 0) {
    await rm(folder, { recursive: true, force: true });
  }
}

/** The merge driver reads each side git hands it (`%O`, `%A`, `%B`) as text. */
export const readMergeSide = (file: string): Promise<string> => readFile(file, 'utf8');

/** The merge driver writes the merged project into git's result file (`%A`), replacing it whole. */
export const writeMergeResult = (file: string, text: string): Promise<void> =>
  writeFileAtomic(file, text);

/** Removes a proposal folder that `writeMergeProposal` created (the merge driver, when its result file cannot be written). */
export async function removeMergeProposal(projectDir: string, id: string): Promise<void> {
  await rm(join(projectDir, proposalDir(id)), { recursive: true, force: true });
  await removeEmptyProposals(projectDir);
}

/**
 * Path of a library package file in the proposal folder: the final path
 * (`specs/<folder>/<relative>`) under `proposals/<id>/`. Refuses what is not from a package folder
 * or tries to leave it.
 */
function packageFilePath(proposalId: string, file: string): string {
  if (
    packageDirOf(file) === null ||
    file.includes('\0') ||
    file.includes('\\') ||
    hasParentSegment(file)
  ) {
    throw new Error(`package file with an invalid path: ${file}`);
  }
  return `${proposalDir(proposalId)}/${file}`;
}

/**
 * Path of an icon pack file in the proposal folder: the final path (`icons/<id>.json`, a valid pack id) under
 * `proposals/<id>/`. Refuses anything else, so a pack file never lands outside its own file name.
 */
function iconPackFilePath(proposalId: string, file: string): string {
  if (!isProposalIconPackFile(file)) {
    throw new Error(`icon pack file with an invalid path: ${file}`);
  }
  return proposalIconPackPath(proposalId, file);
}

// The writes in progress (stage #3560, decision 12): the server exits when stdin ends, but not in the middle of a
// proposal write, so a disconnected client never leaves a half-written proposal. `trackWrite` counts each one.
let writing = 0;
let idle: (() => void)[] = [];

/** Runs a write of the proposal store and counts it while it is in progress. */
export async function trackWrite<T>(write: () => Promise<T>): Promise<T> {
  writing++;
  try {
    return await write();
  } finally {
    writing--;
    if (writing === 0) {
      const waiting = idle;
      idle = [];
      for (const done of waiting) done();
    }
  }
}

/** How many proposal writes are in progress now. */
export function writesInProgress(): number {
  return writing;
}

/** Resolves once no proposal write is in progress (at once when none is). */
export function whenWritesDone(): Promise<void> {
  if (writing === 0) return Promise.resolve();
  return new Promise((done) => idle.push(done));
}

/**
 * Writes a new proposal: the `proposals/<id>/` folder, the new or replaced images in
 * `proposals/<id>/images/`, the library package files in
 * `proposals/<id>/specs/<folder>/…` (the same rule as images: the final path under the
 * proposal folder), the icon pack files in `proposals/<id>/icons/<pack>.json` and, last, the `proposal.json` (a folder without it never looks like a
 * ready proposal). No file is overwritten. If something fails, the created folder is removed.
 */
export function writeNewProposal(
  roots: Roots,
  location: ProjectLocation,
  proposal: Proposal,
  images: ReadonlyMap<string, Uint8Array>,
  packageFiles: ReadonlyMap<string, Uint8Array> = new Map(),
  iconPackFiles: ReadonlyMap<string, Uint8Array> = new Map(),
): Promise<WrittenProposalFiles> {
  return trackWrite(() =>
    writeProposalFiles(roots, location, proposal, images, packageFiles, iconPackFiles),
  );
}

/** The paths `writeNewProposal` wrote under the project folder, by kind of file. */
export interface WrittenProposalFiles {
  readonly written: string[];
  readonly writtenPackage: string[];
  readonly writtenIconPack: string[];
}

async function writeProposalFiles(
  roots: Roots,
  location: ProjectLocation,
  proposal: Proposal,
  images: ReadonlyMap<string, Uint8Array>,
  packageFiles: ReadonlyMap<string, Uint8Array>,
  iconPackFiles: ReadonlyMap<string, Uint8Array>,
): Promise<WrittenProposalFiles> {
  const parent = join(location.dir, PROPOSALS_DIR);
  await mkdir(parent, { recursive: true });
  await roots.assertInside(await realpath(parent), PROPOSALS_DIR);
  const dir = join(location.dir, proposalDir(proposal.id));
  // Without `recursive`: fails if the folder already exists (the id is new).
  await mkdir(dir);
  const written: string[] = [];
  const writtenPackage: string[] = [];
  const writtenIconPack: string[] = [];
  const put = async (relative: string, data: Uint8Array, into: string[]) => {
    await mkdir(dirname(join(location.dir, relative)), { recursive: true });
    try {
      await writeNewFile(join(location.dir, relative), data);
    } catch (error) {
      if (errnoCode(error) !== 'EEXIST') throw error;
      throw new ToolError('image-exists', `a file already exists at ${relative}`, {
        file: relative,
      });
    }
    into.push(relative);
  };
  try {
    await roots.assertInside(await realpath(dir), proposalDir(proposal.id));
    for (const [file, data] of images) {
      await put(proposalImagePath(proposal.id, file), data, written);
    }
    for (const [file, data] of packageFiles) {
      await put(packageFilePath(proposal.id, file), data, writtenPackage);
    }
    for (const [file, data] of iconPackFiles) {
      await put(iconPackFilePath(proposal.id, file), data, writtenIconPack);
    }
    await writeNewFile(join(dir, PROPOSAL_FILE), serializeProposal(proposal));
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
  return { written, writtenPackage, writtenIconPack };
}

/**
 * Updates an existing proposal (state, decisions…): reads the file, applies `transform` and
 * writes with `revision + 1`, after checking that the file is still as it was read (the app
 * or another person may be deciding at the same time). If it changed, rereads and tries again; with no
 * success in `MAX_ATTEMPTS`, refuses with `revision-conflict`. A `transform` that returns the same
 * proposal writes nothing.
 */
export async function updateStored(
  roots: Roots,
  location: ProjectLocation,
  id: string,
  transform: (p: Proposal) => Proposal,
): Promise<Proposal> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const read = await readProposalText(roots, location, id);
    if (read === null) {
      throw new ToolError('proposal-not-found', `proposal not found: ${id}`);
    }
    const stored = parseStored(id, read.text);
    if (!('proposal' in stored)) {
      throw new ToolError('invalid-proposal', `unreadable proposal: ${stored.error}`, {
        proposal: id,
      });
    }
    const next = transform(stored.proposal);
    if (next === stored.proposal) return next;
    const updated: Proposal = { ...next, revision: stored.proposal.revision + 1 };
    // Checks again immediately before writing.
    const again = await readProposalText(roots, location, id);
    if (again === null || again.text !== read.text) continue;
    await trackWrite(() => writeFileAtomic(read.real, serializeProposal(updated)));
    return updated;
  }
  throw new ToolError(
    'revision-conflict',
    'the proposal was changed by another process while it was being updated; reread and try again',
    { proposal: id },
  );
}

// ---------------------------------------------------------------------------
// Agent revision (stage #644): replace, withdraw and add in the open proposal

/** What `compute` returns to be written: the revised proposal and the images the batch created. */
export interface RevisionPlan<R> {
  readonly proposal: Proposal;
  /** Content of the batch's new images, by file (`images/…`); only the cited ones are written. */
  readonly images: ReadonlyMap<string, Uint8Array>;
  /**
   * The `mapping-icons` files of the icon packs the revised proposal creates, by file (`icons/<id>.json`): written over
   * the earlier copy (a revision may change the pack); an earlier file no change cites any more is deleted.
   */
  readonly iconPacks?: ReadonlyMap<string, Uint8Array>;
  /** Checks, immediately before writing, that the calculation still holds (e.g. `mapping.json`). */
  readonly check: () => Promise<void>;
  readonly result: R;
}

/** End without writing (e.g. batch with an error): the result is returned as is. */
export interface RevisionStop<R> {
  readonly stop: R;
}

/**
 * Checks that the proposal's subfolder (`images`, `specs`), if it exists, resolves inside a
 * root: a symbolic link to outside is refused (`outside-roots`) before listing, deleting or writing.
 */
async function assertSubfolderInside(
  roots: Roots,
  location: ProjectLocation,
  relative: string,
): Promise<void> {
  let real: string;
  try {
    real = await realpath(join(location.dir, relative));
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') return;
    throw error;
  }
  await roots.assertInside(real, relative);
}

async function listFilesUnder(root: string, relative: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(join(root, relative), { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const path = `${relative}/${entry.name}`;
    if (entry.isDirectory()) files.push(...(await listFilesUnder(root, path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

/** Files in `images/`, in the package folders and in `icons/` that the proposal keeps, relative to the project. */
export async function proposalFiles(
  roots: Roots,
  location: ProjectLocation,
  proposalId: string,
): Promise<string[]> {
  const base = proposalDir(proposalId);
  const subfolders = ['images', 'specs', 'icons'];
  for (const sub of subfolders) {
    await assertSubfolderInside(roots, location, `${base}/${sub}`);
  }
  const lists = await Promise.all(
    subfolders.map((sub) => listFilesUnder(location.dir, `${base}/${sub}`)),
  );
  return lists.flat();
}

/** The files the proposal's changes still cite: images, package folders and the files of created icon packs. */
function citedFiles(p: Proposal): { files: Set<string>; packageDirs: string[] } {
  const files = new Set<string>();
  const packageDirs: string[] = [];
  for (const c of p.changes) {
    const image = changeImageFile(c);
    if (image !== null) files.add(proposalImagePath(p.id, image));
    if (c.entity === 'specialization' && c.kind !== 'remove') {
      const file = (c.to as { file?: unknown } | null)?.file;
      const dir = typeof file === 'string' ? packageDirOf(file) : null;
      if (dir !== null) packageDirs.push(`${proposalDir(p.id)}/${dir}/`);
    }
    const pack = createdIconPackFile(c);
    if (pack !== null) files.add(proposalIconPackPath(p.id, pack));
  }
  return { files, packageDirs };
}

/** Deletes, best effort, what no change cites any more; a failure becomes a warning on stderr. */
async function removeUncited(
  roots: Roots,
  location: ProjectLocation,
  next: Proposal,
): Promise<void> {
  const { files, packageDirs } = citedFiles(next);
  for (const file of await proposalFiles(roots, location, next.id)) {
    if (files.has(file) || packageDirs.some((dir) => file.startsWith(dir))) continue;
    try {
      await rm(join(location.dir, file), { force: true });
    } catch (error) {
      warnStderr(
        `could not delete ${file} (${failureReason(error)}); it can be deleted by hand`,
      );
    }
  }
}

/** Writes the pack files of a revision over the earlier ones; returns the ones that did not exist before. */
async function writeRevisionIconPacks(
  roots: Roots,
  location: ProjectLocation,
  next: Proposal,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<string[]> {
  const created: string[] = [];
  try {
    for (const [file, data] of files) {
      const relative = iconPackFilePath(next.id, file);
      await assertSubfolderInside(roots, location, `${proposalDir(next.id)}/icons`);
      const target = join(location.dir, relative);
      const existed = await stat(target).then(
        () => true,
        () => false,
      );
      await writeFileAtomic(target, new TextDecoder().decode(data), {
        createFolder: true,
      });
      if (!existed) created.push(relative);
    }
  } catch (error) {
    for (const relative of created)
      await rm(join(location.dir, relative), { force: true });
    throw error;
  }
  return created;
}

async function writeRevisionImages(
  roots: Roots,
  location: ProjectLocation,
  next: Proposal,
  images: ReadonlyMap<string, Uint8Array>,
): Promise<string[]> {
  const written: string[] = [];
  const wanted = new Set(
    next.changes.map(changeImageFile).filter((f): f is string => f !== null),
  );
  try {
    for (const [file, data] of images) {
      if (!wanted.has(file)) continue;
      const relative = proposalImagePath(next.id, file);
      await mkdir(dirname(join(location.dir, relative)), { recursive: true });
      await assertSubfolderInside(roots, location, `${proposalDir(next.id)}/images`);
      try {
        await writeNewFile(join(location.dir, relative), data);
      } catch (error) {
        if (errnoCode(error) !== 'EEXIST') throw error;
        throw new ToolError('image-exists', `a file already exists at ${relative}`, {
          file: relative,
        });
      }
      written.push(relative);
    }
  } catch (error) {
    for (const relative of written)
      await rm(join(location.dir, relative), { force: true });
    throw error;
  }
  return written;
}

/**
 * Revision of an existing proposal: rereads the file, lets `compute` calculate the revised
 * proposal on it and, immediately before writing, checks `plan.check()` and that the file
 * is still as it was read. If the app (or another process) changed the file in the meantime, it **recalculates
 * everything** on the new version (a decision never holds for content the person did not see); with no
 * success in `MAX_ATTEMPTS`, `revision-conflict`. Writes the new images before the
 * `proposal.json` (without overwriting), with `revision + 1`, and then deletes what no change
 * cites any more. Without `write`, it only calculates (`dryRun`): the returned proposal already carries the `revision`
 * that would be written.
 */
export async function reviseStored<R>(
  roots: Roots,
  location: ProjectLocation,
  id: string,
  write: boolean,
  compute: (p: Proposal) => Promise<RevisionPlan<R> | RevisionStop<R>>,
): Promise<{ proposal: Proposal | null; result: R }> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const read = await readProposalText(roots, location, id);
    if (read === null) {
      throw new ToolError('proposal-not-found', `proposal not found: ${id}`);
    }
    const stored = parseStored(id, read.text);
    if (!('proposal' in stored)) {
      throw new ToolError('invalid-proposal', `unreadable proposal: ${stored.error}`, {
        proposal: id,
      });
    }
    const plan = await compute(stored.proposal);
    if ('stop' in plan) return { proposal: null, result: plan.stop };
    const next: Proposal = { ...plan.proposal, revision: stored.proposal.revision + 1 };
    if (!write) return { proposal: next, result: plan.result };
    await plan.check();
    const again = await readProposalText(roots, location, id);
    if (again === null || again.text !== read.text) continue;
    await trackWrite(async () => {
      const written = await writeRevisionImages(roots, location, next, plan.images);
      written.push(
        ...(await writeRevisionIconPacks(
          roots,
          location,
          next,
          plan.iconPacks ?? new Map(),
        )),
      );
      try {
        await writeFileAtomic(read.real, serializeProposal(next));
      } catch (error) {
        for (const relative of written)
          await rm(join(location.dir, relative), { force: true });
        throw error;
      }
      await removeUncited(roots, location, next);
    });
    return { proposal: next, result: plan.result };
  }
  throw new ToolError(
    'revision-conflict',
    'the proposal was changed by another process while it was being revised; reread and try again',
    { proposal: id },
  );
}
