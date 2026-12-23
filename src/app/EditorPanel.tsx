import { useEffect } from 'preact/hooks';
import type { ProjectContainer } from '../model';
import {
  existingItems,
  resolveSelection,
  selectedItems,
  type AnnotationLocation,
} from '../store/ui';
import {
  enterBottomReview,
  enterChangesReviewLayout,
  leaveBottomReview,
  leaveChangesReviewLayout,
} from '../store/toolWindows';
import { useEditor } from '../ui/EditorContext';
import { ArrowPanel } from '../ui/ArrowPanel';
import { MarkingPanel } from '../ui/MarkingPanel';
import { MultiSelectionPanel } from '../ui/MultiSelectionPanel';
import { SelectionPanel } from '../ui/SelectionPanel';
import { isChangesReview } from '../ui/review/useReviewCommands';
import { ReviewPanel } from '../ui/review/ReviewPanel';
import { ReviewReturnNotice } from '../ui/review/ReviewReturnNotice';
import type { EditorDialogs } from './useEditorDialogs';

export interface EditorPanelProps {
  readonly busy: boolean;
  readonly dialogs: EditorDialogs;
  readonly onReplace: (image: ProjectContainer) => void;
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}

/**
 * A merge or restore review of the live project shows the Changes window on the left (stage #5229,
 * RV6, D37; stage #5731, decision 41): it takes the column and closes the bottom panel when the
 * review opens, and gives both back when the review closes. Leaving Details with the review still
 * open leaves them as they are; a review that closes with Details hidden is seen by `useReviewSync`.
 */
function useChangesReviewLayout(): void {
  const { review } = useEditor();
  const inChanges = isChangesReview(review.derived.proposal.value);
  useEffect(() => {
    if (!inChanges) return;
    enterChangesReviewLayout();
    enterBottomReview();
    return () => {
      if (isChangesReview(review.derived.proposal.peek())) return;
      leaveChangesReviewLayout();
      leaveBottomReview();
    };
  }, [inChanges, review]);
}

/** Details: the window on the right, with the way back to a review that was left at the top. */
export function EditorPanel(props: EditorPanelProps) {
  useChangesReviewLayout();
  return (
    <>
      <ReviewReturnNotice />
      <EditorPanelBody {...props} />
    </>
  );
}

function EditorPanelBody({
  busy,
  dialogs,
  onReplace,
  onGoToAnnotation,
}: EditorPanelProps) {
  const { store, ui, display, review } = useEditor();
  // The project in view: outside the review, the confirmed one (the panel fields update when
  // the gesture is released, not during); in the review, what the Current/Proposed view shows.
  const project = review.derived.shownProject.value;
  if (!project) return null;

  // Reviewing a proposal: the item's normal panel, read-only, with the markers (or the
  // selected level with the changes, in the proposal and in the Project group).
  if (review.proposalId.value !== null) {
    return (
      <div class="tab-panel">
        <ReviewPanel onGoToAnnotation={onGoToAnnotation} />
      </div>
    );
  }
  const openSettings = () => dialogs.show({ kind: 'settings' });
  const readOnly = store.locked.value;
  // View: content stays editable, structure is Edit-only (stage #3181, decision 21).
  const editOnly = !ui.editing.value;
  const items = existingItems(project, selectedItems(ui));
  if (items.length > 1) {
    return (
      <div class="tab-panel">
        <MultiSelectionPanel
          project={project}
          items={items}
          readOnly={readOnly || busy}
          editOnly={editOnly}
          onDelete={dialogs.requestDeleteItems}
        />
      </div>
    );
  }
  const selected = resolveSelection(project, ui.selection.value);
  const selectedImage = selected?.kind === 'image' ? selected.image : null;

  return (
    <div class="tab-panel">
      {selected?.kind === 'marking' ? (
        <MarkingPanel
          key={selected.marking.id}
          project={project}
          marking={selected.marking}
          image={selected.image}
          readOnly={readOnly || busy}
          editOnly={editOnly}
          onDelete={dialogs.requestDeleteMarking}
          onGoToAnnotation={onGoToAnnotation}
          onOpenSettings={openSettings}
        />
      ) : selected?.kind === 'arrow' ? (
        <ArrowPanel
          key={selected.arrow.id}
          project={project}
          arrow={selected.arrow}
          readOnly={readOnly || busy}
          editOnly={editOnly}
          onDelete={dialogs.requestDeleteArrow}
          onGoToAnnotation={onGoToAnnotation}
          onOpenSettings={openSettings}
        />
      ) : (
        <SelectionPanel
          image={selectedImage}
          project={project}
          display={
            selectedImage?.file ? display.images.value.get(selectedImage.file) : undefined
          }
          readOnly={readOnly}
          editOnly={editOnly}
          busy={busy}
          onReplace={onReplace}
          onDelete={dialogs.requestDeleteImage}
          onOpenSettings={openSettings}
        />
      )}
    </div>
  );
}
