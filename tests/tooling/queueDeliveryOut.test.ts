// @vitest-environment node
// Phase DL2 (stage #4639): a workstream leaves the delivery in `painel.py` — `stream --out`, the `out` phase state and the out set. Temporary
// folders and `--now`, as `queueDelivery.test.ts`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-08T10:00:00Z';
const TIMEOUT = 30_000;

let dir = '';

function run(args: string[], input?: string) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    input,
  });
}

function ok(...args: string[]): string {
  const r = run(args);
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function lineOf(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

function ficha(fases: string, streams: string | null): string {
  return (
    'dep=nenhuma | nivel=impact: low | toca=src/a.ts | formato=n\u00e3o | ' +
    (streams === null ? '' : `streams=${streams} | `) +
    `fases=${fases} | testador=nenhum`
  );
}

type Row = Record<string, unknown>;

function rowOf(issue: string, folder = dir): Row {
  const queue = JSON.parse(
    readFileSync(path.join(folder, 'queue.json'), 'utf8'),
  ) as Row[];
  return queue.find((r) => r.issue === issue) ?? {};
}

function phasesOf(issue: string): string {
  return String(rowOf(issue).phases);
}

// A2 is after B1 (a real dependency between workstreams); C1 is independent.
const FASES =
  'A1:#20:high:-,B1:#21:high:-,A2:#22:high:A1+B1,C1:#23:high:-,INT:#24:high:A2+B1+C1';
const STREAMS = 'A:#1,B:#2,C:#3';

/** A started delivery row #7 in `Fases` with the plan above. */
function begin(fases = FASES, streams: string | null = STREAMS) {
  ok('start', dir, '--paralelo', '2', '--phase-slots', '3');
  ok('row', dir, '#7', 'title=Delivery', `plan=${ficha(fases, streams)}`);
  ok('row', dir, '#7', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-delivery-out-'));
  ok('init', dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py stream --out (DL2)', () => {
  it(
    '(a) takes out the workstream and the one with a phase after it; prints the out set, writes streamsOut and one log line with the reason',
    () => {
      begin();
      const out = ok(
        'stream',
        dir,
        '#7',
        'B',
        '--out',
        'reason=B failed after the 5th round',
      );
      expect(lineOf(out, 'stream out:')).toBe('stream out: #7 B (+A: after B1)');
      expect(rowOf('#7').streamsOut).toBe('A B');
      const lg = JSON.parse(readFileSync(path.join(dir, 'log.json'), 'utf8')) as {
        text: string;
      }[];
      const lines = lg.filter((e) => e.text.includes('stream out'));
      expect(lines).toHaveLength(1);
      expect(lines[0]?.text).toContain('#7');
      expect(lines[0]?.text).toContain('B failed after the 5th round');
    },
    TIMEOUT,
  );

  it(
    '(b) every phase of the out set becomes out (todo, open and ok alike); the others stay',
    () => {
      begin();
      ok('phase', dir, '#7', 'A1=open', 'B1=open', 'C1=open');
      ok('phase', dir, '#7', 'B1=ok', 'C1=ok');
      expect(phasesOf('#7')).toBe('A1:open|B1:ok|A2:todo|C1:ok|INT:todo');
      ok('stream', dir, '#7', 'B', '--out', 'reason=x');
      expect(phasesOf('#7')).toBe('A1:out|B1:out|A2:out|C1:ok|INT:todo');
    },
    TIMEOUT,
  );

  it(
    '(c) the out set is transitive: a workstream after a phase of an added one leaves too',
    () => {
      begin(
        'A1:#20:high:-,B1:#21:high:-,A2:#22:high:A1+B1,C1:#23:high:A2,D1:#25:high:-,INT:#24:high:C1+D1',
        'A:#1,B:#2,C:#3,D:#4',
      );
      const out = ok('stream', dir, '#7', 'B', '--out', 'reason=x');
      expect(lineOf(out, 'stream out:')).toBe(
        'stream out: #7 B (+A: after B1, +C: after A2)',
      );
      expect(rowOf('#7').streamsOut).toBe('A B C');
      expect(phasesOf('#7')).toBe('A1:out|B1:out|A2:out|C1:out|D1:todo|INT:todo');
    },
    TIMEOUT,
  );

  it(
    '(d) a workstream nobody depends on leaves alone',
    () => {
      begin();
      const out = ok('stream', dir, '#7', 'C', '--out', 'reason=x');
      expect(lineOf(out, 'stream out:')).toBe('stream out: #7 C');
      expect(rowOf('#7').streamsOut).toBe('C');
      expect(phasesOf('#7')).toBe('A1:todo|B1:todo|A2:todo|C1:out|INT:todo');
    },
    TIMEOUT,
  );

  it(
    '(e) acceptance: with A2 after B1, taking B out takes out B and A, and once the remaining phases are ok the row is all merged',
    () => {
      begin();
      ok('stream', dir, '#7', 'B', '--out', 'reason=x');
      expect(lineOf(ok('show', dir), 'phases to start:')).toBe('phases to start: #7 C1');
      ok('phase', dir, '#7', 'C1=open');
      // INT is after the out phases A2 and B1: they count as done, so INT starts as soon as C1 is merged.
      const afterC1 = ok('phase', dir, '#7', 'C1=ok');
      expect(lineOf(afterC1, 'phases to start:')).toBe('phases to start: #7 INT');
      ok('phase', dir, '#7', 'INT=open');
      expect(lineOf(ok('show', dir), 'phases to start:')).toBe('phases to start: none');
      const last = ok('phase', dir, '#7', 'INT=ok');
      expect(lineOf(last, 'phases to start:')).toBe('phases to start: #7 all merged');
    },
    TIMEOUT,
  );

  it(
    '(f) INT may go open with its After out; the stage may move on (Fechamento) with the others ok and out phases not merged',
    () => {
      begin();
      ok('stream', dir, '#7', 'B', '--out', 'reason=x');
      ok('phase', dir, '#7', 'C1=open');
      ok('phase', dir, '#7', 'C1=ok');
      ok('phase', dir, '#7', 'INT=open');
      ok('phase', dir, '#7', 'INT=ok');
      ok('row', dir, '#7', 'stage=Fechamento');
      expect(rowOf('#7').stage).toBe('Fechamento');
    },
    TIMEOUT,
  );

  it(
    '(g) the count of phasesDone and the README show out phases as out, not as merged',
    () => {
      begin();
      ok('phase', dir, '#7', 'C1=open');
      ok('phase', dir, '#7', 'C1=ok');
      ok('stream', dir, '#7', 'B', '--out', 'reason=x');
      expect(rowOf('#7').phasesTotal).toBe(5);
      expect(rowOf('#7').phasesDone).toBe(1);
      const md = ok('render-md', dir);
      expect(md).toContain('1/5 (out: A1, B1, A2)');
      const row =
        md.split('\n').find((l) => l.includes('#7') && l.includes('Delivery')) ?? '';
      expect(row).not.toContain('3/5');
    },
    TIMEOUT,
  );

  it(
    '(h) refused on a row without streams=, on an unknown letter and without a reason or --out',
    () => {
      ok('start', dir, '--paralelo', '2');
      ok(
        'row',
        dir,
        '#8',
        'title=Ordinary',
        `plan=${ficha('P1:#30:high:-,P2:#31:high:P1', null)}`,
      );
      ok('row', dir, '#8', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
      const ordinary = run(['stream', dir, '#8', 'A', '--out', 'reason=x']);
      expect(ordinary.status).toBe(2);
      expect(ordinary.stderr).toContain('streams=');
      begin();
      const unknown = run(['stream', dir, '#7', 'D', '--out', 'reason=x']);
      expect(unknown.status).toBe(2);
      expect(unknown.stderr).toContain('D');
      expect(run(['stream', dir, '#7', 'B', '--out']).status).toBe(2);
      expect(run(['stream', dir, '#7', 'B', '--out', 'reason=']).status).toBe(2);
      expect(run(['stream', dir, '#7', 'B']).status).toBe(2);
      expect(run(['stream', dir, '#99', 'B', '--out', 'reason=x']).status).toBe(2);
      expect(rowOf('#7').streamsOut ?? '').toBe('');
      expect(phasesOf('#7')).not.toContain('out');
    },
    TIMEOUT,
  );

  it(
    '(i) taking out every workstream is refused, also through the out set and across calls',
    () => {
      begin();
      // A is after B (A2 after B1), so taking B out already takes A; C is the only one left.
      ok('stream', dir, '#7', 'B', '--out', 'reason=x');
      const all = run(['stream', dir, '#7', 'C', '--out', 'reason=x']);
      expect(all.status).toBe(2);
      expect(all.stderr).toContain('empty');
      expect(rowOf('#7').streamsOut).toBe('A B');
      expect(phasesOf('#7')).toBe('A1:out|B1:out|A2:out|C1:todo|INT:todo');
      // A workstream already out is refused too.
      expect(run(['stream', dir, '#7', 'A', '--out', 'reason=x']).status).toBe(2);
    },
    TIMEOUT,
  );

  it(
    '(j) taking out a workstream whose out set is every workstream is refused at once',
    () => {
      begin('A1:#20:high:-,B1:#21:high:A1,INT:#24:high:B1', 'A:#1,B:#2');
      const refused = run(['stream', dir, '#7', 'A', '--out', 'reason=x']); // B is after A1: A takes B out too
      expect(refused.status).toBe(2);
      expect(refused.stderr).toContain('empty');
      expect(rowOf('#7').streamsOut ?? '').toBe('');
    },
    TIMEOUT,
  );

  it(
    '(k) allowed in apply, with one log line',
    () => {
      begin();
      const file = path.join(dir, 'batch.txt');
      writeFileSync(
        file,
        `stream '#7' C --out reason="C left, two words"\nlog "after"\n`,
      );
      ok('apply', dir, file);
      expect(rowOf('#7').streamsOut).toBe('C');
      expect(phasesOf('#7')).toContain('C1:out');
      const lg = JSON.parse(readFileSync(path.join(dir, 'log.json'), 'utf8')) as {
        text: string;
      }[];
      expect(lg.filter((e) => e.text.includes('stream out'))).toHaveLength(1);
      expect(lg.some((e) => e.text.includes('C left, two words'))).toBe(true);
    },
    TIMEOUT,
  );

  it(
    '(l) an out phase cannot be set open or ok again; show prints streamsOut',
    () => {
      begin();
      ok('stream', dir, '#7', 'C', '--out', 'reason=x');
      const reopen = run(['phase', dir, '#7', 'C1=open']);
      expect(reopen.status).toBe(2);
      expect(reopen.stderr).toContain('out');
      expect(lineOf(ok('show', dir, '#7'), '  streamsOut:')).toBe('  streamsOut: C');
    },
    TIMEOUT,
  );

  it(
    '(m) streamsOut is not written by hand (only empty), import carries it and reentra clears it',
    () => {
      begin();
      expect(run(['row', dir, '#7', 'streamsOut=A']).status).toBe(2);
      ok('stream', dir, '#7', 'C', '--out', 'reason=x');
      const fresh = mkdtempSync(path.join(tmpdir(), 'queue-delivery-out-new-'));
      try {
        ok('init', fresh);
        ok('import', fresh, dir);
        expect(rowOf('#7', fresh).streamsOut).toBe('C');
        expect(String(rowOf('#7', fresh).phases)).toContain('C1:out');
      } finally {
        rmSync(fresh, { recursive: true, force: true });
      }
      ok('row', dir, '#7', 'status=recusada');
      ok('reentra', dir, '#7', 'kind=etapa', `plan=${ficha(FASES, STREAMS)}`);
      expect(rowOf('#7').streamsOut ?? '').toBe('');
      expect(phasesOf('#7')).toBe('A1:todo|B1:todo|A2:todo|C1:todo|INT:todo');
    },
    TIMEOUT,
  );

  it(
    '(n) an ordinary row still treats ok as the only done state: all merged needs every phase ok',
    () => {
      ok('start', dir, '--paralelo', '2');
      ok(
        'row',
        dir,
        '#8',
        'title=Ordinary',
        `plan=${ficha('P1:#30:high:-,P2:#31:high:P1', null)}`,
      );
      ok('row', dir, '#8', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
      ok('phase', dir, '#8', 'P1=open');
      ok('phase', dir, '#8', 'P1=ok');
      expect(lineOf(ok('show', dir), 'phases to start:')).toBe('phases to start: #8 P2');
      ok('phase', dir, '#8', 'P2=open');
      expect(lineOf(ok('phase', dir, '#8', 'P2=ok'), 'phases to start:')).toBe(
        'phases to start: #8 all merged',
      );
    },
    TIMEOUT,
  );

  it(
    '(o) a ficha rewritten later keeps the out workstream out: its new todo phases come back out',
    () => {
      begin();
      ok('stream', dir, '#7', 'C', '--out', 'reason=x');
      ok(
        'row',
        dir,
        '#7',
        `plan=${ficha('A1:#20:high:-,B1:#21:high:-,A2:#22:high:A1+B1,C1:#23:high:-,C2:#26:high:C1,INT:#24:high:A2+B1+C2', STREAMS)}`,
      );
      expect(phasesOf('#7')).toBe('A1:todo|B1:todo|A2:todo|C1:out|C2:out|INT:todo');
    },
    TIMEOUT,
  );
});
