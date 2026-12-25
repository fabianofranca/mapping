import { useComputed } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { CanvasHost } from '../canvas/CanvasHost';
import { t } from '../i18n';
import type { Project } from '../model';
import { BREAKPOINTS } from '../theme/breakpoints';
import { collapseDetailsOnCompact } from '../store/toolWindows';
import type { Selection } from '../store/ui';
import type { AnnotationLocation } from '../store/ui';
import { EditorProvider, useEditor } from '../ui/EditorContext';
import { CanvasContextMenu } from '../ui/CanvasContextMenu';
import { DismissNoticeDialog } from '../ui/DismissNoticeDialog';
import { LayerMarkerPopover } from '../ui/LayerMarkerPopover';
import { Minimap } from '../ui/Minimap';
import { PerspectiveNotices } from '../ui/PerspectiveNotices';
import { StatusBar } from '../ui/StatusBar';
import { goToAnnotationOnAnyPage, selectInView } from '../ui/pageNavigation';
import { useMediaQuery } from '../ui/useMediaQuery';
import type { OpenProject } from './controller';
import { CanvasNotices } from './CanvasNotices';
import { RefPreviewWindow } from '../ui/RefPreviewWindow';
import { EditorDialogs } from './EditorDialogs';
import { EditorMainBar } from './EditorMainBar';
import type { EditorPanelProps } from './EditorPanel';
import { EditorWindows } from './EditorWindows';
import { NarrowWindowNotice, useNarrowWindow } from './NarrowWindow';
import { useEditorDialogs } from './useEditorDialogs';
import { useEditorNotices } from './useEditorNotices';
import { useEditorShortcuts } from './useEditorShortcuts';
import { useExternalChanges } from './useExternalChanges';
import { ImageInputs, useImageIntake } from './useImageIntake';
import { useProjectCommands } from './useProjectCommands';
import { useReviewSync } from './useReviewSync';
import { useSharedSettingsRequest } from './useSharedSettingsRequest';
import { MergeCommitHost } from '../ui/review/MergeCommitHost';
import { ReviewBar } from '../ui/review/ReviewBar';
import { QuickReviewBar } from '../ui/review/QuickReviewBar';
import { CompareDialog, ReviewLegend } from '../ui/review/ReviewCanvasControls';
import { useExitReview } from './useExitReview';
import { Button } from '../ui/controls';
import { HistoryBar } from '../ui/history/HistoryBar';
import { IncomingReader } from '../ui/history/IncomingReader';
import { RestoredReview } from '../ui/history/RestoredReview';

export function Editor({
  open,
  hidden = false,
}: {
  readonly open: OpenProject;
  /** Behind the History view: mounted and saving, but not shown and deaf to the keyboard. */
  readonly hidden?: boolean;
}) {
  // A new context (and UI state) per open project: the Editor is not remounted on switching.
  return (
    <EditorProvider open={open}>
      <EditorScreen hidden={hidden} />
    </EditorProvider>
  );
}

/**
 * What the narrow window and the History view do to the editor: either one hides it, only the narrow
 * window shows its notice, and only a visible, wide one listens to the keyboard.
 */
function visibility(narrow: boolean, hidden: boolean) {
  return {
    away: narrow || hidden,
    notice: narrow && !hidden,
    listening: !narrow && !hidden,
  };
}

/**
 * `data-history-view`: only the visible editor says what it shows (`snapshot`, `compare` or none).
 * A tapped commit is `snapshot` too, though it shows its diff (the commit view): `.canvas-host`'s
 * `data-review-view` tells the two apart.
 */
function historyViewAttr(open: OpenProject, hidden: boolean): string | undefined {
  return hidden ? undefined : open.history?.target.kind;
}

/** The History view has its own bar, and "Back to the project" is its only way out. */
function ReviewOrHistoryBar({
  reviewing,
  onExit,
}: {
  readonly reviewing: boolean;
  readonly onExit: () => void;
}) {
  const { open } = useEditor();
  if (open.history) {
    return (
      <>
        <HistoryBar />
        <MergeCommitHost />
      </>
    );
  }
  return (
    <>
      {reviewing && <ReviewBar onExit={onExit} />}
      <MergeCommitHost />
    </>
  );
}

/** No container on any page, and none, no marking and no arrow drawn on the open one. */
function nothingToDraw(across: Project | null, drawn: Project | undefined): boolean {
  return [across?.containers, drawn?.containers, drawn?.markings, drawn?.arrows].every(
    (items) => (items?.length ?? 0) === 0,
  );
}

/**
 * Exported for the render-count tests (tests/components/editorRenders.test.tsx)
 * and the narrow window ones (tests/components/narrowWindow.test.tsx).
 *
 * A single shell (desktop only): main bar, windows with the canvas and status bar.
 * Below the minimum width it stays hidden behind the notice, without unmounting: the canvas is
 * mounted once and the selection and viewport continue when the window widens.
 */
export function EditorScreen({ hidden = false }: { readonly hidden?: boolean } = {}) {
  const editor = useEditor();
  const { store, review, ui } = editor;
  const shown = visibility(useNarrowWindow(), hidden);
  // Compact desktop band (900 to 1199px): below it the window is narrow.
  const compact = useMediaQuery(
    `(min-width: ${BREAKPOINTS.appMin}px) and (max-width: ${BREAKPOINTS.compact}px)`,
  );
  const dialogs = useEditorDialogs();
  const notices = useEditorNotices();
  const intake = useImageIntake({ dialogs, notices, active: !hidden });
  const commands = useProjectCommands(dialogs, notices);
  // With the editor hidden behind the notice, the keyboard does not act on what is not seen.
  useEditorShortcuts(dialogs, commands, shown.listening, notices.busy);
  useExternalChanges();
  useSharedSettingsRequest(dialogs, !hidden && !editor.open.history);
  useReviewSync();
  const reviewing = review.proposalId.value !== null;
  const exitReview = useExitReview(dialogs);

  // Only slices of the committed project (see `ProjectStore.committed`): the screen does not
  // render again on every gesture preview, nor on every edit that does not change them.
  const hasProject = useComputed(() => store.committed.value !== null);
  // The empty state belongs to the project in view: in the review's Proposed view, the "how it would look"
  // (a new import only has images in the preview; the notice cannot cover them). It leaves when the project
  // has a container (on any page) or the open page has a marking or an arrow. In the review's Both view what
  // leaves is drawn too (`shownTree`), so it counts as content.
  const emptyCanvas = useComputed(() =>
    nothingToDraw(
      review.derived.shownAcrossPages.value,
      review.derived.shownTree.value?.project,
    ),
  );
  const { busy } = notices;

  // Compact desktop (below 1200px): Details starts collapsed (B2). Only when opening the
  // editor: narrowing the window later shrinks the side windows (`fitSideWidths`), it does not close them.
  const openedCompact = useRef(compact);
  useEffect(() => {
    if (openedCompact.current) collapseDetailsOnCompact();
  }, []);

  if (!hasProject.value) return null;

  /** Backlinks, "Go to target", linked and Incomplete: on any marking, on any page. */
  const onGoToAnnotation = (annotation: AnnotationLocation) =>
    goToAnnotationOnAnyPage(editor, annotation);

  /** Choosing in the tree, the list or the breadcrumbs selects and, when it is out of view, pans the canvas to it. */
  const onSelect = (next: NonNullable<Selection>) => selectInView(editor, next);

  const panel: EditorPanelProps = {
    busy,
    dialogs,
    onReplace: intake.requestReplace,
    onGoToAnnotation,
  };

  return (
    <>
      <div class="editor editor-desktop" hidden={shown.away}>
        <EditorMainBar
          busy={busy}
          onAdd={intake.onAddClick}
          dialogs={dialogs}
          commands={commands}
        />
        <ReviewOrHistoryBar reviewing={reviewing} onExit={exitReview} />
        {/* The open project's editor, once shown: opens the review of a restore just written. */}
        <RestoredReview hidden={hidden} />
        <IncomingReader />
        <EditorWindows
          panel={panel}
          onSelect={onSelect}
          canvas={
            <main
              class="canvas-area"
              aria-label={t('editor.canvasLabel')}
              data-canvas-area
              // Only the visible editor says what it shows: `snapshot`, `compare` or nothing (the open project).
              data-history-view={historyViewAttr(editor.open, hidden)}
              tabIndex={-1}
              onDragOver={intake.dropHandlers.onDragOver}
              onDragLeave={intake.dropHandlers.onDragLeave}
              onDrop={intake.dropHandlers.onDrop}
            >
              <CanvasHost />
              <CanvasNotices notices={notices} />
              <CanvasContextMenu
                onReplaceFromClipboard={(id) => void intake.replaceFromClipboard(id)}
              />
              <LayerMarkerPopover />
              <DismissNoticeDialog />
              <Minimap />
              {/* After the notices and the minimap (same z-index): the bar is above them, so nothing ever covers its buttons (CL2.1). */}
              <QuickReviewBar />
              {/* The open legend sits above the minimap by z-index (--z-popover above --z-canvas-overlay), not by DOM order. */}
              <ReviewLegend />
              {emptyCanvas.value && (
                <div class="canvas-empty">
                  <p class="muted">
                    {t(
                      ui.editing.value ? 'editor.emptyCanvas' : 'editor.emptyCanvasView',
                    )}
                  </p>
                  {ui.editing.value && (
                    <>
                      <Button
                        variant="primary"
                        disabled={store.locked.value || busy}
                        onClick={intake.onAddClick}
                      >
                        {t('editor.addImages')}
                      </Button>
                      <Button
                        disabled={store.locked.value}
                        onClick={() => dialogs.show({ kind: 'container' })}
                      >
                        {t('container.new')}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </main>
          }
        />
        <PerspectiveNotices />
        <StatusBar />
        <CompareDialog />
        <ImageInputs intake={intake} />
        <EditorDialogs dialogs={dialogs} />
        <RefPreviewWindow />
      </div>
      {shown.notice && <NarrowWindowNotice />}
    </>
  );
}
