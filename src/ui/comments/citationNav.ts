import {
  annotationsOf,
  projectIndex,
  type CitationTarget,
  type Project,
} from '../../model';
import type { RevealTarget } from '../../store/reveal';
import { fieldLocation, isTableField } from '../../store/tableWindow';
import { selectThread } from '../../store/threadUi';
import { expandSections, goToAnnotation } from '../../store/ui';
import type { EditorContextValue } from '../EditorContext';
import { openReviewIn } from '../review/useReviewCommands';
import { navigateTo } from '../pageNavigation';
import { openTableAt } from '../table/tableFocus';

// Click on a citation chip (Comments stage, CM5): leads to the target reusing what the
// rest of the app already does (selection, go to the annotation, pick the thread, open the review).

type PartTarget = Extract<CitationTarget, { kind: 'field' | 'entry' | 'row' }>;

/** A layer's chip opens its card in Details when the selected item has one; otherwise it does nothing. */
function goToLayer(editor: EditorContextValue, project: Project, id: string): void {
  const { ui } = editor;
  const selected = ui.selection.peek();
  if (selected === null || selected.kind === 'image') return;
  if (annotationsOf(project, selected.id, id).length === 0) return;
  expandSections(ui, [{ kind: 'annotations' }, { kind: 'layer', id }]);
}

/**
 * Field focuses the annotation's field; a row of a `table` field opens the Table window at the
 * row, and any other row focuses the field; the pair only the annotation.
 */
function goToPart(
  editor: EditorContextValue,
  project: Project,
  target: PartTarget,
): void {
  const annotation = projectIndex(project).annotations.get(target.annotationId);
  if (!annotation) return;
  // A row of a `table` field lives in the Table window (decision 14 of #4118).
  if (target.kind === 'row' && isTableField(project, annotation.id, target.key)) {
    openTableAt(
      editor,
      project,
      { ...fieldLocation(annotation.id, target.key), rowId: target.rowId },
      null,
    );
    return;
  }
  const field = target.kind === 'entry' ? null : target.key;
  goToAnnotation(editor.ui, annotation, field, project);
}

function goToItem(
  editor: EditorContextValue,
  project: Project,
  target: Extract<
    CitationTarget,
    { kind: 'marking' | 'container' | 'arrow' | 'annotation' }
  >,
): void {
  const { ui } = editor;
  if (target.kind === 'annotation') {
    const annotation = projectIndex(project).annotations.get(target.id);
    if (annotation) goToAnnotation(ui, annotation, null, project);
    return;
  }
  ui.selection.value = {
    kind: target.kind === 'container' ? 'image' : target.kind,
    id: target.id,
  };
}

function goToThread(editor: EditorContextValue, project: Project, id: string): void {
  const thread = editor.session.threads.list.peek().find((th) => th.id === id);
  if (!thread) return;
  // Opens the Conversation window, wherever the chip was clicked (e.g. "from the conversation"
  // in Proposals).
  selectThread(editor.ui, project, thread);
}

/** The target of a citation as `revealTarget` takes it (the thread goes through its anchor). */
function revealTargetOf(
  editor: EditorContextValue,
  target: CitationTarget,
): RevealTarget {
  if (target.kind !== 'thread') return target;
  const thread = editor.session.threads.list.peek().find((th) => th.id === target.id);
  return thread?.anchor ?? target;
}

/**
 * Goes to the cited target: marking, container and arrow are selected; annotation, field, pair and
 * row take focus to the annotation (and the field); the
 * thread is picked and the proposal opens in review. A target that no longer exists does nothing.
 * An item on another page opens the page first (and the Completa, if the perspective hides it): the
 * project in view is read after that, so it already has the item.
 */
export function goToCitation(editor: EditorContextValue, target: CitationTarget): void {
  if (target.kind === 'proposal') {
    openReviewIn(editor, target.id);
    return;
  }
  navigateTo(editor, revealTargetOf(editor, target), () => {
    const project = editor.review.derived.shownProject.peek();
    if (project) goTo(editor, project, target);
  });
}

function goTo(
  editor: EditorContextValue,
  project: Project,
  target: CitationTarget,
): void {
  switch (target.kind) {
    case 'layer':
      return goToLayer(editor, project, target.id);
    case 'thread':
      return goToThread(editor, project, target.id);
    case 'field':
    case 'entry':
    case 'row':
      return goToPart(editor, project, target);
    case 'proposal':
      return;
    default:
      return goToItem(editor, project, target);
  }
}
