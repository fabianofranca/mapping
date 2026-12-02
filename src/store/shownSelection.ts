import type { ReadonlySignal } from '@preact/signals';
import type { Project } from '../model';
import type { ReviewState } from './review';
import { reviewSide } from './derived';
import { resolveSelection, type ResolvedSelection, type Selection } from './ui';

// The selection resolved against the project in view (`review.derived.shownProject`): in
// the review's Proposed view, the item of a rejected creation is no longer in the "how it
// would look", but is still selected (the Details show it with "The creation was
// rejected"); the breadcrumb, the status bar and the cleanup after reloading then resolve
// it by the "how it would look" without the decisions. In the Both view, a live removed item
// (drawn faded and selectable, stage #3206, RV4) is no longer in the "how it would look" either:
// it resolves by the committed project. In the Before and After views and outside the review,
// only the project in view (the creation does not exist in Before yet: "Nothing selected").

type ReviewSource = Pick<ReviewState, 'derived' | 'view' | 'proposalId'>;

/** The project in which the selection exists (the one in view; otherwise, the preview without
 * decisions); `null` if in none. */
export function selectionProject(
  review: ReviewSource,
  selection: Selection,
  peek = false,
): Project | null {
  const d = review.derived;
  const read = <T>(signal: ReadonlySignal<T>): T => (peek ? signal.peek() : signal.value);
  const shown = read(d.shownProject);
  if (resolveSelection(shown, selection)) return shown;
  if (read(review.proposalId) === null) return null;
  const view = read(review.view);
  if (reviewSide(view) !== 'proposed') return null;
  const full = read(d.fullPreview);
  if (resolveSelection(full, selection)) return full;
  const committed = view === 'both' ? read(d.committedProject) : null;
  return resolveSelection(committed, selection) ? committed : null;
}

/** The selection resolved by the project in view, with the preview without decisions in the
 * Proposed view. */
export function resolveShownSelection(
  review: ReviewSource,
  selection: Selection,
  peek = false,
): ResolvedSelection {
  return resolveSelection(selectionProject(review, selection, peek), selection);
}
