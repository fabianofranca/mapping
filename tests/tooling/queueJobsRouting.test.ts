// @vitest-environment node
// Phase JL2 (stage #3403, issue #3446): Routing (`next --tool`), tool pin (`pin`),
// per-tool slots (`max_slots`), capability/tier checks, and `apply` batch handling.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-01T12:00:00Z';
const LATER = '2026-12-01T13:00:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const NO_WORD = 'n' + '\u00e3' + 'o';

type JsonObj = Record<string, unknown>;

let root = '';

function runPainel(...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function runPainelWithInput(input: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    input,
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function writeJson(filePath: string, data: unknown) {
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function makePlan(opts: {
  epico?: string;
  fases?: string;
  toca?: string;
  nivel?: string;
  testador?: string;
}): string {
  return [
    'dep=nenhuma',
    `nivel=${opts.nivel ?? 'impact: medium'}`,
    `mcp=${NO_WORD}`,
    `schema=${NO_WORD}`,
    `formato=${NO_WORD}`,
    `epico=${opts.epico ?? 'epic/alpha'}`,
    `fases=${opts.fases ?? 'A1:#201:medium'}`,
    `toca=${opts.toca ?? 'src/a.ts'}`,
    `testador=${opts.testador ?? 'R1 ; visual=nenhuma ; fast low'}`,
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

function initBoardOnStore(toolsOverride?: Record<string, JsonObj>): string {
  const dir = path.join(root, 'store');
  const res = runPainel('init-store', dir);
  expect(res.status, res.stderr).toBe(0);
  const qPath = path.join(dir, 'config', 'queue.json');
  const qCfg = readJson<JsonObj>(qPath);
  qCfg.job_board = 'on';
  writeJson(qPath, qCfg);
  if (toolsOverride) {
    writeJson(path.join(dir, 'config', 'tools.json'), { tools: toolsOverride });
  }
  return dir;
}

function writeStoreState(
  storeDir: string,
  queue: JsonObj[],
  metaOverrides: JsonObj = {},
) {
  writeJson(path.join(storeDir, 'state', 'queue.json'), queue);
  writeJson(path.join(storeDir, 'state', 'meta.json'), [
    {
      runStart: NOW,
      waitingSince: '',
      updatedAt: NOW,
      current: '',
      paralelo: 4,
      merged: [],
      ...metaOverrides,
    },
  ]);
  const jRes = runPainel('jobs', storeDir, '--write');
  expect(jRes.status, jRes.stderr).toBe(0);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'mapping-jl2-'));
});

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('JL2: next --tool, capabilities, tiers, max_slots and routing (decisions 3 and 10)', () => {
  it('refuses next with exit 3 when job_board is off', () => {
    const dir = path.join(root, 'off-store');
    expect(runPainel('init-store', dir).status).toBe(0);
    const res = runPainel('next', dir, '--tool', 'claude-code');
    expect(res.status).toBe(3);
    expect(res.stdout + res.stderr).toContain(
      'job board is off (config/queue.json job_board)',
    );
  });

  it('enforces capabilities, tiers (from tiers and tier_map), max_slots and prints model or inherit', () => {
    const store = initBoardOnStore({
      'tool-a': {
        max_slots: 1,
        capabilities: ['code'],
        tiers: ['standard'],
      },
      'tool-b': {
        max_slots: 2,
        capabilities: ['code', 'browser-xvfb', 'claude-design'],
        tier_map: {
          fast: { model: 'fast-model-v1', effort: 'medium' },
          standard: { model: 'std-model-v1', effort: 'high' },
        },
      },
    });

    writeStoreState(store, [
      makeRow({
        order: 1,
        issue: '#101',
        stage: 'Testador',
        phases: 'A1:ok',
        plan: makePlan({
          epico: 'epic/one',
          fases: 'A1:#111:medium',
          toca: 'src/one.ts',
        }),
      }),
      makeRow({
        order: 2,
        issue: '#102',
        stage: 'Fechamento',
        phases: 'B1:ok',
        plan: makePlan({ epico: 'epic/two', fases: 'B1:#121:high', toca: 'src/two.ts' }),
      }),
      makeRow({
        order: 3,
        issue: '#103',
        stage: 'Fases',
        phases: 'C1:todo',
        plan: makePlan({
          epico: 'epic/three',
          fases: 'C1:#131:medium',
          toca: 'src/three.ts',
        }),
      }),
    ]);

    // tool-a lacks browser-xvfb (101-tester) and claude-design (102-closing), so it picks 103-phase-C1 with model=inherit
    const rA = runPainel('next', store, '--tool', 'tool-a');
    expect(rA.status, rA.stderr).toBe(0);
    expect(rA.stdout.trim()).toBe(
      'next: 103-phase-C1 kind=phase issue=#103 tier=standard effort=medium model=inherit',
    );

    // tool-b has browser-xvfb and fast in tier_map, so it picks order 1 (101-tester) with model=fast-model-v1
    const rB = runPainel('next', store, '--tool', 'tool-b');
    expect(rB.status, rB.stderr).toBe(0);
    expect(rB.stdout.trim()).toBe(
      'next: 101-tester kind=tester issue=#101 tier=fast effort=low model=fast-model-v1',
    );

    // Lease 103-phase-C1 to tool-a -> tool-a reaches max_slots (1/1)
    writeJson(path.join(store, 'leases', '103-phase-C1.json'), {
      v: 1,
      job: '103-phase-C1',
      tool: 'tool-a',
      runner: 'r1',
      attempt: 1,
      claimed_at: NOW,
      heartbeat_at: NOW,
      expires_at: LATER,
    });
    const rFull = runPainel('next', store, '--tool', 'tool-a');
    expect(rFull.status, rFull.stderr).toBe(0);
    expect(rFull.stdout.trim()).toBe('next: none (max_slots reached (1/1))');

    // Replace with an expired lease file: does not count toward max_slots, but still blocks that job until reconcile deletes it
    writeJson(path.join(store, 'leases', '103-phase-C1.json'), {
      v: 1,
      job: '103-phase-C1',
      tool: 'tool-a',
      runner: 'r1',
      attempt: 1,
      claimed_at: '2026-12-01T10:00:00Z',
      heartbeat_at: '2026-12-01T10:00:00Z',
      expires_at: '2026-12-01T11:00:00Z',
    });
    const rExpired = runPainel('next', store, '--tool', 'tool-a');
    expect(rExpired.status, rExpired.stderr).toBe(0);
    expect(rExpired.stdout.trim()).toBe('next: none (no eligible job)');
  });

  it('honors routing mode only against job_kinds, issue_kinds, efforts and severities, and prefer ordering', () => {
    const store = initBoardOnStore({
      'tool-only': {
        max_slots: 2,
        capabilities: ['code'],
        tiers: ['fast', 'standard'],
        routing: {
          mode: 'only',
          job_kinds: ['phase'],
          issue_kinds: ['bug'],
          efforts: ['high'],
          severities: ['high'],
        },
      },
      'tool-prefer': {
        max_slots: 2,
        capabilities: ['code'],
        tiers: ['fast', 'standard'],
        routing: {
          mode: 'prefer',
          severities: ['high'],
        },
      },
    });

    writeStoreState(store, [
      // order 1: etapa, medium effort, low impact
      makeRow({
        order: 1,
        issue: '#201',
        kind: 'etapa',
        phases: 'A1:todo',
        plan: makePlan({
          nivel: 'impact: low',
          epico: 'epic/low',
          fases: 'A1:#211:medium',
          toca: 'src/low.ts',
        }),
      }),
      // order 2: bug, high effort, high severity -> matches tool-only and preferred by tool-prefer
      makeRow({
        order: 2,
        issue: '#202',
        kind: 'bug',
        phases: 'B1:todo',
        plan: makePlan({
          nivel: 'severity: high',
          epico: 'epic/bug',
          fases: 'B1:#221:high',
          toca: 'src/bug.ts',
        }),
      }),
    ]);

    const rOnly = runPainel('next', store, '--tool', 'tool-only');
    expect(rOnly.status, rOnly.stderr).toBe(0);
    expect(rOnly.stdout.trim()).toContain('next: 202-phase-B1');

    // tool-prefer picks matching order 2 before non-matching order 1
    const rPref1 = runPainel('next', store, '--tool', 'tool-prefer');
    expect(rPref1.status, rPref1.stderr).toBe(0);
    expect(rPref1.stdout.trim()).toContain('next: 202-phase-B1');

    // Once 202-phase-B1 is leased, tool-prefer falls back to order 1, while tool-only gets none
    writeJson(path.join(store, 'leases', '202-phase-B1.json'), {
      v: 1,
      job: '202-phase-B1',
      tool: 'other-tool',
      runner: 'r2',
      attempt: 1,
      claimed_at: NOW,
      heartbeat_at: NOW,
      expires_at: LATER,
    });

    const rPref2 = runPainel('next', store, '--tool', 'tool-prefer');
    expect(rPref2.status, rPref2.stderr).toBe(0);
    expect(rPref2.stdout.trim()).toContain('next: 201-phase-A1');

    const rOnlyNone = runPainel('next', store, '--tool', 'tool-only');
    expect(rOnlyNone.status, rOnlyNone.stderr).toBe(0);
    expect(rOnlyNone.stdout.trim()).toBe('next: none (no eligible job)');
  });
});

describe('JL2: pin, pin --clear, apply integration and missing capability warning (decision 11)', () => {
  it('pins and unpins rows, logs changes, rejects unknown tools, overrides routing filters, respects capabilities/tiers and the pin scope, and works in apply', () => {
    const store = initBoardOnStore({
      'tool-a': {
        max_slots: 2,
        capabilities: ['code'],
        tiers: ['standard'],
        routing: {
          mode: 'only',
          // RP2 (decision 2 of #3404): a pin applies only to the kinds listed here, so `phase` is listed and
          // `issue_kinds` is what the pin overrides.
          job_kinds: ['phase', 'fix'],
          issue_kinds: ['bug'],
        },
      },
      'tool-b': {
        max_slots: 2,
        capabilities: ['code', 'browser-xvfb'],
        tiers: ['fast', 'standard'],
      },
    });
    const stateDir = path.join(store, 'state');

    writeStoreState(store, [
      makeRow({
        order: 1,
        issue: '#301',
        stage: 'Fases',
        phases: 'P1:todo',
        plan: makePlan({ epico: 'epic/p1', fases: 'P1:#311:medium', toca: 'src/p1.ts' }),
      }),
      makeRow({
        order: 2,
        issue: '#302',
        stage: 'Testador',
        phases: 'T1:ok',
        plan: makePlan({ epico: 'epic/t1', fases: 'T1:#321:medium', toca: 'src/t1.ts' }),
      }),
    ]);

    // Refuses unknown tool not present in config/tools.json
    const badPin = runPainel('pin', stateDir, '#301', 'ghost-tool');
    expect(badPin.status).toBe(2);
    expect(badPin.stderr).toContain('ghost-tool');

    // Pin #301 to tool-a via apply batch
    const applyPin = runPainelWithInput("pin '#301' tool-a\n", 'apply', stateDir, '-');
    expect(applyPin.status, applyPin.stderr).toBe(0);

    const queue = readJson<JsonObj[]>(path.join(stateDir, 'queue.json'));
    expect(queue.find((r) => r.issue === '#301')?.toolPin).toBe('tool-a');
    const log = readJson<Array<{ text: string }>>(path.join(stateDir, 'log.json'));
    expect(
      log.some((entry) => entry.text.includes('#301') && entry.text.includes('tool-a')),
    ).toBe(true);

    // Pin overrides tool-a's routing.mode=only (issue_kinds=['bug']) -> tool-a gets 301-phase-P1
    const rA = runPainel('next', store, '--tool', 'tool-a');
    expect(rA.status, rA.stderr).toBe(0);
    expect(rA.stdout.trim()).toContain('next: 301-phase-P1');

    // tool-b cannot take pinned #301, so it gets 302-tester
    const rB = runPainel('next', store, '--tool', 'tool-b');
    expect(rB.status, rB.stderr).toBe(0);
    expect(rB.stdout.trim()).toContain('next: 302-tester');

    // Pin #302 (tester, requires browser-xvfb) to tool-a (lacks browser-xvfb): the tester is not in tool-a's
    // job_kinds, so the pin does not apply to it (decision 2 of #3404): `jobs` prints no `pinned to` warning for it
    // (the warning for a listed kind is in queueJobsRunner.test.ts)
    expect(runPainel('pin', stateDir, '#302', 'tool-a').status).toBe(0);
    const jobsOut = runPainel('jobs', store);
    expect(jobsOut.status, jobsOut.stderr).toBe(0);
    expect(jobsOut.stdout).not.toContain('pinned to tool-a');

    // Clear pin on #301 -> tool-a no longer matches #301 (routing.mode=only) nor #302 (missing cap)
    const clearRes = runPainel('pin', stateDir, '#301', '--clear');
    expect(clearRes.status, clearRes.stderr).toBe(0);
    expect(
      readJson<JsonObj[]>(path.join(stateDir, 'queue.json')).find(
        (r) => r.issue === '#301',
      )?.toolPin,
    ).toBe('');
    const rANone = runPainel('next', store, '--tool', 'tool-a');
    expect(rANone.status, rANone.stderr).toBe(0);
    expect(rANone.stdout.trim()).toBe('next: none (no eligible job)');

    // next is rejected inside apply (BATCH_REJECTED)
    const applyNext = runPainelWithInput('next --tool tool-a\n', 'apply', stateDir, '-');
    expect(applyNext.status).toBe(2);
    expect(applyNext.stderr).toContain('`next`');
  }, 15_000);

  it('keeps upgrade and import working on legacy rows without toolPin', () => {
    const store = initBoardOnStore();
    const stateDir = path.join(store, 'state');
    const legacyRow = makeRow({ order: 1, issue: '#401' });
    delete legacyRow.toolPin;
    writeJson(path.join(stateDir, 'queue.json'), [legacyRow]);

    const upRes = runPainel('upgrade', stateDir);
    expect(upRes.status, upRes.stderr).toBe(0);

    const destDir = path.join(root, 'imported-state');
    expect(runPainel('init', destDir).status).toBe(0);
    const impRes = runPainel('import', destDir, stateDir);
    expect(impRes.status, impRes.stderr).toBe(0);
    const imported = readJson<JsonObj[]>(path.join(destDir, 'queue.json'));
    expect(imported[0]?.toolPin).toBe('');
  });
});
