import type { RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

// The focused row of a windowed list (stage #4083, LP2; shared with the tables in stage #4262): while a
// row has focus its key is kept, and the window draws it even outside the rows in view, so focus never
// falls to `body` because the window moved.

/** The key a row carries: `data-key` (the Tree's `li`) or `data-row` (a table's `tr`). */
function keyOfRow(row: HTMLElement | null | undefined): string | null {
  return row?.dataset.key ?? row?.dataset.row ?? null;
}

/**
 * Follows focus inside the list: while a row has focus, its key is kept (the window draws it even
 * outside the rows in view). `rowSelector` finds the row of a focused node (`li[data-key]` for the
 * Tree, `tr[data-row]` for the tables). Focus never falls to `body` because the window moved.
 */
export function useFocusedRow(
  list: RefObject<HTMLElement | null>,
  active: boolean,
  measure: () => void,
  rowSelector: string,
): { readonly focused: string | null; readonly clear: () => void } {
  const [focused, setFocused] = useState<string | null>(null);
  const clear = useRef(() => setFocused(null)).current;
  useLayoutEffect(() => {
    const el = list.current;
    if (!active || !el) {
      setFocused(null);
      return;
    }
    const rowOf = (node: Element | null) => node?.closest<HTMLElement>(rowSelector);
    const current = document.activeElement;
    if (current && el.contains(current)) setFocused(keyOfRow(rowOf(current)));
    const onIn = (e: FocusEvent) => {
      setFocused(keyOfRow(rowOf(e.target as Element | null)));
      // The browser scrolled the focused row into view: the window follows now, not a frame later.
      measure();
    };
    const onOut = (e: FocusEvent) => {
      if (!el.contains(e.relatedTarget as Node | null)) setFocused(null);
    };
    el.addEventListener('focusin', onIn);
    el.addEventListener('focusout', onOut);
    return () => {
      el.removeEventListener('focusin', onIn);
      el.removeEventListener('focusout', onOut);
    };
  }, [list, active, measure, rowSelector]);
  return { focused, clear };
}
