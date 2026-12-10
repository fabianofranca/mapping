import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { extractMentions } from '../model';
import { MentionText } from './MentionText';

// The box of a `mentions` field's editor (stage #4149, MN4, decision 17): while nobody edits it and its text has at
// least one mention, the text shows with chips inside the field's box; focusing the editor (a click or Tab) shows the
// stored text `@[email]`, as a formula in a spreadsheet. The editor stays in the box with its name and value, so
// assistive tech reads the stored text; the chips view is a decorative `aria-hidden` layer over it.

interface MentionBoxProps {
  /** The saved text of the field. */
  readonly text: string;
  /** The field takes mentions (`mentions: true`); without it the children show as they are. */
  readonly enabled: boolean;
  readonly children: ComponentChildren;
}

export function MentionBox({ text, enabled, children }: MentionBoxProps) {
  const [focused, setFocused] = useState(false);
  if (!enabled) return <>{children}</>;
  const chips = !focused && extractMentions(text).length > 0;
  return (
    <div
      class={chips ? 'mention-box is-chips' : 'mention-box'}
      onFocusIn={() => setFocused(true)}
      onFocusOut={(e) => {
        const next = e.relatedTarget;
        // Focus that leaves with the window (no target, the editor still the active element) is not an edit ending.
        if (next === null && e.currentTarget.contains(document.activeElement)) return;
        if (!(next instanceof Node) || !e.currentTarget.contains(next)) setFocused(false);
      }}
    >
      {children}
      {chips && (
        <div class="mention-box-view" aria-hidden="true">
          <MentionText text={text} decorative />
        </div>
      )}
    </div>
  );
}
