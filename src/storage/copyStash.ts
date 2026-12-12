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

type Read<T> = { readonly ok: true; readonly value: T | null } | { readonly ok: false };

async function readKey(key: 'header' | 'record'): Promise<Read<unknown>> {
  if (!hasIndexedDb()) return { ok: true, value: null };
  try {
    const db = await openStash();
    try {
      return { ok: true, value: (await db.get('copy', key)) ?? null };
    } finally {
      db.close();
    }
  } catch (e) {
    reportError('copy.stash', e);
    return { ok: false };
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

function isHeader(v: unknown): v is StashHeader {
  return (
    isObject(v) &&
    typeof v.id === 'string' &&
    typeof v.copiedAt === 'number' &&
    typeof v.projectId === 'string' &&
    typeof v.text === 'string' &&
    (v.copyId === undefined || typeof v.copyId === 'string')
  );
}

function isSource(v: unknown): v is CopySourceDescriptor {
  return (
    isObject(v) &&
    ((v.kind === 'local' && typeof v.id === 'string') ||
      (v.kind === 'folder' && typeof v.entryId === 'string'))
  );
}

/** A persisted record outlives releases: anything that does not look like a copy reads as no copy. */
function isRecord(v: unknown): v is StashRecord {
  return (
    isHeader(v) &&
    isObject(Reflect.get(v, 'snapshot')) &&
    Array.isArray(Reflect.get(Reflect.get(v, 'snapshot') as object, 'roots')) &&
    isSource(Reflect.get(v, 'source'))
  );
}

/** The last copy's header, told apart from a failed read (a failure keeps what a tab already knows). */
export async function tryReadStashHeader(): Promise<
  { readonly ok: true; readonly header: StashHeader | null } | { readonly ok: false }
> {
  const read = await readKey('header');
  if (!read.ok) return read;
  return { ok: true, header: isHeader(read.value) ? read.value : null };
}

/** The last copy's header, or `null` (no copy, no IndexedDB or a failure). */
export async function readStashHeader(): Promise<StashHeader | null> {
  const read = await tryReadStashHeader();
  return read.ok ? read.header : null;
}

/** The whole last copy, or `null` (also when what is stored is not a copy this build understands). */
export async function readStash(): Promise<StashRecord | null> {
  const read = await readKey('record');
  return read.ok && isRecord(read.value) ? read.value : null;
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
