import { computed, signal, type ReadonlySignal } from '@preact/signals';
import {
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

function sameLookup(a: PeopleLookup, b: PeopleLookup): boolean {
  if (a.size !== b.size) return false;
  for (const [email, name] of a) if (b.get(email) !== name) return false;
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
