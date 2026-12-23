import { t } from '../i18n';
import { isToolWindowOpen, type ToolWindowId } from '../store/toolWindows';
import { IconButton } from './controls';
import { useEditor } from './EditorContext';
import { openCountText } from './comments/commentsText';
import { toggleToolWindowFocus } from './toolWindowLayout';
import { toolWindowMeta, toolWindowShortcut, windowsOfSide } from './toolWindowMeta';

// 40px strips on the sides: one button per tool window, with the shortcut in the
// hint. The accessible name is fixed (the window title, plus the informative suffix); the
// open/closed state lives only in `aria-pressed`. On the left, the side windows sit on top and those of the bottom window
// below (Layouts section of DS 2.0).

interface StripBadge {
  readonly count: number;
  /** `muted` (gray): the pending items of Incomplete; `info` (blue): news. */
  readonly tone: 'info' | 'muted';
  /** Informative suffix of the accessible name. */
  readonly extra: string;
}

function incompleteCountText(count: number): string {
  return count === 1 ? t('incomplete.countOne') : t('incomplete.count', { count });
}

/** Counter of one icon: pending items, new proposals or open threads. */
function useStripBadge(id: ToolWindowId): StripBadge | null {
  const { review, derived } = useEditor();
  if (id === 'incomplete') {
    const count = derived.incompleteCount.value;
    return count > 0
      ? { count, tone: 'muted', extra: ` (${incompleteCountText(count)})` }
      : null;
  }
  if (id === 'proposals') {
    const count = review.derived.freshIds.value.length;
    return count > 0
      ? { count, tone: 'info', extra: ` (${t('proposals.newCount', { count })})` }
      : null;
  }
  if (id !== 'comments') return null;
  const count = derived.threads.openCount.value;
  return count > 0 ? { count, tone: 'info', extra: ` (${openCountText(count)})` } : null;
}

function StripButton({ id }: { readonly id: ToolWindowId }) {
  const { icon, title } = toolWindowMeta(id);
  const name = title();
  const open = isToolWindowOpen(id);
  const badge = useStripBadge(id);
  return (
    <IconButton
      icon={icon}
      label={`${name}${badge?.extra ?? ''}`}
      badge={badge ? String(badge.count) : undefined}
      badgeTone={badge?.tone}
      tooltip={name}
      tooltipPlacement="end"
      shortcut={toolWindowShortcut(id) ?? undefined}
      pressed={open}
      onClick={() => toggleToolWindowFocus(id)}
      data-strip-window={id}
    />
  );
}

/** Strip of one side. The left one also opens the bottom strip's windows. */
export function ToolStrip({ side }: { readonly side: 'left' | 'right' }) {
  const windows = windowsOfSide(side);
  const bottom: readonly ToolWindowId[] = side === 'left' ? windowsOfSide('bottom') : [];
  return (
    <nav class={`tool-strip tool-strip-${side}`} aria-label={t('window.stripLabel')}>
      <div class="tool-strip-group">
        {windows.map((id) => (
          <StripButton key={id} id={id} />
        ))}
      </div>
      {bottom.length > 0 && (
        <div class="tool-strip-group tool-strip-end">
          {bottom.map((id) => (
            <StripButton key={id} id={id} />
          ))}
        </div>
      )}
    </nav>
  );
}
