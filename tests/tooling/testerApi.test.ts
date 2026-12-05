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
});
