// @vitest-environment node
// Delivery #4514, phase A1 (decisions 1 to 10): the quota times of the panel are in GMT-3 (`HH:MM` when it is today in
// GMT-3, `YYYY-MM-DD HH:MM` otherwise, always followed by the zone marker), the stage hold of an `allowed_warning` window
// of a type other than `five_hour` is opt-in (`quota_stage_hold` of `config/queue.json`), and `render-md` shows the
// 5-hour indicator.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { painel } from '../support/painel';

// 12:04 of 2026-12-06 in GMT-3.
const NOW = '2026-12-06T15:04:00Z';
const TIMEOUT = 30_000;
const NO_WORD = 'n\u00e3o';
const STARTED = 'em andamento';

// 1796573400 = 2026-12-06T16:10:00Z (13:10 GMT-3, today); 1796860800 = 2026-12-10T00:00:00Z (2026-12-09 21:00 GMT-3);
// 1797177600 = 2026-12-13T16:00:00Z (2026-12-13 13:00 GMT-3); 1796564400 = 2026-12-06T13:40:00Z (10:40 GMT-3, past).
const FIVE_RESET = 1796573400;
const SEVEN_RESET = 1796860800;
const SEVEN_LATER = 1797177600;
const FIVE_PAST = 1796564400;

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

function reading(type: string, status: string, resetsAt: number, overage = false) {
  return JSON.stringify({
    rateLimitType: type,
    status,
    resetsAt,
    isUsingOverage: overage,
  });
}

function lineOf(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

const showText = (now = NOW) => runAt(now, 'show', dir).stdout;
const showLine = (prefix: string, now = NOW) => lineOf(showText(now), prefix);

function setConfig(config: Record<string, unknown>) {
  mkdirSync(path.join(root, 'config'), { recursive: true });
  writeFileSync(path.join(root, 'config', 'queue.json'), JSON.stringify(config));
}

function ficha(toca: string): string {
  return `dep=nenhuma | nivel=impact: low | mcp=${NO_WORD} | schema=${NO_WORD} | formato=${NO_WORD} | toca=${toca} | fases=X1:#11:high`;
}

// #1 is running; #2 is free to start (`começar agora: #2`).
function scenario() {
  run('start', dir, '--paralelo', '4');
  run(
    'row',
    dir,
    '#1',
    'title=Stage #1',
    `plan=${ficha('src/a.ts')}`,
    `status=${STARTED}`,
    'stage=Fases',
    `started=${NOW}`,
  );
  run('row', dir, '#2', 'title=Stage #2', `plan=${ficha('src/b.ts')}`);
}

function renderMd(now = NOW): string {
  const r = runAt(now, 'render-md', dir);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'quota-stage-hold-'));
  dir = path.join(root, 'state');
  mkdirSync(dir);
  run('init', dir);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the quota times are in GMT-3 (decision 1)', () => {
  it(
    'the quota line: today as HH:MM, another day dated, the read time and a past reset',
    () => {
      run('quota', dir, reading('five_hour', 'allowed', FIVE_RESET));
      run('quota', dir, reading('seven_day', 'allowed', SEVEN_LATER));
      expect(showLine('quota:')).toBe(
        'quota: five_hour allowed until 13:10 (GMT-3); ' +
          'seven_day allowed until 2026-12-13 13:00 (GMT-3) (read 12:04 GMT-3)',
      );
      expect(showLine('quota:', '2026-12-06T16:11:00Z')).toContain(
        'five_hour reset at 13:10 (GMT-3)',
      );
      expect(showLine('quota:', '2026-12-07T16:11:00Z')).toContain(
        'five_hour reset at 2026-12-06 13:10 (GMT-3)',
      );
      expect(showLine('quota:', '2026-12-07T16:11:00Z')).toContain(
        '(read 2026-12-06 12:04 GMT-3)',
      );
    },
    TIMEOUT,
  );

  it(
    'the wake-up line, the hold line and the vagas reason',
    () => {
      setConfig({ quota_stage_hold: true });
      scenario();
      run('quota', dir, reading('seven_day', 'allowed_warning', SEVEN_RESET));
      run('quota', dir, '--wakeup', 'trig_1', '--at', '2026-12-06T16:12:00Z');
      const out = showText();
      expect(lineOf(out, 'quota wake-up:')).toBe(
        'quota wake-up: trig_1 at 13:12 (GMT-3)',
      );
      expect(lineOf(out, 'quota hold:')).toBe(
        'quota hold: no new stage until 2026-12-09 21:00 (GMT-3) (seven_day allowed_warning)',
      );
      expect(out).toContain('quota hold until 2026-12-09 21:00 (GMT-3)');
      expect(lineOf(out, 'quota:')).not.toMatch(/\d\dZ/u);
    },
    TIMEOUT,
  );

  it(
    'the render-md bullet carries the GMT-3 text of the hold',
    () => {
      setConfig({ quota_stage_hold: true });
      run('quota', dir, reading('seven_day', 'allowed_warning', SEVEN_RESET));
      expect(renderMd()).toContain(
        '- **Quota hold:** no new stage until 2026-12-09 21:00 (GMT-3) (seven_day allowed_warning)',
      );
    },
    TIMEOUT,
  );

  it(
    'the quota pauses line keeps the marker inside its parenthesis',
    () => {
      scenario();
      run('row', dir, '#1', 'child=alpha', `childAt=${NOW}`);
      run('row', dir, '#1', 'wait=quota: until 2026-12-06T16:30:00Z', 'waitChild=alpha');
      expect(showLine('quota pauses:')).toBe(
        'quota pauses: #1 alpha (until 13:30 GMT-3)',
      );
      run('row', dir, '#1', 'wait=quota: until 2026-12-07T16:30:00Z', 'waitChild=alpha');
      expect(showLine('quota pauses:')).toBe(
        'quota pauses: #1 alpha (until 2026-12-07 13:30 GMT-3)',
      );
    },
    TIMEOUT,
  );

  it(
    'notify owner: is dated and in GMT-3 only',
    () => {
      setConfig({ quota_stage_hold: true });
      const out = run('quota', dir, reading('seven_day', 'allowed_warning', SEVEN_RESET));
      expect(lineOf(out, 'notify owner:')).toBe(
        'notify owner: quota hold — no new stage until 2026-12-09 21:00 (GMT-3) because seven_day allowed_warning',
      );
    },
    TIMEOUT,
  );
});

describe('quota_stage_hold (decisions 3 to 6)', () => {
  const warn = () =>
    run('quota', dir, reading('seven_day', 'allowed_warning', SEVEN_RESET));

  it(
    'off by default: no stage hold, a free candidate starts, no notice, no bullet',
    () => {
      scenario();
      const out = warn();
      expect(out).not.toContain('notify owner:');
      const shown = showText();
      expect(lineOf(shown, 'quota hold:')).toBe('quota hold: none');
      expect(lineOf(shown, 'quota:')).toContain(
        'seven_day allowed_warning until 2026-12-09 21:00 (GMT-3)',
      );
      expect(lineOf(shown, 'começar agora:')).toContain('#2');
      expect(shown).not.toContain('quota hold until');
      expect(renderMd()).not.toContain('Quota hold');
    },
    TIMEOUT,
  );

  it(
    'on: the stage hold, the vagas reason, the bullet and one notice',
    () => {
      setConfig({ quota_stage_hold: true });
      scenario();
      expect(warn()).toContain('notify owner:');
      expect(warn()).not.toContain('notify owner:');
      const shown = showText();
      expect(lineOf(shown, 'quota hold:')).toContain('no new stage until');
      expect(lineOf(shown, 'começar agora:')).toContain('nenhuma');
      expect(renderMd()).toContain('- **Quota hold:** no new stage until');
    },
    TIMEOUT,
  );

  it(
    'a false value, or a missing key, counts as off',
    () => {
      setConfig({ quota_stage_hold: false });
      warn();
      expect(showLine('quota hold:')).toBe('quota hold: none');
    },
    TIMEOUT,
  );

  it(
    'the session holds stay on with the setting off',
    () => {
      scenario();
      run('quota', dir, reading('five_hour', 'allowed_warning', FIVE_RESET));
      expect(showLine('quota hold:')).toBe(
        'quota hold: no new session until 13:10 (GMT-3) (five_hour allowed_warning)',
      );
      run('quota', dir, reading('seven_day', 'rejected', SEVEN_RESET));
      expect(showLine('quota hold:')).toContain(
        'no new session until 2026-12-09 21:00 (GMT-3) (seven_day rejected)',
      );
      run('quota', dir, reading('seven_day', 'paused', SEVEN_RESET));
      expect(showLine('quota hold:')).toContain('(seven_day paused)');
      run('quota', dir, reading('seven_day', 'allowed', SEVEN_RESET, true));
      expect(showLine('quota hold:')).toContain('usage credits are off');
    },
    TIMEOUT,
  );

  it(
    'config-check refuses a non-boolean and accepts true, false or no key',
    () => {
      const store = path.join(root, 'store');
      run('init-store', store);
      const file = path.join(store, 'config', 'queue.json');
      const base = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      writeFileSync(file, JSON.stringify({ ...base, quota_stage_hold: 'yes' }));
      const bad = runAt(NOW, 'config-check', store);
      expect(bad.status).not.toBe(0);
      expect(bad.stdout + bad.stderr).toMatch(/quota_stage_hold.*must be a boolean/u);
      for (const extra of [{ quota_stage_hold: true }, { quota_stage_hold: false }, {}]) {
        writeFileSync(file, JSON.stringify({ ...base, ...extra }));
        const ok = runAt(NOW, 'config-check', store);
        expect(ok.status, ok.stdout + ok.stderr).toBe(0);
      }
    },
    TIMEOUT,
  );
});

describe('the 5-hour indicator of render-md (decision 8)', () => {
  const INDICATOR = '> ⏳ **Waiting for the 5-hour window**';

  it(
    'a five_hour hold: one line right under the title, before the status',
    () => {
      run('quota', dir, reading('five_hour', 'allowed_warning', FIVE_RESET));
      const md = renderMd();
      expect(md.split('\n').slice(0, 4)).toEqual([
        '# Development Queue',
        '',
        `${INDICATOR} — resumes at 13:10 (GMT-3)`,
        '',
      ]);
      expect(md.indexOf(INDICATOR)).toBeLessThan(md.indexOf('- **Status:**'));
    },
    TIMEOUT,
  );

  it(
    'a pause ending within 5 hours counts, with the plural; a later one does not',
    () => {
      scenario();
      run('row', dir, '#1', 'child=alpha', `childAt=${NOW}`);
      run('row', dir, '#1', 'wait=quota: until 2026-12-06T16:30:00Z', 'waitChild=alpha');
      expect(renderMd()).toContain(
        `${INDICATOR} — resumes at 13:30 (GMT-3); 1 session paused`,
      );
      run('row', dir, '#2', 'child=beta', `childAt=${NOW}`, 'status=em andamento');
      run('row', dir, '#2', 'wait=quota: until 2026-12-06T18:00:00Z', 'waitChild=beta');
      expect(renderMd()).toContain(
        `${INDICATOR} — resumes at 15:00 (GMT-3); 2 sessions paused`,
      );
      run('row', dir, '#1', 'wait=');
      run('row', dir, '#2', 'wait=quota: until 2026-12-07T18:00:00Z', 'waitChild=beta');
      expect(renderMd()).not.toContain(INDICATOR);
    },
    TIMEOUT,
  );

  it(
    'a five_hour hold together with a pause is one line with the latest end',
    () => {
      scenario();
      run('quota', dir, reading('five_hour', 'rejected', FIVE_RESET));
      run('row', dir, '#1', 'child=alpha', `childAt=${NOW}`);
      run('row', dir, '#1', 'wait=quota: until 2026-12-06T17:00:00Z', 'waitChild=alpha');
      const md = renderMd();
      expect(md.match(/Waiting for the 5-hour window/g)).toHaveLength(1);
      expect(md).toContain(`${INDICATOR} — resumes at 14:00 (GMT-3); 1 session paused`);
    },
    TIMEOUT,
  );

  it(
    'with no five_hour hold and no pause there is no line',
    () => {
      expect(renderMd()).not.toContain('5-hour');
      run('quota', dir, reading('five_hour', 'allowed', FIVE_RESET));
      run('quota', dir, reading('seven_day', 'allowed_warning', SEVEN_RESET));
      expect(renderMd()).not.toContain('5-hour');
      // The five_hour hold has ended.
      run('quota', dir, reading('five_hour', 'allowed_warning', FIVE_PAST));
      expect(renderMd()).not.toContain('5-hour');
    },
    TIMEOUT,
  );
});
