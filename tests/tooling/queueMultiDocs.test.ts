// @vitest-environment node
// Phase MQ5 (stage #4476, sub-issue #4548, decisions 1 to 3, 6 to 9, 25 and 27 to 33):
// multi-queue documentation in docs/PROCESS.md, docs/FLOW.md, supervisionar-fila and via-rapida.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section } from '../support/textSlice';

const read = (p: string): string => readFileSync(p, 'utf8');
const PROCESS = read('docs/PROCESS.md');
const FLOW = read('docs/FLOW.md');
const SUPERVISOR = read('.agents/skills/supervisionar-fila/SKILL.md');
const FAST = read('.agents/skills/via-rapida/SKILL.md');

describe('MQ5 (#4548): multi-queue rules in docs/PROCESS.md', () => {
  it('Workflow states that the queue owner approves merges into main and stages enter a queue only by their owner command', () => {
    const workflow = section(PROCESS, '## Workflow');
    expect(workflow).toContain('queue owner');
    expect(workflow).toMatch(/queue owner[^\n]*chat/);
    expect(workflow).toMatch(/enters a queue only by its owner's command/i);
  });

  it('docs/PROCESS.md stays at or under 26,000 bytes (decision 30)', () => {
    expect(Buffer.byteLength(PROCESS, 'utf8')).toBeLessThanOrEqual(26000);
  });
});

describe('MQ5 (#4548): multi-queue rules in docs/FLOW.md', () => {
  it('For the owner, in the three chats keeps the anchored opening and documents explicit entry, free/drop, queue owner, key selection, non-password key and access', () => {
    const s = section(FLOW, '## For the owner, in the three chats');
    const line = s
      .split('\n')
      .find((l) => l.startsWith('To implement all the `ready` ones in sequence'));
    expect(line).toBeDefined();
    for (const term of [
      '`take #<n>`',
      'several numbers per command',
      '`#a #b`',
      'starts empty',
      '`free`',
      '`drop #<n>`',
      'not yet started',
      'approves their own merges',
      '`fila=<key>`',
      '`MAPPING_QUEUE`',
      'only queue of the login',
      'several queues',
      'not a password',
      'painel.py queue-add',
      'fabianofranca/mapping-queue',
      'Claude GitHub App',
    ]) {
      expect(line, term).toContain(term);
    }
  });

  it('CI and preview documents the shared preview across queues and the shared concurrent-jobs limit (decision 29)', () => {
    const s = section(FLOW, '## CI and preview');
    expect(s).toMatch(/last PR with green CI of any queue/i);
    expect(s).toMatch(/concurrent-jobs limit is shared/i);
  });

  it('Queue supervision documents one supervisor per project, reading every queue, SUP-<n> only to default queue, and nightly CR over all queues (decision 28)', () => {
    const s = section(FLOW, '## Queue supervision');
    expect(s).toMatch(/one supervisor per project/i);
    expect(s).toContain('repository owner');
    expect(s).toContain('painel.py queues');
    expect(s).toContain('`show`');
    expect(s).toMatch(/`SUP-<n>`[^\n]*default queue/i);
    expect(s).toMatch(/another queue[^\n]*repository owner/i);
    expect(s).toMatch(/nightly per-epic review[^\n]*whichever queue merged it/i);
  });
});

describe('MQ5 (#4548): multi-queue rules in supervisionar-fila/SKILL.md', () => {
  it('Role and limits states one supervisor per project, SUP-<n> only to the default queue, reporting other queues to the repository owner, and nightly CR scope', () => {
    const s = section(SUPERVISOR, '## Role and limits');
    expect(s).toMatch(/one supervisor per project/i);
    expect(s).toContain('repository owner');
    expect(s).toContain('painel.py queues');
    expect(s).toMatch(/`SUP-<n>`[^\n]*default queue/i);
    expect(s).toMatch(/another queue[^\n]*repository owner/i);
    expect(s).toMatch(/nightly per-epic review[^\n]*whichever queue merged it/i);
  });

  it('Reading the sources reads every queue via painel.py queues and show on each folder', () => {
    const s = section(SUPERVISOR, '## Reading the sources');
    expect(s).toContain('painel.py queues');
    expect(s).toMatch(/`show`[^\n]*each/i);
  });

  it('Requests to the coordinator sends SUP-<n> only to the default queue coordinator and tells the repository owner about another queue', () => {
    const s = section(SUPERVISOR, '## Requests to the coordinator');
    expect(s).toMatch(/default queue's coordinator/i);
    expect(s).toMatch(/another queue[^\n]*repository owner/i);
  });
});

describe('MQ5 (#4548): multi-queue rules in via-rapida/SKILL.md', () => {
  it('Label and comment states via-rapida only marks eligibility, requires owner take #<n>, and removes the old auto-take sentence (decision 3)', () => {
    const s = section(FAST, '## Label and comment');
    expect(s).toMatch(/`via-rapida` label only marks the issue as eligible/i);
    expect(s).toContain('`take #<n>`');
    expect(s).not.toContain('`implementar-fila` takes every open `ready`');
  });

  it('Conflict with the queue compares against every queue and checks live rows of any queue plus live reservations (decision 25)', () => {
    const s = section(FAST, '## Conflict with the queue');
    expect(s).toMatch(
      /`conflito`[^\n]*--pasta[^\n]*every queue|compares against every queue/i,
    );
    expect(s).toMatch(/row of any queue/i);
    expect(s).toContain('painel.py reservations');
  });
});
