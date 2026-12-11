import { describe, expect, it } from 'vitest';
import {
  bytesToHex,
  hexToBytes,
  parseCommit,
  parseObjectHeader,
  serializeCommit,
  serializeTree,
  parseTree,
} from '../../src/storage/git/objects';
import { GitFormatError } from '../../src/storage/git/errors';

const enc = new TextEncoder();

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

const TREE = 'a'.repeat(40);
const PARENT_1 = 'b'.repeat(40);
const PARENT_2 = 'c'.repeat(40);

describe('hex helpers', () => {
  it('round-trips bytes and lower-case hex', () => {
    const bytes = Uint8Array.from([0, 1, 15, 16, 255]);
    expect(bytesToHex(bytes)).toBe('00010f10ff');
    expect(Array.from(hexToBytes('00010f10ff'))).toEqual(Array.from(bytes));
  });
});

describe('parseObjectHeader (a loose object after inflating)', () => {
  it('reads the type, the size and where the content starts', () => {
    const bytes = concat(enc.encode('blob 5\0'), enc.encode('hello'));
    expect(parseObjectHeader(bytes)).toEqual({ type: 'blob', size: 5, contentStart: 7 });
  });

  it('knows the four types', () => {
    for (const type of ['commit', 'tree', 'blob', 'tag'] as const) {
      expect(parseObjectHeader(enc.encode(`${type} 0\0`)).type).toBe(type);
    }
  });

  it('rejects a bad header', () => {
    expect(() => parseObjectHeader(enc.encode('widget 3\0abc'))).toThrow(GitFormatError);
    expect(() => parseObjectHeader(enc.encode('blob abc\0'))).toThrow(GitFormatError);
    expect(() => parseObjectHeader(enc.encode('blob 3'))).toThrow(GitFormatError);
  });
});

describe('parseCommit', () => {
  it('reads tree, parents, author, committer and message', () => {
    const text = [
      `tree ${TREE}`,
      `parent ${PARENT_1}`,
      `parent ${PARENT_2}`,
      'author Ana Souza <ana@example.com> 1700000000 -0300',
      'committer Bruno Lima <bruno@example.com> 1700003600 +0530',
      '',
      'Merge the banner work',
      '',
      'A longer body.',
      '',
    ].join('\n');
    const commit = parseCommit(enc.encode(text));
    expect(commit.tree).toBe(TREE);
    expect(commit.parents).toEqual([PARENT_1, PARENT_2]);
    expect(commit.author).toEqual({
      name: 'Ana Souza',
      email: 'ana@example.com',
      timestamp: 1700000000,
      timezone: '-0300',
    });
    expect(commit.committer).toEqual({
      name: 'Bruno Lima',
      email: 'bruno@example.com',
      timestamp: 1700003600,
      timezone: '+0530',
    });
    expect(commit.message).toBe('Merge the banner work\n\nA longer body.\n');
  });

  it('reads a root commit (no parents) and UTF-8 text', () => {
    const text = [
      `tree ${TREE}`,
      'author Zoë Müller <j@example.com> 1 +0000',
      'committer Zoë Müller <j@example.com> 1 +0000',
      '',
      'Überschrift — Straße',
      '',
    ].join('\n');
    const commit = parseCommit(enc.encode(text));
    expect(commit.parents).toEqual([]);
    expect(commit.author.name).toBe('Zoë Müller');
    expect(commit.message).toBe('Überschrift — Straße\n');
  });

  it('skips multi-line headers (gpgsig, mergetag) without mixing them into the message', () => {
    const text = [
      `tree ${TREE}`,
      `parent ${PARENT_1}`,
      'author A <a@example.com> 5 +0000',
      'committer A <a@example.com> 5 +0000',
      'gpgsig -----BEGIN PGP SIGNATURE-----',
      ' ',
      ' abcdef',
      ' -----END PGP SIGNATURE-----',
      '',
      'Signed commit',
      '',
    ].join('\n');
    const commit = parseCommit(enc.encode(text));
    expect(commit.parents).toEqual([PARENT_1]);
    expect(commit.message).toBe('Signed commit\n');
  });

  it('accepts an empty message and an author with an empty name', () => {
    const text = `tree ${TREE}\nauthor <x@example.com> 7 +0000\ncommitter <x@example.com> 7 +0000\n\n`;
    const commit = parseCommit(enc.encode(text));
    expect(commit.message).toBe('');
    expect(commit.author.name).toBe('');
    expect(commit.author.email).toBe('x@example.com');
  });

  it('rejects a commit with no tree', () => {
    expect(() => parseCommit(enc.encode('author A <a@b> 1 +0000\n\nmsg'))).toThrow(
      GitFormatError,
    );
  });
});

describe('parseTree', () => {
  function entry(mode: string, name: string, hash: string): Uint8Array {
    return concat(enc.encode(`${mode} ${name}\0`), hexToBytes(hash));
  }

  it('reads files, folders, executables, symlinks and submodules', () => {
    const h1 = '01'.repeat(20);
    const h2 = 'ff'.repeat(20);
    const h3 = '7f'.repeat(20);
    const tree = concat(
      entry('100644', 'mapping.json', h1),
      entry('40000', 'images', h2),
      entry('100755', 'run.sh', h3),
      entry('120000', 'link', h1),
      entry('160000', 'sub', h2),
    );
    expect(parseTree(tree)).toEqual([
      { mode: '100644', name: 'mapping.json', hash: h1, type: 'blob' },
      { mode: '40000', name: 'images', hash: h2, type: 'tree' },
      { mode: '100755', name: 'run.sh', hash: h3, type: 'blob' },
      { mode: '120000', name: 'link', hash: h1, type: 'blob' },
      { mode: '160000', name: 'sub', hash: h2, type: 'commit' },
    ]);
  });

  it('keeps names with spaces and UTF-8, and bytes that look like separators in the hash', () => {
    const hash = '00200a00'.repeat(5);
    const tree = concat(entry('100644', 'my image ünï.png', hash));
    expect(parseTree(tree)).toEqual([
      { mode: '100644', name: 'my image ünï.png', hash, type: 'blob' },
    ]);
  });

  it('classifies a zero-padded folder mode (040000) as a tree', () => {
    const hash = '12'.repeat(20);
    expect(parseTree(entry('040000', 'src', hash))).toEqual([
      { mode: '040000', name: 'src', hash, type: 'tree' },
    ]);
  });

  it('reads an empty tree', () => {
    expect(parseTree(new Uint8Array(0))).toEqual([]);
  });

  it('rejects a truncated entry', () => {
    const tree = entry('100644', 'a', '11'.repeat(20)).slice(0, -3);
    expect(() => parseTree(tree)).toThrow(GitFormatError);
  });
});

describe('serializeTree: object ids', () => {
  it('throws for an id that is not 40 lowercase hex', () => {
    for (const hash of ['abc', 'A'.repeat(40), 'a'.repeat(41)]) {
      expect(() => serializeTree([{ mode: '100644', name: 'a', hash }])).toThrow(
        /object id/,
      );
    }
  });
});

describe('serializeTree', () => {
  const H1 = '1'.repeat(40);
  const H2 = '2'.repeat(40);
  const H3 = '3'.repeat(40);
  const H4 = '4'.repeat(40);

  it('sorts as git does: a folder compares as `name/`', () => {
    const bytes = serializeTree([
      { mode: '100644', name: 'a.txt', hash: H1 },
      { mode: '40000', name: 'a', hash: H2 },
      { mode: '100644', name: 'a-b', hash: H3 },
      { mode: '100644', name: 'a0', hash: H4 },
    ]);
    // `a-b` (0x2d) < `a.txt` (0x2e) < `a/` (0x2f) < `a0` (0x30)
    expect(parseTree(bytes).map((e) => e.name)).toEqual(['a-b', 'a.txt', 'a', 'a0']);
  });

  it('round-trips with parseTree and writes a folder mode without a leading zero', () => {
    const entries = [
      { mode: '100644', name: 'f', hash: H1 },
      { mode: '040000', name: 'd', hash: H2 },
    ];
    const parsed = parseTree(serializeTree(entries));
    expect(parsed).toEqual([
      { mode: '40000', name: 'd', hash: H2, type: 'tree' },
      { mode: '100644', name: 'f', hash: H1, type: 'blob' },
    ]);
    expect(serializeTree([]).length).toBe(0);
  });
});

describe('serializeCommit', () => {
  const author = {
    name: 'Ana Souza',
    email: 'ana@example.com',
    timestamp: 1700000000,
    timezone: '+0000',
  };
  const committer = {
    name: 'Bob',
    email: 'bob@example.com',
    timestamp: 1700003600,
    timezone: '-0300',
  };

  function roundTrip(parents: string[], message: string) {
    const commit = { tree: TREE, parents, author, committer, message };
    return new TextDecoder().decode(serializeCommit(commit));
  }

  it('writes 0, 1 and 2 parents', () => {
    expect(roundTrip([], 'm\n')).toBe(
      `tree ${TREE}\nauthor Ana Souza <ana@example.com> 1700000000 +0000\ncommitter Bob <bob@example.com> 1700003600 -0300\n\nm\n`,
    );
    expect(roundTrip([PARENT_1], 'm\n')).toContain(`\nparent ${PARENT_1}\nauthor`);
    const two = roundTrip([PARENT_1, PARENT_2], 'm\n');
    expect(two).toContain(`parent ${PARENT_1}\nparent ${PARENT_2}\nauthor`);
    const parsed = parseCommit(enc.encode(two));
    expect(parsed.parents).toEqual([PARENT_1, PARENT_2]);
    expect(parsed.committer).toEqual(committer);
    expect(parsed.author).toEqual(author);
  });

  it('adds the trailing newline to the message when missing', () => {
    expect(roundTrip([], 'subject')).toMatch(/\n\nsubject\n$/);
    expect(roundTrip([], 'a\n\nbody\n')).toMatch(/\n\na\n\nbody\n$/);
    expect(parseCommit(enc.encode(roundTrip([], 'subject'))).message).toBe('subject\n');
  });

  it('writes only the blank line for an empty message, and round-trips', () => {
    const text = roundTrip([], '');
    expect(text.endsWith('-0300\n\n')).toBe(true);
    const parsed = parseCommit(enc.encode(text));
    expect(parsed.message).toBe('');
    expect(new TextDecoder().decode(serializeCommit(parsed))).toBe(text);
  });
});
