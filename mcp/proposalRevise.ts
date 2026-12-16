import { checkpoint } from './cancel';
import {
  prepareRevision,
  reviseProposal,
  type Change,
  type ComponentCatalog,
  type Proposal,
  type ReviseError,
} from '../src/model';
import { MAX_WRITE_TREE_NODES } from './treeOps';
import { aliasesOf } from './batchAnswer';
import {
  batchReport,
  createdRefs,
  prepareBatch,
  readMapping,
  sha256,
  type PrepareOptions,
} from './changes';
import { ToolError, type McpErrorCode } from './errors';
import { proposalIconPackFiles } from './iconPackOps';
import { Refs } from './items';
import { componentPath } from './proposalPackage';
import type { Operation } from './operations';
import { loadCatalog, type LoadedProject, type ProjectLocation } from './projects';
import { ProposalRefs, type ResolvedProposal } from './proposalRefs';
import {
  listStored,
  proposalFiles,
  reservedContainers,
  reservedImages,
  reviseStored,
  type RevisionPlan,
  type ReservedCreation,
  type RevisionStop,
  type StoredProposal,
} from './proposalStore';
import { ProposalLabels, mergeAddText } from './proposalViews';
import { storedOperations } from './proposalOperations';
import type { Roots } from './paths';

// `revise_proposal` (stage #644): the agent corrects the open proposal in the same proposal. The model
// (`prepareRevision`/`reviseProposal`, CP1) decides what stays, what is replaced and what leaves; here the
// batch runs over the **whole proposed state** through the same path as `propose_changes` and the write
// goes through `reviseStored`, which rereads and recalculates if the proposal changed in the meantime.

type Json = Record<string, unknown>;

export interface ReviseArgs {
  readonly drop?: readonly string[] | undefined;
  readonly operations?: readonly Operation[] | undefined;
  readonly dryRun?: boolean | undefined;
}

const HINTS: Partial<Record<ReviseError['code'], string>> = {
  'proposal-applied':
    'there are already applied changes: send the corrections with propose_changes and `supersedes` pointing to this proposal',
  'change-frozen':
    'the user has already accepted these changes; ask them to clear the decision or send a new proposal with `supersedes`',
  'proposal-not-applicable':
    'withdraw the involved changes in `drop` and try again, or send a new proposal with `supersedes`',
};

/** The revision model's codes are the same as the server's (`mcp/errors.ts`). */
const CODES: Record<ReviseError['code'], McpErrorCode | 'not-open' | 'no-changes'> = {
  'not-open': 'not-open',
  'proposal-applied': 'proposal-applied',
  'change-not-found': 'change-not-found',
  'change-frozen': 'change-frozen',
  'proposal-not-applicable': 'proposal-not-applicable',
  'no-changes': 'no-changes',
};

export function toToolError(error: ReviseError, hints: typeof HINTS = HINTS): ToolError {
  const hint = hints[error.code];
  return new ToolError(CODES[error.code], error.message, {
    ...(error.changeIds.length > 0 ? { changeIds: error.changeIds } : {}),
    ...(error.problems ? { problems: error.problems } : {}),
    ...(hint ? { hint } : {}),
  });
}

const SHOWN = 60;

/** The new value of a change in a few words (short text; a creation shows the name). */
function shownValue(c: Change): string {
  if (c.kind === 'remove') return '';
  const named = (c.to as { name?: unknown } | null)?.name;
  const value = c.kind === 'create' ? named : c.to;
  if (value === undefined || value === null || typeof value === 'object') return '';
  const text = JSON.stringify(value);
  return ` → ${text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text}`;
}

/** Readable summary of a change: what it does, to what and the new value. */
function summaryOf(c: Change, labels: ProposalLabels): string {
  const verb = { create: 'create', update: 'change', remove: 'remove' }[c.kind];
  const field = c.field !== null ? ` › ${c.field}` : '';
  return `${verb} ${labels.target(c)}${field}${shownValue(c)}`;
}

function itemsOf(
  ids: readonly string[],
  changes: readonly Change[],
  labels: ProposalLabels,
) {
  const byId = new Map(changes.map((c) => [c.id, c]));
  return ids.map((id) => ({
    id,
    summary: byId.has(id) ? summaryOf(byId.get(id)!, labels) : id,
  }));
}

/** Files in `images/` that the revision cannot reuse: from other proposals and from its own folder. */
async function reservedFor(
  roots: Roots,
  location: ProjectLocation,
  proposalId: string,
  stored: readonly StoredProposal[],
): Promise<Set<string>> {
  const reserved = new Set<string>();
  for (const { proposal } of stored) {
    for (const file of reservedImages(proposal)) reserved.add(file);
  }
  const prefix = `proposals/${proposalId}/`;
  for (const file of await proposalFiles(roots, location, proposalId)) {
    if (file.startsWith(prefix)) reserved.add(file.slice(prefix.length));
  }
  return reserved;
}

/** The containers of the other open proposals: space that the revision's new containers do not take. */
function reservedSpaceFor(
  proposalId: string,
  stored: readonly StoredProposal[],
): ReservedCreation[] {
  return stored
    .filter((s) => s.id !== proposalId)
    .flatMap((s) => reservedContainers(s.proposal));
}

/**
 * What a revision of the proposal reserves: the image files and the containers' space of the other open
 * proposals. `revise_proposal` and the preview over a proposal (`previewBatch`) use the same reserve, so
 * a new container lands where the revision puts it.
 */
export async function revisionReserve(
  roots: Roots,
  location: ProjectLocation,
  proposalId: string,
): Promise<{
  readonly reservedImages: Set<string>;
  readonly reservedContainers: ReservedCreation[];
}> {
  const { proposals } = await listStored(roots, location);
  return {
    reservedImages: await reservedFor(roots, location, proposalId, proposals),
    reservedContainers: reservedSpaceFor(proposalId, proposals),
  };
}

interface Computed {
  readonly summary: {
    readonly changed: readonly string[];
    readonly added: readonly string[];
    readonly dropped: readonly string[];
  };
  readonly view: Json;
}

/**
 * A proposal that brings a library package is revised over that package, as the preview over it is (decision 10 of
 * #4002): its components and fonts are read from the proposal folder. `withCatalog` gives the loaded project the catalog the
 * batch started from, for the revision's settle and the labels (the project's own when the proposal brings no package).
 */
function packageOver(roots: Roots, location: ProjectLocation, current: Proposal) {
  const packagePath = componentPath(current);
  let catalog: ComponentCatalog | undefined;
  const options: Pick<PrepareOptions, 'catalogFor' | 'packagePath'> =
    packagePath === undefined
      ? {}
      : {
          catalogFor: async (base) =>
            (catalog = await loadCatalog(roots, location.dir, base, packagePath)),
          packagePath,
        };
  return {
    options,
    /** The loaded project with the catalog the batch started from. */
    withCatalog: (loaded: LoadedProject): LoadedProject => ({
      ...loaded,
      catalog: catalog ?? loaded.catalog,
    }),
  };
}

async function compute(
  roots: Roots,
  location: ProjectLocation,
  now: () => number,
  args: ReviseArgs,
  current: Proposal,
  signal: AbortSignal | undefined,
): Promise<RevisionPlan<Computed> | RevisionStop<Computed>> {
  // Checked again on the proposal that `reviseStored` read under its lock, not only on the earlier snapshot.
  refuseMergeProposal(current, location);
  const drop = args.drop ?? [];
  const operations = args.operations ?? [];
  const over = packageOver(roots, location, current);
  const prepared = await prepareBatch(roots, location, operations, {
    now,
    signal,
    treeNodeLimit: MAX_WRITE_TREE_NODES,
    ...(await revisionReserve(roots, location, current.id)),
    ...over.options,
    startFrom: (project, catalog, people) => {
      const prep = prepareRevision(project, current, drop, { catalog, people });
      if (!prep.ok) throw toToolError(prep.error);
      return prep.proposed;
    },
  });
  const report = await batchReport(prepared, signal);
  const stop = (extra: Json): RevisionStop<Computed> => ({
    stop: {
      summary: { changed: [], added: [], dropped: [] },
      view: { ...report, ...extra },
    },
  });
  if (!prepared.valid) {
    return stop({
      revised: false,
      hint: 'nothing was written: fix the operations with errors and call revise_proposal again with the whole batch',
    });
  }
  if (prepared.result.packageFiles.size > 0) {
    throw new ToolError(
      'revise-unsupported',
      'a new or replaced library package does not fit in a revision: send it in a new proposal (propose_changes)',
    );
  }
  const { result } = prepared;
  const loaded = over.withCatalog(prepared.loaded);
  const revised = reviseProposal(loaded.project, current, {
    drop,
    ...(operations.length > 0 ? { after: result.project } : {}),
    at: new Date(now()).toISOString(),
    operations: storedOperations(operations),
    catalog: loaded.catalog,
    people: loaded.people,
  });
  if (!revised.ok) throw toToolError(revised.error);
  const labels = ProposalLabels.ofRefs(prepared.refs, new Refs(loaded));
  const { summary } = revised;
  const { warnings, design } = report;
  const created = createdRefs(prepared.refs, result);
  return {
    proposal: revised.proposal,
    images: result.imageFiles,
    iconPacks: proposalIconPackFiles(revised.proposal.changes),
    check: async () => {
      // The last point where a cancelled call can stop: once the write starts it ends.
      await checkpoint(signal);
      const text = await readMapping(roots, location.dir);
      if (text === null || sha256(text) !== prepared.baseHash) {
        throw new ToolError(
          'revision-conflict',
          'the project was changed by another process while the revision was being computed; reread and send again',
          { baseRevision: loaded.project.revision },
        );
      }
    },
    result: {
      summary,
      view: {
        counts: {
          changed: summary.changed.length,
          added: summary.added.length,
          dropped: summary.dropped.length,
        },
        changed: itemsOf(summary.changed, revised.proposal.changes, labels),
        added: itemsOf(summary.added, revised.proposal.changes, labels),
        dropped: itemsOf(summary.dropped, current.changes, labels),
        created,
        aliases: aliasesOf(created),
        ...(Array.isArray(warnings) && warnings.length > 0 ? { warnings } : {}),
        ...(design === undefined ? {} : { design }),
      },
    },
  };
}

/**
 * A merge proposal is reviewed by the person, never revised or superseded by the agent (`merge-proposal`).
 * `superseded` is the `propose_changes` call with `supersedes`: it would close the person's pending review.
 */
export function refuseMergeProposal(
  p: Proposal,
  location: ProjectLocation,
  action: 'revised' | 'superseded' = 'revised',
): void {
  if (p.merge === undefined) return;
  const finish = `after the review, ${mergeAddText(location.dir)}`;
  throw new ToolError(
    'merge-proposal',
    `a merge proposal is reviewed by the person; it is not ${action}`,
    {
      hint:
        action === 'revised'
          ? `tell the person to review it in the app; ${finish}. To drop it, use withdraw_proposal`
          : `tell the person to review it in the app; ${finish}. To propose something else, send a proposal without \`supersedes\``,
    },
  );
}

/** `revise_proposal`: validates, computes and (without `dryRun`) writes the revision in the same proposal. */
export async function reviseOnDisk(
  roots: Roots,
  now: () => number,
  resolved: ResolvedProposal,
  args: ReviseArgs,
  signal?: AbortSignal,
): Promise<Json> {
  refuseMergeProposal(resolved.stored.proposal, resolved.location);
  if ((args.drop?.length ?? 0) === 0 && (args.operations?.length ?? 0) === 0) {
    throw new ToolError(
      'invalid-arguments',
      'give `drop` (ids of changes to withdraw) or `operations` with at least one item',
    );
  }
  const { location, stored } = resolved;
  const dryRun = args.dryRun === true;
  const { proposal, result } = await reviseStored(
    roots,
    location,
    stored.id,
    !dryRun,
    (current) => compute(roots, location, now, args, current, signal),
  );
  if (proposal === null) return result.view;
  const refs = new ProposalRefs(location.name, resolved.all);
  return {
    revised: !dryRun,
    ...(dryRun ? { dryRun: true } : {}),
    proposal: {
      ref: refs.ref(proposal.id),
      id: proposal.id,
      title: proposal.title,
      status: proposal.status,
    },
    revision: proposal.revision,
    ...result.view,
    hint: 'the proposal is the same (same reference): the replaced and new changes go back to awaiting a decision from the user ("Revised" mark); the accepted and untouched ones did not change. The mapping.json was not changed. Tell the user and wait for the review to finish (get_proposal). With dryRun nothing is written.',
  };
}
