import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createIgnoreMatcher, parseIgnore } from '../../src/storage/git/ignore';
import { GitFixture } from '../support/gitFixture';

const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

interface Case {
  readonly name: string;
  /** `.gitignore` files by folder (`''` is the root); `exclude` is `.git/info/exclude`. */
  readonly ignores: Readonly<Record<string, string>>;
  readonly exclude?: string;
  readonly paths: readonly string[];
}

const CASES: readonly Case[] = [
  {
    name: 'a plain name matches at any depth',
    ignores: { '': 'secret.txt\n' },
    paths: ['secret.txt', 'a/secret.txt', 'a/b/secret.txt', 'secret.txt.bak', 'a/x.txt'],
  },
  {
    name: 'a star does not cross a slash',
    ignores: { '': '*.log\na/*.tmp\n' },
    paths: ['x.log', 'a/x.log', 'a/b/x.tmp', 'a/x.tmp', 'x.tmp'],
  },
  {
    name: 'a leading slash anchors the pattern to its folder',
    ignores: { '': '/top.txt\n', sub: '/only.txt\n' },
    paths: ['top.txt', 'a/top.txt', 'sub/only.txt', 'sub/a/only.txt', 'only.txt'],
  },
  {
    name: 'a slash in the middle anchors the pattern',
    ignores: { '': 'a/b.txt\n' },
    paths: ['a/b.txt', 'x/a/b.txt', 'a/c.txt'],
  },
  {
    name: 'a trailing slash matches folders only',
    ignores: { '': 'build/\nlogs/\n' },
    paths: ['build/out.js', 'src/build/out.js', 'builds', 'logs/a/b.txt', 'src/logs.txt'],
  },
  {
    name: 'negation re-includes a file, but not below an ignored folder',
    ignores: { '': '*.txt\n!keep.txt\ndir/\n!dir/inner.txt\n' },
    paths: ['a.txt', 'keep.txt', 'x/keep.txt', 'dir/inner.txt', 'dir/other.txt'],
  },
  {
    name: 'the last matching line wins',
    ignores: { '': '!a.txt\n*.txt\n' },
    paths: ['a.txt', 'b.txt'],
  },
  {
    name: 'a double star matches folders',
    ignores: { '': '**/gen/*.js\nroot/**\nx/**/y.txt\n' },
    paths: [
      'gen/a.js',
      'p/gen/a.js',
      'p/q/gen/a.js',
      'root/a.txt',
      'root/b/c.txt',
      'x/y.txt',
      'x/a/y.txt',
      'x/a/b/y.txt',
      'x/a/z.txt',
    ],
  },
  {
    name: 'a deeper .gitignore wins over a higher one',
    ignores: { '': '*.dat\n', sub: '!keep.dat\n*.x\n' },
    paths: ['a.dat', 'sub/keep.dat', 'sub/a.dat', 'sub/deep/keep.dat', 'sub/a.x', 'a.x'],
  },
  {
    name: 'comments, blank lines, escapes and trailing spaces',
    ignores: {
      '': '# comment\n\n\\#hash.txt\n\\!bang.txt\ntrail.txt   \nspace\\ .txt\nCRLF.txt\r\n',
    },
    paths: ['#hash.txt', '!bang.txt', 'trail.txt', 'space .txt', 'CRLF.txt', 'hash.txt'],
  },
  {
    name: 'character classes and the question mark',
    ignores: { '': 'f[0-9].txt\ng?.txt\n[!a-c].md\n' },
    paths: ['f1.txt', 'fa.txt', 'g1.txt', 'g.txt', 'gab.txt', 'd.md', 'a.md'],
  },
  {
    name: '.git/info/exclude is the lowest priority',
    ignores: { '': '!shared.txt\n' },
    exclude: 'shared.txt\nlocal.txt\n',
    paths: ['shared.txt', 'local.txt', 'sub/local.txt'],
  },
  {
    name: 'a name with spaces and unicode',
    ignores: { '': 'my file.txt\na\u00e7\u00e3o/\n' },
    paths: ['my file.txt', 'a/my file.txt', 'a\u00e7\u00e3o/x.txt', 'acao/x.txt'],
  },
];

function files(c: Case): string[] {
  return [
    ...new Set([...c.paths, ...Object.keys(c.ignores).map((d) => join(d, 'x.keep'))]),
  ];
}

describe('ignore matcher against git check-ignore', () => {
  for (const c of CASES) {
    it(c.name, async () => {
      const fixture = new GitFixture();
      fixtures.push(fixture);
      for (const path of files(c)) {
        mkdirSync(dirname(join(fixture.dir, path)), { recursive: true });
        writeFileSync(join(fixture.dir, path), 'x\n');
      }
      for (const [dir, text] of Object.entries(c.ignores)) {
        mkdirSync(join(fixture.dir, dir), { recursive: true });
        writeFileSync(join(fixture.dir, dir, '.gitignore'), text);
      }
      if (c.exclude !== undefined) {
        mkdirSync(join(fixture.dir, '.git', 'info'), { recursive: true });
        writeFileSync(join(fixture.dir, '.git', 'info', 'exclude'), c.exclude);
      }
      const expected = new Set<string>();
      for (const path of c.paths) {
        try {
          fixture.git('check-ignore', '-q', '--no-index', '--', path);
          expected.add(path);
        } catch {
          // exit 1: not ignored
        }
      }
      const root = await fixture.toMemory();
      const git = await root.getDirectoryHandle('.git');
      const matcher = createIgnoreMatcher(root, git);
      const actual = new Set<string>();
      for (const path of c.paths) if (await matcher.isIgnored(path)) actual.add(path);
      expect([...actual].sort()).toEqual([...expected].sort());
    });
  }
});

describe('parseIgnore', () => {
  it('skips comments, blanks and a lone "!" or "/"', () => {
    expect(parseIgnore('# a\n\n!\n/\nok\n')).toHaveLength(1);
  });
});
