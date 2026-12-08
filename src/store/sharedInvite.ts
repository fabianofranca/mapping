import { signal } from '@preact/signals';
import type { SharedLink } from '../model';
import type { KnownSharedFolder } from '../storage/sharedFolders';
import { readSetting, writeSetting } from '../utils/safeStorage';

// The invite to the team's shared folder (stage #4378, SF5, decision 34): when it is offered, and
// the device's "Not now" list. Nothing here writes a project: the click calls `session.shared`.

/** `safeStorage` key of the project ids that said "Not now" on this device. */
export const NOT_NOW_KEY = 'mapping.shared.notNow';
/** At most this many project ids are kept; the least recent goes out first. */
export const NOT_NOW_LIMIT = 200;

/** The projects that said "Not now" on this device, the least recent first. */
export function readNotNow(): string[] {
  const raw = readSetting(NOT_NOW_KEY);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Remembers "Not now" for a project: it becomes the most recent entry. */
export function rememberNotNow(projectId: string): void {
  const list = readNotNow().filter((id) => id !== projectId);
  list.push(projectId);
  writeSetting(NOT_NOW_KEY, JSON.stringify(list.slice(-NOT_NOW_LIMIT)));
}

/** What the condition of the invite reads from the open project and this computer. */
export interface InviteInput {
  readonly kind: string;
  readonly readOnly: boolean;
  /** The project's valid declaration, if any. */
  readonly link: SharedLink | null;
  /** The errors of an invalid `shared.json` (the file exists, so there is no invite). */
  readonly linkErrors: readonly string[];
  readonly projectId: string;
  /** The folders this computer keeps, the latest use first. */
  readonly known: readonly KnownSharedFolder[];
}

/**
 * The folder the invite offers (the most recently used one on this computer), or `null` when it is
 * not shown: not a writable folder project, a declaration already there, no known folder, or the
 * project is in this device's "Not now" list.
 */
export function inviteFolder(input: InviteInput): KnownSharedFolder | null {
  if (input.kind !== 'folder' || input.readOnly) return null;
  if (input.link !== null || input.linkErrors.length > 0) return null;
  const [latest] = input.known;
  if (latest === undefined) return null;
  return readNotNow().includes(input.projectId) ? null : latest;
}

/**
 * A request to open Settings at the Shared folder section, from outside the editor's dialogs (the
 * invite whose folder is no longer there). The editor shows the dialog and resets it.
 */
export const sharedSettingsRequest = signal(0);

export function requestSharedSettings(): void {
  sharedSettingsRequest.value += 1;
}
