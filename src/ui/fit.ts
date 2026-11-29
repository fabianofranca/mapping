import { t } from '../i18n';
import { projectIndex, type Project } from '../model';
import { showToast } from '../store/ui';
import type { EditorContextValue } from './EditorContext';
import { markingErrorMessage } from './labels';
import { messageText } from './modelMessage';

// "Fit to materialization" (stage #3136, decision 20): the Details button, the canvas menu item and the Incomplete
// window's "Fit all to materialization" call these, which show the result in a short notice. The pending item
// `size-differs` decides where they appear: the marking's stored size is not what the layout of its tree gives.

/** The marking in the project in view that has the pending item "size differs from its materialization". */
export function canFitMarking(editor: EditorContextValue, markingId: string): boolean {
  return editor.derived.sizeDiffers.value.has(markingId);
}

/** The markings of the project in view with the pending item, in project order. */
export function markingsToFit(editor: EditorContextValue): readonly string[] {
  const project = editor.review.derived.shownProject.value;
  if (project === null) return [];
  const differing = editor.derived.sizeDiffers.value;
  return project.markings.filter((m) => differing.has(m.id)).map((m) => m.id);
}

/** The marking still has a component that "does not fit" (the drawing's pending item). */
function stillOverflows(editor: EditorContextValue, markingId: string): boolean {
  const project: Project | null = editor.review.derived.shownProject.peek();
  if (project === null) return false;
  const issues = editor.derived.issues.peek();
  return (projectIndex(project).annotationsByMarking.get(markingId) ?? []).some((a) =>
    issues.get(a.id)?.some((issue) => issue.code === 'component-overflow'),
  );
}

/**
 * Fits the tree of the marking to its materialization and notifies: "Fitted to the materialization", "Fitted with N
 * warnings: …" or "Already the size of its materialization". "Already" never shows on a component that still does
 * not fit: it says what is left. One undo entry.
 */
export function fitMarking(editor: EditorContextValue, markingId: string): void {
  const { actions, review, ui } = editor;
  const before = review.derived.shownProject.peek();
  const result = actions.fitToMaterialization([markingId]);
  if (!result.ok) {
    showToast(ui, markingErrorMessage(result.error));
    return;
  }
  const warnings = result.value;
  const changed = review.derived.shownProject.peek() !== before;
  const [first] = warnings;
  if (first !== undefined) {
    showToast(
      ui,
      t('fit.doneWarnings', { count: warnings.length, first: messageText(first) }),
    );
  } else if (stillOverflows(editor, markingId)) {
    showToast(ui, t('fit.stillOverflow'));
  } else {
    showToast(ui, t(changed ? 'fit.done' : 'fit.nothing'));
  }
}

/** "Fit all to materialization": every marking with the pending item, in one undo entry. */
export function fitAllMarkings(editor: EditorContextValue): void {
  const { actions, ui } = editor;
  const ids = markingsToFit(editor);
  if (ids.length === 0) return;
  const result = actions.fitToMaterialization(ids);
  if (!result.ok) {
    showToast(ui, markingErrorMessage(result.error));
    return;
  }
  const [first] = result.value;
  // Count what the action really fixed: a tree clamped by the image edge can keep the item.
  const fixed = ids.length - markingsToFit(editor).length;
  if (fixed <= 0) {
    showToast(ui, t('fit.nothing'));
    return;
  }
  showToast(
    ui,
    first === undefined
      ? t('fit.allDone', { count: fixed })
      : t('fit.doneWarnings', { count: result.value.length, first: messageText(first) }),
  );
}
