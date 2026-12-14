// @vitest-environment node
// Stage #4470, phase QL4: the queue skill ("Harness mapping", "Fallback checks", "Session switch", "Queue changes during the run",
// "End", "Panel") and the supervisor skill ("Diagnosing the queue") carry the usage-limit terms that `painel.py` prints. The terms
// come from a real run of the script (`quota`, `show`), never from a regex over its source.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { painelOk } from '../support/painel';

const NOW = '2026-12-06T15:04:00Z';
const LATER = '2026-12-06T17:00:00Z';
const TIMEOUT = 30_000;
const SKILL = readFileSync('.claude/skills/implementar-fila/SKILL.md', 'utf8');
const SUPERVISOR = readFileSync('.claude/skills/supervisionar-fila/SKILL.md', 'utf8');
const NO_WORD = 'n\u00e3o'; // spelled as an escape: the script's own `no` value, outside the Portuguese guard
const STARTED = 'em andamento';

// 1796573400 = 2026-12-06T16:10:00Z; 1796860800 = 2026-12-10T00:00:00Z.
const FIVE_HOUR_OVERAGE =
  '{"rateLimitType":"five_hour","status":"allowed","resetsAt":1796573400,"isUsingOverage":true}';
const SEVEN_DAY_WARNING =
  '{"rateLimitType":"seven_day","status":"allowed_warning","resetsAt":1796860800,"isUsingOverage":false}';

/** The text of a `## <title>` section (up to the next `## `). */
function section(doc: string, title: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === `## ${title}`);
  if (start < 0) throw new Error(`no section "${title}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** The text of a `### <title>` subsection (up to the next `## ` or `### `). */
function subsection(doc: string, title: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === `### ${title}`);
  if (start < 0) throw new Error(`no subsection "${title}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## ') || l.startsWith('### '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** A list item: the line that starts with `prefix` and its continuation lines (up to the next item, heading or blank line). */
function bullet(text: string, prefix: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(prefix));
  if (start < 0) throw new Error(`no bullet "${prefix}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l === '' || /^(- |#)/.test(l));
  return [lines[start]!, ...(end < 0 ? rest : rest.slice(0, end))].join('\n');
}

/** The table row of `### Harness mapping` whose first cell is `` `action` ``. */
function harnessRow(action: string): string {
  const row = subsection(SKILL, 'Harness mapping')
    .split('\n')
    .find((l) => l.startsWith(`| \`${action}\``));
  if (row === undefined) throw new Error(`no harness row "${action}"`);
  return row;
}

const lineOf = (text: string, prefix: string): string =>
  text.split('\n').find((l) => l.startsWith(prefix)) ?? '';

let root = '';
let dir = '';
const run = (now: string, ...args: string[]): string => painelOk(['--now', now, ...args]);

// What `painel.py` prints around a usage limit.
const seen = {
  schedule: '',
  notify: '',
  creditsNotify: '',
  quotaLine: '',
  wakeupLine: '',
  sessions: '',
  hold: '',
  pausesUntil: '',
  pausesResume: '',
  wakeupNone: '',
  creditsOut: '',
};

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'quota-text-'));
  dir = path.join(root, 'state');
  mkdirSync(path.join(root, 'config'));
  writeFileSync(
    path.join(root, 'config', 'queue.json'),
    '{"max_sessions":1,"quota_stage_hold":true}',
  );
  run(NOW, 'init', dir);
  run(NOW, 'start', dir, '--paralelo', '2');
  run(
    NOW,
    'row',
    dir,
    '#7',
    'title=Stage #7',
    `plan=dep=nenhuma | nivel=impact: low | mcp=${NO_WORD} | schema=${NO_WORD} | formato=${NO_WORD} | toca=src/a.ts | fases=P1:#1:high`,
    `status=${STARTED}`,
    'stage=Fases',
    `started=${NOW}`,
    'child=alpha',
    'childAt=2026-12-06T14:00:00Z',
  );
  const warning = run(NOW, 'quota', dir, SEVEN_DAY_WARNING);
  seen.schedule = lineOf(warning, 'quota wake-up:');
  seen.notify = lineOf(warning, 'notify owner:');
  const overage = run(NOW, 'quota', dir, FIVE_HOUR_OVERAGE);
  seen.creditsNotify = lineOf(overage, 'notify owner:');
  run(NOW, 'quota', dir, '--wakeup', 'trig_1', '--at', '2026-12-06T16:12:00Z');
  run(NOW, 'row', dir, '#7', 'wait=quota: until 2026-12-06T16:10:00Z', 'waitChild=alpha');
  const shown = run(NOW, 'show', dir);
  seen.quotaLine = lineOf(shown, 'quota:');
  seen.wakeupLine = lineOf(shown, 'quota wake-up:');
  seen.sessions = lineOf(shown, 'sessions:');
  seen.hold = lineOf(shown, 'quota hold:');
  seen.pausesUntil = lineOf(shown, 'quota pauses:');
  seen.pausesResume = lineOf(run(LATER, 'show', dir), 'quota pauses:');
  run(NOW, 'quota', dir, '--credits-ok');
  run(NOW, 'quota', dir, '--wakeup', 'none');
  const after = run(NOW, 'show', dir);
  seen.wakeupNone = lineOf(after, 'quota wake-up:');
  seen.creditsOut = lineOf(after, 'quota hold:');
}, TIMEOUT);

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('usage-limit text (QL4, #4470): the terms come from the real output of painel.py', () => {
  it('the script prints what the fixture needs (the terms below are not vacuous)', () => {
    expect(seen.schedule).toMatch(/^quota wake-up: schedule at \S+ \(in \d+ min\)$/);
    expect(seen.notify).toMatch(/^notify owner: quota hold/);
    expect(seen.creditsNotify).toContain('use credits');
    expect(seen.quotaLine).toMatch(/^quota: five_hour allowed until 13:10 \(GMT-3\); /);
    expect(seen.wakeupLine).toBe('quota wake-up: trig_1 at 13:12 (GMT-3)');
    expect(seen.sessions).toBe('sessions: 1 of 1');
    expect(seen.hold).toMatch(/^quota hold: no new stage until /);
    expect(seen.pausesUntil).toBe('quota pauses: #7 alpha (until 13:10 GMT-3)');
    expect(seen.pausesResume).toBe('quota pauses: #7 alpha (resume now)');
    expect(seen.wakeupNone).toBe('quota wake-up: none');
    expect(seen.creditsOut).not.toContain('usage credits are off');
  });

  it('"Harness mapping": `read-session` carries `rate_limit_info` and `schedule-wakeup` the quota reset wake-up', () => {
    expect(harnessRow('read-session')).toContain('rate_limit_info');
    expect(harnessRow('schedule-wakeup')).toContain('quota');
  });

  it('"Fallback checks": the `Usage limit` bullet names the script lines and the owner replies', () => {
    const checks = SKILL.slice(SKILL.indexOf('**Fallback checks:**'));
    expect(checks.startsWith('**Fallback checks:**')).toBe(true);
    const usage = bullet(checks, '- **Usage limit**');
    for (const term of [
      'rate_limit_info',
      'read-session',
      'no extra call',
      'quota',
      seen.schedule.split(' at ')[0]!,
      'schedule-wakeup',
      'quota --wakeup',
      'notify owner:',
      'notify-owner',
      'quota hold:',
      'quota_stage_hold',
      'GMT-3',
      seen.sessions.split(' ')[0]!,
      '--credits-ok',
      'use credits',
      'quota pauses:',
      'resume now',
      'childAt=now',
      'log',
    ]) {
      expect(usage).toContain(term);
    }
  });

  it('the overdue ladder leaves a quota pause alone and the runner-lease bullet re-claims a paused runner', () => {
    const checks = SKILL.slice(SKILL.indexOf('**Fallback checks:**'));
    const overdue = bullet(checks, '- For each overdue one');
    expect(overdue).toContain('rate_limit_event');
    expect(overdue).toContain('quota: until');
    expect(overdue).toMatch(/not (enter|go into)[^.]*create the session again once/);
    const leases = bullet(checks, '- **Runner leases and the local `reconcile`**');
    expect(leases).toMatch(/stopped by the (usage )?limit is paused, not dead/);
    expect(leases).toContain('`claim`');
    expect(leases).toMatch(/re-claimed|claim[^.]*before its resume/);
  });

  it('"Session switch", the Drain bullet and "End" cancel the quota wake-up and clear it', () => {
    const drain = bullet(section(SKILL, 'Queue changes during the run'), '- **Drain**');
    for (const text of [section(SKILL, 'Session switch'), drain, section(SKILL, 'End')]) {
      expect(text).toContain('quota wake-up');
      expect(text).toContain('reserve');
      expect(text).toContain('quota --wakeup none');
    }
  });

  it('"Panel": the command block has the `quota` reading, `--wakeup <trig_id> --at <ISO>`, `--wakeup none` and `--credits-ok`', () => {
    const panel = section(SKILL, 'Panel');
    const block = panel.match(/```[a-z]*\n[\s\S]*?```/g)?.join('\n') ?? '';
    for (const term of [
      'painel.py quota <folder>',
      '--wakeup <trig_id> --at <ISO>',
      '--wakeup none',
      '--credits-ok',
    ]) {
      expect(block).toContain(term);
    }
    expect(panel).toContain('quota_stage_hold');
  });

  it('the supervisor reports the `quota:`, `quota hold:` and `quota pauses:` lines and sends no request about them', () => {
    const diagnosing = section(SUPERVISOR, 'Diagnosing the queue');
    const items = diagnosing
      .split('\n')
      .filter((l) => l.startsWith('- ') && l.includes('quota pauses:'));
    expect(items).toHaveLength(1);
    const item = bullet(diagnosing, items[0]!.slice(0, 40));
    for (const term of ['`quota:`', '`quota hold:`', '`quota pauses:`', 'no request']) {
      expect(item).toContain(term);
    }
  });

  it('the queue skill adds at most the 4 lines of stage #4639 (624 `split` items, decision 25 of #4639; was 620, decision 17 of #4470; the 625 ceilings follow)', () => {
    const lines = SKILL.split('\n').length;
    expect(lines).toBeLessThanOrEqual(624);
  });
});
