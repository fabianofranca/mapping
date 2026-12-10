// @vitest-environment node
// Delivery #4717, phase B3 (decisions 19 and 20): when the CI runs the `queue-tests` job.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  QUEUE_PATHS,
  decideQueueRun,
  isQueuePath,
  // @ts-expect-error .mjs module without type declarations
} from '../../scripts/ci/queuePaths.mjs';

interface Decision {
  run: boolean;
  reason: string;
}
const decide = decideQueueRun as (input: {
  event: string;
  base: string;
  files?: string[];
  listingFailed?: boolean;
}) => Decision;
const matches = isQueuePath as (file: string) => boolean;
const paths = QUEUE_PATHS as string[];

const pr = (files: string[], base = 'epic/x') =>
  decide({ event: 'pull_request', base, files });

describe('QUEUE_PATHS', () => {
  it('holds the fast-track list of the via-rapida skill plus the queue test support (decision 20)', () => {
    expect(paths).toEqual(
      expect.arrayContaining([
        '.agents/**',
        '.claude/**',
        'docs/PROCESS.md',
        'docs/FLOW.md',
        'docs/TESTING-NUVEM.md',
        'docs/HARNESSES.md',
        'AGENTS.md',
        'CLAUDE.md',
        '.github/**',
        'scripts/ci/**',
        'tests/tooling/**',
        'docs/WORKER-PROTOCOL.md',
        'tests/support/painel*',
        'tests/support/queueTests.ts',
        'tests/support/appendOnly.ts',
        'tests/support/textSlice.ts',
        'tests/support/contextMeasure.ts',
        'vite.config.ts',
        'package.json',
        'package-lock.json',
      ]),
    );
  });

  it.each([
    '.agents/skills/implementar-fila/SKILL.md',
    '.claude/settings.json',
    'docs/FLOW.md',
    '.github/workflows/ci.yml',
    'scripts/ci/queuePaths.mjs',
    'tests/tooling/queueLock.test.ts',
    'tests/support/painel.ts',
    'tests/support/painelWorker.py',
    'tests/support/queueTests.ts',
    'vite.config.ts',
    'package.json',
    'package-lock.json',
    'AGENTS.md',
  ])('%s is a queue path', (file) => {
    expect(matches(file)).toBe(true);
  });

  it.each([
    'src/model/layers.ts',
    'tests/model/layers.test.ts',
    'docs/MODEL.md',
    'tests/support/durations.json',
    'scripts/test-durations.mjs',
    'README.md',
    'mcp/server.ts',
  ])('%s is not a queue path', (file) => {
    expect(matches(file)).toBe(false);
  });
});

describe('queuePaths decision', () => {
  it('a product-only list does not run the queue tests', () => {
    const decision = pr(['src/model/layers.ts', 'tests/model/layers.test.ts']);
    expect(decision.run).toBe(false);
    expect(decision.reason).toMatch(/no queue/i);
  });

  it('a mixed list runs them and the reason names the file', () => {
    const decision = pr(['src/model/layers.ts', '.github/workflows/ci.yml']);
    expect(decision.run).toBe(true);
    expect(decision.reason).toContain('.github/workflows/ci.yml');
  });

  it('an empty list does not run them', () => {
    expect(pr([]).run).toBe(false);
  });

  it('an event that is not a pull_request runs them (the deploy, the preview)', () => {
    for (const event of ['workflow_call', 'push', 'workflow_dispatch']) {
      const decision = decide({ event, base: '', files: ['src/a.ts'] });
      expect(decision.run).toBe(true);
      expect(decision.reason).toContain(event);
    }
  });

  it('a PR whose base is main (the epic PR) runs them', () => {
    const decision = pr(['src/a.ts'], 'main');
    expect(decision.run).toBe(true);
    expect(decision.reason).toContain('main');
  });

  it('a failed listing runs them', () => {
    const decision = decide({
      event: 'pull_request',
      base: 'epic/x',
      listingFailed: true,
    });
    expect(decision.run).toBe(true);
    expect(decision.reason).toMatch(/listing/i);
  });

  it('3,000 files (GitHub cap) run them even with only product files', () => {
    const files = Array.from({ length: 3000 }, (_, i) => `src/f${i}.ts`);
    const decision = pr(files);
    expect(decision.run).toBe(true);
    expect(decision.reason).toContain('3000');
    expect(pr(files.slice(1)).run).toBe(false);
  });
});

describe('queuePaths CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'queue-paths-'));
  const cli = (args: string[], files?: string[]) => {
    const extra: string[] = [];
    if (files) {
      const file = join(dir, `files-${Math.random().toString(36).slice(2)}.txt`);
      writeFileSync(file, files.join('\n') + '\n');
      extra.push('--files', file);
    }
    const result = spawnSync(
      process.execPath,
      ['scripts/ci/queuePaths.mjs', ...args, ...extra],
      { encoding: 'utf8' },
    );
    return { code: result.status, out: result.stdout, err: result.stderr };
  };

  it('prints run=false and a reason for a product-only PR', () => {
    const result = cli(['--event', 'pull_request', '--base', 'epic/x'], ['src/a.ts']);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/^run=false$/m);
    expect(result.out).toMatch(/^reason=.+$/m);
  });

  it('prints run=true for a queue file', () => {
    const result = cli(['--event', 'pull_request', '--base', 'epic/x'], ['docs/FLOW.md']);
    expect(result.out).toMatch(/^run=true$/m);
    expect(result.out).toContain('docs/FLOW.md');
  });

  it('prints run=true for a base main', () => {
    const result = cli(['--event', 'pull_request', '--base', 'main'], ['src/a.ts']);
    expect(result.out).toMatch(/^run=true$/m);
  });

  it('prints run=true for another event, with no file list', () => {
    const result = cli(['--event', 'workflow_call', '--base', '']);
    expect(result.out).toMatch(/^run=true$/m);
  });

  it('prints run=true when the listing failed', () => {
    const result = cli([
      '--event',
      'pull_request',
      '--base',
      'epic/x',
      '--listing-failed',
    ]);
    expect(result.out).toMatch(/^run=true$/m);
  });

  it('a pull_request without a file list or failure flag is run=true (never skips by accident)', () => {
    const result = cli(['--event', 'pull_request', '--base', 'epic/x']);
    expect(result.out).toMatch(/^run=true$/m);
  });
});

describe('ci.yml queue-paths job', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');

  it('calls queuePaths.mjs', () => {
    expect(ci).toContain('node scripts/ci/queuePaths.mjs');
  });
});
