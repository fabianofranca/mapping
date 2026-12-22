import { computed, signal, type Signal } from '@preact/signals';
import { useLayoutEffect, useMemo } from 'preact/hooks';
import { projectIndex, type Project, type ReviewTarget } from '../../model';
import { reviewSide, type ReviewView } from '../../store/derived';
import type { Selection } from '../../store/ui';
import type { DetailsExtension } from '../DetailsExtension';
import { useEditor } from '../EditorContext';
import { canvasSelectionOf } from './canvasSelection';
import { createOpenMark } from './ChangeMark';
import { createOpenFields, previousIds } from './FieldChange';
import { isMergeProposal } from './mergeText';
import { reviewExtension } from './reviewExtension';

// The item a review shows and the Details extension that goes with it (TW5, decision 16 of #4118):
// shared by the Details panel (`ReviewPanel`) and the Table window, so both draw the same marks,
// "New row" badges and removed-rows note over the project in view.

/** The item the panel shows and which project it comes from. */
export interface ShownItem {
  readonly kind: 'marking' | 'image';
  readonly id: string;
  /** The item is an arrow (v13): `kind` stays `marking` (the ids share the space and the level is the item). */
  readonly arrow: boolean;
  readonly project: Project;
  /**
   * Why the item comes from another project: it does not exist in the Proposed view (removed), it does
   * not exist yet in the current one (created) or its creation was rejected (not in the preview either).
   */
  readonly away: 'before' | 'after' | 'rejected' | null;
}

const has = (project: Project | null, sel: NonNullable<Selection>): boolean =>
  project !== null &&
  (sel.kind === 'image'
    ? projectIndex(project).containers.has(sel.id)
    : sel.kind === 'arrow'
      ? projectIndex(project).arrows.has(sel.id)
      : projectIndex(project).markings.has(sel.id));

/**
 * Where the item is: in the project in view; otherwise, on the Proposed side, in the current one (removed:
 * "Not in After", none in Both, where it is drawn) and, in Before, in the preview (created: "Not in Before"); then, in the Proposed view, in the whole proposed project
 * (an item on a page that is not open); lastly, in the "how it would look" without the decisions (a
 * rejected creation). `null` if it is nowhere (ReviewDetails shows the change).
 */
export function shownItem(
  sel: NonNullable<Selection>,
  view: ReviewView,
  shown: Project | null,
  other: () => Project | null,
  proposed: () => Project | null,
  full: () => Project | null,
): ShownItem | null {
  const at = (project: Project | null, away: ShownItem['away']): ShownItem | null =>
    project && has(project, sel)
      ? {
          kind: sel.kind === 'image' ? 'image' : 'marking',
          id: sel.id,
          arrow: sel.kind === 'arrow',
          project,
          away,
        }
      : null;
  return (
    at(shown, null) ??
    at(other(), view === 'before' ? 'before' : view === 'after' ? 'after' : null) ??
    (reviewSide(view) === 'proposed' ? at(proposed(), null) : null) ??
    at(full(), 'rejected')
  );
}

/** The level has no normal panel: Proposal, Project and Canvas, or a change without an item (layer, specialization, repository). */
function levelOnlyOf(
  target: ReviewTarget | null,
  fromTarget: Selection | undefined,
): boolean {
  if (target === null) return false;
  if (target.level === 'change') return fromTarget === undefined;
  return (
    target.level === 'proposal' || target.level === 'project' || target.level === 'canvas'
  );
}

/**
 * The item the open review shows: the canvas selection (or the one the review level names), looked up in
 * the project in view and, failing that, in the other side. `null` without a review, on a level with no
 * normal panel (Proposal, Project, Canvas, a change without an item) or with the item nowhere.
 */
export function useShownReviewItem(): ShownItem | null {
  const { review, ui, store } = useEditor();
  const d = review.derived;
  const target = review.selected.value;
  const view = review.view.value;
  const shown = d.shownProject.value;
  const current = store.committed.value;
  const fromTarget = canvasSelectionOf(review, target);
  const levelOnly = levelOnlyOf(target, fromTarget);
  // The canvas selection follows the level (`useReviewSync`) and can also be an item without
  // changes, which the level does not follow: it is what names the item.
  const sel = levelOnly ? null : (ui.selection.value ?? fromTarget ?? null);
  return sel
    ? shownItem(
        sel,
        view,
        shown,
        () =>
          reviewSide(view) === 'proposed' ? current : (d.preview.value?.project ?? null),
        () => d.proposedProject.value,
        () => d.fullPreview.value,
      )
    : null;
}

/** The Details extension of a shown item, with the signal that keeps the selected change's annotation in view. */
export interface ReviewItemExtension {
  /** `null` while the project is not loaded. */
  readonly ext: DetailsExtension | null;
  readonly reveal: Signal<string | null>;
  /** Which marker's popover is open (one at a time); the `OpenMarkContext` of the markers. */
  readonly openMark: ReturnType<typeof createOpenMark>;
  /** The changed fields whose previous value is open. */
  readonly openFields: ReturnType<typeof createOpenFields>;
  /** The item has a node in the review tree (something to decide). */
  readonly hasNode: boolean;
}

const NO_CONFLICTS: ReadonlySet<string> = new Set();

/**
 * The fields of a merge with no choice start open when their item is shown, and choosing does not close them
 * (stage #5731, decision 73).
 */
function useOpenUndecided(
  id: string | undefined,
  openFields: ReturnType<typeof createOpenFields>,
): void {
  const { review } = useEditor();
  const proposalId = review.proposalId.value;
  useLayoutEffect(() => {
    const d = review.derived;
    const proposal = d.proposal.peek();
    if (id === undefined || !proposal || !isMergeProposal(proposal)) return;
    const index = d.fieldIndex.peek();
    const annotations = index.annotationsOf.get(id) ?? [];
    const undecided = previousIds(index, [
      id,
      ...new Set(annotations.map((c) => c.entityId)),
    ]).filter(
      (x) =>
        d.conflictIds.peek().has(x) &&
        // A field with an unsaved edit reopens too, to show it (decision 81).
        (!proposal.decisions[x] || review.drafts.peek().has(x)),
    );
    openFields.value = new Set([...openFields.peek(), ...undecided]);
  }, [review, proposalId, id, openFields]);
}

/** `null` item (no review, nothing shown): no extension. */
export function useReviewItemExtension(item: ShownItem | null): ReviewItemExtension {
  const { review, store } = useEditor();
  const d = review.derived;
  const index = d.fieldIndex.value;
  const incoming = d.incomingIndex.value;
  const tree = d.tree.value;
  const current = store.committed.value;
  const view = review.view.value;
  const kind = item?.kind;
  const id = item?.id;
  const project = item?.project;
  const level = kind === 'image' ? 'image' : 'item';
  const hasNode = id !== undefined && tree?.nodes.has(`${level}:${id}`) === true;
  // The annotation of the selected change, which the "show more" must not leave out.
  const reveal = useMemo(() => signal<string | null>(null), []);
  const openMark = useMemo(createOpenMark, []);
  const openFields = useMemo(createOpenFields, []);
  useOpenUndecided(id, openFields);
  const mergeConflicts = useMemo(
    () =>
      computed(() =>
        isMergeProposal(d.proposal.value) ? d.conflictIds.value : NO_CONFLICTS,
      ),
    [d],
  );
  const ext = useMemo(
    () =>
      current && kind && id !== undefined && project
        ? reviewExtension({
            kind,
            id,
            project,
            current,
            index,
            incoming,
            view,
            onShowCurrent: () => review.setView('before'),
            proposal: d.proposal,
            hasNode,
            reveal,
            full: () => d.fullPreview.value,
            mergeConflicts,
          })
        : null,
    [
      kind,
      id,
      project,
      current,
      index,
      incoming,
      view,
      review,
      d.proposal,
      d.fullPreview,
      hasNode,
      reveal,
      mergeConflicts,
    ],
  );
  return { ext, reveal, hasNode, openMark, openFields };
}
