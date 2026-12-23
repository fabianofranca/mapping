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
}

const META: Readonly<Record<ToolWindowId, ToolWindowMeta>> = {
  tree: { icon: 'tree', title: () => t('panel.treeTitle') },
  details: { icon: 'panelRight', title: () => t('panel.details') },
  conversation: { icon: 'chat', title: () => t('conversation.title') },
  incomplete: { icon: 'checklist', title: () => t('incomplete.title') },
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

/** Windows of one side, in the order of `TOOL_WINDOWS` (that of the strip). */
export function windowsOfSide(side: ToolWindowSide): readonly ToolWindowId[] {
  return TOOL_WINDOWS.filter(
    (id) => WINDOW_SIDE[id] === side && isToolWindowAvailable(id),
  );
}
