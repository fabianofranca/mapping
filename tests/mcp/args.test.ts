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

  it('reads --install-library with its id, folder, registry and --replace, and needs no root', () => {
    const options = parseArgs([
      '--install-library',
      'kotlin',
      'specializations',
      '--registry',
      'tools/libraries.json',
    ]);
    expect(options.installLibrary).toEqual({
      id: 'kotlin',
      folder: 'specializations',
      registry: 'tools/libraries.json',
      replace: false,
    });
    expect(options.registeredLibraries).toBeNull();
    expect(
      parseArgs(['--registry', 'r.json', '--replace', '--install-library', 'kotlin', 'f'])
        .installLibrary,
    ).toEqual({ id: 'kotlin', folder: 'f', registry: 'r.json', replace: true });
    expect(parseArgs(['--root', 'a']).installLibrary).toBeNull();
  });

  it('--install-library needs two values and --registry', () => {
    expect(() => parseArgs(['--install-library'])).toThrow(UsageError);
    expect(() => parseArgs(['--install-library', 'kotlin'])).toThrow(
      '--install-library needs <id> <folder>',
    );
    expect(() => parseArgs(['--install-library', 'kotlin', '--registry', 'r'])).toThrow(
      '--install-library needs <id> <folder>',
    );
    expect(() => parseArgs(['--install-library', 'kotlin', 'f'])).toThrow(
      '--install-library needs --registry <file>',
    );
  });

  it('--registry needs a file, and --registry and --replace only go with --install-library', () => {
    expect(() => parseArgs(['--install-library', 'kotlin', 'f', '--registry'])).toThrow(
      '--registry needs <file>',
    );
    expect(() =>
      parseArgs(['--install-library', 'kotlin', 'f', '--registry', '--replace']),
    ).toThrow('--registry needs <file>');
    expect(() => parseArgs(['--registry', 'r.json'])).toThrow(
      '--registry and --replace only go with --install-library',
    );
    expect(() => parseArgs(['--root', 'a', '--replace'])).toThrow(UsageError);
  });

  it('reads --registered-libraries with its file and needs no root', () => {
    expect(parseArgs(['--registered-libraries', 'tools/libraries.json'])).toMatchObject({
      registeredLibraries: 'tools/libraries.json',
      installLibrary: null,
      roots: [],
    });
    expect(parseArgs(['--root', 'a']).registeredLibraries).toBeNull();
    expect(() => parseArgs(['--registered-libraries'])).toThrow(
      '--registered-libraries needs <file>',
    );
    expect(() => parseArgs(['--registered-libraries', '--root', 'a'])).toThrow(
      UsageError,
    );
  });

  it('the two library modes cannot be mixed', () => {
    expect(() =>
      parseArgs([
        '--install-library',
        'kotlin',
        'f',
        '--registry',
        'r',
        '--registered-libraries',
        'r',
      ]),
    ).toThrow('cannot be used together');
  });

  it('documents the two library options in the usage text', () => {
    expect(USAGE).toContain(
      '--install-library <id> <folder> --registry <file> [--replace]',
    );
    expect(USAGE).toContain('--registered-libraries <file>');
  });

  it('refuses a repeated library option and a root beside a library mode', () => {
    const base = ['--install-library', 'kotlin', 'f', '--registry', 'r'];
    expect(() => parseArgs([...base, '--install-library', 'kotlin', 'f'])).toThrow(
      '--install-library can be given only once',
    );
    expect(() => parseArgs([...base, '--registry', 'r2'])).toThrow(
      '--registry can be given only once',
    );
    expect(() =>
      parseArgs(['--registered-libraries', 'a', '--registered-libraries', 'b']),
    ).toThrow('--registered-libraries can be given only once');
    expect(() => parseArgs([...base, '--root', 'a'])).toThrow(
      'take no --root or --scratch',
    );
    expect(() => parseArgs(['--registered-libraries', 'a', '--scratch', 's'])).toThrow(
      UsageError,
    );
  });
});
