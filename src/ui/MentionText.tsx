import { extractMentions } from '../model';
import { MentionChip } from './MentionChip';
import { usePeople } from './people/usePeople';

// A text with its mentions as chips (stage #4149, MN4, decision 17): `Hi @[ana@example.com]!` reads "Hi (Ana)!". It is
// the view of a `mentions` field that is not being edited; the conversations reuse it (MN5, MN6).

interface MentionTextProps {
  readonly text: string;
  /** The view repeats a control that already has the text (the field's editor): hidden from assistive tech. */
  readonly decorative?: boolean;
  readonly class?: string;
}

export function MentionText({
  text,
  decorative = false,
  class: extra,
}: MentionTextProps) {
  const people = usePeople();
  const parts: preact.ComponentChildren[] = [];
  let at = 0;
  for (const mention of extractMentions(text)) {
    if (mention.start > at) parts.push(text.slice(at, mention.start));
    parts.push(<MentionChip key={mention.start} person={people.faceOf(mention.email)} />);
    at = mention.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return (
    <span
      class={extra === undefined ? 'mention-text' : `mention-text ${extra}`}
      aria-hidden={decorative ? 'true' : undefined}
    >
      {parts}
    </span>
  );
}
