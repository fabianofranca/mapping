import { webcrypto } from 'node:crypto';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hashObject, objectBytes, sha1 } from '../../src/storage/git/hash';
import { bytesToHex } from '../../src/storage/git/objects';
import { GitFixture } from '../support/gitFixture';

const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

const enc = new TextEncoder();

// jsdom has neither `crypto.subtle` nor `CompressionStream`: the tests give it Node's (the browser has them).
beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());

describe('hashObject (what `git hash-object` prints)', () => {
  const fixture = new GitFixture();
  fixtures.push(fixture);

  function gitHash(name: string, content: Uint8Array): string {
    writeFileSync(join(fixture.dir, name), content);
    return fixture.git('hash-object', name).trim();
  }

  it('matches git for empty, text and binary content', async () => {
    const binary = Uint8Array.from({ length: 300 }, (_, i) => (i * 7) % 256);
    const cases: Record<string, Uint8Array> = {
      empty: new Uint8Array(),
      text: enc.encode('hello, mapping\nsecond line\n'),
      binary,
    };
    for (const [name, content] of Object.entries(cases)) {
      expect(await hashObject('blob', content), name).toBe(gitHash(name, content));
    }
  });

  it('knows the empty blob', async () => {
    expect(await hashObject('blob', new Uint8Array())).toBe(
      'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
    );
  });

  it('uses the injected sha1', async () => {
    const digest = vi.fn(async () => new Uint8Array(20).fill(0xab));
    expect(await hashObject('blob', enc.encode('x'), digest)).toBe('ab'.repeat(20));
    expect(digest).toHaveBeenCalledTimes(1);
  });
});

describe('objectBytes and sha1', () => {
  it('prefixes `<type> <size>\\0`', () => {
    expect(new TextDecoder().decode(objectBytes('blob', enc.encode('abc')))).toBe(
      'blob 3\0abc',
    );
  });

  it('hashes with the native sha1', async () => {
    expect(bytesToHex(await sha1(enc.encode('abc')))).toBe(
      'a9993e364706816aba3e25717850c26c9cd0d89d',
    );
  });
});
