import { useMemo } from 'preact/hooks';
import { peopleDirectory, type PeopleDirectory } from '../../model';
import { useOptionalEditor } from '../EditorContext';
import {
  mentionItems,
  personFace,
  personOptions,
  type PersonOption,
} from './personOptions';
import type { SuggestionItem } from '../suggestions';

// The project's people for the editors of #4149's MN4 (the `person` field, the `@` list, the chips): the directory
// of #4146 read from the editor's session, with the photo URLs. Outside the editor (the Catalog Playground) there
// are no people, so the lists are empty and a chip shows the email.

/** What an editor reads to list and draw people. */
export interface PeopleView {
  readonly directory: PeopleDirectory | null;
  /** Profiles, then authors from conversations. */
  readonly options: readonly PersonOption[];
  /** The face of a chip for `email`. */
  readonly faceOf: (email: string) => PersonOption;
  /** The `@` list items (name, email, face); empty without people. */
  readonly mentionItems: readonly SuggestionItem[];
}

const EMPTY: PeopleView = {
  directory: null,
  options: [],
  faceOf: (email) =>
    personFace(
      {
        profiles: [],
        authors: [],
        duplicates: [],
        byEmail: new Map(),
      },
      email,
      () => null,
    ),
  mentionItems: [],
};

/**
 * The people of the open project. Reading `session.people.list` and `session.threads.list` here subscribes the
 * component, so a profile created or renamed redraws the lists and chips.
 */
export function usePeople(): PeopleView {
  const editor = useOptionalEditor();
  const session = editor?.session;
  const profiles = session?.people.list.value;
  const threads = session?.threads.list.value;
  // The photos load after the profiles: reading their URLs here subscribes to them, and a new one rebuilds the view.
  const photos = (profiles ?? [])
    .map((person) => session?.people.photoUrl(person.id) ?? '')
    .join('|');
  return useMemo(() => {
    if (!session || !profiles || !threads) return EMPTY;
    const directory = peopleDirectory(profiles, threads);
    const photoUrlOf = (person: { id: string }) => session.people.photoUrl(person.id);
    const options = personOptions(directory, photoUrlOf);
    return {
      directory,
      options,
      faceOf: (email: string) => personFace(directory, email, photoUrlOf),
      mentionItems: mentionItems(options),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, profiles, threads, photos]);
}

/** What a text editor needs for a field that may take mentions: whether it does, and the people for its `@` list. */
export interface MentionSupport {
  readonly enabled: boolean;
  /** The `@` list items; `undefined` when the field takes no mentions. */
  readonly items: readonly SuggestionItem[] | undefined;
}

const NO_MENTIONS: MentionSupport = { enabled: false, items: undefined };

export function useMentions(enabled: boolean): MentionSupport {
  const people = usePeople();
  return enabled ? { enabled, items: people.mentionItems } : NO_MENTIONS;
}
