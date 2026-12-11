import type { ConfigSettings } from '../storage/git/config';
import type { RefIdentity } from '../storage/git/refs';
import { readSetting, writeSetting } from '../utils/safeStorage';
import { identity } from './identity';

// Who a ref write signs as in the reflog (decision 17 of stage #4763, the prefill order): the
// repository's `user.name` and `user.email`, else the author remembered by this browser
// (`mapping.gitAuthor`), else this device's identity, else a fixed fallback.

export const GIT_AUTHOR_KEY = 'mapping.gitAuthor';
export const FALLBACK_IDENTITY: RefIdentity = {
  name: 'Mapping',
  email: 'mapping@localhost',
};

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** `{ name, email }` from the repository's config, only when both are set. */
export function configIdentity(
  config: Pick<ConfigSettings, 'userName' | 'userEmail'>,
): RefIdentity | null {
  const name = nonEmpty(config.userName);
  const email = nonEmpty(config.userEmail);
  return name !== null && email !== null ? { name, email } : null;
}

/** The author this browser remembered, or `null` (missing, unreadable or incomplete). */
export function rememberedAuthor(): RefIdentity | null {
  const raw = readSetting(GIT_AUTHOR_KEY);
  if (raw === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const name = nonEmpty(Reflect.get(data, 'name'));
  const email = nonEmpty(Reflect.get(data, 'email'));
  return name !== null && email !== null ? { name, email } : null;
}

/** This device's identity (Settings) as a ref identity. */
function deviceIdentity(): RefIdentity | null {
  const device = identity.peek();
  return device === null ? null : { name: device.name, email: device.email };
}

/** The identity a ref write signs as. */
export function reflogIdentity(
  config: Pick<ConfigSettings, 'userName' | 'userEmail'>,
): RefIdentity {
  return (
    configIdentity(config) ?? rememberedAuthor() ?? deviceIdentity() ?? FALLBACK_IDENTITY
  );
}

/** Where the commit dialog's author prefill came from (decision 17). */
export type AuthorSource = 'config' | 'last' | 'profile' | 'none';

export interface AuthorPrefill {
  readonly name: string;
  readonly email: string;
  readonly source: AuthorSource;
}

/**
 * The author the commit dialog starts with: `.git/config`'s `[user]`, else the last author used in
 * this browser, else this device's identity; empty fields when none of them has one.
 */
export function authorPrefill(
  config: Pick<ConfigSettings, 'userName' | 'userEmail'>,
): AuthorPrefill {
  const fromConfig = configIdentity(config);
  if (fromConfig) return { ...fromConfig, source: 'config' };
  const last = rememberedAuthor();
  if (last) return { ...last, source: 'last' };
  const device = deviceIdentity();
  if (device) return { ...device, source: 'profile' };
  return { name: '', email: '', source: 'none' };
}

/** Remembers the author of a commit for the next dialog (a browser without storage just forgets). */
export function rememberAuthor(author: RefIdentity): void {
  writeSetting(
    GIT_AUTHOR_KEY,
    JSON.stringify({ name: author.name, email: author.email }),
  );
}

/** Why an author cannot sign a commit: a field is empty, or has `<`, `>` or a line break. */
export function authorError(author: RefIdentity): 'name' | 'email' | null {
  const bad = (text: string): boolean => text.trim() === '' || /[<>\r\n]/.test(text);
  if (bad(author.name)) return 'name';
  return bad(author.email) ? 'email' : null;
}
