import type { Person, PersonColor } from '../../model/people';
import { nameInitials } from '../../model/threadUsers';
import { useEditor } from '../EditorContext';

export type AvatarSize = 'sm' | 'md' | 'lg';

export interface AvatarProps {
  readonly name: string;
  readonly initials: string;
  readonly color: PersonColor;
  /** `blob:` URL of the photo (`src/storage/personPhoto.ts`); without it, the initials. */
  readonly photoUrl?: string | null;
  readonly size?: AvatarSize;
  /** The agent's "AG" badge, in place of a person. */
  readonly agent?: boolean;
  /** Exposed to assistive tech with the name; by default decorative, next to a visible name. */
  readonly alone?: boolean;
}

/** Accessibility attributes: decorative by default, named by the person with `alone`. */
function a11y(name: string, alone: boolean, photo: boolean) {
  if (!alone) return { 'aria-hidden': 'true' as const };
  return photo ? {} : { role: 'img' as const, 'aria-label': name };
}

/** A person's circle: photo, or initials on the person's color, or the agent's badge. */
export function Avatar({
  name,
  initials,
  color,
  photoUrl,
  size = 'md',
  agent = false,
  alone = false,
}: AvatarProps) {
  const cls = `avatar avatar-${size} ${agent ? 'avatar-agent' : `avatar-${color}`}`;
  const photo = !agent && !!photoUrl;
  return (
    <span class={cls} {...a11y(name, alone, photo)}>
      {photo ? <img class="avatar-photo" src={photoUrl} alt={alone ? name : ''} /> : null}
      {photo ? null : agent ? 'AG' : initials}
    </span>
  );
}

/** The avatar of a project person: the photo comes from the editor's people session. */
export function PersonAvatar({
  person,
  size,
  alone,
}: {
  readonly person: Person;
  readonly size?: AvatarSize;
  readonly alone?: boolean;
}) {
  const { session } = useEditor();
  return (
    <Avatar
      name={person.name}
      initials={nameInitials(person.name)}
      color={person.color}
      photoUrl={session.people.photoUrl(person.id)}
      size={size}
      alone={alone}
    />
  );
}
