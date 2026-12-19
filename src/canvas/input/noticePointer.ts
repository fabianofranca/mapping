// Hover and click on a notice pill (stage #5127, LM7, decision 37). Outside `PointerInput`, as `layerMarkerPointer.ts`
// is: it reads the pill under the point and writes only to the UI state (the dialog's request); the selection stays.
import { t } from '../../i18n';
import type { EditorUi, NoticeRequest } from '../../store/ui';
import type { Point } from '../viewport';

/** What the controller says about the pill under a point: the request a click would raise, and the hover message. */
export interface NoticeTarget extends NoticeRequest {
  readonly message: string;
}

/** Finds the pill under a canvas point (`null` if none). */
export type NoticeFinder = (c: Point) => NoticeTarget | null;

/**
 * The hover text: the message and, below it, "Click to dismiss". In a read-only project or in a review (`canDismiss`
 * false) only the message: the click does nothing there.
 */
export function noticeHint(target: NoticeTarget, canDismiss: boolean): string {
  return canDismiss ? `${target.message}\n${t('notice.hint.dismiss')}` : target.message;
}

/**
 * The click at `c` (canvas): asks to confirm the dismissal of the pill under it. `true` if it consumed the click (also
 * when it only reads the message). The caller has already ruled out a handle of the selection, which wins.
 */
export function tapNotice(
  ui: EditorUi,
  find: NoticeFinder | undefined,
  c: Point,
  canDismiss: boolean,
): boolean {
  const target = find?.(c) ?? null;
  if (target === null) return false;
  if (canDismiss) ui.pendingNotice.value = { key: target.key, dismiss: target.dismiss };
  return true;
}
