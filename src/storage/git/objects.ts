import { GitFormatError } from './errors';

// Pure parsers (bytes in, data out; no DOM) for the git objects: a loose object's header, a commit
// and a tree. Inflating is in `inflate.ts` and the lookup in `repo.ts`.

export type GitObjectType = 'commit' | 'tree' | 'blob' | 'tag';

const OBJECT_TYPES: readonly GitObjectType[] = ['commit', 'tree', 'blob', 'tag'];
const decoder = new TextDecoder();

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += HEX[byte];
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const OBJECT_ID = /^[0-9a-f]{40}$/;

/** Throws when `hash` is not exactly 40 lowercase hex characters (a programming error). */
export function assertObjectId(hash: string): void {
  if (!OBJECT_ID.test(hash)) {
    throw new Error(`Not an object id (40 lowercase hex characters): ${hash}`);
  }
}

function indexOfByte(bytes: Uint8Array, value: number, from: number): number {
  return bytes.indexOf(value, from);
}

export interface GitObjectHeader {
  readonly type: GitObjectType;
  readonly size: number;
  /** Where the content starts (after the `\0`). */
  readonly contentStart: number;
}

/** Header of a loose object after inflating: `<type> <size>\0`. */
export function parseObjectHeader(bytes: Uint8Array): GitObjectHeader {
  const end = indexOfByte(bytes, 0, 0);
  if (end < 0) throw new GitFormatError('Object header has no terminator');
  const header = decoder.decode(bytes.subarray(0, end));
  const space = header.indexOf(' ');
  const type = header.slice(0, space) as GitObjectType;
  const sizeText = header.slice(space + 1);
  if (!OBJECT_TYPES.includes(type) || !/^\d+$/.test(sizeText)) {
    throw new GitFormatError(`Invalid object header: ${header}`);
  }
  return { type, size: Number(sizeText), contentStart: end + 1 };
}

export interface GitIdentity {
  readonly name: string;
  readonly email: string;
  /** Seconds since the epoch. */
  readonly timestamp: number;
  /** As git writes it: `+0000`, `-0300`. */
  readonly timezone: string;
}

export interface GitCommit {
  readonly tree: string;
  readonly parents: readonly string[];
  readonly author: GitIdentity;
  readonly committer: GitIdentity;
  readonly message: string;
}

const EMPTY_IDENTITY: GitIdentity = {
  name: '',
  email: '',
  timestamp: 0,
  timezone: '+0000',
};

/** `Name <email> 1700000000 -0300`. */
function parseIdentity(text: string): GitIdentity {
  const match = /^(.*?) ?<([^>]*)> (\d+) ([+-]\d{4})$/.exec(text);
  if (!match) return { ...EMPTY_IDENTITY, name: text };
  return {
    name: match[1] ?? '',
    email: match[2] ?? '',
    timestamp: Number(match[3]),
    timezone: match[4] ?? '+0000',
  };
}

interface CommitHeaders {
  tree: string | null;
  parents: string[];
  author: GitIdentity;
  committer: GitIdentity;
}

function applyCommitHeader(headers: CommitHeaders, key: string, value: string): void {
  if (key === 'tree') headers.tree = value;
  else if (key === 'parent') headers.parents.push(value);
  else if (key === 'author') headers.author = parseIdentity(value);
  else if (key === 'committer') headers.committer = parseIdentity(value);
}

/** A commit's content: the headers, a blank line and the message. */
export function parseCommit(content: Uint8Array): GitCommit {
  const text = decoder.decode(content);
  const split = text.indexOf('\n\n');
  const head = split < 0 ? text : text.slice(0, split);
  const message = split < 0 ? '' : text.slice(split + 2);
  const headers: CommitHeaders = {
    tree: null,
    parents: [],
    author: EMPTY_IDENTITY,
    committer: EMPTY_IDENTITY,
  };
  for (const line of head.split('\n')) {
    // A line that starts with a space continues the previous header (`gpgsig`, `mergetag`).
    if (line.startsWith(' ')) continue;
    const space = line.indexOf(' ');
    if (space > 0)
      applyCommitHeader(headers, line.slice(0, space), line.slice(space + 1));
  }
  if (headers.tree === null) throw new GitFormatError('Commit has no tree');
  return {
    tree: headers.tree,
    parents: headers.parents,
    author: headers.author,
    committer: headers.committer,
    message,
  };
}

export interface GitTreeEntry {
  /** As stored, without a leading zero for a folder: `100644`, `40000`, `120000`, `160000`. */
  readonly mode: string;
  readonly name: string;
  readonly hash: string;
  /** `tree` for a folder, `commit` for a submodule, `blob` for a file or a symlink. */
  readonly type: 'tree' | 'blob' | 'commit';
}

function entryType(mode: string): GitTreeEntry['type'] {
  // Some writers pad a folder's mode with a zero (`040000`); git reads it as a folder too.
  if (mode === '40000' || mode === '040000') return 'tree';
  if (mode === '160000') return 'commit';
  return 'blob';
}

/** A tree's content: entries `<mode> <name>\0<20 bytes>`. */
export function parseTree(content: Uint8Array): GitTreeEntry[] {
  const entries: GitTreeEntry[] = [];
  let pos = 0;
  while (pos < content.length) {
    const space = indexOfByte(content, 0x20, pos);
    const nul = space < 0 ? -1 : indexOfByte(content, 0, space);
    if (nul < 0 || nul + 21 > content.length)
      throw new GitFormatError('Truncated tree entry');
    const mode = decoder.decode(content.subarray(pos, space));
    const name = decoder.decode(content.subarray(space + 1, nul));
    const hash = bytesToHex(content.subarray(nul + 1, nul + 21));
    entries.push({ mode, name, hash, type: entryType(mode) });
    pos = nul + 21;
  }
  return entries;
}

// ------------------------------------------------------------------------------------ serializers

const encoder = new TextEncoder();

/** The bytes git compares in a tree: the name, with a `/` after a folder's. */
function treeSortKey(entry: Pick<GitTreeEntry, 'mode' | 'name'>): Uint8Array {
  const isFolder = entry.mode === '40000' || entry.mode === '040000';
  return encoder.encode(isFolder ? `${entry.name}/` : entry.name);
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

/**
 * A tree's content, entries sorted as git sorts them (a folder compares as `name/`), each as
 * `<mode> <name>\0<20 bytes>`. A folder's mode is written without a leading zero (`40000`).
 */
export function serializeTree(
  entries: readonly Pick<GitTreeEntry, 'mode' | 'name' | 'hash'>[],
): Uint8Array {
  const sorted = entries
    .map((entry) => ({ entry, key: treeSortKey(entry) }))
    .sort((a, b) => compareBytes(a.key, b.key));
  const parts: Uint8Array[] = [];
  let total = 0;
  for (const { entry } of sorted) {
    assertObjectId(entry.hash);
    const mode = entry.mode === '040000' ? '40000' : entry.mode;
    const head = encoder.encode(`${mode} ${entry.name}\0`);
    const part = new Uint8Array(head.length + 20);
    part.set(head, 0);
    part.set(hexToBytes(entry.hash), head.length);
    parts.push(part);
    total += part.length;
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function identityLine(key: string, who: GitIdentity): string {
  return `${key} ${who.name} <${who.email}> ${who.timestamp} ${who.timezone}\n`;
}

/**
 * A commit's content: `tree`, the `parent`s, `author`, `committer`, a blank line and the message.
 * A message that does not end with a newline gets one; an empty one writes only the blank line.
 */
export function serializeCommit(commit: GitCommit): Uint8Array {
  let text = `tree ${commit.tree}\n`;
  for (const parent of commit.parents) text += `parent ${parent}\n`;
  text += identityLine('author', commit.author);
  text += identityLine('committer', commit.committer);
  const message = commit.message;
  text += `\n${message === '' || message.endsWith('\n') ? message : `${message}\n`}`;
  return encoder.encode(text);
}
