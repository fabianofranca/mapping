import { randomBytes } from 'node:crypto';
import { dirname, posix, resolve } from 'node:path';
import {
  PROPOSALS_DIR,
  buildMergeProposal,
  deserialize,
  mergeProjects,
  serialize,
  type MergeKept,
  type MergeResult,
  type Project,
} from '../src/model';
import type { MergeDriverArgs } from './args';
import {
  SIDES,
  findSideCommits,
  libraryRefsOf,
  readLibraries,
  type GitContext,
  type Side,
  type SideLibraries,
} from './mergeGit';
import {
  readMergeSide,
  removeMergeProposal,
  writeMergeProposal,
  writeMergeResult,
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
): Promise<{ specs: Record<Side, Map<string, string>> } | { reason: string }> {
  const none = { base: new Map(), ours: new Map(), theirs: new Map() };
  const refs = libraryRefs(texts);
  if (refs === null || SIDES.every((side) => refs[side].length === 0)) {
    return { specs: none };
  }
  const bytes = {
    base: Buffer.from(texts.base),
    ours: Buffer.from(texts.ours),
    theirs: Buffer.from(texts.theirs),
  };
  const commits = await findSideCommits(git, args.path, bytes);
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

/** The summary line of decision 12; the parts with zero are left out. */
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
  if (proposal !== null) {
    // The folder is next to the project, so the path git needs is the project's folder plus `proposals/<id>`.
    const folder = posix.join(dirname(path), PROPOSALS_DIR, proposal);
    parts.push(
      `${result.conflicts.length} conflicts in ${folder}/ (review them in the app, then git add ${path} ${folder})`,
    );
  }
  if (result.kept.length > 0) {
    const list = result.kept.map(keptText).join(', ');
    // With no proposal there is nothing to apply: the person only checks the kept items.
    const hint =
      proposal === null ? ` (review the kept items, then git add ${path})` : '';
    parts.push(`${result.kept.length} kept from ours: ${list}${hint}`);
  }
  return parts.length === 0 ? null : line(path, parts.join('; '));
}

/** Reads the three sides with their libraries; or the line that says why the driver stops. */
async function readSides(
  args: MergeDriverArgs,
  git: GitContext,
): Promise<{ sides: Record<'base' | 'ours' | 'theirs', Project> } | { reason: string }> {
  const read = await readTexts(args);
  if ('reason' in read) return read;
  const libraries = await readSpecs(args, read.texts, git);
  // A side that is not a project at all is the cause to report, not the library it cites.
  if ('reason' in libraries)
    return { reason: structuralReason(read.texts) ?? libraries.reason };
  const sides = {} as Record<'base' | 'ours' | 'theirs', Project>;
  for (const side of ['base', 'ours', 'theirs'] as const) {
    const one = readSide(side, read.texts[side], libraries.specs[side]);
    if ('reason' in one) return one;
    sides[side] = one.project;
  }
  return { sides };
}

/** Merges what the three files hold; see the file's header. */
async function merge(
  args: MergeDriverArgs,
  now: Date,
  git: GitContext,
): Promise<DriverOutcome> {
  const { path } = args;
  const read = await readSides(args, git);
  if ('reason' in read) return { code: 1, message: line(path, read.reason) };
  const result = mergeProjects(read.sides.base, read.sides.ours, read.sides.theirs);
  if ('refused' in result) {
    return {
      code: 1,
      message: line(
        path,
        'the three sides are different projects (different project ids)',
      ),
    };
  }
  // The proposal first: with zero conflicts there is none (a merge proposal with no changes is
  // not written), and a failure here leaves `%A` untouched.
  const projectDir = resolve(git.cwd, dirname(path));
  const id =
    result.conflicts.length > 0
      ? await writeMergeProposal(
          projectDir,
          () => mergeProposalId(now),
          (proposalId) =>
            buildMergeProposal(result, { id: proposalId, createdAt: now.toISOString() }),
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
