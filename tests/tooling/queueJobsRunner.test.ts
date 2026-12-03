// @vitest-environment node
// Phase RP2 (stage #3404, sub-issue #3527): `painel.py` additions for runner jobs — `config-check` rules for
// `context_control`, `lease_ttl_minutes` and `runner` (decisions 13, 14 and 17), `brief` (decision 4), `emit --usage`
// (decision 5), per-tool lease TTL (decision 14), pin scope (decision 2) and the `code_review` derivation (decision 19).
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-01T12:00:00Z';
const LATER_20 = '2026-12-01T12:20:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const ch = (code: number) => String.fromCharCode(code);
const NO_WORD = 'n' + ch(0xe3) + 'o';
const CONCLUDED = 'conclu' + ch(0xed) + 'da';
const CORRECTION = 'Corre' + ch(0xe7) + ch(0xe3) + 'o';
const RUNNER_SESSION = 'session_01RunnerAbc';

type JsonObj = Record<string, unknown>;

let root = '';

function runPainelWithNow(nowIso: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', nowIso, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function runPainel(...args: string[]) {
  return runPainelWithNow(NOW, ...args);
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

function makePlan(opts: { epico?: string; fases?: string; mcp?: string }): string {
  return [
    'dep=nenhuma',
    'nivel=impact: medium',
    `mcp=${opts.mcp ?? NO_WORD}`,
    `schema=${NO_WORD}`,
    `formato=${NO_WORD}`,
    `epico=${opts.epico ?? 'epic/p1'}`,
    `fases=${opts.fases ?? 'P1:#311:medium'}`,
    'toca=src/a.ts',
    'testador=R1 ; visual=nenhuma ; fast low',
  ].join(' | ');
}

function makeRow(overrides: JsonObj): JsonObj {
  return {
    order: 1,
    issue: '#301',
    title: 'Stage 301',
    kind: 'etapa',
    step: '',
    status: 'em andamento',
    pr: '',
    started: NOW,
    ended: '',
    phases: 'P1:todo',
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

const BUDGET_KEYS = {
  max_jobs_per_session: 1,
  max_session_hours: 3,
  phase_soft_minutes: 20,
  max_local_gate_cycles: 3,
  max_ci_fix_commits: 2,
  tester_batch_steps: 5,
};

function runnerTool(overrides: JsonObj = {}): JsonObj {
  return {
    max_slots: 1,
    capabilities: ['code'],
    tiers: ['standard'],
    tier_map: { standard: { model: 'model-x', effort: 'medium' } },
    lease_ttl_minutes: 200,
    context_control: { mode: 'budget', ...BUDGET_KEYS },
    runner: {
      environment: 'env-x',
      source_repo: 'owner/private-repo',
      script: 'tools/run.sh',
      quota_buckets: { q5h: 'bucket-a', qweek: 'bucket-b' },
    },
    routing: { mode: 'only', job_kinds: ['phase', 'fix'] },
    ...overrides,
  };
}

function writeTools(store: string, tools: Record<string, JsonObj>) {
  writeJson(path.join(store, 'config', 'tools.json'), { tools });
}

function initStore(tools?: Record<string, JsonObj>, board: 'on' | 'off' = 'on'): string {
  const dir = path.join(root, `store-${String(Math.random()).slice(2, 8)}`);
  const res = runPainel('init-store', dir);
  expect(res.status, res.stderr).toBe(0);
  const qPath = path.join(dir, 'config', 'queue.json');
  const qCfg = readJson<JsonObj>(qPath);
  qCfg.job_board = board;
  writeJson(qPath, qCfg);
  if (tools) writeTools(dir, tools);
  return dir;
}

function writeState(store: string, queue: JsonObj[]) {
  writeJson(path.join(store, 'state', 'queue.json'), queue);
  writeJson(path.join(store, 'state', 'meta.json'), [
    {
      runStart: NOW,
      waitingSince: '',
      updatedAt: NOW,
      current: '',
      paralelo: 4,
      merged: [],
    },
  ]);
  const res = runPainel('jobs', store, '--write');
  expect(res.status, res.stderr).toBe(0);
}

function configErrors(store: string, tools: Record<string, JsonObj>): string[] {
  writeTools(store, tools);
  const res = runPainel('config-check', store);
  if (res.status === 0) return [];
  expect(res.status).toBe(1);
  return res.stdout.split('\n').filter((l) => l.startsWith('invalid:'));
}

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = path.join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out[path.relative(dir, p)] = readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

function createBareAndClone(tools: Record<string, JsonObj>, queue: JsonObj[]) {
  const tag = String(Math.random()).slice(2, 8);
  const bare = path.join(root, `origin-${tag}.git`);
  const seed = path.join(root, `seed-${tag}`);
  const clone = path.join(root, `clone-${tag}`);
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--bare', bare]);
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', seed]);
  git(seed, 'config', 'user.name', 'Test Agent');
  git(seed, 'config', 'user.email', 'test@example.com');
  git(seed, 'remote', 'add', 'origin', bare);
  expect(runPainel('init-store', seed).status).toBe(0);
  const qPath = path.join(seed, 'config', 'queue.json');
  const qCfg = readJson<JsonObj>(qPath);
  qCfg.job_board = 'on';
  writeJson(qPath, qCfg);
  writeTools(seed, tools);
  writeState(seed, queue);
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'chore: seed store');
  git(seed, 'push', '-u', 'origin', 'main');
  execFileSync('git', ['clone', '--branch', 'main', bare, clone]);
  git(clone, 'config', 'user.name', 'Test Agent');
  git(clone, 'config', 'user.email', 'test@example.com');
  return { bare, clone };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'mapping-rp2-'));
});

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('RP2: config-check validates context_control, lease_ttl_minutes and runner (decisions 13, 14, 17)', () => {
  it('accepts the public default config, whose generic-runner carries a placeholder runner object', () => {
    const store = initStore();
    const res = runPainel('config-check', store);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stdout).toContain('config ok');
    const tools = readJson<{ tools: Record<string, JsonObj> }>(
      path.join(store, 'config', 'tools.json'),
    ).tools;
    expect(tools['generic-runner']?.runner).toBeTypeOf('object');
    const withReview = Object.entries(tools)
      .filter(([, t]) =>
        ((t.routing as JsonObj)?.job_kinds as string[])?.includes('code_review'),
      )
      .map(([id]) => id);
    expect(withReview).toEqual(['claude-code']);
  });

  it('checks context_control mode and keys per mode, one invalid line per problem', () => {
    const store = initStore();
    expect(configErrors(store, { t: runnerTool() })).toEqual([]);
    // only `mode` is required
    expect(
      configErrors(store, { t: runnerTool({ context_control: { mode: 'budget' } }) }),
    ).toEqual([]);
    expect(
      configErrors(store, {
        t: runnerTool({ context_control: { mode: 'tokens', phase_soft_tokens: 7 } }),
      }),
    ).toEqual([]);

    const badMode = configErrors(store, {
      t: runnerTool({ context_control: { mode: 'nope' } }),
    });
    expect(badMode).toHaveLength(1);
    expect(badMode[0]).toContain('tools.t.context_control.mode');

    const noMode = configErrors(store, { t: runnerTool({ context_control: {} }) });
    expect(noMode).toHaveLength(1);
    expect(noMode[0]).toContain('tools.t.context_control.mode');

    const notObject = configErrors(store, { t: runnerTool({ context_control: 'x' }) });
    expect(notObject).toHaveLength(1);
    expect(notObject[0]).toContain('tools.t.context_control');

    // values: integers >= 1 only (no 0, floats, booleans or strings)
    const badValues = configErrors(store, {
      t: runnerTool({
        context_control: {
          mode: 'budget',
          max_jobs_per_session: 0,
          max_session_hours: 1.5,
          phase_soft_minutes: true,
          max_local_gate_cycles: '3',
          max_ci_fix_commits: 2,
        },
      }),
    });
    expect(badValues).toHaveLength(4);
    for (const key of [
      'max_jobs_per_session',
      'max_session_hours',
      'phase_soft_minutes',
      'max_local_gate_cycles',
    ]) {
      expect(badValues.some((l) => l.includes(`context_control.${key}`))).toBe(true);
    }

    // a key of the other mode, or an unknown one, is invalid
    const wrongMode = configErrors(store, {
      t: runnerTool({
        context_control: { mode: 'budget', phase_soft_tokens: 5, bogus: 1 },
      }),
    });
    expect(wrongMode).toHaveLength(2);
    expect(wrongMode.some((l) => l.includes('context_control.phase_soft_tokens'))).toBe(
      true,
    );
    expect(wrongMode.some((l) => l.includes('context_control.bogus'))).toBe(true);

    const tokensBad = configErrors(store, {
      t: runnerTool({
        context_control: {
          mode: 'tokens',
          coordinator_pct_limit: 35,
          phase_soft_tokens: 270000,
          phase_hard_tokens: 0,
          tester_soft_tokens: 250000,
          max_jobs_per_session: 1,
        },
      }),
    });
    expect(tokensBad).toHaveLength(2);
    expect(tokensBad.some((l) => l.includes('context_control.phase_hard_tokens'))).toBe(
      true,
    );
    expect(
      tokensBad.some((l) => l.includes('context_control.max_jobs_per_session')),
    ).toBe(true);
  });

  it('checks the optional per-tool lease_ttl_minutes', () => {
    const store = initStore();
    expect(configErrors(store, { t: runnerTool({ lease_ttl_minutes: 1 }) })).toEqual([]);
    const { lease_ttl_minutes: _omit, ...without } = runnerTool();
    void _omit;
    expect(configErrors(store, { t: without })).toEqual([]);
    for (const bad of [0, -3, 2.5, '200', true, null]) {
      const errors = configErrors(store, { t: runnerTool({ lease_ttl_minutes: bad }) });
      expect(errors, JSON.stringify(bad)).toHaveLength(1);
      expect(errors[0]).toContain('tools.t.lease_ttl_minutes');
    }
  });

  it('checks the runner object: environment, source_repo, script and quota_buckets', () => {
    const store = initStore();
    const runner = (o: JsonObj) => ({
      environment: 'env-x',
      source_repo: 'owner/repo',
      script: 'tools/run.sh',
      ...o,
    });
    expect(configErrors(store, { t: runnerTool({ runner: runner({}) }) })).toEqual([]);

    const notObject = configErrors(store, { t: runnerTool({ runner: 'x' }) });
    expect(notObject).toHaveLength(1);
    expect(notObject[0]).toContain('tools.t.runner');

    const empties = configErrors(store, {
      t: runnerTool({ runner: runner({ environment: '', source_repo: ' ', script: 3 }) }),
    });
    expect(empties).toHaveLength(3);

    const missing = configErrors(store, {
      t: runnerTool({ runner: { environment: 'env-x' } }),
    });
    expect(missing).toHaveLength(2);
    expect(missing.some((l) => l.includes('runner.source_repo'))).toBe(true);
    expect(missing.some((l) => l.includes('runner.script'))).toBe(true);

    for (const bad of ['justname', 'a/b/c', '/repo', 'owner/', 'owner/re po']) {
      const errors = configErrors(store, {
        t: runnerTool({ runner: runner({ source_repo: bad }) }),
      });
      expect(errors, bad).toHaveLength(1);
      expect(errors[0]).toContain('runner.source_repo');
    }
    for (const bad of ['/abs/run.sh', '../run.sh', 'a/../run.sh', '..']) {
      const errors = configErrors(store, {
        t: runnerTool({ runner: runner({ script: bad }) }),
      });
      expect(errors, bad).toHaveLength(1);
      expect(errors[0]).toContain('runner.script');
    }

    expect(
      configErrors(store, {
        t: runnerTool({ runner: runner({ quota_buckets: { q5h: 'a' } }) }),
      }),
    ).toEqual([]);
    const buckets = configErrors(store, {
      t: runnerTool({ runner: runner({ quota_buckets: { q5h: '', other: 'x' } }) }),
    });
    expect(buckets).toHaveLength(2);
    expect(buckets.some((l) => l.includes('quota_buckets.q5h'))).toBe(true);
    expect(buckets.some((l) => l.includes('quota_buckets.other'))).toBe(true);
    const bucketsType = configErrors(store, {
      t: runnerTool({ runner: runner({ quota_buckets: ['q5h'] }) }),
    });
    expect(bucketsType).toHaveLength(1);
    expect(bucketsType[0]).toContain('runner.quota_buckets');
  });
});

describe('RP2: brief prints the job hand-off block (decision 4)', () => {
  function briefStore(
    opts: { fases?: string; phases?: string; mcp?: string; stage?: string } = {},
  ) {
    const store = initStore({ 'runner-tool': runnerTool() });
    writeState(store, [
      makeRow({
        stage: opts.stage ?? 'Fases',
        phases: opts.phases ?? 'P1:ok|P2:todo',
        plan: makePlan({
          fases: opts.fases ?? 'P1:#311:medium,P2:#312:high',
          mcp: opts.mcp ?? 'minor 0.9.0',
        }),
      }),
    ]);
    return store;
  }

  it('prints the keys in order for a runner job on the last phase of an MCP stage', () => {
    const store = briefStore();
    const res = runPainel('brief', store, '301-phase-P2', '--tool', 'runner-tool');
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stdout.trimEnd().split('\n')).toEqual([
      'job: 301-phase-P2',
      'kind: phase',
      'issue: #301',
      'sub_issue: #312',
      'epic: epic/p1',
      'branch: runner/301-phase-P2',
      'attempt: 1',
      'tier: standard',
      'effort: high',
      'model: model-x',
      'cli_effort: high',
      'lease_ttl_minutes: 200',
      'budget.mode: budget',
      'budget.max_jobs_per_session: 1',
      'budget.max_session_hours: 3',
      'budget.phase_soft_minutes: 20',
      'budget.max_local_gate_cycles: 3',
      'budget.max_ci_fix_commits: 2',
      'budget.tester_batch_steps: 5',
      'review: /code-review high',
      'mcp_rc: yes',
      'runner_environment: env-x',
      'runner_source: owner/private-repo',
      'runner_script: tools/run.sh',
      'runner_quota: q5h=bucket-a,qweek=bucket-b',
    ]);
  });

  it('takes model and cli_effort from the tier_map, and cli_effort is the job effort when above the map', () => {
    const store = briefStore({ phases: 'P1:todo|P2:todo' });
    const medium = runPainel('brief', store, '301-phase-P1', '--tool', 'runner-tool');
    expect(medium.status, medium.stdout + medium.stderr).toBe(0);
    expect(medium.stdout).toContain('model: model-x\n');
    expect(medium.stdout).toContain('effort: medium\n');
    expect(medium.stdout).toContain('cli_effort: medium\n');

    // the map says `high` and the job is `medium`: the map's effort stays
    const store2 = initStore({
      'runner-tool': runnerTool({
        tier_map: { standard: { model: 'model-y', effort: 'high' } },
      }),
    });
    writeState(store2, [makeRow({ plan: makePlan({}), phases: 'P1:todo' })]);
    const res = runPainel('brief', store2, '301-phase-P1', '--tool', 'runner-tool');
    expect(res.stdout).toContain('model: model-y\n');
    expect(res.stdout).toContain('cli_effort: high\n');
  });

  it('--effort only lowers cli_effort and leaves effort and review alone (canary D, #3670)', () => {
    const store = briefStore();
    const brief = (e: string) =>
      runPainel('brief', store, '301-phase-P2', '--tool', 'runner-tool', '--effort', e);
    const low = brief('medium').stdout;
    expect(low).toContain('effort: high\n');
    expect(low).toContain('cli_effort: medium\n');
    expect(low).toContain('review: /code-review high\n');
    for (const bad of ['xhigh', 'bogus']) expect(brief(bad).status, bad).toBe(2);
  });

  it('derives review (none, the effort at high and above, --review) and mcp_rc (last phase only, never on fix)', () => {
    const store = briefStore({ phases: 'P1:todo|P2:todo' });
    const first = runPainel('brief', store, '301-phase-P1', '--tool', 'runner-tool');
    expect(first.stdout).toContain('review: none\n');
    expect(first.stdout).toContain('mcp_rc: no\n');

    const forced = runPainel(
      'brief',
      store,
      '301-phase-P1',
      '--tool',
      'runner-tool',
      '--review',
      'high',
    );
    expect(forced.status, forced.stdout + forced.stderr).toBe(0);
    expect(forced.stdout).toContain('review: /code-review high\n');

    const bad = runPainel(
      'brief',
      store,
      '301-phase-P1',
      '--tool',
      'runner-tool',
      '--review',
      'huge',
    );
    expect(bad.status).not.toBe(0);

    const optOut = briefStore({ mcp: NO_WORD });
    const last = runPainel('brief', optOut, '301-phase-P2', '--tool', 'runner-tool');
    expect(last.stdout).toContain('mcp_rc: no\n');

    // a fix job is never mcp_rc, even on an MCP stage
    const fixStore = briefStore({
      stage: CORRECTION,
      phases: 'P1:ok|P2:ok|CL1:todo',
    });
    const fix = runPainel('brief', fixStore, '301-fix-CL1', '--tool', 'runner-tool');
    expect(fix.status, fix.stdout + fix.stderr).toBe(0);
    expect(fix.stdout).toContain('kind: fix\n');
    expect(fix.stdout).toContain('mcp_rc: no\n');
  });

  it('prints runner_quota none without quota_buckets, and no budget lines without context_control', () => {
    const { context_control: _cc, ...noBudget } = runnerTool({
      runner: { environment: 'env-x', source_repo: 'owner/repo', script: 'run.sh' },
    });
    void _cc;
    const store = initStore({ 'runner-tool': noBudget });
    writeState(store, [makeRow({})]);
    const res = runPainel('brief', store, '301-phase-P1', '--tool', 'runner-tool');
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stdout).toContain('runner_quota: none\n');
    expect(res.stdout).not.toContain('budget.');
  });

  it('exits 1 with `brief: <reason>` for a missing job, tool or runner object, and writes nothing', () => {
    const store = initStore({
      'runner-tool': runnerTool(),
      'plain-tool': {
        max_slots: 1,
        capabilities: ['code'],
        tiers: ['standard'],
      },
    });
    writeState(store, [makeRow({})]);
    const before = snapshot(store);

    const noJob = runPainel('brief', store, '999-phase-P9', '--tool', 'runner-tool');
    expect(noJob.status).toBe(1);
    expect(noJob.stdout).toMatch(/^brief: .*999-phase-P9/m);

    const noTool = runPainel('brief', store, '301-phase-P1', '--tool', 'ghost');
    expect(noTool.status).toBe(1);
    expect(noTool.stdout).toMatch(/^brief: .*ghost/m);

    const noRunner = runPainel('brief', store, '301-phase-P1', '--tool', 'plain-tool');
    expect(noRunner.status).toBe(1);
    expect(noRunner.stdout).toMatch(/^brief: .*runner/m);

    expect(snapshot(store)).toEqual(before);
    const ok = runPainel('brief', store, '301-phase-P1', '--tool', 'runner-tool');
    expect(ok.status).toBe(0);
    expect(snapshot(store)).toEqual(before);
  });

  it('is rejected inside apply', () => {
    const store = briefStore();
    const res = spawnSync(
      'python3',
      [SCRIPT, '--now', NOW, 'apply', path.join(store, 'state'), '-'],
      { encoding: 'utf8', input: 'brief x --tool y\n', timeout: SUBPROCESS_TIMEOUT },
    );
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('`brief`');
  });
});

describe('RP2: per-tool lease TTL and a coordinator acting for a runner (decision 14)', () => {
  const queue = [makeRow({})];

  it('claim and heartbeat use the tool lease_ttl_minutes, and today values without it', () => {
    const { clone } = createBareAndClone(
      {
        'runner-tool': runnerTool({ lease_ttl_minutes: 200 }),
        'plain-tool': {
          max_slots: 1,
          capabilities: ['code'],
          tiers: ['standard'],
        },
      },
      queue,
    );
    const claim = runPainel(
      'claim',
      clone,
      '301-phase-P1',
      '--tool',
      'runner-tool',
      '--runner',
      RUNNER_SESSION,
    );
    expect(claim.status, claim.stdout + claim.stderr).toBe(0);
    expect(claim.stdout).toContain('claimed: 301-phase-P1 until 2026-12-01T15:20:00Z');
    const beat = runPainelWithNow(
      LATER_20,
      'heartbeat',
      clone,
      '301-phase-P1',
      '--runner',
      RUNNER_SESSION,
    );
    expect(beat.status, beat.stdout + beat.stderr).toBe(0);
    expect(beat.stdout).toContain('heartbeat: 301-phase-P1 until 2026-12-01T15:40:00Z');

    const plain = createBareAndClone(
      { 'plain-tool': { max_slots: 1, capabilities: ['code'], tiers: ['standard'] } },
      queue,
    );
    const claim2 = runPainel(
      'claim',
      plain.clone,
      '301-phase-P1',
      '--tool',
      'plain-tool',
      '--runner',
      'r1',
    );
    expect(claim2.status, claim2.stdout + claim2.stderr).toBe(0);
    expect(claim2.stdout).toContain('until 2026-12-01T12:45:00Z');
    const beat2 = runPainelWithNow(
      LATER_20,
      'heartbeat',
      plain.clone,
      '301-phase-P1',
      '--runner',
      'r1',
    );
    expect(beat2.stdout).toContain('until 2026-12-01T13:05:00Z');
  });

  it('claim, heartbeat and emit work with another session id as --runner, and the lease must name it', () => {
    const { clone } = createBareAndClone({ 'runner-tool': runnerTool() }, queue);
    expect(
      runPainel(
        'claim',
        clone,
        '301-phase-P1',
        '--tool',
        'runner-tool',
        '--runner',
        RUNNER_SESSION,
      ).status,
    ).toBe(0);
    const other = runPainel(
      'heartbeat',
      clone,
      '301-phase-P1',
      '--runner',
      'session_01Other',
    );
    expect(other.status).toBe(1);
    expect(other.stdout).toContain('lease lost: 301-phase-P1');
    const wrongEmit = runPainel(
      'emit',
      clone,
      '--job',
      '301-phase-P1',
      '--tool',
      'runner-tool',
      '--runner',
      'session_01Other',
      '--outcome',
      'failed',
    );
    expect(wrongEmit.status).toBe(1);
    expect(wrongEmit.stdout).toContain('lease lost: 301-phase-P1');
    const emit = runPainel(
      'emit',
      clone,
      '--job',
      '301-phase-P1',
      '--tool',
      'runner-tool',
      '--runner',
      RUNNER_SESSION,
      '--outcome',
      'done',
      '--pr',
      '12',
    );
    expect(emit.status, emit.stdout + emit.stderr).toBe(0);
    const files = readdirSync(path.join(clone, 'events', 'inbox')).filter((f) =>
      f.endsWith('.json'),
    );
    expect(files).toHaveLength(1);
    const ev = readJson<JsonObj>(path.join(clone, 'events', 'inbox', files[0] as string));
    expect(ev.runner).toBe(RUNNER_SESSION);
  });
});

describe('RP2: emit --usage and the reconcile log suffix (decision 5)', () => {
  const USAGE =
    'in=1200,out=300,cache=50,wall=840,runs=2,bypass=0,q5h=0.92-0.81,qweek=0.97-0.96';
  const queue = [makeRow({})];

  function claimed() {
    const { clone } = createBareAndClone({ 'runner-tool': runnerTool() }, queue);
    expect(
      runPainel(
        'claim',
        clone,
        '301-phase-P1',
        '--tool',
        'runner-tool',
        '--runner',
        RUNNER_SESSION,
      ).status,
    ).toBe(0);
    return clone;
  }

  function emitArgs(clone: string, ...extra: string[]) {
    return [
      'emit',
      clone,
      '--job',
      '301-phase-P1',
      '--tool',
      'runner-tool',
      '--runner',
      RUNNER_SESSION,
      '--outcome',
      'done',
      '--pr',
      '12',
      ...extra,
    ];
  }

  it('stores the usage object on the event', () => {
    const clone = claimed();
    const res = runPainel(...emitArgs(clone, '--usage', USAGE));
    expect(res.status, res.stdout + res.stderr).toBe(0);
    const inbox = path.join(clone, 'events', 'inbox');
    const file = readdirSync(inbox).find((f) => f.endsWith('.json')) as string;
    const ev = readJson<JsonObj>(path.join(inbox, file));
    expect(ev.usage).toEqual({
      in: 1200,
      out: 300,
      cache: 50,
      wall: 840,
      runs: 2,
      bypass: 0,
      q5h: '0.92-0.81',
      qweek: '0.97-0.96',
    });
    expect(ev.v).toBe(1);
  });

  it('accepts a subset of the keys, and keeps the event without usage when it is not given', () => {
    const clone = claimed();
    const res = runPainel(...emitArgs(clone, '--usage', 'in=5,runs=1'));
    expect(res.status, res.stdout + res.stderr).toBe(0);
    const inbox = path.join(clone, 'events', 'inbox');
    const file = readdirSync(inbox).find((f) => f.endsWith('.json')) as string;
    expect(readJson<JsonObj>(path.join(inbox, file)).usage).toEqual({ in: 5, runs: 1 });

    const clone2 = claimed();
    expect(runPainel(...emitArgs(clone2)).status).toBe(0);
    const inbox2 = path.join(clone2, 'events', 'inbox');
    const file2 = readdirSync(inbox2).find((f) => f.endsWith('.json')) as string;
    expect('usage' in readJson<JsonObj>(path.join(inbox2, file2))).toBe(false);
  });

  it('rejects a bad key or value as a usage error and writes no event', () => {
    const clone = claimed();
    const bad = [
      '',
      'in',
      'in=',
      'in=-1',
      'in=1.5',
      'in=abc',
      'out=1,out=2',
      'tokens=5',
      'q5h=0.9',
      'q5h=a-b',
      'q5h=0.9-0.8-0.7',
      'qweek=',
      'wall=1;runs=2',
      'q5h=1.5-0.5',
    ];
    for (const usage of bad) {
      const res = runPainel(...emitArgs(clone, '--usage', usage));
      expect(res.status, `usage ${JSON.stringify(usage)}`).toBe(2);
      expect(res.stderr).toContain('usage');
    }
    const inbox = path.join(clone, 'events', 'inbox');
    expect(
      existsSync(inbox) ? readdirSync(inbox).filter((f) => f.endsWith('.json')) : [],
    ).toEqual([]);
  });

  function inboxStore() {
    const store = initStore({ 'runner-tool': runnerTool() });
    writeState(store, queue);
    return store;
  }

  function dropEvent(store: string, name: string, extra: JsonObj) {
    writeJson(path.join(store, 'events', 'inbox', name), {
      v: 1,
      type: 'job_result',
      job: '301-phase-P1',
      tool: 'runner-tool',
      runner: RUNNER_SESSION,
      attempt: 1,
      outcome: 'done',
      pr: 12,
      at: NOW,
      ...extra,
    });
  }

  function logTexts(store: string): string[] {
    return readJson<Array<{ text: string }>>(path.join(store, 'state', 'log.json')).map(
      (e) => e.text,
    );
  }

  it('reconcile appends " usage <k=v,...>" to the log line, in the documented key order', () => {
    const store = inboxStore();
    dropEvent(store, '20261201T120000Z-runner-tool-301-phase-P1.json', {
      note: 'all green',
      usage: {
        q5h: '0.92-0.81',
        bypass: 0,
        in: 1200,
        runs: 2,
        out: 300,
        wall: 840,
        cache: 50,
        qweek: '0.97-0.96',
      },
    });
    const res = runPainel('reconcile', store);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(logTexts(store)).toContain(
      `runner-tool 301-phase-P1: done (PR #12): all green usage ${USAGE}`,
    );
  });

  it("keeps today's line for an event without usage, and rejects an event with a malformed usage", () => {
    const plain = inboxStore();
    dropEvent(plain, '20261201T120000Z-runner-tool-301-phase-P1.json', {});
    expect(runPainel('reconcile', plain).status).toBe(0);
    expect(logTexts(plain)).toContain('runner-tool 301-phase-P1: done (PR #12)');
    expect(logTexts(plain).some((t) => t.includes(' usage '))).toBe(false);

    const bad = inboxStore();
    const name = '20261201T120000Z-runner-tool-301-phase-P1.json';
    dropEvent(bad, name, { usage: { in: -1 } });
    const res = runPainel('reconcile', bad);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stdout).toContain('1 rejected');
    expect(existsSync(path.join(bad, 'events', 'inbox', name))).toBe(false);
  });
});

describe('RP2: pin scope follows the pinned tool routing.job_kinds (decision 2)', () => {
  const scoped = {
    'tool-a': {
      max_slots: 3,
      capabilities: ['code'],
      tiers: ['standard', 'fast'],
      routing: { mode: 'only', job_kinds: ['phase', 'fix'] },
    },
    'tool-b': {
      max_slots: 3,
      capabilities: ['code', 'browser-xvfb'],
      tiers: ['standard', 'fast'],
    },
  };

  function seed(tools: Record<string, JsonObj>, pin: string) {
    const store = initStore(tools);
    writeState(store, [
      makeRow({
        order: 1,
        issue: '#301',
        stage: 'Fases',
        phases: 'P1:todo',
        plan: makePlan({ epico: 'epic/one', fases: 'P1:#311:medium' }),
        toolPin: pin,
      }),
      makeRow({
        order: 2,
        issue: '#302',
        stage: 'Testador',
        phases: 'T1:ok',
        plan: makePlan({ epico: 'epic/two', fases: 'T1:#321:medium' }),
        toolPin: pin,
      }),
    ]);
    return store;
  }

  it('routes the unlisted job kinds of a pinned row as unpinned, and keeps the listed ones pinned', () => {
    const store = seed(scoped, 'tool-a');
    // the phase is a listed kind: pinned to tool-a, so tool-b cannot take it
    const bPhase = runPainel('next', store, '--tool', 'tool-b');
    expect(bPhase.stdout.trim()).toContain('next: 302-tester');
    const aNext = runPainel('next', store, '--tool', 'tool-a');
    expect(aNext.stdout.trim()).toContain('next: 301-phase-P1');
    // the tester is not listed: tool-b takes it as if unpinned (tool-a, `only`, filters it out)
    const claimDry = runPainel('next', store, '--tool', 'tool-b');
    expect(claimDry.stdout).toContain('302-tester');
    expect(runPainel('jobs', store).stdout).not.toContain('pinned to tool-a');
  });

  it('keeps `pinned to <tool>: missing <cap>` for a kind inside the list, and everything pinned without a list', () => {
    const noBrowser = {
      'tool-c': {
        max_slots: 3,
        capabilities: ['code'],
        tiers: ['standard', 'fast'],
        routing: { mode: 'prefer', job_kinds: ['phase', 'tester'] },
      },
      'tool-b': scoped['tool-b'],
    };
    const inList = seed(noBrowser, 'tool-c');
    expect(runPainel('jobs', inList).stdout).toContain(
      'pinned to tool-c: missing browser-xvfb',
    );

    const noList = {
      'tool-d': { max_slots: 3, capabilities: ['code'], tiers: ['standard', 'fast'] },
      'tool-b': scoped['tool-b'],
    };
    const withoutList = seed(noList, 'tool-d');
    expect(runPainel('jobs', withoutList).stdout).toContain(
      'pinned to tool-d: missing browser-xvfb',
    );
    const bNext = runPainel('next', withoutList, '--tool', 'tool-b');
    expect(bNext.stdout.trim()).toBe('next: none (no eligible job)');
  });
});

describe('RP2: the claim re-check after a push race keeps the pin scope (review finding)', () => {
  it('does not lose a claim of a job outside the pinned tool job_kinds when the first push is rejected', () => {
    const tools = {
      'tool-a': {
        max_slots: 2,
        capabilities: ['code'],
        tiers: ['standard', 'fast'],
        routing: { mode: 'only', job_kinds: ['phase', 'fix'] },
      },
      'tool-b': {
        max_slots: 2,
        capabilities: ['code', 'browser-xvfb'],
        tiers: ['standard', 'fast'],
      },
    };
    const { bare, clone } = createBareAndClone(tools, [
      makeRow({
        issue: '#302',
        stage: 'Testador',
        phases: 'T1:ok',
        plan: makePlan({ epico: 'epic/two', fases: 'T1:#321:medium' }),
        toolPin: 'tool-a',
      }),
    ]);
    const other = path.join(root, 'other-clone');
    execFileSync('git', ['clone', '--branch', 'main', bare, other]);
    git(other, 'config', 'user.name', 'Other');
    git(other, 'config', 'user.email', 'other@example.com');
    // The first push of the claim is rejected: the hook moves origin ahead once, so `claim` rebases and re-checks.
    const mark = path.join(root, 'hook-ran');
    const hook = path.join(clone, '.git', 'hooks', 'pre-push');
    writeFileSync(
      hook,
      [
        '#!/bin/sh',
        `if [ ! -f "${mark}" ]; then`,
        `  touch "${mark}"`,
        '  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE',
        `  echo x >> "${other}/other.txt"`,
        `  git -C "${other}" add -A && git -C "${other}" commit -qm other && git -C "${other}" push -q origin HEAD:main`,
        'fi',
        'exit 0',
        '',
      ].join('\n'),
    );
    chmodSync(hook, 0o755);
    const res = runPainel(
      'claim',
      clone,
      '302-tester',
      '--tool',
      'tool-b',
      '--runner',
      RUNNER_SESSION,
    );
    expect(existsSync(mark)).toBe(true);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stdout).toContain('claimed: 302-tester');
  });
});

describe('RP2: the row field review and the code_review derivation (decision 19)', () => {
  function reviewRow(overrides: JsonObj = {}) {
    return makeRow({
      issue: '#401',
      status: CONCLUDED,
      stage: '',
      phases: 'P1:ok',
      phasesTotal: 1,
      phasesDone: 1,
      plan: makePlan({ epico: 'epic/four', fases: 'P1:#411:medium' }),
      ...overrides,
    });
  }

  it('accepts review pending, closing, done, failed or empty on `row`, and nothing else', () => {
    const store = initStore();
    const stateDir = path.join(store, 'state');
    writeState(store, [reviewRow()]);
    for (const value of ['pending', 'closing', 'done', 'failed', '']) {
      const res = runPainel('row', stateDir, '#401', `review=${value}`);
      expect(res.status, `${value}: ${res.stderr}`).toBe(0);
      expect(readJson<JsonObj[]>(path.join(stateDir, 'queue.json'))[0]?.review).toBe(
        value,
      );
    }
    const bad = runPainel('row', stateDir, '#401', 'review=later');
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('review');
  });

  it('derives <digits>-code_review only for a finished row with review=pending', () => {
    const store = initStore();
    writeState(store, [reviewRow({ review: 'pending' })]);
    const jobs = runPainel('jobs', store, '--write');
    expect(jobs.status, jobs.stderr).toBe(0);
    expect(jobs.stdout).toContain('401-code_review standard/high requires=code');
    const job = readJson<JsonObj>(path.join(store, 'jobs', '401-code_review.json'));
    expect(job.kind).toBe('code_review');
    expect(job.tier).toBe('standard');
    expect(job.effort).toBe('high');
    expect(job.requires).toEqual(['code']);
    expect(job.issue).toBe('#401');

    for (const value of ['closing', 'done', 'failed', '']) {
      writeState(store, [reviewRow({ review: value })]);
      const res = runPainel('jobs', store);
      expect(res.stdout, value).not.toContain('code_review');
    }
    // a row that is not finished gets none, even with review=pending
    writeState(store, [
      reviewRow({
        review: 'pending',
        status: 'em andamento',
        stage: 'Fases',
        phases: 'P1:todo',
        phasesDone: 0,
      }),
    ]);
    expect(runPainel('jobs', store).stdout).not.toContain('code_review');
  });

  it('is not pinned: a pin on the row never keeps another tool from taking it', () => {
    const store = initStore({
      'tool-a': { max_slots: 2, capabilities: ['code'], tiers: ['standard'] },
      'tool-b': { max_slots: 2, capabilities: ['code'], tiers: ['standard'] },
    });
    writeState(store, [reviewRow({ review: 'pending', toolPin: 'tool-a' })]);
    const res = runPainel('next', store, '--tool', 'tool-b');
    expect(res.stdout.trim()).toContain('next: 401-code_review');
    expect(runPainel('jobs', store).stdout).not.toContain('pinned to');
  });
});

describe('RP2: reconcile keeps a finished epic out of the failure paths of its code_review job (review finding)', () => {
  function reviewStore() {
    const store = initStore({
      'tool-a': { max_slots: 2, capabilities: ['code'], tiers: ['standard'] },
    });
    writeState(store, [
      makeRow({
        issue: '#401',
        status: CONCLUDED,
        stage: '',
        phases: 'P1:ok',
        phasesTotal: 1,
        phasesDone: 1,
        review: 'pending',
        plan: makePlan({ epico: 'epic/four', fases: 'P1:#411:medium' }),
      }),
    ]);
    return store;
  }

  function drop(store: string, name: string, outcome: string) {
    writeJson(path.join(store, 'events', 'inbox', name), {
      v: 1,
      type: 'job_result',
      job: '401-code_review',
      tool: 'tool-a',
      runner: 'r1',
      attempt: 1,
      outcome,
      at: NOW,
      note: 'n',
    });
  }

  function rowOf(store: string): JsonObj {
    return readJson<JsonObj[]>(path.join(store, 'state', 'queue.json'))[0] as JsonObj;
  }

  it('sets review=done on a done result, so the job is not derived again', () => {
    const store = reviewStore();
    drop(store, '20261201T120000Z-tool-a-401-code_review.json', 'done');
    const res = runPainel('reconcile', store);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(rowOf(store).review).toBe('done');
    expect(existsSync(path.join(store, 'jobs', '401-code_review.json'))).toBe(false);
  });

  it('never turns the finished row into falhou, after failed results or a double lease expiry', () => {
    const store = reviewStore();
    for (let i = 1; i <= 3; i += 1) {
      drop(store, `2026120112000${i}Z-tool-a-401-code_review.json`, 'failed');
      expect(runPainel('reconcile', store).status).toBe(0);
    }
    expect(rowOf(store).status).toBe(CONCLUDED);
    // the last attempt ends the review: the job is not derived again forever (review finding)
    expect(rowOf(store).review).toBe('failed');
    expect(existsSync(path.join(store, 'jobs', '401-code_review.json'))).toBe(false);
  });

  it('a code_review lease that expires twice ends the review as failed, not derived again', () => {
    const store = reviewStore();
    for (let i = 0; i < 2; i += 1) {
      writeJson(path.join(store, 'leases', '401-code_review.json'), {
        v: 1,
        job: '401-code_review',
        tool: 'tool-a',
        runner: 'r1',
        attempt: 1,
        claimed_at: '2026-12-01T10:00:00Z',
        heartbeat_at: '2026-12-01T10:00:00Z',
        expires_at: '2026-12-01T11:00:00Z',
      });
      expect(runPainel('reconcile', store).status).toBe(0);
    }
    expect(rowOf(store).status).toBe(CONCLUDED);
    expect(rowOf(store).review).toBe('failed');
    expect(existsSync(path.join(store, 'jobs', '401-code_review.json'))).toBe(false);
  });
});
