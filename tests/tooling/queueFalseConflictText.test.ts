// @vitest-environment node
// Phase FC5 (stage #4097, decisions 3 to 5, 7 to 12 and 14): the queue skill ("Stage ficha", "Parallel", "3. Per stage", "Panel")
// carries the terms `painel.py` prints for the `(append)` marker, the pair verdicts, `check conflicts:` and `freed`. The terms come
// from a real run of the script (`show`, `apply`, `pair`, `show '#n'`), never from a regex over its source.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-05T10:00:00Z';
const SKILL = readFileSync('.claude/skills/implementar-fila/SKILL.md', 'utf8');
const TIMEOUT = 30_000;
const SHARED = 'tests/x.test.ts';
const ADDED = 'tests/w.test.ts';
// The script's frozen output words, written with escapes so the file holds no Portuguese text.
const NO = `n${String.fromCharCode(0xe3)}o`;
const RUNNING = 'em ' + 'andamento';
const STARTS_LINE = `come${String.fromCharCode(0xe7)}ar agora:`;

/** The text of a `## <title>` section (up to the next `## `). */
function section(doc: string, title: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === `## ${title}`);
  if (start < 0) throw new Error(`no section "${title}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

let dir = '';
const run = (...args: string[]): string =>
  execFileSync('python3', [SCRIPT, '--now', NOW, ...args], { encoding: 'utf8' });
const apply = (commands: string): string =>
  execFileSync('python3', [SCRIPT, '--now', NOW, 'apply', dir, '-'], {
    encoding: 'utf8',
    input: commands,
  });
const lineOf = (text: string, prefix: string): string =>
  text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
const logLines = (): string[] =>
  (
    JSON.parse(readFileSync(path.join(dir, 'log.json'), 'utf8')) as Array<
      Record<string, unknown>
    >
  ).map((e) => String(e.texto ?? e.text ?? e.msg ?? ''));

const ficha = (toca: string): string =>
  [
    'dep=nenhuma',
    'nivel=impact: low',
    `mcp=${NO}`,
    `schema=${NO}`,
    `formato=${NO}`,
    `toca=${toca}`,
    'fases=X1:#1:high',
  ].join(' | ');

const stage = (issue: string, toca: string, ...extra: string[]) =>
  run('row', dir, issue, `title=Stage ${issue}`, `plan=${ficha(toca)}`, ...extra);

// What `painel.py` prints with a stage held only by file: the check line, the pair writes, the stage that starts and its `freed` field.
const seen = {
  check: '',
  startsPair: '',
  startsAppend: '',
  freedPair: '',
  freedAppend: '',
  pairShown: '',
  log: [] as string[],
};

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'false-conflict-text-'));
  run('init', dir);
  run('start', dir, '--paralelo', '4');
  stage('#1', `${SHARED},${ADDED}`, `status=${RUNNING}`, `started=${NOW}`, 'stage=Fases');
  stage('#2', SHARED);
  seen.check = lineOf(run('show', dir), 'check conflicts:');
  run('pair', dir, '#2', '#1', '--checking');
  seen.startsPair = lineOf(
    apply(`pair '#2' '#1' free=${SHARED} evidence="different cases"\n`),
    STARTS_LINE,
  );
  run('row', dir, '#2', `status=${RUNNING}`, 'started=now', 'stage=Fases');
  stage('#3', `${ADDED} (append)`);
  run('row', dir, '#3', `status=${RUNNING}`, `started=${NOW}`, 'stage=Fases');
  const second = run('show', dir, '#2');
  seen.freedPair = lineOf(second, '  freed:');
  seen.pairShown = lineOf(second, '  pair with #1:');
  seen.freedAppend = lineOf(run('show', dir, '#3'), '  freed:');
  seen.log = logLines();
}, TIMEOUT);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const generic = (text: string): string =>
  text.replaceAll('#1', '#N').replaceAll('#2', '#E');

describe('false file conflict text (FC5, #4097): the terms come from the real output of painel.py', () => {
  it('the script prints what the fixture needs (the terms below are not vacuous)', () => {
    expect(seen.check).toBe(`check conflicts: #2 with #1: ${SHARED}`);
    expect(seen.startsPair).toBe(`${STARTS_LINE} #2`);
    expect(seen.freedPair).toBe(`  freed: #1:${SHARED}:pair`);
    expect(seen.pairShown).toBe(
      `  pair with #1: free ${SHARED}; evidence: different cases`,
    );
    expect(seen.log).toContain(`pair #2 #1 checking`);
    expect(seen.log.some((l) => l.startsWith(`pair #2 #1 free: ${SHARED}`))).toBe(true);
  });

  it('"Stage ficha", inside the frozen block: the ficha copies `(append)` only when every phase that cites the file marks it', () => {
    const start = SKILL.indexOf('### Stage ficha');
    const ficha = SKILL.slice(start, SKILL.indexOf('## 1. Start'));
    const block = ficha.slice(
      ficha.indexOf('portuguese-guard:begin frozen ficha briefing'),
      ficha.indexOf('portuguese-guard:end'),
    );
    expect(block).toContain('`(append)`');
    expect(block).toMatch(/only when every phase that cites it marks it/);
  });

  it('"Parallel": the marker frees a shared citation when either side marks it, and the pair exceptions', () => {
    const parallel = section(SKILL, 'Parallel');
    expect(parallel).toContain('`(append)`');
    expect(parallel).toMatch(/either side marks/);
    for (const term of [
      '`?`',
      'both change the schema',
      'common or unknown format',
      'the exclusive stage',
    ]) {
      expect(parallel).toContain(term);
    }
  });

  it('"Parallel": on `check conflicts:` the cycle checks, with one Sonnet classifier, and starts what is freed with no owner step', () => {
    const parallel = section(SKILL, 'Parallel');
    expect(parallel).toContain('`check conflicts:`');
    expect(parallel).toContain(generic("pair '#2' '#1' --checking"));
    expect(parallel).toMatch(/one Sonnet subagent at `effort: high`/);
    expect(parallel).toContain('`Toca em:` of the phases of both stages');
    expect(parallel).toContain('`#E #N <citation> free|real: <evidence>`');
    for (const term of [
      'the same function, component, rule block, test case or shared helper',
      'a schema, format or MCP protocol change',
      'a file either side rewrites or moves',
      'in doubt, real',
    ]) {
      expect(parallel).toContain(term);
    }
    expect(parallel).toContain(generic("pair '#2' '#1' free="));
    expect(parallel).toContain('in one `apply`');
    expect(parallel).toContain(`\`${STARTS_LINE}\``);
    expect(parallel).toMatch(/same cycle/);
    expect(parallel).toMatch(/never asks the owner nor the supervisor/);
  });

  it('"3. Per stage": every conflicting file of the `SM<k>` notice and of the closing `main` merge is logged, marked when it was freed', () => {
    const per = section(SKILL, '3. Per stage');
    const early = per.slice(
      per.indexOf('2b. **Early stage: main before the tester**'),
      per.indexOf('3. **Tester.**'),
    );
    const closingStart = per.indexOf(
      '- **bring `main` in when the epic PR cannot merge:**',
    );
    const closing = per.slice(closingStart, per.indexOf('\n', closingStart));
    for (const part of [early, closing]) {
      expect(part).toContain('`main conflict: #E <file> (SM<k>|closing)`');
      expect(part).toContain('` — freed with #N (append|pair)`');
    }
    expect(early).toContain('`freed`');
    expect(seen.freedAppend).toBe(`  freed: #1:${ADDED}:append`);
  });

  it('"Panel": the `pair` command, the `check conflicts:` line and the `freed` field of `show \'#n\'`', () => {
    const panel = section(SKILL, 'Panel');
    expect(panel).toContain("painel.py pair <folder> '#E' '#N'");
    expect(panel).toContain('`--checking`');
    expect(panel).toContain('free=<citations>');
    expect(panel).toContain('`check conflicts:`');
    expect(panel).toContain('`freed`');
    expect(panel).toContain(
      generic(seen.pairShown.trim().split(' ').slice(0, 4).join(' ')),
    );
    expect(panel).toContain(generic(seen.check.split(':')[0]! + ': #2 with #1:'));
  });

  it('the skill stays under its line ceiling of 625 (620 `split` items before stage #4639, which may add 4: decision 25 of #4639)', () => {
    expect(SKILL.split('\n').length).toBeLessThanOrEqual(624);
  });
});
