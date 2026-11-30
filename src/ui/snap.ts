import { t } from '../i18n';
import { showToast } from '../store/ui';
import type { EditorContextValue } from './EditorContext';
import { markingErrorMessage } from './labels';
import { messageText } from './modelMessage';

/** "Snap to anchor": snaps the marking and notifies: "Snapped", with warnings, or "Already snapped". */
export function snapMarking(editor: EditorContextValue, markingId: string): void {
  const { actions, review, ui } = editor;
  const before = review.derived.shownProject.peek();
  const result = actions.snapToAnchor(markingId);
  if (!result.ok) {
    showToast(ui, markingErrorMessage(result.error));
    return;
  }
  const [first] = result.value;
  if (first !== undefined) {
    showToast(
      ui,
      t('anchor.snappedWarnings', {
        count: result.value.length,
        first: messageText(first),
      }),
    );
    return;
  }
  const changed = review.derived.shownProject.peek() !== before;
  showToast(ui, t(changed ? 'anchor.snapped' : 'anchor.snapNothing'));
}
