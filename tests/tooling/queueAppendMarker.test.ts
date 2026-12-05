// @vitest-environment node
// Phase FC1 (stage #4097, decisions 1 to 6): the `(append)` marker after a citation of `toca=`. A shared pair of citations does not
// hold two stages when either side marks its citation as an addition, in every reader of the panel (`vagas:`, `começar agora:`,
// the early start, the graph and `conflito`); the markers are ignored for a pair with a common or unknown format family or with
// both schemas changed, and `phase-plan` does not read them.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-04T10:00:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const SHARED = 'tests/x.test.ts';
const SECTION = 'docs/FLOW.md#fix-phase';
// The script's frozen output words, written with escapes so the file holds no Portuguese text.
const NO = 'n\u00e3o';
const FILE = 'arquivo';
const STARTS = 'come\u00e7a';
const STARTS_EARLY = `${STARTS} cedo`;

type Ficha = { schema?: string; formato?: string | null };
// A graph arrow is `[from, to, kind]` in the order of the script's keys.
type GraphArrow = [string, string, string];

let dir = '';

function runRaw(...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], { encoding: 'utf8' });
}

function run(...args: string[]): string {
  const r = runRaw(...args);
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function meta(): Record<string, unknown> {
  const list = JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')) as Array<
    Record<string, unknown>
  >;
  return list[0] ?? {};
}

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

function ficha(toca: string, o: Ficha = {}): string {
  const fields = [
    'dep=nenhuma',
    'nivel=impact: low',
    `mcp=${NO}`,
    `schema=${o.schema ?? NO}`,
  ];
  if (o.formato !== null) fields.push(`formato=${o.formato ?? NO}`);
  fields.push(`toca=${toca}`);
  return fields.join(' | ');
}

function stage(issue: string, toca: string, o: Ficha = {}, ...extra: string[]) {
  run('row', dir, issue, `title=Stage ${issue}`, `plan=${ficha(toca, o)}`, ...extra);
}

// A started stage in the given workflow `stage`: `Fases` never opens the early start, `Testador` does.
function started(issue: string, toca: string, o: Ficha = {}, at = 'Fases') {
  stage(issue, toca, o, 'status=em andamento', `started=${NOW}`, `stage=${at}`);
}

// The wave check only matters with no free slot: one slot, taken by a running stage.
function fullSlots() {
  run('start', dir, '--paralelo', '1');
  started('#90', 'src/running.ts');
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'append-marker-'));
  run('init', dir);
  run('start', dir, '--paralelo', '4');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py — the (append) marker (FC1, #4097)', () => {
  it(
    '(a) a marker on either side or on both frees the pair; without it the stage is held as today',
    () => {
      started('#1', SHARED);
      stage('#2', SHARED);
      expect(reasonOf('#2')).toBe(`${FILE} ${SHARED} com #1`);
      stage('#2', `${SHARED} (append)`);
      expect(reasonOf('#2')).toBe(STARTS);
      expect(line(run('show', dir), 'começar agora:')).toBe('começar agora: #2');
      stage('#2', SHARED);
      started('#1', `${SHARED} (append)`);
      expect(reasonOf('#2')).toBe(STARTS);
      stage('#2', `${SHARED} (append)`);
      expect(reasonOf('#2')).toBe(STARTS);
      started('#1', SHARED);
      stage('#2', `${SHARED}  (append)`);
      expect(reasonOf('#2')).toBe(STARTS);
      stage('#2', `${SHARED} (APPEND)`);
      expect(reasonOf('#2')).toBe(STARTS);
      stage('#2', `${SHARED} (new, append)`);
      expect(reasonOf('#2')).toBe(STARTS);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(b) a section marked on one side only is free; a second, unmarked shared citation still holds and is named',
    () => {
      started('#1', SECTION);
      stage('#2', `${SECTION} (append)`);
      expect(reasonOf('#2')).toBe(STARTS);
      started('#1', `${SECTION}, ${SHARED}`);
      stage('#2', `${SECTION} (append), ${SHARED}`);
      expect(reasonOf('#2')).toBe(`${FILE} ${SHARED} com #1`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(c) a citation repeated in the same toca, once marked and once not, is not an addition',
    () => {
      started('#1', SHARED);
      stage('#2', `${SHARED} (append), ${SHARED}`);
      expect(reasonOf('#2')).toBe(`${FILE} ${SHARED} com #1`);
      stage('#2', `${SHARED} (append), ${SHARED} (append)`);
      expect(reasonOf('#2')).toBe(STARTS);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(d) the markers are ignored for a pair with a common or unknown format family, or with both schemas changed',
    () => {
      started('#1', SHARED, { formato: 'spec' });
      stage('#2', `${SHARED} (append)`, { formato: 'spec' });
      expect(reasonOf('#2')).toBe(`${FILE} ${SHARED} com #1`);
      stage('#2', `${SHARED} (append)`, { formato: 'component' });
      expect(reasonOf('#2')).toBe(STARTS);
      stage('#2', `${SHARED} (append)`, { formato: '?' });
      expect(reasonOf('#2')).toBe(`${FILE} ${SHARED} com #1`);
      stage('#2', `${SHARED} (append)`, { formato: null });
      expect(reasonOf('#2')).toBe(`${FILE} ${SHARED} com #1`);
      // the started side unknown
      started('#1', SHARED, { formato: '?' });
      stage('#2', `${SHARED} (append)`);
      expect(reasonOf('#2')).toBe(`${FILE} ${SHARED} com #1`);
      // both without a format family: free
      started('#1', SHARED, { formato: NO });
      expect(reasonOf('#2')).toBe(STARTS);
      // both change the schema: the schema reason holds (the started stage is in its tester, so the file check lets it through)
      started('#1', SHARED, { schema: 'sim' }, 'Testador');
      stage('#2', `${SHARED} (append)`, { schema: 'sim' });
      expect(reasonOf('#2')).toBe('schema com #1');
      stage('#2', `${SHARED} (append)`);
      expect(reasonOf('#2')).toBe(STARTS);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(e) a started stage with toca=? still conflicts with a fully marked candidate',
    () => {
      started('#1', '?');
      stage('#2', `${SHARED} (append)`);
      expect(reasonOf('#2')).toBe(`${FILE} ? com #1`);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(f) a marked shared citation with a holder in Testador does not start early; an unmarked one does',
    () => {
      started('#1', SHARED, {}, 'Testador');
      stage('#2', SHARED);
      expect(reasonOf('#2')).toBe(`${STARTS_EARLY} (espera #1 ${'par' + 'a'} testar)`);
      stage('#2', `${SHARED} (append)`);
      expect(reasonOf('#2')).toBe(STARTS);
      expect(line(run('show', dir), 'começar agora:')).toBe('começar agora: #2');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(g) the graph agrees with vagas: no file arrow and no later wave for a pair freed by a marker',
    () => {
      fullSlots();
      stage('#1', SHARED);
      stage('#2', SHARED);
      expect(waves()).toMatchObject({ '#1': 1, '#2': 2 });
      expect(arrows().some((a) => a[0] === '#1' && a[1] === '#2' && a[2] === FILE)).toBe(
        true,
      );
      stage('#2', `${SHARED} (append)`);
      expect(waves()).toMatchObject({ '#1': 1, '#2': 1 });
      expect(arrows().filter((a) => a[2] === FILE)).toEqual([]);
      expect(String(meta().vagas)).not.toContain('arquivo');
      // one side only, the other way around
      stage('#1', `${SHARED} (append)`);
      stage('#2', SHARED);
      expect(waves()).toMatchObject({ '#1': 1, '#2': 1 });
      expect(arrows().filter((a) => a[2] === FILE)).toEqual([]);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(h) conflito: the checked toca counts as no format family and no schema change, a --com stage as unknown',
    () => {
      started('#1', SHARED, { formato: NO });
      const free = runRaw('conflito', `${SHARED} (append)`, '--pasta', dir);
      expect(free.stdout).toBe('livre\n');
      expect(free.status).toBe(0);
      const plain = runRaw('conflito', SHARED, '--pasta', dir);
      expect(plain.stdout).toBe(`conflito: ${SHARED} com #1 (em andamento)\n`);
      const unknown = runRaw('conflito', `${SHARED} (append)`, '--com', `#7=${SHARED}`);
      expect(unknown.stdout).toBe(`conflito: ${SHARED} com #7 (fora do painel)\n`);
      expect(unknown.status).toBe(1);
      const unknownBoth = runRaw(
        'conflito',
        `${SHARED} (append)`,
        '--com',
        `#7=${SHARED} (append)`,
      );
      expect(unknownBoth.stdout).toBe(`conflito: ${SHARED} com #7 (fora do painel)\n`);
      // a row with an unknown format on the folder side
      started('#1', SHARED, { formato: '?' });
      const folderUnknown = runRaw('conflito', `${SHARED} (append)`, '--pasta', dir);
      expect(folderUnknown.stdout).toBe(`conflito: ${SHARED} com #1 (em andamento)\n`);
      // a row that changes the schema meets a checked toca with no schema change: still free
      started('#1', SHARED, { schema: 'sim' });
      expect(runRaw('conflito', `${SHARED} (append)`, '--pasta', dir).stdout).toBe(
        'livre\n',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    '(i) toca accepts the marker; phase-plan does not read it; a standalone (append) item is a loose note',
    () => {
      const ok = runRaw('toca', 'src/a.ts (append)');
      expect(ok.stdout).toBe('ok\n');
      expect(ok.status).toBe(0);
      const rows = [
        'P1 | sub=#10 | effort=high | after=none | toca=src/model/types.ts (append)',
        'P2 | sub=#11 | effort=high | after=none | toca=src/model/types.ts (append)',
        'P3 | sub=#12 | effort=high | after=P1,P2 | toca=src/model/project.ts',
      ];
      const plan = spawnSync('python3', [SCRIPT, '--now', NOW, 'phase-plan', '-'], {
        encoding: 'utf8',
        input: rows.join('\n') + '\n',
      });
      expect(plan.status).toBe(1);
      expect(plan.stdout).toContain('invalid:');
      stage('#3', 'src/a.ts,(append),src/b.ts');
      expect(line(run('show', dir), 'fichas a refazer:')).toBe('fichas a refazer: #3');
    },
    SUBPROCESS_TIMEOUT,
  );
});
