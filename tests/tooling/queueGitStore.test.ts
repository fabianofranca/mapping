// @vitest-environment node
// Phase QS1 (stage #3402, issue #3407): Git store bootstrap (`init-store`), optimistic sync
// (`pull`/`push`), store migration (`migrate-store`), and `apply` batch exclusion in `painel.py`.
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
const SIBLING_DASHBOARD = '.claude/skills/implementar-fila/painel/index.html';
const NOW = '2026-11-30T12:00:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const HOLD_EMPTY = 'ordem do dono (só com a fila vazia)';
const HOLD_PAUSED = 'pausada pelo dono';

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

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  }).trim();
}

function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function createBareAndClones() {
  const bare = path.join(root, 'origin.git');
  const cloneA = path.join(root, 'clone-a');
  const cloneB = path.join(root, 'clone-b');

  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--bare', bare], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });

  const seed = path.join(root, 'seed');
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', seed], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  git(seed, 'config', 'user.name', 'Test Agent');
  git(seed, 'config', 'user.email', 'test@example.com');
  git(seed, 'remote', 'add', 'origin', bare);

  const initRes = runPainel('init-store', seed);
  expect(initRes.status).toBe(0);
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'chore: initial store');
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

function createBareAndSimpleClones() {
  const bare = path.join(root, 'simple-origin.git');
  const cloneA = path.join(root, 'simple-a');
  const cloneB = path.join(root, 'simple-b');

  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--bare', bare], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });

  const seed = path.join(root, 'simple-seed');
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', seed], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  git(seed, 'config', 'user.name', 'Test Agent');
  git(seed, 'config', 'user.email', 'test@example.com');
  git(seed, 'remote', 'add', 'origin', bare);

  mkdirSync(path.join(seed, 'state'), { recursive: true });
  mkdirSync(path.join(seed, 'handoffs'), { recursive: true });
  writeFileSync(path.join(seed, 'state', 'queue.json'), '[]\n');
  writeFileSync(path.join(seed, 'state', 'meta.json'), '[{}]\n');
  writeFileSync(path.join(seed, 'state', 'log.json'), '[]\n');
  writeFileSync(
    path.join(seed, 'handoffs', 'supervisor.md'),
    '# Supervisor Handoff\n\nline-1\n',
  );
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'chore: seed');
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

function makeRichSourceDir(srcDir: string) {
  mkdirSync(srcDir, { recursive: true });
  const ficha =
    'dep=nenhuma | nivel=impact: low | mcp=no | schema=no | formato=no | epico=epic/x | fases=A1:#10:high | toca=src/a.ts';
  const queue: JsonObj[] = [
    {
      order: 1,
      issue: '#101',
      title: 'Exclusive stage',
      kind: 'etapa',
      step: '',
      status: 'aguardando',
      pr: '',
      started: '',
      ended: '',
      phases: 'A1:todo',
      phasesTotal: 1,
      phasesDone: 0,
      stage: '',
      plan: ficha,
      child: '',
      childAt: '',
      ciWait: '',
      ciWaitAt: '',
      wait: '',
      sessions: '',
      hold: HOLD_EMPTY,
    },
    {
      order: 2,
      issue: '#102',
      title: 'Paused stage',
      kind: 'bug',
      step: '',
      status: 'aguardando',
      pr: '',
      started: '',
      ended: '',
      phases: '',
      phasesTotal: 0,
      phasesDone: 0,
      stage: '',
      plan: ficha.replace('src/a.ts', 'src/b.ts'),
      child: '',
      childAt: '',
      ciWait: '',
      ciWaitAt: '',
      wait: '',
      sessions: '',
      hold: HOLD_PAUSED,
    },
    {
      order: 3,
      issue: '#103',
      title: 'Completed stage',
      kind: 'etapa',
      step: 'merged',
      status: 'concluída',
      pr: 'PR #55',
      started: '2026-11-28T10:00:00Z',
      ended: '2026-11-28T12:00:00Z',
      phases: 'A1:ok',
      phasesTotal: 1,
      phasesDone: 1,
      stage: 'Mesclada',
      plan: ficha.replace('src/a.ts', 'src/c.ts'),
      child: '',
      childAt: '',
      ciWait: '',
      ciWaitAt: '',
      wait: '',
      sessions: 'sess_103',
      hold: '',
    },
  ];

  const meta: JsonObj[] = [
    {
      runStart: '2026-11-28T09:00:00Z',
      waitingSince: '2026-11-28T09:00:00Z',
      updatedAt: '2026-11-29T18:00:00Z',
      current: 'watching #101',
      paralelo: 3,
      merged: ['#90'],
      unpublished: { since: '2026-11-29T18:00:00Z', files: ['queue.json', 'meta.json'] },
      publishing: { at: '2026-11-29T18:01:00Z', files: ['meta.json'] },
      rules: [
        {
          id: 'R1',
          text: 'Keep canary B active',
          origem: 'dono',
          at: '2026-11-28T09:10:00Z',
        },
        {
          id: 'R2',
          text: 'Old ended rule',
          origem: 'dono',
          at: '2026-11-27T09:10:00Z',
          endedAt: '2026-11-28T08:00:00Z',
        },
      ],
      sessions: [
        {
          id: 'sess_103',
          issue: '#103',
          kind: 'fase',
          label: 'A1',
          created: '2026-11-28T10:05:00Z',
          cost: { usd: 1.25, ctx: 120000, model: 'claude-sonnet-4-6', effort: 'high' },
          sinais: { ci: 1, cr: 0, crFix: 0, ciclo: 0, dono: 0, sub: 1 },
        },
      ],
      escapados: [{ bug: '#200', etapa: '#103', sev: 'low', at: '2026-11-29T10:00:00Z' }],
      escapadosAt: '2026-11-29T12:00:00Z',
      historico: {
        desde: '2026-11-20T00:00:00Z',
        ate: '2026-11-28T00:00:00Z',
        linhas: 5,
      },
      canarios: [
        {
          id: 'B',
          papel: 'fase',
          de: 'Sonnet high',
          modelo: 'Sonnet',
          esforco: 'medium',
          filtro: 'processo',
          n: 5,
          volta: 2,
          inicio: '2026-11-28T09:00:00Z',
          sessoes: [],
          estado: 'ativo',
          motivo: '',
          fim: '',
        },
      ],
    },
  ];

  const log: JsonObj[] = [{ at: '2026-11-28T09:00:00Z', text: 'queue started' }];

  writeFileSync(path.join(srcDir, 'queue.json'), JSON.stringify(queue, null, 1) + '\n');
  writeFileSync(path.join(srcDir, 'meta.json'), JSON.stringify(meta, null, 1) + '\n');
  writeFileSync(path.join(srcDir, 'log.json'), JSON.stringify(log, null, 1) + '\n');
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'queue-git-store-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('painel.py init-store', () => {
  it('creates the full store layout, default configs, empty state, handoff, and dashboard', () => {
    const storeDir = path.join(root, 'store');
    const res = runPainel('init-store', storeDir);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain(`store initialized: ${storeDir}`);

    const queueCfg = readJson<JsonObj>(path.join(storeDir, 'config', 'queue.json'));
    expect(queueCfg).toEqual({
      target_repo: 'fabianofranca/mapping',
      control_tower_issue: 1,
      owner_login: 'fabianofranca',
      paralelo: 4,
      auto_merge: false,
      default_lease_ttl_minutes: 45,
      tester_lease_ttl_minutes: 90,
      cross_tool_code_review: 'prefer',
      escalate_tier_on_retry: true,
      job_board: 'off',
      max_attempts: 3,
    });

    const toolsCfg = readJson<{ tools: Record<string, JsonObj> }>(
      path.join(storeDir, 'config', 'tools.json'),
    );
    expect(Object.keys(toolsCfg.tools)).toEqual(['claude-code', 'generic-runner']);
    expect(toolsCfg.tools['claude-code']?.max_slots).toBe(2);
    expect(toolsCfg.tools['generic-runner']?.max_slots).toBe(2);
    expect(
      (toolsCfg.tools['generic-runner']?.context_control as JsonObj | undefined)?.mode,
    ).toBe('budget');
    expect(toolsCfg.tools['generic-runner']?.tiers).toEqual(['lite', 'fast', 'standard']);

    expect(readJson(path.join(storeDir, 'state', 'queue.json'))).toEqual([]);
    expect(readJson(path.join(storeDir, 'state', 'log.json'))).toEqual([]);
    expect(readJson(path.join(storeDir, 'state', 'meta.json'))).toEqual([
      { runStart: '', waitingSince: NOW, updatedAt: NOW, current: '' },
    ]);

    for (const rel of [
      'jobs/.gitkeep',
      'leases/.gitkeep',
      'events/inbox/.gitkeep',
      'events/archive/.gitkeep',
    ]) {
      expect(existsSync(path.join(storeDir, rel)), rel).toBe(true);
    }

    const handoff = readFileSync(
      path.join(storeDir, 'handoffs', 'supervisor.md'),
      'utf8',
    );
    expect(handoff).toContain('# Supervisor Handoff');
    expect(handoff).toContain('## Decisions');
    expect(handoff).toContain('## Issues');
    expect(handoff).toContain('## Schedules');
    expect(handoff).toContain('## Lessons');

    const copiedDash = readFileSync(
      path.join(storeDir, 'dashboard', 'index.html'),
      'utf8',
    );
    const sourceDash = readFileSync(SIBLING_DASHBOARD, 'utf8');
    expect(copiedDash).toBe(sourceDash);
  });

  it('preserves existing config and state without --force, and overwrites them with --force', () => {
    const storeDir = path.join(root, 'store-idempotent');
    expect(runPainel('init-store', storeDir).status).toBe(0);

    const customQueueCfg = { target_repo: 'custom/repo', paralelo: 9 };
    const customStateQueue = [{ order: 1, issue: '#777', title: 'Custom' }];
    const customHandoff = '# Supervisor Handoff\n\n## Decisions\n- Keep me\n';

    writeFileSync(
      path.join(storeDir, 'config', 'queue.json'),
      JSON.stringify(customQueueCfg, null, 2) + '\n',
    );
    writeFileSync(
      path.join(storeDir, 'state', 'queue.json'),
      JSON.stringify(customStateQueue, null, 1) + '\n',
    );
    writeFileSync(path.join(storeDir, 'handoffs', 'supervisor.md'), customHandoff);

    const rerun = runPainel('init-store', storeDir);
    expect(rerun.status, rerun.stderr).toBe(0);
    expect(rerun.stdout).toContain('kept:');
    expect(readJson(path.join(storeDir, 'config', 'queue.json'))).toEqual(customQueueCfg);
    expect(readJson(path.join(storeDir, 'state', 'queue.json'))).toEqual(
      customStateQueue,
    );
    expect(readFileSync(path.join(storeDir, 'handoffs', 'supervisor.md'), 'utf8')).toBe(
      customHandoff,
    );

    const forced = runPainel('init-store', storeDir, '--force');
    expect(forced.status, forced.stderr).toBe(0);
    expect(
      readJson<JsonObj>(path.join(storeDir, 'config', 'queue.json')).target_repo,
    ).toBe('fabianofranca/mapping');
    expect(readJson(path.join(storeDir, 'state', 'queue.json'))).toEqual([]);
    expect(
      readFileSync(path.join(storeDir, 'handoffs', 'supervisor.md'), 'utf8'),
    ).not.toContain('Keep me');
  });

  it('supports --dashboard override and rejects missing explicit --dashboard path', () => {
    const storeDir = path.join(root, 'store-custom-dash');
    const customDash = path.join(root, 'custom.html');
    writeFileSync(customDash, '<!doctype html><title>Custom</title>\n');

    const ok = runPainel('init-store', storeDir, '--dashboard', customDash);
    expect(ok.status, ok.stderr).toBe(0);
    expect(
      readFileSync(path.join(storeDir, 'dashboard', 'index.html'), 'utf8'),
    ).toContain('<title>Custom</title>');

    const missing = runPainel(
      'init-store',
      path.join(root, 'store-missing-dash'),
      '--dashboard',
      path.join(root, 'nope.html'),
    );
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain('dashboard');
  });
});

describe('painel.py pull', () => {
  it('prints up-to-date when current and fast-forwards when behind', () => {
    const { cloneA, cloneB } = createBareAndSimpleClones();
    const initialSha = git(cloneA, 'rev-parse', '--short', 'HEAD');

    const upToDate = runPainel('pull', cloneA);
    expect(upToDate.status, upToDate.stderr).toBe(0);
    expect(upToDate.stdout.trim()).toBe(`up-to-date: ${initialSha}`);

    writeFileSync(path.join(cloneB, 'state', 'queue.json'), '[{"issue":"#1"}]\n');
    git(cloneB, 'add', 'state/queue.json');
    git(cloneB, 'commit', '-m', 'chore: add row #1');
    git(cloneB, 'push', 'origin', 'main');
    const nextSha = git(cloneB, 'rev-parse', '--short', 'HEAD');

    const pulled = runPainel('pull', cloneA);
    expect(pulled.status, pulled.stderr).toBe(0);
    expect(pulled.stdout.trim()).toBe(`pulled: ${initialSha}..${nextSha}`);
    expect(readFileSync(path.join(cloneA, 'state', 'queue.json'), 'utf8')).toContain(
      '#1',
    );
  });

  it('aborts rebase and exits with code 2 on conflict or bad remote', () => {
    const { cloneA, cloneB } = createBareAndSimpleClones();

    writeFileSync(
      path.join(cloneB, 'handoffs', 'supervisor.md'),
      '# Supervisor Handoff\n\nfrom-B\n',
    );
    git(cloneB, 'add', 'handoffs/supervisor.md');
    git(cloneB, 'commit', '-m', 'chore: edit from B');
    git(cloneB, 'push', 'origin', 'main');

    writeFileSync(
      path.join(cloneA, 'handoffs', 'supervisor.md'),
      '# Supervisor Handoff\n\nfrom-A\n',
    );
    git(cloneA, 'add', 'handoffs/supervisor.md');
    git(cloneA, 'commit', '-m', 'chore: edit from A');

    const conflict = runPainel('pull', cloneA);
    expect(conflict.status).toBe(2);
    expect(conflict.stderr).toMatch(/pull|rebase/i);
    expect(existsSync(path.join(cloneA, '.git', 'rebase-merge'))).toBe(false);
    expect(existsSync(path.join(cloneA, '.git', 'rebase-apply'))).toBe(false);

    const badRemote = runPainel('pull', cloneB, '--remote', 'nonexistent');
    expect(badRemote.status).toBe(2);
    expect(badRemote.stderr).toMatch(/fetch|remote/i);
  });
});

describe('painel.py on a session branch', () => {
  it('pull and push work on the store branch, not on the ccr-* branch of the session', () => {
    const { cloneA, cloneB } = createBareAndSimpleClones();
    git(cloneA, 'switch', '-c', 'ccr-1');
    git(cloneB, 'commit', '--allow-empty', '-m', 'B');
    git(cloneB, 'push', 'origin', 'main');

    expect(runPainel('pull', cloneA).status).toBe(0);
    expect(git(cloneA, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(git(cloneA, 'rev-list', '--count', 'main..ccr-1')).toBe('0');

    git(cloneA, 'switch', 'ccr-1');
    writeFileSync(path.join(cloneA, 'state', 'queue.json'), '[{"issue":"#7"}]\n');
    expect(runPainel('push', cloneA, '--message', 'chore: #7').status).toBe(0);
    expect(git(cloneA, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(git(cloneA, 'rev-parse', 'origin/main')).toBe(
      git(cloneA, 'rev-parse', 'main'),
    );
  });

  it('creates the store branch from the remote in a clone that only fetches the session branch', () => {
    const { cloneA } = createBareAndSimpleClones();
    git(cloneA, 'switch', '-c', 'ccr-1');
    git(cloneA, 'branch', '-D', 'main');
    git(cloneA, 'update-ref', '-d', 'refs/remotes/origin/main');
    git(
      cloneA,
      'config',
      'remote.origin.fetch',
      '+refs/heads/ccr-1:refs/remotes/origin/ccr-1',
    );
    expect(runPainel('pull', cloneA).status).toBe(0);
    expect(git(cloneA, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
  });

  it('refuses to leave the session branch with tracked changes outside the pushed paths', () => {
    const { cloneA } = createBareAndSimpleClones();
    git(cloneA, 'switch', '-c', 'ccr-1');
    writeFileSync(path.join(cloneA, 'state', 'queue.json'), '[1]\n');
    const res = runPainel('push', cloneA, '--message', 'x', '--paths', 'handoffs');
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('uncommitted changes');
  });
});

describe('painel.py push', () => {
  it('exits 0 with nothing to push when clean and pushes staged changes in 1 attempt', () => {
    const { cloneA, cloneB } = createBareAndSimpleClones();
    // The seed has no README.md: the first push renders and commits it.
    expect(runPainel('push', cloneA, '--message', 'chore: render').status).toBe(0);
    const headBefore = git(cloneA, 'rev-parse', 'HEAD');

    const clean = runPainel('push', cloneA, '--message', 'chore: noop');
    expect(clean.status, clean.stderr).toBe(0);
    expect(clean.stdout.trim()).toBe('nothing to push');
    expect(git(cloneA, 'rev-parse', 'HEAD')).toBe(headBefore);

    writeFileSync(path.join(cloneA, 'state', 'queue.json'), '[{"issue":"#42"}]\n');
    const pushed = runPainel('push', cloneA, '--message', 'chore: add #42');
    expect(pushed.status, pushed.stderr).toBe(0);
    const shaAfter = git(cloneA, 'rev-parse', '--short', 'HEAD');
    expect(pushed.stdout.trim()).toBe(`pushed: ${shaAfter} (attempts: 1)`);

    git(cloneB, 'pull', '--ff-only', 'origin', 'main');
    expect(readFileSync(path.join(cloneB, 'state', 'queue.json'), 'utf8')).toContain(
      '#42',
    );
  });

  it('retries via git pull --rebase on non-fast-forward rejection for non-conflicting changes', () => {
    const { cloneA, cloneB } = createBareAndSimpleClones();

    writeFileSync(
      path.join(cloneB, 'handoffs', 'supervisor.md'),
      '# Supervisor Handoff\n\nB-note\n',
    );
    git(cloneB, 'add', 'handoffs/supervisor.md');
    git(cloneB, 'commit', '-m', 'chore: B updates handoff');
    git(cloneB, 'push', 'origin', 'main');

    writeFileSync(path.join(cloneA, 'state', 'queue.json'), '[{"issue":"#99"}]\n');
    const pushed = runPainel('push', cloneA, '--message', 'chore: A updates state');
    expect(pushed.status, pushed.stderr).toBe(0);
    const shaAfter = git(cloneA, 'rev-parse', '--short', 'HEAD');
    expect(pushed.stdout.trim()).toBe(`pushed: ${shaAfter} (attempts: 2)`);

    git(cloneB, 'pull', '--ff-only', 'origin', 'main');
    expect(readFileSync(path.join(cloneB, 'state', 'queue.json'), 'utf8')).toContain(
      '#99',
    );
    expect(
      readFileSync(path.join(cloneB, 'handoffs', 'supervisor.md'), 'utf8'),
    ).toContain('B-note');
  });

  it('aborts rebase and exits with code 1 on unresolvable conflict', () => {
    const { cloneA, cloneB } = createBareAndSimpleClones();

    writeFileSync(
      path.join(cloneB, 'handoffs', 'supervisor.md'),
      '# Supervisor Handoff\n\nfrom-B\n',
    );
    git(cloneB, 'add', 'handoffs/supervisor.md');
    git(cloneB, 'commit', '-m', 'chore: B conflict');
    git(cloneB, 'push', 'origin', 'main');

    writeFileSync(
      path.join(cloneA, 'handoffs', 'supervisor.md'),
      '# Supervisor Handoff\n\nfrom-A\n',
    );
    const res = runPainel(
      'push',
      cloneA,
      '--message',
      'chore: A conflict',
      '--paths',
      'handoffs/supervisor.md',
    );
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/push conflict after \d+ attempts/);
    expect(existsSync(path.join(cloneA, '.git', 'rebase-merge'))).toBe(false);
    expect(existsSync(path.join(cloneA, '.git', 'rebase-apply'))).toBe(false);
  });

  it('validates --retries >= 1 and exits 2 on bad remote', () => {
    const { cloneA } = createBareAndSimpleClones();
    const badRetries = runPainel(
      'push',
      cloneA,
      '--message',
      'chore: x',
      '--retries',
      '0',
    );
    expect(badRetries.status).toBe(2);
    expect(badRetries.stderr).toContain('--retries');

    writeFileSync(path.join(cloneA, 'state', 'queue.json'), '[{"issue":"#5"}]\n');
    const badRemote = runPainel(
      'push',
      cloneA,
      '--message',
      'chore: bad remote',
      '--remote',
      'nonexistent',
    );
    expect(badRemote.status).toBe(2);
    expect(badRemote.stderr).toMatch(/git push failed/i);
  });
  it('renders README.md when the push carries state, not for handoffs only; a render error aborts', () => {
    const { cloneA } = createBareAndSimpleClones();
    const readme = path.join(cloneA, 'README.md');
    writeFileSync(readme, 'stale\n');
    writeFileSync(path.join(cloneA, 'state', 'queue.json'), '[{"issue":"#42"}]\n');
    const push = (paths: string) =>
      runPainel('push', cloneA, '--message', 'chore: x', '--paths', paths);
    expect(push('state').status).toBe(0);
    const rendered = runPainel('render-md', path.join(cloneA, 'state')).stdout;
    expect(readFileSync(readme, 'utf8')).toBe(rendered);
    writeFileSync(readme, 'edited\n');
    writeFileSync(path.join(cloneA, 'handoffs', 'supervisor.md'), 'line-2\n');
    expect(push('handoffs').status).toBe(0);
    expect(readFileSync(readme, 'utf8')).toBe('edited\n');
    const head = git(cloneA, 'rev-parse', 'HEAD');
    writeFileSync(path.join(cloneA, 'state', 'meta.json'), '{not json');
    const bad = push('state');
    expect(bad.status).toBe(2);
    expect(git(cloneA, 'rev-parse', 'HEAD')).toBe(head);
  });
  it('renders README.md with the default --paths and when README.md is listed next to state', () => {
    const { cloneA } = createBareAndSimpleClones();
    const readme = path.join(cloneA, 'README.md');
    writeFileSync(readme, 'stale\n');
    writeFileSync(path.join(cloneA, 'state', 'queue.json'), '[{"issue":"#42"}]\n');
    const defaults = runPainel('push', cloneA, '--message', 'chore: default paths');
    expect(defaults.status, defaults.stderr).toBe(0);
    const rendered = runPainel('render-md', path.join(cloneA, 'state')).stdout;
    expect(readFileSync(readme, 'utf8')).toBe(rendered);
    expect(git(cloneA, 'show', '--name-only', '--format=', 'HEAD').split('\n')).toContain(
      'README.md',
    );
    writeFileSync(readme, 'stale again\n');
    writeFileSync(path.join(cloneA, 'state', 'queue.json'), '[{"issue":"#43"}]\n');
    const listed = runPainel(
      'push',
      cloneA,
      '--message',
      'chore: listed',
      '--paths',
      'state,README.md',
    );
    expect(listed.status, listed.stderr).toBe(0);
    const again = runPainel('render-md', path.join(cloneA, 'state')).stdout;
    expect(readFileSync(readme, 'utf8')).toBe(again);
    expect(git(cloneA, 'status', '--porcelain')).toBe('');
  });
});

describe('painel.py migrate-store', () => {
  it('--mode copy validates source, preserves all state/history/quality data, runs upgrade, clears unpublished/publishing, and honors --force', () => {
    const srcDir = path.join(root, 'legacy-src');
    const repoDir = path.join(root, 'target-repo');
    makeRichSourceDir(srcDir);
    expect(runPainel('init-store', repoDir).status).toBe(0);

    const migrated = runPainel('migrate-store', repoDir, srcDir, '--mode', 'copy');
    expect(migrated.status, migrated.stderr).toBe(0);
    expect(migrated.stdout.trim()).toBe(
      'migrated (copy): 3 rows, 1 sessions, 2 rules, 1 canaries',
    );

    const stateDir = path.join(repoDir, 'state');
    const queue = readJson<JsonObj[]>(path.join(stateDir, 'queue.json'));
    const meta = readJson<JsonObj[]>(path.join(stateDir, 'meta.json'))[0];
    if (!meta) throw new Error('expected migrated meta[0]');
    const log = readJson<JsonObj[]>(path.join(stateDir, 'log.json'));

    expect(queue).toHaveLength(3);
    const row101 = queue.find((r) => r.issue === '#101');
    expect(row101?.exclusive).toBe('sim');
    expect(row101?.hold).toBe('');
    expect(log.some((e) => String(e.text).startsWith('upgrade:'))).toBe(true);

    expect(meta.unpublished).toBeUndefined();
    expect(meta.publishing).toBeUndefined();
    expect(meta.rules).toHaveLength(2);
    expect(meta.sessions).toHaveLength(1);
    const firstSession = (meta.sessions as JsonObj[])[0];
    expect(firstSession?.cost).toEqual({
      usd: 1.25,
      ctx: 120000,
      model: 'claude-sonnet-4-6',
      effort: 'high',
    });
    expect(firstSession?.sinais).toEqual({
      ci: 1,
      cr: 0,
      crFix: 0,
      ciclo: 0,
      dono: 0,
      sub: 1,
    });
    expect(meta.escapados).toHaveLength(1);
    expect(meta.escapadosAt).toBe('2026-11-29T12:00:00Z');
    expect(meta.historico).toEqual({
      desde: '2026-11-20T00:00:00Z',
      ate: '2026-11-28T00:00:00Z',
      linhas: 5,
    });
    expect(meta.canarios).toHaveLength(1);

    // Refuses non-empty target without --force
    const refused = runPainel('migrate-store', repoDir, srcDir, '--mode', 'copy');
    expect(refused.status).toBe(2);

    // Overwrites when --force is passed
    const forced = runPainel(
      'migrate-store',
      repoDir,
      srcDir,
      '--mode',
      'copy',
      '--force',
    );
    expect(forced.status, forced.stderr).toBe(0);
    expect(forced.stdout.trim()).toBe(
      'migrated (copy): 3 rows, 1 sessions, 2 rules, 1 canaries',
    );
  });

  it('--mode import delegates to import semantics and honors --force', () => {
    const srcDir = path.join(root, 'import-src');
    const repoDir = path.join(root, 'import-repo');
    makeRichSourceDir(srcDir);
    expect(runPainel('init-store', repoDir).status).toBe(0);

    const res = runPainel('migrate-store', repoDir, srcDir, '--mode', 'import');
    expect(res.status, res.stderr).toBe(0);

    const stateDir = path.join(repoDir, 'state');
    const queue = readJson<JsonObj[]>(path.join(stateDir, 'queue.json'));
    const meta = readJson<JsonObj[]>(path.join(stateDir, 'meta.json'))[0];
    if (!meta) throw new Error('expected imported meta[0]');

    // Completed row #103 moves to merged, active rows #101 and #102 stay
    expect(queue.map((r) => r.issue)).toEqual(['#101', '#102']);
    expect(queue[0]?.exclusive).toBe('sim');
    expect(queue[1]?.hold).toBe('');
    expect(meta.merged).toContain('#103');
    // Only active rule R1 is kept by import
    expect((meta.rules as JsonObj[]).map((r) => r.id)).toEqual(['R1']);
    expect(meta.canarios).toHaveLength(1);
    expect(meta.escapados).toHaveLength(1);

    // Refuses non-empty target without --force
    expect(runPainel('migrate-store', repoDir, srcDir, '--mode', 'import').status).toBe(
      2,
    );
    // Re-initializes and imports cleanly with --force
    expect(
      runPainel('migrate-store', repoDir, srcDir, '--mode', 'import', '--force').status,
    ).toBe(0);
  });

  it('exits with code 2 on missing or invalid source files', () => {
    const repoDir = path.join(root, 'bad-src-repo');
    expect(runPainel('init-store', repoDir).status).toBe(0);

    const missingDir = path.join(root, 'does-not-exist');
    expect(runPainel('migrate-store', repoDir, missingDir).status).toBe(2);

    const partialDir = path.join(root, 'partial-src');
    mkdirSync(partialDir, { recursive: true });
    writeFileSync(path.join(partialDir, 'queue.json'), '[]\n');
    writeFileSync(path.join(partialDir, 'meta.json'), '[{}]\n');
    // log.json missing
    expect(runPainel('migrate-store', repoDir, partialDir).status).toBe(2);

    const emptyMetaDir = path.join(root, 'empty-meta-src');
    mkdirSync(emptyMetaDir, { recursive: true });
    writeFileSync(path.join(emptyMetaDir, 'queue.json'), '[]\n');
    writeFileSync(path.join(emptyMetaDir, 'meta.json'), '[]\n');
    writeFileSync(path.join(emptyMetaDir, 'log.json'), '[]\n');
    expect(runPainel('migrate-store', repoDir, emptyMetaDir).status).toBe(2);

    const badJsonDir = path.join(root, 'bad-json-src');
    mkdirSync(badJsonDir, { recursive: true });
    writeFileSync(path.join(badJsonDir, 'queue.json'), '{not-json');
    writeFileSync(path.join(badJsonDir, 'meta.json'), '[{}]\n');
    writeFileSync(path.join(badJsonDir, 'log.json'), '[]\n');
    expect(runPainel('migrate-store', repoDir, badJsonDir).status).toBe(2);
  });

  it('works end-to-end with init-store + push + pull across two bare-backed clones', () => {
    const { cloneA, cloneB } = createBareAndClones();
    const res = runPainel('pull', cloneB);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toMatch(/^up-to-date: [0-9a-f]+/);
    expect(existsSync(path.join(cloneA, 'config', 'queue.json'))).toBe(true);
  });

  it('pushes previously committed local state on retry after a --retries 1 exit-1 push', () => {
    const { cloneA, cloneB } = createBareAndClones();

    // Clone A advances origin with a non-conflicting file
    writeFileSync(path.join(cloneA, 'README.md'), '# from A\n');
    expect(
      runPainel('push', cloneA, '--message', 'A readme', '--paths', 'README.md').status,
    ).toBe(0);

    // Clone B modifies state/log.json and fails push with --retries 1 (leaves local commit ahead)
    writeFileSync(
      path.join(cloneB, 'state', 'log.json'),
      JSON.stringify([{ at: '2026-11-30T10:00:00Z', text: 'from B' }], null, 2) + '\n',
    );
    const first = runPainel(
      'push',
      cloneB,
      '--message',
      'B log',
      '--paths',
      'state',
      '--retries',
      '1',
    );
    expect(first.status).toBe(1);
    expect(first.stderr).toContain('push conflict after 1 attempts');

    // Second push with --retries 3 must NOT print "nothing to push"; it rebases and pushes the commit
    const second = runPainel(
      'push',
      cloneB,
      '--message',
      'B log retry',
      '--paths',
      'state',
      '--retries',
      '3',
    );
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toMatch(/^pushed: [0-9a-f]+ \(attempts: 2\)/);

    // Clone A pulls and sees Clone B's committed state
    expect(runPainel('pull', cloneA).status).toBe(0);
    const syncedLog = readJson<JsonObj[]>(path.join(cloneA, 'state', 'log.json'));
    expect(syncedLog.some((e) => e.text === 'from B')).toBe(true);
  });

  it('validates --dashboard before creating or clobbering files in init-store', () => {
    const repoDir = path.join(root, 'bad-dash-repo');
    expect(runPainel('init-store', repoDir).status).toBe(0);
    const sentinel = JSON.stringify({ sentinel: true }, null, 2) + '\n';
    writeFileSync(path.join(repoDir, 'config', 'queue.json'), sentinel);

    const res = runPainel(
      'init-store',
      repoDir,
      '--force',
      '--dashboard',
      path.join(root, 'missing-dashboard.html'),
    );
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('dashboard file not found');
    expect(readFileSync(path.join(repoDir, 'config', 'queue.json'), 'utf8')).toBe(
      sentinel,
    );
  });

  it('refuses migrate-store when source resolves to the target state directory', () => {
    const repoDir = path.join(root, 'same-dir-repo');
    expect(runPainel('init-store', repoDir).status).toBe(0);
    const stateDir = path.join(repoDir, 'state');
    makeRichSourceDir(stateDir);

    const res = runPainel(
      'migrate-store',
      repoDir,
      stateDir,
      '--mode',
      'import',
      '--force',
    );
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('cannot be the same');
    // Source data was not truncated
    expect(readJson<JsonObj[]>(path.join(stateDir, 'queue.json'))).toHaveLength(3);
  });

  it('rejects --remote and --branch values starting with a dash', () => {
    const { cloneA } = createBareAndClones();
    expect(runPainel('pull', cloneA, '--remote', '--upload-pack=evil').status).toBe(2);
    expect(runPainel('pull', cloneA, '--branch', '-bad').status).toBe(2);
    expect(
      runPainel('push', cloneA, '--message', 'x', '--remote', '--exec=evil').status,
    ).toBe(2);
    expect(runPainel('push', cloneA, '--message', 'x', '--branch', '-bad').status).toBe(
      2,
    );
  });
});

describe('painel.py apply batch rejection', () => {
  it.each([
    ['init-store', 'init-store'],
    ['pull', 'pull'],
    ['push', 'push --message "x"'],
    ['migrate-store', 'migrate-store /tmp/src'],
  ])('refuses `%s` inside apply with exit code 2', (cmd, line) => {
    const stateDir = path.join(root, 'apply-state');
    expect(runPainel('init', stateDir).status).toBe(0);

    const res = runPainelWithInput(`${line}\n`, 'apply', stateDir, '-');
    expect(res.status).toBe(2);
    expect(res.stderr).toContain(`\`${cmd}\``);
    expect(res.stderr).toContain('não entra no lote');
  });
});
