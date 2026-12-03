import type { ReviewState } from './review';

/**
 * Selects the first item a History comparison changes (stage #3219, CL1): "Changes in this commit"
 * opens on what the commit created or changed instead of on the proposal level. Returns `false`
 * when no changed marking is found (the review stays where it is).
 */
export function selectFirstChangedItem(review: ReviewState): boolean {
  const tree = review.derived.tree.peek();
  const proposal = review.derived.proposal.peek();
  if (!tree || !proposal) return false;
  const change = proposal.changes.find(
    (c) => c.entity === 'marking' && tree.nodes.has(`item:${c.entityId}`),
  );
  if (!change) return false;
  review.select({ level: 'item', id: change.entityId });
  return true;
}
