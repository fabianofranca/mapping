import { t } from '../../i18n';
import { clampColumnWidth, COLUMN_MAX, COLUMN_MIN } from '../../store/tableColumns';

// The handle on the right border of a value column's header (decision 11 of #4118): a vertical
// separator that is dragged (pointer capture, so leaving it does not end the drag; mouse, pen and
// touch), fits the content on double-click and moves with ←/→ when focused.

/** Step of ←/→, and of Shift+←/→. */
export const KEY_STEP = 16;
export const KEY_STEP_LARGE = 64;

export interface ColumnResizerProps {
  /** The column's name (its label). */
  readonly name: string;
  /** The width shown now, in px. */
  readonly width: number;
  /** A width while dragging (not saved yet). */
  readonly onResize: (width: number) => void;
  /** A final width: the end of a drag or a key step (saved). */
  readonly onCommit: (width: number) => void;
  /** Double-click: fit to the content. */
  readonly onFit: () => void;
}

export function ColumnResizer({
  name,
  width,
  onResize,
  onCommit,
  onFit,
}: ColumnResizerProps) {
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const handle = e.currentTarget as HTMLElement;
    e.preventDefault();
    e.stopPropagation();
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      // Without capture the drag still follows the pointer while it is over the handle.
    }
    const origin = e.clientX;
    let latest = width;
    const move = (ev: PointerEvent) => {
      latest = clampColumnWidth(width + ev.clientX - origin);
      onResize(latest);
    };
    // The release and the cancel end the drag the same way: the width shown is the one saved.
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (latest !== width) onCommit(latest);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    onCommit(clampColumnWidth(width + (e.key === 'ArrowRight' ? step : -step)));
  };

  return (
    <span
      class="column-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('typed.columnWidth', { name })}
      aria-valuenow={width}
      aria-valuemin={COLUMN_MIN}
      aria-valuemax={COLUMN_MAX}
      title={t('typed.columnWidthHint')}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDblClick={(e) => {
        e.stopPropagation();
        onFit();
      }}
    />
  );
}
