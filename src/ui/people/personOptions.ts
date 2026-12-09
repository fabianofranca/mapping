import {
  isEmailAddress,
  nameInitials,
  normalizeEmail,
  personColorFor,
  personPhotoPath,
  type DirectoryAuthor,
  type PeopleDirectory,
  type Person,
  type PersonColor,
  type SpecField,
} from '../../model';
import { normalizeSearch } from '../../utils/search';
import type { SuggestionItem } from '../suggestions';

// The people a `person` field and the `@` of a `mentions` field offer (stage #4149, MN4, decisions 15 and 16):
// the directory's profiles, then the authors who only appear in conversations, each with the face an Avatar draws.
// Pure: the editor reads the directory and the photo URLs and hands them in.

/** One person the pickers list. */
export interface PersonOption {
  /** The email as the profile stores it (an author of a conversation: normalized); what a pick writes. */
  readonly email: string;
  /** The current name: the profile's, else the name stored in the author's latest message. */
  readonly name: string;
  readonly initials: string;
  readonly color: PersonColor;
  /** `blob:` URL of the photo, or `null`. */
  readonly photoUrl: string | null;
  /** `true` for a profile; `false` for an author who appears only in conversations ("From conversations"). */
  readonly profile: boolean;
}

/** Where a profile's photo URL comes from (`session.people.photoUrl`). */
export type PhotoUrlOf = (person: Person) => string | null;

/** The directory's people: the profiles by name, then the authors from conversations by name. */
export function personOptions(
  directory: PeopleDirectory,
  photoUrlOf: PhotoUrlOf,
): readonly PersonOption[] {
  return [
    ...directory.profiles.map((person) => profileOption(person, photoUrlOf)),
    ...directory.authors.map(authorOption),
  ];
}

function authorOption(author: DirectoryAuthor): PersonOption {
  return {
    email: author.email,
    name: author.name,
    initials: nameInitials(author.name),
    color: personColorFor(author.email),
    photoUrl: null,
    profile: false,
  };
}

function profileOption(person: Person, photoUrlOf: PhotoUrlOf): PersonOption {
  return {
    email: person.email,
    name: person.name,
    initials: nameInitials(person.name),
    color: person.color,
    photoUrl: personPhotoPath(person) === null ? null : photoUrlOf(person),
    profile: true,
  };
}

/** What a chip draws for `email`: the person's current face, or the email with the avatar derived from it. */
export function personFace(
  directory: PeopleDirectory,
  email: string,
  photoUrlOf: PhotoUrlOf,
): PersonOption {
  const key = normalizeEmail(email);
  const profile = directory.byEmail.get(key);
  if (profile) return profileOption(profile, photoUrlOf);
  const author = directory.authors.find((a) => a.email === key);
  if (author) return authorOption(author);
  const trimmed = email.trim();
  return {
    email: trimmed,
    name: trimmed,
    initials: nameInitials(trimmed.split('@')[0] ?? trimmed),
    color: personColorFor(trimmed),
    photoUrl: null,
    profile: false,
  };
}

/**
 * `true` when `term` finds the person: every word of the term starts a word of the name, or the whole term starts
 * the email. Case and accents are ignored; an empty term finds everyone.
 */
export function matchesPerson(name: string, email: string, term: string): boolean {
  const wanted = normalizeSearch(term).trim();
  if (wanted === '') return true;
  if (normalizeSearch(email).startsWith(wanted)) return true;
  const words = normalizeSearch(name).split(/\s+/).filter(Boolean);
  return wanted.split(/\s+/).every((part) => words.some((word) => word.startsWith(part)));
}

/** The options `term` finds, in order. */
export function filterPersonOptions(
  options: readonly PersonOption[],
  term: string,
): readonly PersonOption[] {
  return options.filter((o) => matchesPerson(o.name, o.email, term));
}

/** The email a "Use <email>" row offers: the trimmed term when it is a valid email that no option has. */
export function typedEmailOffer(
  options: readonly PersonOption[],
  term: string,
): string | null {
  const email = term.trim();
  if (!isEmailAddress(email)) return null;
  const key = normalizeEmail(email);
  return options.some((o) => normalizeEmail(o.email) === key) ? null : email;
}

/** The list items of the `@` trigger: the name as the label, the email as the detail and the text a pick writes. */
export function mentionItems(options: readonly PersonOption[]): SuggestionItem[] {
  return options.map((o) => ({
    label: o.name,
    detail: o.email,
    insert: `@[${o.email}] `,
    person: {
      name: o.name,
      initials: o.initials,
      color: o.color,
      photoUrl: o.photoUrl,
    },
  }));
}

/** `true` for a `string` field that takes mentions (`mentions: true`, a top-level field only). */
export function takesMentions(field: SpecField): boolean {
  return field.type === 'string' && field.mentions === true;
}

/** The `@` trigger before the cursor: `@` at the start or after a space, then up to 40 characters of a term. */
const MENTION_TRIGGER = /(^|\s)@([^\s@[\]]{0,40})$/;

export interface MentionTrigger {
  /** Index of the `@`. */
  readonly start: number;
  /** What was typed after it. */
  readonly term: string;
}

/** The trigger at `cursor`, or `undefined` (`x@a`, a `@[` already open, a space inside the term). */
export function mentionTrigger(text: string, cursor: number): MentionTrigger | undefined {
  const before = text.slice(0, Math.max(0, Math.min(cursor, text.length)));
  const match = MENTION_TRIGGER.exec(before);
  if (!match) return undefined;
  const term = match[2] ?? '';
  return { start: before.length - term.length - 1, term };
}

/** The items whose name or email `term` finds (the list of an open `@`). */
export function filterMentionItems(
  items: readonly SuggestionItem[],
  term: string,
): SuggestionItem[] {
  return items.filter((i) => matchesPerson(i.label, i.detail ?? '', term));
}
