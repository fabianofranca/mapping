// @vitest-environment node
// Stage #3404, phase RP1: docs/WORKER-PROTOCOL.md keeps its sections, in order, and the fixed formats
// that runners and the coordinator follow (hand-off block, `emit` flags, notice line, audit conditions).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DOC = 'docs/WORKER-PROTOCOL.md';
const text = existsSync(DOC) ? readFileSync(DOC, 'utf8') : '';

const SECTIONS = [
  'Roles',
  'Job hand-off',
  'Runner steps',
  'Checks before any push',
  'Sandbox audit',
  'Result report',
  'Lease heartbeat',
  'Failure, retry and handoff',
  'Context budget',
  'Logs',
  'Sign-in token',
  'Permissions',
  'Event processing',
  'Pilot measurement',
  'Prerequisites',
];

/** The body of one `##` section, up to the next `##` heading. */
function section(name: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === `## ${name}`);
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** True when `parts` appear in `body` in the given order. */
function inOrder(body: string, parts: readonly string[]): boolean {
  let from = 0;
  for (const p of parts) {
    const at = body.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}

describe('docs/WORKER-PROTOCOL.md', () => {
  it('exists', () => {
    expect(existsSync(DOC)).toBe(true);
  });

  it('has the ## sections of the protocol, in this order', () => {
    const found = text
      .split('\n')
      .filter((l) => /^## /.test(l))
      .map((l) => l.slice(3));
    expect(found).toEqual(SECTIONS);
  });

  it('Roles: coordinator, runner, second harness and the pin command', () => {
    const body = section('Roles');
    expect(body).toContain('coordinator');
    expect(body).toContain('runner');
    expect(body).toContain('second harness');
    expect(body).toContain('`pin #<n> <tool>`');
    expect(body).toContain('`unpin #<n>`');
    for (const kind of [
      'phase',
      'fix',
      'epic_init',
      'sync_main',
      'tester',
      'retest',
      'closing',
    ]) {
      expect(body).toContain(`\`${kind}\``);
    }
  });

  it('Job hand-off: the keys of the block, in order, and the spawn message', () => {
    const body = section('Job hand-off');
    const keys = [
      'job',
      'kind',
      'issue',
      'sub_issue',
      'epic',
      'branch',
      'attempt',
      'tier',
      'effort',
      'model',
      'cli_effort',
      'lease_ttl_minutes',
      'budget.<key>',
      'review',
      'mcp_rc',
      'runner_environment',
      'runner_source',
      'runner_script',
      'runner_quota',
    ];
    expect(
      inOrder(
        body,
        keys.map((k) => `\`${k}\``),
      ),
    ).toBe(true);
    expect(body).toContain(
      'painel.py brief <store> <job-id> --tool <id> [--review <level>]',
    );
    expect(body).toContain('`runner/<job-id>`');
    // The message attaches and clones first, then reads.
    const message = [
      'Runner job <job-id> of fabianofranca/mapping.',
      'attach fabianofranca/mapping (add_repo, push) and clone it',
      'then read docs/WORKER-PROTOCOL.md, .agents/skills/queue-runner/SKILL.md and AGENTS.md',
      '<the brief block, verbatim>',
      '[Direction: <the CI-cycle diagnosis, up to 6 lines>]',
      '[Resume: branch <branch>, handoff <link>]',
      'Coordinator: `<id>`',
    ];
    expect(inOrder(body, message)).toBe(true);
    expect(body).toContain('painel.py claim');
    expect(body).toContain('--runner');
  });

  it('Result report: emit flags, --usage keys and the notice line', () => {
    const body = section('Result report');
    expect(body).toContain(
      'painel.py emit <store> --job <id> --tool <id> --runner <session id> --outcome done|failed|handoff [--pr <n>] [--retest yes|no] [--note "<text>"] [--usage "<k=v,...>"]',
    );
    for (const key of ['in', 'out', 'cache', 'wall', 'runs', 'bypass', 'q5h', 'qweek']) {
      expect(body).toContain(`\`${key}\``);
    }
    expect(body).toContain('<before>-<after>');
    expect(body).toContain(
      'Runner <job-id>: <outcome>; PR <link|none>; audit <ok|failed: <reason>>; review <N> findings, <X> fixed|review not applicable; CI red after PR: <k>; gate cycles: <k>; token <unchanged|re-encrypted>; usage <the --usage string>; context <n>k',
    );
    expect(body).toContain('kind=fase');
    expect(body).toContain('kind=correção');
  });

  it('Runner steps: attach first, the 20-minute run limit and the runner-steps script', () => {
    const body = section('Runner steps');
    expect(body).toContain('Never attach the queue store');
    expect(body).toContain('/tmp/runner-wt/<job-id>');
    expect(body).toContain('scripts/ci/runnerSteps.mjs');
    expect(body).toContain('--timeout 20m');
    expect(body).toContain('background');
    expect(body).toContain('"step": "run|audit|scope|gates|done"');
    expect(body).toContain('max_local_gate_cycles');
    expect(body).toContain('max_ci_fix_commits');
    expect(body).toContain('/code-review');
    expect(body).toContain('Runner audit');
    expect(body).toContain('`gh api`');
  });

  it('states which pieces later phases of the stage deliver', () => {
    const intro = text.split('\n## ')[0] ?? '';
    expect(intro).toContain('later phases of stage #3404');
    for (const piece of [
      'painel.py brief',
      'queue-runner',
      'runnerSteps.mjs',
      'runnerAudit.mjs',
    ]) {
      expect(intro, piece).toContain(piece);
    }
  });

  it('Runner steps: a run failure that is not sign-in or audit is reported, not retried', () => {
    expect(section('Runner steps')).toContain('run failed: <reason>');
  });

  it('Checks before any push: allowlist, scope check and gates', () => {
    const body = section('Checks before any push');
    expect(body).toContain('{"permissions":{"allow":["command(pwd)"]}}');
    expect(body).toContain('Toca em:');
    expect(body).toContain('changelog/<name>.md');
    expect(body).toContain('docs/design-system/<name>.md');
    for (const gate of [
      'npm run lint',
      'npm run typecheck',
      'npm test',
      'npm run build',
    ]) {
      expect(body).toContain(`\`${gate}\``);
    }
  });

  it('Sandbox audit: fail-closed conditions', () => {
    const body = section('Sandbox audit');
    expect(body).toContain(
      'node scripts/ci/runnerAudit.mjs <run folder> --allow <allow file>',
    );
    expect(body).toContain('`bypass-denied.log`');
    expect(body).toContain('denied by pre-tool hook');
    expect(body).toContain(
      'audit: ok|failed (<reason>); steps <n>; commands <n>; outside allowlist <n>; bypass denied <n>; result <status>; in <n> out <n> cache <n>',
    );
    for (const cmd of [
      'git',
      'gh',
      'curl',
      'wget',
      'ssh',
      'npm install',
      'npm ci',
      'npx --yes',
    ]) {
      expect(body).toContain(`\`${cmd}\``);
    }
    expect(body).toContain('fail-closed');
    expect(body).toContain('best-effort');
    expect(body).toContain('`state: ERROR`');
  });

  it('Permissions: the runner never attaches the queue store', () => {
    const body = section('Permissions');
    expect(body).toContain('never attaches the queue store');
    expect(body).toContain('`extra_allowed_tools`');
    expect(body).toContain('github write refused: <call>');
    expect(body).toContain('`esperando dono`');
  });

  it('Lease heartbeat: per-tool TTL of 200 min and the hourly renewal', () => {
    const body = section('Lease heartbeat');
    expect(body).toContain('`lease_ttl_minutes`');
    expect(body).toContain('200');
    expect(body).toContain('hourly');
    expect(body).toContain('`working`');
    expect(body).toContain('`blocked`');
    expect(body).toContain('painel.py heartbeat');
  });

  it('Context budget: the keys of the budget mode, in order', () => {
    const body = section('Context budget');
    const keys = [
      'max_jobs_per_session: 1',
      'max_session_hours: 3',
      'phase_soft_minutes: 20',
      'max_local_gate_cycles: 3',
      'max_ci_fix_commits: 2',
      'tester_batch_steps',
    ];
    expect(inOrder(body, keys)).toBe(true);
  });

  it('Logs: the job folder outside /tmp', () => {
    const body = section('Logs');
    expect(body).toContain('$HOME/runner-jobs/<job-id>/');
    for (const f of [
      'prompt-<n>.txt',
      'allow.json',
      'run-<n>/',
      'audit-<n>.txt',
      'gates-<n>.log',
      'usage.json',
    ]) {
      expect(body).toContain(f);
    }
  });

  it('Sign-in token: a re-encrypted token is only reported', () => {
    const body = section('Sign-in token');
    expect(body).toContain('token re-encrypted');
    expect(body).toContain('never pushed');
    expect(body).toContain('sign-in failed');
  });

  it('Failure, retry and handoff', () => {
    const body = section('Failure, retry and handoff');
    expect(body).toContain('`failed`');
    expect(body).toContain('`handoff`');
    expect(body).toContain('`WIP <código>: passagem por contexto`');
    expect(body).toContain('`Resume:`');
    expect(body).toContain('`Direction:`');
  });

  it('Event processing: only runner jobs go through claim, heartbeat and emit', () => {
    const body = section('Event processing');
    expect(body).toContain('Only runner jobs');
    for (const cmd of ['claim', 'heartbeat', 'emit'])
      expect(body).toContain(`\`${cmd}\``);
    expect(body).toContain('painel.py reconcile <store> --mapping-dir <clone>');
    expect(body).toContain(
      'painel.py push <store> --paths state,jobs,leases,events,README.md',
    );
    expect(body).toContain('git -C <store> reset --hard origin/main');
    expect(body).toContain('code_review');
    expect(body).toContain('`reconcile.yml`');
  });

  it('Pilot measurement and Prerequisites', () => {
    const pilot = section('Pilot measurement');
    expect(pilot).toContain('#3396');
    expect(pilot).toContain('2026-12-08 09:26 UTC');
    expect(pilot).toContain('2026-12-15 09:26 UTC');
    const pre = section('Prerequisites');
    expect(pre).toContain('`job_board: "on"`');
    expect(pre).toContain('`config-check`');
    expect(pre).toContain('`reconcile.yml`');
  });

  it('every tool id in the examples is a generic one', () => {
    const ids = [...text.matchAll(/--tool ([^\s`\]]+)/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(0);
    const generic = new Set([
      '<id>',
      'claude-code',
      'generic-runner',
      'tool-a',
      'tool-b',
    ]);
    for (const id of ids) expect(generic.has(id as string), `tool id "${id}"`).toBe(true);
  });

  it('names no third-party product, model or private repository', () => {
    const banned = [
      /gemini/i,
      /antigravity/i,
      /openai/i,
      /codex/i,
      /gpt-?\d/i,
      /\bgrok\b/i,
    ];
    for (const re of banned) expect(text).not.toMatch(re);
  });
});
