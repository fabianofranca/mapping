import type { MergeKept, MergeResult } from './projectMerge';
import {
  PROPOSAL_FORMAT,
  PROPOSAL_MERGE_FORMAT_VERSION,
  type Proposal,
} from './proposal';

// The merge proposal (stage #3220, MG2, decisions 14 and 15): the proposal that the git merge
// driver writes with the conflicts of `mergeProjects`. Pure, without I/O: it runs in Node (the
// driver) and in the browser. It is an ordinary proposal plus the `merge` marker, written in the
// proposal `formatVersion` that carries it.

export interface MergeProposalArgs {
  /** Id of the proposal (folder name in `proposals/`). */
  readonly id: string;
  /** ISO 8601 creation date. */
  readonly createdAt: string;
}

/** What a kept item says in the description: the entity (and field) the merge left as ours. */
function keptLine(k: MergeKept): string {
  const what = k.entity === 'projectInfo' ? 'project info' : k.entity;
  const field = k.field === null ? '' : `, field ${k.field}`;
  const subject = k.entity === 'projectInfo' ? what : `${what} ${k.id}${field}`;
  return `Kept as ours, not reviewable here: ${subject}`;
}

/**
 * The merge proposal of a merge with conflicts: `baseRevision` is the merged project's revision, the changes
 * are the conflicts (ids `c1`…), `operations` is empty and `merge.kept` lists what stayed as ours. The
 * description lists the kept items in plain English, one per line (`null` with none).
 */
export function buildMergeProposal(
  result: Pick<MergeResult, 'project' | 'conflicts' | 'kept'>,
  args: MergeProposalArgs,
): Proposal {
  const lines = result.kept.map(keptLine);
  return {
    format: PROPOSAL_FORMAT,
    formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
    id: args.id,
    title: `Merge of mapping.json: ${result.conflicts.length} conflicting changes`,
    description: lines.length === 0 ? null : lines.join('\n'),
    origin: 'git merge',
    author: null,
    createdAt: args.createdAt,
    baseRevision: result.project.revision,
    supersedes: null,
    status: 'open',
    revision: 0,
    operations: [],
    changes: result.conflicts,
    decisions: {},
    notes: [],
    applied: {},
    merge: {
      kept: result.kept.map((k) => ({ entity: k.entity, id: k.id, field: k.field })),
    },
  };
}
