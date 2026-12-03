// @vitest-environment node
// Phase CT2 (stage #3015, absorbed #3676): a stage `esperando dono` with a phase still open keeps its stage slot, and the queue's totals
// (`paralelo` stage slots, `paralelo` x phase slots phase sessions) hold over a table of states. Real `painel.py` runs in temporary folders.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-03T10:00:00Z';
const TIMEOUT = 30_000;
const NA = 'n\u00e3o';
const RUNNING = 'em andamento';
const WAITS_OWNER = 'esperando dono';
const FAILED = 'falhou';
const WAITS_DELIVERY = 'esperando entrega';

type Row = Record<string, unknown>;

let dir = '';

function run(args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], { encoding: 'utf8' });
}

function ok(...args: string[]): string {
  const r = run(args);
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function ficha(file: string, fases: string): string {
  return `dep=nenhuma | nivel=impact: low | mcp=${NA} | schema=${NA} | formato=${NA} | toca=${file} | fases=${fases}`;
}

// P1 first, then P2 and P3 in parallel after it.
const FAN = 'P1:#1:high:-,P2:#2:high:P1,P3:#3:high:P1';

/** A started stage in `Fases` with `open` phases (P2, P3) open after P1 merged, in the given status. */
function started(issue: string, file: string, status: string, open: number) {
  ok(
    'row',
    dir,
    issue,
    `title=Stage ${issue}`,
    `plan=${ficha(file, FAN)}`,
    `status=${RUNNING}`,
    'stage=Fases',
    `started=${NOW}`,
  );
  const codes = ['P2', 'P3'].slice(0, open).map((c) => `${c}=open`);
  ok('phase', dir, issue, 'P1=ok', ...codes);
  if (status !== RUNNING) ok('row', dir, issue, `status=${status}`);
}

/** A stage that finished its phases and waits for its holders: `row` refuses to write `cedo` by hand, so the file is patched. */
function waitsDelivery(issue: string, file: string) {
  started(issue, file, RUNNING, 0);
  ok('phase', dir, issue, 'P2=ok', 'P3=ok');
  const queueFile = path.join(dir, 'queue.json');
  const rows = JSON.parse(readFileSync(queueFile, 'utf8')) as Row[];
  const target = rows.find((r) => r.issue === issue);
  if (target) Object.assign(target, { status: WAITS_DELIVERY, cedo: '#99' });
  writeFileSync(queueFile, JSON.stringify(rows, null, 1));
}

function candidate(issue: string, file: string) {
  ok('row', dir, issue, `title=Stage ${issue}`, `plan=${ficha(file, FAN)}`);
}

function show(): string {
  return ok('show', dir);
}

function line(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

/** The `vagas:` line of `show` without its prefix: `Vagas k/N \u00b7 <reason of each candidate>`. */
function vagas(out = show()): string {
  return line(out, 'vagas: ').slice('vagas: '.length);
}

/** `k` of `Vagas k/N`. */
function taken(out = show()): number {
  const m = /^Vagas (\d+)\/(\d+)/.exec(vagas(out));
  return m ? Number(m[1]) : -1;
}

function startNow(text: string): string[] {
  const value = line(text, 'começar agora: ').slice('começar agora: '.length);
  return value === 'nenhuma' ? [] : value.split(' ').filter(Boolean);
}

/** The open phase items listed by `phases to start:` (`#12 P2, P3; #14 all merged`). */
function phasesToStart(text: string): number {
  const value = line(text, 'phases to start: ').slice('phases to start: '.length);
  if (!value || value === 'none') return 0;
  return value
    .split('; ')
    .map((part) => part.split(' ').slice(1).join(' '))
    .filter((codes) => codes !== 'all merged')
    .reduce((sum, codes) => sum + codes.split(', ').length, 0);
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-owner-wait-slot-'));
  ok('init', dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py — an esperando dono stage with an open phase keeps its slot (CT2)', () => {
  it(
    '(c) the #3676 case: stage A waits for the owner with P2 open, keeps Vagas 1/1 and B gets vagas cheias; B starts when P2 is ok',
    () => {
      ok('start', dir, '--paralelo', '1');
      started('#10', 'src/a.ts', WAITS_OWNER, 1);
      candidate('#20', 'src/b.ts');
      expect(vagas()).toBe('Vagas 1/1 · #20 vagas cheias');
      expect(startNow(show())).toEqual([]);
      ok('phase', dir, '#10', 'P2=ok');
      expect(vagas()).toBe('Vagas 0/1 · #20 começa');
      expect(startNow(show())).toEqual(['#20']);
    },
    TIMEOUT,
  );

  it(
    'a row esperando dono with no open item (merge asked of the owner) still frees its slot',
    () => {
      ok('start', dir, '--paralelo', '1');
      started('#10', 'src/a.ts', WAITS_OWNER, 0);
      candidate('#20', 'src/b.ts');
      expect(vagas()).toBe('Vagas 0/1 · #20 começa');
      expect(startNow(show())).toEqual(['#20']);
    },
    TIMEOUT,
  );

  it(
    'falhou and esperando entrega rows keep today’s accounting: they never take a slot',
    () => {
      ok('start', dir, '--paralelo', '2');
      started('#10', 'src/a.ts', FAILED, 1);
      expect(taken()).toBe(0);
      waitsDelivery('#11', 'src/c.ts');
      expect(taken()).toBe(0);
      candidate('#20', 'src/b.ts');
      candidate('#21', 'src/d.ts');
      expect(startNow(show())).toEqual(['#20', '#21']);
    },
    TIMEOUT,
  );

  it(
    'an em andamento stage still takes its slot, and the slot is back when its status changes',
    () => {
      ok('start', dir, '--paralelo', '1');
      started('#10', 'src/a.ts', RUNNING, 1);
      candidate('#20', 'src/b.ts');
      expect(taken()).toBe(1);
      ok('row', dir, '#10', `status=${WAITS_OWNER}`);
      expect(taken()).toBe(1);
      ok('phase', dir, '#10', 'P2=ok');
      expect(taken()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'the Vagas k/N of show, of meta.vagas and of the README fallback agree',
    () => {
      ok('start', dir, '--paralelo', '2');
      started('#10', 'src/a.ts', WAITS_OWNER, 2);
      started('#11', 'src/c.ts', RUNNING, 0);
      candidate('#20', 'src/b.ts');
      const out = show();
      expect(line(out, 'vagas: ')).toBe('vagas: Vagas 2/2 · #20 vagas cheias');
      // Drop the written note so the README rebuilds the line from `paralelo` (the `format_slots_md` fallback).
      const file = path.join(dir, 'meta.json');
      const data = JSON.parse(readFileSync(file, 'utf8')) as Row[];
      delete data[0]?.vagas;
      delete data[0]?.vagasItens;
      writeFileSync(file, JSON.stringify(data, null, 1));
      const readme = path.join(dir, 'README.md');
      ok('render-md', dir, '--out', readme);
      expect(readFileSync(readme, 'utf8')).toContain('- **Slots:** Vagas 2/2');
    },
    TIMEOUT,
  );
});

// The table of states of decision 7: for every `paralelo` and phase-slots pair, rows in each status with 0 to 2 open items, and candidates
// with complete fichas. After each write the invariants (a) and (b) hold.
const STATUSES = [RUNNING, WAITS_OWNER, FAILED, WAITS_DELIVERY];

interface Spec {
  status: string;
  open: number;
}

/** Deterministic table: row `i` of scenario `s` takes status `(s + i) mod 4` and `(s + 2 * i) mod 3` open items (capped at the phase slots). */
function scenario(s: number, rows: number, slots: number): Spec[] {
  return Array.from({ length: rows }, (_, i) => {
    const status = STATUSES[(s + i) % STATUSES.length] ?? RUNNING;
    // `esperando entrega` waits for the plan phases: `row` refuses it with a phase open.
    const open = status === WAITS_DELIVERY ? 0 : Math.min((s + 2 * i) % 3, slots);
    return { status, open };
  });
}

function build(specs: Spec[], candidates: number) {
  specs.forEach((spec, i) => {
    const issue = `#${10 + i}`;
    const file = `src/s${i}.ts`;
    if (spec.status === WAITS_DELIVERY) {
      waitsDelivery(issue, file);
    } else {
      started(issue, file, spec.status, spec.open);
    }
  });
  for (let i = 0; i < candidates; i++) candidate(`#${50 + i}`, `src/c${i}.ts`);
}

describe('painel.py — the queue budget invariant (CT2, decision 7)', () => {
  for (const paralelo of [1, 2, 3]) {
    for (const slots of [1, 2, 3]) {
      it(
        `paralelo ${paralelo}, phase-slots ${slots}: stage slots and phase sessions never exceed the budget, over the table of states`,
        () => {
          let ran = 0;
          for (const s of [0, 1, 2, 3]) {
            const specs = scenario(s, Math.min(paralelo + 1, 3), slots);
            const existing = specs.reduce((sum, x) => sum + x.open, 0);
            const expectedTaken = specs.filter(
              (x) => x.status === RUNNING || (x.status === WAITS_OWNER && x.open > 0),
            ).length;
            // A state past the stage or the phase budget is not reachable (the queue never starts that many): skip it.
            if (existing > paralelo * slots || expectedTaken > paralelo) continue;
            ran += 1;
            ok('init', dir, '--force');
            ok(
              'start',
              dir,
              '--paralelo',
              String(paralelo),
              '--phase-slots',
              String(slots),
            );
            build(specs, 2);
            const out = show();
            const label = `scenario ${s}: ${JSON.stringify(specs)}`;
            // (a) open phase items of the started rows plus the items of `phases to start:`.
            expect(existing + phasesToStart(out), label).toBeLessThanOrEqual(
              paralelo * slots,
            );
            // (b) rows that take a slot plus `começar agora:`.
            expect(taken(out), label).toBe(expectedTaken);
            expect(taken(out) + startNow(out).length, label).toBeLessThanOrEqual(
              paralelo,
            );
          }
          expect(ran).toBeGreaterThanOrEqual(2);
        },
        TIMEOUT,
      );
    }
  }
});
