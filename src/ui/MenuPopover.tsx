import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { returnFocusToTrigger } from './focus';
import { Icon } from './icons';
import { menuKeyDown, useFocusFirstItem } from './useMenuNavigation';

// Popover menu (the "project ▾" of the main bar). It does not use a dialog: closes with Esc,
// on click outside and on choosing an item, and works on `file://` (no new API). On every
// close, the focus that was on the menu returns to the button (stage 8, F6). A menu that would
// cross the bottom of the visible area (the panel's scrolling body or the window) opens upward when
// there is room above, and otherwise scrolls into view (CL1.1, stage #2798).

/** The visible band (top and bottom, in screen px) that the menu of `host` has to fit in. */
function visibleBand(host: HTMLElement): { top: number; bottom: number } {
  let top = 0;
  let bottom = window.innerHeight;
  for (let el = host.parentElement; el; el = el.parentElement) {
    if (getComputedStyle(el).overflowY === 'visible') continue;
    const r = el.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
  }
  return { top, bottom };
}

/** Where the open menu goes: `up` when it overflows below and fits above, else scrolled into view. */
function placeMenu(host: HTMLElement, list: HTMLElement): boolean {
  const band = visibleBand(host);
  const below = list.getBoundingClientRect();
  if (below.bottom <= band.bottom) return false;
  if (host.getBoundingClientRect().top - band.top >= below.height) return true;
  list.scrollIntoView({ block: 'nearest' });
  return false;
}

interface MenuPopoverProps {
  /** Text of the button that opens the menu. */
  readonly label: string;
  /** Accessible name of the button: starts with the visible text (WCAG 2.5.3), e.g. "Bulk: …". */
  readonly buttonLabel?: string;
  readonly class?: string;
  /** Menu items (buttons with `role="menuitem"`); a click on any of them closes the popover. */
  readonly children: ComponentChildren;
}

export function MenuPopover({
  label,
  buttonLabel,
  class: extra,
  children,
}: MenuPopoverProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);

  const close = () => {
    returnFocusToTrigger(root.current, trigger.current);
    setOpen(false);
  };

  // In a layout effect: the outside click counts from the commit that opens the menu.
  useLayoutEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Before the paint: measures the menu opened below and flips it upward if it does not fit.
  useLayoutEffect(() => {
    if (!open) {
      setUp(false);
      return;
    }
    if (root.current && list.current) setUp(placeMenu(root.current, list.current));
  }, [open]);

  useFocusFirstItem(root, open);

  return (
    <div
      class={extra ? `menu-popover ${extra}` : 'menu-popover'}
      ref={root}
      onKeyDown={menuKeyDown(root, open, close)}
    >
      <button
        ref={trigger}
        type="button"
        class="menu-trigger"
        aria-label={buttonLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span class="menu-trigger-text">{label}</span>
        <Icon name="chevronDown" />
      </button>
      {open && (
        // Closes on capture, before the click reaches the item: focus is already on the trigger
        // when the item acts (a dialog opened by it keeps the trigger as its opener).
        // The list only leaves on the next render, so the item still receives the click.
        <div
          ref={list}
          class={up ? 'menu-list menu-list-up' : 'menu-list'}
          role="menu"
          onClickCapture={close}
        >
          {children}
        </div>
      )}
    </div>
  );
}
