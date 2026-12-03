import { hexToBytes } from '../../src/storage/git/objects';

const enc = new TextEncoder();

/** Hand-built git bytes for the unit tests: a v2 pack index and delta instructions. */

export function u32(n: number): number[] {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

export interface SyntheticEntry {
  readonly hash: string;
  readonly offset: number;
}

/** Builds a v2 pack index (`git` layout): header, fanout, hashes, CRCs, 32-bit and 64-bit offsets. */
export function buildPackIndex(entries: SyntheticEntry[]): Uint8Array {
  const sorted = [...entries].sort((a, b) => (a.hash < b.hash ? -1 : 1));
  const fanout = new Array<number>(256).fill(0);
  for (const e of sorted) fanout[parseInt(e.hash.slice(0, 2), 16)]!++;
  for (let i = 1; i < 256; i++) fanout[i]! += fanout[i - 1]!;
  const bytes: number[] = [0xff, 0x74, 0x4f, 0x63, 0, 0, 0, 2];
  for (const f of fanout) bytes.push(...u32(f));
  for (const e of sorted) bytes.push(...hexToBytes(e.hash));
  for (let i = 0; i < sorted.length; i++) bytes.push(...u32(0xc0ffee));
  const big: number[] = [];
  for (const e of sorted) {
    if (e.offset < 2 ** 31) {
      bytes.push(...u32(e.offset));
    } else {
      bytes.push(...u32(0x80000000 + big.length));
      big.push(e.offset);
    }
  }
  for (const value of big) {
    bytes.push(...u32(Math.floor(value / 2 ** 32)), ...u32(value % 2 ** 32));
  }
  bytes.push(...new Array<number>(40).fill(9));
  return Uint8Array.from(bytes);
}

export function varint(n: number): number[] {
  const out: number[] = [];
  let value = n;
  do {
    let byte = value & 0x7f;
    value = Math.floor(value / 128);
    if (value > 0) byte |= 0x80;
    out.push(byte);
  } while (value > 0);
  return out;
}

/** Copy instruction: `offset` and `size` as the minimum bytes that carry them. */
export function copyOp(offset: number, size: number): number[] {
  let flags = 0x80;
  const args: number[] = [];
  for (let i = 0; i < 4; i++) {
    const byte = Math.floor(offset / 2 ** (8 * i)) & 255;
    if (byte) {
      flags |= 1 << i;
      args.push(byte);
    }
  }
  for (let i = 0; i < 3; i++) {
    const byte = (size >> (8 * i)) & 255;
    if (byte) {
      flags |= 0x10 << i;
      args.push(byte);
    }
  }
  return [flags, ...args];
}

export function insertOp(text: string): number[] {
  const bytes = Array.from(enc.encode(text));
  return [bytes.length, ...bytes];
}

export function buildDelta(
  baseSize: number,
  resultSize: number,
  ...instructions: number[][]
): Uint8Array {
  return Uint8Array.from([
    ...varint(baseSize),
    ...varint(resultSize),
    ...instructions.flat(),
  ]);
}
