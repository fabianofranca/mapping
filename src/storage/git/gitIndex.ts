import type { DirectoryHandleLike } from '../folder';
import { GitFormatError, GitIndexPathError, type GitWriteResult } from './errors';
import { readGitFile, writeIndexFile } from './gitFiles';
import { sha1, type Sha1 } from './hash';
import { assertObjectId, bytesToHex, hexToBytes } from './objects';

/**
 * The git index (`.git/index`, decision 4 of stage #4763): versions 2, 3 and 4 (v4 with path prefix
 * compression), stages, the extended flags of v3 (skip-worktree, intent-to-add) and the `TREE` cache
 * tree. An index read and written back unchanged is byte-identical when it carries only `TREE`;
 * `REUC`, `UNTR`, `FSMN`, `EOIE`, `IEOT` and unknown optional extensions are dropped on write (git
 * rebuilds them; the raw bytes stay in `droppedExtensions`). `link` (split index), `sdir` (sparse
 * index) and an unknown required extension set `writeRefusal`: every write is refused.
 */

export interface GitIndexEntry {
  readonly path: string;
  readonly ctimeSec: number;
  readonly ctimeNsec: number;
  readonly mtimeSec: number;
  readonly mtimeNsec: number;
  readonly dev: number;
  readonly ino: number;
  /** The whole mode, as in the file: `0o100644`, `0o100755`, `0o120000`, `0o160000`. */
  readonly mode: number;
  readonly uid: number;
  readonly gid: number;
  readonly size: number;
  readonly hash: string;
  /** 0 (merged) or 1, 2, 3 (a conflict). */
  readonly stage: number;
  readonly assumeValid: boolean;
  readonly skipWorktree: boolean;
  readonly intentToAdd: boolean;
}

/** One folder of the `TREE` extension. `entryCount` is -1 (and `hash` null) when it is invalid. */
export interface GitCacheTree {
  /** The folder's name; the root is `''`. */
  readonly name: string;
  readonly entryCount: number;
  readonly hash: string | null;
  readonly children: readonly GitCacheTree[];
}

export type GitIndexWriteRefusal = 'split-index' | 'sparse-index' | 'unknown-extension';

export interface GitIndex {
  readonly version: 2 | 3 | 4;
  /** Sorted by path (bytes), then stage. */
  readonly entries: readonly GitIndexEntry[];
  readonly cacheTree: GitCacheTree | null;
  /** Every extension signature the file had, in order. */
  readonly extensions: readonly string[];
  /** The extensions a write drops, with their raw data. */
  readonly droppedExtensions: readonly {
    readonly signature: string;
    readonly data: Uint8Array;
  }[];
  /** Hex of the trailing SHA-1 of the file read: the compare-and-swap value for the write. */
  readonly checksum: string;
  readonly writeRefusal: GitIndexWriteRefusal | null;
}

const SIGNATURE = 'DIRC';
const FIXED_BYTES = 62;
const NAME_LENGTH_MASK = 0xfff;
const FLAG_ASSUME_VALID = 0x8000;
const FLAG_EXTENDED = 0x4000;
const EXT_SKIP_WORKTREE = 0x4000;
const EXT_INTENT_TO_ADD = 0x2000;
const DROPPED = new Set(['REUC', 'UNTR', 'FSMN', 'EOIE', 'IEOT']);

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

function decodePath(bytes: Uint8Array): string {
  try {
    return decoder.decode(bytes);
  } catch {
    throw new GitIndexPathError();
  }
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Compares two paths as git does (by UTF-8 bytes, which is the order of code points). */
function comparePaths(a: string, b: string): number {
  if (a === b) return 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i) as number;
    const y = b.codePointAt(j) as number;
    if (x !== y) return x < y ? -1 : 1;
    i += codePointWidth(x);
    j += codePointWidth(y);
  }
  return Math.sign(a.length - i - (b.length - j));
}

const codePointWidth = (codePoint: number): number => (codePoint > 0xffff ? 2 : 1);

function compareEntries(path: string, stage: number, other: GitIndexEntry): number {
  return comparePaths(path, other.path) || stage - other.stage;
}

// ---- reading ----------------------------------------------------------------------------------

interface Cursor {
  pos: number;
}

function readUntil(data: Uint8Array, cursor: Cursor, byte: number): Uint8Array {
  const end = data.indexOf(byte, cursor.pos);
  if (end < 0) throw new GitFormatError('Truncated index extension');
  const out = data.subarray(cursor.pos, end);
  cursor.pos = end + 1;
  return out;
}

function readNumber(data: Uint8Array, cursor: Cursor, terminator: number): number {
  const text = new TextDecoder().decode(readUntil(data, cursor, terminator));
  if (!/^-?\d+$/.test(text))
    throw new GitFormatError('Bad number in the index cache tree');
  return Number(text);
}

function readCacheTreeNode(data: Uint8Array, cursor: Cursor): GitCacheTree {
  const name = decodePath(readUntil(data, cursor, 0));
  const entryCount = readNumber(data, cursor, 0x20);
  const subtrees = readNumber(data, cursor, 0x0a);
  let hash: string | null = null;
  if (entryCount >= 0) {
    if (cursor.pos + 20 > data.length)
      throw new GitFormatError('Truncated index cache tree');
    hash = bytesToHex(data.subarray(cursor.pos, cursor.pos + 20));
    cursor.pos += 20;
  }
  const children: GitCacheTree[] = [];
  for (let i = 0; i < subtrees; i++) children.push(readCacheTreeNode(data, cursor));
  return { name, entryCount, hash, children };
}

function parseCacheTree(data: Uint8Array): GitCacheTree {
  return readCacheTreeNode(data, { pos: 0 });
}

interface ParsedEntry {
  readonly entry: GitIndexEntry;
  readonly next: number;
  readonly pathBytes: Uint8Array;
}

/** v4: the offset-encoded number of bytes to cut from the previous path. */
function readStrip(bytes: Uint8Array, cursor: Cursor): number {
  let byte = bytes[cursor.pos++] ?? 0;
  let value = byte & 0x7f;
  while (byte & 0x80) {
    byte = bytes[cursor.pos++] ?? 0;
    value = ((value + 1) << 7) | (byte & 0x7f);
  }
  return value;
}

function readPath(
  bytes: Uint8Array,
  start: number,
  nameLength: number,
  version: number,
  previous: Uint8Array,
): { pathBytes: Uint8Array; end: number } {
  if (version === 4) {
    const cursor: Cursor = { pos: start };
    const strip = readStrip(bytes, cursor);
    if (strip > previous.length) throw new GitFormatError('Bad index path compression');
    const suffix = readUntil(bytes, cursor, 0);
    return {
      pathBytes: concat([previous.subarray(0, previous.length - strip), suffix]),
      end: cursor.pos,
    };
  }
  const nameEnd =
    nameLength < NAME_LENGTH_MASK ? start + nameLength : bytes.indexOf(0, start);
  if (nameEnd < start || bytes[nameEnd] !== 0)
    throw new GitFormatError('Bad index entry name');
  return { pathBytes: bytes.subarray(start, nameEnd), end: nameEnd + 1 };
}

function readEntry(
  bytes: Uint8Array,
  view: DataView,
  pos: number,
  version: number,
  previous: Uint8Array,
): ParsedEntry {
  if (pos + FIXED_BYTES > bytes.length) throw new GitFormatError('Truncated index entry');
  const flags = view.getUint16(pos + 60);
  let nameAt = pos + FIXED_BYTES;
  let extended = 0;
  if (flags & FLAG_EXTENDED) {
    if (version < 3) throw new GitFormatError('Extended flags in an index version 2');
    extended = view.getUint16(nameAt);
    nameAt += 2;
  }
  const { pathBytes, end } = readPath(
    bytes,
    nameAt,
    flags & NAME_LENGTH_MASK,
    version,
    previous,
  );
  const next = version === 4 ? end : pos + ((nameAt - pos + pathBytes.length + 8) & ~7);
  if (next > bytes.length) throw new GitFormatError('Truncated index entry');
  const entry: GitIndexEntry = {
    path: decodePath(pathBytes),
    ctimeSec: view.getUint32(pos),
    ctimeNsec: view.getUint32(pos + 4),
    mtimeSec: view.getUint32(pos + 8),
    mtimeNsec: view.getUint32(pos + 12),
    dev: view.getUint32(pos + 16),
    ino: view.getUint32(pos + 20),
    mode: view.getUint32(pos + 24),
    uid: view.getUint32(pos + 28),
    gid: view.getUint32(pos + 32),
    size: view.getUint32(pos + 36),
    hash: bytesToHex(bytes.subarray(pos + 40, pos + 60)),
    stage: (flags >> 12) & 3,
    assumeValid: (flags & FLAG_ASSUME_VALID) !== 0,
    skipWorktree: (extended & EXT_SKIP_WORKTREE) !== 0,
    intentToAdd: (extended & EXT_INTENT_TO_ADD) !== 0,
  };
  return { entry, next, pathBytes };
}

interface RawExtension {
  readonly signature: string;
  readonly data: Uint8Array;
}

function readExtensions(bytes: Uint8Array, from: number, end: number): RawExtension[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const out: RawExtension[] = [];
  let pos = from;
  while (pos < end) {
    if (pos + 8 > end) throw new GitFormatError('Truncated index extension');
    const size = view.getUint32(pos + 4);
    if (pos + 8 + size > end) throw new GitFormatError('Truncated index extension');
    const signature = String.fromCharCode(...bytes.subarray(pos, pos + 4));
    out.push({ signature, data: bytes.slice(pos + 8, pos + 8 + size) });
    pos += 8 + size;
  }
  return out;
}

function refusalOf(signatures: readonly string[]): GitIndexWriteRefusal | null {
  if (signatures.includes('link')) return 'split-index';
  if (signatures.includes('sdir')) return 'sparse-index';
  return signatures.some((s) => !/^[A-Z]/.test(s)) ? 'unknown-extension' : null;
}

function isDropped(signature: string): boolean {
  return DROPPED.has(signature) || (/^[A-Z]/.test(signature) && signature !== 'TREE');
}

function parseHeader(bytes: Uint8Array): { version: 2 | 3 | 4; count: number } {
  if (bytes.length < 12 + 20) throw new GitFormatError('The index is too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== SIGNATURE) {
    throw new GitFormatError('The index does not start with DIRC');
  }
  const version = view.getUint32(4);
  if (version !== 2 && version !== 3 && version !== 4) {
    throw new GitFormatError(`Unsupported index version ${version}`);
  }
  return { version, count: view.getUint32(8) };
}

/** Parses `.git/index`, checking the trailing SHA-1. Corrupt or short bytes throw `GitFormatError`. */
export async function parseIndex(
  bytes: Uint8Array,
  digest: Sha1 = sha1,
): Promise<GitIndex> {
  const { version, count } = parseHeader(bytes);
  const end = bytes.length - 20;
  const actual = await digest(bytes.subarray(0, end));
  if (!equalBytes(actual, bytes.subarray(end)))
    throw new GitFormatError('The index checksum does not match');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const entries: GitIndexEntry[] = [];
  let pos = 12;
  let previous: Uint8Array = new Uint8Array(0);
  for (let i = 0; i < count; i++) {
    const parsed = readEntry(bytes.subarray(0, end), view, pos, version, previous);
    entries.push(parsed.entry);
    previous = parsed.pathBytes;
    pos = parsed.next;
  }
  const raw = readExtensions(bytes, pos, end);
  const signatures = raw.map((e) => e.signature);
  const tree = raw.find((e) => e.signature === 'TREE');
  return {
    version,
    entries,
    cacheTree: tree ? parseCacheTree(tree.data) : null,
    extensions: signatures,
    droppedExtensions: raw.filter((e) => isDropped(e.signature)),
    checksum: bytesToHex(bytes.subarray(end)),
    writeRefusal: refusalOf(signatures),
  };
}

// ---- writing ----------------------------------------------------------------------------------

function isExtended(entry: GitIndexEntry): boolean {
  return entry.skipWorktree || entry.intentToAdd;
}

/** v4: the offset encoding of `value` (the reverse of `readStrip`). */
function encodeStrip(value: number): number[] {
  let rest = value;
  const out = [rest & 0x7f];
  while ((rest >>>= 7)) {
    rest--;
    out.unshift(0x80 | (rest & 0x7f));
  }
  return out;
}

function commonPrefix(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

function encodeEntry(
  entry: GitIndexEntry,
  pathBytes: Uint8Array,
  version: number,
  previous: Uint8Array,
): Uint8Array {
  const extended = isExtended(entry);
  const head = FIXED_BYTES + (extended ? 2 : 0);
  let tail: Uint8Array;
  if (version === 4) {
    const strip = previous.length - commonPrefix(previous, pathBytes);
    tail = concat([
      Uint8Array.from(encodeStrip(strip)),
      pathBytes.subarray(commonPrefix(previous, pathBytes)),
      new Uint8Array(1),
    ]);
  } else {
    const size = (head + pathBytes.length + 8) & ~7;
    tail = new Uint8Array(size - head);
    tail.set(pathBytes, 0);
  }
  assertObjectId(entry.hash);
  const out = new Uint8Array(head + tail.length);
  const view = new DataView(out.buffer);
  const numbers = [
    entry.ctimeSec,
    entry.ctimeNsec,
    entry.mtimeSec,
    entry.mtimeNsec,
    entry.dev,
    entry.ino,
    entry.mode,
    entry.uid,
    entry.gid,
    entry.size,
  ];
  numbers.forEach((value, i) => view.setUint32(i * 4, value));
  out.set(hexToBytes(entry.hash), 40);
  const flags =
    (entry.assumeValid ? FLAG_ASSUME_VALID : 0) |
    (extended ? FLAG_EXTENDED : 0) |
    (entry.stage << 12) |
    Math.min(pathBytes.length, NAME_LENGTH_MASK);
  view.setUint16(60, flags);
  if (extended) {
    view.setUint16(
      FIXED_BYTES,
      (entry.skipWorktree ? EXT_SKIP_WORKTREE : 0) |
        (entry.intentToAdd ? EXT_INTENT_TO_ADD : 0),
    );
  }
  out.set(tail, head);
  return out;
}

function encodeCacheTree(node: GitCacheTree): Uint8Array {
  const chunks: Uint8Array[] = [
    encoder.encode(`${node.name}\0${node.entryCount} ${node.children.length}\n`),
  ];
  if (node.entryCount >= 0 && node.hash) chunks.push(hexToBytes(node.hash));
  for (const child of node.children) chunks.push(encodeCacheTree(child));
  return concat(chunks);
}

function extensionChunk(signature: string, data: Uint8Array): Uint8Array {
  const head = new Uint8Array(8);
  head.set(encoder.encode(signature), 0);
  new DataView(head.buffer).setUint32(4, data.length);
  return concat([head, data]);
}

/**
 * The bytes of the index, sorted, with the version it was read in (a v2 with an extended entry
 * becomes v3), `TREE` kept and the dropped extensions left out, and a valid trailing SHA-1.
 * Throws if `writeRefusal` is set: `writeIndex` checks that first.
 */
export async function serializeIndex(
  index: GitIndex,
  digest: Sha1 = sha1,
): Promise<Uint8Array> {
  if (index.writeRefusal)
    throw new Error(`The index cannot be written: ${index.writeRefusal}`);
  const version =
    index.version === 2 && index.entries.some(isExtended) ? 3 : index.version;
  const header = new Uint8Array(12);
  header.set(encoder.encode(SIGNATURE), 0);
  const view = new DataView(header.buffer);
  view.setUint32(4, version);
  view.setUint32(8, index.entries.length);
  const chunks: Uint8Array[] = [header];
  let previous: Uint8Array = new Uint8Array(0);
  for (const entry of index.entries) {
    const pathBytes = encoder.encode(entry.path);
    chunks.push(encodeEntry(entry, pathBytes, version, previous));
    previous = pathBytes;
  }
  if (index.cacheTree)
    chunks.push(extensionChunk('TREE', encodeCacheTree(index.cacheTree)));
  const body = concat(chunks);
  return concat([body, await digest(body)]);
}

// ---- entries ----------------------------------------------------------------------------------

export interface MakeEntryInput {
  readonly path: string;
  readonly mode: number;
  readonly hash: string;
  readonly size: number;
  /** The file's `lastModified` in milliseconds. */
  readonly lastModified: number;
  readonly stage?: number;
}

/**
 * An entry the app writes: the file's size and `lastModified` (as seconds and nanoseconds), zero
 * ctime, dev, ino, uid and gid. Git then compares the content once and refreshes the entry on its
 * next `git status`.
 */
export function makeEntry(input: MakeEntryInput): GitIndexEntry {
  assertObjectId(input.hash);
  const seconds = Math.floor(input.lastModified / 1000);
  return {
    path: input.path,
    ctimeSec: 0,
    ctimeNsec: 0,
    mtimeSec: seconds,
    mtimeNsec: Math.round((input.lastModified - seconds * 1000) * 1_000_000),
    dev: 0,
    ino: 0,
    mode: input.mode,
    uid: 0,
    gid: 0,
    size: input.size,
    hash: input.hash,
    stage: input.stage ?? 0,
    assumeValid: false,
    skipWorktree: false,
    intentToAdd: false,
  };
}

/** First position whose entry is not before `(path, stage)`. */
function lowerBound(
  entries: readonly GitIndexEntry[],
  path: string,
  stage: number,
): number {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const entry = entries[mid];
    if (entry && compareEntries(path, stage, entry) > 0) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Every entry of `path`: stage 0, or stages 1 to 3 of a conflict. */
export function findEntries(index: GitIndex, path: string): GitIndexEntry[] {
  const out: GitIndexEntry[] = [];
  for (let i = lowerBound(index.entries, path, 0); i < index.entries.length; i++) {
    const entry = index.entries[i];
    if (!entry || entry.path !== path) break;
    out.push(entry);
  }
  return out;
}

function invalidateNode(node: GitCacheTree, folders: readonly string[]): GitCacheTree {
  const invalid: GitCacheTree = { ...node, entryCount: -1, hash: null };
  const [head, ...rest] = folders;
  const at = head === undefined ? -1 : node.children.findIndex((c) => c.name === head);
  if (at < 0) return invalid;
  const children = node.children.slice();
  children[at] = invalidateNode(node.children[at] as GitCacheTree, rest);
  return { ...invalid, children };
}

/** The index with the cache-tree entries of `path`'s folders (and the root) invalidated. */
export function invalidateTree(index: GitIndex, path: string): GitIndex {
  if (!index.cacheTree) return index;
  const folders = path.split('/').slice(0, -1);
  return { ...index, cacheTree: invalidateNode(index.cacheTree, folders) };
}

/**
 * Adds the entry or replaces the one with its path and stage, as `git add` does: a stage 0 entry
 * drops the stage 1 to 3 entries of its path (resolving a conflict), and a stage 1 to 3 entry drops
 * the path's stage 0 entry. The folders of the path are invalidated.
 */
export function setEntry(index: GitIndex, entry: GitIndexEntry): GitIndex {
  const clash = (other: GitIndexEntry): boolean =>
    other.path === entry.path && (entry.stage === 0) !== (other.stage === 0);
  const entries = index.entries.some(clash)
    ? index.entries.filter((other) => !clash(other))
    : index.entries.slice();
  const at = lowerBound(entries, entry.path, entry.stage);
  const existing = entries[at];
  const same = existing && existing.path === entry.path && existing.stage === entry.stage;
  entries.splice(at, same ? 1 : 0, entry);
  return invalidateTree({ ...index, entries }, entry.path);
}

/**
 * `setEntry` for many entries at once: one pass and one sort, so staging thousands of files does not
 * cost a splice each. Same rules as `setEntry`; a later entry with the same path and stage wins.
 */
export function setEntries(index: GitIndex, added: readonly GitIndexEntry[]): GitIndex {
  if (added.length === 0) return index;
  const incoming = new Map<string, GitIndexEntry>();
  const stage0 = new Set<string>();
  const staged = new Set<string>();
  for (const entry of added) {
    incoming.set(`${entry.path}\0${entry.stage}`, entry);
    (entry.stage === 0 ? stage0 : staged).add(entry.path);
  }
  const kept = index.entries.filter((other) => {
    if (incoming.has(`${other.path}\0${other.stage}`)) return false;
    // A stage 0 entry drops the path's conflict stages, and a conflict stage drops its stage 0.
    return other.stage === 0 ? !staged.has(other.path) : !stage0.has(other.path);
  });
  const entries = [...kept, ...incoming.values()].sort(
    (a, b) => comparePaths(a.path, b.path) || a.stage - b.stage,
  );
  let next: GitIndex = { ...index, entries };
  for (const entry of incoming.values()) next = invalidateTree(next, entry.path);
  return next;
}

/** `removeEntry` for many paths at once (all stages of each); their folders are invalidated. */
export function removeEntries(index: GitIndex, paths: readonly string[]): GitIndex {
  if (paths.length === 0) return index;
  const gone = new Set(paths);
  const entries = index.entries.filter((entry) => !gone.has(entry.path));
  let next: GitIndex = { ...index, entries };
  for (const path of gone) next = invalidateTree(next, path);
  return next;
}

/** Removes every entry of `path` (all stages); the folders of the path are invalidated. */
export function removeEntry(index: GitIndex, path: string): GitIndex {
  const entries = index.entries.filter((entry) => entry.path !== path);
  return invalidateTree({ ...index, entries }, path);
}

// ---- the file ---------------------------------------------------------------------------------

/** Reads `.git/index` (`null` when there is none). */
export async function readIndex(
  git: DirectoryHandleLike,
  digest: Sha1 = sha1,
): Promise<GitIndex | null> {
  const bytes = await readGitFile(git, ['index']);
  return bytes ? parseIndex(bytes, digest) : null;
}

/**
 * Writes the index under `index.lock`, only if the file still has the checksum `index` was read
 * with. Gives the new checksum; refuses with `unsupported-write` for a split or sparse index or
 * an unknown required extension.
 */
export async function writeIndex(
  git: DirectoryHandleLike,
  index: GitIndex,
  digest: Sha1 = sha1,
): Promise<GitWriteResult<string>> {
  if (index.writeRefusal) {
    return {
      ok: false,
      refusal: { kind: 'unsupported-write', reason: index.writeRefusal },
    };
  }
  const bytes = await serializeIndex(index, digest);
  const written = await writeIndexFile(git, bytes, index.checksum);
  if (!written.ok) return written;
  return { ok: true, value: bytesToHex(bytes.subarray(bytes.length - 20)) };
}
