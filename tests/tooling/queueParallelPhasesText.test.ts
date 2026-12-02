// @vitest-environment node
// Phase PP6 (stage #3536): the queue skill ("Arguments", "Stage ficha", "3. Per stage", "Parallel", "Panel") carries the terms that
// `painel.py` prints for the phases of a stage that run at the same time. The terms come from a real run of the script (`show`, `apply`,
// `phase-plan`), never from a regex over its source.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-02T12:00:00Z';
const SKILL = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
const TIMEOUT = 30_000;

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
const raw = (...args: string[]) =>
  spawnSync('python3', [SCRIPT, '--now', NOW, ...args], { encoding: 'utf8' });
const read = (name: string): Array<Record<string, unknown>> =>
  JSON.parse(readFileSync(path.join(dir, `${name}.json`), 'utf8')) as Array<
    Record<string, unknown>
  >;
const lineOf = (text: string, prefix: string): string =>
  text.split('\n').find((l) => l.startsWith(prefix)) ?? '';

const PLAN = [
  'P1 | sub=#10 | effort=high | after=none | toca=src/a.ts',
  'P2 | sub=#11 | effort=medium | after=P1 | toca=src/b.ts',
  'P3 | sub=#12 | effort=medium | after=P1 | toca=src/c.ts',
  'P4 | sub=#13 | effort=high | after=P2,P3 | toca=src/d.ts',
].join('\n');
const FICHA =
  'dep=nenhuma | nivel=impact: low | toca=src/a.ts | ' +
  'fases=P1:#10:high:-,P2:#11:medium:P1,P3:#12:medium:P1,P4:#13:high:P2+P3 | testador=nenhum';

const seen = {
  planOk: '',
  planFases: '',
  planInvalid: '',
  phaseSlots: undefined as unknown,
  first: '',
  second: '',
  third: '',
  open: '',
  allMerged: '',
  guard: 0,
  waitChild: 0,
  waitChildBad: 0,
  testerGuard: 0,
};

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'parallel-text-'));
  const planFile = path.join(dir, 'plan.txt');
  writeFileSync(planFile, PLAN);
  const plan = run('phase-plan', planFile).split('\n');
  seen.planOk = plan[0] ?? '';
  seen.planFases = plan[1] ?? '';
  const clash = spawnSync('python3', [SCRIPT, 'phase-plan', '-'], {
    input:
      'P1 | sub=#1 | effort=high | after=none | toca=src/a.ts\nP2 | sub=#2 | effort=high | after=none | toca=src/a.ts\n',
    encoding: 'utf8',
  });
  seen.planInvalid = clash.stdout.split('\n').find((l) => l.includes(' share ')) ?? '';

  run('init', dir);
  run('start', dir, '--paralelo', '2', '--phase-slots', '3');
  seen.phaseSlots = read('meta')[0]?.phaseSlots;
  run('row', dir, '#7', 'title=Stage', `plan=${FICHA}`);
  seen.first = lineOf(
    run('row', dir, '#7', 'status=em andamento', `started=${NOW}`, 'stage=Fases'),
    'phases to start:',
  );
  run('phase', dir, '#7', 'P1=open');
  seen.guard = raw('phase', dir, '#7', 'P4=open').status ?? -1;
  seen.testerGuard = raw('row', dir, '#7', 'stage=Testador').status ?? -1;
  seen.second = lineOf(run('phase', dir, '#7', 'P1=ok'), 'phases to start:');
  run('phase', dir, '#7', 'P2=open');
  run('phase', dir, '#7', 'P3=open');
  seen.open = lineOf(run('show', dir), '  #7 ');
  run('row', dir, '#7', 'child=a b', 'childAt=now');
  seen.waitChild = raw('row', dir, '#7', 'wait=question', 'waitChild=a').status ?? -1;
  seen.waitChildBad = raw('row', dir, '#7', 'wait=question', 'waitChild=z').status ?? -1;
  run('phase', dir, '#7', 'P2=ok');
  run('phase', dir, '#7', 'P3=ok');
  seen.third = lineOf(run('show', dir), 'phases to start:');
  run('phase', dir, '#7', 'P4=open');
  run('phase', dir, '#7', 'P4=ok');
  seen.allMerged = lineOf(run('show', dir), 'phases to start:');
}, TIMEOUT);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('parallel phases text (PP6, #3536): the terms come from the real output of painel.py', () => {
  it('the script prints what the fixture needs (the terms below are not vacuous)', () => {
    expect(seen.planOk).toBe('ok');
    expect(seen.planFases).toBe(
      'fases=P1:#10:high:-,P2:#11:medium:P1,P3:#12:medium:P1,P4:#13:high:P2+P3',
    );
    expect(seen.planInvalid).toMatch(/^invalid: P1 and P2 share src\/a\.ts/);
    expect(seen.phaseSlots).toBe(3);
    expect(seen.first).toBe('phases to start: #7 P1');
    expect(seen.second).toBe('phases to start: #7 P2, P3');
    expect(seen.open).toMatch(/ · open: P2, P3$/);
    expect(seen.third).toBe('phases to start: #7 P4');
    expect(seen.allMerged).toBe('phases to start: #7 all merged');
    expect(seen.guard).toBe(2);
    expect(seen.testerGuard).toBe(2);
    expect(seen.waitChild).toBe(0);
    expect(seen.waitChildBad).toBe(2);
  });

  it('"Arguments" has `phase-slots=M`, its default, `1`, the `start` flag and the successor copy', () => {
    const args = section(SKILL, 'Arguments');
    expect(args).toMatch(/\[paralelo=N\] \[phase-slots=M\]/);
    for (const term of [
      '`phase-slots=M`',
      'default is **2**',
      '`phase-slots=1`',
      'one phase at a time',
      '`--phase-slots M`',
      'copied to the successor like `paralelo=`',
    ]) {
      expect(args).toContain(term);
    }
  });

  it('"Stage ficha" asks for the fourth part of `fases=` and runs `phase-plan` on the sub-issues', () => {
    const ficha = SKILL.slice(
      SKILL.indexOf('### Stage ficha'),
      SKILL.indexOf('## 1. Start'),
    );
    expect(ficha).toMatch(/fases=<code:#sub-issue:coordinator effort:After/);
    for (const term of [
      '`**After:**`',
      'joined with `+`',
      '`-` for none',
      'painel.py phase-plan',
      '`Toca em:`',
      '`ok`',
      '`fases=` line',
      '`invalid:`',
      'one phase at a time',
    ]) {
      expect(ficha).toContain(term);
    }
  });

  it('"3. Per stage" creates the epic records and PR first, then starts every phase of `phases to start:`', () => {
    const per = section(SKILL, '3. Per stage');
    const epic = per.slice(per.indexOf('1. **Epic.**'), per.indexOf('2. **Phases**'));
    for (const term of [
      '`changelog/<name>.md`',
      '`docs/design-system/<name>.md`',
      'None yet.',
      'epic PR',
    ]) {
      expect(epic).toContain(term);
    }
    expect(per).not.toContain('2. **Phases**, in order');
    const phases = per.slice(per.indexOf('2. **Phases**'), per.indexOf('2b. '));
    for (const term of [
      'phases to start:',
      'in the same cycle',
      'once per batch',
      '`canario usar`',
      `phase '#n' <code>=open`,
      '`child` with every id',
      'Phases <codes> of this stage run at the same time as this one',
      'waitChild',
      'several PRs',
      '`ciWait="PR #a PR #b"`',
      "takes the old id's place",
      '`#n all merged`',
      '`Testador: nenhum`',
      'last phase of the plan order',
      'conflict outside the rules',
    ]) {
      expect(phases).toContain(term);
    }
    expect(per).toContain('`phases to start:` of that `apply`');
  });

  it('"Parallel" has the phase slots per stage and overall, the stage slot, the exclusive and early stages, the lineage and the cost', () => {
    const parallel = section(SKILL, 'Parallel');
    for (const term of [
      '`phase-slots`',
      '`paralelo × phase-slots`',
      'takes one stage slot',
      'exclusive stage',
      'early stage',
      'Lineage',
      'siblings',
      'Cost and context',
    ]) {
      expect(parallel).toContain(term);
    }
  });

  it('"Panel" lists `start --phase-slots`, `phase-plan`, `waitChild=`, `phases to start:`, ` · open:` and the guards', () => {
    const panel = section(SKILL, 'Panel');
    for (const term of [
      'start <folder> --paralelo N --phase-slots M',
      'phase-plan <file|->',
      'waitChild=',
      '`phases to start:',
      '`all merged`',
      ' · open: P2, P3',
      'refused',
      'stage=Testador',
    ]) {
      expect(panel).toContain(term);
    }
    expect(panel).toContain(
      `${seen.second.replace('#7', '#12')}; ${seen.allMerged.replace('phases to start: #7', '#14')}`,
    );
  });
});
