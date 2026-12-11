// Fast track #5075 (cheap part of the harness audit #4633): the benches record token usage and pin the model
// ids, the tester prompt states its run limits, and the delegation rule no longer makes size a reason to delegate.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');
const benches = [
  'scripts/testing/screen-bench/bench.mjs',
  'scripts/testing/discovery-bench/bench.mjs',
];

describe.each(benches)('%s', (file) => {
  const src = read(file);

  it('pins the model ids in the claude templates, never an alias', () => {
    const templates = src.match(/claude -p --model \S+/g) ?? [];
    expect(templates).toHaveLength(2);
    expect(templates).toContain('claude -p --model claude-sonnet-5-5');
    expect(templates).toContain('claude -p --model claude-opus-5-5');
  });

  it('records usage (or null) next to costUsd in the run.json', () => {
    expect(src).toContain(
      "usage: reply?.usage && typeof reply.usage === 'object' ? reply.usage : null,",
    );
  });
});

describe('tester-api.yml prompt', () => {
  it('states the budget, the turns and the minutes the run is stopped at', () => {
    expect(read('.github/workflows/tester-api.yml')).toContain(
      'This run is stopped, with no warning, at US\\$$BUDGET of spend, 500 turns or 80 minutes, whichever comes first.',
    );
  });
});

describe('docs/PROCESS.md "Model use"', () => {
  const process = read('docs/PROCESS.md');

  it('has no "size is not an exception" rule', () => {
    expect(process).not.toContain('size is not an exception');
  });

  it('delegates sizeable or independent work and keeps a handful of tool calls with the coordinator', () => {
    expect(process).toContain(
      'a subagent pays off for sizeable or independent work, where its lower price outweighs the briefing and the report the coordinator rereads',
    );
    expect(process).toContain(
      'work the coordinator can finish in a handful of tool calls',
    );
  });
});
