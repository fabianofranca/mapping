// @vitest-environment node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  attributesFor,
  parseAttributes,
  refusedAttribute,
  type AttrSource,
  type AttrValue,
} from '../../src/storage/git/attributes';
import { GitFixture } from '../support/gitFixture';

const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

interface Layout {
  /** `.gitattributes` files by folder (`''` is the root). */
  readonly files: Record<string, string>;
  /** `.git/info/attributes`. */
  readonly info?: string;
}

/** What `git check-attr` says for the three attributes of one path. */
function realAttrs(fixture: GitFixture, path: string): Record<string, AttrValue> {
  const out = fixture.git(
    'check-attr',
    'filter',
    'working-tree-encoding',
    'merge',
    '--',
    path,
  );
  const result: Record<string, AttrValue> = {};
  for (const line of out.split('\n').filter(Boolean)) {
    const match = /^.*: ([a-z-]+): (.*)$/.exec(line);
    if (!match) throw new Error(line);
    const value = match[2] ?? '';
    result[match[1] ?? ''] =
      value === 'unspecified'
        ? null
        : value === 'set'
          ? true
          : value === 'unset'
            ? false
            : value;
  }
  return result;
}

function ours(layout: Layout, path: string): Record<string, AttrValue> {
  const sources: AttrSource[] = Object.entries(layout.files)
    .sort(([a], [b]) => a.split('/').length - b.split('/').length || a.localeCompare(b))
    .map(([dir, text]) => ({ dir, rules: parseAttributes(text, dir) }));
  if (layout.info !== undefined)
    sources.push({ dir: '', rules: parseAttributes(layout.info, '') });
  const found = attributesFor(path, sources);
  return {
    filter: found.filter,
    'working-tree-encoding': found.workingTreeEncoding,
    merge: found.merge,
  };
}

function compare(layout: Layout, paths: string[]): void {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  for (const [dir, text] of Object.entries(layout.files)) {
    const file = join(fixture.dir, dir, '.gitattributes');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  if (layout.info !== undefined) {
    mkdirSync(join(fixture.dir, '.git', 'info'), { recursive: true });
    writeFileSync(join(fixture.dir, '.git', 'info', 'attributes'), layout.info);
  }
  for (const path of paths)
    expect([path, ours(layout, path)]).toEqual([path, realAttrs(fixture, path)]);
}

describe('attributes against git check-attr', () => {
  it('states: set, unset, unspecified and value', () => {
    compare(
      {
        files: {
          '': [
            '*.a filter',
            '*.b -filter',
            '*.c filter=lfs',
            '*.d filter=lfs',
            '*.d !filter',
            '*.e merge=union working-tree-encoding=UTF-16',
            '*.f -merge',
          ].join('\n'),
        },
      },
      ['x.a', 'x.b', 'x.c', 'x.d', 'x.e', 'x.f', 'x.g'],
    );
  });

  it('later lines override earlier ones; deeper folders override shallower ones', () => {
    compare(
      {
        files: {
          '': '*.txt merge=one\n*.txt merge=two\n*.md merge=root\n',
          sub: '*.md merge=sub\n*.txt -merge\n',
          'sub/deep': '*.md !merge\n',
        },
      },
      [
        'a.txt',
        'a.md',
        'sub/a.md',
        'sub/a.txt',
        'sub/deep/a.md',
        'sub/deep/a.txt',
        'other/a.md',
      ],
    );
  });

  it('.git/info/attributes beats every .gitattributes', () => {
    compare(
      {
        files: { '': '*.txt filter=a\n', sub: '*.txt filter=b\n' },
        info: '*.txt filter=info\nsub/*.log -filter\n',
      },
      ['a.txt', 'sub/a.txt', 'sub/a.log'],
    );
  });

  it('a pattern with no slash matches at any depth, by basename', () => {
    compare({ files: { '': 'foo merge=x\n*.js merge=y\nf?o.c merge=z\n' } }, [
      'foo',
      'a/foo',
      'a/b/foo',
      'foo.txt',
      'x.js',
      'a/x.js',
      'fao.c',
      'd/fbo.c',
    ]);
  });

  it('a pattern with a slash is anchored to its .gitattributes folder', () => {
    compare(
      {
        files: {
          '': 'a/b merge=x\n/top merge=y\ndocs/*.md merge=z\n',
          sub: 'a/b merge=in-sub\n/c merge=sub-root\n',
        },
      },
      [
        'a/b',
        'x/a/b',
        'top',
        'sub/top',
        'docs/r.md',
        'docs/n/r.md',
        'sub/a/b',
        'sub/c',
        'sub/x/c',
      ],
    );
  });

  it('star does not cross a slash; double star does', () => {
    compare(
      {
        files: {
          '': [
            'src/*.js merge=one',
            '**/gen merge=two',
            'out/** filter=three',
            'a/**/b merge=four',
            'x**y merge=five',
            'p/*/q merge=six',
          ].join('\n'),
        },
      },
      [
        'src/a.js',
        'src/n/a.js',
        'gen',
        'a/gen',
        'a/b/gen',
        'out/f',
        'out/n/f',
        'out',
        'a/b',
        'a/x/b',
        'a/x/y/b',
        'xy',
        'xzzy',
        'x/y',
        'p/m/q',
        'p/m/n/q',
      ],
    );
  });

  it('classes, ranges, negated classes and escapes', () => {
    compare(
      {
        files: {
          '': [
            '[abc].t merge=one',
            '[a-c]x.u merge=two',
            '[!a-c]y.v merge=three',
            '[^a-c]z.w merge=nine',
            '\\*lit merge=four',
            '[[:digit:]]n merge=five',
            'a?c merge=six',
          ].join('\n'),
        },
      },
      [
        'a.t',
        'd.t',
        'bx.u',
        'dx.u',
        'dy.v',
        'ay.v',
        'dz.w',
        '*lit',
        'xlit',
        '5n',
        'an',
        'abc',
        'a/c',
      ],
    );
  });

  it('a pattern with a trailing slash does not match files', () => {
    compare({ files: { '': 'docs/ merge=x\nbuild/ filter=y\n' } }, [
      'docs',
      'docs/a',
      'build/x',
    ]);
  });

  it('quoted patterns, comments, blank lines and negative patterns', () => {
    compare(
      {
        files: {
          '': [
            '# a comment',
            '',
            '"a b.txt" merge=quoted',
            '"t\\303\\251.txt" merge=octal',
            '!neg merge=never',
            '  *.ind merge=indented',
            '*.tab\tmerge=tab',
          ].join('\n'),
        },
      },
      ['a b.txt', 't\u00e9.txt', 'neg', 'x.ind', 'x.tab'],
    );
  });

  it('the binary macro unsets merge, in order', () => {
    compare(
      {
        files: {
          '': [
            '*.bin binary',
            '*.m1 binary merge=x',
            '*.m2 merge=x binary',
            '*.m3 -binary',
            '*.m4 binary',
            '*.m4 !binary',
          ].join('\n'),
        },
      },
      ['a.bin', 'a.m1', 'a.m2', 'a.m3', 'a.m4'],
    );
  });

  it('a macro defined with [attr] expands', () => {
    compare(
      { files: { '': '[attr]lfs filter=lfs merge=lfs\n*.png lfs\n*.jpg -lfs\n' } },
      ['a.png', 'a.jpg', 'a.txt'],
    );
  });

  it('a macro defined in a subfolder file is ignored; the root and info ones count', () => {
    compare(
      {
        files: {
          '': '*.json filter=lfs\n[attr]sub merge=root\n',
          sub: '[attr]plain -filter\n*.json plain\n*.txt sub\n',
        },
        info: '[attr]fromInfo merge=info\n*.dat fromInfo\n',
      },
      ['sub/a.json', 'a.json', 'sub/a.txt', 'a.dat'],
    );
  });

  it('values with equals signs and CRLF lines', () => {
    compare({ files: { '': '*.a merge=a=b\r\n*.b filter=x\r\n' } }, ['x.a', 'x.b']);
  });
});

describe('refusedAttribute', () => {
  const none = {
    filter: null,
    workingTreeEncoding: null,
    merge: null,
    text: null,
    eol: null,
    crlf: null,
    ident: null,
  };
  it('refuses a set or valued filter and working-tree-encoding', () => {
    expect(refusedAttribute({ ...none, filter: 'lfs' })).toBe('filter');
    expect(refusedAttribute({ ...none, filter: true })).toBe('filter');
    expect(refusedAttribute({ ...none, workingTreeEncoding: 'UTF-16' })).toBe(
      'working-tree-encoding',
    );
  });
  it('lets unset and unspecified ones through, and says nothing about merge', () => {
    expect(refusedAttribute(none)).toBeNull();
    expect(
      refusedAttribute({ ...none, filter: false, workingTreeEncoding: false }),
    ).toBeNull();
    expect(refusedAttribute({ ...none, merge: 'union' })).toBeNull();
  });
});

describe('attributesFor details', () => {
  it('a source outside the path does not apply', () => {
    const sources = [{ dir: 'sub', rules: parseAttributes('* filter=x\n', 'sub') }];
    expect(attributesFor('other/a', sources).filter).toBeNull();
    expect(attributesFor('subway/a', sources).filter).toBeNull();
    expect(attributesFor('sub/a', sources).filter).toBe('x');
  });
});
