import { computeChanges } from '../src/model';
import { checkpoint } from './cancel';
import { ToolError } from './errors';
import {
  locateRepo,
  openCommitReader,
  resolveCommit,
  type CommitInfo,
  type GitRepo,
} from './git';
import { Refs } from './items';
import type { Roots } from './paths';
import { ProposalLabels, changeRow, kindCountsOf } from './proposalViews';
import {
  findProject,
  loadProject,
  readMappingText,
  type LoadedProject,
  type ProjectLocation,
  type ProjectReader,
} from './projects';
import { projectDetail } from './views';

// `get_project_at` (stage #3229, GR2; decisions 11 and 12): a project as it was at a git commit, read through
// the usual load path (every schema migration), and the readable list of changes between that commit and the
// saved project or another commit. Read-only: `git` runs plumbing commands only (`mcp/git.ts`).

type Json = Record<string, unknown>;

/** Changes per page of `compare` (the same bounds as `get_proposal`). */
const DEFAULT_LIMIT = 200;
export const MAX_COMPARE_LIMIT = 1000;

export interface ProjectAtArgs {
  readonly project: string;
  readonly commit: string;
  readonly page?: string | undefined;
  readonly compare?: string | undefined;
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

const commitView = (info: CommitInfo): Json => ({
  hash: info.hash,
  short: info.short,
  subject: info.subject,
  author: info.author,
  date: info.date,
});

/** The project as the commit holds it; `project-not-in-commit` when the commit has no `mapping.json` there. */
async function loadAtCommit(
  roots: Roots,
  location: ProjectLocation,
  repo: GitRepo,
  info: CommitInfo,
  signal: AbortSignal | undefined,
): Promise<LoadedProject> {
  const commit = openCommitReader(repo, info.hash, signal);
  // Each file is read once: the stamp that tells the catalog cache a file is there shares the read with the text.
  const texts = new Map<string, Promise<string | null>>();
  const text = (file: string): Promise<string | null> => {
    let read = texts.get(file);
    if (read === undefined) {
      read = commit.text(file);
      texts.set(file, read);
    }
    return read;
  };
  const reader: ProjectReader = {
    text,
    // A commit never changes: its hash and the path identify the content; an absent file has no stamp.
    stamp: async (file) =>
      (await text(file)) === null
        ? null
        : `git:${repo.toplevel}:${info.hash}:${repo.prefix}${file}`,
  };
  try {
    const mapping = await readMappingText(reader);
    if (mapping === null) {
      const where = repo.prefix === '' ? "the repository's root" : repo.prefix;
      throw new ToolError(
        'project-not-in-commit',
        `commit ${info.short} has no Mapping project in ${where}: the project was not there (or was somewhere else) at that commit`,
        { project: location.name, commit: info.hash, path: repo.prefix },
      );
    }
    return await loadProject(roots, location, mapping, { fonts: false, reader });
  } finally {
    commit.close();
  }
}

/** The project `compare` names: the saved working folder (`current`) or another commit. */
async function loadCompared(
  roots: Roots,
  location: ProjectLocation,
  repo: GitRepo,
  compare: string,
  signal: AbortSignal | undefined,
): Promise<{ loaded: LoadedProject; to: Json | string }> {
  if (compare.trim() === 'current') {
    return {
      loaded: await loadProject(roots, location, undefined, { fonts: false }),
      to: 'current',
    };
  }
  const info = await resolveCommit(repo, compare, signal, 'compare');
  await checkpoint(signal);
  return {
    loaded: await loadAtCommit(roots, location, repo, info, signal),
    to: commitView(info),
  };
}

/** The list of changes that take the project at the commit to `other`, in `get_proposal`'s rows. */
function compareView(
  at: LoadedProject,
  other: LoadedProject,
  to: Json | string,
  args: Pick<ProjectAtArgs, 'limit' | 'offset'>,
): Json {
  const changes = computeChanges(at.project, other.project, {
    catalog: at.catalog,
    ...(at.people && { people: at.people }),
  });
  // The commit's own references first: an item on both sides is cited as it is at `commit`, and only a created
  // item (it is on the other side only) takes the other side's.
  const labels = ProposalLabels.ofRefs(new Refs(at), new Refs(other));
  const limit = Math.min(
    Math.max(Math.trunc(args.limit ?? DEFAULT_LIMIT), 1),
    MAX_COMPARE_LIMIT,
  );
  const offset = Math.max(Math.trunc(args.offset ?? 0), 0);
  const page = changes.slice(offset, offset + limit);
  const next = offset + page.length;
  return {
    to,
    counts: kindCountsOf(changes),
    limit,
    offset,
    total: changes.length,
    returned: page.length,
    ...(next < changes.length ? { truncated: true, nextOffset: next } : {}),
    changes: page.map((c) => changeRow(c, labels)),
  };
}

/**
 * `get_project_at`: the `get_project` summary of the project at `commit` plus the commit's metadata and, with
 * `compare`, the changes from the project at the commit to the saved project or to another commit.
 */
export async function getProjectAt(
  roots: Roots,
  args: ProjectAtArgs,
  signal?: AbortSignal,
): Promise<Json> {
  const location = await findProject(roots, args.project);
  const repo = await locateRepo(location.dir, signal);
  await checkpoint(signal);
  const info = await resolveCommit(repo, args.commit, signal);
  const at = await loadAtCommit(roots, location, repo, info, signal);
  await checkpoint(signal);
  const detail = projectDetail(new Refs(at), args.page);
  if (args.compare === undefined) {
    return { commit: commitView(info), readOnly: at.readOnly, ...detail };
  }
  const { loaded, to } = await loadCompared(roots, location, repo, args.compare, signal);
  await checkpoint(signal);
  return {
    commit: commitView(info),
    readOnly: at.readOnly,
    ...detail,
    compare: compareView(at, loaded, to, args),
  };
}
