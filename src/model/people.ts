import { z } from 'zod';
import { normalizeIsoDate } from './schema';
import { PROPOSAL_ID_RE } from './proposal';
import { formatSpecPath, type SpecIssue } from './spec';
import { normalizeEmail } from './threadUsers';

// Format of the project person (stage #4146): one file per person at `people/<id>.json`, plus an
// optional photo next to it. The zod schema here is the source of truth; reading returns the errors
// with the exact path (`name: cannot be empty`), as `parseThreadText` does. Pure: no DOM or Node.
// Whoever writes (the app session) stays outside the model.

export const PERSON_FORMAT = 'mapping-person';
export const PERSON_FORMAT_VERSION = 1;
/** Folder of the people, relative to the project root. */
export const PEOPLE_DIR = 'people';
/** Maximum length of the name and of the role (in `String.length` units). */
export const PERSON_NAME_MAX = 80;
export const PERSON_ROLE_MAX = 60;

/** Person id: it becomes a file name, so the same rule as the conversation id. */
export const PERSON_ID_RE = PROPOSAL_ID_RE;

/** The eight avatar colors (themed tokens `color-avatar-<name>`). */
export const PERSON_COLORS = [
  'blue',
  'teal',
  'green',
  'amber',
  'orange',
  'red',
  'pink',
  'purple',
] as const;
export type PersonColor = (typeof PERSON_COLORS)[number];

/**
 * The color each avatar color draws with inside a component drawing (stage #4537, decision 6): the `light` values of
 * the `color-avatar-<name>` tokens (`src/theme/tokens.ts`), tied to them by `tests/theme/avatarDrawingColors.test.ts`.
 * A component drawing does not follow the app theme, and `src/model/` does not read the theme.
 */
export const PERSON_DRAWING_COLORS: Readonly<Record<PersonColor, string>> = {
  blue: '#2563b0',
  teal: '#0f766e',
  green: '#1e7a46',
  amber: '#8a5a00',
  orange: '#b2480f',
  red: '#c62828',
  pink: '#b8296b',
  purple: '#7c3aed',
};

export interface Person {
  readonly format: typeof PERSON_FORMAT;
  readonly formatVersion: typeof PERSON_FORMAT_VERSION;
  readonly id: string;
  readonly name: string;
  /** Trimmed, `something@something`; compared normalized (`normalizeEmail`). */
  readonly email: string;
  readonly role: string | null;
  readonly color: PersonColor;
  /** File name of the photo in `people/` (`<id>.webp` or `<id>.jpg`) or `null`. */
  readonly photo: string | null;
  /** ISO 8601 in UTC. */
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: number;
}

/** `something@something`, without spaces or a second `@`. */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+$/.test(email);
}

/** Stable color for an email (FNV-1a over the normalized email): the starting color of a new profile. */
export function personColorFor(email: string | null | undefined): PersonColor {
  const text = normalizeEmail(email);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return PERSON_COLORS[hash % PERSON_COLORS.length] as PersonColor;
}

/** Path of the person file, relative to the project root. */
export function personFilePath(id: string): string {
  return `${PEOPLE_DIR}/${id}.json`;
}

/** Path of the person's photo, relative to the project root; `null` without a photo. */
export function personPhotoPath(person: Pick<Person, 'photo'>): string | null {
  return person.photo === null ? null : `${PEOPLE_DIR}/${person.photo}`;
}

// ---------------------------------------------------------------------------
// Validation (zod)

const isoDate = /* @__PURE__ */ z.iso
  .datetime({ offset: true, error: 'invalid date; use ISO 8601 (UTC)' })
  .transform(normalizeIsoDate);

const personId = /* @__PURE__ */ z
  .string()
  .regex(PERSON_ID_RE, 'invalid id; use [A-Za-z0-9._-], not starting with a dot');

const personName = /* @__PURE__ */ z
  .string()
  .trim()
  .min(1, 'cannot be empty')
  .max(PERSON_NAME_MAX, `at most ${PERSON_NAME_MAX} characters`);

const personEmail = /* @__PURE__ */ z
  .string()
  .trim()
  .refine(isValidEmail, 'invalid email; use something@something');

const personRole = /* @__PURE__ */ z
  .string()
  .trim()
  .max(PERSON_ROLE_MAX, `at most ${PERSON_ROLE_MAX} characters`)
  .transform((role) => (role === '' ? null : role))
  .nullable();

function isPersonColor(value: string): value is PersonColor {
  return (PERSON_COLORS as readonly string[]).includes(value);
}

export const personSchema = /* @__PURE__ */ z
  .object({
    format: z.literal(PERSON_FORMAT, { error: `must be "${PERSON_FORMAT}"` }),
    formatVersion: z.literal(PERSON_FORMAT_VERSION, {
      error: `must be ${PERSON_FORMAT_VERSION}`,
    }),
    id: personId,
    name: personName,
    email: personEmail,
    role: personRole,
    color: z.string(),
    photo: z.string().nullable(),
    createdAt: isoDate,
    updatedAt: isoDate,
    revision: z.number().int().min(0),
  })
  .superRefine((p, ctx) => {
    if (p.photo !== null && p.photo !== `${p.id}.webp` && p.photo !== `${p.id}.jpg`) {
      ctx.addIssue({
        code: 'custom',
        path: ['photo'],
        message: `must be "${p.id}.webp" or "${p.id}.jpg"`,
      });
    }
  })
  // An unknown color is not an error (a newer palette must not break an older app): it reads as the
  // color derived from the email.
  .transform((p) => ({
    ...p,
    color: isPersonColor(p.color) ? p.color : personColorFor(p.email),
  }));

export type PersonParseResult =
  | { readonly ok: true; readonly person: Person }
  | { readonly ok: false; readonly issues: SpecIssue[]; readonly errors: string[] };

/** Validates an already parsed JSON; errors in the format `path: message`. */
export function parsePerson(data: unknown): PersonParseResult {
  const result = personSchema.safeParse(data);
  if (result.success) return { ok: true, person: result.data as Person };
  const issues = result.error.issues.map((i) => ({
    path: formatSpecPath(i.path),
    message: i.message,
  }));
  return {
    ok: false,
    issues,
    errors: issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)),
  };
}

/** Reads the text of a person file. */
export function parsePersonText(text: string): PersonParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    const message = `invalid JSON: ${e instanceof Error ? e.message : String(e)}`;
    return { ok: false, issues: [{ path: '', message }], errors: [message] };
  }
  return parsePerson(data);
}

/** Text of the person file: keys always in the same order, 2-space indentation and a line break at the end. */
export function serializePerson(p: Person): string {
  const canonical = {
    format: p.format,
    formatVersion: p.formatVersion,
    id: p.id,
    name: p.name,
    email: p.email,
    role: p.role,
    color: p.color,
    photo: p.photo,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    revision: p.revision,
  };
  return `${JSON.stringify(canonical, null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// Operations

/**
 * Error codes of the operations. They belong to the module (not to `ModelErrorCode`): the UI
 * translates them. `person-email-taken`: another readable profile already has the email.
 */
export type PersonErrorCode = 'person-email-taken' | 'invalid-person';

export class PersonError extends Error {
  constructor(
    readonly code: PersonErrorCode,
    message?: string,
  ) {
    super(message ? `${code}: ${message}` : code);
    this.name = 'PersonError';
  }
}

function failPerson(code: PersonErrorCode, message?: string): never {
  throw new PersonError(code, message);
}

/** Validates `data` with the format and returns the person read; `invalid-person` with the errors. */
function validated(data: unknown): Person {
  const result = parsePerson(data);
  if (!result.ok) failPerson('invalid-person', result.errors.join('; '));
  return result.person;
}

/** `person-email-taken` when a profile other than `id` already has the email. */
function assertEmailFree(
  id: string,
  email: string,
  others: readonly Person[] | undefined,
): void {
  const key = normalizeEmail(email);
  const taken = others?.find((o) => o.id !== id && normalizeEmail(o.email) === key);
  if (taken) failPerson('person-email-taken', `"${email}" belongs to "${taken.name}"`);
}

export interface CreatePersonArgs {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role?: string | null;
  /** Default: the color derived from the email. */
  readonly color?: PersonColor;
  readonly photo?: string | null;
  readonly at: string;
  /** The profiles already in the project, to refuse an email that is taken. */
  readonly others?: readonly Person[];
}

/** Creates the person: `revision` 0, `createdAt` = `updatedAt` = `at`. */
export function createPerson(args: CreatePersonArgs): Person {
  const person = validated({
    format: PERSON_FORMAT,
    formatVersion: PERSON_FORMAT_VERSION,
    id: args.id,
    name: args.name,
    email: args.email,
    role: args.role ?? null,
    color: args.color ?? personColorFor(args.email),
    photo: args.photo ?? null,
    createdAt: args.at,
    updatedAt: args.at,
    revision: 0,
  });
  assertEmailFree(person.id, person.email, args.others);
  return person;
}

export interface PersonPatch {
  readonly name?: string;
  readonly email?: string;
  readonly role?: string | null;
  readonly color?: PersonColor;
  readonly photo?: string | null;
}

function sameContent(a: Person, b: Person): boolean {
  return (
    a.name === b.name &&
    a.email === b.email &&
    a.role === b.role &&
    a.color === b.color &&
    a.photo === b.photo
  );
}

/**
 * Applies the patch and returns `revision + 1` with `updatedAt` = `at`; with nothing changed it
 * returns the same object (as `threadOps` does). `invalid-person` on an invalid result;
 * `person-email-taken` when the email changes to one that another profile in `others` has; without
 * `others` the email is not checked, so a caller that edits the email must pass the project's profiles.
 */
export function updatePerson(
  person: Person,
  patch: PersonPatch,
  at: string,
  others?: readonly Person[],
): Person {
  const patched = {
    ...person,
    name: patch.name ?? person.name,
    email: patch.email ?? person.email,
    role: patch.role === undefined ? person.role : patch.role,
    color: patch.color ?? person.color,
    photo: patch.photo === undefined ? person.photo : patch.photo,
  };
  const checked = validated(patched);
  if (sameContent(person, checked)) return person;
  if (normalizeEmail(checked.email) !== normalizeEmail(person.email)) {
    assertEmailFree(person.id, checked.email, others);
  }
  return validated({ ...patched, updatedAt: at, revision: person.revision + 1 });
}
