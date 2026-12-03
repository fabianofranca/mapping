import { useEffect } from 'preact/hooks';
import { t } from '../i18n';
import { useEditor } from '../ui/EditorContext';
import { overflowButton } from '../ui/CanvasFilterPanel';
import { ActionMenu, type ActionMenuItem } from '../ui/ActionMenu';
import { IconButton, Segmented } from '../ui/controls';
import { armComment, cancelComment } from '../store/threadUi';
import { editBlocked, selectedItems, setEditing, showToast } from '../store/ui';
import { proposalErrorMessage } from '../ui/labels';
import { REVIEW_ERROR_MS } from '../ui/review/useReviewCommands';
import type { ProposalActionError } from '../store/proposalActions';
import { canFitSelection } from '../canvas/selectionBounds';
import { SHORTCUT_LABELS } from './shortcuts';

// Tool buttons of the main bar and of the breadcrumbs bar.

/**
 * View | Edit (stage #3181, decisions 2, 15 and 20): the first control of the main bar. Edit is
 * disabled while the store is locked (read-only project, open review). Below 1199 px only the
 * icons show, with tooltips (`compact`).
 */
export function ViewEditToggle() {
  const { store, ui, open } = useEditor();
  const locked = store.locked.value;
  // A past version (the History view) says so; any other lock keeps its own reason.
  const lockedTip = open.history ? t('history.editLocked') : t('editor.editLocked');
  return (
    <Segmented
      compact
      label={t('editor.canvasModeGroup')}
      items={[
        { id: 'view', label: t('editor.view'), icon: 'eye', showLabel: true },
        {
          id: 'edit',
          label: t('editor.edit'),
          icon: 'edit',
          showLabel: true,
          disabled: locked,
          ...(locked ? { tooltip: lockedTip } : {}),
        },
      ]}
      value={ui.editing.value ? 'edit' : 'view'}
      onSelect={(id) => setEditing(ui, id === 'edit')}
    />
  );
}

/** Navegar | Desenhar. */
export function ModeButtons() {
  const { store, ui } = useEditor();
  return (
    <Segmented
      items={[
        { id: 'navigate', label: t('editor.modeNavigate'), icon: 'pan' },
        {
          id: 'draw',
          label: t('editor.modeDraw'),
          icon: 'draw',
          disabled: editBlocked(store, ui),
        },
      ]}
      value={ui.mode.value}
      onSelect={(mode) => (ui.mode.value = mode)}
    />
  );
}

export function AddImagesButton({
  busy,
  onAdd,
}: {
  readonly busy: boolean;
  readonly onAdd: () => void;
}) {
  const { store } = useEditor();
  return (
    <IconButton
      icon="addImage"
      label={t('editor.addImages')}
      text={t('editor.addImages')}
      disabled={store.locked.value || busy}
      onClick={onAdd}
    />
  );
}

/** New container: next to "Add images". */
export function AddContainerButton({ onAdd }: { readonly onAdd: () => void }) {
  const { store } = useEditor();
  return (
    <IconButton
      icon="container"
      label={t('container.new')}
      text={t('container.new')}
      disabled={store.locked.value}
      onClick={onAdd}
    />
  );
}

/**
 * Comment (decision 25), next to New container: turns the pins on and arms a click on the canvas
 * (on an item, the thread stays on the item; on an empty place, on a point). Disabled in read-only
 * and in review; it works in View.
 */
export function CommentButton() {
  const { store, ui, review } = useEditor();
  const armed = ui.commentArm.value !== null;
  const blocked = store.locked.value || review.proposalId.value !== null;
  return (
    <IconButton
      icon="chatAdd"
      label={t('comments.add')}
      text={t('comments.add')}
      tooltip={blocked ? t('comments.addDisabled') : t('comments.addTip')}
      pressed={armed}
      disabled={blocked}
      onClick={() => (armed ? cancelComment(ui) : armComment(ui))}
    />
  );
}

/**
 * Threads (decision 24), in the canvas bar next to the eye: turns the pins on and off. When off,
 * it shows the count of the threads awaiting a human and a dot if there is an unread message.
 */
function usePinsState() {
  const { ui, derived } = useEditor();
  const on = ui.commentPins.value;
  const waiting = derived.threads.awaitingHumanCount.value;
  return {
    on,
    waiting,
    showCount: !on && waiting > 0,
    alert: !on && derived.threads.unreadIds.value.size > 0,
  };
}

export function PinsButton() {
  const { ui } = useEditor();
  const { on, waiting, showCount, alert } = usePinsState();
  return (
    <IconButton
      icon="chat"
      label={t('comments.pins')}
      tooltip={
        showCount
          ? `${t('comments.pinsTip')} · ${t('comments.pinsAwaiting', { count: String(waiting) })}`
          : t('comments.pinsTip')
      }
      pressed={on}
      {...(showCount ? { badge: String(waiting) } : {})}
      alert={alert}
      onClick={() => (ui.commentPins.value = !ui.commentPins.peek())}
    />
  );
}

/** Desfazer e refazer. */
export function HistoryButtons() {
  const { store, ui } = useEditor();
  // Saving the proposal failed when undoing/redoing an application: the step was reverted.
  const failure = store.linkFailure.value;
  useEffect(() => {
    if (failure) {
      showToast(
        ui,
        proposalErrorMessage(failure.error as ProposalActionError),
        REVIEW_ERROR_MS,
      );
    }
  }, [failure, ui]);
  return (
    <>
      <IconButton
        icon="undo"
        label={t('editor.undo')}
        shortcut={SHORTCUT_LABELS.undo}
        disabled={!store.canUndo.value}
        onClick={() => store.undo()}
      />
      <IconButton
        icon="redo"
        label={t('editor.redo')}
        shortcut={SHORTCUT_LABELS.redo}
        disabled={!store.canRedo.value}
        onClick={() => store.redo()}
      />
    </>
  );
}

/** Fit all: in the breadcrumbs bar. */
export function FitButton() {
  const { canvas } = useEditor();
  return (
    <IconButton
      icon="fit"
      label={t('editor.fitAll')}
      shortcut={SHORTCUT_LABELS.fitAll}
      onClick={() => canvas.current?.fitAll()}
    />
  );
}

/** Fit selection: zoom and center on the selected items; disabled with nothing to fit. */
export function FitSelectionButton() {
  const { canvas, ui, review } = useEditor();
  const empty = !canFitSelection(review.derived.shownProject.value, selectedItems(ui));
  return (
    <IconButton
      icon="fit-selection"
      label={t('editor.fitSelection')}
      shortcut={SHORTCUT_LABELS.fitSelection}
      disabled={empty}
      onClick={() => canvas.current?.fitSelection()}
    />
  );
}

/**
 * The "⋯" of the canvas bar narrowed in review (BC2): it holds the controls the bar hides
 * (Threads, Show on canvas, Fit all and selection), with the same actions and
 * texts as the buttons, and the thread badge and dot. Only the CSS shows it.
 */
export function OverflowMenu() {
  const { ui, canvas, review } = useEditor();
  const shown = review.derived.shownProject.value;
  const { on: pins, showCount, waiting, alert } = usePinsState();
  const items: ActionMenuItem[] = [
    {
      label: t('comments.pins'),
      checked: pins,
      onSelect: () => (ui.commentPins.value = !ui.commentPins.peek()),
    },
    {
      label: t('view.panelOpen'),
      onSelect: () => (ui.viewPanel.value = true),
    },
    {
      label: t('editor.fitAll'),
      shortcut: SHORTCUT_LABELS.fitAll,
      onSelect: () => canvas.current?.fitAll(),
    },
    {
      label: t('editor.fitSelection'),
      shortcut: SHORTCUT_LABELS.fitSelection,
      disabled: !canFitSelection(shown, selectedItems(ui)),
      onSelect: () => canvas.current?.fitSelection(),
    },
  ];
  return (
    <ActionMenu
      className="canvas-bar-more"
      icon="more"
      label={t('editor.moreControls')}
      items={items}
      triggerRef={overflowButton}
      {...(showCount ? { badge: String(waiting) } : {})}
      alert={alert}
    />
  );
}
