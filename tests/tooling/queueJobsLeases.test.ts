// @vitest-environment node
// Phase JL3 (stage #3403, issue #3447): Leases with Git optimistic lock (`claim`, `heartbeat`,
// `release`), stale lease + late result (amendment A4), event inbox (`emit`), and `apply` rejection.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-01T12:00:00Z';
const LATER_20 = '2026-12-01T12:20:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const NO_WORD = 'n' + '\u00e3' + 'o';

type JsonObj = Record<string, unknown>;

let root = '';

function runPainelAsync(
  ...args: string[]
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn('python3', [SCRIPT, '--now', NOW, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('close', (code) => resolve({ status: code, stdout, stderr }));
  });
}

function runPainelWithNow(nowIso: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', nowIso, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function runPainel(...args: string[]) {
  return runPainelWithNow(NOW, ...args);
}

function runPainelWithInput(input: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    input,
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  }).trim();
}

function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function writeJson(filePath: string, data: unknown) {
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function makePlan(opts: { epico?: string; fases?: string; toca?: string }): string {
  return [
    'dep=nenhuma',
    'nivel=impact: medium',
    `mcp=${NO_WORD}`,
    `schema=${NO_WORD}`,
    `formato=${NO_WORD}`,
    `epico=${opts.epico ?? 'epic/alpha'}`,
    `fases=${opts.fases ?? 'A1:#201:medium'}`,
    `toca=${opts.toca ?? 'src/a.ts'}`,
    'testador=R1 ; visual=nenhuma ; fast low',
  ].join(' | ');
}

function makeRow(overrides: JsonObj): JsonObj {
  return {
    order: 1,
    issue: '#101',
    title: 'Stage 101',
    kind: 'etapa',
    step: '',
    status: 'em andamento',
    pr: '',
    started: NOW,
    ended: '',
    phases: 'A1:todo',
    phasesTotal: 1,
    phasesDone: 0,
    stage: 'Fases',
    plan: makePlan({}),
    child: '',
    childAt: '',
    ciWait: '',
    ciWaitAt: '',
    wait: '',
    sessions: '',
    hold: '',
    toolPin: '',
    ...overrides,
  };
}

function createBareAndClones(opts?: {
  jobBoard?: 'on' | 'off';
  tools?: Record<string, JsonObj>;
  queue?: JsonObj[];
}) {
  const tag = String(Math.random()).slice(2, 8);
  const bare = path.join(root, `origin-${tag}.git`);
  const seed = path.join(root, `seed-${tag}`);
  const cloneA = path.join(root, `clone-a-${tag}`);
  const cloneB = path.join(root, `clone-b-${tag}`);

  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--bare', bare], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', seed], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  git(seed, 'config', 'user.name', 'Test Agent');
  git(seed, 'config', 'user.email', 'test@example.com');
  git(seed, 'remote', 'add', 'origin', bare);

  expect(runPainel('init-store', seed).status).toBe(0);
  const qCfgPath = path.join(seed, 'config', 'queue.json');
  const qCfg = readJson<JsonObj>(qCfgPath);
  qCfg.job_board = opts?.jobBoard ?? 'on';
  writeJson(qCfgPath, qCfg);

  if (opts?.tools) {
    writeJson(path.join(seed, 'config', 'tools.json'), { tools: opts.tools });
  }
  const queue = opts?.queue ?? [
    makeRow({
      order: 1,
      issue: '#101',
      stage: 'Fases',
      phases: 'A1:todo',
      plan: makePlan({ epico: 'epic/one', fases: 'A1:#111:medium', toca: 'src/one.ts' }),
    }),
    makeRow({
      order: 2,
      issue: '#102',
      stage: 'Testador',
      phases: 'B1:ok',
      plan: makePlan({ epico: 'epic/two', fases: 'B1:#121:medium', toca: 'src/two.ts' }),
    }),
  ];
  writeJson(path.join(seed, 'state', 'queue.json'), queue);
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
  expect(runPainel('jobs', seed, '--write').status).toBe(0);

  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'chore: seed store');
  git(seed, 'push', '-u', 'origin', 'main');

  for (const dest of [cloneA, cloneB]) {
    execFileSync('git', ['clone', '--branch', 'main', bare, dest], {
      encoding: 'utf8',
      timeout: SUBPROCESS_TIMEOUT,
    });
    git(dest, 'config', 'user.name', 'Test Agent');
    git(dest, 'config', 'user.email', 'test@example.com');
  }

  return { bare, cloneA, cloneB };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'mapping-jl3-'));
});

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('JL3: claim guards, schema, TTLs, optimistic lock races and A4 stale leases', () => {
  it('enforces board-off (exit 3), dirty/unpushed checkout (exit 2), unknown/ineligible job (exit 1) and TTLs', () => {
    const offEnv = createBareAndClones({ jobBoard: 'off' });
    const offRes = runPainel(
      'claim',
      offEnv.cloneA,
      '101-phase-A1',
      '--tool',
      'claude-code',
      '--runner',
      'r1',
    );
    expect(offRes.status).toBe(3);
    expect(offRes.stdout + offRes.stderr).toContain(
      'job board is off (config/queue.json job_board)',
    );

    const { cloneA, cloneB } = createBareAndClones({
      tools: {
        'tool-a': { max_slots: 2, capabilities: ['code'], tiers: ['standard'] },
        'tool-b': {
          max_slots: 2,
          capabilities: ['code', 'browser-xvfb'],
          tiers: ['fast', 'standard'],
        },
      },
    });

    // Dirty checkout -> exit 2
    writeFileSync(path.join(cloneA, 'dirty.txt'), 'x\n');
    const dirtyRes = runPainel(
      'claim',
      cloneA,
      '101-phase-A1',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
    );
    expect(dirtyRes.status).toBe(2);
    rmSync(path.join(cloneA, 'dirty.txt'));

    // Unpushed commit -> exit 2
    writeFileSync(path.join(cloneA, 'local.txt'), 'x\n');
    git(cloneA, 'add', 'local.txt');
    git(cloneA, 'commit', '-m', 'local only');
    const unpushedRes = runPainel(
      'claim',
      cloneA,
      '101-phase-A1',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
    );
    expect(unpushedRes.status).toBe(2);
    git(cloneA, 'reset', '--hard', 'origin/main');

    // Unknown job -> exit 1
    const unknownRes = runPainel(
      'claim',
      cloneA,
      '999-phase-Z1',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
    );
    expect(unknownRes.status).toBe(1);
    expect(unknownRes.stdout).toContain('claim lost: 999-phase-Z1');

    // Ineligible tool (tool-a lacks browser-xvfb and fast tier for 102-tester) -> exit 1
    const ineligRes = runPainel(
      'claim',
      cloneA,
      '102-tester',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
    );
    expect(ineligRes.status).toBe(1);
    expect(ineligRes.stdout).toContain('claim lost: 102-tester');

    // Default TTL (45 min) on phase job
    const claimPhase = runPainel(
      'claim',
      cloneA,
      '101-phase-A1',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
    );
    expect(claimPhase.status, claimPhase.stderr).toBe(0);
    expect(claimPhase.stdout.trim()).toBe(
      'claimed: 101-phase-A1 until 2026-12-01T12:45:00Z',
    );
    expect(readJson<JsonObj>(path.join(cloneA, 'leases', '101-phase-A1.json'))).toEqual({
      v: 1,
      job: '101-phase-A1',
      tool: 'tool-a',
      runner: 'r1',
      attempt: 1,
      claimed_at: NOW,
      heartbeat_at: NOW,
      expires_at: '2026-12-01T12:45:00Z',
    });

    // Tester TTL (90 min) on tester job from cloneB (different job succeeds after rebase)
    const claimTester = runPainel(
      'claim',
      cloneB,
      '102-tester',
      '--tool',
      'tool-b',
      '--runner',
      'r2',
    );
    expect(claimTester.status, claimTester.stderr).toBe(0);
    expect(claimTester.stdout.trim()).toBe(
      'claimed: 102-tester until 2026-12-01T13:30:00Z',
    );
  }, 20_000);

  it('resolves claim race cleanly and re-checks max_slots after rebase', () => {
    const { cloneA, cloneB } = createBareAndClones({
      tools: {
        'tool-a': {
          max_slots: 1,
          capabilities: ['code', 'browser-xvfb'],
          tiers: ['fast', 'standard'],
        },
      },
    });

    // Race 1: both claim same job (cloneA pushes first; cloneB tries without pulling first -> loses cleanly)
    const win = runPainel(
      'claim',
      cloneA,
      '101-phase-A1',
      '--tool',
      'tool-a',
      '--runner',
      'rA',
    );
    expect(win.status, win.stderr).toBe(0);

    const lose = runPainel(
      'claim',
      cloneB,
      '101-phase-A1',
      '--tool',
      'tool-a',
      '--runner',
      'rB',
    );
    expect(lose.status).toBe(1);
    expect(lose.stdout).toContain('claim lost: 101-phase-A1');
    expect(git(cloneB, 'rev-parse', 'HEAD')).toBe(
      git(cloneB, 'rev-parse', 'origin/main'),
    );
    expect(git(cloneB, 'status', '--porcelain')).toBe('');

    // Race 2: max_slots=1 already taken by cloneA's 101-phase-A1; cloneB tries 102-tester -> loses with max_slots
    const loseSlots = runPainel(
      'claim',
      cloneB,
      '102-tester',
      '--tool',
      'tool-a',
      '--runner',
      'rB',
    );
    expect(loseSlots.status).toBe(1);
    expect(loseSlots.stdout).toContain('claim lost: 102-tester');
    expect(loseSlots.stdout).toContain('max_slots reached');
    expect(git(cloneB, 'rev-parse', 'HEAD')).toBe(
      git(cloneB, 'rev-parse', 'origin/main'),
    );
  }, 15_000);

  it('treats a stale lease (with expired_at) as free in next and replaces it on claim (A4)', () => {
    const { cloneA } = createBareAndClones({
      tools: {
        'tool-a': { max_slots: 2, capabilities: ['code'], tiers: ['standard'] },
      },
    });
    // Write and push a stale lease (marked with expired_at by reconcile)
    writeJson(path.join(cloneA, 'leases', '101-phase-A1.json'), {
      v: 1,
      job: '101-phase-A1',
      tool: 'tool-a',
      runner: 'old-runner',
      attempt: 1,
      claimed_at: '2026-12-01T10:00:00Z',
      heartbeat_at: '2026-12-01T10:00:00Z',
      expires_at: '2026-12-01T10:45:00Z',
      expired_at: '2026-12-01T11:00:00Z',
    });
    git(cloneA, 'add', 'leases/101-phase-A1.json');
    git(cloneA, 'commit', '-m', 'mark stale lease');
    git(cloneA, 'push', 'origin', 'main');

    const nextRes = runPainel('next', cloneA, '--tool', 'tool-a');
    expect(nextRes.status, nextRes.stderr).toBe(0);
    expect(nextRes.stdout.trim()).toContain('next: 101-phase-A1');

    const claimRes = runPainel(
      'claim',
      cloneA,
      '101-phase-A1',
      '--tool',
      'tool-a',
      '--runner',
      'new-runner',
    );
    expect(claimRes.status, claimRes.stderr).toBe(0);
    const lease = readJson<JsonObj>(path.join(cloneA, 'leases', '101-phase-A1.json'));
    expect(lease.runner).toBe('new-runner');
    expect(lease.expired_at).toBeUndefined();
  }, 15_000);
});

describe('JL3: heartbeat, release, emit validation, A4 late emit, concurrency and apply rejection', () => {
  it('renews lease with heartbeat, rejects wrong runner/missing lease, and releases preserving attempt with reason in commit', () => {
    const { cloneA } = createBareAndClones({
      tools: {
        'tool-a': { max_slots: 2, capabilities: ['code'], tiers: ['standard'] },
      },
    });
    expect(
      runPainel('claim', cloneA, '101-phase-A1', '--tool', 'tool-a', '--runner', 'r1')
        .status,
    ).toBe(0);

    // Heartbeat at +20 min renews expires_at
    const hb = runPainelWithNow(
      LATER_20,
      'heartbeat',
      cloneA,
      '101-phase-A1',
      '--runner',
      'r1',
    );
    expect(hb.status, hb.stderr).toBe(0);
    expect(hb.stdout.trim()).toBe('heartbeat: 101-phase-A1 until 2026-12-01T13:05:00Z');
    expect(
      readJson<JsonObj>(path.join(cloneA, 'leases', '101-phase-A1.json')).expires_at,
    ).toBe('2026-12-01T13:05:00Z');

    // Wrong runner -> lease lost, exit 1
    const badHb = runPainel('heartbeat', cloneA, '101-phase-A1', '--runner', 'other');
    expect(badHb.status).toBe(1);
    expect(badHb.stdout).toContain('lease lost: 101-phase-A1');

    // Release deletes lease, keeps job attempt, records reason in commit message
    const rel = runPainel(
      'release',
      cloneA,
      '101-phase-A1',
      '--runner',
      'r1',
      '--reason',
      'runner shutting down',
    );
    expect(rel.status, rel.stderr).toBe(0);
    expect(existsSync(path.join(cloneA, 'leases', '101-phase-A1.json'))).toBe(false);
    expect(
      readJson<JsonObj>(path.join(cloneA, 'jobs', '101-phase-A1.json')).attempt,
    ).toBe(1);
    expect(git(cloneA, 'log', '-1', '--pretty=%s')).toContain('runner shutting down');

    // Missing lease -> lease lost, exit 1
    const missHb = runPainel('heartbeat', cloneA, '101-phase-A1', '--runner', 'r1');
    expect(missHb.status).toBe(1);
    expect(missHb.stdout).toContain('lease lost: 101-phase-A1');
  }, 15_000);

  it('validates emit rules (decision 16), supports A4 late emit on stale lease, and pushes concurrent emits without conflict', () => {
    const STAGE_CORRECTION = 'Corre' + '\u00e7\u00e3' + 'o';
    const { cloneA, cloneB } = createBareAndClones({
      tools: {
        'tool-a': {
          max_slots: 4,
          capabilities: ['code', 'browser-xvfb'],
          tiers: ['fast', 'standard'],
        },
      },
      queue: [
        makeRow({
          order: 1,
          issue: '#101',
          stage: 'Fases',
          phases: 'A1:todo',
          plan: makePlan({
            epico: 'epic/one',
            fases: 'A1:#111:medium',
            toca: 'src/one.ts',
          }),
        }),
        makeRow({
          order: 2,
          issue: '#102',
          stage: 'Testador',
          phases: 'B1:ok',
          plan: makePlan({
            epico: 'epic/two',
            fases: 'B1:#121:medium',
            toca: 'src/two.ts',
          }),
        }),
        makeRow({
          order: 3,
          issue: '#103',
          stage: STAGE_CORRECTION,
          phases: 'C1:ok|CL1:open',
          plan: makePlan({
            epico: 'epic/three',
            fases: 'C1:#131:medium',
            toca: 'src/three.ts',
          }),
        }),
      ],
    });

    // Emit without lease -> exit 1
    const noLease = runPainel(
      'emit',
      cloneA,
      '--job',
      '101-phase-A1',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
      '--outcome',
      'done',
      '--pr',
      '500',
    );
    expect(noLease.status).toBe(1);

    // Claim 101-phase-A1 on cloneA and 102-tester on cloneB
    expect(
      runPainel('claim', cloneA, '101-phase-A1', '--tool', 'tool-a', '--runner', 'r1')
        .status,
    ).toBe(0);
    expect(
      runPainel('claim', cloneB, '102-tester', '--tool', 'tool-a', '--runner', 'r2')
        .status,
    ).toBe(0);
    expect(
      runPainel('claim', cloneA, '103-fix-CL1', '--tool', 'tool-a', '--runner', 'r1')
        .status,
    ).toBe(0);

    // Validation errors (exit 2):
    // phase done requires --pr
    expect(
      runPainel(
        'emit',
        cloneA,
        '--job',
        '101-phase-A1',
        '--tool',
        'tool-a',
        '--runner',
        'r1',
        '--outcome',
        'done',
      ).status,
    ).toBe(2);
    // refused only on via_rapida
    expect(
      runPainel(
        'emit',
        cloneA,
        '--job',
        '101-phase-A1',
        '--tool',
        'tool-a',
        '--runner',
        'r1',
        '--outcome',
        'refused',
      ).status,
    ).toBe(2);
    // --findings rejected on phase
    expect(
      runPainel(
        'emit',
        cloneA,
        '--job',
        '101-phase-A1',
        '--tool',
        'tool-a',
        '--runner',
        'r1',
        '--outcome',
        'done',
        '--pr',
        '500',
        '--findings',
        'high=0,medium=0,low=0',
      ).status,
    ).toBe(2);
    // tester done requires --findings
    expect(
      runPainel(
        'emit',
        cloneB,
        '--job',
        '102-tester',
        '--tool',
        'tool-a',
        '--runner',
        'r2',
        '--outcome',
        'done',
      ).status,
    ).toBe(2);
    // fix done requires --retest
    expect(
      runPainel(
        'emit',
        cloneA,
        '--job',
        '103-fix-CL1',
        '--tool',
        'tool-a',
        '--runner',
        'r1',
        '--outcome',
        'done',
      ).status,
    ).toBe(2);

    // Concurrent emits from cloneA (101-phase-A1) and cloneB (102-tester) both succeed without conflict
    const e1 = runPainel(
      'emit',
      cloneA,
      '--job',
      '101-phase-A1',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
      '--outcome',
      'done',
      '--pr',
      '501',
      '--note',
      'merged',
    );
    expect(e1.status, e1.stderr).toBe(0);
    const e2 = runPainel(
      'emit',
      cloneB,
      '--job',
      '102-tester',
      '--tool',
      'tool-a',
      '--runner',
      'r2',
      '--outcome',
      'done',
      '--findings',
      'high=0,medium=1,low=2',
    );
    expect(e2.status, e2.stderr).toBe(0);

    git(cloneA, 'pull', '--rebase', 'origin', 'main');
    const inboxFiles = readdirSync(path.join(cloneA, 'events', 'inbox')).filter((f) =>
      f.endsWith('.json'),
    );
    expect(inboxFiles).toContain('20261201T120000Z-tool-a-101-phase-A1.json');
    expect(inboxFiles).toContain('20261201T120000Z-tool-a-102-tester.json');
    const ev1 = readJson<JsonObj>(
      path.join(cloneA, 'events', 'inbox', '20261201T120000Z-tool-a-101-phase-A1.json'),
    );
    expect(ev1).toMatchObject({
      v: 1,
      type: 'job_result',
      job: '101-phase-A1',
      tool: 'tool-a',
      runner: 'r1',
      outcome: 'done',
      pr: 501,
      note: 'merged',
    });
    expect(ev1.late).toBeUndefined();

    // A4: stale lease allows late emit from original runner with "late": true
    const lease103Path = path.join(cloneA, 'leases', '103-fix-CL1.json');
    const lease103 = readJson<JsonObj>(lease103Path);
    lease103.expired_at = '2026-12-01T12:50:00Z';
    writeJson(lease103Path, lease103);
    git(cloneA, 'add', 'leases/103-fix-CL1.json');
    git(cloneA, 'commit', '-m', 'mark 103 stale');
    git(cloneA, 'push', 'origin', 'main');

    const lateEmit = runPainelWithNow(
      LATER_20,
      'emit',
      cloneA,
      '--job',
      '103-fix-CL1',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
      '--outcome',
      'done',
      '--retest',
      'no',
    );
    expect(lateEmit.status, lateEmit.stderr).toBe(0);
    const lateEv = readJson<JsonObj>(
      path.join(cloneA, 'events', 'inbox', '20261201T122000Z-tool-a-103-fix-CL1.json'),
    );
    expect(lateEv.late).toBe(true);
    expect(lateEv.retest).toBe('no');

    // Once another runner claims 103-fix-CL1, late emit from r1 fails with exit 1
    expect(
      runPainel('claim', cloneB, '103-fix-CL1', '--tool', 'tool-a', '--runner', 'r2')
        .status,
    ).toBe(0);
    const deniedLate = runPainel(
      'emit',
      cloneA,
      '--job',
      '103-fix-CL1',
      '--tool',
      'tool-a',
      '--runner',
      'r1',
      '--outcome',
      'done',
      '--retest',
      'no',
    );
    expect(deniedLate.status).toBe(1);
  }, 25_000);

  it('refuses claim, heartbeat, release and emit inside apply (BATCH_REJECTED, exit 2)', () => {
    const { cloneA } = createBareAndClones();
    const stateDir = path.join(cloneA, 'state');
    for (const cmd of [
      'claim 101-phase-A1 --tool claude-code --runner r1',
      'heartbeat 101-phase-A1 --runner r1',
      'release 101-phase-A1 --runner r1 --reason stop',
      'emit --job 101-phase-A1 --tool claude-code --runner r1 --outcome failed',
    ]) {
      const res = runPainelWithInput(`${cmd}\n`, 'apply', stateDir, '-');
      expect(res.status).toBe(2);
      expect(res.stderr).toContain(`\`${cmd.split(' ')[0]}\``);
    }
  }, 15_000);

  it('handles true concurrent claim races, different-job rebases, max_slots post-rebase checks, and concurrent emits via Promise.all', async () => {
    // 1. Concurrent same-job claim race
    const env1 = createBareAndClones({
      tools: {
        'tool-a': {
          max_slots: 2,
          capabilities: ['code', 'browser-xvfb'],
          tiers: ['fast', 'standard'],
        },
      },
    });
    const [r1A, r1B] = await Promise.all([
      runPainelAsync(
        'claim',
        env1.cloneA,
        '101-phase-A1',
        '--tool',
        'tool-a',
        '--runner',
        'rA',
      ),
      runPainelAsync(
        'claim',
        env1.cloneB,
        '101-phase-A1',
        '--tool',
        'tool-a',
        '--runner',
        'rB',
      ),
    ]);
    const codes1 = [r1A.status, r1B.status].sort();
    expect(codes1).toEqual([0, 1]);
    const loserClone1 = r1A.status === 1 ? env1.cloneA : env1.cloneB;
    const loserOut1 = r1A.status === 1 ? r1A.stdout : r1B.stdout;
    expect(loserOut1).toContain('claim lost: 101-phase-A1');
    expect(git(loserClone1, 'status', '--porcelain')).toBe('');

    // 2. Concurrent different-job claims with max_slots=2 -> both succeed after rebase
    const env2 = createBareAndClones({
      tools: {
        'tool-a': {
          max_slots: 2,
          capabilities: ['code', 'browser-xvfb'],
          tiers: ['fast', 'standard'],
        },
      },
    });
    const [r2A, r2B] = await Promise.all([
      runPainelAsync(
        'claim',
        env2.cloneA,
        '101-phase-A1',
        '--tool',
        'tool-a',
        '--runner',
        'rA',
      ),
      runPainelAsync(
        'claim',
        env2.cloneB,
        '102-tester',
        '--tool',
        'tool-a',
        '--runner',
        'rB',
      ),
    ]);
    expect(r2A.status, r2A.stderr).toBe(0);
    expect(r2B.status, r2B.stderr).toBe(0);

    // 3. Concurrent emits from both clones -> both succeed without conflict
    const [eA, eB] = await Promise.all([
      runPainelAsync(
        'emit',
        env2.cloneA,
        '--job',
        '101-phase-A1',
        '--tool',
        'tool-a',
        '--runner',
        'rA',
        '--outcome',
        'done',
        '--pr',
        '777',
      ),
      runPainelAsync(
        'emit',
        env2.cloneB,
        '--job',
        '102-tester',
        '--tool',
        'tool-a',
        '--runner',
        'rB',
        '--outcome',
        'done',
        '--findings',
        'high=0,medium=0,low=0',
      ),
    ]);
    expect(eA.status, eA.stderr).toBe(0);
    expect(eB.status, eB.stderr).toBe(0);

    // 4. Concurrent different-job claims with max_slots=1 -> exactly 1 wins, 1 loses with max_slots
    const env3 = createBareAndClones({
      tools: {
        'tool-a': {
          max_slots: 1,
          capabilities: ['code', 'browser-xvfb'],
          tiers: ['fast', 'standard'],
        },
      },
    });
    const [r3A, r3B] = await Promise.all([
      runPainelAsync(
        'claim',
        env3.cloneA,
        '101-phase-A1',
        '--tool',
        'tool-a',
        '--runner',
        'rA',
      ),
      runPainelAsync(
        'claim',
        env3.cloneB,
        '102-tester',
        '--tool',
        'tool-a',
        '--runner',
        'rB',
      ),
    ]);
    expect([r3A.status, r3B.status].sort()).toEqual([0, 1]);
    const loserOut3 = r3A.status === 1 ? r3A.stdout : r3B.stdout;
    expect(loserOut3).toContain('max_slots reached');
  }, 25_000);
});
