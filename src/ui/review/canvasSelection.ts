import {
  isRecord,
  projectIndex,
  proposalIndex,
  type Change,
  type Project,
  type Proposal,
  type ReviewTarget,
} from '../../model';
import {
  openFullOutside,
  revealItem,
  shownByPerspective,
  type RevealSession,
} from '../../store/reveal';
import type { ReviewState } from '../../store/review';
import type { PageState } from '../../store/pages';
import type { PerspectiveState } from '../../store/perspectives';
import type { Selection } from '../../store/ui';

// The canvas selection that corresponds to a review level: a single function for the Details
// panel (`ReviewPanel`) and for the sync with the canvas (`useReviewSync`).

/**
 * The review item on the canvas: the marking, or the arrow (v13; the ids share the space),
 * whether it is from the project in view (of any page) or created by the proposal.
 */
function itemSelection(
  review: Pick<ReviewState, 'derived'>,
  id: string,
): NonNullable<Selection> {
  // Every page: the item may be on a page that is not the open one (it opens when selected). The
  // open perspective clips the shown project, so the preview (which it does not clip) answers too.
  const shown = review.derived.shownAcrossPages.peek();
  const preview = review.derived.preview.peek()?.project ?? null;
  const isArrow =
    (shown !== null && projectIndex(shown).arrows.has(id)) ||
    (preview !== null && projectIndex(preview).arrows.has(id)) ||
    review.derived.proposal
      .peek()
      ?.changes.some((c) => c.entity === 'arrow' && c.entityId === id) === true;
  return { kind: isArrow ? 'arrow' : 'marking', id };
}

function changeSelection(
  review: Pick<ReviewState, 'derived'>,
  id: string,
): Selection | undefined {
  const proposal = review.derived.proposal.peek();
  const c = proposal ? proposalIndex(proposal).changes.get(id) : undefined;
  if (c?.markingId) return itemSelection(review, c.markingId);
  if (c?.imageId) return { kind: 'image', id: c.imageId };
  return undefined;
}

/** Canvas selection that corresponds to a review level (`undefined`: no change). */
export function canvasSelectionOf(
  review: Pick<ReviewState, 'derived'>,
  target: ReviewTarget | null,
): Selection | undefined {
  if (!target?.id) return undefined;
  switch (target.level) {
    case 'item':
      return itemSelection(review, target.id);
    case 'image':
      return { kind: 'image', id: target.id };
    case 'change':
      return changeSelection(review, target.id);
    default:
      return undefined;
  }
}

/** The `pageId` a created or removed root, or a page change, carries in its values. */
function carriedPage(c: Change): string | undefined {
  for (const value of [c.to, c.from]) {
    if (isRecord(value) && typeof value.pageId === 'string') return value.pageId;
  }
  return undefined;
}

/** The container a created marking sits in (its creation change says it), or `undefined`. */
function createdIn(c: Change): string | undefined {
  return isRecord(c.to) && typeof c.to.containerId === 'string'
    ? c.to.containerId
    : undefined;
}

/**
 * The page a created item gets from the changes that create it: its own creation carries the
 * `pageId` of a root, and a marking inside a created container takes the container's (PG4-a).
 */
function createdPageOf(
  proposal: Proposal,
  itemId: string,
  depth = 0,
): string | undefined {
  if (depth > 4) return undefined;
  const creation = proposal.changes.find(
    (c) => c.kind === 'create' && c.entityId === itemId && c.field === null,
  );
  if (!creation) return undefined;
  const own = carriedPage(creation);
  if (own !== undefined) return own;
  const container = createdIn(creation);
  return container === undefined
    ? undefined
    : createdPageOf(proposal, container, depth + 1);
}

/** The page of the item in `project`, or `undefined` when `project` does not have it. */
function pageIn(project: Project | null, itemId: string): string | undefined {
  return project ? projectIndex(project).pageOf.get(itemId) : undefined;
}

/**
 * The page where a review item is, in the view being shown (stage #883, PG4, decision 16): the Current
 * view has an item moved by a page change on its origin page, the Proposed view on its destination.
 * An item that only the proposal creates is not in the Current view: the `pageId` of its creation (or
 * of the container it is created in) answers, and so does the one the target change carries.
 * `undefined` when the item is on no page (a change of the page list, a new image on the first page
 * of a view that lacks it).
 */
export function reviewPageOf(
  review: Pick<ReviewState, 'derived'>,
  target: ReviewTarget | null,
  itemId: string,
): string | undefined {
  // The open perspective may hide the item from the project shown: the preview, which it does not
  // clip, still knows its page.
  const found =
    pageIn(review.derived.shownAcrossPages.peek(), itemId) ??
    pageIn(review.derived.proposedProject.peek(), itemId);
  if (found !== undefined) return found;
  const proposal = review.derived.proposal.peek();
  if (!proposal) return undefined;
  const created = createdPageOf(proposal, itemId);
  if (created !== undefined) return created;
  const change =
    target?.level === 'change' && target.id
      ? proposalIndex(proposal).changes.get(target.id)
      : undefined;
  return change ? carriedPage(change) : undefined;
}

/**
 * Opens the page of the review item before it is selected and, when the open perspective of the
 * project shown does not show the item on that page, the Completa (with the `outside` notice;
 * stage #2802, PP4, decision 10). A page the proposal itself creates opens in the Proposed view
 * (the page state knows the preview's pages, stage #2177, PF3); in the Current view it does not
 * exist and the page stays where it is.
 */
export function revealReviewItem(
  session: RevealSession & {
    readonly page: Pick<PageState, 'setProposed'>;
    readonly perspective: Pick<PerspectiveState, 'setProposed'>;
  },
  review: Pick<ReviewState, 'derived'>,
  target: ReviewTarget | null,
  itemId: string,
): void {
  const pageId = reviewPageOf(review, target, itemId);
  if (pageId === undefined) {
    revealItem(session, itemId);
    return;
  }
  // The page and perspective states get the preview here too, so the reveal does not depend on
  // which effect (this one or the review's) ran first when the review opens at a saved selection.
  const proposed = review.derived.proposedProject.peek();
  session.page.setProposed(proposed);
  session.perspective.setProposed(proposed);
  if (pageId !== session.page.openId()) session.page.open(pageId);
  const project = proposed ?? session.store.committed.peek();
  const openId = session.perspective.openId();
  if (project === null || openId === null) return;
  // An item the view being shown lacks (a creation in the Current view) is not hidden by the perspective.
  if (pageIn(project, itemId) === undefined) return;
  if (!shownByPerspective(project, openId, pageId, itemId)) {
    openFullOutside(session.perspective, project, openId, true);
  }
}
