// Git LFS (decision 5 of stage #3219): a blob that is a pointer (`version https://git-lfs.github.com/spec/v1`
// and an `oid sha256:`) stands for a file kept outside the objects. When the clone fetched it, it is
// `.git/lfs/objects/<oid[0:2]>/<oid[2:4]>/<oid>`; when it did not, the image is missing and the
// canvas shows its usual "Missing image" placeholder. Only reading: nothing is fetched.

const VERSION_LINE = 'version https://git-lfs.github.com/spec/v1';
/** A pointer is about 130 bytes; a blob over this size is never one. */
export const MAX_POINTER_BYTES = 1024;
const OID_RE = /^oid sha256:([0-9a-f]{64})\r?$/m;
const SIZE_RE = /^size (\d+)\r?$/m;
const decoder = new TextDecoder();

export interface LfsPointer {
  readonly oid: string;
  /** The real file's size, or `null` when the pointer does not say. */
  readonly size: number | null;
}

/** The pointer a blob holds, or `null` when it is anything else (the usual blob is not small). */
export function parseLfsPointer(bytes: Uint8Array): LfsPointer | null {
  if (bytes.length === 0 || bytes.length > MAX_POINTER_BYTES) return null;
  const text = decoder.decode(bytes);
  if (!text.startsWith(VERSION_LINE)) return null;
  const oid = OID_RE.exec(text)?.[1];
  if (oid === undefined) return null;
  const size = SIZE_RE.exec(text)?.[1];
  return { oid, size: size === undefined ? null : Number(size) };
}

/** Where the object lives under `.git`. */
export function lfsObjectPath(oid: string): string[] {
  return ['lfs', 'objects', oid.slice(0, 2), oid.slice(2, 4), oid];
}

export interface LfsReport {
  /** Distinct LFS objects the snapshot points to. */
  readonly pointers: number;
  /** Of those, the ones that are not in this clone. */
  readonly missing: number;
}

export interface LfsTracker {
  /**
   * What a blob's bytes stand for: themselves, the LFS object a pointer names, or `null` when that
   * object is not in the clone. It remembers each pointer it saw, for `report`.
   */
  resolve(bytes: Uint8Array): Promise<Uint8Array | null>;
  /**
   * Records whether the LFS object a pointer names is in the clone, without reading its bytes (the
   * report only needs to know it exists). Bytes that are not a pointer are ignored.
   */
  check(bytes: Uint8Array): Promise<void>;
  /** The pointers seen by `resolve` and `check` so far. */
  report(): LfsReport;
}

/** `readGitFile` is `GitRepo.readGitFile`. */
export function createLfsTracker(
  readGitFile: (path: readonly string[]) => Promise<Blob | null>,
): LfsTracker {
  const present = new Map<string, boolean>();
  return {
    async resolve(bytes) {
      const pointer = parseLfsPointer(bytes);
      if (!pointer) return bytes;
      const file = await readGitFile(lfsObjectPath(pointer.oid));
      present.set(pointer.oid, file !== null);
      return file === null ? null : new Uint8Array(await file.arrayBuffer());
    },
    async check(bytes) {
      const pointer = parseLfsPointer(bytes);
      if (!pointer) return;
      present.set(pointer.oid, (await readGitFile(lfsObjectPath(pointer.oid))) !== null);
    },
    report() {
      let missing = 0;
      for (const found of present.values()) if (!found) missing++;
      return { pointers: present.size, missing };
    },
  };
}
