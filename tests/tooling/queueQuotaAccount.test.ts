// @vitest-environment node
// Delivery #4514, phase B1 (decisions 11 to 15; bug #4635): a usage-limit reading belongs to the account of the coordinator that read it.
// `merge_quota_windows` records `by` on each type; a type read by an earlier coordinator is stale once the registered coordinator has
// read some type: it holds nothing, sends no `notify owner:`, serves no wake-up, and `show` keeps it as `(stale: read <time> GMT-3)`.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { painel } from '../support/painel';

const SUBPROCESS_TIMEOUT = 30_000;
// 2026-12-05T02:09:15Z, when coordinator 1 read the `seven_day` window; 2026-12-06T15:04:00Z, the second coordinator's check.
const READ_1 = '2026-12-05T02:09:15Z';
const NOW = '2026-12-06T15:04:00Z';
// 1796573400 = 2026-12-06T16:10:00Z; 1796860800 = 2026-12-10T00:00:00Z (2026-12-09 21:00 GMT-3).
const FIVE_RESET = 1796573400;
const SEVEN_RESET = 1796860800;
const NO_WORD = 'n\u00e3o';
const FICHA = `dep=nenhuma | nivel=impact: low | mcp=${NO_WORD} | schema=${NO_WORD} | formato=${NO_WORD} | toca=src/a.ts | fases=P1:#11:high:-`;

let root = '';
let dir = '';

function runAt(now: string, ...args: string[]) {
  const r = painel(['--now', now, ...args]);
  return { status: r.code, stdout: r.out, stderr: r.err };
}

function run(now: string, ...args: string[]): string {
  const r = runAt(now, ...args);
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function reading(type: string, status: string, resetsAt: number): string {
  return JSON.stringify({ rateLimitType: type, status, resetsAt, isUsingOverage: false });
}

type Quota = {
  types: Record<string, { status: string; resetsAt: string; at: string; by?: string }>;
  notified?: Record<string, unknown>;
};

function quota(): Quota {
  const raw = readFileSync(path.join(dir, 'meta.json'), 'utf8');
  return (JSON.parse(raw) as Array<{ quota: Quota }>)[0]!.quota;
}

function lineOf(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

function show(now = NOW): string {
  const r = runAt(now, 'show', dir);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

// The steps of #4635, with `phases to start:` listing the one phase of #1.
function reproduce(): { notice: string } {
  run(READ_1, 'start', dir, '--paralelo', '4', '--phase-slots', '4');
  run(READ_1, 'row', dir, '#1', 'title=Stage #1', `plan=${FICHA}`);
  run(
    READ_1,
    'row',
    dir,
    '#1',
    'status=em andamento',
    `started=${READ_1}`,
    'stage=Fases',
  );
  run(READ_1, 'role', dir, 'coordenador', 'sess_a');
  run(READ_1, 'quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
  run(NOW, 'role', dir, 'coordenador', 'sess_b');
  return { notice: run(NOW, 'quota', dir, reading('five_hour', 'allowed', FIVE_RESET)) };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'quota-account-'));
  dir = path.join(root, 'state');
  mkdirSync(dir);
  run(READ_1, 'init', dir);
  mkdirSync(path.join(root, 'config'), { recursive: true });
  writeFileSync(
    path.join(root, 'config', 'queue.json'),
    JSON.stringify({ quota_stage_hold: true }),
  );
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('painel.py quota: a reading by an earlier coordinator is stale (#4635)', () => {
  it(
    'records the registered coordinator as `by` on each type',
    () => {
      run(READ_1, 'role', dir, 'coordenador', 'sess_a');
      run(READ_1, 'quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
      expect(quota().types.seven_day!.by).toBe('sess_a');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'the steps of #4635 end with no hold, the phases listed and the `seven_day` entry marked stale',
    () => {
      reproduce();
      const text = show();
      expect(lineOf(text, 'quota hold:')).toBe('quota hold: none');
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: #1 P1');
      expect(lineOf(text, 'quota:')).toBe(
        'quota: five_hour allowed until 13:10 (GMT-3); seven_day rejected until 2026-12-09 21:00 (GMT-3) (stale: read 2026-12-04 23:09 GMT-3) (read 12:04 GMT-3)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'the same reading by the registered coordinator still holds the sessions',
    () => {
      run(READ_1, 'start', dir, '--paralelo', '4', '--phase-slots', '4');
      run(READ_1, 'row', dir, '#1', 'title=Stage #1', `plan=${FICHA}`);
      run(
        READ_1,
        'row',
        dir,
        '#1',
        'status=em andamento',
        `started=${READ_1}`,
        'stage=Fases',
      );
      run(READ_1, 'role', dir, 'coordenador', 'sess_a');
      run(READ_1, 'quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
      run(NOW, 'quota', dir, reading('five_hour', 'allowed', FIVE_RESET));
      const text = show();
      expect(lineOf(text, 'quota hold:')).toBe(
        'quota hold: no new session until 2026-12-09 21:00 (GMT-3) (seven_day rejected)',
      );
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: none');
      expect(lineOf(text, 'quota:')).not.toContain('stale');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a type is stale only once the registered coordinator has read some type',
    () => {
      run(READ_1, 'role', dir, 'coordenador', 'sess_a');
      run(READ_1, 'quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
      run(NOW, 'role', dir, 'coordenador', 'sess_b');
      expect(lineOf(show(), 'quota hold:')).toContain('seven_day rejected');
      expect(lineOf(show(), 'quota:')).not.toContain('stale');
      run(NOW, 'quota', dir, reading('five_hour', 'allowed', FIVE_RESET));
      expect(lineOf(show(), 'quota hold:')).toBe('quota hold: none');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a type with no `by` (recorded before this rule) turns stale too',
    () => {
      run(READ_1, 'quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
      expect(quota().types.seven_day!.by ?? '').toBe('');
      run(NOW, 'role', dir, 'coordenador', 'sess_b');
      run(NOW, 'quota', dir, reading('five_hour', 'allowed', FIVE_RESET));
      const text = show();
      expect(lineOf(text, 'quota hold:')).toBe('quota hold: none');
      expect(lineOf(text, 'quota:')).toContain('(stale: read 2026-12-04 23:09 GMT-3)');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'with no coordinator registered a reading makes nothing stale',
    () => {
      run(READ_1, 'role', dir, 'coordenador', 'sess_a');
      run(READ_1, 'quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
      const file = path.join(dir, 'meta.json');
      const meta = JSON.parse(readFileSync(file, 'utf8')) as Array<{ roles?: unknown }>;
      delete meta[0]!.roles;
      writeFileSync(file, JSON.stringify(meta));
      run(NOW, 'quota', dir, reading('five_hour', 'allowed', FIVE_RESET));
      expect(lineOf(show(), 'quota hold:')).toContain('seven_day rejected');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a stale type sends no `notify owner:` and no wake-up target',
    () => {
      const { notice } = reproduce();
      expect(notice).not.toContain('notify owner:');
      // The only wake-up is the five_hour one (16:10Z + 2 min), never the 2026-12-10 seven_day reset.
      expect(notice).toContain('quota wake-up: schedule at 2026-12-06T16:12:00Z');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a stale type does not appear in the `Quota hold` bullet of render-md nor in the 5-hour indicator',
    () => {
      run(READ_1, 'role', dir, 'coordenador', 'sess_a');
      run(READ_1, 'quota', dir, reading('five_hour', 'rejected', FIVE_RESET));
      run(NOW, 'role', dir, 'coordenador', 'sess_b');
      run(NOW, 'quota', dir, reading('seven_day', 'allowed', SEVEN_RESET));
      const md = run(NOW, 'render-md', dir);
      expect(md).not.toContain('Quota hold');
      expect(md).not.toContain('Waiting for the 5-hour window');
    },
    SUBPROCESS_TIMEOUT,
  );
});
