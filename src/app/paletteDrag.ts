import { DRAG_THRESHOLD } from '../canvas/gestureMachine';
import {
  clearPaletteDragGhost,
  movePaletteDragGhost,
  showPaletteDragGhost,
  type PaletteDragType,
} from '../ui/PaletteDragGhost';
import { setDraggedComponent } from './componentDrag';

// The drag of a Palette type on pointer events (stage #4733, decision 16): one path for the mouse, the
// pen and the finger, in place of HTML5 drag and drop. A `pointerdown` on a type row arms it; the
// threshold starts it; the chip follows the pointer; a release over the canvas drops through the host.

/** Movement (px) of a finger from which the Palette drag starts, when it is mostly horizontal. */
export const PALETTE_TOUCH_THRESHOLD = 10;

/** The type being pressed: what to drag and what the chip shows. */
export interface PaletteDragPress extends PaletteDragType {
  readonly specId: string;
  readonly typeId: string;
}

/** What the drag asks of the editor (implemented by `useComponentDrop`). */
export interface PaletteDragHost {
  /** Not with a locked project, in View or in review. */
  accepts(): boolean;
  /** Is the client point over the canvas area? */
  overCanvas(x: number, y: number): boolean;
  /** Lights the drop target under the client point. */
  hover(x: number, y: number): void;
  /** Turns the drop target off. */
  clear(): void;
  /** Creates the instance at the client point (one undo entry). */
  drop(x: number, y: number): void;
}

/** Is the client point over the canvas area (and not over a window or popup on top of it)? */
export function canvasAreaContains(x: number, y: number): boolean {
  if (typeof document.elementFromPoint !== 'function') return false;
  return document.elementFromPoint(x, y)?.closest('[data-canvas-area]') != null;
}

type Verdict = 'wait' | 'start' | 'reject';

/** Decides from the movement since the press whether the drag starts (touch: only if mostly horizontal). */
function startVerdict(kind: string, dx: number, dy: number): Verdict {
  const touch = kind === 'touch';
  if (Math.hypot(dx, dy) < (touch ? PALETTE_TOUCH_THRESHOLD : DRAG_THRESHOLD))
    return 'wait';
  if (!touch) return 'start';
  return Math.abs(dx) > Math.abs(dy) ? 'start' : 'reject';
}

let stop: (() => void) | null = null;

/** Ends the drag or the press in progress (nothing is written). */
export function cancelPaletteDrag(): void {
  stop?.();
}

const preventTouchScroll = (e: Event) => {
  if (e.cancelable) e.preventDefault();
};

/**
 * Arms the drag on a `pointerdown` of a type row. Everything is released when the drag ends, however
 * it ends (release, Esc, a second pointer, `pointercancel`, a press that never became a drag).
 */
export function startPaletteDragPress(
  e: PointerEvent,
  press: PaletteDragPress,
  host: PaletteDragHost,
): void {
  cancelPaletteDrag();
  if (!e.isPrimary || e.button !== 0 || !host.accepts()) return;
  const { pointerId, pointerType: kind } = e;
  const origin = { x: e.clientX, y: e.clientY };
  const holder = e.currentTarget instanceof Element ? e.currentTarget : null;
  let dragging = false;
  // The target is recomputed at most once per frame, from the latest pointer position.
  let frame = 0;

  const end = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('pointerdown', onOtherPointer, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', onCancel);
    window.removeEventListener('contextmenu', onCancel);
    window.removeEventListener('touchmove', preventTouchScroll);
    if (holder?.hasPointerCapture?.(pointerId)) holder.releasePointerCapture(pointerId);
    if (dragging) {
      clearPaletteDragGhost();
      setDraggedComponent(null);
      host.clear();
    }
    if (stop === end) stop = null;
  };

  const begin = (x: number, y: number) => {
    dragging = true;
    setDraggedComponent({ specId: press.specId, typeId: press.typeId });
    showPaletteDragGhost(press, x, y);
    try {
      holder?.setPointerCapture?.(pointerId);
    } catch {
      // The pointer is already gone: the release or cancel events end the drag.
    }
    window.addEventListener('touchmove', preventTouchScroll, { passive: false });
  };

  const update = (x: number, y: number) => {
    movePaletteDragGhost(x, y);
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (host.overCanvas(x, y)) host.hover(x, y);
      else host.clear();
    });
  };

  function onMove(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return;
    if (!dragging) {
      const verdict = startVerdict(kind, ev.clientX - origin.x, ev.clientY - origin.y);
      if (verdict === 'wait') return;
      if (verdict === 'reject') return end();
      begin(ev.clientX, ev.clientY);
    }
    update(ev.clientX, ev.clientY);
  }

  function onUp(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return;
    try {
      // The dragged type is still set while the host writes; the ghost and the target go away after.
      if (dragging && host.overCanvas(ev.clientX, ev.clientY)) {
        host.drop(ev.clientX, ev.clientY);
      }
    } finally {
      end();
    }
  }

  function onCancel() {
    end();
  }

  // A second pointer (another finger) or another button of the mouse cancels.
  function onOtherPointer(ev: PointerEvent) {
    if (ev.pointerId !== pointerId || ev.button !== 0) end();
  }

  // Esc during the drag cancels and does not reach the editor shortcuts (the selection stays).
  function onKey(ev: KeyboardEvent) {
    if (ev.key !== 'Escape') return;
    if (dragging) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
    }
    end();
  }

  stop = end;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('pointerdown', onOtherPointer, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', onCancel);
  window.addEventListener('contextmenu', onCancel);
}
