import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Tooltip } from '../controls';

interface FaceTipProps {
  /** The person's name: the tip and, in the compact form, the button's accessible name. */
  readonly name: string;
  /** The name is not written beside the face: the face is a button that shows it. */
  readonly compact: boolean;
  /** The avatar. */
  readonly children: ComponentChildren;
}

/** The face as a button: a tap or Enter pins the name; Esc, another tap or a tap outside close it. */
function FaceButton({ name, children }: Omit<FaceTipProps, 'compact'>) {
  const [pinned, setPinned] = useState(false);
  // A click closed the name: no tip is left for Esc to close, so Esc goes on to the editor.
  const [closedByClick, setClosedByClick] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!pinned) return undefined;
    const close = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !root.current?.contains(e.target)) {
        setPinned(false);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [pinned]);
  return (
    <span
      ref={root}
      class="face-tip"
      onPointerEnter={() => setClosedByClick(false)}
      onFocusOut={() => {
        setPinned(false);
        setClosedByClick(false);
      }}
    >
      <Tooltip
        label={name}
        open={pinned}
        onDismiss={closedByClick ? undefined : () => setPinned(false)}
      >
        {/* Exception to Button: the face is the button (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
        <button
          type="button"
          class="face-tip-button"
          aria-label={name}
          aria-expanded={pinned}
          onClick={(e) => {
            // `detail` is 0 for Enter and Space: there the focus still shows the tip.
            setClosedByClick(pinned && e.detail > 0);
            setPinned(!pinned);
          }}
        >
          {children}
        </button>
      </Tooltip>
    </span>
  );
}

/**
 * The name on a person's circle (stage #5758, decision 70): on hover in both forms; in the compact
 * one the circle also takes the keyboard and the tap. In the full form it is no focus stop,
 * because the name is written beside it.
 */
export function FaceTip({ name, compact, children }: FaceTipProps) {
  if (compact) return <FaceButton name={name}>{children}</FaceButton>;
  return (
    <span class="face-tip">
      <Tooltip label={name}>{children}</Tooltip>
    </span>
  );
}
