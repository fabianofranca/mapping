import type { Proposal } from '../../model';
import { useProjectHistory } from '../history/useMergeInProgress';
import { isMergeProposal } from './mergeText';

// Where a merge proposal's git merge stands, read from the History state (stage #4763, GWF2, G1 to
// G3): `in-progress` is the app's own merge that names this proposal (Commit merge… finishes it);
// `concluded` is a merge that named this proposal and is not in progress any more (committed here, in
// the terminal, or discarded), so the proposal no longer applies; `unknown` is everything else (no History, a merge started in
// the terminal, an ordinary proposal): the terminal sentence stays.

export type MergeEnd = 'in-progress' | 'concluded' | 'unknown';

export function useMergeEnd(p: Proposal | null): MergeEnd {
  const history = useProjectHistory();
  if (p === null || !isMergeProposal(p) || history === null) return 'unknown';
  if (history.connection.value.status !== 'ready') return 'unknown';
  const merge = history.mergeInProgress.value;
  // Only a merge this History saw in progress and then end: with none seen (a rebase, a cherry-pick or
  // a stash apply of the merge driver leave no `MERGE_HEAD`) the proposal still applies.
  if (merge === null)
    return history.endedMerges.value.has(p.id) ? 'concluded' : 'unknown';
  return merge.ownMerge && merge.proposalId === p.id ? 'in-progress' : 'unknown';
}
