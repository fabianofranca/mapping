import { describe, expect, it } from 'vitest';
import { USAGE, UsageError, parseArgs } from '../../mcp/args';

describe('parseArgs', () => {
  it('reads one or more roots, in both forms', () => {
    expect(parseArgs(['--root', 'a']).roots).toEqual(['a']);
    expect(parseArgs(['--root', 'a', '--root=b/c']).roots).toEqual(['a', 'b/c']);
  });

  it('--help and --version do not need a root', () => {
    expect(parseArgs(['--help'])).toMatchObject({ help: true, roots: [] });
    expect(parseArgs(['-v'])).toMatchObject({ version: true });
  });

  it('--no-http turns off the image server (default: on)', () => {
    expect(parseArgs(['--root', 'a']).http).toBe(true);
    expect(parseArgs(['--root', 'a', '--no-http']).http).toBe(false);
  });

  it('requires at least one root and refuses unknown arguments', () => {
    expect(() => parseArgs([])).toThrow(UsageError);
    expect(() => parseArgs(['--foo'])).toThrow('unknown argument');
  });

  it('refuses --root without a value', () => {
    expect(() => parseArgs(['--root'])).toThrow(UsageError);
    expect(() => parseArgs(['--root', '--root', 'a'])).toThrow(UsageError);
    expect(() => parseArgs(['--root='])).toThrow(UsageError);
  });

  it('reads --scratch (optional, repeatable, both forms)', () => {
    expect(parseArgs(['--root', 'a']).scratch).toEqual([]);
    expect(parseArgs(['--root', 'a', '--scratch', 's']).scratch).toEqual(['s']);
    expect(parseArgs(['--root', 'a', '--scratch=s', '--scratch', 't/u']).scratch).toEqual(
      ['s', 't/u'],
    );
  });

  it('--scratch alone is not a root', () => {
    expect(() => parseArgs(['--scratch', 's'])).toThrow(UsageError);
  });

  it('refuses --scratch without a folder', () => {
    expect(() => parseArgs(['--root', 'a', '--scratch'])).toThrow(UsageError);
    expect(() => parseArgs(['--root', 'a', '--scratch', '--root', 'b'])).toThrow(
      '--scratch needs a folder',
    );
    expect(() => parseArgs(['--root', 'a', '--scratch='])).toThrow(UsageError);
  });

  it('reads --merge-driver with its four values and needs no root', () => {
    const options = parseArgs(['--merge-driver', '.m1', '.m2', '.m3', 'a/mapping.json']);
    expect(options.mergeDriver).toEqual({
      base: '.m1',
      ours: '.m2',
      theirs: '.m3',
      path: 'a/mapping.json',
    });
    expect(parseArgs(['--root', 'a']).mergeDriver).toBeNull();
  });

  it('--merge-driver with a wrong count is a usage error', () => {
    expect(() => parseArgs(['--merge-driver'])).toThrow(UsageError);
    expect(() => parseArgs(['--merge-driver', 'a', 'b', 'c'])).toThrow(
      '--merge-driver needs <base> <ours> <theirs> <path>',
    );
    expect(() => parseArgs(['--merge-driver', 'a', 'b', '--no-http', 'd'])).toThrow(
      UsageError,
    );
    expect(() => parseArgs(['--merge-driver', 'a', 'b', 'c', 'd', 'e'])).toThrow(
      UsageError,
    );
  });

  it('documents --merge-driver in the usage text', () => {
    expect(USAGE).toContain('--merge-driver <base> <ours> <theirs> <path>');
  });
});
