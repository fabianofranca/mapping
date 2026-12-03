import { GitFormatError, GitUnsupportedError } from './errors';
import { bytesToHex, hexToBytes, type GitObjectType } from './objects';

// Pure parsers (bytes in, data out; no DOM) for the pack index v2, a pack entry's header and the
// deltas. The reader in `repo.ts` reads the files and puts them together.

const HASH_BYTES = 20;
const FANOUT_ENTRIES = 256;
const IDX_HEADER_BYTES = 8;
const PACK_TRAILER_BYTES = 20;
const TWO_32 = 2 ** 32;
const MSB = 0x80000000;

function readU32(bytes: Uint8Array, pos: number): number {
  return (
    ((bytes[pos] ?? 0) * 0x1000000 +
      ((bytes[pos + 1] ?? 0) << 16) +
      ((bytes[pos + 2] ?? 0) << 8) +
      (bytes[pos + 3] ?? 0)) >>>
    0
  );
}

/** Does the file start with the v2 index magic (`\377tOc`, version 2)? A v1 index has no magic. */
export function isPackIndexV2(head: Uint8Array): boolean {
  return (
    head.length >= IDX_HEADER_BYTES &&
    head[0] === 0xff &&
    head[1] === 0x74 &&
    head[2] === 0x4f &&
    head[3] === 0x63 &&
    readU32(head, 4) === 2
  );
}

export interface PackIndex {
  readonly count: number;
  /** The sorted hashes, `count * 20` bytes (a view into the file). */
  readonly hashes: Uint8Array;
  /** The offset of each entry in the pack, in the order of `hashes`. */
  readonly offsets: Float64Array;
  /** The same offsets, ascending: where an entry ends (the next one starts). */
  readonly sortedOffsets: Float64Array;
  readonly fanout: Uint32Array;
}

/** The v2 index: header, fanout, hashes, CRCs, 32-bit offsets, 64-bit offsets, checksums. */
export function parsePackIndex(bytes: Uint8Array): PackIndex {
  if (!isPackIndexV2(bytes)) {
    // A version 1 index starts with the fanout table: no magic.
    throw new GitUnsupportedError('index-v1');
  }
  const fanoutEnd = IDX_HEADER_BYTES + FANOUT_ENTRIES * 4;
  if (bytes.length < fanoutEnd) throw new GitFormatError('Truncated pack index');
  const fanout = new Uint32Array(FANOUT_ENTRIES);
  for (let i = 0; i < FANOUT_ENTRIES; i++)
    fanout[i] = readU32(bytes, IDX_HEADER_BYTES + i * 4);
  const count = fanout[FANOUT_ENTRIES - 1] ?? 0;
  const hashesEnd = fanoutEnd + count * HASH_BYTES;
  const crcEnd = hashesEnd + count * 4;
  const offsetsEnd = crcEnd + count * 4;
  if (bytes.length < offsetsEnd + 2 * HASH_BYTES)
    throw new GitFormatError('Truncated pack index');
  const offsets = readOffsets(bytes, crcEnd, count, offsetsEnd);
  const sortedOffsets = Float64Array.from(offsets).sort();
  return {
    count,
    hashes: bytes.subarray(fanoutEnd, hashesEnd),
    offsets,
    sortedOffsets,
    fanout,
  };
}

/** The 32-bit offsets; one with the high bit set is an index into the 64-bit table that follows. */
function readOffsets(
  bytes: Uint8Array,
  start: number,
  count: number,
  tableStart: number,
): Float64Array {
  const offsets = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const value = readU32(bytes, start + i * 4);
    if (value < MSB) {
      offsets[i] = value;
      continue;
    }
    const at = tableStart + (value - MSB) * 8;
    if (at + 8 > bytes.length)
      throw new GitFormatError('Pack index 64-bit offset out of range');
    offsets[i] = readU32(bytes, at) * TWO_32 + readU32(bytes, at + 4);
  }
  return offsets;
}

function compareHash(hashes: Uint8Array, position: number, target: Uint8Array): number {
  const base = position * HASH_BYTES;
  for (let i = 0; i < HASH_BYTES; i++) {
    const diff = (hashes[base + i] ?? 0) - (target[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** The position of the hash in the index (an index into `offsets`), or -1. */
export function findInPackIndex(index: PackIndex, hash: string): number {
  const target = hexToBytes(hash);
  const first = target[0] ?? 0;
  let low = first === 0 ? 0 : (index.fanout[first - 1] ?? 0);
  let high = (index.fanout[first] ?? 0) - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const order = compareHash(index.hashes, mid, target);
    if (order === 0) return mid;
    if (order < 0) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}

/** The hash at a position of the index, as hex. */
export function hashAt(index: PackIndex, position: number): string {
  return bytesToHex(
    index.hashes.subarray(position * HASH_BYTES, (position + 1) * HASH_BYTES),
  );
}

/**
 * Where the entry at `offset` ends: at the next offset in the index order, or, for the last one, at
 * the pack's 20-byte trailer (`packSize` is the pack file's size).
 */
export function nextEntryOffset(
  index: PackIndex,
  offset: number,
  packSize: number,
): number {
  const sorted = index.sortedOffsets;
  let low = 0;
  let high = sorted.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    if ((sorted[mid] ?? 0) <= offset) low = mid + 1;
    else high = mid - 1;
  }
  return low < sorted.length ? (sorted[low] ?? 0) : packSize - PACK_TRAILER_BYTES;
}

export type PackEntryKind = GitObjectType | 'ofs-delta' | 'ref-delta';

export interface PackEntryHeader {
  readonly kind: PackEntryKind;
  /** The size of the content once inflated (of the delta, for the delta kinds). */
  readonly size: number;
  /** Bytes of the header itself; the compressed data starts after it. */
  readonly length: number;
  /** `ofs-delta`: how far back the base entry starts. */
  readonly baseDistance?: number;
  /** `ref-delta`: the base object's hash. */
  readonly baseHash?: string;
}

const ENTRY_KINDS: Readonly<Record<number, PackEntryKind>> = {
  1: 'commit',
  2: 'tree',
  3: 'blob',
  4: 'tag',
  6: 'ofs-delta',
  7: 'ref-delta',
};

function byteAt(bytes: Uint8Array, pos: number): number {
  const byte = bytes[pos];
  if (byte === undefined) throw new GitFormatError('Truncated pack entry header');
  return byte;
}

/** The distance of an `ofs-delta`: big-endian groups of 7 bits where each continuation adds one. */
function readOfsDistance(
  bytes: Uint8Array,
  start: number,
): { value: number; end: number } {
  let pos = start;
  let byte = byteAt(bytes, pos++);
  let value = byte & 0x7f;
  while (byte & 0x80) {
    byte = byteAt(bytes, pos++);
    value = (value + 1) * 128 + (byte & 0x7f);
  }
  return { value, end: pos };
}

/** An entry's header at `start`: type and size, then the base of a delta. */
export function parsePackEntryHeader(bytes: Uint8Array, start = 0): PackEntryHeader {
  let pos = start;
  let byte = byteAt(bytes, pos++);
  const kind = ENTRY_KINDS[(byte >> 4) & 7];
  if (!kind) throw new GitFormatError(`Invalid pack entry type ${(byte >> 4) & 7}`);
  let size = byte & 0x0f;
  let scale = 16;
  while (byte & 0x80) {
    byte = byteAt(bytes, pos++);
    size += (byte & 0x7f) * scale;
    scale *= 128;
  }
  if (kind === 'ofs-delta') {
    const { value, end } = readOfsDistance(bytes, pos);
    return { kind, size, length: end - start, baseDistance: value };
  }
  if (kind === 'ref-delta') {
    if (pos + HASH_BYTES > bytes.length)
      throw new GitFormatError('Truncated REF_DELTA base');
    const baseHash = bytesToHex(bytes.subarray(pos, pos + HASH_BYTES));
    return { kind, size, length: pos + HASH_BYTES - start, baseHash };
  }
  return { kind, size, length: pos - start };
}

export type DeltaInstruction =
  | { readonly kind: 'copy'; readonly offset: number; readonly size: number }
  | { readonly kind: 'insert'; readonly data: Uint8Array };

export interface ParsedDelta {
  readonly baseSize: number;
  readonly resultSize: number;
  readonly instructions: readonly DeltaInstruction[];
}

/** A size in the delta header: 7-bit groups, least significant first. */
function readDeltaSize(delta: Uint8Array, start: number): { value: number; end: number } {
  let pos = start;
  let value = 0;
  let scale = 1;
  let byte: number;
  do {
    byte = byteAt(delta, pos++);
    value += (byte & 0x7f) * scale;
    scale *= 128;
  } while (byte & 0x80);
  return { value, end: pos };
}

/** The little-endian bytes the low bits of a copy command say are present. */
function readCopyArgs(
  delta: Uint8Array,
  start: number,
  command: number,
  first: number,
  count: number,
): { value: number; end: number } {
  let pos = start;
  let value = 0;
  for (let i = 0; i < count; i++) {
    if (command & (first << i)) value += byteAt(delta, pos++) * 2 ** (8 * i);
  }
  return { value, end: pos };
}

function parseInstruction(
  delta: Uint8Array,
  start: number,
): { instruction: DeltaInstruction; end: number } {
  const command = byteAt(delta, start);
  if (command & 0x80) {
    const offset = readCopyArgs(delta, start + 1, command, 0x01, 4);
    const size = readCopyArgs(delta, offset.end, command, 0x10, 3);
    return {
      instruction: {
        kind: 'copy',
        offset: offset.value,
        size: size.value === 0 ? 0x10000 : size.value,
      },
      end: size.end,
    };
  }
  if (command === 0) throw new GitFormatError('Reserved delta instruction');
  const end = start + 1 + command;
  if (end > delta.length) throw new GitFormatError('Truncated delta insert');
  return { instruction: { kind: 'insert', data: delta.subarray(start + 1, end) }, end };
}

/** A delta: the base and result sizes, then copy and insert instructions. */
export function parseDelta(delta: Uint8Array): ParsedDelta {
  const base = readDeltaSize(delta, 0);
  const result = readDeltaSize(delta, base.end);
  const instructions: DeltaInstruction[] = [];
  let pos = result.end;
  while (pos < delta.length) {
    const next = parseInstruction(delta, pos);
    instructions.push(next.instruction);
    pos = next.end;
  }
  return { baseSize: base.value, resultSize: result.value, instructions };
}

/** The result of applying `delta` to `base`. */
export function applyDelta(base: Uint8Array, delta: Uint8Array): Uint8Array {
  const parsed = parseDelta(delta);
  if (parsed.baseSize !== base.length)
    throw new GitFormatError('Delta base size mismatch');
  const out = new Uint8Array(parsed.resultSize);
  let pos = 0;
  for (const instruction of parsed.instructions) {
    const data =
      instruction.kind === 'insert'
        ? instruction.data
        : base.subarray(instruction.offset, instruction.offset + instruction.size);
    if (
      instruction.kind === 'copy' &&
      instruction.offset + instruction.size > base.length
    ) {
      throw new GitFormatError('Delta copy out of range');
    }
    if (pos + data.length > out.length) throw new GitFormatError('Delta result overflow');
    out.set(data, pos);
    pos += data.length;
  }
  if (pos !== out.length) throw new GitFormatError('Delta result size mismatch');
  return out;
}
