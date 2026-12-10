import type { ConfigSettings } from '../storage/git/config';
import type { RefIdentity } from '../storage/git/refs';
import { readSetting } from '../utils/safeStorage';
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
