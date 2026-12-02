import type { Change, Proposal } from '../../model';
import type { ChangeSituation } from '../../store/derived';

// What a removal says about itself in the review (decision 9 of #3206, bug #3204): the "Will
// be removed" flag describes a pending effect, so it shows only while the removal can still
// happen; an applied, accepted one reads "Removed"; a rejected one (or one of a closed
// proposal that never applied) has no removal flag.

export type RemovalFlag = 'pending' | 'removed' | null;

/** The flag of a removal: pending, removed (applied) or none. */
export function removalFlag(
  change: Change | null,
  proposal: Proposal | null,
  situation: ReadonlyMap<string, ChangeSituation>,
): RemovalFlag {
  if (change?.kind !== 'remove' || !proposal) return null;
  if (situation.get(change.id)?.applied === true) {
    return proposal.decisions[change.id]?.state === 'accepted' ? 'removed' : null;
  }
  if (proposal.decisions[change.id]?.state === 'rejected') return null;
  return proposal.status === 'open' ? 'pending' : null;
}

/** "Accepting also removes" shows only while the decision can still be taken. */
export function removalListShown(
  change: Change | null,
  proposal: Proposal | null,
  situation: ReadonlyMap<string, ChangeSituation>,
): boolean {
  if (change?.kind !== 'remove' || !proposal) return false;
  return proposal.status === 'open' && situation.get(change.id)?.applied !== true;
}
