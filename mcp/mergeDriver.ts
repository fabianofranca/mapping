import { randomBytes } from 'node:crypto';
import { dirname, posix, resolve } from 'node:path';
import {
  PROPOSALS_DIR,
  buildMergeProposal,
  changeImageFile,
  deserialize,
  isProposalIconPackFile,
  mergeProjects,
  packageDirOf,
  packageWithinLimits,
  serialize,
  withPackIcons,
  type Change,
  type JsonValue,
  type MergeKept,
  type MergeResult,
  type Project,
} from '../src/model';
import type { MergeDriverArgs } from './args';
import {
  SIDES,
  blobAt,
  filesUnder,
  findSideCommits,
  libraryRefsOf,
  readLibraries,
  type GitContext,
  type Side,
  type SideCommits,
  type SideLibraries,
} from './mergeGit';
import {
  readMergeSide,
  removeMergeProposal,
  writeMergeProposal,
  writeMergeResult,
  type MergeProposalFiles,
} from './proposalStore';

// The git merge driver (stage #3220, MG3): `mapping-mcp.js --merge-driver %O %A %B %P`, registered
// by `.gitattributes` (`mapping.json merge=mapping`). It reads the three versions git hands it
// (base, ours, theirs), merges them with `mergeProjects` and writes the result.
//
// It writes only git's result file `%A` and, when there are conflicts, a NEW folder
// `proposals/<id>/` next to `%P` (relative to git's working directory, the repository top level).
// It never writes the working-tree `mapping.json`, an open session's file, `.git` or the index:
// this is the one exception to "only the session writes `mapping.json`" (decision 11).
//
// Exit 0 only when nothing conflicts and nothing is kept; otherwise 1, and git marks the file as
// conflicted. A side that does not read, or sides of different projects, leave `%A` untouched
// (ours), write no proposal and exit 1.
//
// It runs `git` read-only (`mcp/mergeGit.ts`: `rev-parse`, `merge-base`, `cat-file`, never a
// command that writes) to read each side's library: the commit a side comes from (ours = `HEAD`;
// theirs from `GITHEAD_*` or a rebase's `done` file) holds its `specs/` files, and a side with no
// commit borrows the content of another side with the same library `id` and `version`. A project
// that cites no library needs no git. When a library content is still missing, the driver stops:
// `%A` untouched, no proposal, one line (#3231, decisions 6 and 7).
//
// When both branches replaced a container's image or updated a library, and theirs has a commit,
// those changes are reviewable (`mergeProjects` with `files: true`): the driver copies theirs'
// image and package files from that commit into the new `proposals/<id>/` folder, and the
// change's `file` points to the copy's final name (decisions 9 to 13). With no theirs commit, or a
// file git cannot give, they stay in `kept` as before.
//
// Icon packs (stage #4147, TS5): the content of a pack is in its own file `icons/<id>.json`, not in
// `mapping.json`, so the driver reads each side's pack files from that side's commit (`withSidePacks`)
// to compare them. A side with no commit keeps its packs with no content (`icons: null`): the
// changes of an `icons.<name>` of such a pack are not seen. A pack creation in the proposal brings
// theirs' pack file along, like a package file.

export interface DriverOutcome {
  /** The process exit code: 0 merged with nothing left to review, 1 otherwise. */
  readonly code: 0 | 1;
  /** The one stderr line (no line break); `null` when there is nothing to say. */
  readonly message: string | null;
}

/** `mapping-merge: <path>: <what>`: the prefix of every line the driver prints. */
const line = (path: string, what: string): string => `mapping-merge: ${path}: ${what}`;

/** The text of each side, as git handed it over. */
type Texts = Record<Side, string>;

/** Reads the three files; or the reason one cannot be read (the first in the order base, ours, theirs). */
async function readTexts(
  args: MergeDriverArgs,
): Promise<{ texts: Texts } | { reason: string }> {
  const texts: Partial<Texts> = {};
  for (const side of ['base', 'ours', 'theirs'] as const) {
    try {
      texts[side] = await readMergeSide(args[side]);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      return { reason: `cannot read ${side}: ${why}` };
    }
  }
  return { texts: texts as Texts };
}

/** The libraries each side's `mapping.json` cites; `null` when a side is not even JSON (its own message comes later). */
function libraryRefs(texts: Texts): Record<Side, SideLibraries['refs']> | null {
  const refs = { base: [], ours: [], theirs: [] } as Record<Side, SideLibraries['refs']>;
  for (const side of SIDES) {
    try {
      refs[side] = libraryRefsOf(JSON.parse(texts[side]));
    } catch {
      return null;
    }
  }
  return refs;
}

/**
 * The `specs/` files of each side (decision 7): none when no side cites a library (no git runs),
 * else read from git; or the line that says which content is missing.
 */
async function readSpecs(
  args: MergeDriverArgs,
  texts: Texts,
  git: GitContext,
  commitsOf: () => Promise<SideCommits>,
): Promise<{ specs: Record<Side, Map<string, string>> } | { reason: string }> {
  const none = { base: new Map(), ours: new Map(), theirs: new Map() };
  const refs = libraryRefs(texts);
  if (refs === null || SIDES.every((side) => refs[side].length === 0)) {
    return { specs: none };
  }
  const commits = await commitsOf();
  const read = await readLibraries(git, args.path, {
    base: { refs: refs.base, commit: commits.base },
    ours: { refs: refs.ours, commit: commits.ours },
    theirs: { refs: refs.theirs, commit: commits.theirs },
  });
  if ('missing' in read) {
    const { id, version, side } = read.missing;
    return { reason: `cannot read the library ${id} (version ${version}) of ${side}` };
  }
  return read;
}

/** One side read; or the reason it cannot be (the driver then stops). */
function readSide(
  side: Side,
  text: string,
  specs: ReadonlyMap<string, string>,
): { project: Project } | { reason: string } {
  const read = deserialize(text, undefined, specs);
  if (!read.ok) {
    return { reason: unreadable(side, read.error) };
  }
  if (read.readOnly) return { reason: newerSchema(side) };
  return { project: read.project };
}

const newerSchema = (side: Side): string =>
  `${side} has a newer schemaVersion than this driver reads (update mapping-mcp.js)`;

/**
 * The first side that cannot be read whatever its libraries hold (not JSON, not a project, a
 * schema this driver does not read), as its own line; `null` when none. Only asked when a
 * library is missing, so the common path parses each side once.
 */
function structuralReason(texts: Texts): string | null {
  for (const side of ['base', 'ours', 'theirs'] as const) {
    const read = deserialize(texts[side]);
    if (read.ok ? read.readOnly : read.repair?.readOnly === true)
      return newerSchema(side);
    if (!read.ok && read.error.code !== 'invariant-violation') {
      return unreadable(side, read.error);
    }
  }
  return null;
}

function unreadable(
  side: Side,
  error: Extract<ReturnType<typeof deserialize>, { ok: false }>['error'],
): string {
  switch (error.code) {
    case 'invalid-json':
      return `${side} is not valid JSON`;
    case 'invalid-schema':
      return `${side} is not a valid mapping.json (${error.details})`;
    case 'unsupported-version':
      return `${side} has a schemaVersion this driver does not read (${String(error.version)})`;
    case 'missing-migration':
      return `${side} has a schemaVersion with no migration (from ${error.from})`;
    case 'invariant-violation':
      return `${side} breaks ${error.issues.length} project invariant(s)`;
  }
}

/** `merge-<yyyyMMdd-HHmmss>-<4 hex>` (UTC): matches `PROPOSAL_ID_RE`. */
export function mergeProposalId(now: Date): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  return `merge-${stamp}-${randomBytes(2).toString('hex')}`;
}

const keptText = (k: MergeKept): string =>
  `${k.entity} ${k.id}${k.field === null ? '' : ` (${k.field})`}`;

/** The summary line of decisions 12 and 13; the parts with zero are left out. */
function summary(
  path: string,
  result: MergeResult,
  proposal: string | null,
): string | null {
  const parts: string[] = [];
  if (result.fallback) {
    const where =
      proposal === null ? '' : ' and every change from theirs is in the proposal';
    parts.push(`the automatic merge was not valid, so ours stays${where}`);
  } else if (result.merged > 0) {
    parts.push(`merged ${result.merged} changes from theirs`);
  }
  // One `git add` of the project folder covers the merged file, the proposal, the copied files and any binary conflict.
  const project = dirname(path);
  if (proposal !== null) {
    const folder = posix.join(project, PROPOSALS_DIR, proposal);
    parts.push(
      `${result.conflicts.length} conflicts in ${folder}/ (review them in the app, then git add ${project})`,
    );
  }
  if (result.kept.length > 0) {
    const list = result.kept.map(keptText).join(', ');
    // With no proposal there is nothing to apply: the person only checks the kept items.
    const hint =
      proposal === null ? ` (review the kept items, then git add ${project})` : '';
    parts.push(`${result.kept.length} kept from ours: ${list}${hint}`);
  }
  return parts.length === 0 ? null : line(path, parts.join('; '));
}

/** The commit of each side, looked up once and only when something asks (a library, or a file to copy). */
function lazyCommits(
  args: MergeDriverArgs,
  texts: Texts,
  git: GitContext,
): () => Promise<SideCommits> {
  let found: Promise<SideCommits> | null = null;
  return () => {
    found ??= findSideCommits(git, args.path, {
      base: Buffer.from(texts.base),
      ours: Buffer.from(texts.ours),
      theirs: Buffer.from(texts.theirs),
    });
    return found;
  };
}

type Sides = Record<'base' | 'ours' | 'theirs', Project>;

/**
 * The project with the content of each icon pack read from `commit` (the pack files are not in `mapping.json`);
 * a pack git cannot give stays with no content. With no commit, or no pack, it is the project itself.
 */
async function withSidePacks(
  project: Project,
  git: GitContext,
  commit: string | null,
  path: string,
): Promise<Project> {
  if (commit === null || (project.iconPacks ?? []).length === 0) return project;
  const texts = new Map<string, string>();
  for (const pack of project.iconPacks ?? []) {
    if (!isProposalIconPackFile(pack.file)) continue;
    const blob = await blobAt(git, commit, posix.join(dirname(path), pack.file));
    if (blob !== null) texts.set(pack.file, blob.toString('utf8'));
  }
  return withPackIcons(project, texts);
}

/**
 * A pack whose file one side could not give is unknown on every side: with content on the others it would show as
 * "every icon removed" on that one, a bogus change (and a bogus conflict) the merge must not make.
 */
function withAgreedPacks(sides: Sides): Sides {
  const unknown = new Set<string>();
  for (const project of Object.values(sides)) {
    for (const pack of project.iconPacks ?? [])
      if (pack.icons === null) unknown.add(pack.id);
  }
  if (unknown.size === 0) return sides;
  const blank = (project: Project): Project => ({
    ...project,
    iconPacks: project.iconPacks?.map((pack) =>
      unknown.has(pack.id) ? { ...pack, icons: null } : pack,
    ),
  });
  return {
    base: blank(sides.base),
    ours: blank(sides.ours),
    theirs: blank(sides.theirs),
  };
}

/** Reads the three sides with their libraries; or the line that says why the driver stops. */
async function readSides(
  args: MergeDriverArgs,
  git: GitContext,
  texts: Texts,
  commitsOf: () => Promise<SideCommits>,
): Promise<{ sides: Sides } | { reason: string }> {
  const libraries = await readSpecs(args, texts, git, commitsOf);
  // A side that is not a project at all is the cause to report, not the library it cites.
  if ('reason' in libraries)
    return { reason: structuralReason(texts) ?? libraries.reason };
  const sides = {} as Sides;
  for (const side of ['base', 'ours', 'theirs'] as const) {
    const one = readSide(side, texts[side], libraries.specs[side]);
    if ('reason' in one) return one;
    const withPacks = (one.project.iconPacks ?? []).length > 0;
    const commit = withPacks ? (await commitsOf())[side] : null;
    sides[side] = await withSidePacks(one.project, git, commit, args.path);
  }
  return { sides: withAgreedPacks(sides) };
}

// ---------------------------------------------------------------------------
// Theirs' files for the merge proposal (decisions 9 to 11)

const NO_FILES: MergeProposalFiles = {
  images: new Map(),
  packages: new Map(),
  iconPacks: new Map(),
};

/** `images/<stem>-<id>.<ext>`: the name theirs' image has inside the proposal (and, once accepted, in the project). */
function copiedImageName(file: string, containerId: string): string {
  const ext = posix.extname(file);
  return `images/${posix.basename(file, ext)}-${containerId}${ext}`;
}

/** The package folders (`specs/<folder>`) of the library changes that carry files. */
function packageFoldersOf(conflicts: readonly Change[]): string[] {
  const folders = new Set<string>();
  for (const c of conflicts) {
    if (c.entity !== 'specialization' || c.kind === 'remove') continue;
    const file = (c.to as { file?: unknown } | null)?.file;
    const folder = typeof file === 'string' ? packageDirOf(file) : null;
    if (folder !== null) folders.add(folder);
  }
  return [...folders];
}

/** Theirs' files of one package folder, by path from the project folder; `null` when git cannot give them whole. */
async function copyPackage(
  git: GitContext,
  commit: string,
  projectFolder: string,
  folder: string,
): Promise<Map<string, Uint8Array> | null> {
  const listed = await filesUnder(git, commit, posix.join(projectFolder, folder));
  if (listed === null || listed.length === 0) return null;
  const prefix = projectFolder === '.' ? '' : `${projectFolder}/`;
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  for (const file of listed) {
    const blob = await blobAt(git, commit, file);
    if (blob === null) return null;
    bytes += blob.length;
    files.set(file.slice(prefix.length), blob);
  }
  return packageWithinLimits(files.size, bytes) ? files : null;
}

/**
 * Theirs' pack files (`icons/<id>.json`) of the pack creations, read from its commit; `null` when one cannot be
 * read, or the pack has no content in theirs (nothing to copy: the creation then stays kept).
 */
async function copyIconPacks(
  git: GitContext,
  commit: string,
  project: string,
  conflicts: readonly Change[],
): Promise<Map<string, Uint8Array> | null> {
  const iconPacks = new Map<string, Uint8Array>();
  for (const c of conflicts) {
    if (c.entity !== 'iconPack' || c.kind !== 'create') continue;
    const to = c.to as { file?: unknown; icons?: unknown } | null;
    const file = to?.file;
    if (typeof file !== 'string' || !isProposalIconPackFile(file) || to?.icons == null) {
      return null;
    }
    const blob = await blobAt(git, commit, posix.join(project, file));
    if (blob === null) return null;
    iconPacks.set(file, blob);
  }
  return iconPacks;
}

/**
 * Theirs' files the changes need, read from its commit, and the changes with each image's `file`
 * pointing to the copy's name; `null` when one file cannot be read (the changes then stay kept).
 */
async function copyTheirsFiles(
  git: GitContext,
  commit: string,
  path: string,
  conflicts: readonly Change[],
): Promise<{ conflicts: Change[]; files: MergeProposalFiles } | null> {
  const project = dirname(path);
  const images = new Map<string, Uint8Array>();
  const rewritten: Change[] = [];
  for (const c of conflicts) {
    const file = changeImageFile(c);
    if (file === null) {
      rewritten.push(c);
      continue;
    }
    const blob = await blobAt(git, commit, posix.join(project, file));
    if (blob === null) return null;
    const name = copiedImageName(file, c.entityId);
    images.set(name, blob);
    rewritten.push({ ...c, to: { ...(c.to as Record<string, JsonValue>), file: name } });
  }
  const packages = new Map<string, Uint8Array>();
  for (const folder of packageFoldersOf(conflicts)) {
    const copied = await copyPackage(git, commit, project, folder);
    if (copied === null) return null;
    for (const [file, data] of copied) packages.set(file, data);
  }
  const iconPacks = await copyIconPacks(git, commit, project, conflicts);
  if (iconPacks === null) return null;
  return { conflicts: rewritten, files: { images, packages, iconPacks } };
}

/** Does the merge keep something a proposal could carry if theirs' files came with it? */
const wantsFiles = (result: MergeResult): boolean =>
  result.kept.some(
    (k) =>
      k.entity === 'specialization' || k.entity === 'image' || k.entity === 'iconPack',
  );

interface Planned {
  readonly result: MergeResult;
  readonly files: MergeProposalFiles;
}

/**
 * The merge of the three sides; `null` when they are different projects. When it keeps an image or a
 * library and theirs has a commit, it merges again with `files: true` and copies theirs' files; with no
 * commit, or a file git cannot give, the first result stands (decision 10).
 */
async function planMerge(
  sides: Sides,
  git: GitContext,
  path: string,
  commitsOf: () => Promise<SideCommits>,
): Promise<Planned | null> {
  const result = mergeProjects(sides.base, sides.ours, sides.theirs);
  if ('refused' in result) return null;
  const plain: Planned = { result, files: NO_FILES };
  if (!wantsFiles(result)) return plain;
  const theirs = (await commitsOf()).theirs;
  if (theirs === null) return plain;
  const again = mergeProjects(sides.base, sides.ours, sides.theirs, { files: true });
  if ('refused' in again) return plain;
  const copied = await copyTheirsFiles(git, theirs, path, again.conflicts);
  if (copied === null) return plain;
  return { result: { ...again, conflicts: copied.conflicts }, files: copied.files };
}

/** Git's add/add: both branches created the file, so `%O` is empty. With no base there is nothing to merge by entity: ours stays. */
function noCommonBase(texts: Texts, path: string): DriverOutcome | null {
  if (texts.base.trim() !== '') return null;
  return {
    code: 1,
    message: line(path, 'no common base (both branches created this file); ours stays'),
  };
}

/** Merges what the three files hold; see the file's header. */
async function merge(
  args: MergeDriverArgs,
  now: Date,
  git: GitContext,
): Promise<DriverOutcome> {
  const { path } = args;
  const read = await readTexts(args);
  if ('reason' in read) return { code: 1, message: line(path, read.reason) };
  const noBase = noCommonBase(read.texts, path);
  if (noBase !== null) return noBase;
  const commitsOf = lazyCommits(args, read.texts, git);
  const sides = await readSides(args, git, read.texts, commitsOf);
  if ('reason' in sides) return { code: 1, message: line(path, sides.reason) };
  const planned = await planMerge(sides.sides, git, path, commitsOf);
  if (planned === null) {
    return {
      code: 1,
      message: line(
        path,
        'the three sides are different projects (different project ids)',
      ),
    };
  }
  return writeOutcome(planned, now, args, path, resolve(git.cwd, dirname(path)));
}

/** Writes the proposal (when something conflicts) and then `%A`; the summary line and the exit code. */
async function writeOutcome(
  { result, files }: Planned,
  now: Date,
  args: MergeDriverArgs,
  path: string,
  projectDir: string,
): Promise<DriverOutcome> {
  // The proposal first: with zero conflicts there is none (a merge proposal with no changes is
  // not written), and a failure here leaves `%A` untouched.
  const id =
    result.conflicts.length > 0
      ? await writeMergeProposal(
          projectDir,
          () => mergeProposalId(now),
          (proposalId) =>
            buildMergeProposal(result, { id: proposalId, createdAt: now.toISOString() }),
          files,
        )
      : null;
  try {
    await writeMergeResult(args.ours, serialize(result.project));
  } catch (error) {
    // The cleanup must not hide the real cause.
    if (id !== null) await removeMergeProposal(projectDir, id).catch(() => undefined);
    throw error;
  }
  const clean =
    result.conflicts.length === 0 && result.kept.length === 0 && !result.fallback;
  return { code: clean ? 0 : 1, message: summary(path, result, id) };
}

/**
 * Runs the driver. Never throws: an unexpected failure is one stderr line and exit 1 (with `%A`
 * as it was, because it is written last). `git` is where git ran it (its working directory and
 * environment); by default the process's own, which is what git gives a real driver.
 */
export async function runMergeDriver(
  args: MergeDriverArgs,
  now: Date = new Date(),
  git: Partial<GitContext> = {},
): Promise<DriverOutcome> {
  try {
    return await merge(args, now, {
      cwd: git.cwd ?? process.cwd(),
      env: git.env ?? process.env,
    });
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { code: 1, message: line(args.path, why) };
  }
}
