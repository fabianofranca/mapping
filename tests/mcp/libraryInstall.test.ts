import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  chmodSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UsageError, type InstallLibraryArgs } from '../../mcp/args';
import {
  MAX_CHANGED,
  installLibrary,
  installableIds,
  readRegistry,
  registeredLibraries,
} from '../../mcp/libraryInstall';
import { BUILD_VERSION } from '../../mcp/version';

const failures = vi.hoisted(() => ({ registryRename: false }));
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    // Lets a test make the last step (the registry put in place) fail.
    renameSync: (from: string, to: string) => {
      if (failures.registryRename && String(to).endsWith('libraries.json')) {
        throw new Error('registry rename failed');
      }
      return actual.renameSync(from, to);
    },
  };
});

// Stage #2861, RL3: the installer in the server (decisions 14 to 17). Each test installs into its own temporary
// workspace; the last group runs the built `dist-mcp/mapping-mcp.js`.

const ROOT = resolve('.');
const NOW = new Date(Date.UTC(2026, 11, 4, 9, 8, 7));
const STAMP = '20261204-090807';

let workspace = '';
const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** Every file under `dir` (`path` → bytes), for byte-for-byte comparisons. */
function snapshot(dir: string, relative = ''): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const entry of readdirSync(join(dir, relative), { withFileTypes: true })) {
    const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      for (const [p, b] of snapshot(dir, path)) files.set(p, b);
    } else {
      files.set(path, readFileSync(join(dir, path)));
    }
  }
  return files;
}

function expectSameFiles(
  actual: Map<string, Buffer>,
  expected: Map<string, Buffer>,
): void {
  expect([...actual.keys()].sort()).toEqual([...expected.keys()].sort());
  for (const [path, bytes] of expected) {
    expect(actual.get(path)?.equals(bytes), path).toBe(true);
  }
}

const folder = (): string => join(workspace, 'specializations');
const registryFile = (): string => join(workspace, 'tools', 'libraries.json');

function args(overrides: Partial<InstallLibraryArgs> = {}): InstallLibraryArgs {
  return {
    id: 'kotlin',
    folder: folder(),
    registry: registryFile(),
    replace: false,
    ...overrides,
  };
}

const install = (overrides: Partial<InstallLibraryArgs> = {}) =>
  installLibrary(args(overrides), { cwd: workspace, now: () => NOW });

/** Rewrites the registry entry of `id` (the registry stays valid JSON in its two-space form). */
function editEntry(id: string, change: (entry: Record<string, unknown>) => void): void {
  const doc = JSON.parse(readFileSync(registryFile(), 'utf8')) as {
    libraries: Record<string, Record<string, unknown>>;
  };
  change(doc.libraries[id]!);
  writeFileSync(registryFile(), `${JSON.stringify(doc, null, 2)}\n`);
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'library-install-'));
});
afterEach(() => {
  failures.registryRename = false;
  rmSync(workspace, { recursive: true, force: true });
});

describe('installed (decisions 14 and 15)', () => {
  it('copies the library byte for byte and records it in the registry', () => {
    const result = install();
    expect(result).toEqual({
      id: 'kotlin',
      outcome: 'installed',
      version: expect.any(Number),
    });
    expectSameFiles(
      snapshot(join(folder(), 'kotlin')),
      snapshot(join(ROOT, 'libraries/kotlin')),
    );
    const registry = readRegistry(registryFile());
    const entry = registry.libraries.kotlin!;
    expect(entry.version).toBe(result.version);
    expect(entry.folder).toBe(join(folder(), 'kotlin').replace(/\\/g, '/'));
    expect(entry.server).toBe(BUILD_VERSION);
    const expected = Object.fromEntries(
      [...snapshot(join(ROOT, 'libraries/kotlin'))].map(([p, b]) => [p, sha256(b)]),
    );
    expect(entry.files).toEqual(expected);
  });

  it('writes the registry in two-space JSON with sorted keys, through a temporary file', () => {
    install();
    const text = readFileSync(registryFile(), 'utf8');
    expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    const doc = JSON.parse(text) as {
      format: string;
      formatVersion: number;
      libraries: object;
    };
    expect(doc.format).toBe('mapping-libraries');
    expect(doc.formatVersion).toBe(1);
    const files = Object.keys(
      (doc.libraries as Record<string, { files: object }>).kotlin!.files,
    );
    expect(files).toEqual([...files].sort());
    expect(readdirSync(join(workspace, 'tools'))).toEqual(['libraries.json']);
    expect(readdirSync(folder())).toEqual(['kotlin']);
  });

  it('keeps the other libraries of the registry and replaces a stale entry of an absent folder', () => {
    install();
    install({ id: 'material3-compose' });
    expect(registeredLibraries(registryFile())).toEqual(['kotlin', 'material3-compose']);
    rmSync(join(folder(), 'kotlin'), { recursive: true });
    editEntry('kotlin', (entry) => {
      entry.version = 999;
    });
    expect(install().outcome).toBe('installed');
    expect(readRegistry(registryFile()).libraries.kotlin!.version).not.toBe(999);
  });

  it('refuses an id that is not installable, listing the installable ones, and writes nothing', () => {
    for (const id of ['analytics', 'notes', 'nope']) {
      expect(() => install({ id })).toThrow(UsageError);
      expect(() => install({ id })).toThrow(
        `not installable: ${id} (installable: ${installableIds().join(', ')})`,
      );
    }
    expect(installableIds()).toEqual(['kotlin', 'material3-compose']);
    expect(existsSync(registryFile())).toBe(false);
    expect(existsSync(folder())).toBe(false);
  });
});

describe('no-change, updated and kept-newer (decision 16)', () => {
  it('no-change leaves the registry and the files untouched, byte for byte', () => {
    install();
    const before = snapshot(workspace);
    const registryTime = statSync(registryFile()).mtimeMs;
    const result = install();
    expect(result).toMatchObject({ outcome: 'no-change', from: result.version });
    expectSameFiles(snapshot(workspace), before);
    expect(statSync(registryFile()).mtimeMs).toBe(registryTime);
  });

  it('ignores .DS_Store and Thumbs.db that the person has in the folder', () => {
    install();
    writeFileSync(join(folder(), 'kotlin', '.DS_Store'), 'x');
    writeFileSync(join(folder(), 'kotlin', 'components', 'Thumbs.db'), 'x');
    expect(install().outcome).toBe('no-change');
  });

  it('updated: from an older registered version the folder is replaced whole, and a file that left the package is gone', () => {
    const first = install();
    const kotlin = join(folder(), 'kotlin');
    // The folder as an older release left it: another file set, registered with a lower version.
    writeFileSync(join(kotlin, 'removed-in-this-release.json'), '{}');
    writeFileSync(join(kotlin, 'kotlin.spec.json'), '{"old":true}');
    const old = snapshot(kotlin);
    editEntry('kotlin', (entry) => {
      entry.version = first.version - 1;
      entry.files = Object.fromEntries([...old].map(([p, b]) => [p, sha256(b)]));
    });
    const result = install();
    expect(result).toEqual({
      id: 'kotlin',
      outcome: 'updated',
      version: first.version,
      from: first.version - 1,
    });
    expectSameFiles(snapshot(kotlin), snapshot(join(ROOT, 'libraries/kotlin')));
    expect(existsSync(join(kotlin, 'removed-in-this-release.json'))).toBe(false);
    expect(readRegistry(registryFile()).libraries.kotlin!.version).toBe(first.version);
    expect(readdirSync(folder())).toEqual(['kotlin']);
  });

  it('updated: the same version with other files in the registered set also updates', () => {
    const first = install();
    const kotlin = join(folder(), 'kotlin');
    writeFileSync(join(kotlin, 'kotlin.spec.json'), '{"old":true}');
    editEntry('kotlin', (entry) => {
      (entry.files as Record<string, string>)['kotlin.spec.json'] = sha256(
        Buffer.from('{"old":true}'),
      );
    });
    expect(install()).toMatchObject({ outcome: 'updated', from: first.version });
    expectSameFiles(snapshot(kotlin), snapshot(join(ROOT, 'libraries/kotlin')));
  });

  it('kept-newer: a registered version above the server is never downgraded, and nothing is written', () => {
    const first = install();
    editEntry('kotlin', (entry) => {
      entry.version = first.version + 1;
    });
    const before = snapshot(workspace);
    const result = install();
    expect(result).toEqual({
      id: 'kotlin',
      outcome: 'kept-newer',
      version: first.version,
      from: first.version + 1,
    });
    expectSameFiles(snapshot(workspace), before);
  });
});

describe('kept-modified and replaced (decision 16)', () => {
  it('a changed file keeps the folder and lists it', () => {
    install();
    const file = join(folder(), 'kotlin', 'kotlin.spec.json');
    writeFileSync(file, `${readFileSync(file, 'utf8')} `);
    const before = snapshot(workspace);
    expect(install()).toMatchObject({
      outcome: 'kept-modified',
      changed: ['kotlin.spec.json'],
    });
    expectSameFiles(snapshot(workspace), before);
  });

  it('an added file keeps the folder and lists it', () => {
    install();
    writeFileSync(join(folder(), 'kotlin', 'mine.json'), '{}');
    const before = snapshot(workspace);
    expect(install()).toMatchObject({ outcome: 'kept-modified', changed: ['mine.json'] });
    expectSameFiles(snapshot(workspace), before);
  });

  it('a missing file keeps the folder and lists it', () => {
    install();
    const registered = Object.keys(readRegistry(registryFile()).libraries.kotlin!.files);
    const gone = registered.find((path) => path.includes('/'))!;
    rmSync(join(folder(), 'kotlin', gone));
    const before = snapshot(workspace);
    expect(install()).toMatchObject({ outcome: 'kept-modified', changed: [gone] });
    expectSameFiles(snapshot(workspace), before);
  });

  it('a folder with no registry entry keeps the folder and lists what differs from the library', () => {
    mkdirSync(join(folder(), 'kotlin'), { recursive: true });
    writeFileSync(join(folder(), 'kotlin', 'kotlin.spec.json'), '{"mine":true}');
    const before = snapshot(workspace);
    const result = install();
    expect(result.outcome).toBe('kept-modified');
    expect(result.from).toBeUndefined();
    expect(result.changed).toContain('kotlin.spec.json');
    expect(result.changed!.length).toBeLessThanOrEqual(MAX_CHANGED);
    expectSameFiles(snapshot(workspace), before);
    expect(existsSync(registryFile())).toBe(false);
  });

  it('a copy identical to the library but never registered is kept, with an empty list', () => {
    install();
    rmSync(registryFile());
    const before = snapshot(workspace);
    expect(install()).toMatchObject({ outcome: 'kept-modified', changed: [] });
    expectSameFiles(snapshot(workspace), before);
    expect(existsSync(registryFile())).toBe(false);
  });

  it('an unregistered copy that only lacks files lists the missing ones', () => {
    install();
    rmSync(registryFile());
    rmSync(join(folder(), 'kotlin', 'kotlin.spec.json'));
    expect(install()).toMatchObject({
      outcome: 'kept-modified',
      changed: ['kotlin.spec.json'],
    });
  });

  it('lists at most 20 changed paths', () => {
    install();
    for (let n = 0; n < 25; n++)
      writeFileSync(join(folder(), 'kotlin', `extra-${n}.json`), '{}');
    const result = install();
    expect(result.outcome).toBe('kept-modified');
    expect(result.changed).toHaveLength(MAX_CHANGED);
  });

  it('--replace moves the old folder to .mapping-backup/<id>-<stamp>/ and installs the library', () => {
    install();
    const kotlin = join(folder(), 'kotlin');
    writeFileSync(join(kotlin, 'mine.json'), '{"mine":true}');
    const old = snapshot(kotlin);
    const result = install({ replace: true });
    expect(result).toMatchObject({
      outcome: 'replaced',
      backup: `.mapping-backup/kotlin-${STAMP}`,
    });
    expectSameFiles(snapshot(join(workspace, result.backup!)), old);
    expectSameFiles(snapshot(kotlin), snapshot(join(ROOT, 'libraries/kotlin')));
    expect(install().outcome).toBe('no-change');
  });

  it('--replace uses -2, -3… when the backup name is taken', () => {
    install();
    writeFileSync(join(folder(), 'kotlin', 'mine.json'), '1');
    expect(install({ replace: true }).backup).toBe(`.mapping-backup/kotlin-${STAMP}`);
    writeFileSync(join(folder(), 'kotlin', 'mine.json'), '2');
    expect(install({ replace: true }).backup).toBe(`.mapping-backup/kotlin-${STAMP}-2`);
    writeFileSync(join(folder(), 'kotlin', 'mine.json'), '3');
    expect(install({ replace: true }).backup).toBe(`.mapping-backup/kotlin-${STAMP}-3`);
    expect(
      readFileSync(
        join(workspace, `.mapping-backup/kotlin-${STAMP}-2/mine.json`),
        'utf8',
      ),
    ).toBe('2');
  });

  it('--replace on a folder with no registry entry also keeps the old copy', () => {
    mkdirSync(join(folder(), 'kotlin'), { recursive: true });
    writeFileSync(join(folder(), 'kotlin', 'mine.json'), 'mine');
    const result = install({ replace: true });
    expect(result.outcome).toBe('replaced');
    expect(readFileSync(join(workspace, result.backup!, 'mine.json'), 'utf8')).toBe(
      'mine',
    );
    expect(existsSync(join(folder(), 'kotlin', 'mine.json'))).toBe(false);
  });

  it('--replace lets a newer registered copy go back to the server version, with a backup', () => {
    const first = install();
    editEntry('kotlin', (entry) => {
      entry.version = first.version + 1;
    });
    expect(install({ replace: true })).toMatchObject({
      outcome: 'replaced',
      from: first.version + 1,
    });
    expect(readRegistry(registryFile()).libraries.kotlin!.version).toBe(first.version);
  });

  it('--replace on an intact current copy changes nothing', () => {
    install();
    const before = snapshot(workspace);
    expect(install({ replace: true }).outcome).toBe('no-change');
    expectSameFiles(snapshot(workspace), before);
  });
});

describe('interrupted and failed runs (acceptance)', () => {
  it('removes the folders an interrupted run left', () => {
    install();
    mkdirSync(join(folder(), '.kotlin.installing-4242', 'half'), { recursive: true });
    writeFileSync(join(folder(), '.kotlin.installing-4242', 'half', 'x.json'), '{');
    mkdirSync(join(folder(), '.kotlin.old-4242'));
    mkdirSync(join(folder(), '.material3-compose.installing-1'));
    expect(install().outcome).toBe('no-change');
    expect(readdirSync(folder()).sort()).toEqual([
      '.material3-compose.installing-1',
      'kotlin',
    ]);
  });

  it('puts back a copy set aside by a run that was killed before the rename', () => {
    install();
    const kotlin = join(folder(), 'kotlin');
    writeFileSync(join(kotlin, 'mine.json'), 'my edit');
    const edited = snapshot(kotlin);
    // `updated` sets the old folder aside as `.kotlin.old-<pid>` and a kill stops before the staging rename.
    renameSync(kotlin, join(folder(), '.kotlin.old-4242'));
    expect(install().outcome).toBe('kept-modified');
    expectSameFiles(snapshot(kotlin), edited);
    expect(readdirSync(folder())).toEqual(['kotlin']);
  });

  it('a registry that cannot be put in place puts the old folder back (update) or removes the new one (install)', () => {
    failures.registryRename = true;
    expect(() => install()).toThrow('registry rename failed');
    expect(existsSync(join(folder(), 'kotlin'))).toBe(false);
    expect(readdirSync(folder())).toEqual([]);
    failures.registryRename = false;
    const first = install();
    const kotlin = join(folder(), 'kotlin');
    writeFileSync(join(kotlin, 'removed-in-this-release.json'), '{}');
    const old = snapshot(kotlin);
    editEntry('kotlin', (entry) => {
      entry.version = first.version - 1;
      entry.files = Object.fromEntries([...old].map(([p, b]) => [p, sha256(b)]));
    });
    const registryBefore = readFileSync(registryFile());
    failures.registryRename = true;
    expect(() => install()).toThrow('registry rename failed');
    expectSameFiles(snapshot(kotlin), old);
    expect(readdirSync(folder())).toEqual(['kotlin']);
    expect(readFileSync(registryFile()).equals(registryBefore)).toBe(true);
    expect(readdirSync(join(workspace, 'tools'))).toEqual(['libraries.json']);
  });

  it('a failure before the swap exits with an error and leaves the old folder and no half-written one', () => {
    const first = install();
    const kotlin = join(folder(), 'kotlin');
    writeFileSync(join(kotlin, 'removed-in-this-release.json'), '{}');
    const old = snapshot(kotlin);
    editEntry('kotlin', (entry) => {
      entry.version = first.version - 1;
      entry.files = Object.fromEntries([...old].map(([p, b]) => [p, sha256(b)]));
    });
    const registryBefore = readFileSync(registryFile());
    // The registry is staged before the folder moves: a temporary registry file that cannot be written (here a
    // folder holds its name) stops the run with the old folder intact.
    mkdirSync(`${registryFile()}.tmp-${process.pid}`);
    expect(() => install()).toThrow();
    expectSameFiles(snapshot(kotlin), old);
    expect(readdirSync(folder())).toEqual(['kotlin']);
    expect(readFileSync(registryFile()).equals(registryBefore)).toBe(true);
  });

  it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
    'an unwritable folder fails and leaves the old folder intact',
    () => {
      const first = install();
      const kotlin = join(folder(), 'kotlin');
      writeFileSync(join(kotlin, 'removed-in-this-release.json'), '{}');
      const old = snapshot(kotlin);
      editEntry('kotlin', (entry) => {
        entry.version = first.version - 1;
        entry.files = Object.fromEntries([...old].map(([p, b]) => [p, sha256(b)]));
      });
      chmodSync(folder(), 0o555);
      try {
        expect(() => install()).toThrow();
      } finally {
        chmodSync(folder(), 0o755);
      }
      expectSameFiles(snapshot(kotlin), old);
      expect(readdirSync(folder())).toEqual(['kotlin']);
    },
  );
});

describe('--registered-libraries (decision 17)', () => {
  it('lists the registered ids, sorted; no file gives none', () => {
    expect(registeredLibraries(registryFile())).toEqual([]);
    install({ id: 'material3-compose' });
    install();
    expect(registeredLibraries(registryFile())).toEqual(['kotlin', 'material3-compose']);
  });

  it('an invalid registry is an error that names the file', () => {
    mkdirSync(join(workspace, 'tools'), { recursive: true });
    writeFileSync(registryFile(), '{not json');
    expect(() => registeredLibraries(registryFile())).toThrow(
      /invalid registry .*libraries\.json/,
    );
    writeFileSync(registryFile(), JSON.stringify({ format: 'other', formatVersion: 1 }));
    expect(() => registeredLibraries(registryFile())).toThrow(/mapping-libraries/);
    writeFileSync(
      registryFile(),
      JSON.stringify({
        format: 'mapping-libraries',
        formatVersion: 1,
        libraries: {
          kotlin: { version: 1, folder: 'f', server: 's', files: { a: 'nothash' } },
        },
      }),
    );
    expect(() => registeredLibraries(registryFile())).toThrow(
      /entry "kotlin" is not valid/,
    );
    expect(() => install()).toThrow(/invalid registry/);
  });
});

describe('the built server (acceptance)', () => {
  const bundle = resolve('dist-mcp/mapping-mcp.js');
  const run = (...argv: string[]) =>
    spawnSync(process.execPath, [bundle, ...argv], {
      cwd: workspace,
      encoding: 'utf8',
      timeout: 60_000,
    });

  it('--install-library material3-compose installs the repository folder byte for byte, fonts included', () => {
    const done = run(
      '--install-library',
      'material3-compose',
      'specializations',
      '--registry',
      'tools/libraries.json',
    );
    expect(done.status, done.stderr).toBe(0);
    const line = JSON.parse(done.stdout) as {
      id: string;
      outcome: string;
      version: number;
    };
    expect(line).toMatchObject({ id: 'material3-compose', outcome: 'installed' });
    expect(done.stdout.trim().split('\n')).toHaveLength(1);
    const expected = snapshot(join(ROOT, 'libraries/material3-compose'));
    expect([...expected.keys()].some((path) => path.endsWith('.woff2'))).toBe(true);
    expectSameFiles(
      snapshot(join(workspace, 'specializations/material3-compose')),
      expected,
    );
    expect(
      readRegistry(join(workspace, 'tools/libraries.json')).libraries[
        'material3-compose'
      ],
    ).toMatchObject({ version: line.version, server: expect.any(String) });
    const again = run(
      '--install-library',
      'material3-compose',
      'specializations',
      '--registry',
      'tools/libraries.json',
    );
    expect(JSON.parse(again.stdout)).toMatchObject({ outcome: 'no-change' });
    const listed = run('--registered-libraries', 'tools/libraries.json');
    expect(listed.status).toBe(0);
    expect(listed.stdout).toBe('material3-compose\n');
  });

  it('exits 2 for an id that is not installable and 1 for an invalid registry, and starts no server', () => {
    const refused = run(
      '--install-library',
      'analytics',
      'specializations',
      '--registry',
      'tools/libraries.json',
    );
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain(
      'not installable: analytics (installable: kotlin, material3-compose)',
    );
    writeFileSync(join(workspace, 'bad.json'), '{not json');
    const invalid = run('--registered-libraries', 'bad.json');
    expect(invalid.status).toBe(1);
    expect(invalid.stderr).toContain('invalid registry');
    const none = run('--registered-libraries', 'missing.json');
    expect(none.status).toBe(0);
    expect(none.stdout).toBe('');
  });
});
