import { t } from '../i18n';
import {
  drawingAxesOf,
  type DrawingModeMap,
  type Project,
  type UndeclaredDrawingMode,
} from '../model';
import { showToast, type EditorUi } from '../store/ui';
import {
  cyclable,
  nextViewEntry,
  projectEntryOf,
  viewEntryOf,
  viewWithEntry,
  type ViewDrawingMode,
} from '../store/viewDrawingMode';

/** The axis that `modes` of a specialization stands for. */
export const MODE_AXIS = 'mode';

/** The axes that the applied specializations declare (`tokens.axes`, or `tokens.modes` as the axis `mode`). */
export function declaredDrawingAxes(
  project: Project,
): ReadonlyMap<string, readonly string[]> {
  return drawingAxesOf(project.specializations.map((s) => s.spec?.tokens));
}

/** Label of an axis: the `mode` axis keeps "Drawing mode", another one shows its name. */
export function axisLabel(axis: string): string {
  return axis === MODE_AXIS ? t('drawingMode.label') : axis;
}

/**
 * The axes to list: the declared ones, plus an axis the map stores that nothing declares (so its
 * undeclared entry can be seen and replaced). Each with its declared entries.
 */
export function listedAxes(
  project: Project,
  ...stored: ReadonlyArray<DrawingModeMap | null | undefined>
): ReadonlyMap<string, readonly string[]> {
  const out = new Map(declaredDrawingAxes(project));
  for (const map of stored) {
    for (const axis of Object.keys(map ?? {})) if (!out.has(axis)) out.set(axis, []);
  }
  return out;
}

/** An undeclared (axis, entry) as text: just the entry on the `mode` axis, `axis: entry` on another. */
export function undeclaredModeText(u: UndeclaredDrawingMode): string {
  return u.axis === MODE_AXIS ? drawingModeLabel(u.entry) : `${u.axis}: ${u.entry}`;
}

/** Label of a drawing mode: `light`/`dark` come from `t()`; another mode appears as declared. */
export function drawingModeLabel(mode: string): string {
  if (mode === 'light') return t('drawingMode.light');
  if (mode === 'dark') return t('drawingMode.dark');
  return mode;
}

// The person's view of the drawing mode (stage #4347, decisions 18 and 19): the texts of the toolbar
// button, its tooltip and the shortcut's toast, over the axes the person can choose on.

/** The entries joined for a label: one axis shows its entry, several show them separated by " · ". */
function joinedEntries(
  p: Project,
  entryOf: (axis: string) => string | undefined,
): string {
  return [...cyclable(p).keys()]
    .map((axis) => drawingModeLabel(entryOf(axis) ?? ''))
    .join(' · ');
}

/** What the person sees now, as the button's value (empty when there is nothing to choose). */
export function viewValueText(p: Project, view: ViewDrawingMode): string {
  return joinedEntries(p, (axis) => viewEntryOf(p, view, axis));
}

/** The project's default, in the same shape as `viewValueText`. */
export function projectValueText(p: Project): string {
  return joinedEntries(p, (axis) => projectEntryOf(p, axis));
}

/** The toast after a shortcut press: "<axis> <entry>", or only "<entry>" on the `mode` axis. */
export function drawingViewToast(axis: string, entry: string): string {
  const value = drawingModeLabel(entry);
  return t('drawingView.toast', {
    value: axis === MODE_AXIS ? value : `${axis} ${value}`,
  });
}

/**
 * Alt+M / Alt+Shift+M: moves the person's view one entry along (decision 19) and says where it went.
 * It only touches the UI state: nothing is written and nothing enters undo.
 */
export function cycleDrawingView(
  ui: EditorUi,
  project: Project | null,
  step: 1 | -1,
): void {
  if (project === null) return;
  const next = nextViewEntry(project, ui.viewDrawingMode.peek(), step);
  if (next === null) return;
  ui.viewDrawingMode.value = viewWithEntry(
    project,
    ui.viewDrawingMode.peek(),
    next.axis,
    next.entry,
  );
  showToast(ui, drawingViewToast(next.axis, next.entry));
}
