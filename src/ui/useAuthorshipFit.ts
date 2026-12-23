import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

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

/**
 * Line ref and whether it is compact. Re-measures on every render, resize and font load. The ref
 * is a callback: the line may appear after mounting, and is observed from then on.
 */
export function useAuthorshipFit(): {
  readonly ref: (line: HTMLDivElement | null) => void;
  readonly compact: boolean;
} {
  const [line, ref] = useState<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  const measure = useRef(() => {});
  measure.current = () => {
    if (line) setCompact(needsCompact(line));
  };
  useLayoutEffect(() => measure.current());
  useEffect(() => {
    if (!line) return;
    void document.fonts?.ready.then(() => measure.current());
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(line);
    return () => observer.disconnect();
  }, [line]);
  return { ref, compact };
}
