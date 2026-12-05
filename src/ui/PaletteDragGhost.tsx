import { render } from 'preact';
import { Icon } from './icons';

/** The minimum of a Palette type the drag chip needs. */
export interface PaletteDragType {
  name: string;
  container: boolean;
}

let host: HTMLElement | null = null;

/** Removes the drag chip from the document, if there is one. */
export function clearPaletteDragGhost(): void {
  if (!host) return;
  render(null, host);
  host.remove();
  host = null;
}

/**
 * Sets the drag image of a Palette type: a small chip with the type's name (and the container
 * icon), centered under the cursor. Built with JSX in a host off the screen; it only lives for
 * the browser's snapshot, so it is removed right after `dragstart` returns.
 */
export function setPaletteDragImage(
  dataTransfer: DataTransfer,
  type: PaletteDragType,
): void {
  clearPaletteDragGhost();
  const el = document.createElement('div');
  el.className = 'palette-drag-ghost';
  el.setAttribute('aria-hidden', 'true');
  render(
    <>
      <span>{type.name}</span>
      {type.container && <Icon name="containerMark" />}
    </>,
    el,
  );
  document.body.appendChild(el);
  host = el;
  const { width, height } = el.getBoundingClientRect();
  dataTransfer.setDragImage(el, width / 2, height / 2);
  setTimeout(() => {
    if (host === el) clearPaletteDragGhost();
  }, 0);
}
