import { t } from '../i18n';
import { selectionWithContents, type ItemRef, type ThreadAnchor } from '../model';
import { selectItems, showToast } from '../store/ui';
import { SHORTCUT_LABELS, ariaKeys } from '../app/shortcuts';
import {
  canWrapNow,
  currentWrapItems,
  wrapAvailable,
  wrapItemsNow,
} from '../app/wrapSelection';
import {
  canCopyCrop,
  canCopyItems,
  copyCrop,
  copyItemsToTab,
  copyReference,
  menuCopyRefs,
  type ItemCopyTarget,
} from '../app/itemClipboard';
import { duplicateSelection, pasteBlockedKey, pasteTabCopy } from '../app/itemPaste';
import type { PasteTarget } from '../model/pasteItems';
import {
  containerTargetIn,
  exportContainerImage,
  exportMarkingIds,
  exportMarkingsImage,
  exportRefusalKey,
  exportTargetIn,
} from '../app/imageExport';
import { CiteItem, CommentItem } from './CiteMenuItems';
import { useEditor, type EditorContextValue } from './EditorContext';
import { containerErrorMessage } from './labels';
import { navigateTo } from './pageNavigation';
import { Button, IconButton } from './controls';
import { keepFocusAfterAction } from './focus';
import { Popover } from './Popover';

// "Copy reference" and "Copy crop" in the interface: buttons in Details and in the annotation
// card (`CopyButtons`), the ⋯ menu of the Tree row (`ItemMenu`) and the canvas menu
// (`CanvasContextMenu`). They only appear in projects opened from a folder, which the MCP reaches.

/** Buttons beside the ID: copy the reference and, on markings, the crop. */
export function CopyButtons({ target }: { readonly target: ItemCopyTarget }) {
  const editor = useEditor();
  if (!canCopyItems(editor)) return null;
  return (
    <>
      <IconButton
        icon="link"
        label={t('copy.reference')}
        shortcut={target.kind === 'a' ? undefined : SHORTCUT_LABELS.copyReference}
        onClick={() => void copyReference(editor, target)}
      />
      {target.kind === 'm' &&
        canCopyCrop(editor.review.derived.shownProject.value, target.id) && (
          <IconButton
            icon="crop"
            label={t('copy.crop')}
            shortcut={SHORTCUT_LABELS.copyCrop}
            onClick={() => void copyCrop(editor, target.id)}
          />
        )}
    </>
  );
}

/** "Select with contents": the marking and everything it covers. Only for markings. */
export function SelectContentsItem({
  markingId,
  close,
}: {
  readonly markingId: string;
  readonly close: () => void;
}) {
  const { ui, review } = useEditor();
  return (
    <Button
      role="menuitem"
      onClick={() => {
        close();
        const project = review.derived.shownProject.peek();
        if (project && project.markings.some((m) => m.id === markingId)) {
          selectItems(ui, selectionWithContents(project, markingId));
        }
      }}
    >
      {t('multi.selectWithContents')}
    </Button>
  );
}

/**
 * "Wrap": the current selection or, if the menu's row/target is outside it, just that item
 * (`currentWrapItems`). Disabled, with the hint, when nothing fits (note, arrow); hidden in
 * read-only and in review. Shows the Ctrl/Cmd+G shortcut.
 */
export function WrapMenuItem({
  target,
  close,
}: {
  readonly target: ItemCopyTarget;
  readonly close: () => void;
}) {
  const editor = useEditor();
  if (target.kind === 'a' || !wrapAvailable(editor)) return null;
  const row: ItemRef = { kind: target.kind === 'i' ? 'image' : 'marking', id: target.id };
  const enabled = canWrapNow(editor, currentWrapItems(editor, row));
  return (
    <Button
      role="menuitem"
      disabled={!enabled}
      title={enabled ? undefined : t('multi.wrapBlocked')}
      aria-keyshortcuts={ariaKeys(SHORTCUT_LABELS.wrap)}
      onClick={() => {
        close();
        wrapItemsNow(editor, currentWrapItems(editor, row));
      }}
    >
      {t('multi.wrap')}
      <kbd class="kbd menu-shortcut" aria-hidden="true">
        {SHORTCUT_LABELS.wrap}
      </kbd>
    </Button>
  );
}

/**
 * "Export image…": the PNG of the marking (or of the selection it belongs to), or of the whole container, at the
 * original size. A read, so it never hides on lock, read-only or review; when it cannot run (different spaces, a
 * canvas marking that is not a component, a target still only in the proposal) it is disabled and the reason goes
 * in `title`, like `WrapMenuItem`.
 */
export function ExportImageItem({
  target,
  close,
}: {
  readonly target: ItemCopyTarget;
  readonly close: () => void;
}) {
  const editor = useEditor();
  const committed = editor.store.committed.value;
  if (target.kind === 'a') return null;
  const ids = target.kind === 'm' ? exportMarkingIds(editor, target.id) : [];
  const exportTarget =
    target.kind === 'i'
      ? containerTargetIn(committed, target.id)
      : exportTargetIn(committed, ids);
  return (
    <Button
      role="menuitem"
      disabled={!exportTarget.ok}
      title={exportTarget.ok ? undefined : t(exportRefusalKey(exportTarget.reason))}
      onClick={() => {
        close();
        void (target.kind === 'i'
          ? exportContainerImage(editor, target.id)
          : exportMarkingsImage(editor, exportMarkingIds(editor, target.id)));
      }}
    >
      {t('export.image.action')}
    </Button>
  );
}

/**
 * "Paste": the tab's copy (never the system clipboard, so no permission prompt) on `target`. Hidden in View, disabled
 * in read-only and review, and with the reason in `title` while there is nothing to paste here (decision 16).
 */
export function PasteMenuItem({
  target,
  close,
}: {
  /** Where to paste, read when the item is chosen; `undefined` pastes where the selection says. */
  readonly target?: () => PasteTarget | undefined;
  readonly close: () => void;
}) {
  const editor = useEditor();
  if (!editor.ui.editing.value) return null;
  const blocked = pasteBlockedKey(editor);
  const disabled = blocked !== null || editor.store.locked.value;
  return (
    <Button
      role="menuitem"
      disabled={disabled}
      title={blocked === null ? undefined : t(blocked)}
      aria-keyshortcuts={ariaKeys(SHORTCUT_LABELS.paste)}
      onClick={() => {
        close();
        void pasteTabCopy(editor, target?.());
      }}
    >
      {t('copy.paste')}
      <kbd class="kbd menu-shortcut" aria-hidden="true">
        {SHORTCUT_LABELS.paste}
      </kbd>
    </Button>
  );
}

/** The menu target's paste: the item itself, pasted where the selection rules say (decision 4). */
function itemPasteTarget(
  editor: ReturnType<typeof useEditor>,
  target: ItemCopyTarget,
): PasteTarget | undefined {
  const point = editor.canvas.current?.viewportCenter() ?? { x: 0, y: 0 };
  if (target.kind === 'i') return { kind: 'container', containerId: target.id, point };
  if (target.kind === 'm') return { kind: 'marking', markingId: target.id, point };
  return undefined;
}

/** Creates a mirror of the container, selects it and brings it into view (stage #5513, decision 12). */
function createMirrorOf(editor: EditorContextValue, originalId: string): void {
  const result = editor.actions.createMirror(originalId);
  if (!result.ok) {
    showToast(editor.ui, containerErrorMessage(result.error));
    return;
  }
  const id = result.value;
  navigateTo(editor, { kind: 'container', id }, () => {
    editor.ui.selection.value = { kind: 'image', id };
  });
}

/** "Create mirror", beside Duplicate in a container's menu. */
function CreateMirrorItem({
  containerId,
  close,
}: {
  readonly containerId: string;
  readonly close: () => void;
}) {
  const editor = useEditor();
  return (
    <Button
      role="menuitem"
      disabled={editor.store.locked.value}
      onClick={() => {
        close();
        createMirrorOf(editor, containerId);
      }}
    >
      {t('mirror.create')}
    </Button>
  );
}

/** Copy, Paste and Duplicate of an item menu (decision 16), before Copy reference. */
function ItemCopyItems({
  target,
  close,
}: {
  readonly target: ItemCopyTarget;
  readonly close: () => void;
}) {
  const editor = useEditor();
  const editing = editor.ui.editing.value;
  return (
    <>
      <Button
        role="menuitem"
        aria-keyshortcuts={ariaKeys(SHORTCUT_LABELS.copy)}
        onClick={() => {
          close();
          void copyItemsToTab(editor, menuCopyRefs(editor, target));
        }}
      >
        {t('copy.item')}
        <kbd class="kbd menu-shortcut" aria-hidden="true">
          {SHORTCUT_LABELS.copy}
        </kbd>
      </Button>
      <PasteMenuItem target={() => itemPasteTarget(editor, target)} close={close} />
      {editing && (
        <Button
          role="menuitem"
          disabled={editor.store.locked.value}
          aria-keyshortcuts={ariaKeys(SHORTCUT_LABELS.duplicate)}
          onClick={() => {
            close();
            void duplicateSelection(editor, menuCopyRefs(editor, target));
          }}
        >
          {t('copy.duplicate')}
          <kbd class="kbd menu-shortcut" aria-hidden="true">
            {SHORTCUT_LABELS.duplicate}
          </kbd>
        </Button>
      )}
      {editing && target.kind === 'i' && (
        <CreateMirrorItem containerId={target.id} close={close} />
      )}
    </>
  );
}

/** The thread anchor of an item (marking, container or annotation). */
function anchorOf(target: ItemCopyTarget): ThreadAnchor {
  const kind =
    target.kind === 'm' ? 'marking' : target.kind === 'i' ? 'container' : 'annotation';
  return { kind, id: target.id };
}

/**
 * Menu items (buttons) of an image, marking or annotation item: copy, Cite in the
 * thread, Comment, select and Wrap. `close` closes the menu.
 */
export function CopyMenuItems({
  target,
  close,
  copyable = true,
  commentable = true,
}: {
  readonly target: ItemCopyTarget;
  readonly close: () => void;
  /** False when there is nothing to copy (project outside a folder): only the other entries. */
  readonly copyable?: boolean;
  /** False when the menu already has its own Comment (the canvas's, which knows the click point). */
  readonly commentable?: boolean;
}) {
  const editor = useEditor();
  const selectable = target.kind === 'm';
  return (
    <div class="menu-items">
      {target.kind !== 'a' && <ItemCopyItems target={target} close={close} />}
      {copyable && (
        <>
          <Button
            role="menuitem"
            onClick={() => {
              close();
              void copyReference(editor, target);
            }}
          >
            {t('copy.reference')}
          </Button>
          {target.kind === 'm' &&
            canCopyCrop(editor.review.derived.shownProject.value, target.id) && (
              <Button
                role="menuitem"
                onClick={() => {
                  close();
                  void copyCrop(editor, target.id);
                }}
              >
                {t('copy.crop')}
              </Button>
            )}
        </>
      )}
      <ExportImageItem target={target} close={close} />
      <CiteItem target={target} close={close} />
      {commentable && <CommentItem anchor={anchorOf(target)} close={close} />}
      {selectable && <SelectContentsItem markingId={target.id} close={close} />}
      <WrapMenuItem target={target} close={close} />
    </div>
  );
}

/** ⋯ menu of a Tree row (fixed popover: the window's scroll does not clip it). */
export function ItemMenu({
  target,
  name,
}: {
  readonly target: ItemCopyTarget;
  readonly name: string;
}) {
  const editor = useEditor();
  const copyable = canCopyItems(editor);
  const label = t('copy.itemActions', { name });
  return (
    <Popover
      class="tree-menu"
      role="menu"
      align="end"
      label={label}
      trigger={({ open, toggle }) => (
        <IconButton
          icon="moreVertical"
          label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={toggle}
        />
      )}
    >
      {(close) => (
        <CopyMenuItems
          target={target}
          close={() => {
            // Closing returns focus to the ⋯; the action that follows may move the row.
            close();
            keepFocusAfterAction(null);
          }}
          copyable={copyable}
        />
      )}
    </Popover>
  );
}
