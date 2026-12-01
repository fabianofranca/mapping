// @vitest-environment node
// Phase JL1 (stage #3403, issue #3445): Config validation (`config-check`), job schema,
// tier/effort/capability table, `jobs` derivation, `claude-design` check, design wait, and `apply` rejection.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-01T12:00:00Z';
const LATER = '2026-12-01T13:30:00Z';
const SUBPROCESS_TIMEOUT = 30_000;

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

function initStore(name = 'store'): string {
  const dir = path.join(root, name);
  const res = runPainel('init-store', dir);
  expect(res.status, res.stderr).toBe(0);
  return dir;
}

function makeMappingRepoWithDesignDoc(
  epicBranch: string,
  designDocContent: string | null,
): string {
  const bare = path.join(root, `mapping-bare-${epicBranch.replace(/\W+/g, '-')}.git`);
  const seed = path.join(root, `mapping-seed-${epicBranch.replace(/\W+/g, '-')}`);
  const clone = path.join(root, `mapping-clone-${epicBranch.replace(/\W+/g, '-')}`);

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
  writeFileSync(path.join(seed, 'README.md'), '# mapping\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'chore: init');
  git(seed, 'push', '-u', 'origin', 'main');

  git(seed, 'checkout', '-b', epicBranch);
  if (designDocContent !== null) {
    const slug = epicBranch.replace(/^epic\//, '');
    const dsDir = path.join(seed, 'docs', 'design-system');
    mkdirSync(dsDir, { recursive: true });
    writeFileSync(path.join(dsDir, `${slug}.md`), designDocContent, 'utf8');
    git(seed, 'add', '.');
    git(seed, 'commit', '-m', 'docs: ds record');
  }
  git(seed, 'push', '-u', 'origin', epicBranch);

  execFileSync('git', ['clone', '--branch', 'main', bare, clone], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  git(clone, 'config', 'user.name', 'Test Agent');
  git(clone, 'config', 'user.email', 'test@example.com');
  return clone;
}

function makeRow(overrides: JsonObj): JsonObj {
  return {
    order: 1,
    issue: '#101',
    title: 'Stage 101',
    kind: 'etapa',
    step: '',
    status: 'aguardando',
    pr: '',
    started: '',
    ended: '',
    phases: '',
    phasesTotal: 0,
    phasesDone: 0,
    stage: '',
    plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/alpha | fases=A1:#201:medium,A2:#202:medium | toca=src/a.ts | testador=R1 ; visual=nenhuma ; fast low',
    child: '',
    childAt: '',
    ciWait: '',
    ciWaitAt: '',
    wait: '',
    sessions: '',
    hold: '',
    ...overrides,
  };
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
      paralelo: 2,
      merged: [],
      ...metaOverrides,
    },
  ]);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'mapping-jl1-'));
});

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('JL1: config-check and defaults (decisions 3 and 4)', () => {
  it('accepts the default initialized store and reports tool count', () => {
    const store = initStore();
    const queueCfg = readJson<JsonObj>(path.join(store, 'config', 'queue.json'));
    expect(queueCfg.job_board).toBe('off');
    expect(queueCfg.max_attempts).toBe(3);

    const res = runPainel('config-check', store);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout.trim()).toBe('config ok: 2 tools');
  });

  it('treats missing job_board and max_attempts as defaults without failing config-check', () => {
    const store = initStore();
    const qPath = path.join(store, 'config', 'queue.json');
    const cfg = readJson<JsonObj>(qPath);
    delete cfg.job_board;
    delete cfg.max_attempts;
    writeJson(qPath, cfg);

    const res = runPainel('config-check', store);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout.trim()).toBe('config ok: 2 tools');
  });

  it('keeps unvalidated tool keys such as context_control, subagent_model and prefer_cross_review', () => {
    const store = initStore();
    const tPath = path.join(store, 'config', 'tools.json');
    const cfg = readJson<{ tools: Record<string, JsonObj> }>(tPath);
    cfg.tools['tool-a'] = {
      max_slots: 1,
      capabilities: ['code'],
      tiers: ['standard'],
      context_control: { mode: 'budget', max_jobs_per_session: 5 },
      subagent_model: 'inherit',
      prefer_cross_review: true,
    };
    writeJson(tPath, cfg);

    const res = runPainel('config-check', store);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout.trim()).toBe('config ok: 3 tools');
  });

  it('reports every invalid case in config/queue.json and config/tools.json with exit 1', () => {
    const store = initStore();
    writeJson(path.join(store, 'config', 'queue.json'), {
      target_repo: 'fabianofranca/mapping',
      control_tower_issue: 1,
      owner_login: 'fabianofranca',
      paralelo: 0,
      default_lease_ttl_minutes: -5,
      tester_lease_ttl_minutes: '90',
      max_attempts: true,
      job_board: 'maybe',
      escalate_tier_on_retry: 'yes',
    });
    writeJson(path.join(store, 'config', 'tools.json'), {
      tools: {
        Bad_Tool: {
          max_slots: -1,
          capabilities: ['code', 'teleport'],
          tiers: ['ultra'],
          tier_map: {
            mystery: { model: '', effort: 'mega' },
          },
          routing: {
            mode: 'strict',
            issue_kinds: ['unknown-kind'],
            job_kinds: ['deploy_mars'],
            efforts: ['extreme'],
            severities: ['critical'],
          },
        },
        'no-tier-tool': {
          max_slots: 0,
          capabilities: ['code'],
        },
      },
    });

    const res = runPainel('config-check', store);
    expect(res.status).toBe(1);
    const out = res.stdout;
    expect(out).toContain('invalid: config/queue.json: paralelo —');
    expect(out).toContain('invalid: config/queue.json: default_lease_ttl_minutes —');
    expect(out).toContain('invalid: config/queue.json: tester_lease_ttl_minutes —');
    expect(out).toContain('invalid: config/queue.json: max_attempts —');
    expect(out).toContain('invalid: config/queue.json: job_board —');
    expect(out).toContain('invalid: config/queue.json: escalate_tier_on_retry —');
    expect(out).toContain('invalid: config/tools.json: tools.Bad_Tool —');
    expect(out).toContain('invalid: config/tools.json: tools.Bad_Tool.max_slots —');
    expect(out).toContain('invalid: config/tools.json: tools.Bad_Tool.capabilities —');
    expect(out).toContain('invalid: config/tools.json: tools.Bad_Tool.tiers —');
    expect(out).toContain('invalid: config/tools.json: tools.Bad_Tool.tier_map —');
    expect(out).toContain('invalid: config/tools.json: tools.Bad_Tool.routing.mode —');
    expect(out).toContain(
      'invalid: config/tools.json: tools.Bad_Tool.routing.issue_kinds —',
    );
    expect(out).toContain(
      'invalid: config/tools.json: tools.Bad_Tool.routing.job_kinds —',
    );
    expect(out).toContain('invalid: config/tools.json: tools.Bad_Tool.routing.efforts —');
    expect(out).toContain(
      'invalid: config/tools.json: tools.Bad_Tool.routing.severities —',
    );
    expect(out).toContain('invalid: config/tools.json: tools.no-tier-tool —');

    // Every other command reading config fails with the same invalid message
    const jobsRes = runPainel('jobs', store);
    expect(jobsRes.status).toBe(1);
    expect(jobsRes.stdout).toContain('invalid: config/queue.json: paralelo —');
  });
});

describe('JL1: jobs derivation, tier table, schema and byte stability (decisions 5–7)', () => {
  it('derives all job kinds accurately and skips terminal/held/waiting rows', () => {
    const store = initStore();
    writeStoreState(
      store,
      [
        // 1. aguardando -> epic_init (fits slot)
        makeRow({
          order: 1,
          issue: '#101',
          kind: 'etapa',
          status: 'aguardando',
          plan: 'dep=nenhuma | nivel=impact: high | mcp=não | schema=não | formato=não | epico=epic/one | fases=A1:#111:high | toca=src/one.ts | testador=nenhum ; visual=nenhuma ; nenhum',
        }),
        // 2. aguardando via-rapida -> via_rapida (fits slot)
        makeRow({
          order: 2,
          issue: '#102',
          kind: 'via-rapida',
          status: 'aguardando',
          plan: 'dep=nenhuma | nivel=impact: low | mcp=não | schema=não | formato=não | epico=? | fases=VR:#102:high | toca=scripts/ci/fast.mjs | testador=nenhum ; visual=nenhuma ; nenhum',
        }),
        // 3. aguardando but slots full (paralelo=6, 4 em andamento + 2 above = 6) -> no job
        makeRow({
          order: 3,
          issue: '#103',
          kind: 'etapa',
          status: 'aguardando',
          plan: 'dep=nenhuma | nivel=impact: low | mcp=não | schema=não | formato=não | epico=epic/three | fases=C1:#113:medium | toca=src/three.ts | testador=nenhum ; visual=nenhuma ; nenhum',
        }),
        // 4. em andamento Fases -> first non-ok phase (P2)
        makeRow({
          order: 4,
          issue: '#104',
          status: 'em andamento',
          stage: 'Fases',
          started: NOW,
          phases: 'P1:ok|P2:todo|P3:todo',
          plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/four | fases=P1:#141:medium,P2:#142:high,P3:#143:low | toca=src/four.ts | testador=R1 ; visual=nenhuma ; fast low',
        }),
        // 5. em andamento Testador -> tester
        makeRow({
          order: 5,
          issue: '#105',
          status: 'em andamento',
          stage: 'Testador',
          started: NOW,
          phases: 'T1:ok|T2:ok',
          plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/five | fases=T1:#151:medium,T2:#152:medium | toca=src/five.ts | testador=R1, R2 ; visual=canvas ; fast high',
        }),
        // 6. em andamento Correção with CL1:open -> fix
        makeRow({
          order: 6,
          issue: '#106',
          status: 'em andamento',
          stage: 'Correção',
          started: NOW,
          phases: 'F1:ok|CL1:open',
          plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/six | fases=F1:#161:medium | toca=src/six.ts | testador=R3 ; visual=panel ; fast low',
        }),
        // 7. em andamento Correção with CL1:ok -> retest
        makeRow({
          order: 7,
          issue: '#107',
          status: 'em andamento',
          stage: 'Correção',
          started: NOW,
          phases: 'G1:ok|CL1:ok',
          plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/seven | fases=G1:#171:medium | toca=src/seven.ts | testador=R4 ; visual=toolbar ; fast low',
        }),
        // 8. esperando entrega with holder #900 merged -> sync_main SM1
        makeRow({
          order: 8,
          issue: '#108',
          status: 'esperando entrega',
          stage: 'Fases',
          started: NOW,
          cedo: '#900',
          phases: 'S1:ok',
          plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/eight | fases=S1:#181:medium | toca=src/eight.ts | testador=R5 ; visual=nenhuma ; fast medium',
        }),
        // 9. esperando entrega with holder still open -> no job
        makeRow({
          order: 9,
          issue: '#109',
          status: 'esperando entrega',
          stage: 'Fases',
          started: NOW,
          cedo: '#104',
          phases: 'Q1:ok',
          plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/nine | fases=Q1:#191:medium | toca=src/nine.ts | testador=R6 ; visual=nenhuma ; fast medium',
        }),
        // 10. non-derivable rows: esperando dono, falhou, concluída, recusada, held
        makeRow({
          order: 10,
          issue: '#110',
          status: 'esperando dono',
          stage: 'Fechamento',
          started: NOW,
        }),
        makeRow({
          order: 11,
          issue: '#111',
          status: 'falhou',
          stage: 'Fases',
          started: NOW,
        }),
        makeRow({
          order: 12,
          issue: '#112',
          status: 'concluída',
          stage: 'Fechamento',
          started: NOW,
          ended: NOW,
        }),
        makeRow({ order: 13, issue: '#113', status: 'recusada', kind: 'via-rapida' }),
        makeRow({
          order: 14,
          issue: '#114',
          status: 'em andamento',
          stage: 'Fases',
          started: NOW,
          hold: 'paused',
        }),
      ],
      { paralelo: 7, merged: ['#900'] },
    );

    const res = runPainel('jobs', store, '--write');
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain('jobs: 7');

    const job101 = readJson<JsonObj>(path.join(store, 'jobs', '101-epic_init.json'));
    expect(job101).toMatchObject({
      v: 1,
      id: '101-epic_init',
      kind: 'epic_init',
      issue: '#101',
      code: '',
      epic: 'epic/one',
      tier: 'fast',
      effort: 'medium',
      requires: ['code'],
      attempt: 1,
      origin: 'queue',
      created_at: NOW,
    });

    const job102 = readJson<JsonObj>(path.join(store, 'jobs', '102-via_rapida.json'));
    expect(job102).toMatchObject({
      id: '102-via_rapida',
      kind: 'via_rapida',
      tier: 'standard',
      effort: 'high',
      requires: ['code'],
    });

    expect(existsSync(path.join(store, 'jobs', '103-epic_init.json'))).toBe(false);

    const job104 = readJson<JsonObj>(path.join(store, 'jobs', '104-phase-P2.json'));
    expect(job104).toMatchObject({
      id: '104-phase-P2',
      kind: 'phase',
      code: 'P2',
      tier: 'standard',
      effort: 'high',
      requires: ['code'],
      inputs: { sub_issue: '#142' },
    });

    const job105 = readJson<JsonObj>(path.join(store, 'jobs', '105-tester.json'));
    expect(job105).toMatchObject({
      id: '105-tester',
      kind: 'tester',
      tier: 'fast',
      effort: 'high',
      requires: ['code', 'browser-xvfb'],
      inputs: { sub_issue: '#152', scripts: 'R1, R2', visual: 'canvas' },
    });

    const job106 = readJson<JsonObj>(path.join(store, 'jobs', '106-fix-CL1.json'));
    expect(job106).toMatchObject({
      id: '106-fix-CL1',
      kind: 'fix',
      code: 'CL1',
      tier: 'standard',
      effort: 'medium',
      requires: ['code'],
      inputs: { sub_issue: '#161' },
    });

    const job107 = readJson<JsonObj>(path.join(store, 'jobs', '107-retest-CL1.json'));
    expect(job107).toMatchObject({
      id: '107-retest-CL1',
      kind: 'retest',
      code: 'CL1',
      tier: 'fast',
      effort: 'low',
      requires: ['code', 'browser-xvfb'],
      inputs: { sub_issue: '#171', scripts: 'R4', visual: 'toolbar' },
    });

    const job108 = readJson<JsonObj>(path.join(store, 'jobs', '108-sync_main-SM1.json'));
    expect(job108).toMatchObject({
      id: '108-sync_main-SM1',
      kind: 'sync_main',
      code: 'SM1',
      tier: 'standard',
      effort: 'medium',
      requires: ['code'],
    });

    for (const skipped of ['109', '110', '111', '112', '113', '114']) {
      expect(existsSync(path.join(store, 'jobs', `${skipped}-epic_init.json`))).toBe(
        false,
      );
    }
  });

  it('produces byte-stable job files, preserves created_at/attempt, deletes stale queue jobs and keeps non-queue jobs', () => {
    const store = initStore();
    writeStoreState(store, [
      makeRow({
        order: 1,
        issue: '#201',
        status: 'em andamento',
        stage: 'Fases',
        started: NOW,
        phases: 'A1:todo',
        plan: 'dep=nenhuma | nivel=impact: low | mcp=não | schema=não | formato=não | epico=epic/stable | fases=A1:#301:medium | toca=src/s.ts | testador=nenhum ; visual=nenhuma ; nenhum',
      }),
    ]);

    // Seed a stale origin="queue" job and a manual origin="manual" job
    writeJson(path.join(store, 'jobs', '999-epic_init.json'), {
      v: 1,
      id: '999-epic_init',
      origin: 'queue',
    });
    writeJson(path.join(store, 'jobs', '888-code_review.json'), {
      v: 1,
      id: '888-code_review',
      origin: 'manual',
    });

    const first = runPainelWithNow(NOW, 'jobs', store, '--write');
    expect(first.status, first.stderr).toBe(0);
    const jobPath = path.join(store, 'jobs', '201-phase-A1.json');
    const firstBytes = readFileSync(jobPath, 'utf8');

    // Simulate attempt bumped to 2
    const mutated = JSON.parse(firstBytes) as JsonObj;
    mutated.attempt = 2;
    writeJson(jobPath, mutated);
    const afterBumpBytes = readFileSync(jobPath, 'utf8');

    // Second write at a later timestamp preserves created_at and attempt, byte-for-byte
    const second = runPainelWithNow(LATER, 'jobs', store, '--write');
    expect(second.status, second.stderr).toBe(0);
    const secondBytes = readFileSync(jobPath, 'utf8');
    expect(secondBytes).toBe(afterBumpBytes);
    const parsed = JSON.parse(secondBytes) as JsonObj;
    expect(parsed.created_at).toBe(NOW);
    expect(parsed.attempt).toBe(2);

    // Stale queue job removed, manual job preserved
    expect(existsSync(path.join(store, 'jobs', '999-epic_init.json'))).toBe(false);
    expect(existsSync(path.join(store, 'jobs', '888-code_review.json'))).toBe(true);
  });
});

describe('JL1: claude-design requirement and design wait (decisions 7, 8 and 9)', () => {
  it('checks ## Pendências in docs/design-system/<name>.md and sets closing effort from ficha phases', () => {
    const store = initStore();
    const mappingWithItems = makeMappingRepoWithDesignDoc(
      'epic/with-ds',
      '# Epic with DS — [Não lançado]\n\n## Pendências\n\n- Update Button token\n\n## Sincronização\n',
    );
    const mappingNoItems = makeMappingRepoWithDesignDoc(
      'epic/no-ds',
      '# Epic no DS — [Não lançado]\n\n## Pendências\n\nNone (process only).\n\n## Sincronização\n',
    );

    // 1. With list item in ## Pendências + high phase -> closing high, requires code + claude-design
    writeStoreState(store, [
      makeRow({
        order: 1,
        issue: '#301',
        status: 'em andamento',
        stage: 'Fechamento',
        started: NOW,
        phases: 'X1:ok',
        plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/with-ds | fases=X1:#311:high | toca=src/x.ts | testador=nenhum ; visual=nenhuma ; nenhum',
      }),
    ]);
    const r1 = runPainel('jobs', store, '--write', '--mapping-dir', mappingWithItems);
    expect(r1.status, r1.stderr).toBe(0);
    expect(r1.stdout).toContain('301-closing standard/high requires=code,claude-design');
    expect(r1.stdout).not.toContain('claude-design: unknown');
    const j1 = readJson<JsonObj>(path.join(store, 'jobs', '301-closing.json'));
    expect(j1.requires).toEqual(['code', 'claude-design']);
    expect(j1.effort).toBe('high');

    // 2. With "None (process only)." + medium phases -> closing medium, requires code only
    writeStoreState(store, [
      makeRow({
        order: 1,
        issue: '#302',
        status: 'em andamento',
        stage: 'Fechamento',
        started: NOW,
        phases: 'Y1:ok',
        plan: 'dep=nenhuma | nivel=impact: low | mcp=não | schema=não | formato=não | epico=epic/no-ds | fases=Y1:#321:medium | toca=src/y.ts | testador=nenhum ; visual=nenhuma ; nenhum',
      }),
    ]);
    const r2 = runPainel('jobs', store, '--write', '--mapping-dir', mappingNoItems);
    expect(r2.status, r2.stderr).toBe(0);
    expect(r2.stdout).toContain('302-closing standard/medium requires=code');
    expect(r2.stdout).not.toContain('claude-design');
    const j2 = readJson<JsonObj>(path.join(store, 'jobs', '302-closing.json'));
    expect(j2.requires).toEqual(['code']);
    expect(j2.effort).toBe('medium');

    // 3. Without --mapping-dir -> conservative claude-design + "claude-design: unknown"
    const r3 = runPainel('jobs', store, '--write');
    expect(r3.status, r3.stderr).toBe(0);
    expect(r3.stdout).toContain(
      '302-closing standard/medium requires=code,claude-design',
    );
    expect(r3.stdout).toContain('claude-design: unknown');
  });

  it('frees a slot for the next epic_init when closing is design-waiting, without changing show vagas', () => {
    const store = initStore();
    const mappingWithItems = makeMappingRepoWithDesignDoc(
      'epic/design-wait',
      '# Epic — [Não lançado]\n\n## Pendências\n\n* Add new icon\n',
    );
    writeStoreState(
      store,
      [
        makeRow({
          order: 1,
          issue: '#401',
          status: 'em andamento',
          stage: 'Fechamento',
          started: NOW,
          phases: 'D1:ok',
          plan: 'dep=nenhuma | nivel=impact: medium | mcp=não | schema=não | formato=não | epico=epic/design-wait | fases=D1:#411:medium | toca=src/d.ts | testador=nenhum ; visual=nenhuma ; nenhum',
        }),
        makeRow({
          order: 2,
          issue: '#402',
          status: 'aguardando',
          plan: 'dep=nenhuma | nivel=impact: low | mcp=não | schema=não | formato=não | epico=epic/next | fases=N1:#421:medium | toca=src/n.ts | testador=nenhum ; visual=nenhuma ; nenhum',
        }),
      ],
      { paralelo: 1 },
    );

    // Without live lease on 401-closing: #401 is design-waiting -> #402 gets epic_init
    const jobsRes = runPainel(
      'jobs',
      store,
      '--write',
      '--mapping-dir',
      mappingWithItems,
    );
    expect(jobsRes.status, jobsRes.stderr).toBe(0);
    expect(jobsRes.stdout).toContain('401-closing');
    expect(jobsRes.stdout).toContain('402-epic_init');
    expect(jobsRes.stdout).toContain('jobs: 2');

    // show's Vagas text stays unchanged (still counts #401 as busy: Vagas 1/1)
    const showRes = runPainel('show', path.join(store, 'state'));
    expect(showRes.status, showRes.stderr).toBe(0);
    expect(showRes.stdout).toContain('Vagas 1/1');
  });
});

describe('JL1: apply batch rejection (decision 1)', () => {
  it('refuses config-check and jobs inside apply with exit 2', () => {
    const store = initStore();
    const stateDir = path.join(store, 'state');

    const r1 = runPainelWithInput('jobs\n', 'apply', stateDir, '-');
    expect(r1.status).toBe(2);
    expect(r1.stderr).toContain('`jobs`');

    const r2 = runPainelWithInput('config-check\n', 'apply', stateDir, '-');
    expect(r2.status).toBe(2);
    expect(r2.stderr).toContain('`config-check`');
  });
});
