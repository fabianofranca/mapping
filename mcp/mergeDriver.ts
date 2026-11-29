import { randomBytes } from 'node:crypto';
import { dirname, posix } from 'node:path';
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
// (ours), write no proposal and exit 1. Specialization contents are not read (`spec: null`): the
// `specs/` files are git's.

export interface DriverOutcome {
  /** The process exit code: 0 merged with nothing left to review, 1 otherwise. */
  readonly code: 0 | 1;
  /** The one stderr line (no line break); `null` when there is nothing to say. */
  readonly message: string | null;
}

type Side = 'base' | 'ours' | 'theirs';

/** `mapping-merge: <path>: <what>`: the prefix of every line the driver prints. */
const line = (path: string, what: string): string => `mapping-merge: ${path}: ${what}`;

/** One side read; or the reason it cannot be (the driver then stops). */
async function readSide(
  side: Side,
  file: string,
): Promise<{ project: Project } | { reason: string }> {
  let text: string;
  try {
    text = await readMergeSide(file);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { reason: `cannot read ${side}: ${why}` };
  }
  const read = deserialize(text);
  if (!read.ok) {
    return { reason: unreadable(side, read.error) };
  }
  if (read.readOnly) {
    return {
      reason: `${side} has a newer schemaVersion than this driver reads (update mapping-mcp.js)`,
    };
  }
  return { project: read.project };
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

/** Merges what the three files hold; see the file's header. */
async function merge(args: MergeDriverArgs, now: Date): Promise<DriverOutcome> {
  const { path } = args;
  const sides = {
    base: await readSide('base', args.base),
    ours: await readSide('ours', args.ours),
    theirs: await readSide('theirs', args.theirs),
  };
  for (const side of ['base', 'ours', 'theirs'] as const) {
    const read = sides[side];
    if ('reason' in read) return { code: 1, message: line(path, read.reason) };
  }
  const result = mergeProjects(
    (sides.base as { project: Project }).project,
    (sides.ours as { project: Project }).project,
    (sides.theirs as { project: Project }).project,
  );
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
  const projectDir = dirname(path);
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
 * as it was, because it is written last).
 */
export async function runMergeDriver(
  args: MergeDriverArgs,
  now: Date = new Date(),
): Promise<DriverOutcome> {
  try {
    return await merge(args, now);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { code: 1, message: line(args.path, why) };
  }
}
