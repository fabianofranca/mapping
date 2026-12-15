import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import {
  isBottomMaximized,
  openWindowOf,
  openWindowsOf,
  setPaneWidth,
  sideWidth,
  type ToolWindowId,
} from '../store/toolWindows';
import type { Selection } from '../store/ui';
import { runFormat } from './formatRunner';
import { Breadcrumbs } from '../ui/Breadcrumbs';
import { CatalogWindow } from '../ui/CatalogWindow';
import {
  DiagnosticsActions,
  DiagnosticsView,
  useCopyErrors,
} from '../ui/DiagnosticsView';
import { CommentsHeaderActions, CommentsWindow } from '../ui/comments/CommentsWindow';
import {
  ConversationStateBadge,
  ConversationWindow,
} from '../ui/comments/ConversationWindow';
import { IncompleteView } from '../ui/IncompleteView';
import { NoticesView } from '../ui/NoticesView';
import { ListView } from '../ui/ListView';
import { ToolStrip } from '../ui/ToolStrip';
import { ToolWindow } from '../ui/ToolWindow';
import { TreeWindow } from '../ui/TreeWindow';
import { PANES_CLASS, openToolWindow } from '../ui/toolWindowLayout';
import { ZoomField } from '../ui/ZoomField';
import { HELP_PROPOSALS } from '../ui/HelpDialog';
import { ProposalsHeaderActions, ProposalsWindow } from '../ui/review/ProposalsWindow';
import { ReviewCanvasControls } from '../ui/review/ReviewCanvasControls';
import { FitButton, FitSelectionButton, OverflowMenu, PinsButton } from './EditorTools';
import { CanvasFilterPanel } from '../ui/CanvasFilterPanel';
import { EditorPanel, type EditorPanelProps } from './EditorPanel';
import { HistoryPane } from './HistoryPane';
import { TableWindow } from '../ui/table/TableWindow';
import { ChangesWindow } from '../ui/history/ChangesWindow';

// Desktop editor structure (R4): strips, tool windows, breadcrumbs and the
// canvas in the middle. The main bar and the status bar stay outside, in `Editor.tsx`.

interface EditorWindowsProps {
  readonly panel: EditorPanelProps;
  readonly onSelect: (selection: NonNullable<Selection>) => void;
  /** The canvas (with the notices, the minimap and the empty state), mounted by the `Editor`. */
  readonly canvas: ComponentChildren;
}

/**
 * Each window, with its own header.
 * `stacked`: the window shares the column with another (Conversation below Details).
 */
function Window({
  id,
  stacked,
  panel,
  onSelect,
}: {
  readonly id: ToolWindowId;
  readonly stacked: boolean;
  readonly panel: EditorPanelProps;
  readonly onSelect: (selection: NonNullable<Selection>) => void;
}) {
  switch (id) {
    case 'tree':
      return <TreeWindow onSelect={onSelect} />;
    case 'changes':
      return <ChangesWindow />;
    case 'catalog':
      return (
        <CatalogWindow
          onOpenSpecs={() => panel.dialogs.show({ kind: 'specs' })}
          formatRunner={runFormat}
        />
      );
    case 'details':
      return (
        <ToolWindow id={id}>
          <EditorPanel {...panel} />
        </ToolWindow>
      );
    case 'conversation':
      return (
        <ToolWindow id={id} stacked={stacked} actions={<ConversationStateBadge />}>
          <ConversationWindow
            onOpenSettings={() => panel.dialogs.show({ kind: 'settings' })}
          />
        </ToolWindow>
      );
    case 'list':
      return (
        <ToolWindow id={id}>
          <ListView onSelect={onSelect} />
        </ToolWindow>
      );
    case 'incomplete': {
      const goTo = goToAnnotationIn(panel);
      return (
        <ToolWindow id={id}>
          <IncompleteView onGoToAnnotation={goTo} />
        </ToolWindow>
      );
    }
    default:
      return <MoreWindow id={id} panel={panel} />;
  }
}

/** Go to the annotation needs the Details panel in view (Incomplete and Warnings). */
function goToAnnotationIn(panel: EditorPanelProps): EditorPanelProps['onGoToAnnotation'] {
  return (annotation) => {
    openToolWindow('details');
    panel.onGoToAnnotation(annotation);
  };
}

/** The bottom windows that are neither the List nor Incomplete (`Window` delegates to them). */
function MoreWindow({
  id,
  panel,
}: {
  readonly id: 'notices' | 'diagnostics' | 'proposals' | 'comments' | 'history' | 'table';
  readonly panel: EditorPanelProps;
}) {
  switch (id) {
    case 'notices': {
      const goTo = goToAnnotationIn(panel);
      return (
        <ToolWindow id={id}>
          <NoticesView onGoToAnnotation={goTo} />
        </ToolWindow>
      );
    }
    case 'diagnostics':
      return (
        <ToolWindow id={id} actions={<DiagnosticsHeaderActions />}>
          <DiagnosticsView />
        </ToolWindow>
      );
    case 'comments':
      return (
        <ToolWindow id={id} actions={<CommentsHeaderActions />}>
          <CommentsWindow />
        </ToolWindow>
      );
    case 'history':
      return (
        <ToolWindow id={id}>
          <HistoryPane />
        </ToolWindow>
      );
    case 'table':
      return <TableWindow panel={panel} />;
    case 'proposals':
      return (
        <ToolWindow id={id} actions={<ProposalsHeaderActions />}>
          <ProposalsWindow
            onHelp={() => panel.dialogs.show({ kind: 'help', section: HELP_PROPOSALS })}
          />
        </ToolWindow>
      );
  }
}

/** Copy and Clear stay in the Diagnostics window header (B4). */
function DiagnosticsHeaderActions() {
  return <DiagnosticsActions {...useCopyErrors()} />;
}

export function EditorWindows({ panel, onSelect, canvas }: EditorWindowsProps) {
  const left = openWindowsOf('left');
  const right = openWindowsOf('right');
  const bottom = openWindowOf('bottom');
  const toolWindow = (id: ToolWindowId, stacked = false) => (
    <Window key={id} id={id} stacked={stacked} panel={panel} onSelect={onSelect} />
  );

  // Measures the windows area: the side ones shrink so the canvas does not go under the minimum.
  const panes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = panes.current;
    if (!el) return;
    // A hidden editor (the project's while a History view shows, or that view's after Back to the
    // project) measures 0: it must not overwrite the width the visible one measured (#5229, CL1: 1.5).
    const measure = () => {
      const width = el.getBoundingClientRect().width;
      if (width > 0) setPaneWidth(width);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div class="editor-body">
      <ToolStrip side="left" />
      <div class={PANES_CLASS} data-panes ref={panes}>
        {left.length > 0 && (
          // The width belongs to the column: the Tree (or the Catalog) takes all of it.
          <div
            class="tool-column"
            data-tool-column
            style={{ width: `${sideWidth('left')}px` }}
          >
            {left.map((id, i) => toolWindow(id, i > 0))}
          </div>
        )}
        <div class={`editor-center${isBottomMaximized() ? ' is-bottom-maximized' : ''}`}>
          <div class="canvas-bar">
            <Breadcrumbs onSelect={onSelect} />
            <div class="canvas-bar-end">
              <ReviewCanvasControls />
              <span class="canvas-bar-low">
                <PinsButton />
              </span>
              <CanvasFilterPanel />
              <span class="canvas-bar-low">
                <FitButton />
                <FitSelectionButton />
              </span>
              <OverflowMenu />
              <ZoomField />
            </div>
          </div>
          {canvas}
          {bottom && toolWindow(bottom)}
        </div>
        {right.length > 0 && (
          // The width belongs to the column: stacked Details and Conversation share it.
          <div
            class="tool-column tool-column-right"
            data-tool-column
            style={{ width: `${sideWidth('right')}px` }}
          >
            {right.map((id, i) => toolWindow(id, i > 0))}
          </div>
        )}
      </div>
      <ToolStrip side="right" />
    </div>
  );
}
