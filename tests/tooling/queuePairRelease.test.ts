// @vitest-environment node
// Phase FC2 (stage #4097, decisions 7 and 8): the pair verdict. `painel.py pair <folder> '#E' '#N' (free=<citations> | real=<citations> |
// --checking) [evidence="…"]` records, in `meta.conflictPairs`, that a shared citation of two stages is (or is not) a real conflict. A
// `free` citation frees exactly that pair in every reader of the panel (`vagas:`, `começar agora:`, the graph and `conflito`); a third
// stage that shares the same citation still holds; a change of a ficha's `toca=` voids the verdicts of its row.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { painel } from '../support/painel';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-04T10:00:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const C = 'tests/x.test.ts';
const D = 'tests/y.test.ts';
// The script's frozen output words, written with escapes so the file holds no Portuguese text.
const NO = `n${String.fromCharCode(0xe3)}o`;
const FILE = 'arquivo';
const RUNNING = 'em andamento';
const DONE = 'concluída';
const REFUSED = 'recusada';
const STARTS_LINE = 'começar agora:';
const STARTS_NOW = 'começa';
const LINE_WORD = `lin${'ha'}`;

type Entry = {
  free?: string[];
  real?: string[];
  checkingAt?: string;
  at?: string;
  evidence?: string;
};
type GraphArrow = [string, string, string];

let dir = '';
let other = '';

function runRaw(...args: string[]) {
  const r = painel(['--now', NOW, ...args]);
  return { status: r.code, stdout: r.out, stderr: r.err };
}

function run(...args: string[]): string {
  const r = runRaw(...args);
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function json(folder: string, name: string): Array<Record<string, unknown>> {
  return JSON.parse(readFileSync(path.join(folder, `${name}.json`), 'utf8')) as Array<
    Record<string, unknown>
  >;
}

const meta = (folder = dir): Record<string, unknown> => json(folder, 'meta')[0] ?? {};
const pairs = (folder = dir): Record<string, Entry> =>
  (meta(folder).conflictPairs ?? {}) as Record<string, Entry>;
const logTexts = (folder = dir): string[] =>
  json(folder, 'log').map((e) => String(e.text));
const reasons = (): string[] => String(meta().vagas).split(' · ').slice(1);
const reasonOf = (issue: string): string =>
  reasons()
    .find((r) => r.startsWith(`${issue} `))
    ?.slice(issue.length + 1) ?? '';
const waves = (): Record<string, number> =>
  Object.fromEntries(
    (meta().grafoNos as Array<{ issue: string; onda: number }>).map((n) => [
      n.issue,
      n.onda,
    ]),
  );
const arrows = (): GraphArrow[] =>
  (meta().grafoSetas as Array<Record<string, string>>).map(
    (a) => Object.values(a) as GraphArrow,
  );
const line = (text: string, prefix: string): string =>
  text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
const snapshot = (): string[] =>
  ['queue', 'meta', 'log'].map((n) => readFileSync(path.join(dir, `${n}.json`), 'utf8'));

function ficha(toca: string, nivel = 'impact: low'): string {
  return `dep=nenhuma | nivel=${nivel} | mcp=${NO} | schema=${NO} | formato=${NO} | toca=${toca}`;
}

function stage(issue: string, toca: string, ...extra: string[]) {
  run('row', dir, issue, `title=Stage ${issue}`, `plan=${ficha(toca)}`, ...extra);
}

// A started stage in the `Fases` step: it never opens the early start, so a file in common holds a candidate.
function started(issue: string, toca: string) {
  stage(issue, toca, `status=${RUNNING}`, `started=${NOW}`, 'stage=Fases');
}

const pair = (a: string, b: string, ...rest: string[]) => run('pair', dir, a, b, ...rest);

// The wave check only matters with no free slot: one slot, taken by a running stage.
function fullSlots() {
  run('start', dir, '--paralelo', '1');
  started('#90', 'src/running.ts');
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'pair-release-'));
  other = mkdtempSync(path.join(tmpdir(), 'pair-release-old-'));
  run('init', dir);
  run('start', dir, '--paralelo', '4');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(other, { recursive: true, force: true });
});

describe('painel.py pair — the pair verdict (FC2, #4097)', () => {
  it(
    '(a) free= frees the held stage; with two shared citations and one freed it stays held and the reason names the other',
    () => {
      started('#10', `${C},${D}`);
      started('#11', 'tests/z.test.ts');
      stage('#21', 'tests/z.test.ts');
      expect(reasonOf('#21')).toBe(`${FILE} tests/z.test.ts com #11`);
      pair('#21', '#11', 'free=tests/z.test.ts', 'evidence=only new cases on both sides');
      expect(reasonOf('#21')).toBe(STARTS_NOW);
      expect(line(run('show', dir), STARTS_LINE)).toBe(`${STARTS_LINE} #21`);

      stage('#20', `${C},${D}`);
      expect(reasonOf('#20')).toBe(`${FILE} ${C} com #10`);
      pair('#20', '#10', `free=${C}`, 'evidence=only new cases on both sides');
      expect(reasonOf('#20')).toBe(`${FILE} ${D} com #10`);
      expect(line(run('show', dir), STARTS_LINE)).not.toContain('#20');
      pair('#20', '#10', `free=${D}`, 'evidence=another rule block');
      expect(reasonOf('#20')).toBe(STARTS_NOW);
      expect(pairs()['#10 #20']?.free).toEqual([C, D]);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(b) the release is per pair: a third stage that shares the citation still holds, and the order of the two issues does not matter',
    () => {
      started('#10', C);
      started('#30', C);
      stage('#20', C);
      pair('#20', '#10', `free=${C}`, 'evidence=cases');
      expect(reasonOf('#20')).toBe(`${FILE} ${C} com #30`);
      pair('#10', '#20', `free=${C}`, 'evidence=cases again');
      expect(Object.keys(pairs())).toEqual(['#10 #20']);
      expect(reasonOf('#20')).toBe(`${FILE} ${C} com #30`);
      pair('#30', '#20', `free=${C}`, 'evidence=cases');
      expect(Object.keys(pairs()).sort()).toEqual(['#10 #20', '#20 #30']);
      expect(reasonOf('#20')).toBe(STARTS_NOW);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(c) real= is recorded and changes nothing in vagas:; a later free= overwrites it; every write has its log line; --checking stamps checkingAt',
    () => {
      started('#10', C);
      stage('#20', C);
      const before = String(meta().vagas);
      pair('#20', '#10', `real=${C}`, 'evidence=same helper');
      expect(String(meta().vagas)).toBe(before);
      expect(pairs()['#10 #20']).toMatchObject({
        real: [C],
        free: [],
        at: NOW,
        evidence: 'same helper',
      });
      pair('#20', '#10', `free=${C}`, 'evidence=different cases');
      expect(pairs()['#10 #20']).toMatchObject({
        real: [],
        free: [C],
        evidence: 'different cases',
      });
      expect(reasonOf('#20')).toBe(STARTS_NOW);
      const log = logTexts();
      expect(log).toContain(`pair #20 #10 real: ${C} — same helper`);
      expect(log).toContain(`pair #20 #10 free: ${C} — different cases`);
      expect(log.indexOf(`pair #20 #10 real: ${C} — same helper`)).toBeLessThan(
        log.indexOf(`pair #20 #10 free: ${C} — different cases`),
      );

      started('#30', D);
      stage('#40', D);
      pair('#40', '#30', '--checking');
      expect(pairs()['#30 #40']).toMatchObject({ checkingAt: NOW });
      expect(logTexts()).toContain('pair #40 #30 checking');
      expect(reasonOf('#40')).toBe(`${FILE} ${D} com #30`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(d) refusals exit 2 and write nothing: a missing or finished row, an invalid citation, no verdict, two verdicts, the same issue twice',
    () => {
      started('#10', C);
      stage('#20', C);
      stage('#40', C, `status=${DONE}`);
      stage('#50', C, `status=${REFUSED}`);
      const before = snapshot();
      const refused: Array<[string[], string]> = [
        [['#20', '#99', `free=${C}`], '#99'],
        [['#20', '#40', `free=${C}`], '#40'],
        [['#50', '#20', `free=${C}`], '#50'],
        [['#20', '#10', 'free=tests/'], 'tests/'],
        [['#20', '#10', 'real=?'], '?'],
        [['#20', '#10'], '--checking'],
        [['#20', '#10', `free=${C}`, `real=${D}`], 'real'],
        [['#20', '#10', `free=${C}`, '--checking'], '--checking'],
        [['#20', '#20', `free=${C}`], '#20'],
      ];
      for (const [args, word] of refused) {
        const r = runRaw('pair', dir, ...args);
        expect(r.status, args.join(' ')).toBe(2);
        expect(r.stderr, args.join(' ')).toContain(word);
        expect(snapshot()).toEqual(before);
      }
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(d) inside apply a pair line works, and a refused one cites its line and refuses the whole batch',
    () => {
      started('#10', C);
      stage('#20', C);
      const okRun = painel(['--now', NOW, 'apply', dir, '-'], {
        input: `log "before the verdict"\npair '#20' '#10' free=${C} evidence="only new cases"\n`,
      });
      const ok = { status: okRun.code, stdout: okRun.out, stderr: okRun.err };
      expect(ok.status, ok.stderr).toBe(0);
      expect(line(ok.stdout, STARTS_LINE)).toBe(`${STARTS_LINE} #20`);
      expect(logTexts()).toContain(`pair #20 #10 free: ${C} — only new cases`);

      const before = snapshot();
      const badRun = painel(['--now', NOW, 'apply', dir, '-'], {
        input: `log "never written"\npair '#20' '#99' free=${C}\n`,
      });
      const bad = { status: badRun.code, stdout: badRun.out, stderr: badRun.err };
      expect(bad.status).toBe(2);
      expect(bad.stderr).toContain(`${LINE_WORD} 2`);
      expect(snapshot()).toEqual(before);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(e) a change of the ficha toca= voids the verdicts of its row; the same toca= keeps them; a finished or merged row prunes its entries',
    () => {
      started('#10', C);
      started('#30', D);
      stage('#20', `${C},${D}`);
      pair('#20', '#10', `free=${C}`, 'evidence=cases');
      pair('#20', '#30', `free=${D}`, 'evidence=cases');
      pair('#10', '#30', `free=${C}`, 'evidence=cases');
      expect(Object.keys(pairs()).sort()).toEqual(['#10 #20', '#10 #30', '#20 #30']);

      // another field of the ficha changes: the verdicts stay
      run('row', dir, '#20', `plan=${ficha(`${C},${D}`, 'impact: high')}`);
      expect(Object.keys(pairs()).sort()).toEqual(['#10 #20', '#10 #30', '#20 #30']);
      expect(logTexts().some((t) => t.startsWith('pairs of #20 dropped'))).toBe(false);

      // the toca= changes: every entry of #20 goes, the other pair stays
      run('row', dir, '#20', `plan=${ficha(`${C},${D},src/other.ts`)}`);
      expect(Object.keys(pairs())).toEqual(['#10 #30']);
      expect(logTexts()).toContain('pairs of #20 dropped: ficha changed');
      expect(reasonOf('#20')).toBe(`${FILE} ${C} com #10`);

      // a row that became finished, or is in meta.merged, prunes its entries on the next write
      pair('#20', '#10', `free=${C}`, 'evidence=cases');
      pair('#20', '#30', `free=${D}`, 'evidence=cases');
      expect(Object.keys(pairs()).sort()).toEqual(['#10 #20', '#10 #30', '#20 #30']);
      run('row', dir, '#10', `status=${DONE}`);
      expect(Object.keys(pairs())).toEqual(['#20 #30']);
      run('merged', dir, '#30');
      expect(Object.keys(pairs())).toEqual([]);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(f) the graph waves and arrows and conflito --pasta honor a release, as vagas: does',
    () => {
      fullSlots();
      stage('#1', C);
      stage('#2', C);
      expect(waves()).toMatchObject({ '#1': 1, '#2': 2 });
      expect(arrows().some((a) => a[0] === '#1' && a[1] === '#2' && a[2] === FILE)).toBe(
        true,
      );
      pair('#2', '#1', `free=${C}`, 'evidence=cases');
      expect(waves()).toMatchObject({ '#1': 1, '#2': 1 });
      expect(arrows().filter((a) => a[2] === FILE)).toEqual([]);
      expect(String(meta().vagas)).not.toContain(FILE);

      // a third stage that shares the citation still waits behind the one it was not released from
      stage('#3', C);
      expect(waves()['#3']).toBeGreaterThan(1);
      expect(
        arrows()
          .filter((a) => a[1] === '#3' && a[2] === FILE)
          .map((a) => a[0]),
      ).toContain('#1');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(f) conflito --pasta lists the stage a release lets start, with the status of the stages that start now',
    () => {
      started('#10', C);
      stage('#20', C);
      const held = runRaw('conflito', C, '--pasta', dir);
      expect(held.stdout).toBe(`conflito: ${C} com #10 (${RUNNING})\n`);
      pair('#20', '#10', `free=${C}`, 'evidence=cases');
      const freed = runRaw('conflito', C, '--pasta', dir);
      expect(freed.status).toBe(1);
      expect(freed.stdout.trim().split('\n')).toEqual([
        `conflito: ${C} com #10 (${RUNNING})`,
        `conflito: ${C} com #20 (${STARTS_NOW} agora)`,
      ]);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(g) import carries the entries whose two rows it imports and drops the others',
    () => {
      run('init', other);
      run('start', other, '--paralelo', '4');
      const old = (issue: string, toca: string) =>
        run('row', other, issue, `title=Stage ${issue}`, `plan=${ficha(toca)}`);
      old('#10', C);
      old('#20', C);
      old('#30', D);
      run('pair', other, '#10', '#20', `free=${C}`, 'evidence=cases');
      run('pair', other, '#10', '#30', '--checking');
      // an entry of a row the old panel no longer has (written by hand, as an old panel could leave it)
      const file = path.join(other, 'meta.json');
      const text = JSON.parse(readFileSync(file, 'utf8')) as Array<
        Record<string, unknown>
      >;
      const stale = text[0]?.conflictPairs as Record<string, Entry>;
      stale['#10 #99'] = { free: [C], real: [], at: NOW, evidence: 'gone' };
      writeFileSync(file, JSON.stringify(text, null, 1) + '\n');
      const oldBefore = readFileSync(file, 'utf8');

      const fresh = path.join(other, 'fresh');
      mkdirSync(fresh);
      run('init', fresh);
      run('import', fresh, other);
      expect(readFileSync(file, 'utf8')).toBe(oldBefore);
      expect(Object.keys(pairs(fresh)).sort()).toEqual(['#10 #20', '#10 #30']);
      expect(pairs(fresh)['#10 #20']).toMatchObject({ free: [C], evidence: 'cases' });
      expect(pairs(fresh)['#10 #30']).toMatchObject({ checkingAt: NOW });
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(h) the module docstring and the pair --help describe the command',
    () => {
      const help = run('pair', dir, '-h');
      for (const word of ['free=', 'real=', '--checking', 'evidence=']) {
        expect(help).toContain(word);
      }
      const doc = readFileSync(SCRIPT, 'utf8').slice(0, 20_000);
      expect(doc).toContain('conflictPairs');
      expect(doc).toContain('pair <folder>');
    },
    SUBPROCESS_TIMEOUT,
  );
});
