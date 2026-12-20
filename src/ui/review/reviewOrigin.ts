import { RESTORE_PROPOSAL_PREFIX } from '../../store/historyRestore';

// Where a review came from (stage #5229, D16): an agent proposal, a git merge, a History
// comparison or "Restore this version". One pure helper decides it; every vocabulary, control and
// filter choice of the review reads it, and no component tests proposal ids on its own.

export type ReviewOrigin = 'agent' | 'merge' | 'history' | 'restore';

/** The ids of the proposals the app itself writes: `history-<a>-<b>` and `restore-<7 hex>`. */
const HISTORY_ID = /^history-/;

/**
 * The origin of a review: the `merge` marker is a merge; `history-…` (`src/store/historySession.ts`) a
 * History comparison; `restore-…` (`src/model/restoreProposal.ts`) a restore; anything else is an
 * agent's proposal.
 */
export function reviewOrigin(
  p: { readonly id: string; readonly merge?: unknown } | null | undefined,
): ReviewOrigin {
  if (p === null || p === undefined) return 'agent';
  if (p.merge !== undefined) return 'merge';
  if (HISTORY_ID.test(p.id)) return 'history';
  if (p.id.startsWith(RESTORE_PROPOSAL_PREFIX)) return 'restore';
  return 'agent';
}
