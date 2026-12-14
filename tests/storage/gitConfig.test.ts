// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  parseGitConfig,
  readConfigSettings,
  hasBranchSection,
} from '../../src/storage/git/config';

const dir = mkdtempSync(join(tmpdir(), 'mapping-gitcfg-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** What real git prints for `--get <name>` (null: not found or invalid) and `--type=bool`. */
function realGit(
  text: string,
  name: string,
): { value: string | null; bool: boolean | null } {
  const file = join(dir, 'config');
  writeFileSync(file, text);
  const run = (...extra: string[]): string | null => {
    try {
      return execFileSync('git', ['config', '--file', file, ...extra, '--get', name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).replace(/\n$/, '');
    } catch {
      return null;
    }
  };
  const bool = run('--type=bool');
  return { value: run(), bool: bool === null ? null : bool === 'true' };
}

describe('parseGitConfig against real git', () => {
  const table: Array<{ label: string; text: string; name: string }> = [
    { label: 'plain', text: '[user]\n\tname = Ana Souza\n', name: 'user.name' },
    { label: 'last value wins', text: '[user]\nname = A\nname = B\n', name: 'user.name' },
    { label: 'case-insensitive keys', text: '[USER]\nNaMe = Ana\n', name: 'user.name' },
    {
      label: 'quoted value',
      text: '[user]\nname = " lead and trail "\n',
      name: 'user.name',
    },
    { label: 'escapes', text: '[a]\nk = "x\\ty\\n\\\\z\\"w"\n', name: 'a.k' },
    { label: 'inline comment #', text: '[a]\nk = v # note\n', name: 'a.k' },
    { label: 'inline comment ;', text: '[a]\nk = v ; note\n', name: 'a.k' },
    { label: 'comment inside quotes', text: '[a]\nk = "v # not"\n', name: 'a.k' },
    { label: 'trailing spaces trimmed', text: '[a]\nk = v   \n', name: 'a.k' },
    { label: 'inner spaces kept', text: '[a]\nk = a   b\n', name: 'a.k' },
    { label: 'mixed quoting', text: '[a]\nk = ab"  c "d\n', name: 'a.k' },
    { label: 'continuation', text: '[a]\nk = one \\\ntwo\n', name: 'a.k' },
    { label: 'CRLF', text: '[a]\r\nk = v\r\n', name: 'a.k' },
    { label: 'empty value', text: '[a]\nk =\n', name: 'a.k' },
    {
      label: 'subsection',
      text: '[remote "origin"]\nurl = u\n',
      name: 'remote.origin.url',
    },
    {
      label: 'subsection escapes',
      text: '[s "a\\\\b\\"c"]\nk = v\n',
      name: 's.a\\b"c.k',
    },
    { label: 'subsection case', text: '[s "Ab"]\nk = v\n', name: 's.Ab.k' },
    { label: 'subsection case differs', text: '[s "Ab"]\nk = v\n', name: 's.ab.k' },
    { label: 'deprecated dotted', text: '[s.Ab]\nk = v\n', name: 's.ab.k' },
    { label: 'same line as header', text: '[core] bare = true\n', name: 'core.bare' },
    { label: 'bool true word', text: '[a]\nk = Yes\n', name: 'a.k' },
    { label: 'bool on', text: '[a]\nk = ON\n', name: 'a.k' },
    { label: 'bool 1', text: '[a]\nk = 1\n', name: 'a.k' },
    { label: 'bool 2', text: '[a]\nk = 2\n', name: 'a.k' },
    { label: 'bool false', text: '[a]\nk = no\n', name: 'a.k' },
    { label: 'bool off', text: '[a]\nk = Off\n', name: 'a.k' },
    { label: 'bool 0', text: '[a]\nk = 0\n', name: 'a.k' },
    { label: 'bool empty', text: '[a]\nk =\n', name: 'a.k' },
    { label: 'bool no equals', text: '[a]\nk\n', name: 'a.k' },
    { label: 'bool garbage', text: '[a]\nk = maybe\n', name: 'a.k' },
    { label: 'include ignored', text: '[include]\npath = x\n[a]\nk = v\n', name: 'a.k' },
    { label: 'comment lines', text: '# c\n; c\n[a]\n# c\nk = v\n', name: 'a.k' },
    { label: 'missing key', text: '[a]\nk = v\n', name: 'a.other' },
  ];

  for (const { label, text, name } of table) {
    it(`${label}`, () => {
      const real = realGit(text, name);
      const parts = name.split('.');
      const key = parts[parts.length - 1] ?? '';
      const section = parts[0] ?? '';
      const sub = parts.length > 2 ? parts.slice(1, -1).join('.') : null;
      const config = parseGitConfig(text);
      const got = config.get(section, sub, key);
      // `get` gives the text (`null` for a key with no `=`), `undefined` when absent.
      if (real.value === null && real.bool === null) {
        // git printed nothing: absent, or a key with no `=`.
        expect(got === undefined || got === null).toBe(true);
      } else {
        expect(got ?? '').toBe(real.value);
      }
      expect(config.getBool(section, sub, key)).toBe(real.bool);
    });
  }
});

describe('parseGitConfig details', () => {
  it('a key with no value is present and true', () => {
    const config = parseGitConfig('[a]\nk\n');
    expect(config.has('a', null, 'k')).toBe(true);
    expect(config.get('a', null, 'k')).toBeNull();
    expect(config.getBool('a', null, 'k')).toBe(true);
    expect(config.has('a', null, 'zz')).toBe(false);
  });

  it('subsections are case-sensitive, sections and keys are not', () => {
    const config = parseGitConfig('[Remote "Origin"]\nURL = u\n');
    expect(config.get('remote', 'Origin', 'url')).toBe('u');
    expect(config.get('REMOTE', 'Origin', 'Url')).toBe('u');
    expect(config.get('remote', 'origin', 'url')).toBeUndefined();
  });

  it('a broken line is skipped, the rest still reads', () => {
    const config = parseGitConfig('[a]\n= nothing\nk = v\n[b\nz = 1\n');
    expect(config.get('a', null, 'k')).toBe('v');
  });

  it('getAll gives every value in order', () => {
    const config = parseGitConfig('[a]\nk = 1\nk = 2\n');
    expect(config.getAll('a', null, 'k')).toEqual(['1', '2']);
  });
});

describe('readConfigSettings', () => {
  it('defaults', () => {
    expect(readConfigSettings('')).toEqual({
      userName: null,
      userEmail: null,
      gpgSign: false,
      fileMode: true,
      autocrlf: 'false',
      safecrlf: 'warn',
      sparseCheckout: false,
      bare: false,
      logAllRefUpdates: null,
      refStorage: 'files',
      mappingMergeDriver: null,
    });
  });

  it('reads the keys', () => {
    const text = [
      '[core]',
      '\tfilemode = false',
      '\tbare = false',
      '\tsparseCheckout = true',
      '\tlogAllRefUpdates = always',
      '[user]',
      '\tname = Ana',
      '\temail = ana@example.com',
      '[commit]',
      '\tgpgsign = yes',
      '[extensions]',
      '\trefStorage = reftable',
      '[merge "mapping"]',
      '\tdriver = mapping-merge %O %A %B',
    ].join('\n');
    expect(readConfigSettings(text)).toEqual({
      userName: 'Ana',
      userEmail: 'ana@example.com',
      gpgSign: true,
      fileMode: false,
      autocrlf: 'false',
      safecrlf: 'warn',
      sparseCheckout: true,
      bare: false,
      logAllRefUpdates: 'always',
      refStorage: 'reftable',
      mappingMergeDriver: 'mapping-merge %O %A %B',
    });
  });

  it('autocrlf is true, input or false; safecrlf is true, warn (the default) or false', () => {
    const read = (text: string) => readConfigSettings(text);
    expect(read('[core]\n\tautocrlf = true').autocrlf).toBe('true');
    expect(read('[core]\n\tautocrlf = INPUT').autocrlf).toBe('input');
    expect(read('[core]\n\tautocrlf = no').autocrlf).toBe('false');
    expect(read('[core]\n\tsafecrlf = true').safecrlf).toBe('true');
    expect(read('[core]\n\tsafecrlf = warn').safecrlf).toBe('warn');
    expect(read('[core]\n\tsafecrlf = false').safecrlf).toBe('false');
    expect(read('').safecrlf).toBe('warn');
  });

  it('logAllRefUpdates is a boolean or always', () => {
    expect(readConfigSettings('[core]\nlogAllRefUpdates = true\n').logAllRefUpdates).toBe(
      true,
    );
    expect(
      readConfigSettings('[core]\nlogAllRefUpdates = false\n').logAllRefUpdates,
    ).toBe(false);
    expect(
      readConfigSettings('[core]\nlogAllRefUpdates = junk\n').logAllRefUpdates,
    ).toBeNull();
  });

  it('agrees with a real `git init` config', () => {
    const repo = mkdtempSync(join(dir, 'repo-'));
    execFileSync('git', ['init', '-q', '-b', 'main', repo]);
    execFileSync('git', ['-C', repo, 'config', 'user.name', 'Ana']);
    execFileSync('git', ['-C', repo, 'config', 'core.filemode', 'false']);
    const text = execFileSync('cat', [join(repo, '.git', 'config')], {
      encoding: 'utf8',
    });
    const settings = readConfigSettings(text);
    expect(settings.userName).toBe('Ana');
    expect(settings.fileMode).toBe(false);
    expect(settings.bare).toBe(false);
  });
});

describe('hasBranchSection (E1, decisions 24 and 25)', () => {
  const BASE =
    '[core]\n\tfilemode = true\n[remote "origin"]\n\turl = x\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n';

  it('finds a section with keys, and an empty one', () => {
    expect(hasBranchSection(`${BASE}[branch "x"]\n\tremote = origin\n`, 'x')).toBe(true);
    expect(hasBranchSection(`${BASE}[branch "x"]\n`, 'x')).toBe(true);
    expect(hasBranchSection(BASE, 'x')).toBe(false);
    expect(hasBranchSection('', 'x')).toBe(false);
  });

  it('finds a section whose word git reads in another case', () => {
    expect(hasBranchSection('[Branch "x"]\n\tremote = a\n', 'x')).toBe(true);
  });

  it('keeps names apart: another case, another remote subsection, a lookalike', () => {
    const text =
      '[branch "X"]\n\tremote = a\n[remote "x"]\n\turl = u\n[branch "axb+c"]\n\tremote = b\n';
    expect(hasBranchSection(text, 'x')).toBe(false);
    expect(hasBranchSection(text, 'X')).toBe(true);
    expect(hasBranchSection(text, 'a.b+c')).toBe(false);
    expect(hasBranchSection(text, 'axb+c')).toBe(true);
  });

  it('handles names with regex characters and a value continued over a line', () => {
    const text =
      '[branch "a.b+c"]\n\tdescription = one \\\n[not a header]\n[core]\n\ta = 1\n';
    expect(hasBranchSection(text, 'a.b+c')).toBe(true);
    expect(hasBranchSection('[core]\n\ta = 1\n', 'a.b+c')).toBe(false);
  });

  it('agrees with what real git reads', () => {
    const text = `${BASE}[branch "feature/x"]\n\tremote = origin\n`;
    expect(hasBranchSection(text, 'feature/x')).toBe(true);
    expect(realGit(text, 'branch.feature/x.remote').value).toBe('origin');
  });
});
