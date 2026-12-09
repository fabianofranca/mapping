// @vitest-environment node
// Fixes of the /code-review of epic #4639 in `painel.py`: error messages in English and an obsolete reconcile event of a phase that is out.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-08T10:00:00Z';
const FUTURE = '2026-12-08T11:00:00Z';
const TIMEOUT = 30_000;

let dir = '';

function run(args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
}

function writeJson(file: string, data: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-review-fixes-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py error messages are in English', () => {
  it('phase and stream name an unknown issue as "is not in the queue"', () => {
    expect(run(['init', dir]).status).toBe(0);
    const phase = run(['phase', dir, '#99', 'A1=ok']);
    expect(phase.status).toBe(2);
    expect(phase.stderr).toContain('#99 is not in the queue');
    const stream = run(['stream', dir, '#99', 'A', '--out', 'reason=x']);
    expect(stream.status).toBe(2);
    expect(stream.stderr).toContain('#99 is not in the queue');
  });
});

describe('reconcile and a phase that left the delivery', () => {
  it('archives the done event of an out phase as stale, with no abort and no phase change', () => {
    expect(run(['init-store', dir]).status).toBe(0);
    const cfg = path.join(dir, 'config', 'queue.json');
    writeJson(cfg, { ...JSON.parse(readFileSync(cfg, 'utf8')), job_board: 'on' });
    const plan =
      'dep=nenhuma | nivel=impact: low | toca=src/a.ts | formato=n\u00e3o | streams=A:#1,B:#2 | ' +
      'fases=A1:#20:high:-,B1:#21:high:-,A2:#22:high:A1,INT:#24:high:A2+B1 | testador=nenhum';
    writeJson(path.join(dir, 'state', 'queue.json'), [
      {
        order: 1,
        issue: '#7',
        title: 'Delivery',
        kind: 'etapa',
        step: '',
        status: 'em andamento',
        pr: '',
        started: NOW,
        ended: '',
        phases: 'A1:out|B1:open|A2:out|INT:todo',
        phasesTotal: 4,
        phasesDone: 2,
        stage: 'Fases',
        plan,
        streamsOut: 'A',
        child: '',
        childAt: '',
        ciWait: '',
        ciWaitAt: '',
        wait: '',
        sessions: '',
        hold: '',
        exclusive: '',
        cedo: '',
        toolPin: '',
      },
    ]);
    writeJson(path.join(dir, 'state', 'meta.json'), [
      {
        runStart: NOW,
        waitingSince: '',
        updatedAt: NOW,
        current: '',
        paralelo: 4,
        merged: [],
      },
    ]);
    writeJson(path.join(dir, 'leases', '7-phase-A2.json'), {
      v: 1,
      job: '7-phase-A2',
      tool: 'tool-a',
      runner: 'r1',
      attempt: 1,
      claimed_at: NOW,
      heartbeat_at: NOW,
      expires_at: FUTURE,
    });
    writeJson(
      path.join(dir, 'events', 'inbox', '20261208T100000Z-tool-a-7-phase-A2.json'),
      {
        v: 1,
        type: 'job_result',
        job: '7-phase-A2',
        tool: 'tool-a',
        runner: 'r1',
        attempt: 1,
        outcome: 'done',
        pr: 511,
        at: NOW,
      },
    );
    const res = run(['reconcile', dir]);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain('1 stale');
    expect(
      readdirSync(path.join(dir, 'events', 'inbox')).filter((f) => f.endsWith('.json')),
    ).toEqual([]);
    expect(existsSync(path.join(dir, 'events', 'archive'))).toBe(true);
    const q = JSON.parse(readFileSync(path.join(dir, 'state', 'queue.json'), 'utf8')) as {
      phases: string;
    }[];
    expect(q[0]?.phases).toBe('A1:out|B1:open|A2:out|INT:todo');
  });
});

describe('painel.py stream --out message', () => {
  it('does not list as leaving again a workstream that is already out', () => {
    expect(run(['init', dir]).status).toBe(0);
    expect(run(['start', dir, '--paralelo', '2', '--phase-slots', '3']).status).toBe(0);
    const plan =
      'dep=nenhuma | nivel=impact: low | toca=src/a.ts | formato=n\u00e3o | streams=A:#1,B:#2,C:#3 | ' +
      'fases=A1:#20:high:-,B1:#21:high:-,C1:#23:high:-,A2:#22:high:A1+C1,INT:#24:high:A2+B1 | testador=nenhum';
    expect(run(['row', dir, '#7', 'title=Delivery', `plan=${plan}`]).status).toBe(0);
    expect(
      run(['row', dir, '#7', 'status=em andamento', `started=${NOW}`, 'stage=Fases'])
        .status,
    ).toBe(0);
    expect(run(['stream', dir, '#7', 'A', '--out', 'reason=x']).status).toBe(0);
    const out = run(['stream', dir, '#7', 'C', '--out', 'reason=y']);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout.split('\n').find((l) => l.startsWith('stream out:'))).toBe(
      'stream out: #7 C',
    );
  });
});
