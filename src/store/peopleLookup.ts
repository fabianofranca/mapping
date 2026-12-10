import { computed, effect, signal, type ReadonlySignal } from '@preact/signals';
import {
  mentionFaceOf,
  peopleDirectory,
  peopleLookupOf,
  type PeopleLookup,
  type Person,
  type Thread,
} from '../model';

// The people's names for the drawing (stage #4149, MN2, decision 13): normalized email → current name, over the
// people directory (#4146). The canvas, the layout hook, the Proposed view and the previews read it, so a mention
// draws `@Name` and a `person` field draws its names, measured as drawn. The drawing cache compares the lookup by
// identity: it changes only when a name does (a profile renamed or added, an author's name changed), never on an
// unrelated change of a profile or a conversation.

/** The lookup of a project with no people (and of no project): nobody is known, so the email shows. */
export const NO_PEOPLE_LOOKUP: PeopleLookup = new Map();

const NO_LOOKUP: ReadonlySignal<PeopleLookup> = signal(NO_PEOPLE_LOOKUP);

/** Where the people come from: the session's people (`session.people.list`) and conversations (`session.threads.list`). */
export interface PeopleLookupSources {
  readonly people: ReadonlySignal<readonly Person[]>;
  readonly threads: ReadonlySignal<readonly Thread[]>;
}

/** The face a mention chip draws for the email: what a change of it must redraw (CL1, F6: a photo given later). */
function sameFace(a: PeopleLookup, b: PeopleLookup, email: string): boolean {
  const x = mentionFaceOf(a, email);
  const y = mentionFaceOf(b, email);
  return (
    x.color === y.color &&
    x.initials === y.initials &&
    x.person === y.person &&
    x.photo === y.photo
  );
}

function sameLookup(a: PeopleLookup, b: PeopleLookup): boolean {
  if (a.size !== b.size) return false;
  for (const [email, name] of a) {
    if (b.get(email) !== name || !sameFace(a, b, email)) return false;
  }
  return true;
}

/**
 * The lookup of the project's people, a `computed` of `peopleLookupOf` over its directory; an empty one without
 * a project (`null`). The same map while no name changed, so nothing is redrawn for nothing.
 */
export function peopleLookup(
  sources: PeopleLookupSources | null,
): ReadonlySignal<PeopleLookup> {
  if (sources === null) return NO_LOOKUP;
  let last: PeopleLookup = NO_PEOPLE_LOOKUP;
  return computed(() => {
    const next = peopleLookupOf(
      peopleDirectory(sources.people.value, sources.threads.value),
    );
    if (sameLookup(next, last)) return last;
    last = next.size === 0 ? NO_PEOPLE_LOOKUP : next;
    return last;
  });
}

/**
 * The lookup of the project open in the editor, for the app's texts (stage #4149, MN4, decision 18): the Tree, the
 * List, the breadcrumbs, the Details titles and the review rows show a `mentions` value as `@Name` and a `person` value
 * as its names. A text built outside a component reads it here, so it follows a renamed profile; one that has the
 * lookup in hand (a test, a surface with its own session) passes it instead.
 */
export const shownPeople = signal<PeopleLookup>(NO_PEOPLE_LOOKUP);

/** Makes `source` the lookup the app's texts read; returns the stop (the editor closing clears it). */
export function bindShownPeople(source: ReadonlySignal<PeopleLookup>): () => void {
  const stop = effect(() => {
    shownPeople.value = source.value;
  });
  return () => {
    stop();
    if (shownPeople.peek() === source.peek()) shownPeople.value = NO_PEOPLE_LOOKUP;
  };
}
