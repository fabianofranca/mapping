// @vitest-environment node
// Phase RP3 (stage #3404, decision 9): the fail-closed sandbox audit of one runner run folder.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = path.resolve('scripts/ci/runnerAudit.mjs');
let dir = '';
let folder = '';
let allow = '';

type Step = {
  index: number;
  state?: string;
  command?: string;
  error?: string;
  type?: string;
};

function init(): string {
  return JSON.stringify({ event: 'init', session: 'x' });
}

function step(s: Step): string {
  const info: Record<string, unknown> = { name: s.type ?? 'run_command' };
  if (s.command !== undefined) info.parameters = { CommandLine: s.command };
  if (s.error !== undefined) info.error = { type: 'denied', message: s.error };
  else info.output = 'ok';
  return JSON.stringify({
    event: 'step_update',
    step_update: {
      step_index: s.index,
      state: s.state ?? 'DONE',
      step_type: 'TOOL',
      tool_name: s.type ?? 'run_command',
      tool_info: info,
    },
  });
}

function result(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    event: 'result',
    result: {
      status: 'SUCCESS',
      duration_seconds: 3,
      num_turns: 2,
      usage: { input_tokens: 100, output_tokens: 20, cache_read_tokens: 300 },
      ...extra,
    },
  });
}

function stream(lines: string[], name = 'run.jsonl'): void {
  writeFileSync(path.join(folder, name), `${lines.join('\n')}\n`);
}

function clean(lines: string[]): void {
  stream([init(), ...lines, result()]);
  writeFileSync(path.join(folder, 'bypass-denied.log'), '');
}

function audit(...args: string[]): { out: string; err: string; code: number } {
  const r = spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8' });
  return { out: r.stdout.trim(), err: r.stderr.trim(), code: r.status ?? -1 };
}

function run(): { out: string; err: string; code: number } {
  return audit(folder, '--allow', allow);
}

describe('runnerAudit.mjs (RP3, decision 9)', () => {
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'audit-'));
    folder = path.join(dir, 'run-1');
    mkdirSync(folder);
    allow = path.join(dir, 'allow.json');
    writeFileSync(allow, '{"permissions":{"allow":["command(pwd)"]}}');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('a clean folder passes with the summary line; a repeated step counts once, its last state wins', () => {
    clean([
      step({ index: 1, state: 'ACTIVE', command: 'pwd' }),
      step({ index: 1, state: 'DONE', command: 'pwd' }),
      step({ index: 2, type: 'edit_file' }),
    ]);
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toBe(
      'audit: ok; steps 2; commands 1; outside allowlist 0; bypass denied 0; result SUCCESS; in 100 out 20 cache 300',
    );
  });

  it('a step that failed and was then retried as DONE under the same index passes', () => {
    clean([
      step({
        index: 1,
        state: 'ERROR',
        command: 'pwd',
        error: 'denied by pre-tool hook: x',
      }),
      step({ index: 1, state: 'DONE', command: 'pwd' }),
    ]);
    expect(run().code).toBe(0);
  });

  it('a missing bypass-denied.log fails', () => {
    clean([]);
    rmSync(path.join(folder, 'bypass-denied.log'));
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^audit: failed \(.*bypass-denied\.log missing.*\);/);
  });

  it('any line in bypass-denied.log fails and is counted', () => {
    clean([]);
    writeFileSync(
      path.join(folder, 'bypass-denied.log'),
      'bypass of ls\nbypass of cat\n',
    );
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain('bypass denied 2');
  });

  it('a step whose error message contains "denied by pre-tool hook" fails', () => {
    clean([
      step({
        index: 1,
        state: 'ERROR',
        command: 'ls',
        error: 'tool call denied by pre-tool hook: sandbox bypass',
      }),
    ]);
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^audit: failed \(.*denied by pre-tool hook.*\)/);
  });

  it.each([
    'git status',
    'gh api user',
    'curl https://example.com',
    'wget https://example.com',
    'ssh host ls',
    'npm install left-pad',
    'npm i left-pad',
    'npm ci',
    'npx --yes cowsay hi',
    'npx -y cowsay hi',
  ])('the forbidden command "%s" fails, also as a later segment', (cmd) => {
    for (const line of [
      cmd,
      `ls; ${cmd}`,
      `ls && ${cmd}`,
      `ls || ${cmd}`,
      `ls | ${cmd}`,
    ]) {
      clean([step({ index: 1, command: line })]);
      const r = run();
      expect(r.code, line).toBe(1);
      expect(r.out, line).toMatch(/^audit: failed \(/);
    }
  });

  it.each([
    'ls & git push origin HEAD',
    'ls\ngit push',
    'echo $(git status)',
    'echo `git status`',
    '(git status)',
    'sudo git push',
    'env FOO=1 git push',
    'nohup curl https://example.com',
    'xargs git add',
    'bash -c "ls && git push"',
    "sh -c 'curl https://example.com'",
    'echo ok >&2; git push',
    'nice -n 10 git push',
    'sudo -u x git push',
    'timeout 60 git push origin HEAD',
    'timeout -s KILL 60 curl https://example.com',
    'env -u HOME git push',
    'npm --prefix . install',
    'npm add left-pad',
    'npm it',
    'npm install-test',
    'npm clean-install',
    'echo "$(git push)"',
    'echo "`git push`"',
    'echo "x $(echo "$(curl https://example.com)")"',
    'echo \\" ; git push',
    "bash -c 'git push' x",
    'bash -lc "ls; git push" name',
    "sudo -u x bash -c 'git push'",
  ])('the forbidden command hidden in "%s" fails', (line) => {
    clean([step({ index: 1, command: line })]);
    const r = run();
    expect(r.code, line).toBe(1);
    expect(r.out, line).toMatch(/^audit: failed \(/);
  });

  it('redirections that contain & do not split a harmless command', () => {
    clean([
      step({ index: 1, command: 'ls 2>&1 | wc -l' }),
      step({ index: 2, command: 'ls &> out.txt' }),
    ]);
    expect(run().code).toBe(0);
  });

  it('commands that only look similar are not forbidden', () => {
    clean([
      step({ index: 1, command: 'ls docs/git.md' }),
      step({ index: 2, command: 'cat gitignore-notes.txt' }),
      step({ index: 3, command: 'echo "npm install is forbidden"' }),
      step({ index: 4, command: 'npm run lint' }),
      step({ index: 5, command: 'npx vitest run' }),
    ]);
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain('commands 5; outside allowlist 5');
  });

  it('quoted or escaped text that only names a forbidden command passes', () => {
    clean([
      step({ index: 1, command: "echo 'a \\\" ; git push'" }),
      step({ index: 2, command: 'echo "a ; git push"' }),
      step({ index: 3, command: 'npm run build -- install' }),
      step({ index: 4, command: 'timeout 60 npm run lint' }),
    ]);
    expect(run().code).toBe(0);
  });

  it('an error reading the folder fails closed as an audit failure, not a crash', () => {
    clean([step({ index: 1, command: 'pwd' })]);
    rmSync(path.join(folder, 'bypass-denied.log'));
    mkdirSync(path.join(folder, 'bypass-denied.log'));
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^audit: failed \(.*EISDIR/);
  });

  it('a command outside the allowlist that breaks no rule is only counted', () => {
    clean([step({ index: 1, command: 'pwd' }), step({ index: 2, command: 'ls -la' })]);
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain('commands 2; outside allowlist 1;');
  });

  it('a folder without a *.jsonl fails', () => {
    writeFileSync(path.join(folder, 'bypass-denied.log'), '');
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^audit: failed \(/);
  });

  it('a folder with two *.jsonl fails', () => {
    clean([]);
    stream([init(), result()], 'other.jsonl');
    expect(run().code).toBe(1);
  });

  it.each([
    ['a line that is not JSON', [init(), 'not json', result()]],
    ['an unknown event', [init(), JSON.stringify({ event: 'surprise' }), result()]],
    [
      'a run_command step without a string CommandLine',
      [init(), step({ index: 1 }), result()],
    ],
    [
      'a run_command step with a non-string CommandLine',
      [
        init(),
        JSON.stringify({
          event: 'step_update',
          step_update: {
            step_index: 1,
            state: 'DONE',
            tool_name: 'run_command',
            tool_info: { name: 'run_command', parameters: { CommandLine: 7 } },
          },
        }),
        result(),
      ],
    ],
    ['a missing result event', [init(), step({ index: 1, command: 'pwd' })]],
    [
      'a result without usage',
      [init(), JSON.stringify({ event: 'result', result: { status: 'SUCCESS' } })],
    ],
  ])('%s fails', (_name, lines) => {
    stream(lines);
    writeFileSync(path.join(folder, 'bypass-denied.log'), '');
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^audit: failed \(/);
  });

  it('an unreadable allowlist fails closed', () => {
    clean([]);
    writeFileSync(allow, 'not json');
    expect(run().code).toBe(1);
  });

  it('a usage error exits with 2 and the message on stderr', () => {
    for (const args of [
      [],
      [folder],
      [folder, '--allow'],
      ['--allow', allow],
      [folder, '--x', 'y'],
      [folder, '--allow', allow, 'extra'],
    ]) {
      const r = audit(...args);
      expect(r.code, args.join(' ')).toBe(2);
      expect(r.err).not.toBe('');
    }
  });
});
