// @vitest-environment node
// Phase RP3 (stage #3404, decision 20): the mechanical steps of one headless runner run, against a stub private
// script and a temporary git worktree whose package.json scripts stub the gates. No network and no real CLI.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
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
// @ts-expect-error .mjs module without type declarations
import { readQuota, runGroup, timeoutOnlyFiles } from '../../scripts/ci/runnerSteps.mjs';

const SCRIPT = path.resolve('scripts/ci/runnerSteps.mjs');

/** The stub private script: reads `scenario-<n>.json` from STUB_DIR and plays it into --out-dir and --workdir. */
const STUB = `#!/usr/bin/env node
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2);
const arg = (k) => a[a.indexOf(k) + 1];
const out = arg('--out-dir');
const n = path.basename(out).replace('run-', '');
const s = JSON.parse(readFileSync(path.join(process.env.STUB_DIR, 'scenario-' + n + '.json'), 'utf8'));
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'args.json'), JSON.stringify(a));
console.log('stub says hello');
for (const e of s.edits ?? []) {
  const p = path.join(arg('--workdir'), e.path);
  mkdirSync(path.dirname(p), { recursive: true });
  if (e.delete) rmSync(p, { force: true });
  else writeFileSync(p, e.content);
}
if (s.stream) writeFileSync(path.join(out, 'stream.jsonl'), s.stream.join('\\n') + '\\n');
if (s.bypass !== undefined) writeFileSync(path.join(out, 'bypass-denied.log'), s.bypass);
if (s.bypassDir) mkdirSync(path.join(out, 'bypass-denied.log'));
if (s.errorLog) writeFileSync(path.join(out, 'error.log'), s.errorLog);
if (s.quota) writeFileSync(path.join(out, 'quota.txt'), s.quota);
if (s.killSelf) process.kill(process.pid, 'SIGKILL');
process.exit(s.exit ?? 0);
`;

const GATE = `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const name = process.argv[2];
appendFileSync(process.env.MARKER, name + '\\n');
const runs = readFileSync(process.env.MARKER, 'utf8').split('\\n').filter((l) => l === name).length;
if (process.env.GATE_FLAKY === name && runs <= Number(process.env.GATE_FLAKY_RUNS ?? 1)) {
  console.log(process.env.GATE_OUT);
  process.exit(1);
}
console.log('gate ' + name + ' running');
if (process.env.GATE_WRITE === name) writeFileSync('notes/b.txt', 'rewritten\\n');
if (process.env.GATE_FAIL === name) {
  for (let i = 1; i <= 40; i++) console.log('failing line ' + i);
  process.exit(1);
}
`;

let dir = '';
let jobDir = '';
let worktree = '';
let marker = '';
let stubDir = '';
let stubScript = '';

function git(...args: string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.email=t@example.com',
      '-c',
      'user.name=t',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: worktree, encoding: 'utf8' },
  );
}

function ok(tokens = { in: 100, out: 20, cache: 300 }, duration = 5): string[] {
  return [
    JSON.stringify({ event: 'init' }),
    JSON.stringify({
      event: 'step_update',
      step_update: {
        step_index: 1,
        state: 'DONE',
        step_type: 'TOOL',
        tool_name: 'run_command',
        tool_info: {
          name: 'run_command',
          parameters: { CommandLine: 'pwd' },
          output: '/',
        },
      },
    }),
    JSON.stringify({
      event: 'result',
      result: {
        status: 'SUCCESS',
        duration_seconds: duration,
        num_turns: 2,
        usage: {
          input_tokens: tokens.in,
          output_tokens: tokens.out,
          cache_read_tokens: tokens.cache,
        },
      },
    }),
  ];
}

function step2(command: string): string {
  return JSON.stringify({
    event: 'step_update',
    step_update: {
      step_index: 2,
      state: 'DONE',
      step_type: 'TOOL',
      tool_name: 'run_command',
      tool_info: {
        name: 'run_command',
        parameters: { CommandLine: command },
        output: '',
      },
    },
  });
}

type Scenario = {
  exit?: number;
  killSelf?: boolean;
  stream?: string[];
  bypass?: string;
  bypassDir?: boolean;
  errorLog?: string;
  quota?: string;
  edits?: Array<{ path: string; content?: string; delete?: boolean }>;
};

function scenario(n: number, s: Scenario): void {
  writeFileSync(path.join(stubDir, `scenario-${n}.json`), JSON.stringify(s));
}

const TOUCH =
  '`src/a.ts`, `src/new.ts (novo)`, `lib/*.ts`, `changelog/runner-protocol.md#sec`';

type Result = { out: string; err: string; code: number; json: Record<string, unknown> };

function steps(
  run: number,
  extra: string[] = [],
  env: Record<string, string> = {},
): Result {
  const args = [
    '--job-dir',
    jobDir,
    '--run',
    String(run),
    '--worktree',
    worktree,
    '--script',
    stubScript,
    '--prompt',
    path.join(dir, 'prompt.txt'),
    '--allow',
    path.join(dir, 'allow.json'),
    '--touch',
    TOUCH,
    '--epic',
    'runner-protocol',
    '--timeout',
    '20m',
    ...extra,
  ];
  return invoke(args, env);
}

function invoke(args: string[], env: Record<string, string> = {}): Result {
  const r = spawnSync('node', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, STUB_DIR: stubDir, MARKER: marker, ...env },
  });
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(r.stdout.trim().split('\n').pop() ?? '') as Record<string, unknown>;
  } catch {
    // a usage error prints no JSON
  }
  return { out: r.stdout.trim(), err: r.stderr.trim(), code: r.status ?? -1, json };
}

/** A Vitest "Failed Tests" section with these blocks (`<test id>\n<error line>`). */
function failed(...blocks: string[]): string {
  const bar = '\u23af'.repeat(7);
  return `${bar} Failed Tests ${blocks.length} ${bar}\n\n${blocks.map((b) => ` FAIL  ${b}\n\n`).join('')}`;
}

const SLOW_A = 'tests/tooling/a.test.ts > guide > slow\nError: Test timed out in 5000ms.';
const SLOW_B = '|model| tests/model/b.test.ts > hook\nError: Hook timed out in 10000ms.';
const WRONG = 'tests/tooling/c.test.ts > wrong\nAssertionError: expected 1 to be 2';

function gatesRun(): string[] {
  return existsSync(marker)
    ? readFileSync(marker, 'utf8').split('\n').filter(Boolean)
    : [];
}

function usageJson(): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(jobDir, 'usage.json'), 'utf8')) as Record<
    string,
    unknown
  >;
}

describe('runnerSteps.mjs (RP3, decision 20)', () => {
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'steps-'));
    jobDir = path.join(dir, 'job');
    stubDir = path.join(dir, 'stub');
    worktree = path.join(dir, 'wt');
    marker = path.join(dir, 'gates.marker');
    mkdirSync(stubDir);
    mkdirSync(worktree);
    stubScript = path.join(dir, 'private-script.mjs');
    writeFileSync(stubScript, STUB);
    chmodSync(stubScript, 0o755);
    writeFileSync(path.join(dir, 'prompt.txt'), 'do the thing');
    writeFileSync(
      path.join(dir, 'allow.json'),
      '{"permissions":{"allow":["command(pwd)"]}}',
    );
    git('init', '-q', '-b', 'main');
    writeFileSync(path.join(worktree, 'gate.mjs'), GATE);
    const scripts = Object.fromEntries(
      ['lint', 'typecheck', 'test', 'build'].map((g) => [g, `node gate.mjs ${g}`]),
    );
    writeFileSync(
      path.join(worktree, 'package.json'),
      JSON.stringify({ name: 'wt', scripts }),
    );
    mkdirSync(path.join(worktree, 'src'));
    writeFileSync(path.join(worktree, 'src/a.ts'), 'a\n');
    mkdirSync(path.join(worktree, 'notes'));
    writeFileSync(path.join(worktree, 'notes/b.txt'), 'b\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('a clean run is done, writes the files of decision 11 and the usage string', () => {
    scenario(1, {
      stream: ok(),
      bypass: '',
      edits: [{ path: 'src/a.ts', content: 'a2\n' }],
    });
    const r = steps(1);
    expect(r.code).toBe(0);
    expect(r.json).toEqual({
      run: 1,
      step: 'done',
      result: 'ok',
      reason: '',
      tail: '',
      usage: 'in=100,out=20,cache=300,wall=5,runs=1,bypass=0',
    });
    for (const f of ['run-1/script.log', 'audit-1.txt', 'gates-1.log', 'usage.json'])
      expect(existsSync(path.join(jobDir, f)), f).toBe(true);
    expect(readFileSync(path.join(jobDir, 'run-1/script.log'), 'utf8')).toContain(
      'stub says hello',
    );
    expect(readFileSync(path.join(jobDir, 'audit-1.txt'), 'utf8')).toContain('audit: ok');
    expect(gatesRun()).toEqual(['lint', 'typecheck', 'test', 'build']);
    const gates = readFileSync(path.join(jobDir, 'gates-1.log'), 'utf8');
    expect(gates).toContain('npm run lint');
    expect(gates).toContain('gate build running');
    const args = JSON.parse(
      readFileSync(path.join(jobDir, 'run-1/args.json'), 'utf8'),
    ) as string[];
    expect(args).toEqual([
      '--workdir',
      worktree,
      '--prompt-file',
      path.join(dir, 'prompt.txt'),
      '--allow-file',
      path.join(dir, 'allow.json'),
      '--out-dir',
      path.join(jobDir, 'run-1'),
      '--timeout',
      '20m',
    ]);
    expect(usageJson()).toMatchObject({
      in: 100,
      out: 20,
      cache: 300,
      wall: 5,
      runs: 1,
      bypass: 0,
    });
  });

  it('the optional --model and --effort are passed to the private script', () => {
    scenario(1, { stream: ok(), bypass: '' });
    steps(1, ['--model', 'm1', '--effort', 'high']);
    const args = JSON.parse(
      readFileSync(path.join(jobDir, 'run-1/args.json'), 'utf8'),
    ) as string[];
    expect(args.slice(-4)).toEqual(['--model', 'm1', '--effort', 'high']);
  });

  it('the private script exiting 3 fails the run step as a sign-in failure; the audit still runs', () => {
    scenario(1, { exit: 3 });
    const r = steps(1);
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ run: 1, step: 'run', result: 'failed' });
    expect(String(r.json.reason)).toContain('could not decrypt');
    expect(readFileSync(path.join(jobDir, 'audit-1.txt'), 'utf8')).toContain(
      'audit: failed',
    );
    expect(gatesRun()).toEqual([]);
  });

  it('another non-zero exit fails the run step with the last 30 lines of the error log; the audit still runs', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `error line ${i + 1}`);
    scenario(1, { exit: 4, stream: ok(), bypass: '', errorLog: lines.join('\n') });
    const r = steps(1);
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ step: 'run', result: 'failed' });
    expect(String(r.json.reason)).toContain('exited 4');
    const tail = String(r.json.tail).split('\n');
    expect(tail).toHaveLength(30);
    expect(tail[0]).toBe('error line 11');
    expect(tail[29]).toBe('error line 40');
    expect(existsSync(path.join(jobDir, 'audit-1.txt'))).toBe(true);
    expect(gatesRun()).toEqual([]);
  });

  it('an audit failure is the audit step, and no scope check or gate runs', () => {
    scenario(1, {
      stream: ok(),
      bypass: 'denied one\n',
      edits: [{ path: 'docs/outside.md', content: 'x\n' }],
    });
    const r = steps(1);
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ step: 'audit', result: 'failed' });
    expect(String(r.json.reason)).toContain('bypass');
    expect(existsSync(path.join(worktree, 'docs/outside.md'))).toBe(true);
    expect(gatesRun()).toEqual([]);
    expect(usageJson()).toMatchObject({ runs: 1, bypass: 1 });
  });

  it('a changed path outside --touch and the epic records is the scope step and is reverted', () => {
    scenario(1, {
      stream: ok(),
      bypass: '',
      edits: [
        { path: 'src/a.ts', content: 'a2\n' },
        { path: 'src/new.ts', content: 'n\n' },
        { path: 'lib/x.ts', content: 'x\n' },
        { path: 'changelog/runner-protocol.md', content: 'c\n' },
        { path: 'notes/b.txt', content: 'changed\n' },
        { path: 'docs/outside.md', content: 'x\n' },
        { path: 'lib/deep/y.ts', content: 'y\n' },
        { path: 'src/gone.ts', content: 'g\n' },
      ],
    });
    git('add', '-A');
    const r = steps(1);
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ step: 'scope', result: 'failed' });
    const tail = String(r.json.tail);
    for (const p of ['notes/b.txt', 'docs/outside.md', 'lib/deep/y.ts', 'src/gone.ts'])
      expect(tail, p).toContain(p);
    for (const p of [
      'src/a.ts',
      'src/new.ts',
      'lib/x.ts',
      'changelog/runner-protocol.md',
    ])
      expect(tail, p).not.toContain(p);
    expect(readFileSync(path.join(worktree, 'notes/b.txt'), 'utf8')).toBe('b\n');
    expect(existsSync(path.join(worktree, 'docs/outside.md'))).toBe(false);
    expect(existsSync(path.join(worktree, 'lib/deep/y.ts'))).toBe(false);
    expect(readFileSync(path.join(worktree, 'src/a.ts'), 'utf8')).toBe('a2\n');
    const status = git('status', '--porcelain', '-uall')
      .split('\n')
      .filter(Boolean)
      .map((l) => l.slice(3))
      .sort();
    expect(status).toEqual(
      ['changelog/runner-protocol.md', 'lib/x.ts', 'src/a.ts', 'src/new.ts'].sort(),
    );
    expect(gatesRun()).toEqual([]);
  });

  it('a deleted tracked file outside the scope is restored', () => {
    scenario(1, {
      stream: ok(),
      bypass: '',
      edits: [{ path: 'notes/b.txt', delete: true }],
    });
    const r = steps(1);
    expect(r.json).toMatchObject({ step: 'scope' });
    expect(readFileSync(path.join(worktree, 'notes/b.txt'), 'utf8')).toBe('b\n');
  });

  it('a failing gate is the gates step: the later gates do not run and tail holds its last lines', () => {
    scenario(1, { stream: ok(), bypass: '' });
    const r = steps(1, [], { GATE_FAIL: 'typecheck' });
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ step: 'gates', result: 'failed' });
    expect(String(r.json.reason)).toContain('typecheck');
    const tail = String(r.json.tail).split('\n');
    expect(tail).toHaveLength(30);
    expect(tail[29]).toBe('failing line 40');
    expect(gatesRun()).toEqual(['lint', 'typecheck']);
    const gates = readFileSync(path.join(jobDir, 'gates-1.log'), 'utf8');
    expect(gates).toContain('gate lint running');
    expect(gates).toContain('failing line 40');
  });

  it('npm test failing only on timeouts runs once more and reports flaky: <files>; a second failure is a gates failure', () => {
    scenario(1, { stream: ok(), bypass: '' });
    const r = steps(1, [], { GATE_FLAKY: 'test', GATE_OUT: failed(SLOW_B, SLOW_A) });
    expect(r.json).toMatchObject({
      step: 'done',
      flaky: 'tests/model/b.test.ts, tests/tooling/a.test.ts',
    });
    expect(gatesRun()).toEqual(['lint', 'typecheck', 'test', 'test', 'build']);
    rmSync(marker);
    scenario(2, { stream: ok(), bypass: '' });
    const again = { GATE_FLAKY: 'test', GATE_FLAKY_RUNS: '2', GATE_OUT: failed(SLOW_A) };
    expect(steps(2, [], again).json).toMatchObject({ step: 'gates', result: 'failed' });
    expect(gatesRun()).toEqual(['lint', 'typecheck', 'test', 'test']);
  });

  it('timeoutOnlyFiles is null unless a Failed Tests section holds only timeouts', () => {
    expect(timeoutOnlyFiles(failed(SLOW_A, SLOW_A))).toEqual(['tests/tooling/a.test.ts']);
    const suites = failed(SLOW_A).replace('Tests', 'Suites');
    for (const out of ['', failed(WRONG), failed(SLOW_A, WRONG), suites])
      expect(timeoutOnlyFiles(out), out).toBeNull();
  });

  it('two runs sum the usage and keep the first quota before and the last after', () => {
    const quota = (b5: string, bw: string, a5: string, aw: string): string =>
      `before\n  id5 ${b5}\n  idw ${bw}\n  other 0.1\nafter\n  id5 ${a5}\n  idw ${aw}\n  other 0.1\n`;
    scenario(1, {
      stream: ok({ in: 100, out: 20, cache: 300 }, 5),
      bypass: '',
      quota: quota('0.97', '0.88', '0.95', '0.87'),
    });
    scenario(2, {
      stream: ok({ in: 10, out: 2, cache: 30 }, 7),
      bypass: '',
      quota: quota('0.95', '0.87', '0.91', '0.85'),
    });
    const q = ['--quota', 'q5h=id5,qweek=idw'];
    expect(steps(1, q).code).toBe(0);
    const second = steps(2, q);
    expect(second.code).toBe(0);
    expect(usageJson()).toEqual({
      in: 110,
      out: 22,
      cache: 330,
      wall: 12,
      runs: 2,
      bypass: 0,
      q5h: '0.97-0.91',
      qweek: '0.88-0.85',
    });
    expect(second.json.usage).toBe(
      'in=110,out=22,cache=330,wall=12,runs=2,bypass=0,q5h=0.97-0.91,qweek=0.88-0.85',
    );
  });

  it('without --quota there is no q5h or qweek', () => {
    scenario(1, {
      stream: ok(),
      bypass: '',
      quota: 'before\n  id5 0.9\nafter\n  id5 0.8\n',
    });
    const r = steps(1);
    expect(r.code).toBe(0);
    expect(usageJson()).not.toHaveProperty('q5h');
    expect(usageJson()).not.toHaveProperty('qweek');
    expect(String(r.json.usage)).not.toContain('q5h');
  });

  it('a private script killed by a signal is reported with the signal, not as a timeout', () => {
    scenario(1, { killSelf: true, stream: ok(), bypass: '' });
    const r = steps(1);
    expect(r.json).toMatchObject({ step: 'run', result: 'failed' });
    expect(String(r.json.reason)).toContain('SIGKILL');
    expect(String(r.json.reason)).not.toContain('timeout');
  });

  it('a git failure in the scope check is a failed scope step with the JSON line, not a usage error', () => {
    scenario(1, { stream: ok(), bypass: '' });
    rmSync(path.join(worktree, '.git'), { recursive: true, force: true });
    const r = steps(1);
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ run: 1, step: 'scope', result: 'failed' });
    expect(String(r.json.reason)).toContain('scope check failed');
    expect(String(r.json.usage)).toContain('runs=1');
  });

  it('a run folder that already has files is a usage error: the audit must see one run only', () => {
    scenario(1, { stream: ok(), bypass: '' });
    expect(steps(1).code).toBe(0);
    const again = steps(1);
    expect(again.code).toBe(2);
    expect(again.err).toContain('run-1');
    expect(usageJson()).toMatchObject({ runs: 1 });
  });

  it('a failed run still updates usage.json', () => {
    scenario(1, { exit: 4, stream: ok(), bypass: '' });
    steps(1);
    expect(usageJson()).toMatchObject({ in: 100, runs: 1 });
  });

  it('a missing or bad argument exits with 2 and a message on stderr', () => {
    const base = [
      '--job-dir',
      jobDir,
      '--run',
      '1',
      '--worktree',
      worktree,
      '--script',
      stubScript,
      '--prompt',
      path.join(dir, 'prompt.txt'),
      '--allow',
      path.join(dir, 'allow.json'),
      '--touch',
      TOUCH,
      '--epic',
      'runner-protocol',
      '--timeout',
      '20m',
    ];
    const without = (flag: string): string[] => {
      const i = base.indexOf(flag);
      return [...base.slice(0, i), ...base.slice(i + 2)];
    };
    const cases: string[][] = [
      [],
      ...[
        '--job-dir',
        '--run',
        '--worktree',
        '--script',
        '--prompt',
        '--allow',
        '--touch',
        '--epic',
        '--timeout',
      ].map(without),
      [...base, '--other', 'x'],
      [...base, '--model'],
      [...base, '--quota', 'bogus=1'],
      [...base, '--quota', 'q5h'],
      [...base.slice(0, 2), '--run', '0', ...base.slice(4)],
      [...without('--script'), '--script', path.join(dir, 'no-such-script')],
      [...without('--timeout'), '--timeout', '20'],
      [...without('--epic'), '--epic', '../x'],
      [...without('--worktree'), '--worktree', path.join(dir, 'nope')],
    ];
    for (const args of cases) {
      const r = invoke(args);
      expect(r.code, args.join(' ')).toBe(2);
      expect(r.err, args.join(' ')).not.toBe('');
    }
  });
  it('an audit security failure on a run that also exited non-zero is the audit step, never the run step', () => {
    const forbidden = ok();
    forbidden.splice(1, 0, step2('git push origin HEAD'));
    for (const [n, s] of [
      [1, { exit: 4, stream: forbidden, bypass: '' }],
      [2, { exit: 4, stream: ok(), bypass: 'denied one\n' }],
      [3, { killSelf: true, stream: ok(), bypass: 'denied one\n' }],
    ] as Array<[number, Scenario]>) {
      scenario(n, s);
      const r = steps(n);
      expect(r.code, String(n)).toBe(1);
      expect(r.json, String(n)).toMatchObject({ step: 'audit', result: 'failed' });
      expect(String(r.json.reason), String(n)).toMatch(/forbidden command|bypass/);
      expect(String(r.json.reason), String(n)).toMatch(/exited 4|SIGKILL/);
    }
    expect(gatesRun()).toEqual([]);
  });

  it('an error while auditing the folder is a failed audit step with the JSON line and usage.json', () => {
    scenario(1, { stream: ok(), bypassDir: true });
    const r = steps(1);
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ run: 1, step: 'audit', result: 'failed' });
    expect(String(r.json.reason)).toContain('EISDIR');
    expect(usageJson()).toMatchObject({ runs: 1 });
    expect(gatesRun()).toEqual([]);
  });

  it('a gate that rewrites a tracked path outside the scope is the scope step, after the gates', () => {
    scenario(1, { stream: ok(), bypass: '' });
    const r = steps(1, [], { GATE_WRITE: 'build' });
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ step: 'scope', result: 'failed' });
    expect(String(r.json.tail)).toContain('notes/b.txt');
    expect(readFileSync(path.join(worktree, 'notes/b.txt'), 'utf8')).toBe('b\n');
    expect(gatesRun()).toEqual(['lint', 'typecheck', 'test', 'build']);
  });

  it('a quota bucket that is not a fraction from 0 to 1 with a leading digit is left out', () => {
    const file = path.join(dir, 'quota.txt');
    writeFileSync(
      file,
      'before\n  a 0.9\n  b .85\n  c 85\n  d 1\n  e 1.5\nafter\n  a 0.8\n  b 0.5\n  c 0\n',
    );
    expect(readQuota(file)).toEqual({
      before: { a: '0.9', d: '1' },
      after: { a: '0.8', b: '0.5', c: '0' },
    });
    scenario(1, {
      stream: ok(),
      bypass: '',
      quota: 'before\n  id5 .9\nafter\n  id5 0.8\n',
    });
    const r = steps(1, ['--quota', 'q5h=id5']);
    expect(r.code).toBe(0);
    expect(usageJson()).not.toHaveProperty('q5h');
  });

  it('a timeout kills the whole process group of the private script, not only the script', async () => {
    const pidFile = path.join(dir, 'grandchild.pid');
    const script = path.join(dir, 'spawner.mjs');
    writeFileSync(
      script,
      `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const c = spawn('node', ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
setInterval(() => {}, 1000);
`,
    );
    const log = path.join(dir, 'group.log');
    const started = Date.now();
    const r = await runGroup('node', [script], { timeoutMs: 1500 }, log);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(r.error?.code).toBe('ETIMEDOUT');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    // a zombie waiting for its reaper counts as gone (Linux /proc; elsewhere the check is skipped)
    const alive = (): boolean => {
      try {
        return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
      } catch {
        return false;
      }
    };
    for (let i = 0; i < 50 && alive(); i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    expect(alive()).toBe(false);
  });
});
