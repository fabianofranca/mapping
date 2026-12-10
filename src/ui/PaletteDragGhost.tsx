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

/** Moves the drag chip so that its center sits under the pointer (client pixels). */
export function movePaletteDragGhost(x: number, y: number): void {
  if (!host) return;
  host.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
}

/**
 * Shows the drag chip of a Palette type: a small live chip with the type's name (and the
 * container icon), centered under the pointer and moved on every pointer move
 * (`movePaletteDragGhost`) until `clearPaletteDragGhost` removes it. Built with JSX; no
 * `setDragImage`.
 */
export function showPaletteDragGhost(type: PaletteDragType, x: number, y: number): void {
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
  movePaletteDragGhost(x, y);
}
