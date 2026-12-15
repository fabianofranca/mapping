// @vitest-environment node
// Stage #4470, phase 1: `painel.py quota <folder> '<json>'` records a usage-limit reading (`rate_limit_info` of
// `get_session` or of a `rate_limit_event`) in `meta.quota`, writes one `log` line only when something that matters
// changed, prints the wake-up to schedule, and `show` prints the `quota:` and `quota wake-up:` lines.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { painel } from '../support/painel';

const NOW = '2026-12-06T15:04:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const FIVE_HOUR =
  '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796573400,"isUsingOverage":false}';
const SEVEN_DAY =
  '{"rateLimitType":"seven_day","status":"allowed_warning","resetsAt":1796860800,"isUsingOverage":false}';
const EVENT =
  '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796573400,"isUsingOverage":false,"overageStatus":"rejected","overageDisabledReason":"org_level_disabled","unifiedWindows":{"five_hour":{"resetsAt":1796573400,"status":"allowed","utilization":0.79},"seven_day":{"resetsAt":1796572800,"status":"allowed","utilization":0.34}}}';
// 2026-12-06T16:10:00Z, the five_hour reset, and the wake-up two minutes after it.
const FIVE_HOUR_WAKE = '2026-12-06T16:12:00Z';

let dir = '';

function runAt(now: string, ...args: string[]) {
  const r = painel(['--now', now, ...args]);
  return { status: r.code, stdout: r.out, stderr: r.err };
}

function run(...args: string[]): string {
  const r = runAt(NOW, ...args);
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function read(name: string): string {
  return readFileSync(path.join(dir, `${name}.json`), 'utf8');
}

type Quota = {
  types: Record<
    string,
    { status: string; resetsAt: string; utilization?: number; at: string }
  >;
  overage?: boolean;
  wakeup?: { id: string; at: string; by: string } | null;
};

function quota(): Quota {
  return (JSON.parse(read('meta')) as Array<{ quota: Quota }>)[0]!.quota;
}

function quotaLogs(): string[] {
  return (JSON.parse(read('log')) as Array<{ text: string }>)
    .map((l) => l.text)
    .filter((t) => t.startsWith('quota: '));
}

function showLines(now = NOW): string[] {
  const r = runAt(now, 'show', dir);
  expect(r.status).toBe(0);
  return r.stdout
    .split('\n')
    .filter((l) => l.startsWith('quota') && !l.startsWith('quota pauses:'));
}

function compact(raw: string): string {
  return JSON.stringify(JSON.parse(raw));
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'quota-'));
  run('init', dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py quota: recording a reading (#4470)', () => {
  it(
    'records each real reading, prints alterados and writes one compact log line',
    () => {
      const out = run('quota', dir, FIVE_HOUR);
      expect(out).toContain('alterados: meta.json log.json\n');
      run('quota', dir, SEVEN_DAY);
      expect(quota().types.five_hour).toEqual({
        status: 'allowed',
        resetsAt: '2026-12-06T16:10:00Z',
        at: NOW,
        by: '',
      });
      expect(quota().types.seven_day?.status).toBe('allowed_warning');
      expect(quota().types.seven_day?.resetsAt).toBe('2026-12-10T00:00:00Z');
      expect(quota().overage).toBe(false);
      expect(quotaLogs()).toEqual([
        `quota: ${compact(FIVE_HOUR)}`,
        `quota: ${compact(SEVEN_DAY)}`,
      ]);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'the same object again, or only a new utilization, writes no log line; a new status, resetsAt or overage writes one',
    () => {
      run('quota', dir, FIVE_HOUR);
      run('quota', dir, FIVE_HOUR);
      expect(quotaLogs()).toHaveLength(1);
      const withUtil = FIVE_HOUR.replace(
        '"isUsingOverage"',
        '"utilization":0.5,"isUsingOverage"',
      );
      run('quota', dir, withUtil);
      expect(quotaLogs()).toHaveLength(1);
      expect(quota().types.five_hour?.utilization).toBe(0.5);
      run('quota', dir, FIVE_HOUR.replace('"allowed"', '"allowed_warning"'));
      expect(quotaLogs()).toHaveLength(2);
      run('quota', dir, FIVE_HOUR.replace('1796573400', '1796577000'));
      expect(quotaLogs()).toHaveLength(3);
      run(
        'quota',
        dir,
        FIVE_HOUR.replace('"isUsingOverage":false', '"isUsingOverage":true'),
      );
      expect(quotaLogs()).toHaveLength(4);
      expect(quota().overage).toBe(true);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a rate_limit_event with unifiedWindows records each window with its own values and one log line',
    () => {
      run('quota', dir, EVENT);
      expect(quota().types.five_hour).toMatchObject({
        status: 'allowed',
        resetsAt: '2026-12-06T16:10:00Z',
        utilization: 0.79,
      });
      expect(quota().types.seven_day).toMatchObject({
        status: 'allowed',
        resetsAt: '2026-12-06T16:00:00Z',
        utilization: 0.34,
      });
      expect(quotaLogs()).toEqual([`quota: ${compact(EVENT)}`]);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'an unchanged window that omits utilization keeps it even when another window of the same reading changed',
    () => {
      run('quota', dir, EVENT);
      const changed =
        '{"rateLimitType":"five_hour","status":"allowed_warning","resetsAt":1796573400,"unifiedWindows":{"five_hour":{"resetsAt":1796573400,"status":"allowed_warning"},"seven_day":{"resetsAt":1796572800,"status":"allowed"}}}';
      run('quota', dir, changed);
      expect(quota().types.five_hour?.status).toBe('allowed_warning');
      expect(quota().types.seven_day?.utilization).toBe(0.34);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'an empty unifiedWindows falls back to the top-level window',
    () => {
      const reading =
        '{"rateLimitType":"five_hour","status":"rejected","resetsAt":1796573400,"unifiedWindows":{}}';
      run('quota', dir, reading);
      expect(quota().types.five_hour?.status).toBe('rejected');
      expect(quotaLogs()).toEqual([`quota: ${compact(reading)}`]);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'refuses an invalid reading with exit 2 and writes nothing',
    () => {
      const before = [read('meta'), read('log')];
      const bad = [
        'not json',
        '[1]',
        '{"status":"allowed","resetsAt":1796573400}',
        '{"rateLimitType":"five_hour","status":"allowed","resetsAt":"1796573400"}',
        '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796573400.5}',
        '{"rateLimitType":"five_hour","status":"allowed","resetsAt":true}',
        '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796573400,"isUsingOverage":"no"}',
        '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796573400,"unifiedWindows":{"seven_day":{"resetsAt":"x","status":"allowed","utilization":0.1}}}',
        '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796573400,"unifiedWindows":{"seven_day":{"resetsAt":1,"status":3,"utilization":0.1}}}',
        '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796573400,"unifiedWindows":{"seven_day":{"resetsAt":1,"status":"allowed","utilization":"high"}}}',
      ];
      for (const reading of bad) {
        const r = runAt(NOW, 'quota', dir, reading);
        expect(r.status, reading).toBe(2);
        expect([read('meta'), read('log')]).toEqual(before);
      }
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'no arguments, or a reading together with --wakeup, is an error',
    () => {
      expect(runAt(NOW, 'quota', dir).status).toBe(2);
      expect(runAt(NOW, 'quota', dir, FIVE_HOUR, '--wakeup', 'none').status).toBe(2);
      expect(runAt(NOW, 'quota', dir, '--wakeup', 'trig_1').status).toBe(2);
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('painel.py show: the quota lines (#4470)', () => {
  it(
    'prints the dash without a reading, and the full line with one',
    () => {
      expect(showLines()).toEqual([
        'quota: —',
        'quota wake-up: none',
        'quota hold: none',
      ]);
      run('quota', dir, FIVE_HOUR);
      run('quota', dir, SEVEN_DAY);
      expect(showLines()[0]).toBe(
        'quota: five_hour allowed until 13:10 (GMT-3); seven_day allowed_warning until 2026-12-09 21:00 (GMT-3) (read 12:04 GMT-3)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'appends the credits note when overage is in use',
    () => {
      run(
        'quota',
        dir,
        FIVE_HOUR.replace('"isUsingOverage":false', '"isUsingOverage":true'),
      );
      expect(showLines()[0]).toBe(
        'quota: five_hour allowed until 13:10 (GMT-3) (read 12:04 GMT-3); usage credits in use',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a type whose resetsAt has passed prints reset at',
    () => {
      run('quota', dir, EVENT);
      expect(showLines('2026-12-06T16:05:00Z')[0]).toBe(
        'quota: five_hour allowed until 13:10 (GMT-3); seven_day reset at 13:00 (GMT-3) (read 12:04 GMT-3)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('painel.py quota: the wake-up (#4470)', () => {
  it(
    'asks to schedule at the earliest future reset plus two minutes, until a wake-up is recorded',
    () => {
      expect(run('quota', dir, FIVE_HOUR)).toContain(
        `quota wake-up: schedule at ${FIVE_HOUR_WAKE} (in 68 min)\n`,
      );
      expect(run('quota', dir, SEVEN_DAY)).toContain(
        `quota wake-up: schedule at ${FIVE_HOUR_WAKE} (in 68 min)`,
      );
      const rec = run('quota', dir, '--wakeup', 'trig_1', '--at', FIVE_HOUR_WAKE);
      expect(rec).toContain('alterados: meta.json');
      expect(run('quota', dir, FIVE_HOUR)).not.toContain('wake-up');
      expect(showLines()[1]).toBe('quota wake-up: trig_1 at 13:12 (GMT-3)');
      expect(quota().wakeup).toEqual({ id: 'trig_1', at: FIVE_HOUR_WAKE, by: '' });
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a later earliest reset asks to schedule again and cancel the recorded id',
    () => {
      run('quota', dir, FIVE_HOUR);
      run('quota', dir, '--wakeup', 'trig_1', '--at', FIVE_HOUR_WAKE);
      const out = run('quota', dir, FIVE_HOUR.replace('1796573400', '1796577000'));
      expect(out).toContain(
        'quota wake-up: schedule at 2026-12-06T17:12:00Z (in 128 min); cancel trig_1',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a wake-up recorded by another coordinator is scheduled again; --wakeup none clears it',
    () => {
      run('role', dir, 'coordenador', 'sess_a');
      run('quota', dir, FIVE_HOUR);
      run('quota', dir, '--wakeup', 'trig_1', '--at', FIVE_HOUR_WAKE);
      expect(quota().wakeup?.by).toBe('sess_a');
      expect(run('quota', dir, FIVE_HOUR)).not.toContain('wake-up');
      run('role', dir, 'coordenador', 'sess_b');
      expect(run('quota', dir, FIVE_HOUR)).toContain(
        `schedule at ${FIVE_HOUR_WAKE} (in 68 min); cancel trig_1`,
      );
      run('quota', dir, '--wakeup', 'none');
      expect(showLines()[1]).toBe('quota wake-up: none');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a past resetsAt never becomes the target, and --wakeup validates its arguments',
    () => {
      const past =
        '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796565000}';
      const out = run('quota', dir, past);
      expect(out).not.toContain('wake-up');
      expect(runAt(NOW, 'quota', dir, '--wakeup', 'trig_1', '--at', 'soon').status).toBe(
        2,
      );
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('painel.py apply with quota (#4470)', () => {
  it(
    'runs quota readings and --wakeup as lines of a batch with a single alterados line',
    () => {
      const file = path.join(dir, 'batch.txt');
      writeFileSync(
        file,
        `quota '${FIVE_HOUR}'\nquota --wakeup trig_1 --at ${FIVE_HOUR_WAKE}\nlog hello\n`,
      );
      const out = run('apply', dir, file);
      expect(out.match(/^alterados:/gm)).toHaveLength(1);
      expect(quota().types.five_hour?.status).toBe('allowed');
      expect(quota().wakeup?.id).toBe('trig_1');
      expect(quotaLogs()).toHaveLength(1);
    },
    SUBPROCESS_TIMEOUT,
  );
});
