import { computed, signal, type ReadonlySignal } from '@preact/signals';
import {
  isValidEmail,
  normalizeEmail,
  peopleDirectory,
  personFor,
  type Person,
} from '../model';
import { readSetting, writeSetting } from '../utils/safeStorage';

// The person's identity on this device (Comments stage, decision 10): name and email, through
// `safeStorage` (`mapping.identity`), never in the project. Without it the person only reads the
// threads:
// writing, resolving, reopening and deleting ask for name and email (decision 11). The email goes
// through a light check (`something@something`); the recommendation is to use the same ones as `git
// config`.

export interface Identity {
  readonly name: string;
  readonly email: string;
}

const IDENTITY_KEY = 'mapping.identity';

// `isValidEmail` lives in the model (the person format uses it); the identity form keeps importing it from here.
export { isValidEmail };

function parseIdentity(raw: string | null): Identity | null {
  if (raw === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const name: unknown = Reflect.get(data, 'name');
  const email: unknown = Reflect.get(data, 'email');
  if (typeof name !== 'string' || typeof email !== 'string') return null;
  if (name.trim() === '' || !isValidEmail(email.trim())) return null;
  return { name: name.trim(), email: email.trim() };
}

const current = signal<Identity | null>(parseIdentity(readSetting(IDENTITY_KEY)));

/** This device's identity, or `null` (read-only in the threads). */
export const identity: ReadonlySignal<Identity | null> = current;

export type SetIdentityResult = 'ok' | 'invalid-name' | 'invalid-email';

/**
 * Keeps name and email (without surrounding spaces). Refuses an empty name and an email without
 * `something@something`.
 */
export function setIdentity(name: string, email: string): SetIdentityResult {
  const cleanName = name.trim();
  const cleanEmail = email.trim();
  if (cleanName === '') return 'invalid-name';
  if (!isValidEmail(cleanEmail)) return 'invalid-email';
  const next: Identity = { name: cleanName, email: cleanEmail };
  current.value = next;
  writeSetting(IDENTITY_KEY, JSON.stringify(next));
  return 'ok';
}

/** Esquece a identidade deste dispositivo. */
export function clearIdentity(): void {
  current.value = null;
  writeSetting(IDENTITY_KEY, '');
}

// ---------------------------------------------------------------------------
// Who is signing in the open project (stage #4146, decisions 12 and 13)
//
// `identity` above stays the Settings one (this device, every project). A project that has people
// asks "Who are you?" instead: the device remembers, per `project.id`, the email chosen (`mapping.people.me`,
// through `safeStorage`; at most 200 projects, the least recently written goes first), and the
// **effective identity** of the open project is:
//   1. the chosen person's current name and email (or, for an author without a profile, the name
//      and email chosen, with nothing written);
//   2. else, if the project has no readable profile, the Settings identity (as before the people);
//   3. else `null` (the conversations are read-only, `no-identity`).

const ME_KEY = 'mapping.people.me';
/** How many projects the device remembers a choice for. */
const ME_MAX_PROJECTS = 200;

interface RememberedChoice {
  readonly projectId: string;
  readonly email: string;
  /** The name of an author without a profile (a profile's name comes from the profile). */
  readonly name: string | null;
}

function toRemembered(item: unknown): RememberedChoice | null {
  if (typeof item !== 'object' || item === null) return null;
  const projectId: unknown = Reflect.get(item, 'projectId');
  const email: unknown = Reflect.get(item, 'email');
  const name: unknown = Reflect.get(item, 'name');
  if (typeof projectId !== 'string' || typeof email !== 'string') return null;
  return { projectId, email, name: typeof name === 'string' ? name : null };
}

function readRemembered(): RememberedChoice[] {
  const raw = readSetting(ME_KEY);
  if (raw === null || raw === '') return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return (data as unknown[]).flatMap((item) => toRemembered(item) ?? []);
}

/** The email this device chose for the project, or `null`. */
export function rememberedEmail(projectId: string): string | null {
  return rememberedChoice(projectId)?.email ?? null;
}

function rememberedChoice(projectId: string): RememberedChoice | null {
  return readRemembered().find((r) => r.projectId === projectId) ?? null;
}

/**
 * Stores the choice for the project (the most recent last; the oldest beyond 200 go). `name` only
 * for an author without a profile, who has nothing else to be found by.
 */
export function rememberMe(
  projectId: string,
  email: string,
  name: string | null = null,
): void {
  const others = readRemembered().filter((r) => r.projectId !== projectId);
  const next = [...others, { projectId, email, name }].slice(-ME_MAX_PROJECTS);
  writeSetting(ME_KEY, JSON.stringify(next));
}

/** Forgets the choice for the project. */
export function forgetMe(projectId: string): void {
  const all = readRemembered();
  const next = all.filter((r) => r.projectId !== projectId);
  if (next.length !== all.length) writeSetting(ME_KEY, JSON.stringify(next));
}

/** What was chosen in this session: nothing yet, "Just read for now", or an email (+ a name for an author without a profile). */
type Chosen =
  | { readonly kind: 'none' }
  | { readonly kind: 'declined' }
  | {
      readonly kind: 'email';
      readonly email: string;
      /** An author without a profile: signs with this name. */
      readonly name: string | null;
      /** The chosen profile: it is found again by id when its email is edited. */
      readonly personId: string | null;
    };

export interface ProjectIdentityOptions {
  readonly projectId: string;
  /** `false` in a History view: it neither reads nor writes the device's memory. */
  readonly remember: boolean;
  /** The readable profiles of the project. */
  readonly people: ReadonlySignal<readonly Person[]>;
  /** The Settings identity of the device. */
  readonly device: ReadonlySignal<Identity | null>;
}

export interface ProjectIdentity {
  /** Who signs now (the three cases above); `null` = the conversations are read-only. */
  readonly effective: ReadonlySignal<Identity | null>;
  /** The project has people and nobody is chosen: "Who are you?" is due (the opener adds where it may open). */
  readonly needsChoice: ReadonlySignal<boolean>;
  /** Signs as the profile; with `remember`, the device keeps the email for the project, otherwise it forgets it. */
  choosePerson(person: Person, remember: boolean): void;
  /**
   * A profile was edited (`before` → `saved`): when it is the chosen one, keep signing as it and
   * re-key the device's memory by its new email (kept or not, as it was before).
   */
  profileEdited(before: Person, saved: Person): void;
  /** Signs as an author who has no profile (nothing is written to the project). */
  chooseAuthor(author: Identity, remember: boolean): void;
  /** "Just read for now": no identity in this session; the dialog does not open again. */
  readOnlyForNow(): void;
  /** Counts the requests to open "Who are you?" on purpose (the composer's button, the menu): the editor opens it on each change. */
  readonly asked: ReadonlySignal<number>;
  ask(): void;
}

/** The project's identity: see the block comment above. One per open project (`session.who`). */
export function createProjectIdentity(options: ProjectIdentityOptions): ProjectIdentity {
  const { projectId, remember, people, device } = options;
  const stored = remember ? rememberedChoice(projectId) : null;
  // Whether the device keeps the choice (what `choosePerson` and `chooseAuthor` were told last).
  let kept = stored !== null;
  const chosen = signal<Chosen>(
    stored === null
      ? { kind: 'none' }
      : { kind: 'email', email: stored.email, name: stored.name, personId: null },
  );
  const directory = computed(() => peopleDirectory(people.value, []));
  const profile = computed(() => {
    const c = chosen.value;
    if (c.kind !== 'email') return null;
    const byId =
      c.personId === null ? undefined : people.value.find((p) => p.id === c.personId);
    return byId ?? personFor(directory.value, c.email);
  });
  const hasPeople = computed(() => people.value.length > 0);

  const effective = computed<Identity | null>(() => {
    if (!hasPeople.value) return device.value;
    const c = chosen.value;
    const who = profile.value;
    if (who !== null) return { name: who.name, email: who.email };
    if (c.kind === 'email' && c.name !== null) return { name: c.name, email: c.email };
    return null;
  });
  const needsChoice = computed(() => {
    if (!hasPeople.value) return false;
    const c = chosen.value;
    if (c.kind === 'declined') return false;
    return effective.value === null;
  });

  const asked = signal(0);

  const keep = (email: string, keepIt: boolean, name: string | null = null) => {
    if (!remember) return;
    if (keepIt) rememberMe(projectId, email, name);
    else forgetMe(projectId);
  };
  const choosePerson = (person: Person, keepIt: boolean) => {
    kept = keepIt;
    chosen.value = {
      kind: 'email',
      email: person.email,
      name: null,
      personId: person.id,
    };
    keep(person.email, keepIt);
  };
  const isChosenProfile = (before: Person): boolean => {
    const c = chosen.value;
    if (c.kind !== 'email' || c.name !== null) return false;
    if (c.personId !== null) return c.personId === before.id;
    return normalizeEmail(c.email) === normalizeEmail(before.email);
  };
  return {
    effective,
    needsChoice,
    choosePerson,
    profileEdited(before, saved) {
      if (isChosenProfile(before)) choosePerson(saved, kept);
    },
    chooseAuthor(author, keepIt) {
      const email = author.email.trim();
      const name = author.name.trim();
      kept = keepIt;
      chosen.value = { kind: 'email', email, name, personId: null };
      keep(email, keepIt, name);
    },
    readOnlyForNow() {
      chosen.value = { kind: 'declined' };
    },
    asked,
    ask() {
      asked.value += 1;
    },
  };
}
