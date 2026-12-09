// @vitest-environment node
// Phase DL6 (stage #4639): the `implementar-fila` skill carries the integrated delivery and merge-back. The terms come from a real run of
// `painel.py` (`stream out:`, `bring main:`, `phases to start:`, the `--merge-back` flag), never from a regex over its source, and the
// skill names them exactly as the script prints them. The skill grows by at most 4 lines (decision 25) and stays under 625.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { between, section } from '../support/textSlice';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-09T10:00:00Z';
const TIMEOUT = 30_000;
const NO = 'n\u00e3o';
const QUEUE = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
const CHANGELOG = readFileSync('changelog/2026-12-09-integrated-delivery.md', 'utf8');
const BASE_LINES = 620; // `split('\n')` items before stage #4639

let dir = '';
const run = (...args: string[]): string => {
  const r = spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}${r.stdout}`);
  return r.stdout;
};
const lineOf = (text: string, prefix: string): string =>
  text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
const ficha = (toca: string, extra = ''): string =>
  `dep=nenhuma | nivel=impact: low | mcp=${NO} | schema=${NO} | formato=${NO} | toca=${toca} | ${extra}testador=nenhum`;

// What `painel.py` prints in the moments the skill describes.
const seen = { out: '', bring: '', toStart: '', plan: '' };

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-delivery-text-'));
  run('init', dir);
  run('start', dir, '--paralelo', '3', '--phase-slots', '3', '--merge-back');
  run(
    'row',
    dir,
    '#7',
    'title=Delivery',
    `plan=${ficha('src/a.ts', 'streams=A:#1,B:#2 | fases=A1:#20:high:-,B1:#21:high:-,INT:#23:high:A1+B1 | ')}`,
  );
  run('row', dir, '#7', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
  seen.toStart = lineOf(run('show', dir), 'phases to start:');
  seen.out = lineOf(
    run('stream', dir, '#7', 'B', '--out', 'reason=B failed after the 5th round'),
    'stream out:',
  );
  run(
    'row',
    dir,
    '#9',
    'title=Merged',
    `plan=${ficha('src/a.ts', 'fases=P1:#12:high:- | ')}`,
    'status=conclu\u00edda',
  );
  seen.bring = lineOf(run('merged', dir, '#9'), 'bring main:');
  const plan = spawnSync(
    'python3',
    [SCRIPT, 'phase-plan', '--streams', 'A:#1,B:#2', '-'],
    {
      encoding: 'utf8',
      input:
        'A1 | sub=#20 | effort=high | after=none | toca=src/a.ts\n' +
        'B1 | sub=#21 | effort=high | after=none | toca=src/b.ts\n' +
        'INT | sub=#23 | effort=high | after=A1,B1 | toca=src/c.ts\n',
    },
  );
  seen.plan = plan.stdout;
}, TIMEOUT);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('what painel.py prints (the terms below are not vacuous)', () => {
  it('prints the terms the skill names', () => {
    expect(seen.toStart).toMatch(/^phases to start: #7 /);
    expect(seen.out).toBe('stream out: #7 B');
    expect(seen.bring).toMatch(/^bring main: #7 /);
    expect(seen.plan).toMatch(/^ok\b/);
  });
});

describe('implementar-fila skill: integrated delivery and merge-back', () => {
  it('rule 3: the format families are provisional like the MCP version, the schema rule stays', () => {
    const rule3 = between(
      QUEUE,
      '3. **One MCP version per epic',
      '\n\n## Context economy',
    );
    for (const term of [
      'Format families',
      '`formato=`',
      'provisional',
      'docs/FLOW.md` › "Provisional format version"',
      '`git merge origin/main`',
      '**Schema version**',
      '`schema com #N`',
    ]) {
      expect(rule3, term).toContain(term);
    }
  });

  it('stage ficha: the briefing reads **Workstreams:** into streams= and runs phase-plan --streams', () => {
    const ficha = section(QUEUE, '### Stage ficha');
    for (const term of [
      '**Workstreams:**',
      'streams=',
      'phase-plan --streams',
      '`dep=`',
    ]) {
      expect(ficha, term).toContain(term);
    }
  });

  it('2. Queue step 7 and the resume `start` carry --merge-back', () => {
    const queue = section(QUEUE, '## 2. Queue');
    const step7 = queue.slice(queue.indexOf('\n7. '));
    expect(step7).toContain('--merge-back');
    expect(step7).toContain('--file-hold');
    const switchText = section(QUEUE, '## Session switch');
    const resume = switchText.slice(
      switchText.indexOf('run `painel.py start <folder> --paralelo N --phase-slots M`'),
    );
    expect(resume.slice(0, 1200)).toContain('--merge-back');
  });

  it('3. Per stage: the sync session SM<k> also serves `bring main:`; a workstream out has its own', () => {
    const perStage = section(QUEUE, '## 3. Per stage');
    const hook = between(perStage, '**Hook sync before each session**', '\n2. ');
    for (const term of [
      'bring main: #E (#S, #T)',
      '`mainSync`',
      'tester, fix or retest',
      'Main before a session (merge-back)',
      'inclu\u00eddas:',
      'SM<k+1>',
      '`main com #S`',
      'SM<k>=ok',
      'Integrated delivery',
      "stream <folder> '#n' <letter> --out",
      'stream out: #n A (+C: after A2)',
      'Workstream out (revert)',
      '`streamsOut`',
      'Retest together',
    ]) {
      expect(hook, term).toContain(term);
    }
    expect(seen.out.startsWith('stream out: ')).toBe(true);
    expect(seen.bring.startsWith('bring main: ')).toBe(true);
  });

  it('Merge: the pre-merge check also reads each provisional format family on origin/main', () => {
    const merge = section(QUEUE, '## Merge');
    const head = merge.slice(0, merge.indexOf('\n- **Default**'));
    for (const term of ['format famil', 'origin/main', '`formato=`', 'rule 3']) {
      expect(head, term).toContain(term);
    }
  });

  it('Parallel: in merge-back mode a shared file holds nothing; what still holds', () => {
    const parallel = section(QUEUE, '## Parallel');
    const text = parallel.slice(0, parallel.indexOf('\n**Phase slots**'));
    for (const term of [
      '--merge-back',
      'Merge-back mode',
      'holds nothing',
      '`dep=`',
      '`hold`',
      'incomplete ficha',
      'quota holds',
      '`schema com #N`',
      '`exclusive=sim`',
      '`bring main:`',
    ]) {
      expect(text, term).toContain(term);
    }
  });

  it('Panel: stream, start --merge-back/--file-hold, bring main:, streamsOut, mainSync', () => {
    const panel = section(QUEUE, '## Panel');
    for (const term of [
      "painel.py stream <folder> '#n' <letter> --out reason=",
      '--merge-back',
      '--file-hold',
      '`bring main:`',
      '`streamsOut`',
      '`mainSync`',
      '`mainSeen`',
      '--streams A:#n,B:#m',
    ]) {
      expect(panel, term).toContain(term);
    }
  });

  it('adds at most 4 lines (decision 25 of #4639; 3 used) and stays under 625', () => {
    const lines = QUEUE.split('\n').length;
    expect(lines).toBeLessThanOrEqual(BASE_LINES + 4);
    expect(lines).toBeLessThan(625);
  });

  it('has a changelog item for DL6', () => {
    expect(CHANGELOG).toMatch(/- DL6 \(#4649\): `implementar-fila`/);
    expect(CHANGELOG).toContain('tests/tooling/queueDeliveryText.test.ts');
  });
});
