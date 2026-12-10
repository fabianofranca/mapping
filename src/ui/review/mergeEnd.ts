import type { Proposal } from '../../model';
import { useProjectHistory } from '../history/useMergeInProgress';
import { isMergeProposal } from './mergeText';

// Where a merge proposal's git merge stands, read from the History state (stage #4763, GWF2, G1 to
// G3): `in-progress` is the app's own merge that names this proposal (Commit merge… finishes it);
// `concluded` is no merge at all in the repository (committed here, in the terminal, or discarded),
// so the proposal no longer applies; `unknown` is everything else (no History, a merge started in
// the terminal, an ordinary proposal): the terminal sentence stays.

export type MergeEnd = 'in-progress' | 'concluded' | 'unknown';

export function useMergeEnd(p: Proposal | null): MergeEnd {
  const history = useProjectHistory();
  if (p === null || !isMergeProposal(p) || history === null) return 'unknown';
  if (history.connection.value.status !== 'ready') return 'unknown';
  const merge = history.mergeInProgress.value;
  if (merge === null) return 'concluded';
  return merge.ownMerge && merge.proposalId === p.id ? 'in-progress' : 'unknown';
}
