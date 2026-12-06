import { useComputed } from '@preact/signals';
import { t } from '../i18n';
import type { Project } from '../model';
import { resolveSelection } from '../store/ui';
import {
  VIEW_DRAWING_START,
  cyclable,
  projectEntryOf,
  viewEntryOf,
  viewWithEntry,
} from '../store/viewDrawingMode';
import { DrawingModeMenu } from '../ui/DrawingModeMenu';
import {
  drawingModeLabel,
  axisLabel,
  projectValueText,
  viewValueText,
} from '../ui/drawingModes';
import { useEditor } from '../ui/EditorContext';
import { imageLabel } from '../ui/labels';
import { SHORTCUT_LABELS } from './shortcuts';

// The "Drawing: <value> ▾" button of the main bar (stage #4347, decision 18): picks, only for this person
// and in this browser, the drawing mode the canvas shows. It moves `ui.viewDrawingMode` and nothing else:
// no store action, no undo entry, no write to `mapping.json`.

/**
 * The container of the primary selection (the selected container, or the one of the selected marking)
 * and the axes it pins, for the popover's notes. `null` when nothing selected sits in a container.
 */
function selectedPins(
  project: Project,
  selection: Parameters<typeof resolveSelection>[1],
): { readonly name: string; readonly pins: Readonly<Record<string, string>> } | null {
  const current = resolveSelection(project, selection);
  const image =
    current?.kind === 'image'
      ? current.image
      : current?.kind === 'marking'
        ? current.image
        : null;
  if (image === null || image === undefined) return null;
  return { name: imageLabel(image), pins: image.drawingMode ?? {} };
}

export function DrawingViewButton() {
  const { ui, review } = useEditor();
  // The project in view (the review's Proposed view reads the proposal's specializations and default).
  const shown = review.derived.shownProject;
  const state = useComputed(() => {
    const project = shown.value;
    return project === null ? null : { project, axes: cyclable(project) };
  });
  const current = state.value;
  const view = ui.viewDrawingMode.value;
  if (current === null || current.axes.size === 0) return null;
  const { project, axes } = current;
  const pinned = selectedPins(project, ui.selection.value);
  const value = viewValueText(project, view);
  return (
    <DrawingModeMenu
      axes={axes}
      effective={(axis) => viewEntryOf(project, view, axis)}
      projectDefault={(axis) => projectEntryOf(project, axis)}
      pinNote={(axis) => {
        const entry = pinned?.pins[axis];
        return pinned === null || entry === undefined
          ? null
          : t('drawingView.pin', {
              container: pinned.name,
              axis: axisLabel(axis),
              entry: drawingModeLabel(entry),
            });
      }}
      onPick={(axis, entry) => {
        ui.viewDrawingMode.value = viewWithEntry(
          project,
          ui.viewDrawingMode.peek(),
          axis,
          entry,
        );
      }}
      onClear={() => {
        ui.viewDrawingMode.value = VIEW_DRAWING_START;
      }}
      clearDisabled={Object.keys(view.mode).length === 0}
      heading={t('drawingView.heading')}
      intro={t('drawingView.intro')}
      prefix={t('drawingView.prefix')}
      value={value}
      buttonLabel={t('drawingView.label', { value })}
      tooltip={t('drawingView.tooltip', { value, project: projectValueText(project) })}
      shortcut={SHORTCUT_LABELS.drawingView}
      listLabel={t('drawingView.list')}
    />
  );
}
