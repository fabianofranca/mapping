import { t } from '../i18n';
import {
  TOOL_WINDOWS,
  isToolWindowAvailable,
  WINDOW_NUMBER,
  WINDOW_SIDE,
  type ToolWindowId,
  type ToolWindowSide,
} from '../store/toolWindows';
import type { IconName } from './icons';

// Icon, title and shortcut of each tool window. The title comes from `t()` at draw time
// (never stored), to follow a language switch.

export interface ToolWindowMeta {
  readonly icon: IconName;
  /** Title shown in the header and in the strip button. */
  title(): string;
  /** Short text of the tab (bottom window); without it the title applies. */
  tab?(): string;
}

const META: Readonly<Record<ToolWindowId, ToolWindowMeta>> = {
  tree: { icon: 'tree', title: () => t('panel.treeTitle'), tab: () => t('panel.tree') },
  details: { icon: 'panelRight', title: () => t('panel.details') },
  conversation: { icon: 'conversation', title: () => t('conversation.title') },
  list: { icon: 'list', title: () => t('list.title'), tab: () => t('view.list') },
  incomplete: { icon: 'checklist', title: () => t('incomplete.title') },
  notices: { icon: 'warning', title: () => t('notices.title') },
  diagnostics: { icon: 'diagnostics', title: () => t('diagnostics.title') },
  proposals: { icon: 'proposal', title: () => t('proposals.title') },
  comments: { icon: 'chat', title: () => t('comments.title') },
  history: { icon: 'history', title: () => t('history.title') },
  catalog: { icon: 'library', title: () => t('catalog.window.title') },
  table: { icon: 'table', title: () => t('tableWindow.title') },
  changes: { icon: 'compare', title: () => t('history.changes.title') },
};

export function toolWindowMeta(id: ToolWindowId): ToolWindowMeta {
  return META[id];
}

/** The window's official shortcut (Ctrl+Shift+N, Ctrl also on macOS); `null` without a number. */
export function toolWindowShortcut(id: ToolWindowId): string | null {
  const n = WINDOW_NUMBER[id];
  return n === null ? null : `Ctrl+Shift+${n}`;
}

/**
 * Windows of one side, in the order of `TOOL_WINDOWS` (that of the tabs: Notices sits between
 * Incomplete and Diagnostics, although its shortcut is 8).
 */
export function windowsOfSide(side: ToolWindowSide): readonly ToolWindowId[] {
  return TOOL_WINDOWS.filter(
    (id) => WINDOW_SIDE[id] === side && isToolWindowAvailable(id),
  );
}

/**
 * Counter of a window's tab: the pending items in Incomplete, the annotations with an accessibility
 * warning in Notices, the new proposals (informational, highlighted) in Proposals and the open threads in
 * Comments.
 */
export function windowBadge(
  id: ToolWindowId,
  incomplete: number,
  freshProposals: number,
  audited = 0,
  openThreads = 0,
): { readonly badge?: string; readonly badgeTone?: 'muted' | 'info' } {
  const counts: Partial<Record<ToolWindowId, number>> = {
    incomplete,
    notices: audited,
    comments: openThreads,
  };
  const count = counts[id] ?? 0;
  if (count > 0) return { badge: String(count) };
  if (id === 'proposals' && freshProposals > 0) {
    return { badge: String(freshProposals), badgeTone: 'info' };
  }
  return {};
}
