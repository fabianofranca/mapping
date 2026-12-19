// The generic canvas notice (stage #5127, LM7, decision 35): a dismissible pill over an item, with a glyph of its own, a
// short label and the message written by whoever created it. The arrival ("Came from <perspective>") is its only kind
// today; the next one adds an entry here and its source, with no schema change. Pure function over the arrival marks
// (which already hold the main-perspective rule), memoized by them and by the language: pan and zoom do not go through
// here. The renderer draws, the pointer reads where the pills are, the dialog runs `dismiss`.
import { t } from '../i18n';
import { locale } from '../store/settings';
import type { PerspectiveActions } from '../store/perspectiveActions';
import { PERSPECTIVE_PATHS } from '../utils/perspectiveGlyph';
import type { ArrivalMarks } from './arrivals';

/** The part of the perspective actions a notice may run. */
export type NoticeActions = Pick<PerspectiveActions, 'dismissArrival'>;

export interface CanvasNotice {
  /** Unique among the notices (`<kind>:<target id>`). */
  readonly key: string;
  readonly kind: 'arrival';
  /** The item (root) the pill sits on. */
  readonly targetId: string;
  /** The glyph's strokes on the 16px grid. */
  readonly glyph: readonly string[];
  /** The pill's short text. */
  readonly label: string;
  /** The hover text, written by whoever created the notice. */
  readonly message: string;
  /** Dismisses the notice (one undo entry). */
  readonly dismiss: (actions: NoticeActions) => void;
}

const NONE: readonly CanvasNotice[] = [];
const memo = new WeakMap<
  ArrivalMarks,
  { readonly locale: string; readonly list: readonly CanvasNotice[] }
>();

function compute(marks: ArrivalMarks): readonly CanvasNotice[] {
  return marks.badges.map(({ root, name }) => ({
    key: `arrival:${root}`,
    kind: 'arrival',
    targetId: root,
    glyph: PERSPECTIVE_PATHS,
    label: t('perspective.canvas.cameFrom', { name }),
    message: t('perspective.notice.arrival', { name }),
    dismiss: (actions) => {
      actions.dismissArrival(root);
    },
  }));
}

/** The notices of the drawn arrival marks (`null`: none). The same array while marks and language stay. */
export function canvasNotices(marks: ArrivalMarks | null): readonly CanvasNotice[] {
  if (!marks) return NONE;
  const lang = locale.peek();
  const hit = memo.get(marks);
  if (hit && hit.locale === lang) return hit.list;
  const list = compute(marks);
  memo.set(marks, { locale: lang, list });
  return list;
}
