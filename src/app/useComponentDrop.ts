import { t } from '../i18n';
import { showToast } from '../store/ui';
import { useEditor } from '../ui/EditorContext';
import { componentDropTarget } from '../ui/componentTarget';
import { libraryErrorMessage } from '../ui/labels';
import { writtenDrawings } from '../ui/useAddComponent';
import { draggedComponent } from './componentDrag';
import { canvasAreaContains, type PaletteDragHost } from './paletteDrag';
import type { EditorNotices } from './useEditorNotices';

/**
 * Dropping a type dragged from the Palette onto the canvas creates the instance where it
 * lands (one undo entry: `addComponent`). The target lights up during the drag
 * (`setDropTarget`). The pointer drag itself is `paletteDrag.ts`; this is the one place that writes
 * the instance, at a client point.
 */
export function useComponentDrop({
  setMessage,
}: Pick<EditorNotices, 'setMessage'>): PaletteDragHost {
  const editor = useEditor();
  const { actions, store, ui, canvas, review, derived, view } = editor;

  const targetAt = (x: number, y: number) => {
    const dragged = draggedComponent();
    const project = review.derived.shownProject.value;
    const controller = canvas.current;
    if (!dragged || !project || !controller) return null;
    const type = derived.componentTypes
      .peek()
      .find((c) => c.specId === dragged.specId && c.typeId === dragged.typeId);
    if (!type) return null;
    return {
      dragged,
      target: componentDropTarget({
        project,
        catalog: derived.catalog.peek(),
        visibility: derived.markingVisibility.peek(),
        drawings: derived.drawingsOf(project),
        point: controller.canvasPointAt(x, y),
        zoom: view.viewport.peek().scale,
        type,
      }),
    };
  };

  const accepts = () =>
    !store.locked.peek() && ui.editing.peek() && review.proposalId.peek() === null;

  const hover = (x: number, y: number) => {
    canvas.current?.setDropTarget(targetAt(x, y)?.target.highlight ?? null);
  };

  const clear = () => canvas.current?.setDropTarget(null);

  const drop = (x: number, y: number) => {
    clear();
    if (!accepts()) return;
    const hit = targetAt(x, y);
    if (!hit) return;
    const { dragged, target } = hit;
    const result = actions.addComponent({
      containerId: target.containerId,
      parentId: target.parentId,
      ...(target.slot === undefined ? {} : { slot: target.slot }),
      specId: dragged.specId,
      typeId: dragged.typeId,
      ...(target.center ? { center: target.center } : {}),
      ...writtenDrawings(editor),
    });
    if (!result.ok) {
      setMessage(libraryErrorMessage(result.error));
      return;
    }
    setMessage(null);
    ui.selection.value = { kind: 'marking', id: result.value.markingId };
    if (!result.value.free) showToast(ui, t('library.noFreeSpace'));
  };

  return { accepts, overCanvas: canvasAreaContains, hover, clear, drop };
}
