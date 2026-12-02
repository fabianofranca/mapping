// @vitest-environment node
// Phase PP1 (stage #3536): the phase graph in the ficha (`fases=` fourth part), `phase-plan`, `REGENERATED` and `--phase-slots`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-02T10:00:00Z';
const TIMEOUT = 30_000;

type Row = Record<string, unknown>;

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

function plan(lines: string[]) {
  return run(['phase-plan', '-'], lines.join('\n') + '\n');
}

const A = 'src/model/types.ts';
const B = 'src/model/project.ts';
const C = 'src/model/layers.ts';
const D = 'src/model/nature.ts';

function line(code: string, after: string, toca: string, effort = 'high', sub = '#10') {
  return `${code} | sub=${sub} | effort=${effort} | after=${after} | toca=${toca}`;
}

function meta(): Row {
  return (
    (JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')) as Row[])[0] ?? {}
  );
}

function show(): string {
  return ok('show', dir);
}

function ficha(fases: string): string {
  return `dep=nenhuma | toca=a.ts | formato=n\u00e3o | fases=${fases}`;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-phase-graph-'));
  ok('init', dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py — the phase graph in the ficha (PP1)', () => {
  it(
    '(a) a ficha without fourth parts: each phase is after the previous one',
    () => {
      const r = plan([line('P1', 'none', A), line('P2', 'P1', B), line('P3', 'P2', C)]);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('fases=P1:#10:high:-,P2:#10:high:P1,P3:#10:high:P2');
      // The reading of a ficha with only three parts: after the previous (the first: none).
      ok('row', dir, '#1', `plan=${ficha('P1:#1:high,P2:#2:high,P3:#3:medium')}`);
      expect(show()).not.toContain('ficha incompleta');
      const py = `
import sys, importlib.util
spec = importlib.util.spec_from_file_location('painel', '${SCRIPT}')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
print(m.plan_phase_after('dep=nenhuma | fases=P1:#1:high,P2:#2:high,P3:#3:medium'))
`;
      const out = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
      expect(out.stdout.trim()).toBe("{'P1': [], 'P2': ['P1'], 'P3': ['P2']}");
    },
    TIMEOUT,
  );

  it(
    '(b) explicit fourth parts are read as written, and the first three parts read as before',
    () => {
      const py = `
import importlib.util
spec = importlib.util.spec_from_file_location('painel', '${SCRIPT}')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
p = 'dep=nenhuma | fases=P1:#1:high:-,P2:#2:medium:P1,P3:#3:low:P1,P4:#4:high:P2+P3'
print(m.plan_phase_after(p))
print(m.parse_plan_phases(p))
print(m.plan_phase_codes(p))
`;
      const out = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
      const [after, parsed, codes] = out.stdout.trim().split('\n');
      expect(after).toBe("{'P1': [], 'P2': ['P1'], 'P3': ['P1'], 'P4': ['P2', 'P3']}");
      expect(parsed).toBe(
        "[('P1', '#1', 'high'), ('P2', '#2', 'medium'), ('P3', '#3', 'low'), ('P4', '#4', 'high')]",
      );
      expect(codes).toBe("['P1', 'P2', 'P3', 'P4']");
    },
    TIMEOUT,
  );

  it(
    '(c) a fourth part naming an unknown code, the phase itself or a later code makes the ficha incomplete',
    () => {
      ok('row', dir, '#1', `plan=${ficha('P1:#1:high:-,P2:#2:high:PX')}`);
      ok('row', dir, '#2', `plan=${ficha('P1:#1:high:-,P2:#2:high:P2')}`);
      ok('row', dir, '#3', `plan=${ficha('P1:#1:high:P2,P2:#2:high:-')}`);
      ok('row', dir, '#4', `plan=${ficha('P1:#1:high:-,P2:#2:high:P1')}`);
      const out = show();
      for (const n of ['#1', '#2', '#3']) {
        expect(out).toMatch(
          new RegExp(`${n}[^\\n]*ficha incompleta \\([^)]*fases[^)]*\\)`),
        );
      }
      const refazer = /fichas a refazer: ([^\n]*)/.exec(out)?.[1] ?? '';
      expect(refazer).toContain('#1');
      expect(refazer).toContain('#2');
      expect(refazer).toContain('#3');
      expect(refazer).not.toContain('#4');
    },
    TIMEOUT,
  );

  it(
    '(d) phase-plan on a valid plan prints ok and the fases= line with every fourth part',
    () => {
      const r = plan([
        line('P1', 'none', A, 'high', '#10'),
        line('P2', 'P1', B, 'medium', '#11'),
        line('P3', 'P1', C, 'low', '#12'),
        line('P4', 'P2,P3', D, 'high', '#13'),
      ]);
      expect(r.status).toBe(0);
      expect(r.stdout.split('\n')).toEqual([
        'ok',
        'fases=P1:#10:high:-,P2:#11:medium:P1,P3:#12:low:P1,P4:#13:high:P2+P3',
        '',
      ]);
    },
    TIMEOUT,
  );

  it(
    '(e) phase-plan invalid cases give their invalid: line and exit 1',
    () => {
      const cases: [string[], string][] = [
        [
          [line('P1', 'P2', A), line('P2', 'P1', B)],
          'invalid: P1 is after P2, a later phase',
        ],
        [[line('P1', 'none', A), line('P1', 'none', B)], 'invalid: P1 is repeated'],
        [[line('P1', 'none', A), line('1x', 'P1', B)], "invalid: malformed code '1x'"],
        [
          [line('P1', 'none', A, 'ultra'), line('P2', 'P1', B)],
          "invalid: P1 has an unknown effort 'ultra'",
        ],
        [
          [line('P1', 'none', A), line('P2', 'none', B), line('P3', 'P1', C)],
          'invalid: P3 (last) is not after P2',
        ],
        [
          [line('P1', 'none', 'docs/FLOW.md#no-such-section'), line('P2', 'P1', B)],
          'invalid: P1 toca',
        ],
        [
          [line('P1', 'none', 'changelog/parallel-phases.md'), line('P2', 'P1', B)],
          'invalid: P1 toca',
        ],
        [
          [
            line('P1', 'none', A),
            line('P2', 'P1', B),
            line('P3', 'P1', A + ',' + C),
            line('P4', 'P2,P3', D),
          ],
          `invalid: P1 and P3 share`,
        ],
      ];
      // the last case: P1 and P3 are after each other (P3 after P1), so it is valid; use two independent ones instead
      cases[cases.length - 1] = [
        [
          line('P1', 'none', D),
          line('P2', 'P1', B),
          line('P3', 'P1', B + ',' + C),
          line('P4', 'P2,P3', A),
        ],
        `invalid: P2 and P3 share ${B}: put one in the other's After`,
      ];
      for (const [lines, expected] of cases) {
        const r = plan(lines);
        expect(r.status, lines.join('\n')).toBe(1);
        expect(r.stdout).toContain(expected);
        expect(r.stdout).not.toMatch(/^ok$/m);
      }
    },
    TIMEOUT,
  );

  it(
    '(f) only a REGENERATED file, an APPEND_ONLY citation or the epic records shared: ok; a real file: invalid',
    () => {
      const shared = (cite: string) =>
        plan([
          line('P1', 'none', A),
          line('P2', 'P1', `${B},${cite}`),
          line('P3', 'P1', `${C},${cite}`),
          line('P4', 'P2,P3', D),
        ]);
      for (const cite of [
        'public/guide/index.html',
        'examples/full-example.zip',
        'src/i18n/en-US.ts',
        'changelog/parallel-phases.md',
      ]) {
        const r = shared(cite);
        expect(r.status, cite).toBe(0);
        expect(r.stdout.split('\n')[0]).toBe('ok');
      }
      const bad = shared('src/model/index.ts');
      expect(bad.status).toBe(1);
      expect(bad.stdout).toContain('invalid: P2 and P3 share src/model/index.ts');
    },
    TIMEOUT,
  );

  it(
    '(g) a malformed input line is a usage error: exit 2, nothing on stdout',
    () => {
      for (const bad of [
        'P1 | sub=#1 | effort=high | after=none',
        'P1 | sub=#1 | effort=high | after=none | tocaX=a',
        'P1 sub=#1',
      ]) {
        const r = plan([bad]);
        expect(r.status).toBe(2);
        expect(r.stdout).toBe('');
      }
      expect(plan([]).status).toBe(2);
    },
    TIMEOUT,
  );

  it(
    '(h) start --phase-slots writes meta.phaseSlots; refused below 1; the default stays 2',
    () => {
      ok('start', dir);
      expect(meta().phaseSlots).toBeUndefined();
      ok('start', dir, '--phase-slots', '3');
      expect(meta().phaseSlots).toBe(3);
      ok('start', dir);
      expect(meta().phaseSlots).toBe(3);
      const r = run(['start', dir, '--phase-slots', '0']);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('--phase-slots must be an integer from 1');
      expect(meta().phaseSlots).toBe(3);
      const py = `
import importlib.util
spec = importlib.util.spec_from_file_location('painel', '${SCRIPT}')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
print(m.DEFAULT_PHASE_SLOTS)
`;
      expect(spawnSync('python3', ['-c', py], { encoding: 'utf8' }).stdout.trim()).toBe(
        '2',
      );
    },
    TIMEOUT,
  );

  it(
    '(i) phase-plan is refused inside apply; its --help lists every REGENERATED file',
    () => {
      const f = path.join(dir, 'batch.txt');
      writeFileSync(f, `phase-plan x\n`);
      const r = run(['apply', dir, f]);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('`phase-plan` não entra no lote');
      const help = run(['phase-plan', '--help']).stdout.replace(/\s+/g, ' ');
      for (const file of [
        'public/guide/index.html',
        'examples/full-example.zip',
        'examples/proposal-components.zip',
        'examples/proposal-example.zip',
        'examples/suggestions-kotlin.zip',
        'examples/material3-compose.zip',
      ]) {
        expect(help).toContain(file);
      }
    },
    TIMEOUT,
  );
});
