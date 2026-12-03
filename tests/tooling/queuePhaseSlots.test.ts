// @vitest-environment node
// Phase PP2 (stage #3536): `phases to start:` with the phase slots per stage and overall, the guards of decision 8 and `waitChild`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-02T10:00:00Z';
const OLD = '2026-12-02T09:00:00Z'; // 60 min before NOW
const TIMEOUT = 30_000;
const NA = 'n\u00e3o';
const STARTED = 'em andamento';

type Row = Record<string, unknown>;

let dir = '';

function run(args: string[], input?: string) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    input,
  });
}

function ok(...args: string[]): string {
  const r = run(args);
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function queue(): Row[] {
  return JSON.parse(readFileSync(path.join(dir, 'queue.json'), 'utf8')) as Row[];
}

function row(issue: string): Row {
  const r = queue().find((x) => x.issue === issue);
  if (!r) throw new Error(`${issue} is not in the queue`);
  return r;
}

function ficha(fases: string, toca = 'src/a.ts'): string {
  return `dep=nenhuma | nivel=impact: low | mcp=${NA} | schema=${NA} | formato=${NA} | toca=${toca} | fases=${fases}`;
}

// P1 first, P2 and P3 after P1, P4 after both: the diamond of decision 3.
const DIAMOND = 'P1:#11:high:-,P2:#12:medium:P1,P3:#13:medium:P1,P4:#14:high:P2+P3';
// Four independent phases after P1.
const FAN = 'P1:#1:high:-,P2:#2:high:P1,P3:#3:high:P1,P4:#4:high:P1,P5:#5:high:P1';
// A ficha written before this stage: no fourth parts, one phase at a time.
const OLD_FICHA = 'P1:#11:high,P2:#12:medium,P3:#13:medium';

function stage(issue: string, fases: string, ...extra: string[]) {
  ok(
    'row',
    dir,
    issue,
    `title=Stage ${issue}`,
    `plan=${ficha(fases)}`,
    `status=${STARTED}`,
    'stage=Fases',
    `started=${NOW}`,
    ...extra,
  );
}

function phase(issue: string, ...pairs: string[]) {
  return run(['phase', dir, issue, ...pairs]);
}

function line(prefix: string): string {
  return (
    ok('show', dir)
      .split('\n')
      .find((l) => l.startsWith(prefix)) ?? ''
  );
}

const toStart = () => line('phases to start:');

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-phase-slots-'));
  ok('init', dir);
  ok('start', dir, '--paralelo', '2');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py — phases to start (PP2)', () => {
  it(
    '(a) follows the After graph: P1, then P2 and P3, then P4, then all merged',
    () => {
      stage('#5', DIAMOND);
      expect(toStart()).toBe('phases to start: #5 P1');
      phase('#5', 'P1=ok');
      expect(toStart()).toBe('phases to start: #5 P2, P3');
      phase('#5', 'P2=open', 'P3=open');
      expect(toStart()).toBe('phases to start: none');
      phase('#5', 'P2=ok');
      expect(toStart()).toBe('phases to start: none');
      phase('#5', 'P3=ok');
      expect(toStart()).toBe('phases to start: #5 P4');
      phase('#5', 'P4=ok');
      expect(toStart()).toBe('phases to start: #5 all merged');
    },
    TIMEOUT,
  );

  it(
    '(b) a ficha without fourth parts lists one phase at a time, as before',
    () => {
      stage('#5', OLD_FICHA);
      expect(toStart()).toBe('phases to start: #5 P1');
      phase('#5', 'P1=ok');
      expect(toStart()).toBe('phases to start: #5 P2');
      phase('#5', 'P2=open');
      expect(toStart()).toBe('phases to start: none');
    },
    TIMEOUT,
  );

  it(
    '(c) the per-stage cap: --phase-slots 1 and 2',
    () => {
      stage('#5', FAN);
      phase('#5', 'P1=ok');
      ok('start', dir, '--phase-slots', '1');
      expect(toStart()).toBe('phases to start: #5 P2');
      ok('start', dir, '--phase-slots', '2');
      expect(toStart()).toBe('phases to start: #5 P2, P3');
      phase('#5', 'P2=open');
      expect(toStart()).toBe('phases to start: #5 P3');
    },
    TIMEOUT,
  );

  it(
    '(c) the overall cap counts every open item (CL, SM, VR) of the started rows, in queue order',
    () => {
      // paralelo 2 x phase-slots 2 = 4 open at once.
      stage('#5', FAN);
      phase('#5', 'P1=ok', 'P2=open'); // 1 open, one free slot in the stage
      stage('#6', FAN);
      phase('#6', 'P1=ok', 'CL1=open', 'VR=open'); // 2 open, no free slot in the stage
      stage('#7', FAN);
      phase('#7', 'P1=ok');
      // 3 open overall: one left, and #5 comes first in the queue.
      expect(toStart()).toBe('phases to start: #5 P3');
      // With SM1 open in #6 the overall count is 4: nothing is left for anyone.
      phase('#6', 'SM1=open');
      expect(toStart()).toBe('phases to start: none');
    },
    TIMEOUT,
  );

  it(
    '(d) lists no phase for a row with an SM open, waiting for the owner, via-rapida, in Testador or with an incomplete ficha',
    () => {
      stage('#1', OLD_FICHA);
      phase('#1', 'SM1=open');
      stage('#2', OLD_FICHA, 'status=esperando dono');
      stage('#3', OLD_FICHA, 'kind=via-rapida');
      ok(
        'row',
        dir,
        '#4',
        `plan=${ficha('P1:#1:high:-,P2:#2:high:P1')}`,
        `status=${STARTED}`,
        'stage=Testador',
        'phases=P1:ok|P2:ok',
      );
      ok(
        'row',
        dir,
        '#5',
        `plan=${ficha(OLD_FICHA, '?')}`,
        `status=${STARTED}`,
        'stage=Fases',
      );
      expect(toStart()).toBe('phases to start: none');
      // The same stage without the obstacle would start P1.
      ok('row', dir, '#2', `status=${STARTED}`);
      expect(toStart()).toBe('phases to start: #2 P1');
    },
    TIMEOUT,
  );

  it(
    '(e) show prints none, and the row line ends with the open phases',
    () => {
      expect(toStart()).toBe('phases to start: none');
      stage('#5', DIAMOND);
      phase('#5', 'P1=ok', 'P2=open', 'P3=open');
      const text = ok('show', dir);
      const rowLine = text.split('\n').find((l) => l.startsWith('  #5 Fases')) ?? '';
      expect(rowLine.endsWith(' · open: P2, P3')).toBe(true);
      phase('#5', 'P2=ok', 'P3=ok');
      const after = ok('show', dir)
        .split('\n')
        .find((l) => l.startsWith('  #5 Fases'));
      expect(after).not.toContain('open:');
    },
    TIMEOUT,
  );

  it(
    '(f) apply, a lone row with stage or status, and a lone phase print the line only when it is not none',
    () => {
      ok('row', dir, '#5', `plan=${ficha(DIAMOND)}`, 'title=Stage');
      const applied = run(
        ['apply', dir, '-'],
        `row #5 "status=${STARTED}" stage=Fases\n`,
      );
      expect(applied.status).toBe(0);
      expect(applied.stdout).toContain('phases to start: #5 P1');
      // A write that is neither stage nor status stays silent.
      expect(ok('row', dir, '#5', 'step=reading')).not.toContain('phases to start:');
      // A lone row that writes stage or status prints it.
      expect(ok('row', dir, '#5', 'stage=Fases')).toContain('phases to start: #5 P1');
      expect(ok('row', dir, '#5', `status=${STARTED}`)).toContain(
        'phases to start: #5 P1',
      );
      // A lone phase prints it when it is not none.
      expect(phase('#5', 'P1=ok').stdout).toContain('phases to start: #5 P2, P3');
      expect(phase('#5', 'P2=open', 'P3=open').stdout).not.toContain('phases to start:');
    },
    TIMEOUT,
  );
});

describe('painel.py — the guards of decision 8 (PP2)', () => {
  it(
    '(g) phase open is refused while an After is not ok, nothing written',
    () => {
      stage('#5', DIAMOND);
      const before = row('#5').phases;
      const r = phase('#5', 'P4=open');
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('P4');
      expect(row('#5').phases).toBe(before);
      phase('#5', 'P1=ok', 'P2=ok');
      expect(phase('#5', 'P4=open').status).toBe(2); // P3 is still todo
      expect(row('#5').phases).toBe('P1:ok|P2:ok|P3:todo|P4:todo');
      phase('#5', 'P3=ok');
      expect(phase('#5', 'P4=open').status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    '(g) the call’s own changes count, CL is not checked, and a ficha without fourth parts is not checked',
    () => {
      stage('#5', DIAMOND);
      expect(phase('#5', 'P1=ok', 'P2=open').status).toBe(0);
      expect(phase('#5', 'CL1=open').status).toBe(0);
      expect(phase('#5', 'SM1=open', 'VR=open').status).toBe(0);
      stage('#6', OLD_FICHA);
      expect(phase('#6', 'P3=open').status).toBe(0); // P2 is todo, as today
    },
    TIMEOUT,
  );

  it(
    '(g) stage Testador and Fechamento are refused while a plan phase is open, or todo with fourth parts',
    () => {
      stage('#5', DIAMOND);
      phase('#5', 'P1=ok', 'P2=open');
      for (const st of ['Testador', 'Fechamento']) {
        const r = run(['row', dir, '#5', `stage=${st}`]);
        expect(r.status).toBe(2);
        expect(r.stderr).toContain('P2');
        expect(row('#5').stage).toBe('Fases');
      }
      phase('#5', 'P2=ok'); // P3 and P4 are still todo
      expect(run(['row', dir, '#5', 'stage=Testador']).status).toBe(2);
      phase('#5', 'P3=ok', 'P4=ok');
      expect(run(['row', dir, '#5', 'stage=Testador']).status).toBe(0);
      expect(run(['row', dir, '#5', 'stage=Fechamento']).status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    '(g) esperando entrega is refused while a plan phase is not merged',
    () => {
      stage('#5', DIAMOND);
      phase('#5', 'P1=ok', 'P2=open');
      const r = run(['row', dir, '#5', 'status=esperando entrega']);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('P2');
      expect(row('#5').status).toBe(STARTED);
    },
    TIMEOUT,
  );

  it(
    '(g) a ficha without fourth parts moves on with todo phases, but not with an open one',
    () => {
      stage('#6', OLD_FICHA);
      expect(run(['row', dir, '#6', 'stage=Testador']).status).toBe(0);
      stage('#7', OLD_FICHA);
      phase('#7', 'P1=open');
      expect(run(['row', dir, '#7', 'stage=Testador']).status).toBe(2);
    },
    TIMEOUT,
  );
});

describe('painel.py — waitChild (PP2, decision 9)', () => {
  const LATE = ['child=s1 s2', `childAt=${OLD}`, 'wait=question'];

  it(
    '(h) must be one of the children',
    () => {
      stage('#5', OLD_FICHA, ...LATE);
      const bad = run(['row', dir, '#5', 'waitChild=s3']);
      expect(bad.status).toBe(2);
      expect(bad.stderr).toContain('waitChild');
      expect(run(['row', dir, '#5', 'waitChild=s1']).status).toBe(0);
      expect(row('#5').waitChild).toBe('s1');
    },
    TIMEOUT,
  );

  it(
    '(h) a child write that keeps waitChild keeps wait; one that drops it clears both',
    () => {
      stage('#5', OLD_FICHA, ...LATE, 'waitChild=s1');
      ok('row', dir, '#5', 'child=s1 s3');
      expect(row('#5').wait).toBe('question');
      expect(row('#5').waitChild).toBe('s1');
      ok('row', dir, '#5', 'child=s3');
      expect(row('#5').wait).toBe('');
      expect(row('#5').waitChild).toBe('');
    },
    TIMEOUT,
  );

  it(
    '(h) a child write that also sets waitChild keeps both',
    () => {
      stage('#5', OLD_FICHA, 'child=s1', `childAt=${OLD}`, 'wait=question');
      ok('row', dir, '#5', 'child=s1 s2', 'waitChild=s1');
      expect(row('#5').wait).toBe('question');
      expect(row('#5').waitChild).toBe('s1');
    },
    TIMEOUT,
  );

  it(
    '(h) a child write with a new wait drops a waitChild that left child',
    () => {
      stage('#5', OLD_FICHA, ...LATE, 'waitChild=s1');
      ok('row', dir, '#5', 'child=s3', 'wait=CI stuck');
      expect(row('#5').wait).toBe('CI stuck');
      expect(row('#5').waitChild).toBe('');
    },
    TIMEOUT,
  );

  it(
    '(h) an explicit waitChild with an empty wait is refused, not discarded',
    () => {
      stage('#5', OLD_FICHA, ...LATE);
      const bad = run(['row', dir, '#5', 'wait=', 'waitChild=s1']);
      expect(bad.status).toBe(2);
      expect(bad.stderr).toContain('waitChild needs a wait');
    },
    TIMEOUT,
  );

  it(
    '(h) a child write without waitChild clears wait, as before',
    () => {
      stage('#5', OLD_FICHA, ...LATE);
      ok('row', dir, '#5', 'child=s1 s2 s3');
      expect(row('#5').wait).toBe('');
    },
    TIMEOUT,
  );

  it(
    '(h) wait= clears waitChild',
    () => {
      stage('#5', OLD_FICHA, ...LATE, 'waitChild=s1');
      ok('row', dir, '#5', 'wait=');
      expect(row('#5').waitChild).toBe('');
      expect(row('#5').wait).toBe('');
    },
    TIMEOUT,
  );

  it(
    '(h) atrasadas lists a late row whose child has another id, and not one whose only child is waitChild',
    () => {
      stage('#5', OLD_FICHA, ...LATE, 'waitChild=s1');
      expect(line('atrasadas:')).toBe('atrasadas: #5 s1 s2 (60 min)');
      stage(
        '#6',
        OLD_FICHA,
        'child=s9',
        `childAt=${OLD}`,
        'wait=question',
        'waitChild=s9',
      );
      expect(line('atrasadas:')).toBe('atrasadas: #5 s1 s2 (60 min)');
      // A wait without waitChild never counts as late, as today.
      ok('row', dir, '#5', 'waitChild=');
      expect(line('atrasadas:')).toBe('atrasadas: nenhuma');
    },
    TIMEOUT,
  );
});
