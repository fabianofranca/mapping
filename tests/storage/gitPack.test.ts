import { afterAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GitFormatError, GitUnsupportedError } from '../../src/storage/git/errors';
import { bytesToHex, hexToBytes } from '../../src/storage/git/objects';
import {
  applyDelta,
  findInPackIndex,
  isPackIndexV2,
  nextEntryOffset,
  parseDelta,
  parsePackEntryHeader,
  parsePackIndex,
} from '../../src/storage/git/pack';
import { GitFixture, bigText } from '../support/gitFixture';

const enc = new TextEncoder();
const dec = new TextDecoder();

function u32(n: number): number[] {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

interface SyntheticEntry {
  readonly hash: string;
  readonly offset: number;
}

/** Builds a v2 pack index (`git` layout): header, fanout, hashes, CRCs, 32-bit and 64-bit offsets. */
function buildIndex(entries: SyntheticEntry[]): Uint8Array {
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

const H1 = '0a'.repeat(20);
const H2 = '0b' + '11'.repeat(19);
const H3 = '7f'.repeat(20);
const H4 = 'ff'.repeat(20);

describe('parsePackIndex (v2)', () => {
  it('finds hashes by fanout + binary search and reads the 32-bit offsets', () => {
    const index = parsePackIndex(
      buildIndex([
        { hash: H3, offset: 300 },
        { hash: H1, offset: 12 },
        { hash: H4, offset: 4000 },
        { hash: H2, offset: 90 },
      ]),
    );
    expect(index.count).toBe(4);
    expect(index.offsets[findInPackIndex(index, H1)]).toBe(12);
    expect(index.offsets[findInPackIndex(index, H2)]).toBe(90);
    expect(index.offsets[findInPackIndex(index, H3)]).toBe(300);
    expect(index.offsets[findInPackIndex(index, H4)]).toBe(4000);
    expect(findInPackIndex(index, 'ab'.repeat(20))).toBe(-1);
    expect(findInPackIndex(index, '0a' + '00'.repeat(19))).toBe(-1);
  });

  it('reads the 64-bit offset table (an offset above 4 GiB)', () => {
    const huge = 5_000_000_000;
    const bigger = 2 ** 33 + 12345;
    const index = parsePackIndex(
      buildIndex([
        { hash: H1, offset: 12 },
        { hash: H2, offset: huge },
        { hash: H3, offset: 2 ** 31 },
        { hash: H4, offset: bigger },
      ]),
    );
    expect(index.offsets[findInPackIndex(index, H1)]).toBe(12);
    expect(index.offsets[findInPackIndex(index, H2)]).toBe(huge);
    expect(index.offsets[findInPackIndex(index, H3)]).toBe(2 ** 31);
    expect(index.offsets[findInPackIndex(index, H4)]).toBe(bigger);
  });

  it('ends an entry at the next offset in the index order (the last at the pack trailer)', () => {
    const index = parsePackIndex(
      buildIndex([
        { hash: H1, offset: 700 },
        { hash: H2, offset: 12 },
        { hash: H3, offset: 300 },
      ]),
    );
    const packSize = 1000 + 20;
    expect(nextEntryOffset(index, 12, packSize)).toBe(300);
    expect(nextEntryOffset(index, 300, packSize)).toBe(700);
    expect(nextEntryOffset(index, 700, packSize)).toBe(1000);
  });

  it('reads an empty index', () => {
    const index = parsePackIndex(buildIndex([]));
    expect(index.count).toBe(0);
    expect(findInPackIndex(index, H1)).toBe(-1);
  });

  it('tells v1 (no magic) apart and rejects it as unsupported', () => {
    const v1 = new Uint8Array(256 * 4 + 40);
    expect(isPackIndexV2(v1)).toBe(false);
    expect(isPackIndexV2(buildIndex([]))).toBe(true);
    try {
      parsePackIndex(v1);
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(GitUnsupportedError);
      expect((error as GitUnsupportedError).reason).toBe('index-v1');
    }
  });

  it('rejects a truncated index', () => {
    expect(() =>
      parsePackIndex(buildIndex([{ hash: H1, offset: 1 }]).slice(0, 600)),
    ).toThrow(GitFormatError);
  });
});

describe('parsePackEntryHeader', () => {
  it('reads a small blob entry (type and size in one byte)', () => {
    // 0b0_011_0101: blob (3), size 5
    expect(parsePackEntryHeader(Uint8Array.from([0x35]))).toEqual({
      kind: 'blob',
      size: 5,
      length: 1,
    });
  });

  it('reads a size that spans bytes (variable length)', () => {
    // commit (1), size = 0xf + (0x7f << 4) + (0x01 << 11) = 15 + 2032 + 2048 = 4095
    const header = parsePackEntryHeader(Uint8Array.from([0x9f, 0xff, 0x01]));
    expect(header).toMatchObject({
      kind: 'commit',
      size: 15 + (0x7f << 4) + (1 << 11),
      length: 3,
    });
  });

  it('reads the four plain types', () => {
    const kinds = [1, 2, 3, 4].map(
      (t) => parsePackEntryHeader(Uint8Array.from([(t << 4) | 1])).kind,
    );
    expect(kinds).toEqual(['commit', 'tree', 'blob', 'tag']);
  });

  it('reads OFS_DELTA with its distance back to the base', () => {
    // type 6, size 3; offset encoding: 0x80 0x10 => ((0 + 1) << 7) + 0x10 = 144
    const header = parsePackEntryHeader(Uint8Array.from([0x63, 0x80, 0x10]));
    expect(header).toEqual({ kind: 'ofs-delta', size: 3, length: 3, baseDistance: 144 });
    // one byte: distance 100
    expect(parsePackEntryHeader(Uint8Array.from([0x63, 100]))).toMatchObject({
      baseDistance: 100,
      length: 2,
    });
    // three bytes: 0x81 0x80 0x00 => ((((1 + 1) << 7) + 0) + 1 << 7) + 0 = 32896
    expect(parsePackEntryHeader(Uint8Array.from([0x63, 0x81, 0x80, 0x00]))).toMatchObject(
      {
        baseDistance: 32896,
        length: 4,
      },
    );
  });

  it('reads REF_DELTA with the base hash', () => {
    const hash = H2;
    const bytes = Uint8Array.from([0x74, ...hexToBytes(hash)]);
    const header = parsePackEntryHeader(bytes);
    expect(header).toEqual({ kind: 'ref-delta', size: 4, length: 21, baseHash: hash });
  });

  it('starts at a given position', () => {
    const bytes = Uint8Array.from([0, 0, 0x35]);
    expect(parsePackEntryHeader(bytes, 2)).toMatchObject({
      kind: 'blob',
      size: 5,
      length: 1,
    });
  });

  it('rejects an invalid type and a truncated header', () => {
    expect(() => parsePackEntryHeader(Uint8Array.from([0x05]))).toThrow(GitFormatError);
    expect(() => parsePackEntryHeader(Uint8Array.from([0x95]))).toThrow(GitFormatError);
    expect(() => parsePackEntryHeader(Uint8Array.from([0x74, 1, 2, 3]))).toThrow(
      GitFormatError,
    );
  });
});

function varint(n: number): number[] {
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
function copy(offset: number, size: number): number[] {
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

function insert(text: string): number[] {
  const bytes = Array.from(enc.encode(text));
  return [bytes.length, ...bytes];
}

function delta(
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

describe('deltas', () => {
  const base = enc.encode('hello world, this is the base text');

  it('parses the sizes and the copy and insert instructions', () => {
    const parsed = parseDelta(delta(34, 14, copy(0, 5), insert(', brave'), copy(11, 2)));
    expect(parsed.baseSize).toBe(34);
    expect(parsed.resultSize).toBe(14);
    expect(parsed.instructions).toEqual([
      { kind: 'copy', offset: 0, size: 5 },
      { kind: 'insert', data: enc.encode(', brave') },
      { kind: 'copy', offset: 11, size: 2 },
    ]);
  });

  it('applies copy and insert', () => {
    const result = applyDelta(
      base,
      delta(34, 14, copy(0, 5), insert(', brave'), copy(11, 2)),
    );
    expect(dec.decode(result)).toBe('hello, brave, ');
  });

  it('a copy of size 0 means 0x10000 bytes', () => {
    const baseBig = new Uint8Array(0x10000).fill(7);
    const result = applyDelta(baseBig, delta(0x10000, 0x10000, [0x80]));
    expect(result.length).toBe(0x10000);
    expect(result[0]).toBe(7);
  });

  it('reads multi-byte offsets and sizes', () => {
    const baseBig = new Uint8Array(100_000);
    baseBig[70_000] = 42;
    baseBig[70_001] = 43;
    const result = applyDelta(baseBig, delta(100_000, 2, copy(70_000, 2)));
    expect(Array.from(result)).toEqual([42, 43]);
  });

  it('rejects a delta whose base size does not match', () => {
    expect(() => applyDelta(base, delta(5, 1, copy(0, 1)))).toThrow(GitFormatError);
  });

  it('rejects a result that is not the declared size, a copy out of range and the reserved opcode', () => {
    expect(() => applyDelta(base, delta(34, 9, copy(0, 5)))).toThrow(GitFormatError);
    expect(() => applyDelta(base, delta(34, 5, copy(30, 9)))).toThrow(GitFormatError);
    expect(() => applyDelta(base, delta(34, 0, [0]))).toThrow(GitFormatError);
    expect(() => applyDelta(base, delta(34, 5, [5, 1, 2]))).toThrow(GitFormatError);
  });
});

describe('a real pack (git gc --aggressive)', () => {
  const fixtures: GitFixture[] = [];
  afterAll(() => fixtures.forEach((f) => f.remove()));

  function build(options: { refDeltas: boolean }): GitFixture {
    const repo = new GitFixture();
    fixtures.push(repo);
    for (let i = 0; i < 12; i++) {
      repo.commit(`c${i}`, {
        'big.txt': bigText(800, { [i * 3]: `edit ${i}`, [i * 3 + 1]: `edit ${i}b` }),
      });
    }
    repo.gc({ aggressive: true, refDeltas: options.refDeltas });
    return repo;
  }

  function kindsIn(repo: GitFixture): Set<string> {
    const packDir = join(repo.dir, '.git', 'objects', 'pack');
    const idxName = readdirSync(packDir).find((n) => n.endsWith('.idx'));
    expect(idxName).toBeDefined();
    const idx = parsePackIndex(new Uint8Array(readFileSync(join(packDir, idxName!))));
    const pack = new Uint8Array(
      readFileSync(join(packDir, idxName!.replace('.idx', '.pack'))),
    );
    expect(dec.decode(pack.slice(0, 4))).toBe('PACK');
    const kinds = new Set<string>();
    for (let i = 0; i < idx.count; i++) {
      kinds.add(parsePackEntryHeader(pack, idx.offsets[i]).kind);
    }
    return kinds;
  }

  it('has OFS_DELTA entries by default', () => {
    expect(kindsIn(build({ refDeltas: false }))).toContain('ofs-delta');
  });

  it('has REF_DELTA entries with repack.useDeltaBaseOffset=false', () => {
    expect(kindsIn(build({ refDeltas: true }))).toContain('ref-delta');
  });

  it('every hash the index lists is found, and bytesToHex matches `git verify-pack`', () => {
    const repo = build({ refDeltas: false });
    const packDir = join(repo.dir, '.git', 'objects', 'pack');
    const idxName = readdirSync(packDir).find((n) => n.endsWith('.idx'))!;
    const idx = parsePackIndex(new Uint8Array(readFileSync(join(packDir, idxName))));
    const listed = repo
      .git('verify-pack', '-v', join(packDir, idxName))
      .split('\n')
      .filter((l) => /^[0-9a-f]{40} /.test(l))
      .map((l) => l.slice(0, 40));
    expect(listed.length).toBe(idx.count);
    for (const hash of listed)
      expect(findInPackIndex(idx, hash)).toBeGreaterThanOrEqual(0);
    expect(bytesToHex(idx.hashes.slice(0, 20))).toBe([...listed].sort()[0]);
  });
});
