// @vitest-environment node
// Bug #3752: a `fases=` item whose third part is `<Model> <effort>` (`PM2:#3575:Sonnet high`) is a high-effort phase, not a
// silent `medium`; a third part with no known effort is reported by `jobs`, never guessed in silence.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-03T09:32:00Z';
const TIMEOUT = 30_000;
const NO_WORD = 'n' + String.fromCharCode(0xe3) + 'o';
const FASES_3438 = 'PM1:#3574:Sonnet high,PM2:#3575:Sonnet high,PM3:#3576:Sonnet medium';

type JsonObj = Record<string, unknown>;

let root = '';

function painel(...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
}

function writeJson(file: string, data: unknown) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function plan(fases: string): string {
  return [
    'dep=nenhuma',
    'nivel=impact: medium',
    `mcp=${NO_WORD}`,
    `schema=${NO_WORD}`,
    `formato=${NO_WORD}`,
    'epico=epic/pm',
    `fases=${fases}`,
    'toca=src/a.ts',
    'testador=R1 ; visual=nenhuma ; fast low',
  ].join(' | ');
}

/** A store with a runner tool and one row of the given stage, jobs derived and written. */
function store(fases: string, phases: string, stage: string): string {
  const dir = path.join(root, 'store');
  expect(painel('init-store', dir).status).toBe(0);
  const qPath = path.join(dir, 'config', 'queue.json');
  const qCfg = JSON.parse(readFileSync(qPath, 'utf8')) as JsonObj;
  qCfg.job_board = 'on';
  writeJson(qPath, qCfg);
  writeJson(path.join(dir, 'config', 'tools.json'), {
    tools: {
      'runner-tool': {
        max_slots: 1,
        capabilities: ['code'],
        tiers: ['standard'],
        tier_map: { standard: { model: 'model-x', effort: 'medium' } },
        lease_ttl_minutes: 200,
        context_control: {
          mode: 'budget',
          max_jobs_per_session: 1,
          max_session_hours: 3,
          phase_soft_minutes: 20,
          max_local_gate_cycles: 3,
          max_ci_fix_commits: 2,
          tester_batch_steps: 5,
        },
        runner: {
          environment: 'env-x',
          source_repo: 'owner/private-repo',
          script: 'tools/run.sh',
          quota_buckets: { q5h: 'bucket-a', qweek: 'bucket-b' },
        },
        routing: { mode: 'only', job_kinds: ['phase', 'fix'] },
      },
    },
  });
  const row: JsonObj = {
    order: 1,
    issue: '#3438',
    title: 'Stage 3438',
    kind: 'etapa',
    step: '',
    status: 'em andamento',
    pr: '',
    started: NOW,
    ended: '',
    phases,
    phasesTotal: 3,
    phasesDone: 0,
    stage,
    plan: plan(fases),
    child: '',
    childAt: '',
    ciWait: '',
    ciWaitAt: '',
    wait: '',
    sessions: '',
    hold: '',
    toolPin: '',
  };
  writeJson(path.join(dir, 'state', 'queue.json'), [row]);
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
  const res = painel('jobs', dir, '--write');
  expect(res.status, res.stderr).toBe(0);
  return dir;
}

function job(dir: string, id: string): JsonObj {
  return JSON.parse(
    readFileSync(path.join(dir, 'jobs', `${id}.json`), 'utf8'),
  ) as JsonObj;
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'queue-plan-effort-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('painel.py — the phase effort of a `<Model> <effort>` ficha item (#3752)', () => {
  it(
    'derives high for PM1 and PM2 and medium for PM3 from the #3438 ficha',
    () => {
      const first = store(FASES_3438, 'PM1:todo|PM2:todo|PM3:todo', 'Fases');
      expect(job(first, '3438-phase-PM1').effort).toBe('high');
      rmSync(first, { recursive: true, force: true });
      const second = store(FASES_3438, 'PM1:ok|PM2:todo|PM3:todo', 'Fases');
      expect(job(second, '3438-phase-PM2').effort).toBe('high');
      rmSync(second, { recursive: true, force: true });
      const third = store(FASES_3438, 'PM1:ok|PM2:ok|PM3:todo', 'Fases');
      expect(job(third, '3438-phase-PM3').effort).toBe('medium');
    },
    TIMEOUT,
  );

  it(
    'derives the closing job at high and prints `review: /code-review high` in the brief of PM2',
    () => {
      const closing = store(FASES_3438, 'PM1:ok|PM2:ok|PM3:ok', 'Fechamento');
      expect(job(closing, '3438-closing').effort).toBe('high');
      rmSync(closing, { recursive: true, force: true });
      const dir = store(FASES_3438, 'PM1:ok|PM2:todo|PM3:todo', 'Fases');
      const res = painel('brief', dir, '3438-phase-PM2', '--tool', 'runner-tool');
      expect(res.status, res.stdout + res.stderr).toBe(0);
      expect(res.stdout).toContain('effort: high\n');
      expect(res.stdout).toContain('review: /code-review high\n');
    },
    TIMEOUT,
  );

  it(
    'still reads a bare effort and a missing third part (medium, nothing reported)',
    () => {
      const dir = store(
        'PM1:#3574:high,PM2:#3575,PM3:#3576:xhigh',
        'PM1:todo|PM2:todo|PM3:todo',
        'Fases',
      );
      expect(job(dir, '3438-phase-PM1').effort).toBe('high');
      const res = painel('jobs', dir);
      expect(res.stdout).not.toContain('fases=');
    },
    TIMEOUT,
  );

  it(
    'names the row and the item whose third part has no known effort, and still derives the job',
    () => {
      const dir = store(
        'PM1:#3574:Sonnet hihg,PM2:#3575:Sonnet high',
        'PM1:todo|PM2:todo',
        'Fases',
      );
      const res = painel('jobs', dir);
      expect(res.status, res.stdout + res.stderr).toBe(0);
      expect(res.stdout).toContain(
        'ficha: #3438 fases= item PM1:#3574:Sonnet hihg has no known effort (low, medium, high, xhigh, max; used medium)',
      );
      expect(res.stdout).not.toContain('item PM2');
    },
    TIMEOUT,
  );
});
