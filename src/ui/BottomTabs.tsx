import { t } from '../i18n';
import type { ToolWindowId } from '../store/toolWindows';
import { Tabs, type TabItem } from './controls';
import { useEditor } from './EditorContext';
import { openToolWindow } from './toolWindowLayout';
import { toolWindowMeta, windowBadge, windowsOfSide } from './toolWindowMeta';

/**
 * Tabs of the bottom window (List | Incomplete | Proposals | Comments).
 * Incomplete shows how many annotations are pending.
 */
export function BottomTabs({ active }: { readonly active: ToolWindowId }) {
  const { derived, review } = useEditor();
  const incomplete = derived.incompleteCount.value;
  const fresh = review.derived.freshIds.value.length;
  const openThreads = derived.threads.openCount.value;

  const tabs: TabItem<ToolWindowId>[] = windowsOfSide('bottom').map((id) => {
    const meta = toolWindowMeta(id);
    const title = meta.title();
    // Comments shows only the icon and the count at every width. Table is compact: label when
    // the bottom window is wide, icon only in a narrow one (`@container bottom-window`).
    const iconOnly = id === 'comments';
    const compact = id === 'table';
    return {
      id,
      label: iconOnly ? '' : (meta.tab?.() ?? title),
      ...(iconOnly ? { icon: meta.icon, ariaLabel: title } : {}),
      ...(compact ? { icon: meta.icon, compact } : {}),
      title,
      ...windowBadge(id, incomplete, fresh, openThreads),
    };
  });

  return (
    <Tabs
      label={t('window.bottomTabs')}
      value={active}
      onChange={openToolWindow}
      tabs={tabs}
    />
  );
}
