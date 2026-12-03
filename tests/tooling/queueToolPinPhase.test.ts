// #3745: a row with `toolPin` must send its `phase` and `fix` jobs to step 2c
// ("Runner jobs") of the `implementar-fila` skill on every path that creates a
// phase-like session: the phases of step 2, the early start and the fix of
// step 4. Checks that the skill states it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SKILL = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');

/** The text of a `## <heading>` section, up to the next `## `. */
function section(md: string, heading: string): string {
  const marker = `\n## ${heading}\n`;
  const idx = md.indexOf(marker);
  if (idx === -1) return '';
  const start = idx + marker.length;
  const next = md.indexOf('\n## ', start);
  return next === -1 ? md.slice(start) : md.slice(start, next);
}

/** A slice of the "3. Per stage" section between two markers. */
function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  if (start === -1) return '';
  const end = text.indexOf(to, start);
  return end === -1 ? text.slice(start) : text.slice(start, end);
}

describe('#3745: a pinned row sends its phase and fix jobs to step 2c', () => {
  const perStage = section(SKILL, '3. Per stage');

  it('step 2 redirects a row with toolPin to step 2c before creating any phase session', () => {
    const phases = between(perStage, '2. **Phases**', '**Phases that start now**');
    expect(phases).toMatch(/row with `toolPin`/);
    expect(phases).toContain('step 2c');
    expect(phases).toContain('canary D');
    expect(phases).toContain('`brief`');
    expect(phases).toMatch(/instead of the `spawn-session` (below|of this step)/);
  });

  it('the redirect covers the phases of a stage that started early', () => {
    const phases = between(perStage, '2. **Phases**', '**Phases that start now**');
    expect(phases).toContain('`cedo`');
    expect(phases).toMatch(/early start/i);
  });

  it('the redirect is checked per phase in the "phases to start" list', () => {
    const start = between(
      perStage,
      '**Phases that start now**',
      'The message is **short**',
    );
    expect(start).toMatch(/`toolPin`/);
    expect(start).toContain('step 2c');
  });

  it('the early start paragraph says a pinned row starts through step 2c too', () => {
    const early = between(
      perStage,
      '**Early start in the same cycle**',
      '**Hook sync before each session**',
    );
    expect(early).toContain('`toolPin`');
    expect(early).toContain('step 2c');
  });

  it('the fix of step 4 is a runner job when the row is pinned', () => {
    const fix = between(
      perStage,
      '4. **Fix** (rule 2)',
      '**A finding that depends on code',
    );
    expect(fix).toContain('`toolPin`');
    expect(fix).toContain('step 2c');
    expect(fix).toContain('`fix`');
  });

  it('a pin the tool does not route keeps the job on Claude', () => {
    const phases = between(perStage, '2. **Phases**', '**Phases that start now**');
    expect(phases).toContain('`routing.job_kinds`');
    expect(phases).toMatch(/stays? (on|with) Claude/);
  });
});
