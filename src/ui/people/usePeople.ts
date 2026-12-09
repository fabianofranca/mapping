import { computed, type ReadonlySignal } from '@preact/signals';
import type { ProjectSession } from '../../store/session';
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

const views = new WeakMap<object, ReadonlySignal<PeopleView>>();

/** The view of a session's people, built once per session and rebuilt only when a profile, a conversation or a photo changes. */
function viewOf(session: ProjectSession): ReadonlySignal<PeopleView> {
  let view = views.get(session);
  if (!view) {
    view = computed(() => {
      const directory = peopleDirectory(
        session.people.list.value,
        session.threads.list.value,
      );
      // Reading the photo URLs here subscribes to them: the photos load after the profiles.
      const photoUrlOf = (person: { id: string }) => session.people.photoUrl(person.id);
      const options = personOptions(directory, photoUrlOf);
      return {
        directory,
        options,
        faceOf: (email: string) => personFace(directory, email, photoUrlOf),
        mentionItems: mentionItems(options),
      };
    });
    views.set(session, view);
  }
  return view;
}

/**
 * The people of the open project: one shared view per session, so an editor that never lists people costs nothing.
 * Reading it subscribes the component, so a profile created or renamed redraws the lists and chips.
 */
export function usePeople(): PeopleView {
  const session = useOptionalEditor()?.session;
  return session ? viewOf(session).value : EMPTY;
}

/** What a text editor needs for a field that may take mentions: whether it does, and the people for its `@` list. */
export interface MentionSupport {
  readonly enabled: boolean;
  /** The `@` list items; `undefined` when the field takes no mentions. */
  readonly items: readonly SuggestionItem[] | undefined;
}

const NO_MENTIONS: MentionSupport = { enabled: false, items: undefined };

export function useMentions(enabled: boolean): MentionSupport {
  const session = useOptionalEditor()?.session;
  if (!enabled || !session) return NO_MENTIONS;
  return { enabled, items: viewOf(session).value.mentionItems };
}
