import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';

// The authorship line of Details (stage #5758, decision 67): when the two parts with the names do
// not fit on one row of the panel, every signed part takes the compact form. The measurement is
// done here, before paint, and becomes the `is-compact` class.

/**
 * Whether the line, on one row and with the names, is wider than it has room for. The
 * `is-measuring` class lays it out that way whatever form it is in, for this read only.
 */
function needsCompact(line: HTMLElement): boolean {
  const room = line.clientWidth;
  line.classList.add('is-measuring');
  const needed = line.offsetWidth;
  line.classList.remove('is-measuring');
  return needed > room;
}

/** Line ref and whether it is compact. Re-measures on every render, resize and font load. */
export function useAuthorshipFit(): {
  readonly ref: RefObject<HTMLDivElement | null>;
  readonly compact: boolean;
} {
  const ref = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const measure = useRef(() => {});
  measure.current = () => {
    const el = ref.current;
    if (el) setCompact(needsCompact(el));
  };
  useLayoutEffect(() => measure.current());
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    void document.fonts?.ready.then(() => measure.current());
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, compact };
}
