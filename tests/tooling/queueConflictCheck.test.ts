// @vitest-environment node
// Phase FC3 (stage #4097, decisions 9 and 12): `check conflicts:`. The panel itself lists every pair of stages and every shared citation
// the coordinator's classifier must check (a candidate held only by file, `show` and the outputs of `apply`, `row` and `merged`), never
// one it cannot free and never again a pair already judged `real` (or still being checked); and the `freed` field of a row that started
// because of a marker or a release.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-04T10:00:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const C = 'tests/x.test.ts';
const D = 'tests/y.test.ts';
const E = 'tests/z.test.ts';
// The script's frozen output words, written with escapes so the file holds no Portuguese text.
const NO = `n${String.fromCharCode(0xe3)}o`;
const RUNNING = 'em andamento';
const DONE = `conclu${String.fromCharCode(0xed)}da`;
const REFUSED = 'recusada';
const CHECK_LINE = 'check conflicts:';
const STARTS_LINE = `come${String.fromCharCode(0xe7)}ar agora:`;

type Entry = { free?: string[]; real?: string[]; checkingAt?: string };

let dir = '';

function runAt(now: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', now, ...args], { encoding: 'utf8' });
}

function run(...args: string[]): string {
  const r = runAt(NOW, ...args);
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

const line = (text: string, prefix: string): string =>
  text.split('\n').find((l) => l.startsWith(prefix)) ?? '';

const checkLine = (now = NOW): string => {
  const r = runAt(now, 'show', dir);
  if (r.status !== 0) throw new Error(r.stderr);
  return line(r.stdout, CHECK_LINE);
};

type Ficha = { dep?: string; formato?: string; schema?: string };

function ficha(toca: string, o: Ficha = {}): string {
  return [
    `dep=${o.dep ?? 'nenhuma'}`,
    'nivel=impact: low',
    `mcp=${NO}`,
    `schema=${o.schema ?? NO}`,
    `formato=${o.formato ?? NO}`,
    `toca=${toca}`,
  ].join(' | ');
}

function stage(issue: string, toca: string, o: Ficha = {}, ...extra: string[]) {
  run('row', dir, issue, `title=Stage ${issue}`, `plan=${ficha(toca, o)}`, ...extra);
}

// A started stage in the `Fases` step: it never opens the early start, so a file in common holds a candidate.
function started(issue: string, toca: string, o: Ficha = {}, ...extra: string[]) {
  stage(issue, toca, o, `status=${RUNNING}`, `started=${NOW}`, 'stage=Fases', ...extra);
}

const pair = (a: string, b: string, ...rest: string[]) => run('pair', dir, a, b, ...rest);

const meta = (): { conflictPairs?: Record<string, Entry> } =>
  (
    JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')) as Array<{
      conflictPairs?: Record<string, Entry>;
    }>
  )[0] ?? {};

const queueRow = (issue: string): Record<string, string> =>
  (
    JSON.parse(readFileSync(path.join(dir, 'queue.json'), 'utf8')) as Array<
      Record<string, string>
    >
  ).find((r) => r.issue === issue) ?? {};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'conflict-check-'));
  run('init', dir);
  run('start', dir, '--paralelo', '4');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py show — check conflicts: (FC3, #4097)', () => {
  it(
    '(a) none with no candidate held by file: also one held by dep, hold, the exclusive stage or full slots',
    () => {
      expect(checkLine()).toBe(`${CHECK_LINE} none`);

      started('#10', C);
      stage('#20', D, { dep: '#99' });
      expect(checkLine()).toBe(`${CHECK_LINE} none`);

      stage('#21', C, {}, 'hold=waiting for the owner');
      expect(checkLine()).toBe(`${CHECK_LINE} none`);

      stage('#22', C, {}, 'exclusive=sim');
      expect(checkLine()).toBe(`${CHECK_LINE} none`);

      // full slots: one slot, taken by a running stage, and a candidate on another file
      const full = mkdtempSync(path.join(tmpdir(), 'conflict-check-full-'));
      try {
        run('init', full);
        run('start', full, '--paralelo', '1');
        run('row', full, '#1', `plan=${ficha(C)}`, `status=${RUNNING}`, `started=${NOW}`);
        run('row', full, '#2', `plan=${ficha(D)}`);
        const shown = run('show', full);
        expect(line(shown, 'vagas:')).toContain('#2 ');
        expect(line(shown, CHECK_LINE)).toBe(`${CHECK_LINE} none`);
      } finally {
        rmSync(full, { recursive: true, force: true });
      }
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(b) a candidate held by one stage lists every shared counted citation, not only the one vagas: names',
    () => {
      started('#10', `${C},${D},src/i18n/en-US.ts,changelog/x.md,${E} (append)`);
      stage('#20', `${C},${D},src/i18n/en-US.ts,changelog/x.md,${E} (append)`);
      expect(checkLine()).toBe(`${CHECK_LINE} #20 with #10: ${C}, ${D}`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(b) a candidate that conflicts with two started stages lists both pairs in queue order; two candidates are separated by a semicolon',
    () => {
      started('#10', C);
      started('#11', D);
      stage('#20', `${D},${C}`);
      stage('#30', E);
      started('#12', E);
      expect(checkLine()).toBe(
        `${CHECK_LINE} #20 with #10: ${C}; #20 with #11: ${D}; #30 with #12: ${E}`,
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(c) a pair excluded by decision 5 is not listed: a common format family, an unknown format, both schemas',
    () => {
      started('#10', C, { formato: 'spec' });
      stage('#20', C, { formato: 'spec' });
      expect(checkLine()).toBe(`${CHECK_LINE} none`);

      started('#11', D);
      stage('#21', D, { formato: '?' });
      expect(checkLine()).toBe(`${CHECK_LINE} none`);

      started('#12', E, { schema: 'sim' });
      stage('#22', E, { schema: 'sim' });
      expect(checkLine()).toBe(`${CHECK_LINE} none`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(c) a candidate with one pair it cannot free is not listed at all, the other pair included',
    () => {
      started('#10', C);
      started('#11', D, { formato: 'spec' });
      stage('#20', `${C},${D}`, { formato: 'spec' });
      expect(checkLine()).toBe(`${CHECK_LINE} none`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(c) a ? on either side and an exclusive stage on either side are not listed',
    () => {
      started('#10', '?');
      stage('#20', C);
      expect(line(run('show', dir), 'vagas:')).toContain('#20 arquivo ? com #10');
      expect(checkLine()).toBe(`${CHECK_LINE} none`);
      run('row', dir, '#10', `status=${DONE}`);

      started('#11', D, {}, 'exclusive=sim');
      stage('#21', D);
      expect(checkLine()).toBe(`${CHECK_LINE} none`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(d) verdicts: a free citation leaves only the others, a real one leaves the pair out',
    () => {
      started('#10', `${C},${D}`);
      stage('#20', `${C},${D}`);
      expect(checkLine()).toBe(`${CHECK_LINE} #20 with #10: ${C}, ${D}`);
      pair('#20', '#10', `free=${C}`, 'evidence=only new cases');
      expect(checkLine()).toBe(`${CHECK_LINE} #20 with #10: ${D}`);
      pair('#20', '#10', `real=${D}`, 'evidence=same helper');
      expect(checkLine()).toBe(`${CHECK_LINE} none`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(d) a real verdict on one pair leaves only that pair out; a pair with no verdict is still listed',
    () => {
      started('#10', C);
      started('#11', D);
      stage('#20', `${C},${D}`);
      pair('#20', '#10', `real=${C}`, 'evidence=same helper');
      expect(checkLine()).toBe(`${CHECK_LINE} #20 with #11: ${D}`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(d) --checking leaves the pair out for 60 minutes and it is listed again after them',
    () => {
      started('#10', C);
      stage('#20', C);
      pair('#20', '#10', '--checking');
      expect(meta().conflictPairs?.['#10 #20']?.checkingAt).toBe(NOW);
      expect(checkLine()).toBe(`${CHECK_LINE} none`);
      expect(checkLine('2026-12-04T10:59:00Z')).toBe(`${CHECK_LINE} none`);
      expect(checkLine('2026-12-04T11:00:00Z')).toBe(`${CHECK_LINE} #20 with #10: ${C}`);
      expect(checkLine('2026-12-04T13:00:00Z')).toBe(`${CHECK_LINE} #20 with #10: ${C}`);
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('painel.py — where check conflicts: is printed (FC3, #4097)', () => {
  it(
    '(e) apply, a lone row that writes stage or status, and merged print the line when it is not none, and nothing when it is',
    () => {
      started('#10', C);
      stage('#20', C);

      const batch = (input: string) =>
        spawnSync('python3', [SCRIPT, '--now', NOW, 'apply', dir, '-'], {
          encoding: 'utf8',
          input,
        });
      const applied = batch('log "a cycle"\n');
      expect(applied.status, applied.stderr).toBe(0);
      expect(line(applied.stdout, CHECK_LINE)).toBe(`${CHECK_LINE} #20 with #10: ${C}`);

      // the line comes with the starts line of the same output, after it
      stage('#30', D);
      const lone = run('row', dir, '#10', 'step=Fases');
      expect(lone).not.toContain(CHECK_LINE); // no stage or status written
      const written = run('row', dir, '#10', 'stage=Fases');
      expect(line(written, CHECK_LINE)).toBe(`${CHECK_LINE} #20 with #10: ${C}`);
      expect(written.indexOf(STARTS_LINE)).toBeLessThan(written.indexOf(CHECK_LINE));
      const status = run('row', dir, '#10', `status=${RUNNING}`);
      expect(line(status, CHECK_LINE)).toBe(`${CHECK_LINE} #20 with #10: ${C}`);

      const merged = run('merged', dir, '#77');
      expect(line(merged, CHECK_LINE)).toBe(`${CHECK_LINE} #20 with #10: ${C}`);

      // nothing to check: nothing is printed
      pair('#20', '#10', `real=${C}`, 'evidence=same helper');
      expect(batch('log "again"\n').stdout).not.toContain(CHECK_LINE);
      expect(run('row', dir, '#10', `status=${RUNNING}`)).not.toContain(CHECK_LINE);
      expect(run('merged', dir, '#78')).not.toContain(CHECK_LINE);
    },
    SUBPROCESS_TIMEOUT,
  );
});

describe('painel.py — the freed field (FC3, #4097, decision 12)', () => {
  it(
    '(f) a candidate freed by a marker and by a release gets freed with both, stamped in the write that starts it',
    () => {
      started('#10', `${C} (append)`);
      started('#11', D);
      stage('#20', `${C},${D}`);
      // marker on #10's side frees C; D is held by #11 until a verdict frees it
      expect(line(run('show', dir), 'vagas:')).toContain(`#20 arquivo ${D} com #11`);
      pair('#20', '#11', `free=${D}`, 'evidence=another rule block');
      expect(line(run('show', dir), STARTS_LINE)).toBe(`${STARTS_LINE} #20`);

      run('row', dir, '#20', `status=${RUNNING}`, `started=${NOW}`, 'stage=Fases');
      expect(queueRow('#20').freed).toBe(`#10:${C}:append #11:${D}:pair`);

      const shown = run('show', dir, '#20');
      expect(shown).toContain(`freed: #10:${C}:append #11:${D}:pair`);
      expect(shown).toContain(`pair with #11`);
      expect(shown).toContain(`free ${D}`);
      expect(shown).toContain('another rule block');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(f) a candidate that conflicts with nothing gets no freed; freed by hand is refused unless empty; reentra clears it',
    () => {
      stage('#30', C);
      run('row', dir, '#30', `status=${RUNNING}`, `started=${NOW}`, 'stage=Fases');
      expect(queueRow('#30').freed ?? '').toBe('');
      expect(run('show', dir, '#30')).not.toContain('freed:');

      const bad = runAt(NOW, 'row', dir, '#30', 'freed=#1:tests/a.ts:append');
      expect(bad.status).toBe(2);
      expect(bad.stderr).toContain('freed');
      expect(runAt(NOW, 'row', dir, '#30', 'freed=').status).toBe(0);

      started('#10', `${C} (append)`);
      stage('#40', C);
      run('row', dir, '#40', `status=${RUNNING}`, `started=${NOW}`, 'stage=Fases');
      expect(queueRow('#40').freed).toBe(`#10:${C}:append`);
      run('row', dir, '#40', `status=${REFUSED}`);
      run('reentra', dir, '#40', 'kind=etapa', `plan=${ficha(D)}`);
      expect(queueRow('#40').freed ?? '').toBe('');
    },
    SUBPROCESS_TIMEOUT,
  );
  it(
    '(f) no freed from a started stage with toca=? (it still holds), and none when the plan is rewritten in the same write',
    () => {
      started('#10', '?');
      stage('#20', `${C} (append)`);
      run('row', dir, '#20', `status=${RUNNING}`, `started=${NOW}`, 'stage=Fases');
      expect(queueRow('#20').freed ?? '').toBe('');

      started('#11', `${D} (append)`);
      stage('#21', D);
      run(
        'row',
        dir,
        '#21',
        `plan=${ficha(`${D},${E}`)}`,
        `status=${RUNNING}`,
        `started=${NOW}`,
        'stage=Fases',
      );
      expect(queueRow('#21').freed ?? '').toBe('');
    },
    SUBPROCESS_TIMEOUT,
  );
});
