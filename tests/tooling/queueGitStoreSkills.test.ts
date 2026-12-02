// Phase QS4 (stage #3402, sub-issue #3410, decision 10): verifies that
// `implementar-fila`, `supervisionar-fila`, `via-rapida`, and `docs/FLOW.md`
// document the private Git queue store (`fabianofranca/mapping-queue`) as
// primary while preserving legacy `painel=<url>` Artifact fallback.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

function section(md: string, heading: string): string {
  const marker = `\n## ${heading}\n`;
  const idx = md.indexOf(marker);
  if (idx === -1) return '';
  const start = idx + marker.length;
  const next = md.indexOf('\n## ', start);
  return next === -1 ? md.slice(start) : md.slice(start, next);
}

describe('QS4 (#3410): Git queue store skill and flow contracts', () => {
  it('implementar-fila/SKILL.md documents store=, Git-store lifecycle commands, and legacy painel= fallback', () => {
    const md = read('.claude/skills/implementar-fila/SKILL.md');
    const args = section(md, 'Arguments');
    const panel = section(md, 'Panel');
    const sw = section(md, 'Session switch');

    expect(args).toContain('store=');
    expect(args).toContain('fabianofranca/mapping-queue');
    expect(args).toMatch(/painel=<url>.*legacy|legacy.*painel=<url>/i);

    expect(panel).toContain('painel.py pull');
    expect(panel).toContain('painel.py render-md');
    expect(panel).toContain('painel.py push');
    expect(panel).toContain('painel.py migrate-store');
    expect(panel).toContain('fabianofranca/mapping-queue');
    expect(panel).toMatch(/legacy/i);

    expect(sw).toContain('painel.py pull');
    expect(sw).toContain('painel.py upgrade');
    expect(sw).toMatch(/painel=<url>/);
  });

  it('supervisionar-fila/SKILL.md and docs/FLOW.md document mapping-queue/state, handoffs/supervisor.md, and main painel.py', () => {
    const sup = read('.claude/skills/supervisionar-fila/SKILL.md');
    const flow = read('docs/FLOW.md');

    const reading = section(sup, 'Reading the sources');
    const requests = section(sup, 'Requests to the coordinator');
    const sw = section(sup, 'Session switch');
    const handoff = section(sup, 'Handoff');
    const flowSup = section(flow, 'Queue supervision');

    expect(reading).toContain('fabianofranca/mapping-queue');
    expect(reading).toContain('painel.py pull');
    expect(reading).toContain(
      'git show origin/main:.claude/skills/implementar-fila/painel/painel.py',
    );

    expect(requests).toContain('painel.py pull');
    expect(requests).toMatch(/<store>\/state|mapping-queue/);

    expect(sw).toContain('handoffs/supervisor.md');
    expect(sw).toContain('painel.py pull');

    expect(handoff).toContain('handoffs/supervisor.md');
    expect(handoff).toContain('## Decisions');
    expect(handoff).toContain('## Issues');
    expect(handoff).toContain('## Schedules');
    expect(handoff).toContain('## Lessons');
    expect(handoff).toContain('painel.py push');

    expect(flowSup).toContain('fabianofranca/mapping-queue');
    expect(flowSup).toContain('handoffs/supervisor.md');
  });

  it('via-rapida/SKILL.md documents pulling mapping-queue and passing <store>/state to painel.py conflito', () => {
    const md = read('.claude/skills/via-rapida/SKILL.md');
    const conflict = section(md, 'Conflict with the queue');

    expect(conflict).toContain('fabianofranca/mapping-queue');
    expect(conflict).toContain('painel.py pull');
    expect(conflict).toContain('<store>/state');
    expect(conflict).toContain('painel.py conflito');
    expect(conflict).toMatch(/legacy/i);
  });
});

// Fast track #3484: the owner authorizes the coordinator to publish the store's state straight to
// its default branch with `painel.py push` (normal push, never forced, no pull request per write).
describe('#3484: direct push of the queue state to the store', () => {
  it('implementar-fila "Panel" states the owner authorization and its limits', () => {
    const panel = section(read('.claude/skills/implementar-fila/SKILL.md'), 'Panel');
    expect(panel).toMatch(
      /owner authorizes `painel\.py push` straight to the store's `main`/,
    );
    expect(panel).toMatch(/never forced/);
    expect(panel).toMatch(/no pull request/);
    expect(panel).toMatch(/session-branch rule/);
    expect(panel).toMatch(/`config\/` only on an owner decision/);
  });

  it('supervisionar-fila "Handoff" carries the same authorization for its handoff push', () => {
    const handoff = section(
      read('.claude/skills/supervisionar-fila/SKILL.md'),
      'Handoff',
    );
    expect(handoff).toMatch(/owner authorizes this push straight to the store's `main`/);
    expect(handoff).toMatch(/never forced/);
    expect(handoff).toMatch(/no pull request/);
  });
});
