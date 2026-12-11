import type { DirectoryHandleLike, FileHandleLike } from '../folder';
import { GitFormatError, GitUnsupportedError, type GitUnsupportedReason } from './errors';
import { inflate as nativeInflate, type Inflate } from './inflate';
import {
  parseCommit,
  parseObjectHeader,
  parseTree,
  type GitCommit,
  type GitObjectType,
  type GitTreeEntry,
} from './objects';
import {
  applyDelta,
  findInPackIndex,
  isPackIndexV2,
  nextEntryOffset,
  parseDelta,
  parsePackEntryHeader,
  parsePackIndex,
  type PackEntryHeader,
  type PackIndex,
} from './pack';

// The handle layer of the git reader (decision 1 of stage #3219): `HEAD`, the refs and
// `.git/shallow`, then an object looked up loose (`objects/aa/bbbb…`) and, if it is not there, in
// each pack. It reads a repository folder the person connected (File System Access API); it has no
// network, no worker and no `eval`. Browser-only data goes in; plain objects come out.

export const DEFAULT_CACHE_LIMIT_BYTES = 32 * 1024 * 1024;
const MAX_DELTA_CHAIN = 10_000;
const MAX_REF_HOPS = 8;
/** `readSmallBlob`: a pack entry's header (type, size, base) is well under this many bytes. */
const SMALL_HEADER_BYTES = 32;
/** `readSmallBlob`: a delta bigger than this cannot produce a small result worth inflating. */
const MAX_SMALL_DELTA_BYTES = 64 * 1024;
/** `readSmallBlob`: what a loose object's zlib framing and header add to a small content. */
const LOOSE_FRAMING_BYTES = 64;
const HASH_RE = /^[0-9a-f]{40}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const decoder = new TextDecoder();

export interface GitObject {
  readonly type: GitObjectType;
  readonly content: Uint8Array;
}

export interface GitHead {
  /** The branch `HEAD` points to (`refs/heads/main`), or `null` when `HEAD` is detached. */
  readonly ref: string | null;
  /** The commit, or `null` for a branch with no commits yet. */
  readonly hash: string | null;
}

export interface GitRepoStats {
  /** Objects read from the storage (a cache hit does not count): what a performance test counts. */
  readonly objectReads: number;
  readonly cacheHits: number;
  /** Bytes the cache holds now; never above the budget. */
  readonly cacheBytes: number;
}

export interface GitRepo {
  readHead(): Promise<GitHead>;
  /**
   * The object a ref points to (`refs/heads/main`, `HEAD`), loose or packed; `null` if there is none.
   * An annotated tag gives the tag object's own hash (tags are not followed: the list starts at `HEAD`).
   */
  resolveRef(name: string): Promise<string | null>;
  /**
   * Every ref under `prefix` (`refs/heads/`), loose and packed, a loose one winning, as name → hash.
   * A symbolic ref (`refs/remotes/origin/HEAD`) is listed with the commit it resolves to, and
   * dropped when it dangles. Read once per reader, as `resolveRef` reads `packed-refs`.
   */
  listRefs(prefix: string): Promise<ReadonlyMap<string, string>>;
  /** The commits listed in `.git/shallow`: the history stops there. */
  readonly shallow: ReadonlySet<string>;
  /**
   * `null` if the object is not in the repository. The bytes are shared with the cache: treat them
   * as read-only.
   */
  readObject(hash: string): Promise<GitObject | null>;
  /** `null` if missing; a `GitFormatError` if the object is not a commit. */
  readCommit(hash: string): Promise<GitCommit | null>;
  readTree(hash: string): Promise<GitTreeEntry[] | null>;
  readBlob(hash: string): Promise<Uint8Array | null>;
  /**
   * A blob's content when it is at most `maxBytes`, `'large'` when it is bigger and `null` when it
   * is missing. A large blob is never inflated (the size comes from the stored size, the pack entry
   * header or the delta's result size) and never cached: it costs the repository no object read.
   * Two limits: a loose blob is judged by its stored (compressed) size, so a very compressible large
   * one is inflated once and then answered `'large'`; and the object's type is checked only when it
   * is read (a large non-blob answers `'large'`), so call it with the hash of a tree entry of type blob.
   */
  readSmallBlob(hash: string, maxBytes: number): Promise<Uint8Array | 'large' | null>;
  /**
   * A string that changes when the repository this reader opened is no longer the one on disk: it
   * joins `HEAD`, the hash `HEAD` resolves to (read fresh, not from the memoized `packed-refs`),
   * the sorted `.idx` names of `objects/pack`, `packed-refs`, `shallow` and `MERGE_HEAD`. It reads only those
   * small files and one directory listing, never an object. A read that throws is the caller's.
   */
  stamp(): Promise<string>;
  /**
   * A file under `.git` by its path segments (`lfs`, `objects`, `aa`, `bb`, `<oid>`); `null` if it
   * is not there or the path has an empty, `.` or `..` segment. Nothing in `.git` is ever written.
   */
  readGitFile(path: readonly string[]): Promise<Blob | null>;
  /**
   * Is the object in the repository, loose or packed? An index lookup: a loose object is a file
   * that exists, a packed one a hash found in the pack indexes. Nothing is inflated or read, so it
   * is not counted in `stats`.
   */
  hasObject(hash: string): Promise<boolean>;
  /** The `.git` folder, for the writer (`writeObjects.ts`). The reader never writes in it. */
  readonly gitDir: DirectoryHandleLike;
  readonly stats: GitRepoStats;
}

export type OpenGitRepoResult =
  | { readonly status: 'ok'; readonly repo: GitRepo }
  | { readonly status: 'unsupported'; readonly reason: GitUnsupportedReason }
  /** No `.git` in the folder. */
  | { readonly status: 'none' };

export interface OpenGitRepoOptions {
  /** Defaults to the native `DecompressionStream('deflate')`. */
  readonly inflate?: Inflate;
  readonly cacheLimitBytes?: number;
}

// ---------------------------------------------------------------------------------------- folders

function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

async function tryDir(
  dir: DirectoryHandleLike,
  ...path: string[]
): Promise<DirectoryHandleLike | null> {
  let current = dir;
  for (const name of path) {
    try {
      current = await current.getDirectoryHandle(name);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }
  return current;
}

async function tryFile(
  dir: DirectoryHandleLike,
  ...path: string[]
): Promise<(Blob & { readonly lastModified?: number }) | null> {
  const name = path[path.length - 1] ?? '';
  const parent = await tryDir(dir, ...path.slice(0, -1));
  if (!parent) return null;
  try {
    const handle: FileHandleLike = await parent.getFileHandle(name);
    return await handle.getFile();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function readBytes(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

async function readText(
  dir: DirectoryHandleLike,
  ...path: string[]
): Promise<string | null> {
  const file = await tryFile(dir, ...path);
  return file ? decoder.decode(await readBytes(file)) : null;
}

/** An inflater that reports a damaged stream as a `GitFormatError`, whatever the injected one throws. */
function typedInflate(inflate: Inflate): Inflate {
  return async (bytes) => {
    try {
      return await inflate(bytes);
    } catch (error) {
      if (error instanceof GitFormatError) throw error;
      throw new GitFormatError(`Corrupt compressed data: ${(error as Error).message}`);
    }
  };
}

// ------------------------------------------------------------------------------------------ cache

/** Inflated objects by hash, least recently used out first, with a budget in bytes. */
class ObjectCache {
  private readonly entries = new Map<string, GitObject>();
  bytes = 0;

  constructor(private readonly limit: number) {}

  get(hash: string): GitObject | undefined {
    const object = this.entries.get(hash);
    if (!object) return undefined;
    this.entries.delete(hash);
    this.entries.set(hash, object);
    return object;
  }

  set(hash: string, object: GitObject): void {
    const size = object.content.length;
    if (size > this.limit || this.entries.has(hash)) return;
    this.entries.set(hash, object);
    this.bytes += size;
    for (const [oldest, evicted] of this.entries) {
      if (this.bytes <= this.limit) break;
      this.entries.delete(oldest);
      this.bytes -= evicted.content.length;
    }
  }
}

/** A memoized promise that failed is dropped, so a transient error (a locked file) is tried again. */
function forgetOnFailure<T>(promise: Promise<T>, forget: () => void): Promise<T> {
  promise.catch(forget);
  return promise;
}

// ------------------------------------------------------------------------------------------ packs

/** A pack and its index: the index is read whole on the first lookup, the pack by `File.slice`. */
class Pack {
  private indexPromise: Promise<PackIndex> | null = null;
  private filePromise: Promise<Blob> | null = null;

  constructor(
    private readonly dir: DirectoryHandleLike,
    private readonly name: string,
  ) {}

  index(): Promise<PackIndex> {
    this.indexPromise ??= forgetOnFailure(
      this.loadIndex(),
      () => (this.indexPromise = null),
    );
    return this.indexPromise;
  }

  file(): Promise<Blob> {
    this.filePromise ??= forgetOnFailure(
      this.loadFile(),
      () => (this.filePromise = null),
    );
    return this.filePromise;
  }

  private async loadIndex(): Promise<PackIndex> {
    const file = await tryFile(this.dir, `${this.name}.idx`);
    if (!file) throw new GitFormatError(`Missing pack index ${this.name}.idx`);
    return parsePackIndex(await readBytes(file));
  }

  private async loadFile(): Promise<Blob> {
    const file = await tryFile(this.dir, `${this.name}.pack`);
    if (!file) throw new GitFormatError(`Missing pack ${this.name}.pack`);
    return file;
  }
}

interface PackedEntry {
  readonly header: PackEntryHeader;
  /** The entry's content once inflated (the delta itself, for a delta). */
  readonly data: Uint8Array;
}

interface PackLocation {
  readonly pack: Pack;
  readonly offset: number;
}

const PLAIN_KINDS: readonly string[] = ['commit', 'tree', 'blob', 'tag'];

/** What the size of an object says before it is inflated. */
type SizeVerdict = 'small' | 'large' | 'missing';

function smallOrLarge(content: Uint8Array, maxBytes: number): Uint8Array | 'large' {
  return content.length > maxBytes ? 'large' : content;
}

// ------------------------------------------------------------------------------------------- repo

class Repo implements GitRepo {
  private readonly cache: ObjectCache;
  private readonly inflate: Inflate;
  private objectReads = 0;
  private cacheHits = 0;
  private packedRefs: Promise<Map<string, string>> | null = null;

  constructor(
    private readonly git: DirectoryHandleLike,
    private readonly packs: readonly Pack[],
    readonly shallow: ReadonlySet<string>,
    inflate: Inflate,
    cacheLimit: number,
  ) {
    this.cache = new ObjectCache(cacheLimit);
    this.inflate = typedInflate(inflate);
  }

  get gitDir(): DirectoryHandleLike {
    return this.git;
  }

  async hasObject(hash: string): Promise<boolean> {
    if (!/^[0-9a-f]{40}$/.test(hash)) return false;
    if (await tryFile(this.git, 'objects', hash.slice(0, 2), hash.slice(2))) return true;
    return (await this.locate(hash)) !== null;
  }

  get stats(): GitRepoStats {
    return {
      objectReads: this.objectReads,
      cacheHits: this.cacheHits,
      cacheBytes: this.cache.bytes,
    };
  }

  // ----- refs

  async readHead(): Promise<GitHead> {
    const text = ((await readText(this.git, 'HEAD')) ?? '').trim();
    if (text.startsWith('ref: ')) {
      const ref = text.slice(5).trim();
      return { ref, hash: await this.resolveRef(ref) };
    }
    return { ref: null, hash: HASH_RE.test(text) ? text : null };
  }

  async resolveRef(name: string): Promise<string | null> {
    return this.resolveWith(name, () => this.loadPackedRefs());
  }

  async listRefs(prefix: string): Promise<ReadonlyMap<string, string>> {
    const found = new Map<string, string>();
    const packed = await this.loadPackedRefs();
    for (const name of packed.keys()) {
      if (name.startsWith(prefix) && isSafeRefName(name)) found.set(name, '');
    }
    const folders = prefix.split('/').filter((part) => part !== '');
    if (folders.every((part) => part !== '.' && part !== '..')) {
      const start = await tryDir(this.git, ...folders);
      if (start) await collectLooseRefs(start, folders.join('/'), found);
    }
    const refs = new Map<string, string>();
    for (const name of [...found.keys()].sort()) {
      const hash = await this.resolveRef(name);
      if (hash !== null) refs.set(name, hash);
    }
    return refs;
  }

  async stamp(): Promise<string> {
    const head = ((await readText(this.git, 'HEAD')) ?? '').trim();
    const packedText = (await readText(this.git, 'packed-refs')) ?? '';
    const packed = parsePackedRefs(packedText);
    const hash = head.startsWith('ref: ')
      ? await this.resolveWith(head.slice(5).trim(), () => Promise.resolve(packed))
      : HASH_RE.test(head)
        ? head
        : null;
    const packs = await listPackNames(await tryDir(this.git, 'objects', 'pack'));
    const shallow = (await readText(this.git, 'shallow')) ?? '';
    // A merge in progress (`MERGE_HEAD`, written by the app or the terminal) is part of what the
    // History shows (decision 28 of stage #4763): Refresh and focus must notice it come and go.
    const merging = ((await readText(this.git, 'MERGE_HEAD')) ?? '').trim();
    return JSON.stringify([head, hash, packs, packedText, shallow, merging]);
  }

  private async resolveWith(
    name: string,
    packedRefs: () => Promise<Map<string, string>>,
  ): Promise<string | null> {
    let current = name;
    for (let hop = 0; hop < MAX_REF_HOPS; hop++) {
      if (!isSafeRefName(current)) return null;
      const text = (await readText(this.git, ...current.split('/')))?.trim();
      if (text === undefined) return (await packedRefs()).get(current) ?? null;
      if (!text.startsWith('ref: ')) return HASH_RE.test(text) ? text : null;
      current = text.slice(5).trim();
    }
    return null;
  }

  private loadPackedRefs(): Promise<Map<string, string>> {
    this.packedRefs ??= forgetOnFailure(
      readText(this.git, 'packed-refs').then(parsePackedRefs),
      () => (this.packedRefs = null),
    );
    return this.packedRefs;
  }

  // ----- objects

  async readObject(hash: string): Promise<GitObject | null> {
    const cached = this.cache.get(hash);
    if (cached) {
      this.cacheHits++;
      return cached;
    }
    if (!HASH_RE.test(hash)) return null;
    const object = await this.load(hash);
    if (object) {
      this.objectReads++;
      this.cache.set(hash, object);
    }
    return object;
  }

  async readCommit(hash: string): Promise<GitCommit | null> {
    const object = await this.readExpected(hash, 'commit');
    return object ? parseCommit(object.content) : null;
  }

  async readTree(hash: string): Promise<GitTreeEntry[] | null> {
    const object = await this.readExpected(hash, 'tree');
    return object ? parseTree(object.content) : null;
  }

  async readBlob(hash: string): Promise<Uint8Array | null> {
    return (await this.readExpected(hash, 'blob'))?.content ?? null;
  }

  async readSmallBlob(
    hash: string,
    maxBytes: number,
  ): Promise<Uint8Array | 'large' | null> {
    const cached = this.cache.get(hash);
    if (cached) {
      this.cacheHits++;
      return smallOrLarge(this.expectType(cached, hash, 'blob').content, maxBytes);
    }
    if (!HASH_RE.test(hash)) return null;
    const verdict = await this.sizeVerdict(hash, maxBytes);
    if (verdict === 'missing') return null;
    if (verdict === 'large') return 'large';
    const object = await this.readExpected(hash, 'blob');
    return object ? smallOrLarge(object.content, maxBytes) : null;
  }

  /** Decides "large" from the stored size, an entry header or a delta's result size: no inflate of the object. */
  private async sizeVerdict(hash: string, maxBytes: number): Promise<SizeVerdict> {
    const loose = await tryFile(this.git, 'objects', hash.slice(0, 2), hash.slice(2));
    if (loose) return loose.size > maxBytes + LOOSE_FRAMING_BYTES ? 'large' : 'small';
    const location = await this.locate(hash);
    return location ? this.packedVerdict(location, maxBytes) : 'missing';
  }

  private async packedVerdict(
    location: PackLocation,
    maxBytes: number,
  ): Promise<'small' | 'large'> {
    const { offset } = location;
    const file = await location.pack.file();
    const head = await readBytes(file.slice(offset, offset + SMALL_HEADER_BYTES));
    const header = parsePackEntryHeader(head);
    if (PLAIN_KINDS.includes(header.kind))
      return header.size > maxBytes ? 'large' : 'small';
    if (header.size > MAX_SMALL_DELTA_BYTES) return 'large';
    const { data } = await this.readEntry(location);
    return parseDelta(data).resultSize > maxBytes ? 'large' : 'small';
  }

  async readGitFile(path: readonly string[]): Promise<Blob | null> {
    if (path.length === 0 || path.some((part) => ['', '.', '..'].includes(part))) {
      return null;
    }
    return tryFile(this.git, ...path);
  }

  private async readExpected(
    hash: string,
    type: GitObjectType,
  ): Promise<GitObject | null> {
    const object = await this.readObject(hash);
    return object ? this.expectType(object, hash, type) : null;
  }

  private expectType(object: GitObject, hash: string, type: GitObjectType): GitObject {
    if (object.type !== type) {
      throw new GitFormatError(`Object ${hash} is a ${object.type}, not a ${type}`);
    }
    return object;
  }

  private async load(hash: string): Promise<GitObject | null> {
    const loose = await this.readLoose(hash);
    if (loose) return loose;
    const location = await this.locate(hash);
    return location ? this.readPacked(location) : null;
  }

  private async readLoose(hash: string): Promise<GitObject | null> {
    const file = await tryFile(this.git, 'objects', hash.slice(0, 2), hash.slice(2));
    if (!file) return null;
    const bytes = await this.inflate(await readBytes(file));
    const header = parseObjectHeader(bytes);
    const content = bytes.subarray(header.contentStart);
    if (content.length !== header.size)
      throw new GitFormatError(`Loose object ${hash} has a bad size`);
    return { type: header.type, content };
  }

  private async locate(hash: string): Promise<PackLocation | null> {
    for (const pack of this.packs) {
      const index = await pack.index();
      const position = findInPackIndex(index, hash);
      if (position >= 0) return { pack, offset: index.offsets[position] ?? 0 };
    }
    return null;
  }

  private async readEntry(location: PackLocation): Promise<PackedEntry> {
    const { pack, offset } = location;
    const [index, file] = await Promise.all([pack.index(), pack.file()]);
    const end = nextEntryOffset(index, offset, file.size);
    const slice = await readBytes(file.slice(offset, end));
    const header = parsePackEntryHeader(slice);
    const data = await this.inflate(slice.subarray(header.length));
    if (data.length !== header.size)
      throw new GitFormatError('Pack entry has a bad size');
    return { header, data };
  }

  /** Follows the delta chain down to its base and applies the deltas back up, with no recursion. */
  private async readPacked(start: PackLocation): Promise<GitObject> {
    const deltas: Uint8Array[] = [];
    let location = start;
    for (let step = 0; step <= MAX_DELTA_CHAIN; step++) {
      const { header, data } = await this.readEntry(location);
      if (PLAIN_KINDS.includes(header.kind)) {
        return this.applyDeltas(
          { type: header.kind as GitObjectType, content: data },
          deltas,
        );
      }
      deltas.push(data);
      const next = await this.deltaBase(header, location);
      if ('type' in next) return this.applyDeltas(next, deltas);
      location = next;
    }
    throw new GitFormatError('Delta chain is too long');
  }

  /** The base of a delta: a location in a pack, or an object already read (cached or loose). */
  private async deltaBase(
    header: PackEntryHeader,
    from: PackLocation,
  ): Promise<PackLocation | GitObject> {
    if (header.kind === 'ofs-delta') {
      const distance = header.baseDistance ?? 0;
      // The base is an earlier entry of the same pack: a distance of 0 (the entry itself) or one
      // past the start of the pack comes from a damaged file.
      if (distance <= 0 || distance > from.offset)
        throw new GitFormatError('Invalid OFS_DELTA base');
      return { pack: from.pack, offset: from.offset - distance };
    }
    const hash = header.baseHash ?? '';
    const cached = this.cache.get(hash);
    if (cached) return cached;
    const loose = await this.readLoose(hash);
    if (loose) return loose;
    const location = await this.locate(hash);
    if (!location) throw new GitFormatError(`Missing delta base ${hash}`);
    return location;
  }

  private applyDeltas(base: GitObject, deltas: readonly Uint8Array[]): GitObject {
    let content = base.content;
    for (let i = deltas.length - 1; i >= 0; i--)
      content = applyDelta(content, deltas[i] as Uint8Array);
    return { type: base.type, content };
  }
}

function isSafeRefName(name: string): boolean {
  if (name === 'HEAD') return true;
  const parts = name.split('/');
  return (
    parts[0] === 'refs' &&
    parts.every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

/** The names of the loose refs in `dir` and below it (a `.lock` file is not a ref). */
async function collectLooseRefs(
  dir: DirectoryHandleLike,
  path: string,
  into: Map<string, string>,
): Promise<void> {
  for await (const entry of dir.values()) {
    const name = `${path}/${entry.name}`;
    if (entry.kind === 'directory') {
      await collectLooseRefs(entry, name, into);
    } else if (!entry.name.endsWith('.lock') && isSafeRefName(name)) {
      into.set(name, '');
    }
  }
}

/** `packed-refs`: `<hash> <ref>` lines; `#` comments and `^<hash>` (peeled tag) lines are skipped. */
export function parsePackedRefs(text: string | null): Map<string, string> {
  const refs = new Map<string, string>();
  for (const line of (text ?? '').split('\n')) {
    if (line === '' || line.startsWith('#') || line.startsWith('^')) continue;
    const hash = line.slice(0, 40);
    if (HASH_RE.test(hash) && line[40] === ' ') refs.set(line.slice(41).trim(), hash);
  }
  return refs;
}

// ------------------------------------------------------------------------------------------- open

async function findGitDir(
  dir: DirectoryHandleLike,
): Promise<DirectoryHandleLike | 'worktree' | null> {
  const git = await tryDir(dir, '.git');
  if (git) return git;
  return (await tryFile(dir, '.git')) ? 'worktree' : null;
}

/** The first thing that makes the repository one the reader does not read, or `null`. */
async function unsupportedReason(
  git: DirectoryHandleLike,
  packNames: readonly string[],
  packDir: DirectoryHandleLike | null,
): Promise<GitUnsupportedReason | null> {
  if (await tryFile(git, 'objects', 'info', 'alternates')) return 'alternates';
  const head = ((await readText(git, 'HEAD')) ?? '').trim();
  const config = (await readText(git, 'config')) ?? '';
  if (SHA256_RE.test(head) || /objectformat\s*=\s*sha256/i.test(config)) return 'sha256';
  for (const name of packNames) {
    const file = await tryFile(packDir as DirectoryHandleLike, `${name}.idx`);
    if (file && !isPackIndexV2(await readBytes(file.slice(0, 8)))) return 'index-v1';
  }
  return null;
}

async function listPackNames(packDir: DirectoryHandleLike | null): Promise<string[]> {
  const names: string[] = [];
  if (!packDir) return names;
  for await (const entry of packDir.values()) {
    if (entry.kind === 'file' && entry.name.endsWith('.idx'))
      names.push(entry.name.slice(0, -4));
  }
  return names.sort();
}

async function readShallow(git: DirectoryHandleLike): Promise<Set<string>> {
  const text = (await readText(git, 'shallow')) ?? '';
  return new Set(
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => HASH_RE.test(line)),
  );
}

/**
 * Opens the repository whose `.git` is in `dir`. A repository it does not read gives
 * `{ status: 'unsupported' }` (worktree, alternates, sha256, index-v1); no `.git` gives `none`.
 */
export async function openGitRepo(
  dir: DirectoryHandleLike,
  options: OpenGitRepoOptions = {},
): Promise<OpenGitRepoResult> {
  try {
    const git = await findGitDir(dir);
    if (git === null) return { status: 'none' };
    if (git === 'worktree') return { status: 'unsupported', reason: 'worktree' };
    const packDir = await tryDir(git, 'objects', 'pack');
    const packNames = await listPackNames(packDir);
    const reason = await unsupportedReason(git, packNames, packDir);
    if (reason) return { status: 'unsupported', reason };
    const packs = packNames.map((name) => new Pack(packDir as DirectoryHandleLike, name));
    const repo = new Repo(
      git,
      packs,
      await readShallow(git),
      options.inflate ?? nativeInflate,
      options.cacheLimitBytes ?? DEFAULT_CACHE_LIMIT_BYTES,
    );
    return { status: 'ok', repo };
  } catch (error) {
    if (error instanceof GitUnsupportedError)
      return { status: 'unsupported', reason: error.reason };
    throw error;
  }
}
