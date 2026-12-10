// Fast track #4324: the tester canary workflow runs only by hand, keeps the API key and the inputs out
// of `run:` bodies and always reports the run.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const yml = readFileSync('.github/workflows/tester-api.yml', 'utf8');

describe('tester-api.yml', () => {
  it('runs only on workflow_dispatch', () => {
    expect(yml).toMatch(/^on:\n {2}workflow_dispatch:/m);
    expect(yml).not.toMatch(/^ {2}(push|pull_request\w*|schedule|workflow_run):/m);
  });

  it('keeps inputs and the key out of run bodies', () => {
    expect(yml).not.toMatch(/^\s+run: [^|>\n].*\$\{\{ *(inputs|secrets)\./m);
    const blocks = yml.split(/^\s+run: [|>]\n/m).slice(1);
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks)
      expect(b.split(/^\s{0,8}(?:- |\w)/m)[0]).not.toMatch(/\$\{\{/);
    expect(yml).toMatch(/ANTHROPIC_API_KEY: \$\{\{ secrets\.ANTHROPIC_API_KEY \}\}/);
  });

  it('uses Haiku, a budget cap and uploads the result and comments even on failure', () => {
    expect(yml).toContain('--model claude-haiku-5-5 --max-budget-usd');
    expect(yml.match(/if: always\(\)/g)).toHaveLength(2);
  });

  it('comments is_error and the first 300 characters of the result or error output (#4346)', () => {
    expect(yml).toContain('is_error');
    expect(yml).toContain('head -c 300');
    expect(yml).toContain('stderr.txt');
  });
});

describe('tester-api.yml hang guard (#4497)', () => {
  const flow = readFileSync('docs/FLOW.md', 'utf8');

  it('bounds the CLI call below the job timeout and caps the turns', () => {
    const job = Number(/timeout-minutes: (\d+)/.exec(yml)?.[1]);
    const cli = Number(/timeout --kill-after=\d+s (\d+)m claude -p/.exec(yml)?.[1]);
    expect(cli).toBeGreaterThan(0);
    expect(cli).toBeLessThan(job);
    expect(yml).toMatch(/--max-turns \d+/);
  });

  it('records the exit code and keeps the failing exit status', () => {
    expect(yml).toContain('exit-code.txt');
    expect(yml).toMatch(/\|\| STATUS=\$\?/);
    expect(yml).toMatch(/exit "\$STATUS"/);
  });

  it('tells the tester not to leave background subagents running', () => {
    expect(yml).toMatch(/Do not leave subagents running in the background/);
  });

  it('comments the exit code and the last stderr lines when there is no result', () => {
    expect(yml).toContain('tail -n 20 stderr.txt');
    expect(yml).toContain('case "$CODE" in 124 | 137 | 143)');
    expect(yml).toContain('"$CODE" != 0');
    expect(yml).not.toMatch(/cat stderr\.txt[^|\n]*\| head -c 300/);
    expect(flow).toContain('the last 20 lines of the error output');
    expect(flow).not.toContain(
      'the first 300 characters of the result text or of the error output',
    );
  });
});

describe('queue switch testador=actions (#4346)', () => {
  const flow = readFileSync('docs/FLOW.md', 'utf8');
  const skill = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');

  it('turns itself off on credit exhaustion and only the owner turns it on again', () => {
    expect(flow).toContain('**Credit exhausted**');
    expect(flow).toContain('**never turns it on again**');
    expect(flow).toContain('`error_max_budget_usd`');
    expect(skill).toContain(
      'turns it off by itself when a run fails for lack of API credit',
    );
  });

  it('dispatches with medium effort and the US$ 15 cap, never low', () => {
    expect(flow).toContain("-f 'inputs[effort]=medium' -f 'inputs[budget_usd]=15'");
    expect(flow).not.toContain('budget_usd]=10');
    expect(flow).not.toContain('caps at US$ 10');
    expect(flow).toContain('never `low`');
  });
});

// Bug #4904: the Auto mode only passes the dispatch when the Bash call starts with the allowed prefix.
describe('tester dispatch form (#4904)', () => {
  const flow = readFileSync('docs/FLOW.md', 'utf8');
  const skill = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
  const allow = (
    JSON.parse(readFileSync('.claude/settings.json', 'utf8')) as {
      permissions: { allow: string[] };
    }
  ).permissions.allow.filter((r) => r.includes('tester-api.yml/dispatches'));
  const prefix = /^Bash\((.*):\*\)$/.exec(allow[0] ?? '')?.[1] ?? '';

  it('writes the dispatch prefix of the doc exactly as the permission rule allows it', () => {
    expect(allow).toHaveLength(1);
    expect(prefix).toMatch(/^gh api -X POST .*tester-api\.yml\/dispatches$/);
    expect(flow).toContain(`${prefix} -f ref=main`);
  });

  it('tells the coordinator the form the Auto mode lets through', () => {
    expect(flow).toContain('with the Write tool (not a shell heredoc)');
    expect(flow).toContain('alone in one Bash call');
    expect(flow).toContain('no shell variable, `cd`, `;`, `&&`, `|`, heredoc or `echo`');
    expect(flow).toContain('never through a subagent');
    expect(flow).toContain('Only when that form is denied, ask the owner');
  });

  it('points the queue skill to the same form', () => {
    expect(skill).toContain(prefix);
    expect(skill).toContain('never through a subagent');
  });
});
