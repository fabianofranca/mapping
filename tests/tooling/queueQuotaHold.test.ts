// @vitest-environment node
// Stage #4470, phase 2 (decisions 7 to 12): the quota hold. `meta.quota` turns into holds: a stage hold (no new stage) and a
// session hold (no new stage and no new phase or sync), that `show` prints in the `quota hold:` line and applies to
// `começar agora:`, `vagas:`, `phases to start:` and `pode sincronizar:`; the owner notices of `quota`; `--credits-ok`; the
// optional `max_sessions` of `config/queue.json`; and the `Quota hold` bullet of `render-md`.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { painel } from '../support/painel';

const NOW = '2026-12-06T15:04:00Z';
// One minute after the five_hour reset (16:10Z).
const AFTER_FIVE_HOUR = '2026-12-06T16:11:00Z';
const SUBPROCESS_TIMEOUT = 30_000;

// 1796573400 = 2026-12-06T16:10:00Z; 1796860800 = 2026-12-10T00:00:00Z (21:00 of the 9th in Brasilia time);
// 1797465600 = 2026-12-17T00:00:00Z, the next seven_day window.
const FIVE_RESET = 1796573400;
const SEVEN_RESET = 1796860800;
const NEXT_SEVEN_RESET = 1797465600;

const START_NOW = 'começar agora:';
const CONCLUDED = 'concluída';
const NO_WORD = 'n\u00e3o';
const STARTED = 'em andamento';
const WAITING_DELIVERY = 'esperando entrega';

let root = '';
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

function runInput(input: string, ...args: string[]): string {
  const r = painel(['--now', NOW, ...args], { input });
  if (r.code !== 0) throw new Error(`${args.join(' ')}: ${r.err}${r.out}`);
  return r.out;
}

type Quota = {
  types: Record<string, { status: string; resetsAt: string; at: string }>;
  overage?: boolean;
  creditsOk?: boolean;
  notified?: Record<string, unknown>;
};

function quota(): Quota {
  const meta = JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')) as Array<{
    quota: Quota;
  }>;
  return meta[0]!.quota;
}

function logTexts(): string[] {
  const log = JSON.parse(readFileSync(path.join(dir, 'log.json'), 'utf8')) as Array<{
    text: string;
  }>;
  return log.map((l) => l.text);
}

function reading(
  type: string,
  status: string,
  resetsAt: number,
  overage = false,
): string {
  return JSON.stringify({
    rateLimitType: type,
    status,
    resetsAt,
    isUsingOverage: overage,
  });
}

function setQuota(...readings: string[]) {
  for (const r of readings) run('quota', dir, r);
}

function showText(now = NOW): string {
  const r = runAt(now, 'show', dir);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

function lineOf(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

function showLine(prefix: string, now = NOW): string {
  return lineOf(showText(now), prefix);
}

const holdLine = (now = NOW) => showLine('quota hold:', now);

function setConfig(config: Record<string, unknown>) {
  mkdirSync(path.join(root, 'config'), { recursive: true });
  // The stage hold is opt-in (decision 3 of #4514): these tests of the holds turn it on.
  writeFileSync(
    path.join(root, 'config', 'queue.json'),
    JSON.stringify({ quota_stage_hold: true, ...config }),
  );
}

function ficha(toca: string, fases: string): string {
  return `dep=nenhuma | nivel=impact: low | mcp=${NO_WORD} | schema=${NO_WORD} | formato=${NO_WORD} | toca=${toca} | fases=${fases}`;
}

const TWO_PHASES = 'P1:#11:high:-,P2:#12:medium:P1';
// Four independent phases after P1: with P1 merged, `phases to start:` lists four.
const FAN = 'P1:#1:high:-,P2:#2:high:P1,P3:#3:high:P1,P4:#4:high:P1,P5:#5:high:P1';

// The queue of every group below:
// - #1 em andamento in the phases (`phases to start: #1 P1`, or P2..P5 with the FAN);
// - #2 and #5 aguardando, free to start (`começar agora: #2 #5`);
// - #4 esperando entrega whose only holder #3 is done (`pode sincronizar: #4 (#3 mesclada)`).
function scenario(fases = TWO_PHASES) {
  run('start', dir, '--paralelo', '4', '--phase-slots', '4');
  run(
    'row',
    dir,
    '#1',
    'title=Stage #1',
    `plan=${ficha('src/a.ts', fases)}`,
    `status=${STARTED}`,
    'stage=Fases',
    `started=${NOW}`,
  );
  run(
    'row',
    dir,
    '#3',
    'title=Stage #3',
    `plan=${ficha('src/c.ts', 'X1:#31:high')}`,
    `status=${STARTED}`,
    'stage=Testador',
    `started=${NOW}`,
  );
  run('row', dir, '#4', 'title=Stage #4', `plan=${ficha('src/c.ts', 'X1:#41:high')}`);
  run('row', dir, '#4', `status=${STARTED}`, `started=${NOW}`, 'stage=Fases');
  run('row', dir, '#4', `status=${WAITING_DELIVERY}`);
  run('row', dir, '#3', `status=${CONCLUDED}`);
  run('row', dir, '#2', 'title=Stage #2', `plan=${ficha('src/b.ts', 'X1:#21:high')}`);
  run('row', dir, '#5', 'title=Stage #5', `plan=${ficha('src/d.ts', 'X1:#51:high')}`);
}

function withSessions(id1: string, id4: string, id3 = '') {
  run('row', dir, '#1', `child=${id1}`, `childAt=${NOW}`);
  run('row', dir, '#4', `child=${id4}`, `childAt=${NOW}`);
  if (id3) run('row', dir, '#3', `child=${id3}`, `childAt=${NOW}`);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'quota-hold-'));
  dir = path.join(root, 'state');
  mkdirSync(dir);
  run('init', dir);
  setConfig({});
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('(a) the decision 7 table: which reading holds what', () => {
  const cases: Array<{ name: string; readings: string[]; line: string }> = [
    {
      name: 'five_hour allowed_warning holds a session until its reset',
      readings: [reading('five_hour', 'allowed_warning', FIVE_RESET)],
      line: 'quota hold: no new session until 13:10 (GMT-3) (five_hour allowed_warning)',
    },
    {
      name: 'five_hour rejected holds a session until its reset',
      readings: [reading('five_hour', 'rejected', FIVE_RESET)],
      line: 'quota hold: no new session until 13:10 (GMT-3) (five_hour rejected)',
    },
    {
      name: 'seven_day rejected holds a session until its reset',
      readings: [reading('seven_day', 'rejected', SEVEN_RESET)],
      line: 'quota hold: no new session until 2026-12-09 21:00 (GMT-3) (seven_day rejected)',
    },
    {
      name: 'an unknown status on five_hour holds a session until its reset',
      readings: [reading('five_hour', 'paused', FIVE_RESET)],
      line: 'quota hold: no new session until 13:10 (GMT-3) (five_hour paused)',
    },
    {
      name: 'an unknown status on seven_day_opus holds a session until its reset',
      readings: [reading('seven_day_opus', 'paused', SEVEN_RESET)],
      line: 'quota hold: no new session until 2026-12-09 21:00 (GMT-3) (seven_day_opus paused)',
    },
    {
      name: 'seven_day allowed_warning holds a stage until its reset',
      readings: [reading('seven_day', 'allowed_warning', SEVEN_RESET)],
      line: 'quota hold: no new stage until 2026-12-09 21:00 (GMT-3) (seven_day allowed_warning)',
    },
    {
      name: 'a type other than five_hour (seven_day_opus) allowed_warning holds a stage until its reset',
      readings: [reading('seven_day_opus', 'allowed_warning', SEVEN_RESET)],
      line: 'quota hold: no new stage until 2026-12-09 21:00 (GMT-3) (seven_day_opus allowed_warning)',
    },
    {
      name: 'isUsingOverage true without credits holds a session until a reading with false',
      readings: [reading('five_hour', 'allowed', FIVE_RESET, true)],
      line: 'quota hold: no new session until usage credits are off (isUsingOverage)',
    },
    {
      name: 'allowed on any type holds nothing',
      readings: [
        reading('five_hour', 'allowed', FIVE_RESET),
        reading('seven_day', 'allowed', SEVEN_RESET),
        reading('seven_day_opus', 'allowed', SEVEN_RESET),
      ],
      line: 'quota hold: none',
    },
  ];

  for (const c of cases) {
    it(
      c.name,
      () => {
        setQuota(...c.readings);
        expect(holdLine()).toBe(c.line);
      },
      SUBPROCESS_TIMEOUT,
    );
  }

  it(
    'max_sessions reached holds a session while it is reached',
    () => {
      scenario();
      setConfig({ max_sessions: 1 });
      withSessions('sess_a', 'sess_a');
      expect(holdLine()).toBe('quota hold: no new session while sessions 1 of 1');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'without any reading, or with max_sessions below its limit, there is no hold',
    () => {
      scenario();
      expect(holdLine()).toBe('quota hold: none');
      setConfig({ max_sessions: 2 });
      withSessions('sess_a', 'sess_a');
      expect(holdLine()).toBe('quota hold: none');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'the quota hold line goes right after the quota wake-up line',
    () => {
      setQuota(reading('five_hour', 'allowed_warning', FIVE_RESET));
      const lines = showText().split('\n');
      const at = lines.findIndex((l) => l.startsWith('quota wake-up:'));
      expect(at).toBeGreaterThan(0);
      expect(lines[at - 1]!.startsWith('quota:')).toBe(true);
      expect(lines[at + 1]).toBe(
        'quota hold: no new session until 13:10 (GMT-3) (five_hour allowed_warning)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('(b) the effects of a stage hold and of a session hold', () => {
  const SESSION_HOLD = reading('five_hour', 'allowed_warning', FIVE_RESET);
  const STAGE_HOLD = reading('seven_day', 'allowed_warning', SEVEN_RESET);

  beforeEach(() => {
    scenario();
  });

  it(
    'the fixture without a hold starts #2 and #5, lists the phase and syncs #4',
    () => {
      const text = showText();
      expect(lineOf(text, START_NOW)).toBe(`${START_NOW} #2 #5`);
      expect(lineOf(text, 'vagas:')).toContain('#2 começa');
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: #1 P1');
      expect(lineOf(text, 'pode sincronizar:')).toBe(
        'pode sincronizar: #4 (#3 mesclada)',
      );
      expect(lineOf(text, 'quota hold:')).toBe('quota hold: none');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a stage hold: nothing starts, each candidate says quota hold until the end of the hold, phases and sync stay as they were',
    () => {
      setQuota(STAGE_HOLD);
      const text = showText();
      expect(lineOf(text, START_NOW)).toBe(`${START_NOW} nenhuma`);
      const slots = lineOf(text, 'vagas:');
      expect(slots).toContain('#2 quota hold until 2026-12-09 21:00 (GMT-3)');
      expect(slots).toContain('#5 quota hold until 2026-12-09 21:00 (GMT-3)');
      expect(slots).not.toContain('começa');
      expect(slots).not.toContain('vagas cheias');
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: #1 P1');
      expect(lineOf(text, 'pode sincronizar:')).toBe(
        'pode sincronizar: #4 (#3 mesclada)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a session hold: the same, and also no phase to start and nothing to sync',
    () => {
      setQuota(SESSION_HOLD);
      const text = showText();
      expect(lineOf(text, START_NOW)).toBe(`${START_NOW} nenhuma`);
      const slots = lineOf(text, 'vagas:');
      expect(slots).toContain('#2 quota hold until 13:10 (GMT-3)');
      expect(slots).toContain('#5 quota hold until 13:10 (GMT-3)');
      expect(slots).not.toContain('começa');
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: none');
      expect(lineOf(text, 'pode sincronizar:')).toBe('pode sincronizar: nenhuma');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'the usage credits hold also holds the phases and the sync (it is a session hold)',
    () => {
      setQuota(reading('five_hour', 'allowed', FIVE_RESET, true));
      const text = showText();
      expect(lineOf(text, START_NOW)).toBe(`${START_NOW} nenhuma`);
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: none');
      expect(lineOf(text, 'pode sincronizar:')).toBe('pode sincronizar: nenhuma');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a lone row that writes the status prints the starts line of show, and prints none under a hold',
    () => {
      const free = run('row', dir, '#5', 'status=aguardando');
      expect(lineOf(free, START_NOW)).toBe(`${START_NOW} #2 #5`);
      setQuota(STAGE_HOLD);
      const held = run('row', dir, '#5', 'status=aguardando');
      expect(held).not.toContain(START_NOW);
      expect(lineOf(showText(), START_NOW)).toBe(`${START_NOW} nenhuma`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'an apply batch prints the starts line of show, and prints none under a session hold',
    () => {
      const batch = "row '#5' status=aguardando\nlog 'tick'\n";
      const free = runInput(batch, 'apply', dir, '-');
      expect(lineOf(free, START_NOW)).toBe(lineOf(showText(), START_NOW));
      expect(lineOf(free, START_NOW)).toBe(`${START_NOW} #2 #5`);
      setQuota(SESSION_HOLD);
      const held = runInput(batch, 'apply', dir, '-');
      expect(held).toContain('alterados:');
      expect(held).not.toContain(START_NOW);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'with no quota reading, show equals the show with an allowed reading except for the quota lines',
    () => {
      const strip = (text: string): string[] => {
        const lines = text.split('\n');
        const logAt = lines.findIndex((l) => l.startsWith('últimas do log:'));
        return lines
          .slice(0, logAt)
          .filter((l) => !l.startsWith('quota') && !l.startsWith('não publicado'));
      };
      const before = strip(showText());
      setQuota(
        reading('five_hour', 'allowed', FIVE_RESET),
        reading('seven_day', 'allowed', SEVEN_RESET),
      );
      expect(strip(showText())).toEqual(before);
      expect(before.some((l) => l.startsWith(START_NOW))).toBe(true);
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('(c) a hold ends by itself at its resetsAt', () => {
  it(
    'one minute after the reset, show prints quota hold: none and the starts come back',
    () => {
      scenario();
      setQuota(reading('five_hour', 'allowed_warning', FIVE_RESET));
      expect(holdLine()).toContain('no new session until 13:10 (GMT-3)');
      const text = showText(AFTER_FIVE_HOUR);
      expect(lineOf(text, 'quota hold:')).toBe('quota hold: none');
      expect(lineOf(text, START_NOW)).toBe(`${START_NOW} #2 #5`);
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: #1 P1');
      expect(lineOf(text, 'pode sincronizar:')).toBe(
        'pode sincronizar: #4 (#3 mesclada)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a stage hold also ends at its reset',
    () => {
      setQuota(reading('seven_day', 'allowed_warning', SEVEN_RESET));
      expect(holdLine()).toBe(
        'quota hold: no new stage until 2026-12-09 21:00 (GMT-3) (seven_day allowed_warning)',
      );
      expect(holdLine('2026-12-10T00:01:00Z')).toBe('quota hold: none');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'show lists several holds separated by "; ", ordered by type name then overage then sessions, and drops the ones that ended',
    () => {
      scenario();
      setConfig({ max_sessions: 1 });
      withSessions('sess_a', 'sess_a');
      run(
        'quota',
        dir,
        JSON.stringify({
          rateLimitType: 'five_hour',
          status: 'allowed_warning',
          resetsAt: FIVE_RESET,
          isUsingOverage: true,
          unifiedWindows: {
            seven_day: { resetsAt: SEVEN_RESET, status: 'allowed_warning' },
            five_hour: { resetsAt: FIVE_RESET, status: 'allowed_warning' },
          },
        }),
      );
      expect(holdLine()).toBe(
        'quota hold: no new session until 13:10 (GMT-3) (five_hour allowed_warning); ' +
          'no new stage until 2026-12-09 21:00 (GMT-3) (seven_day allowed_warning); ' +
          'no new session until usage credits are off (isUsingOverage); ' +
          'no new session while sessions 1 of 1',
      );
      expect(holdLine(AFTER_FIVE_HOUR)).toBe(
        'quota hold: no new stage until 2026-12-09 21:00 (GMT-3) (seven_day allowed_warning); ' +
          'no new session until usage credits are off (isUsingOverage); ' +
          'no new session while sessions 1 of 1',
      );
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('(d) the owner notices of quota', () => {
  it(
    'a warning that escalates to rejected in the same window notifies again, with the session hold text',
    () => {
      const warn = run(
        'quota',
        dir,
        reading('seven_day', 'allowed_warning', SEVEN_RESET),
      );
      expect(warn).toContain('no new stage');
      const worse = run('quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
      expect(worse).toContain('notify owner: quota hold — no new session');
      expect(
        run('quota', dir, reading('seven_day', 'rejected', SEVEN_RESET)),
      ).not.toContain('notify owner:');
    },
    SUBPROCESS_TIMEOUT,
  );

  const brasilia = (when: string, kind: string, because: string) =>
    `notify owner: quota hold — ${kind} until ${when} (GMT-3) because ${because}`;
  const notices = (out: string) =>
    out.split('\n').filter((l) => l.startsWith('notify owner:'));

  it(
    'a seven_day allowed_warning notifies the owner once per type and resetsAt, with the stage hold text',
    () => {
      const seven = reading('seven_day', 'allowed_warning', SEVEN_RESET);
      const first = run('quota', dir, seven);
      expect(notices(first)).toHaveLength(1);
      expect(first).toContain(
        brasilia('2026-12-09 21:00', 'no new stage', 'seven_day allowed_warning'),
      );
      expect(Object.keys(quota().notified ?? {})).toContain(
        'seven_day@2026-12-10T00:00:00Z',
      );
      expect(run('quota', dir, seven)).not.toContain('notify owner:');
      // the next window is a new key and notifies again
      const next = run(
        'quota',
        dir,
        reading('seven_day', 'allowed_warning', NEXT_SEVEN_RESET),
      );
      expect(next).toContain('notify owner: quota hold');
      expect(next).toContain('2026-12-16 21:00 (GMT-3)');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a rejected or an unknown status of a type other than five_hour notifies with the session hold text',
    () => {
      const rejected = run('quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
      expect(rejected).toContain(
        brasilia('2026-12-09 21:00', 'no new session', 'seven_day rejected'),
      );
      const unknown = run('quota', dir, reading('seven_day_opus', 'paused', SEVEN_RESET));
      expect(unknown).toContain(
        brasilia('2026-12-09 21:00', 'no new session', 'seven_day_opus paused'),
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a five_hour hold never notifies, whatever its status',
    () => {
      for (const status of ['allowed_warning', 'rejected', 'paused']) {
        const out = run('quota', dir, reading('five_hour', status, FIVE_RESET));
        expect(out).not.toContain('notify owner:');
      }
      expect(Object.keys(quota().notified ?? {})).toEqual([]);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'an allowed reading, of any type, notifies nobody',
    () => {
      expect(
        run('quota', dir, reading('seven_day', 'allowed', SEVEN_RESET)),
      ).not.toContain('notify owner:');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'the start of an overage notifies once; the same reading again does not; a new overage after it ended does',
    () => {
      const over = reading('five_hour', 'allowed', FIVE_RESET, true);
      const first = run('quota', dir, over);
      expect(notices(first)).toEqual([
        'notify owner: usage credits in use — no new session until you send "use credits" or the overage ends',
      ]);
      expect(Object.keys(quota().notified ?? {})).toContain('overage');
      expect(run('quota', dir, over)).not.toContain('notify owner:');
      run('quota', dir, reading('five_hour', 'allowed', FIVE_RESET));
      expect(Object.keys(quota().notified ?? {})).not.toContain('overage');
      expect(run('quota', dir, over)).toContain('notify owner: usage credits in use');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'the notice comes after the wake-up line when there is one',
    () => {
      run('quota', dir, reading('five_hour', 'allowed', FIVE_RESET));
      const out = run('quota', dir, reading('seven_day', 'allowed_warning', SEVEN_RESET));
      const lines = out.split('\n');
      const wake = lines.findIndex((l) => l.startsWith('quota wake-up:'));
      const note = lines.findIndex((l) => l.startsWith('notify owner:'));
      expect(note).toBeGreaterThanOrEqual(0);
      if (wake >= 0) expect(note).toBeGreaterThan(wake);
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('(e) usage credits: --credits-ok and the end of the overage', () => {
  const OVER = reading('five_hour', 'allowed', FIVE_RESET, true);
  const NOT_OVER = reading('five_hour', 'allowed', FIVE_RESET, false);

  it(
    '--credits-ok is refused while no overage is recorded, so it never pre-approves the next one',
    () => {
      const r = runAt(NOW, 'quota', dir, '--credits-ok');
      expect(r.status).toBe(2);
      expect(r.stderr + r.stdout).toContain('needs an overage in use');
      run('quota', dir, NOT_OVER);
      expect(quota().creditsOk).toBeUndefined();
      expect(run('quota', dir, OVER)).toContain('notify owner: usage credits in use');
      expect(holdLine()).toContain('usage credits are off (isUsingOverage)');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '--credits-ok sets creditsOk, lifts the overage hold and writes the log line',
    () => {
      run('quota', dir, OVER);
      expect(holdLine()).toContain('usage credits are off (isUsingOverage)');
      const out = run('quota', dir, '--credits-ok');
      expect(out).toContain('meta.json');
      expect(quota().creditsOk).toBe(true);
      expect(holdLine()).toBe('quota hold: none');
      expect(logTexts()).toContain('quota credits: OK by owner');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'another overage reading keeps the credits approved; credits do not lift a time hold',
    () => {
      run('quota', dir, OVER);
      run('quota', dir, '--credits-ok');
      run('quota', dir, OVER);
      expect(holdLine()).toBe('quota hold: none');
      run('quota', dir, reading('seven_day', 'rejected', SEVEN_RESET, true));
      expect(holdLine()).toBe(
        'quota hold: no new session until 2026-12-09 21:00 (GMT-3) (seven_day rejected)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a reading with isUsingOverage false clears the hold and creditsOk and logs it; the next true holds and notifies again',
    () => {
      run('quota', dir, OVER);
      run('quota', dir, '--credits-ok');
      run('quota', dir, NOT_OVER);
      expect(quota().overage).toBe(false);
      expect(quota().creditsOk).toBeFalsy();
      expect(logTexts()).toContain('quota credits: cleared');
      expect(holdLine()).toBe('quota hold: none');
      const again = run('quota', dir, OVER);
      expect(again).toContain('notify owner: usage credits in use');
      expect(holdLine()).toBe(
        'quota hold: no new session until usage credits are off (isUsingOverage)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'an overage that ends without credits approved also lifts the hold',
    () => {
      run('quota', dir, OVER);
      expect(holdLine()).toContain('isUsingOverage');
      run('quota', dir, NOT_OVER);
      expect(holdLine()).toBe('quota hold: none');
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('(f) max_sessions in config/queue.json', () => {
  const sessionsLine = () => showLine('sessions:');

  it(
    'prints sessions: k of M with k the distinct session ids of all the rows, including a concluded one',
    () => {
      scenario();
      setConfig({ max_sessions: 5 });
      withSessions('sess_a sess_b', 'sess_b', 'sess_c');
      expect(sessionsLine()).toBe('sessions: 3 of 5');
      expect(holdLine()).toBe('quota hold: none');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'caps phases to start at M minus k phases',
    () => {
      scenario(FAN);
      run('phase', dir, '#1', 'P1=ok');
      withSessions('sess_a sess_b', 'sess_b', 'sess_c');
      expect(showLine('phases to start:')).toBe('phases to start: #1 P2, P3, P4, P5');
      setConfig({ max_sessions: 5 });
      expect(showLine('phases to start:')).toBe('phases to start: #1 P2, P3');
      setConfig({ max_sessions: 4 });
      expect(showLine('phases to start:')).toBe('phases to start: #1 P2');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'k at or above M is a session hold: nothing starts, no phase, no sync',
    () => {
      scenario(FAN);
      run('phase', dir, '#1', 'P1=ok');
      withSessions('sess_a sess_b', 'sess_b', 'sess_c');
      setConfig({ max_sessions: 3 });
      let text = showText();
      expect(lineOf(text, 'sessions:')).toBe('sessions: 3 of 3');
      expect(lineOf(text, 'quota hold:')).toBe(
        'quota hold: no new session while sessions 3 of 3',
      );
      expect(lineOf(text, START_NOW)).toBe(`${START_NOW} nenhuma`);
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: none');
      expect(lineOf(text, 'pode sincronizar:')).toBe('pode sincronizar: nenhuma');
      setConfig({ max_sessions: 2 });
      text = showText();
      expect(lineOf(text, 'quota hold:')).toBe(
        'quota hold: no new session while sessions 3 of 2',
      );
      expect(lineOf(text, 'phases to start:')).toBe('phases to start: none');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'without the key there is no sessions: line and the phases are not capped',
    () => {
      scenario(FAN);
      run('phase', dir, '#1', 'P1=ok');
      withSessions('sess_a sess_b', 'sess_b', 'sess_c');
      expect(showLine('sessions:')).toBe('');
      expect(showLine('phases to start:')).toBe('phases to start: #1 P2, P3, P4, P5');
      setConfig({ target_repo: 'owner/repo' });
      expect(showLine('sessions:')).toBe('');
      expect(showLine('phases to start:')).toBe('phases to start: #1 P2, P3, P4, P5');
      expect(holdLine()).toBe('quota hold: none');
    },
    SUBPROCESS_TIMEOUT,
  );

  describe('config-check', () => {
    function store(): string {
      const folder = path.join(root, 'store');
      const r = runAt(NOW, 'init-store', folder);
      expect(r.status, r.stderr).toBe(0);
      return folder;
    }

    function setKey(folder: string, value: unknown, present = true) {
      const file = path.join(folder, 'config', 'queue.json');
      const cfg = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      if (present) cfg.max_sessions = value;
      else delete cfg.max_sessions;
      writeFileSync(file, JSON.stringify(cfg));
    }

    it(
      'refuses 0, a non-integer, a string and a boolean with one invalid line',
      () => {
        const folder = store();
        for (const bad of [0, -1, 2.5, '3', true, null]) {
          setKey(folder, bad);
          const r = runAt(NOW, 'config-check', folder);
          expect(r.status, JSON.stringify(bad)).toBe(1);
          expect(r.stdout, JSON.stringify(bad)).toContain(
            'invalid: config/queue.json: max_sessions — must be an integer >= 1',
          );
        }
      },
      SUBPROCESS_TIMEOUT,
    );

    it(
      'accepts an integer >= 1 and the absence of the key',
      () => {
        const folder = store();
        setKey(folder, undefined, false);
        expect(runAt(NOW, 'config-check', folder).status).toBe(0);
        for (const good of [1, 3, 10]) {
          setKey(folder, good);
          const r = runAt(NOW, 'config-check', folder);
          expect(r.status, String(good)).toBe(0);
          expect(r.stdout).not.toContain('max_sessions');
        }
      },
      SUBPROCESS_TIMEOUT,
    );
  });
});

describe('(g) render-md: the Quota hold bullet of Needs Owner Attention', () => {
  const render = () => {
    const r = runAt(NOW, 'render-md', dir);
    expect(r.status, r.stderr).toBe(0);
    return r.stdout;
  };

  it(
    'adds a bullet with the text of the show line while a hold applies',
    () => {
      setQuota(reading('five_hour', 'allowed_warning', FIVE_RESET));
      const md = render();
      const heading = md.indexOf('## Needs Owner Attention');
      expect(heading).toBeGreaterThanOrEqual(0);
      const text = holdLine().slice('quota hold: '.length);
      const bullet = md.indexOf(`- **Quota hold:** ${text}`);
      expect(bullet).toBeGreaterThan(heading);
      expect(md.match(/\*\*Quota hold:\*\*/g)).toHaveLength(1);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'writes the stage hold text too, and joins several holds with "; "',
    () => {
      setQuota(reading('seven_day', 'allowed_warning', SEVEN_RESET));
      expect(render()).toContain(
        '- **Quota hold:** no new stage until 2026-12-09 21:00 (GMT-3) (seven_day allowed_warning)',
      );
      setQuota(reading('five_hour', 'rejected', FIVE_RESET, true));
      expect(render()).toContain(
        '- **Quota hold:** no new session until 13:10 (GMT-3) (five_hour rejected); ' +
          'no new stage until 2026-12-09 21:00 (GMT-3) (seven_day allowed_warning); ' +
          'no new session until usage credits are off (isUsingOverage)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'with no hold there is no bullet, and no attention section when nothing else needs it',
    () => {
      expect(render()).not.toContain('Quota hold');
      expect(render()).not.toContain('## Needs Owner Attention');
      setQuota(reading('five_hour', 'allowed', FIVE_RESET));
      expect(render()).not.toContain('Quota hold');
      expect(render()).not.toContain('## Needs Owner Attention');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'a hold that already ended leaves no bullet',
    () => {
      setQuota(reading('five_hour', 'allowed_warning', FIVE_RESET));
      const r = runAt(AFTER_FIVE_HOUR, 'render-md', dir);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).not.toContain('Quota hold');
    },
    SUBPROCESS_TIMEOUT,
  );
});
