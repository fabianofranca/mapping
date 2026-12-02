// @vitest-environment node
// Bug #3579: a runner's notice reaches the live coordinator through every switch. Same pointer rule as
// the phase session (#2704): read the title of the id it holds, follow `replaced by <id>`, up to 8 hops.
// Text-only test.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { between, section } from '../support/textSlice';

const skill = readFileSync('.agents/skills/queue-runner/SKILL.md', 'utf8');
const protocol = readFileSync('docs/WORKER-PROTOCOL.md', 'utf8');

const mapping = section(skill, '### Harness mapping');
const notices = section(skill, '## The milestone notices');
const started = between(skill, '### 3. Started', '### 4. ');
const prAndCi = between(skill, '### 9. ', '### 11. ');
const outcome = between(
  skill,
  '### 12. Outcome notice and cleanup',
  '## The milestone notices',
);
const protocolNotices = between(protocol, 'The runner sends one-line notices', '\n\n');

describe('bug #3579 — the runner follows the coordinator pointer before every notice', () => {
  it('the Harness mapping gains read-session, over get_session', () => {
    expect(mapping).toMatch(/\| `read-session`\s+\| `get_session`/);
  });

  it('the milestone notices make the runner read the title and follow the pointer, with a hop limit', () => {
    expect(notices).toContain('`read-session`');
    expect(notices).toContain('title');
    expect(notices).toContain('replaced by <id>');
    expect(notices).toMatch(/up to 8 hops/);
    expect(notices).toMatch(/before (every|each) notice/);
    expect(notices).toContain('`Coordinator: <id>`');
  });

  it('an archived or missing target goes through the "Aviso não entregue:" path', () => {
    expect(notices).toContain('Aviso não entregue:');
  });

  it('the same reading gives the status, and the archived or failed reading takes the undelivered path', () => {
    expect(mapping).toMatch(/`get_session` \(the `title` and the status/);
    expect(notices).toMatch(/archived/);
    expect(notices).toMatch(/reading itself failing/);
  });

  it('every notice step (started, pr, ci green, outcome) sends through that rule', () => {
    expect(started).toContain('The milestone notices');
    expect(outcome).toContain('The milestone notices');
    expect(prAndCi.match(/to the target of "The milestone notices"/g)).toHaveLength(2);
  });

  it('the worker protocol says the same where it describes the runner notices', () => {
    expect(protocolNotices).toContain('replaced by <id>');
    expect(protocolNotices).toMatch(/up to 8 hops/);
    expect(protocolNotices).toMatch(/before (every|each) notice/);
    expect(protocolNotices).toMatch(/archived/);
  });
});
