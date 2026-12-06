// @vitest-environment node
// Phase QL3 (stage #4470, decisions 14 and 16): a child paused by the usage limit (`wait="quota: until <ISO>" waitChild=<child>`) is
// neither late nor waiting for the coordinator, keeps its stage slot and shows in `quota pauses:`; a lease that expires during that pause
// is stale but not counted as an expiry; `claim` of the same runner on its stale lease keeps the attempt and its `emit` is `late`.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-03T10:00:00Z';
const AFTER_UNTIL = '2026-12-03T11:00:00Z';
const UNTIL = '2026-12-03T10:30:00Z';
const IDLE_SINCE = '2026-12-03T09:20:00Z';
const PAST = '2026-12-03T09:00:00Z';
const TIMEOUT = 30_000;
const QUIET = { encoding: 'utf8', timeout: TIMEOUT, stdio: 'pipe' } as const;
const NA = 'n\u00e3o'; // escaped: the ficha's "no" value, so the Portuguese guard needs no exception
const RUNNING = 'em andamento';
const WAITS_OWNER = 'esperando dono';
const QUOTA_WAIT = `quota: until ${UNTIL}`;
const JOB = '101-phase-A1';

type JsonObj = Record<string, unknown>;

let dir = '';

function runAt(now: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', now, ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
}

function ok(...args: string[]): string {
  const r = runAt(NOW, ...args);
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function line(out: string, prefix: string): string {
  const found = out.split('\n').find((l) => l.startsWith(prefix));
  if (found === undefined) throw new Error(`no '${prefix}' line in:\n${out}`);
  return found;
}

function ficha(file: string): string {
  return `dep=nenhuma | nivel=impact: low | mcp=${NA} | schema=${NA} | formato=${NA} | toca=${file} | fases=P1:#1:high`;
}

function startStage(issue: string, file: string, ...extra: string[]) {
  ok(
    'row',
    dir,
    issue,
    `title=Stage ${issue}`,
    `plan=${ficha(file)}`,
    `status=${RUNNING}`,
    'stage=Fases',
    `started=${PAST}`,
    'child=alpha',
    `childAt=${IDLE_SINCE}`,
    ...extra,
  );
}

describe('quota pause: row and show (decision 14 of #4470)', () => {
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'quota-pause-'));
    ok('init', dir);
    ok('start', dir, '--paralelo', '2');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it(
    'a child idle 40 min with a quota wait is not late, not waiting for the coordinator and shows in quota pauses',
    () => {
      startStage('#7', 'src/a.ts');
      const idle = ok('show', dir);
      expect(line(idle, 'atrasadas:')).toBe('atrasadas: #7 alpha (40 min)');
      expect(line(idle, 'quota pauses:')).toBe('quota pauses: nenhuma');
      ok('row', dir, '#7', `wait=${QUOTA_WAIT}`, 'waitChild=alpha');
      const out = ok('show', dir);
      expect(line(out, 'atrasadas:')).toBe('atrasadas: nenhuma');
      expect(line(out, 'esperando o coordenador:')).toBe(
        'esperando o coordenador: nenhuma',
      );
      expect(line(out, 'quota pauses:')).toBe('quota pauses: #7 alpha (until 10:30Z)');
    },
    TIMEOUT,
  );

  it(
    'past `until` the pause reads (resume now); an empty wait clears it',
    () => {
      startStage('#7', 'src/a.ts');
      ok('row', dir, '#7', `wait=${QUOTA_WAIT}`, 'waitChild=alpha');
      const later = runAt(AFTER_UNTIL, 'show', dir);
      expect(line(later.stdout, 'quota pauses:')).toBe(
        'quota pauses: #7 alpha (resume now)',
      );
      expect(line(later.stdout, 'atrasadas:')).toBe('atrasadas: nenhuma');
      ok('row', dir, '#7', 'wait=');
      const out = ok('show', dir);
      expect(line(out, 'quota pauses:')).toBe('quota pauses: nenhuma');
      expect(line(out, 'atrasadas:')).toBe('atrasadas: #7 alpha (40 min)');
    },
    TIMEOUT,
  );

  it(
    'several pauses are joined by "; " and a coordinator wait stays out of quota pauses',
    () => {
      startStage('#7', 'src/a.ts', `wait=${QUOTA_WAIT}`, 'waitChild=alpha');
      startStage('#8', 'src/b.ts', `wait=${QUOTA_WAIT}`, 'waitChild=alpha');
      startStage('#9', 'src/c.ts', 'wait=question', 'waitChild=alpha');
      const out = ok('show', dir);
      expect(line(out, 'quota pauses:')).toBe(
        'quota pauses: #7 alpha (until 10:30Z); #8 alpha (until 10:30Z)',
      );
      expect(line(out, 'esperando o coordenador:')).toBe(
        'esperando o coordenador: #9 (question)',
      );
    },
    TIMEOUT,
  );

  it(
    'a quota wait needs an ISO UTC time and a waitChild, so a malformed pause is refused',
    () => {
      startStage('#7', 'src/a.ts');
      const badTime = runAt(
        NOW,
        'row',
        dir,
        '#7',
        'wait=quota: until 2026-12-03T10:30:00+00:00',
        'waitChild=alpha',
      );
      expect(badTime.status).not.toBe(0);
      const noChild = runAt(NOW, 'row', dir, '#7', `wait=${QUOTA_WAIT}`);
      expect(noChild.status).not.toBe(0);
      expect(noChild.stderr).toContain('waitChild');
      ok('row', dir, '#7', `wait=${QUOTA_WAIT}`, 'waitChild=alpha');
    },
    TIMEOUT,
  );

  it(
    'the paused stage keeps its slot in vagas and its status em andamento',
    () => {
      startStage('#7', 'src/a.ts', `wait=${QUOTA_WAIT}`, 'waitChild=alpha');
      ok('row', dir, '#8', 'title=Stage #8', `plan=${ficha('src/b.ts')}`);
      const out = ok('show', dir);
      expect(line(out, 'vagas:')).toContain('Vagas 1/2');
      const rows = JSON.parse(
        readFileSync(path.join(dir, 'queue.json'), 'utf8'),
      ) as JsonObj[];
      expect(rows.find((r) => r.issue === '#7')?.status).toBe(RUNNING);
    },
    TIMEOUT,
  );
});

// ---- store: reconcile, claim, emit ----

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT,
  }).trim();
}

function readJson<T = JsonObj>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function writeJson(filePath: string, data: unknown) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function makeRow(overrides: JsonObj): JsonObj {
  return {
    order: 1,
    issue: '#101',
    title: 'Stage 101',
    kind: 'etapa',
    step: '',
    status: RUNNING,
    pr: '',
    started: PAST,
    ended: '',
    phases: 'A1:todo',
    phasesTotal: 1,
    phasesDone: 0,
    stage: 'Fases',
    plan: [
      'dep=nenhuma',
      'nivel=impact: medium',
      `mcp=${NA}`,
      `schema=${NA}`,
      `formato=${NA}`,
      'epico=epic/one',
      'fases=A1:#111:medium',
      'toca=src/one.ts',
      'testador=R1 ; visual=nenhuma ; fast low',
    ].join(' | '),
    child: '',
    childAt: '',
    ciWait: '',
    ciWaitAt: '',
    wait: '',
    waitChild: '',
    sessions: '',
    hold: '',
    toolPin: '',
    ...overrides,
  };
}

function rowOf(store: string): JsonObj {
  const rows = readJson<JsonObj[]>(path.join(store, 'state', 'queue.json'));
  return rows.find((r) => r.issue === '#101') as JsonObj;
}

/** A pushed store with a job-board queue of one running stage and a clone to work in. */
function makeClone(row: JsonObj): string {
  const tag = String(Math.random()).slice(2, 8);
  const bare = path.join(dir, `origin-${tag}.git`);
  const seed = path.join(dir, `seed-${tag}`);
  const clone = path.join(dir, `clone-${tag}`);
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--bare', bare], QUIET);
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', seed], QUIET);
  git(seed, 'config', 'user.name', 'Test Agent');
  git(seed, 'config', 'user.email', 'test@example.com');
  git(seed, 'remote', 'add', 'origin', bare);
  expect(runAt(NOW, 'init-store', seed).status).toBe(0);
  const cfgPath = path.join(seed, 'config', 'queue.json');
  writeJson(cfgPath, { ...readJson<JsonObj>(cfgPath), job_board: 'on' });
  writeJson(path.join(seed, 'config', 'tools.json'), {
    tools: { 'tool-a': { max_slots: 2, capabilities: ['code'], tiers: ['standard'] } },
  });
  writeJson(path.join(seed, 'state', 'queue.json'), [row]);
  writeJson(path.join(seed, 'state', 'meta.json'), [
    {
      runStart: NOW,
      waitingSince: '',
      updatedAt: NOW,
      current: '',
      paralelo: 4,
      merged: [],
    },
  ]);
  expect(runAt(NOW, 'jobs', seed, '--write').status).toBe(0);
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'chore: seed store');
  git(seed, 'push', '-u', 'origin', 'main');
  execFileSync('git', ['clone', '--branch', 'main', bare, clone], QUIET);
  git(clone, 'config', 'user.name', 'Test Agent');
  git(clone, 'config', 'user.email', 'test@example.com');
  return clone;
}

function leaseFile(store: string): string {
  return path.join(store, 'leases', `${JOB}.json`);
}

function writeLease(store: string, overrides: JsonObj = {}) {
  writeJson(leaseFile(store), {
    v: 1,
    job: JOB,
    tool: 'tool-a',
    runner: 'r1',
    attempt: 1,
    claimed_at: PAST,
    heartbeat_at: PAST,
    expires_at: '2026-12-03T09:30:00Z',
    ...overrides,
  });
}

function reconcile(store: string, now = NOW) {
  const r = runAt(now, 'reconcile', store);
  expect(r.status, r.stderr + r.stdout).toBe(0);
  return r;
}

function expiriesOf(store: string): unknown {
  return readJson(path.join(store, 'jobs', `${JOB}.json`)).expiries;
}

describe('quota pause: reconcile lease expiry, claim and emit (decision 16 of #4470)', () => {
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'quota-lease-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it(
    'a lease that expires during a quota pause of its runner is stale and not counted',
    () => {
      const store = makeClone(
        makeRow({ child: 'r1', childAt: PAST, wait: QUOTA_WAIT, waitChild: 'r1' }),
      );
      writeLease(store);
      reconcile(store);
      expect(readJson(leaseFile(store)).expired_at).toBe(NOW);
      expect(expiriesOf(store)).toBeUndefined();
      const log = readFileSync(path.join(store, 'state', 'log.json'), 'utf8');
      expect(log).toContain(`${JOB}: lease expired during a quota pause (not counted)`);
      expect(rowOf(store).status).toBe(RUNNING);
    },
    TIMEOUT,
  );

  it(
    'the same expiry without the wait, or with another waitChild, counts; the second counted expiry waits for the owner',
    () => {
      const noWait = makeClone(makeRow({ child: 'r1', childAt: PAST }));
      writeLease(noWait);
      reconcile(noWait);
      expect(expiriesOf(noWait)).toBe(1);

      const other = makeClone(
        makeRow({ child: 'r1 r2', childAt: PAST, wait: QUOTA_WAIT, waitChild: 'r2' }),
      );
      writeLease(other);
      reconcile(other);
      expect(expiriesOf(other)).toBe(1);
      expect(readFileSync(path.join(other, 'state', 'log.json'), 'utf8')).not.toContain(
        'not counted',
      );

      // a second counted expiry (a new lease, claimed again) escalates as today
      writeLease(noWait, { expired_at: undefined });
      reconcile(noWait, '2026-12-03T10:05:00Z');
      expect(rowOf(noWait).status).toBe(WAITS_OWNER);
    },
    TIMEOUT,
  );

  it(
    'claim by the same runner on its stale lease succeeds and keeps the attempt',
    () => {
      const clone = makeClone(makeRow({ child: 'r1', childAt: PAST }));
      writeLease(clone, { expired_at: PAST, attempt: 1 });
      git(clone, 'add', '.');
      git(clone, 'commit', '-m', 'stale lease');
      git(clone, 'push', 'origin', 'main');
      const r = runAt(NOW, 'claim', clone, JOB, '--tool', 'tool-a', '--runner', 'r1');
      expect(r.status, r.stderr + r.stdout).toBe(0);
      const lease = readJson(leaseFile(clone));
      expect(lease.runner).toBe('r1');
      expect(lease.attempt).toBe(1);
      expect(lease.expired_at).toBeUndefined();
    },
    TIMEOUT,
  );

  it(
    'emit of the runner on its stale lease writes the event with late: true',
    () => {
      const clone = makeClone(makeRow({ child: 'r1', childAt: PAST }));
      writeLease(clone, { expired_at: PAST });
      git(clone, 'add', '.');
      git(clone, 'commit', '-m', 'stale lease');
      git(clone, 'push', 'origin', 'main');
      const r = runAt(
        NOW,
        'emit',
        clone,
        '--job',
        JOB,
        '--tool',
        'tool-a',
        '--runner',
        'r1',
        '--outcome',
        'done',
        '--pr',
        '501',
      );
      expect(r.status, r.stderr + r.stdout).toBe(0);
      const ev = readJson(
        path.join(clone, 'events', 'inbox', `20261203T100000Z-tool-a-${JOB}.json`),
      );
      expect(ev.late).toBe(true);
    },
    TIMEOUT,
  );
});
