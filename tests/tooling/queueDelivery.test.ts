// @vitest-environment node
// Phase DL1 (stage #4639): the delivery unit in `painel.py` — the ficha field `streams=`, `phase-plan --streams`, the ficha check and one phase per
// active workstream in `phases_to_start`. Temporary folders and `--now`, as `queuePhaseGraph.test.ts`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { painel } from '../support/painel';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-08T10:00:00Z';
const TIMEOUT = 30_000;

let dir = '';

function run(args: string[], input?: string) {
  const r = painel(['--now', NOW, ...args], { input });
  return { status: r.code, stdout: r.out, stderr: r.err };
}

function ok(...args: string[]): string {
  const r = run(args);
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function plan(streams: string | null, lines: string[]) {
  const args = ['phase-plan', ...(streams === null ? [] : ['--streams', streams]), '-'];
  return run(args, lines.join('\n') + '\n');
}

const X = 'src/model/types.ts';
const Y = 'src/model/project.ts';
const Z = 'src/model/layers.ts';
const W = 'src/model/nature.ts';

function line(code: string, after: string, toca: string, effort = 'high', sub = '#10') {
  return `${code} | sub=${sub} | effort=${effort} | after=${after} | toca=${toca}`;
}

function ficha(fases: string, streams: string | null = 'A:#1,B:#2'): string {
  return (
    'dep=nenhuma | nivel=impact: low | toca=src/a.ts | formato=n\u00e3o | ' +
    (streams === null ? '' : `streams=${streams} | `) +
    `fases=${fases} | testador=nenhum`
  );
}

function lineOf(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

/** `show` line of one row (its flags, as `ficha incompleta (…)`). */
function rowLine(issue: string): string {
  return ok('show', dir)
    .split('\n')
    .filter((l) => l.includes(`${issue} `) && l.includes('ficha'))
    .join('\n');
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-delivery-'));
  ok('init', dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py phase-plan --streams (DL1)', () => {
  it(
    '(a) a valid 2-workstream plan with INT last and a shared citation between A1 and B1 is ok and prints its fases= line',
    () => {
      const lines = [
        line('A1', 'none', `${X},${Y}`, 'high', '#10'),
        line('B1', 'none', `${X},${Z}`, 'medium', '#11'),
        line('A2', 'A1', W, 'high', '#12'),
        line('INT', 'A2,B1', 'tests/tooling/queueDelivery.test.ts', 'high', '#13'),
      ];
      const r = plan('A:#1,B:#2', lines);
      expect(r.status, r.stdout).toBe(0);
      expect(r.stdout.split('\n')).toEqual([
        'ok',
        'fases=A1:#10:high:-,B1:#11:medium:-,A2:#12:high:A1,INT:#13:high:B1+A2',
        '',
      ]);
    },
    TIMEOUT,
  );

  it(
    '(b) the same plan without --streams keeps today’s rule: the shared citation needs an After path',
    () => {
      const r = plan(null, [
        line('A1', 'none', X),
        line('B1', 'none', X),
        line('INT', 'A1,B1', Y),
      ]);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain(
        `invalid: A1 and B1 share ${X}: put one in the other's After`,
      );
    },
    TIMEOUT,
  );

  it(
    '(c) 7 workstreams are rejected',
    () => {
      const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
      const streams = letters.map((l, i) => `${l}:#${i + 1}`).join(',');
      const lines = [
        ...letters.map((l) => line(`${l}1`, 'none', `src/${l}.ts`)),
        line('INT', letters.map((l) => `${l}1`).join(','), Y),
      ];
      const r = plan(streams, lines);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('invalid: 7 workstreams, at most 6');
      // 6 workstreams are fine.
      const six = plan(
        streams.split(',').slice(0, 6).join(','),
        lines.filter((l) => !l.startsWith('G1')).map((l) => l.replace(',G1', '')),
      );
      expect(six.status, six.stdout).toBe(0);
    },
    TIMEOUT,
  );

  it(
    '(d) 17 phases are rejected, 16 are fine',
    () => {
      const chain = (n: number) =>
        Array.from({ length: n }, (_, i) =>
          line(`A${i + 1}`, i === 0 ? 'none' : `A${i}`, `src/a${i + 1}.ts`),
        );
      const lines17 = [...chain(16), line('INT', 'A16', Y)];
      const r = plan('A:#1', lines17);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('invalid: 17 phases, at most 16');
      const lines16 = [...chain(15), line('INT', 'A15', Y)];
      const fine = plan('A:#1', lines16);
      expect(fine.status, fine.stdout).toBe(0);
    },
    TIMEOUT,
  );

  it(
    '(e) INT must be the last phase (misplaced or missing)',
    () => {
      const misplaced = plan('A:#1', [
        line('A1', 'none', X),
        line('INT', 'A1', Y),
        line('A2', 'INT', Z),
      ]);
      expect(misplaced.status).toBe(1);
      expect(misplaced.stdout).toContain('invalid: INT is not the last phase');
      const missing = plan('A:#1', [line('A1', 'none', X), line('A2', 'A1', Y)]);
      expect(missing.status).toBe(1);
      expect(missing.stdout).toContain('invalid: the last phase is not INT');
    },
    TIMEOUT,
  );

  it(
    '(f) a code must start with a declared letter followed by digits',
    () => {
      const r = plan('A:#1,B:#2', [
        line('A1', 'none', X),
        line('C1', 'A1', Y),
        line('B', 'C1', Z),
        line('P1', 'B', W),
        line('INT', 'P1', 'src/model/index.ts'),
      ]);
      expect(r.status).toBe(1);
      for (const code of ['C1', 'B', 'P1']) {
        expect(r.stdout).toContain(
          `invalid: ${code} does not start with a declared workstream letter followed by digits`,
        );
      }
      expect(r.stdout).not.toContain('invalid: A1 does not');
      expect(r.stdout).not.toContain('invalid: INT does not');
    },
    TIMEOUT,
  );

  it(
    '(g) the phases of one workstream form a chain; two unchained ones that share a citation are rejected, each violation on its own line',
    () => {
      const r = plan('A:#1', [
        line('A1', 'none', `${X},${Y}`),
        line('A2', 'none', `${X},${Z}`),
        line('INT', 'A1,A2', W),
      ]);
      expect(r.status).toBe(1);
      const out = r.stdout.split('\n');
      expect(out).toContain(
        'invalid: A2 is not after A1, the previous phase of workstream A',
      );
      expect(out).toContain(
        `invalid: A1 and A2 share ${X}: put one in the other's After`,
      );
      // Unchained but with no shared citation: still the chain line only.
      const chainOnly = plan('A:#1', [
        line('A1', 'none', Y),
        line('A2', 'none', Z),
        line('INT', 'A1,A2', W),
      ]);
      expect(chainOnly.stdout.trim().split('\n')).toEqual([
        'invalid: A2 is not after A1, the previous phase of workstream A',
      ]);
    },
    TIMEOUT,
  );

  it(
    '(h) a malformed --streams value gives one invalid: line per violation (letter, issue, repeats)',
    () => {
      const lines = [line('A1', 'none', X), line('INT', 'A1', Y)];
      const cases: [string, string[]][] = [
        ['A:#1,A:#2', ['invalid: workstream A is repeated']],
        ['A:#1,B:#1', ['invalid: issue #1 is in two workstreams']],
        ['A:#1,I:#2', ["invalid: malformed workstream 'I:#2'"]],
        ['A:1', ["invalid: malformed workstream 'A:1'"]],
        [
          'A:#1,A:#2,Z:#3',
          ['invalid: workstream A is repeated', "invalid: malformed workstream 'Z:#3'"],
        ],
      ];
      for (const [streams, expected] of cases) {
        const r = plan(streams, lines);
        expect(r.status, streams).toBe(1);
        for (const e of expected) expect(r.stdout, streams).toContain(e);
      }
    },
    TIMEOUT,
  );

  it(
    '(i) the help text documents --streams',
    () => {
      const help = run(['phase-plan', '--help']).stdout.replace(/\s+/g, ' ');
      expect(help).toContain('--streams');
      expect(help).toContain('INT');
    },
    TIMEOUT,
  );
});

describe('painel.py ficha check with streams= (DL1)', () => {
  const GOOD = 'A1:#10:high:-,B1:#11:high:-,A2:#12:high:A1,INT:#13:high:A2+B1';

  it(
    '(j) a valid delivery ficha is complete; a ficha without streams= is an ordinary stage, whatever its codes',
    () => {
      ok('row', dir, '#1', 'title=Delivery', `plan=${ficha(GOOD)}`);
      ok(
        'row',
        dir,
        '#2',
        'title=Ordinary',
        `plan=${ficha('A1:#10:high:-,B1:#11:high:-,A9:#12:high:A1+B1', null)}`,
      );
      expect(rowLine('#1')).not.toContain('ficha incompleta');
      expect(rowLine('#2')).not.toContain('ficha incompleta');
    },
    TIMEOUT,
  );

  it(
    '(k) a malformed streams= is ficha incompleta (streams)',
    () => {
      const bad = [
        '?',
        '',
        'A:#1,A:#2',
        'A:#1,B:#1',
        'A:1',
        'I:#1',
        'A:#1,B:#2,C:#3,D:#4,E:#5,F:#6,G:#7',
      ];
      bad.forEach((streams, i) => {
        ok('row', dir, `#${i + 1}`, `title=T${i}`, `plan=${ficha(GOOD, streams)}`);
      });
      const out = ok('show', dir);
      bad.forEach((streams, i) => {
        const l = out
          .split('\n')
          .filter((x) => x.includes(`#${i + 1} `) && x.includes('ficha incompleta'))
          .join('\n');
        expect(l, `streams=${streams}`).toMatch(/ficha incompleta \([^)]*streams[^)]*\)/);
      });
    },
    TIMEOUT,
  );

  it(
    '(l) with streams= the fases are checked by the delivery rules: undeclared letter, INT not last, chain broken, INT not after all, too many phases',
    () => {
      const badFases = [
        'A1:#10:high:-,C1:#11:high:A1,INT:#13:high:C1', // C is undeclared
        'A1:#10:high:-,INT:#13:high:A1,A2:#12:high:INT', // INT not last
        'A1:#10:high:-,A2:#11:high:-,INT:#13:high:A1+A2', // A2 not after A1
        'A1:#10:high:-,B1:#11:high:-,INT:#13:high:A1', // INT not after B1
        'A1:#10:high:-,A2:#11:high:A1', // no INT
      ];
      badFases.forEach((f, i) => {
        ok('row', dir, `#${i + 1}`, `title=T${i}`, `plan=${ficha(f)}`);
      });
      const chain = Array.from(
        { length: 16 },
        (_, i) => `A${i + 1}:#${i + 10}:high:${i === 0 ? '-' : `A${i}`}`,
      );
      ok(
        'row',
        dir,
        '#9',
        'title=T9',
        `plan=${ficha([...chain, 'INT:#99:high:A16'].join(','))}`,
      );
      const out = ok('show', dir);
      for (const n of [1, 2, 3, 4, 5, 9]) {
        const l = out
          .split('\n')
          .filter((x) => x.includes(`#${n} `) && x.includes('ficha incompleta'))
          .join('\n');
        expect(l, `row #${n}`).toMatch(/ficha incompleta \([^)]*fases[^)]*\)/);
      }
    },
    TIMEOUT,
  );
});

describe('painel.py phases_to_start for a delivery (DL1)', () => {
  const THREE =
    'A1:#20:high:-,B1:#21:high:-,C1:#22:high:-,A2:#23:high:A1,INT:#24:high:A2+B1+C1';
  const STREAMS3 = 'A:#1,B:#2,C:#3';

  function begin(streams: string | null, paralelo: number, slots?: number) {
    const args = ['start', dir, '--paralelo', String(paralelo)];
    if (slots !== undefined) args.push('--phase-slots', String(slots));
    ok(...args);
    ok('row', dir, '#7', 'title=Delivery', `plan=${ficha(THREE, streams)}`);
    return ok('row', dir, '#7', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
  }

  it(
    '(m) a delivery with 3 workstreams opens 3 phases at once when the queue cap allows',
    () => {
      const out = begin(STREAMS3, 2, 2); // cap = 2 x 2 = 4
      expect(lineOf(out, 'phases to start:')).toBe('phases to start: #7 A1, B1, C1');
    },
    TIMEOUT,
  );

  it(
    '(n) and fewer when it does not (queue cap paralelo x phase-slots)',
    () => {
      const out = begin(STREAMS3, 1, 2); // cap = 1 x 2 = 2
      expect(lineOf(out, 'phases to start:')).toBe('phases to start: #7 A1, B1');
      ok('phase', dir, '#7', 'A1=open');
      // A1 is open: the cap leaves room for one more (2 - 1), and A has no ready phase.
      expect(lineOf(ok('show', dir), 'phases to start:')).toBe('phases to start: #7 B1');
    },
    TIMEOUT,
  );

  it(
    '(o) an ordinary row with the same codes keeps phase-slots: at most 2 at once',
    () => {
      const out = begin(null, 3, 2);
      expect(lineOf(out, 'phases to start:')).toBe('phases to start: #7 A1, B1');
    },
    TIMEOUT,
  );

  it(
    '(p) the next phase of a workstream opens as soon as its After is merged, while the others stay open; INT opens alone at the end',
    () => {
      begin(STREAMS3, 3, 2); // cap = 6
      for (const c of ['A1', 'B1', 'C1']) ok('phase', dir, '#7', `${c}=open`);
      expect(lineOf(ok('show', dir), 'phases to start:')).toBe('phases to start: none');
      const afterA1 = ok('phase', dir, '#7', 'A1=ok');
      expect(lineOf(afterA1, 'phases to start:')).toBe('phases to start: #7 A2');
      ok('phase', dir, '#7', 'A2=open');
      ok('phase', dir, '#7', 'A2=ok');
      ok('phase', dir, '#7', 'B1=ok');
      expect(lineOf(ok('show', dir), 'phases to start:')).toBe('phases to start: none');
      const last = ok('phase', dir, '#7', 'C1=ok');
      expect(lineOf(last, 'phases to start:')).toBe('phases to start: #7 INT');
    },
    TIMEOUT,
  );

  it(
    '(q) a delivery row with a malformed streams= opens nothing (the ficha is incomplete)',
    () => {
      const out = begin('A:#1,A:#2', 3, 3);
      expect(lineOf(out, 'phases to start:')).toBe('');
    },
    TIMEOUT,
  );
});

describe('painel.py delivery review fixes (DL1)', () => {
  it(
    '(s) a declared workstream with no phase is rejected, by phase-plan and by the ficha check',
    () => {
      const r = plan('A:#1,B:#2', [line('A1', 'none', X), line('INT', 'A1', Y)]);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('invalid: workstream B has no phase');
      ok('row', dir, '#1', 'title=T', `plan=${ficha('A1:#10:high:-,INT:#11:high:A1')}`);
      expect(rowLine('#1')).toMatch(/ficha incompleta \([^)]*fases[^)]*\)/);
    },
    TIMEOUT,
  );

  it(
    '(t) a delivery ficha without explicit After parts is strict: a stage move with INT still todo is refused',
    () => {
      ok('start', dir, '--paralelo', '3');
      ok(
        'row',
        dir,
        '#7',
        'title=D',
        `plan=${ficha('A1:#10:high,B1:#11:high,INT:#12:high')}`,
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      for (const c of ['A1', 'B1']) {
        ok('phase', dir, '#7', `${c}=open`);
        ok('phase', dir, '#7', `${c}=ok`);
      }
      const r = run(['row', dir, '#7', 'stage=Testador']);
      expect(r.status).not.toBe(0);
    },
    TIMEOUT,
  );

  it(
    '(u) a malformed --streams prints only its own invalid: lines',
    () => {
      const r = plan('A:1', [line('A1', 'none', X), line('INT', 'A1', Y)]);
      expect(r.status).toBe(1);
      expect(r.stdout.trim().split('\n')).toEqual([
        "invalid: malformed workstream 'A:1' (expected <letter A-H>:#<issue>)",
      ]);
    },
    TIMEOUT,
  );
});

describe('painel.py helpers for streams= (DL1)', () => {
  it(
    '(r) plan_streams reads the field: absent is None, malformed is an empty list, valid is (letter, issue) in order',
    () => {
      const py = `
import importlib.util
spec = importlib.util.spec_from_file_location('painel', '${SCRIPT}')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
print(m.plan_streams('dep=nenhuma | fases=A1:#1:high'))
print(m.plan_streams('dep=nenhuma | streams=A:#4557,B:#4150 | fases=A1:#1:high'))
print(m.plan_streams('dep=nenhuma | streams=A:#1,A:#2'))
print(m.plan_streams('dep=nenhuma | streams=?'))
`;
      const out = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
      expect(out.stdout.trim().split('\n')).toEqual([
        'None',
        "[('A', '#4557'), ('B', '#4150')]",
        '[]',
        '[]',
      ]);
    },
    TIMEOUT,
  );
});
