import { useContext } from 'preact/hooks';
import { faceOf, peopleDirectory, type Face, type ThreadAuthor } from '../../model';
import { EditorContext } from '../EditorContext';
import { Avatar, type AvatarSize } from './Avatar';

/** What a conversation or a History row draws for an author: the face and the photo `blob:` URL. */
export interface AuthorFace {
  readonly face: Face;
  readonly photoUrl: string | null;
}

const NO_PEOPLE = peopleDirectory([], []);

/**
 * The face of an author in the open project: a profile with the author's email gives its current
 * name, color and photo; without one, the stored name and the initials. Reads the memoized
 * directory (`peopleDirectory`), with no lookup in a loop. Outside an editor (no project open)
 * there are no people and the stored name is used.
 */
export function useAuthorFace(author: ThreadAuthor): AuthorFace {
  return useAuthorFaces([author])[0] as AuthorFace;
}

/** The faces of several authors in one read of the directory (a row of faces, with no hook in a loop). */
export function useAuthorFaces(authors: readonly ThreadAuthor[]): AuthorFace[] {
  const editor = useContext(EditorContext);
  const session = editor?.session;
  const directory = session
    ? peopleDirectory(session.people.list.value, session.threads.list.value)
    : NO_PEOPLE;
  return authors.map((author) => {
    const face = faceOf(directory, author);
    const photoUrl =
      face.profile && session ? session.people.photoUrl(face.profile.id) : null;
    return { face, photoUrl };
  });
}

/** The circle of an author: photo or initials of the profile, the stored initials, or the agent's AG. */
export function AuthorAvatar({
  author,
  size,
  alone,
}: {
  readonly author: ThreadAuthor;
  readonly size?: AvatarSize;
  readonly alone?: boolean;
}) {
  const { face, photoUrl } = useAuthorFace(author);
  return (
    <Avatar
      name={face.name}
      initials={face.initials}
      color={face.color}
      photoUrl={photoUrl}
      size={size}
      alone={alone}
      agent={author.kind === 'agent'}
    />
  );
}
