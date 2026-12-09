import { Avatar } from './people/Avatar';
import type { PersonOption } from './people/personOptions';

// A person as a chip (stage #4149, MN4, decisions 15 and 17): the photo (#4146's `Avatar`) and the current name, or
// the email for someone who is not in the project. Shared by the `person` field, the chips view of a `mentions`
// field and, later, the conversations (MN5, MN6).

interface MentionChipProps {
  readonly person: PersonOption;
  /** What follows the name inside the chip (the remove button of a `person` field). */
  readonly children?: preact.ComponentChildren;
}

export function MentionChip({ person, children }: MentionChipProps) {
  return (
    <span class="mention-chip">
      <Avatar
        name={person.name}
        initials={person.initials}
        color={person.color}
        photoUrl={person.photoUrl}
        size="sm"
      />
      <span class="mention-chip-name">{person.name}</span>
      {children}
    </span>
  );
}
