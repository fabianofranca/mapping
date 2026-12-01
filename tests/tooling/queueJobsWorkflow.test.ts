// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PAINEL = path.join(REPO_ROOT, '.claude/skills/implementar-fila/painel/painel.py');
const SKILL_MD = path.join(REPO_ROOT, '.claude/skills/implementar-fila/SKILL.md');

const NOW = '2026-12-01T18:00:00Z';

function runPainel(...args: string[]) {
  const res = spawnSync('python3', [PAINEL, '--now', NOW, ...args], {
    encoding: 'utf8',
  });
  return {
    status: res.status ?? -1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'queue-jobs-workflow-'));
});

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('JL5 — init-store workflow writing and --sync-workflow', () => {
  it('writes .github/workflows/reconcile.yml when missing and keeps hand-edited workflow without --sync-workflow', () => {
    const storeDir = path.join(root, 'store');
    const first = runPainel('init-store', storeDir);
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toContain('.github/workflows/reconcile.yml');

    const wfPath = path.join(storeDir, '.github', 'workflows', 'reconcile.yml');
    expect(existsSync(wfPath)).toBe(true);
    const original = readFileSync(wfPath, 'utf8');
    expect(original.length).toBeGreaterThan(100);

    const edited = original + '\n# custom hand edit\n';
    writeFileSync(wfPath, edited, 'utf8');

    const rerun = runPainel('init-store', storeDir);
    expect(rerun.status, rerun.stderr).toBe(0);
    expect(rerun.stdout).toMatch(/kept:.*\.github\/workflows\/reconcile\.yml/);
    expect(readFileSync(wfPath, 'utf8')).toBe(edited);
  });

  it('--sync-workflow rewrites only a differing workflow and never touches config/ or state/', () => {
    const storeDir = path.join(root, 'store-sync');
    expect(runPainel('init-store', storeDir).status).toBe(0);

    const wfPath = path.join(storeDir, '.github', 'workflows', 'reconcile.yml');
    const queueCfgPath = path.join(storeDir, 'config', 'queue.json');
    const stateQueuePath = path.join(storeDir, 'state', 'queue.json');
    const originalWf = readFileSync(wfPath, 'utf8');

    const customQueueCfg =
      JSON.stringify({ target_repo: 'custom/repo', paralelo: 7 }, null, 2) + '\n';
    const customState =
      JSON.stringify([{ order: 1, issue: '#999', title: 'Custom' }], null, 2) + '\n';
    writeFileSync(queueCfgPath, customQueueCfg, 'utf8');
    writeFileSync(stateQueuePath, customState, 'utf8');

    // When workflow is unchanged, --sync-workflow keeps it.
    const unchanged = runPainel('init-store', storeDir, '--sync-workflow');
    expect(unchanged.status, unchanged.stderr).toBe(0);
    expect(unchanged.stdout).toMatch(/kept:.*\.github\/workflows\/reconcile\.yml/);
    expect(readFileSync(queueCfgPath, 'utf8')).toBe(customQueueCfg);
    expect(readFileSync(stateQueuePath, 'utf8')).toBe(customState);

    // When workflow differs, --sync-workflow rewrites only the workflow.
    writeFileSync(wfPath, '# outdated workflow\n', 'utf8');
    const synced = runPainel('init-store', storeDir, '--sync-workflow');
    expect(synced.status, synced.stderr).toBe(0);
    expect(synced.stdout).toMatch(/created:.*\.github\/workflows\/reconcile\.yml/);
    expect(readFileSync(wfPath, 'utf8')).toBe(originalWf);
    expect(readFileSync(queueCfgPath, 'utf8')).toBe(customQueueCfg);
    expect(readFileSync(stateQueuePath, 'utf8')).toBe(customState);
  });
});

describe('JL5 — reconcile.yml workflow template', () => {
  function getTemplate(): string {
    const storeDir = path.join(root, 'store-tpl');
    const res = runPainel('init-store', storeDir);
    expect(res.status, res.stderr).toBe(0);
    return readFileSync(
      path.join(storeDir, '.github', 'workflows', 'reconcile.yml'),
      'utf8',
    );
  }

  it('declares decision 22 triggers, concurrency, and permissions', () => {
    const wf = getTemplate();

    // Push on main with paths events/inbox/** and config/**
    expect(wf).toMatch(/push:\s*\n\s+branches:\s*\n?\s*(?:-\s*main|\[main\])/);
    expect(wf).toContain('events/inbox/**');
    expect(wf).toContain('config/**');

    // issue_comment created
    expect(wf).toMatch(/issue_comment:\s*\n\s+types:\s*\[?created\]?/);

    // Hourly schedule on a jittered (non-zero) minute
    const cronMatch = wf.match(/cron:\s*['"](\d+) \* \* \* \*['"]/);
    expect(cronMatch).not.toBeNull();
    const minute = Number(cronMatch?.[1]);
    expect(minute).toBeGreaterThan(0);
    expect(minute).toBeLessThan(60);

    // workflow_dispatch
    expect(wf).toContain('workflow_dispatch:');

    // concurrency without cancel-in-progress
    expect(wf).toMatch(
      /concurrency:\s*\n\s+group:\s*reconcile\s*\n\s+cancel-in-progress:\s*false/,
    );

    // permissions contents: write and issues: write
    expect(wf).toMatch(/permissions:\s*\n\s+contents:\s*write\s*\n\s+issues:\s*write/);
  });

  it('checks out fabianofranca/mapping with MAPPING_REPO_TOKEN and runs reconcile + push loop', () => {
    const wf = getTemplate();

    // Mapping checkout with secrets.MAPPING_REPO_TOKEN into mapping
    expect(wf).toContain('repository: fabianofranca/mapping');
    expect(wf).toContain('secrets.MAPPING_REPO_TOKEN');
    expect(wf).toMatch(/path:\s*mapping\b/);

    // --event-author and --event-issue passed only on issue_comment
    expect(wf).toMatch(
      /if \[ "\$EVENT_NAME" = "issue_comment" \]; then\s*\n\s*args\+=\(--event-author "\$EVENT_AUTHOR" --event-issue "\$EVENT_ISSUE"\)/,
    );

    // Push with [skip ci] and 3-attempt reset-and-rerun loop (decision 20)
    expect(wf).toContain('reconcile [skip ci]');
    expect(wf).toContain('--paths state,jobs,leases,events,README.md');
    expect(wf).toMatch(/for\s+attempt\s+in\s+1\s+2\s+3/);
    expect(wf).toContain('git fetch origin main');
    expect(wf).toContain('git reset --hard origin/main');

    // Control Tower body REST PATCH with GITHUB_TOKEN
    expect(wf).toContain('secrets.GITHUB_TOKEN');
    expect(wf).toContain('PATCH');
    expect(wf).toContain('control_tower_issue');
  });

  it('names no third-party tool or model in the workflow template (decision 25)', () => {
    const wf = getTemplate();
    // Strip the engine file path so the legacy .claude/ folder name does not trigger false positives.
    const sanitized = wf.replace(
      /\.claude\/skills\/implementar-fila\/painel\/painel\.py/g,
      '<ENGINE>',
    );
    const forbidden = [
      /\bclaude\b/i,
      /\banthropic\b/i,
      /\bopenai\b/i,
      /\bgpt[-\s]?\d/i,
      /\bcodex\b/i,
      /\bcursor\b/i,
      /\bcopilot\b/i,
      /\bsonnet\b/i,
      /\bopus\b/i,
      /\bhaiku\b/i,
      /\bgemini\b/i,
    ];
    for (const pattern of forbidden) {
      expect(sanitized, `workflow must not match ${pattern}`).not.toMatch(pattern);
    }
  });
});

describe('JL5 — SKILL.md Panel job board documentation', () => {
  it('documents ### Job board (multi-tool) under ## Panel with required rules and commands', () => {
    const md = readFileSync(SKILL_MD, 'utf8');
    const panelStart = md.indexOf('\n## Panel\n');
    expect(panelStart).toBeGreaterThan(-1);
    const nextSection = md.indexOf('\n## ', panelStart + '\n## Panel\n'.length);
    const panelSection =
      nextSection === -1 ? md.slice(panelStart) : md.slice(panelStart, nextSection);

    const jbStart = panelSection.indexOf('\n### Job board (multi-tool)\n');
    expect(jbStart).toBeGreaterThan(-1);
    const jbNext = panelSection.indexOf(
      '\n### ',
      jbStart + '\n### Job board (multi-tool)\n'.length,
    );
    const jbSection =
      jbNext === -1 ? panelSection.slice(jbStart) : panelSection.slice(jbStart, jbNext);

    // Commands
    for (const cmd of [
      'config-check',
      'jobs',
      'next',
      'pin',
      'claim',
      'heartbeat',
      'release',
      'emit',
      'reconcile',
    ]) {
      expect(jbSection, `missing command ${cmd}`).toContain(cmd);
    }

    // Paths
    for (const p of [
      'jobs/',
      'leases/',
      'events/inbox/',
      'events/archive/',
      'config/tools.json',
    ]) {
      expect(jbSection, `missing path ${p}`).toContain(p);
    }

    // Off by default + coordinator does not use it in this stage
    expect(jbSection).toMatch(/off by default/i);
    expect(jbSection).toMatch(/job_board/);

    // One-writer-per-path rule
    expect(jbSection).toMatch(/one writer per path/i);

    // Private tier -> model map only in private config/tools.json
    expect(jbSection).toMatch(/tier_map|tier\s*(?:→|->)\s*model/i);
    expect(jbSection).toMatch(/private/i);
  });
});
