// @vitest-environment node
// Delivery #4717, phase B3 (decision 20): the guard of the `queue` project. A `painel.py` test goes through
// `tests/support/painel.ts` (one forked worker per file) unless it needs a real process, and every file that does
// is in the `queue` list, which the CI runs only when a queue or process file changes.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUEUE_TESTS } from '../support/queueTests';
// @ts-expect-error .mjs module without type declarations
import { isQueuePath } from '../../scripts/ci/queuePaths.mjs';

const inQueuePaths = isQueuePath as (file: string) => boolean;

/** Files that start `painel.py` (or import it by path) themselves, each with the reason a worker cannot serve it. */
const REAL_PROCESS: Record<string, string> = {
  'tests/support/painel.ts':
    'the harness itself: starts the worker and, with PAINEL_HARNESS=process, the real script',
  'tests/support/appendOnly.ts':
    'imports painel once, in one process, to read APPEND_ONLY',
  'tests/tooling/painelHarness.test.ts':
    "the parity test's reference: the real process per call",
  'tests/tooling/queueLock.test.ts': 'two painel.py processes at once (the lock)',
  'tests/tooling/queueReservation.test.ts':
    'two painel.py processes at once (the reservation)',
  'tests/tooling/queueJobsLeases.test.ts': 'two painel.py processes at once (the leases)',
  'tests/tooling/queuePhaseGraph.test.ts':
    'python3 -c imports painel as a module to call internal functions, not main()',
  'tests/tooling/queueDelivery.test.ts':
    'python3 -c imports painel as a module to call internal functions, not main()',
  'tests/tooling/queueToca.test.ts':
    'python3 -c and a copy of the script run from another cwd, to count disk accesses',
  'tests/tooling/supervisorSkill.test.ts':
    'runs custo.py through python3 -I; painel.py is named only in its text checks',
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const testFiles = walk('tests')
  .map((file) => file.split(path.sep).join('/'))
  .filter((file) => /\.(ts|tsx)$/.test(file));
const source = (file: string): string => readFileSync(file, 'utf8');

/** A `python3` spawn in a file that names `painel.py`. */
const startsPainel = (text: string): boolean =>
  /(spawn|spawnSync|execFile|execFileSync|exec|execSync)\(\s*['"`]python3['"`]/.test(
    text,
  ) && text.includes('painel.py');

const IMPORT = /(?:from|import\()\s*['"]([^'"]+)['"]/g;
const imports = (text: string): string[] =>
  [...text.matchAll(IMPORT)].map((match) => match[1] ?? '');

describe('painel.py spawn guard', () => {
  it('no test file starts painel.py itself, except the allowlist (each entry with its reason)', () => {
    const offenders = testFiles.filter(
      (file) =>
        file !== 'tests/tooling/painelSpawnGuard.test.ts' &&
        startsPainel(source(file)) &&
        !(file in REAL_PROCESS),
    );
    expect(offenders).toEqual([]);
  });

  it('the allowlist names existing files that still need a real process, each with a reason', () => {
    for (const [file, reason] of Object.entries(REAL_PROCESS)) {
      expect(existsSync(file), file).toBe(true);
      expect(reason.length, file).toBeGreaterThan(10);
      expect(
        startsPainel(source(file)),
        `${file} no longer starts painel.py: drop it`,
      ).toBe(true);
    }
  });

  it('every file that imports tests/support/painel is in the queue list', () => {
    const importers = testFiles.filter(
      (file) =>
        file !== 'tests/support/painel.ts' &&
        imports(source(file)).some((spec) =>
          /(^|\/)support\/painel$|^\.\/painel$/.test(spec),
        ),
    );
    expect(importers.length).toBeGreaterThan(0);
    expect(importers.filter((file) => !QUEUE_TESTS.includes(file))).toEqual([]);
  });
});

describe('queue list', () => {
  it('names only existing files, each once', () => {
    expect(QUEUE_TESTS.filter((file) => !existsSync(file))).toEqual([]);
    expect(new Set(QUEUE_TESTS).size).toBe(QUEUE_TESTS.length);
  });

  it('holds every tests/tooling/queue*.test.ts', () => {
    const all = readdirSync('tests/tooling')
      .filter((file) => /^queue.*\.test\.ts$/.test(file))
      .map((file) => `tests/tooling/${file}`);
    expect(all.filter((file) => !QUEUE_TESTS.includes(file))).toEqual([]);
  });

  it('no queue file imports the product or a file outside the queue paths', () => {
    const PRODUCT = /^(src|mcp|viewer|pwa|libraries|examples|scripts)\//;
    const offenders: string[] = [];
    for (const file of QUEUE_TESTS) {
      for (const spec of imports(source(file))) {
        if (!spec.startsWith('.')) continue;
        const target = path.posix.normalize(
          path.posix.join(path.posix.dirname(file), spec),
        );
        if (target.startsWith('scripts/ci/')) continue;
        if (PRODUCT.test(target)) offenders.push(`${file} → ${target}`);
        else if (
          target.startsWith('tests/') &&
          !inQueuePaths(target) &&
          !inQueuePaths(`${target}.ts`)
        )
          offenders.push(`${file} → ${target}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
