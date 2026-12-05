import { personColorFor, personPhotoPath, type Person, type PersonColor } from './people';
import type { Thread, ThreadAuthor } from './thread';
import { initials, nameInitials, normalizeEmail } from './threadUsers';

// The people directory (stage #4146, decision 9): the readable profiles plus the authors who appear
// only in conversations. Pure and memoized by the people list and the thread list, so the UI reads it
// in every render without lookups in loops.

/** An author of the conversations whose email matches no profile ("No profile"). */
export interface DirectoryAuthor {
  /** Normalized email. */
  readonly email: string;
  /** Name stored in the author's latest message. */
  readonly name: string;
  readonly profile: null;
}

/** Profiles that share one email (a git merge of two creations): both are read, one answers. */
export interface PersonDuplicateGroup {
  /** Normalized email. */
  readonly email: string;
  /** The one lookups answer: the latest `updatedAt`, then the smaller `id`. */
  readonly winner: Person;
  /** Every profile of the group, the winner first, the others by the same order. */
  readonly people: readonly Person[];
}

export interface PeopleDirectory {
  /** Every readable profile, by name (then `id`). */
  readonly profiles: readonly Person[];
  /** Authors who appear only in conversations (human messages and `resolved.by`), by name. */
  readonly authors: readonly DirectoryAuthor[];
  /** Groups of profiles with the same email. */
  readonly duplicates: readonly PersonDuplicateGroup[];
  /** Normalized email → the profile that answers it. */
  readonly byEmail: ReadonlyMap<string, Person>;
}

/** What to draw for an author: name, initials, color, photo path and the profile it came from. */
export interface Face {
  readonly name: string;
  readonly initials: string;
  readonly color: PersonColor;
  /** Path of the photo relative to the project root, or `null`. */
  readonly photoPath: string | null;
  /** The profile, or `null` ("No profile" and the agent). */
  readonly profile: Person | null;
}

/** Fixed locale for sorting: the same order in Node and in the browser, whatever the machine's language. */
const PEOPLE_LOCALE = 'pt-BR';

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The winner first: latest `updatedAt`, then the smaller `id`. */
function compareAnswering(a: Person, b: Person): number {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || compareText(a.id, b.id);
}

function compareByName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, PEOPLE_LOCALE);
}

function groupByEmail(people: readonly Person[]): Map<string, Person[]> {
  const groups = new Map<string, Person[]>();
  for (const p of people) {
    const key = normalizeEmail(p.email);
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key, [p]);
  }
  return groups;
}

interface Seen {
  name: string;
  at: string;
}

function noteAuthor(seen: Map<string, Seen>, email: string, name: string, at: string) {
  const key = normalizeEmail(email);
  if (key === '') return;
  const prev = seen.get(key);
  // The name follows the latest message; on a tie the later one in input order.
  if (!prev || Date.parse(at) >= Date.parse(prev.at))
    seen.set(key, { name: name.trim(), at });
}

function conversationAuthors(threads: readonly Thread[]): Map<string, Seen> {
  const seen = new Map<string, Seen>();
  for (const t of threads) {
    for (const m of t.messages) {
      if (m.author.kind === 'human')
        noteAuthor(seen, m.author.email ?? '', m.author.name, m.at);
    }
    if (t.resolved)
      noteAuthor(seen, t.resolved.by.email, t.resolved.by.name, t.resolved.at);
  }
  return seen;
}

function buildDirectory(
  people: readonly Person[],
  threads: readonly Thread[],
): PeopleDirectory {
  const byEmail = new Map<string, Person>();
  const duplicates: PersonDuplicateGroup[] = [];
  for (const [email, group] of groupByEmail(people)) {
    const ordered = [...group].sort(compareAnswering);
    const winner = ordered[0] as Person;
    byEmail.set(email, winner);
    if (ordered.length > 1) duplicates.push({ email, winner, people: ordered });
  }
  const authors: DirectoryAuthor[] = [];
  for (const [email, { name }] of conversationAuthors(threads)) {
    if (!byEmail.has(email)) authors.push({ email, name, profile: null });
  }
  return {
    profiles: [...people].sort((a, b) => compareByName(a, b) || compareText(a.id, b.id)),
    authors: authors.sort((a, b) => compareByName(a, b) || compareText(a.email, b.email)),
    duplicates: duplicates.sort((a, b) => compareText(a.email, b.email)),
    byEmail,
  };
}

const cache = new WeakMap<
  readonly Person[],
  WeakMap<readonly Thread[], PeopleDirectory>
>();

/**
 * The directory of the project, memoized by the two lists (the same arrays give the same object).
 * A new array with the same content builds a new directory. The lists are immutable: a caller
 * passes a new array after every change and never mutates one in place (a mutated array keeps
 * answering the cached directory).
 */
export function peopleDirectory(
  people: readonly Person[],
  threads: readonly Thread[],
): PeopleDirectory {
  let byThreads = cache.get(people);
  if (!byThreads) {
    byThreads = new WeakMap();
    cache.set(people, byThreads);
  }
  let directory = byThreads.get(threads);
  if (!directory) {
    directory = buildDirectory(people, threads);
    byThreads.set(threads, directory);
  }
  return directory;
}

/** The profile that answers the email (case and spaces ignored), or `null`. */
export function personFor(
  directory: PeopleDirectory,
  email: string | null | undefined,
): Person | null {
  const key = normalizeEmail(email);
  return key === '' ? null : (directory.byEmail.get(key) ?? null);
}

/**
 * What to draw for an author. A person with a profile gets the profile's current name, color and
 * photo (the name stored in a message does not win); without a profile, the stored name and the
 * color derived from the email. The agent is never a person: its name, `AG` and no photo (the UI
 * keeps its own AG avatar).
 */
export function faceOf(directory: PeopleDirectory, author: ThreadAuthor): Face {
  if (author.kind === 'agent') {
    return {
      name: author.name.trim(),
      initials: initials(author),
      color: personColorFor(author.name),
      photoPath: null,
      profile: null,
    };
  }
  const profile = personFor(directory, author.email);
  if (profile) {
    return {
      name: profile.name,
      initials: nameInitials(profile.name),
      color: profile.color,
      photoPath: personPhotoPath(profile),
      profile,
    };
  }
  return {
    name: author.name.trim(),
    initials: initials(author),
    color: personColorFor(author.email),
    photoPath: null,
    profile: null,
  };
}
