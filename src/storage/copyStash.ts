// The "last copy" of Ctrl+C on markings and containers, kept in the browser's IndexedDB so that another tab (or a
// reload) can paste it (stage #3869, decision 3). One record, overwritten at each copy. Every access is wrapped:
// a failure goes to Diagnostics (`copy.stash`) and the copy stays tab-only; without IndexedDB nothing happens.
import { openDB, type DBSchema } from 'idb';
import type { CopySnapshot } from '../model/copySnapshot';
import { channelDbName } from '../utils/channel';
import { reportError } from '../utils/report';

/** Where a copy's image files can be read again: a local project, or a folder the recents remember. */
export type CopySourceDescriptor =
  | { readonly kind: 'local'; readonly id: string }
  | { readonly kind: 'folder'; readonly entryId: string };

/** What a tab needs to decide which copy pastes, without reading the snapshot. */
export interface StashHeader {
  readonly id: string;
  readonly copiedAt: number;
  readonly projectId: string;
  readonly copyId?: string;
  readonly text: string;
}

/** The whole record (plain data: a field that cannot be cloned would break the copy across tabs). */
export interface StashRecord extends StashHeader {
  readonly snapshot: CopySnapshot;
  readonly source: CopySourceDescriptor;
}

interface StashSchema extends DBSchema {
  /** `header` and `record`: both written in one transaction, so a header read never loads the snapshot. */
  copy: { key: 'header' | 'record'; value: StashHeader | StashRecord };
}

const DB_VERSION = 1;

/** The IndexedDB database name (and the `BroadcastChannel` name) of the stash, in the build channel. */
export const stashDbName = (): string => channelDbName('mapping-copy');
export const stashChannelName = (): string => channelDbName('mapping-copy');

function openStash() {
  return openDB<StashSchema>(stashDbName(), DB_VERSION, {
    upgrade(db) {
      db.createObjectStore('copy');
    },
  });
}

const hasIndexedDb = (): boolean => !!Reflect.get(globalThis, 'indexedDB');

function headerOf(r: StashHeader): StashHeader {
  return {
    id: r.id,
    copiedAt: r.copiedAt,
    projectId: r.projectId,
    ...(r.copyId === undefined ? {} : { copyId: r.copyId }),
    text: r.text,
  };
}

/** Writes the last copy (replacing the previous one). `false` when nothing was written. Never throws. */
export async function writeStash(record: StashRecord): Promise<boolean> {
  if (!hasIndexedDb()) return false;
  try {
    const db = await openStash();
    try {
      const tx = db.transaction('copy', 'readwrite');
      await Promise.all([
        tx.store.put(headerOf(record), 'header'),
        tx.store.put(record, 'record'),
        tx.done,
      ]);
      return true;
    } finally {
      db.close();
    }
  } catch (e) {
    reportError('copy.stash', e);
    return false;
  }
}

async function readKey(
  key: 'header' | 'record',
): Promise<StashHeader | StashRecord | null> {
  if (!hasIndexedDb()) return null;
  try {
    const db = await openStash();
    try {
      return (await db.get('copy', key)) ?? null;
    } finally {
      db.close();
    }
  } catch (e) {
    reportError('copy.stash', e);
    return null;
  }
}

/** The last copy's header, or `null` (no copy, no IndexedDB or a failure). */
export async function readStashHeader(): Promise<StashHeader | null> {
  return readKey('header');
}

/** The whole last copy, or `null`. */
export async function readStash(): Promise<StashRecord | null> {
  return (await readKey('record')) as StashRecord | null;
}

/** Forgets the last copy (tests). */
export async function clearStash(): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    const db = await openStash();
    try {
      await db.clear('copy');
    } finally {
      db.close();
    }
  } catch (e) {
    reportError('copy.stash', e);
  }
}

function openChannel(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === 'undefined'
      ? null
      : new BroadcastChannel(stashChannelName());
  } catch {
    return null;
  }
}

/** Tells the other tabs that the last copy changed (where `BroadcastChannel` exists). */
export function postStashChanged(): void {
  const channel = openChannel();
  if (!channel) return;
  try {
    channel.postMessage('copied');
  } catch (e) {
    reportError('copy.stash', e);
  } finally {
    channel.close();
  }
}

/** Calls `onChange` when another tab copies; returns the unsubscribe. A no-op where the API is missing. */
export function listenStashChanged(onChange: () => void): () => void {
  const channel = openChannel();
  if (!channel) return () => undefined;
  channel.onmessage = () => onChange();
  return () => channel.close();
}
