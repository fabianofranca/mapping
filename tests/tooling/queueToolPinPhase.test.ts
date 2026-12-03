// #3745: a row with `toolPin` sends its `phase` and `fix` jobs to step 2c of the
// `implementar-fila` skill on every path that creates a phase-like session.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SKILL = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
const start = SKILL.indexOf('\n## 3. Per stage\n');
const perStage = SKILL.slice(start, SKILL.indexOf('\n## ', start + 1));

/** The text between two markers of "3. Per stage". */
function between(from: string, to: string): string {
  const a = perStage.indexOf(from);
  const b = perStage.indexOf(to, a);
  if (a === -1 || b === -1) throw new Error(`marker not found: ${from} / ${to}`);
  return perStage.slice(a, b);
}

describe('#3745: a pinned row sends its phase and fix jobs to step 2c', () => {
  const phases = between('2. **Phases**', '**Phases that start now**');

  it('step 2 redirects a row with toolPin, early starts included, before any phase session', () => {
    expect(phases).toMatch(/row with `toolPin`/);
    expect(phases).toContain('step 2c');
    expect(phases).toContain('canary D');
    expect(phases).toContain('`brief`');
    expect(phases).toContain('`cedo`');
    expect(phases).toMatch(/instead of the `spawn-session` of this step/);
  });

  it('a pin the tool does not route keeps the job on Claude', () => {
    expect(phases).toContain('`routing.job_kinds`');
    expect(phases).toMatch(/stays? (on|with) Claude/);
  });

  it.each([
    [
      'the "phases to start" list',
      '**Phases that start now**',
      'The message is **short**',
    ],
    [
      'the early start paragraph',
      '**Early start in the same cycle**',
      '**Hook sync before',
    ],
    ['the fix of step 4', '4. **Fix** (rule 2)', '**A finding that depends'],
  ])('%s sends a pinned row to step 2c', (_name, from, to) => {
    const text = between(from, to);
    expect(text).toContain('`toolPin`');
    expect(text).toContain('step 2c');
  });
});
