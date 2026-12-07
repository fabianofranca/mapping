// @vitest-environment node
// Generator of the library-update project of steps R75.8 to R75.10 (stage #3883, LU3).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = 'scripts/testing/library-update-project.mjs';
const FIXTURE = 'tests/fixtures/materialized-size';

const readText = (path: string): string => readFileSync(path, 'utf8');
const readSpec = (dir: string) =>
  JSON.parse(readText(join(dir, 'materialized-size.spec.json'))) as { version: number };

/** The files of a library folder that differ from the fixture, by relative path. */
function changedFiles(dir: string): string[] {
  const changed: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(FIXTURE, rel), { withFileTypes: true })) {
      const path = join(rel, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (readText(join(dir, path)) !== readText(join(FIXTURE, path)))
        changed.push(path);
    }
  };
  walk('');
  return changed.sort();
}

describe('scripts/testing/library-update-project.mjs', () => {
  it('writes biblio, ms-v2 and ms-v3 and refuses an existing biblio', () => {
    const root = mkdtempSync(join(tmpdir(), 'library-update-project-test-'));
    try {
      const out = execFileSync('node', [SCRIPT, '--containers', '1', '--root', root], {
        encoding: 'utf8',
      })
        .trim()
        .split('\n');
      expect(out).toEqual([
        join(root, 'biblio'),
        join(root, 'ms-v2'),
        join(root, 'ms-v3'),
      ]);

      const project = JSON.parse(readText(join(root, 'biblio', 'mapping.json'))) as {
        markings: unknown[];
        containers: unknown[];
        specializations: { id: string; version: number }[];
      };
      expect(project.markings).toHaveLength(200);
      expect(project.containers).toHaveLength(1);
      expect(project.specializations).toEqual([
        expect.objectContaining({ id: 'materialized-size', version: 1 }),
      ]);
      expect(existsSync(join(root, 'biblio', 'specs', 'materialized-size'))).toBe(true);
      expect(readdirSync(join(root, 'biblio')).sort()).toEqual(['mapping.json', 'specs']);

      expect(readSpec(join(root, 'ms-v2')).version).toBe(2);
      expect(changedFiles(join(root, 'ms-v2'))).toEqual([
        'components/sized.json',
        'materialized-size.spec.json',
      ]);
      expect(readSpec(join(root, 'ms-v3')).version).toBe(3);
      expect(changedFiles(join(root, 'ms-v3'))).toEqual([
        'components/label.json',
        'materialized-size.spec.json',
      ]);
      const label = readText(join(root, 'ms-v3', 'components', 'label.json'));
      expect(label).toContain('"size": 16');
      expect(label).toContain('"lineHeight": 24');

      expect(() =>
        execFileSync('node', [SCRIPT, '--containers', '1', '--root', root], {
          stdio: 'pipe',
        }),
      ).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);

  it('refuses a count outside 1 to 50', () => {
    for (const n of ['0', '51', 'x']) {
      expect(() =>
        execFileSync('node', [SCRIPT, '--containers', n, '--root', '/tmp/x'], {
          stdio: 'pipe',
        }),
      ).toThrow();
    }
  });

  it('writes only <root>/<name> with --name, and refuses a folder that exists', () => {
    const root = mkdtempSync(join(tmpdir(), 'library-update-project-name-'));
    try {
      const run = () =>
        execFileSync(
          'node',
          [SCRIPT, '--containers', '1', '--name', 'grande', '--root', root],
          { encoding: 'utf8' },
        )
          .trim()
          .split('\n');
      expect(run()).toEqual([join(root, 'grande')]);
      expect(readdirSync(root)).toEqual(['grande']);
      expect(readdirSync(join(root, 'grande')).sort()).toEqual(['mapping.json', 'specs']);
      const project = JSON.parse(readText(join(root, 'grande', 'mapping.json'))) as {
        markings: unknown[];
      };
      expect(project.markings).toHaveLength(200);
      expect(() => run()).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);

  it('writes the same containers and markings as plain markings with --plain, and refuses biblio', () => {
    const root = mkdtempSync(join(tmpdir(), 'library-update-project-plain-'));
    try {
      const run = (name: string, extra: string[]) =>
        execFileSync(
          'node',
          [SCRIPT, '--containers', '1', '--name', name, '--root', root, ...extra],
          { encoding: 'utf8' },
        );
      run('mat', []);
      run('obs', ['--plain']);
      type Saved = {
        markings: { rect: unknown; containerId: string | null; annotationId?: unknown }[];
        containers: unknown[];
        annotations: unknown[];
      };
      const read = (name: string) =>
        JSON.parse(readText(join(root, name, 'mapping.json'))) as Saved;
      const mat = read('mat');
      const obs = read('obs');
      expect(obs.markings).toHaveLength(mat.markings.length);
      expect(obs.containers).toHaveLength(mat.containers.length);
      expect(obs.annotations).toHaveLength(0);
      expect(mat.annotations.length).toBeGreaterThan(0);
      expect(() =>
        execFileSync('node', [SCRIPT, '--containers', '1', '--plain', '--root', root], {
          stdio: 'pipe',
        }),
      ).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);

  it('prints the usage, and writes nothing, when --root is missing', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'library-update-project-cwd-'));
    try {
      const script = join(process.cwd(), SCRIPT);
      let status: number | null = null;
      try {
        execFileSync('node', [script, '--containers', '5'], { cwd, stdio: 'pipe' });
      } catch (error) {
        status = (error as { status: number | null }).status;
      }
      expect(status).toBe(2);
      expect(readdirSync(cwd)).toEqual([]);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
