// @vitest-environment node
// Phase DL3 (stage #4639): merge-back between deliveries in `painel.py` — `start --merge-back` / `--file-hold`, the file hold that stops in that
// mode, the row fields `mainSeen` and `mainSync`, `bring main:` and the phases that wait for the sync. Temporary folders and `--now`, as
// `queueDelivery.test.ts`; the multi-queue case builds the store as `queueMultiSlots.test.ts` does.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-08T10:00:00Z';
const EXPIRES = '2026-12-09T10:00:00Z';
const TIMEOUT = 30_000;
const NO = 'n\u00e3o';
const SPEC = 'src/model/spec.ts';

let dir = '';

function runRaw(...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
}

function ok(...args: string[]): string {
  const r = runRaw(...args);
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function lineOf(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

function ficha(
  toca: string,
  o: { schema?: string; fases?: string; streams?: string } = {},
): string {
  return (
    `dep=nenhuma | nivel=impact: low | mcp=${NO} | schema=${o.schema ?? NO} | formato=${NO} | toca=${toca} | ` +
    (o.streams ? `streams=${o.streams} | ` : '') +
    `fases=${o.fases ?? 'P1:#11:high:-'} | testador=nenhum`
  );
}

type Row = Record<string, unknown>;

function rowOf(issue: string, folder = dir): Row {
  const queue = JSON.parse(
    readFileSync(path.join(folder, 'queue.json'), 'utf8'),
  ) as Row[];
  return queue.find((r) => r.issue === issue) ?? {};
}

function metaOf(folder = dir): Row {
  const meta = JSON.parse(readFileSync(path.join(folder, 'meta.json'), 'utf8')) as Row[];
  return meta[0] ?? {};
}

function addRow(issue: string, toca: string, ...extra: string[]) {
  ok('row', dir, issue, `title=Stage ${issue}`, `plan=${ficha(toca)}`, ...extra);
}

/** A stage that already reached `main`: a `conclu\u00edda` row with its ficha, recorded by `merged`. */
function mergeStage(issue: string, toca: string, folder = dir): string {
  ok(
    'row',
    folder,
    issue,
    `title=Merged ${issue}`,
    `plan=${ficha(toca)}`,
    'status=conclu\u00edda',
  );
  return ok('merged', folder, issue);
}

function begin(issue: string, toca: string, fases = 'P1:#11:high:-') {
  ok('row', dir, issue, `title=Stage ${issue}`, `plan=${ficha(toca, { fases })}`);
  ok('row', dir, issue, 'status=em andamento', `started=${NOW}`, 'stage=Fases');
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-merge-back-'));
  ok('init', dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py start --merge-back (DL3)', () => {
  it('records meta.mergeBack, keeps it on later start calls and --file-hold removes it', () => {
    ok('start', dir, '--paralelo', '3');
    expect(metaOf().mergeBack).toBeFalsy();
    ok('start', dir, '--merge-back');
    expect(metaOf().mergeBack).toBe(true);
    ok('start', dir, '--paralelo', '4');
    expect(metaOf().mergeBack).toBe(true);
    ok('start', dir, '--file-hold');
    expect(metaOf().mergeBack).toBeFalsy();
  });

  it('refuses --merge-back and --file-hold together', () => {
    const r = runRaw('start', dir, '--merge-back', '--file-hold');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('not allowed with');
  });
});

describe('painel.py slots in merge-back mode (DL3)', () => {
  it('without the flag a shared counted citation still holds the second stage (today\u2019s behavior)', () => {
    ok('start', dir, '--paralelo', '3');
    addRow('#1', SPEC);
    addRow('#2', SPEC);
    const show = ok('show', dir);
    expect(lineOf(show, 'vagas:')).toContain(`#2 arquivo ${SPEC} com #1`);
    expect(lineOf(show, 'come\u00e7ar agora:')).toBe('come\u00e7ar agora: #1');
  });

  it('with the flag two stages sharing src/model/spec.ts both start', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    addRow('#1', SPEC);
    addRow('#2', SPEC);
    const show = ok('show', dir);
    expect(lineOf(show, 'come\u00e7ar agora:')).toBe('come\u00e7ar agora: #1 #2');
    expect(lineOf(show, 'vagas:')).not.toContain('arquivo');
    expect(lineOf(show, 'check conflicts:')).toBe('check conflicts: none');
  });

  it('a started stage does not hold a later candidate on a shared file, a fast track and a delivery included', () => {
    ok('start', dir, '--paralelo', '4', '--merge-back');
    begin('#1', SPEC);
    ok('row', dir, '#3', 'title=Fast', 'kind=via-rapida', `plan=${ficha(SPEC)}`);
    ok(
      'row',
      dir,
      '#4',
      'title=Delivery',
      `plan=${ficha(SPEC, { streams: 'A:#41,B:#42', fases: 'A1:#51:high:-,B1:#52:high:-,INT:#53:high:A1+B1' })}`,
    );
    const show = ok('show', dir);
    const vagas = lineOf(show, 'vagas:');
    expect(vagas).not.toContain('arquivo');
    expect(lineOf(show, 'come\u00e7ar agora:')).toBe('come\u00e7ar agora: #3 #4');
  });

  it('still holds for dep, hold, an incomplete ficha (toca=? included) and the schema', () => {
    ok('start', dir, '--paralelo', '5', '--merge-back');
    begin('#1', SPEC);
    ok(
      'row',
      dir,
      '#2',
      'title=Dep',
      `plan=${ficha(SPEC).replace('dep=nenhuma', 'dep=#99')}`,
    );
    ok('row', dir, '#3', 'title=Hold', `plan=${ficha(SPEC)}`, 'hold=ordem do dono');
    ok('row', dir, '#4', 'title=Incomplete', `plan=${ficha('?')}`);
    ok(
      'row',
      dir,
      '#5',
      'title=Schema',
      `plan=${ficha('src/other.ts', { schema: 'sim' })}`,
    );
    const vagas = lineOf(ok('show', dir), 'vagas:');
    expect(vagas).toContain('#2 dep');
    expect(vagas).toContain('#3 ordem do dono');
    expect(vagas).toContain('#4 ficha incompleta');
    expect(vagas).toContain('#5 come\u00e7a');
    ok('row', dir, '#1', `plan=${ficha(SPEC, { schema: 'sim' })}`);
    expect(lineOf(ok('show', dir), 'vagas:')).toContain('#5 schema com #1');
  });

  it('an exclusive stage still drains the queue', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', 'src/a.ts');
    ok('row', dir, '#2', 'title=Excl', `plan=${ficha('src/b.ts')}`, 'exclusive=sim');
    const vagas = lineOf(ok('show', dir), 'vagas:');
    expect(vagas).toContain('#2 exclusiva');
    expect(lineOf(ok('show', dir), 'come\u00e7ar agora:')).toBe(
      'come\u00e7ar agora: nenhuma',
    );
  });

  it('the graph waves stop splitting on a shared file', () => {
    const waves = () =>
      (metaOf().grafoNos as { issue: string; onda: number }[]).map((n) => [
        n.issue,
        n.onda,
      ]);
    ok('start', dir, '--paralelo', '3');
    addRow('#1', SPEC);
    addRow('#2', SPEC);
    expect(waves()).toEqual([
      ['#1', 0],
      ['#2', 1],
    ]);
    ok('start', dir, '--merge-back');
    addRow('#3', 'src/c.ts'); // a write recomputes the graph
    expect(waves()).toEqual([
      ['#1', 0],
      ['#2', 0],
      ['#3', 0],
    ]);
  });
});

describe('painel.py mainSeen, mainSync and bring main: (DL3)', () => {
  it('mainSeen is set at start with the merged issues; nothing is written without the flag', () => {
    ok('start', dir, '--paralelo', '3');
    mergeStage('#8', 'src/zzz.ts');
    begin('#1', SPEC);
    expect(rowOf('#1').mainSeen ?? '').toBe('');
    expect(rowOf('#1').mainSync ?? '').toBe('');
    expect(lineOf(ok('show', dir), 'bring main:')).toBe('bring main: none');
    ok('start', dir, '--merge-back');
    mergeStage('#7', 'src/yyy.ts');
    begin('#2', SPEC);
    expect(rowOf('#2').mainSeen).toBe('#7 #8');
    expect(rowOf('#2').mainSync).toBe('');
  });

  it('a started row with no mainSeen takes the issues already merged when the flag turns on', () => {
    ok('start', dir, '--paralelo', '3');
    mergeStage('#8', SPEC);
    begin('#1', SPEC);
    ok('start', dir, '--merge-back');
    addRow('#2', 'src/b.ts'); // any write
    expect(rowOf('#1').mainSeen).toBe('#8');
    expect(rowOf('#1').mainSync).toBe('');
  });

  it('a newly merged issue that shares a counted citation goes into mainSync, the others into mainSeen', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', SPEC);
    begin('#2', 'src/b.ts');
    const merged = mergeStage('#9', SPEC);
    expect(lineOf(merged, 'bring main:')).toBe('bring main: #1 (#9)');
    expect(rowOf('#1').mainSync).toBe('#9');
    expect(rowOf('#1').mainSeen ?? '').not.toContain('#9');
    expect(rowOf('#2').mainSync).toBe('');
    expect(rowOf('#2').mainSeen).toBe('#9');
    expect(lineOf(ok('show', dir), 'bring main:')).toBe('bring main: #1 (#9)');
    // a second merged issue is added in order, and a repeated write does not duplicate it
    const again = mergeStage('#10', SPEC);
    expect(lineOf(again, 'bring main:')).toBe('bring main: #1 (#9, #10)');
    addRow('#6', 'src/c.ts');
    expect(rowOf('#1').mainSync).toBe('#9 #10');
  });

  it('an (append) marker keeps a merged issue out of mainSync, as it keeps a file hold off', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', SPEC);
    mergeStage('#9', `${SPEC} (append)`);
    expect(rowOf('#1').mainSync).toBe('');
    expect(rowOf('#1').mainSeen).toBe('#9');
  });

  it('apply and a lone row print bring main: when it is not none; a row does not print it when it is none', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', SPEC);
    expect(ok('row', dir, '#1', 'step=trabalhando', 'status=em andamento')).not.toContain(
      'bring main:',
    );
    mergeStage('#9', SPEC);
    expect(
      lineOf(
        ok('row', dir, '#1', 'step=trabalhando', 'status=em andamento'),
        'bring main:',
      ),
    ).toBe('bring main: #1 (#9)');
    const batch = path.join(dir, 'batch.txt');
    writeFileSync(batch, "row '#1' step=outra\n");
    expect(lineOf(ok('apply', dir, batch), 'bring main:')).toBe('bring main: #1 (#9)');
  });

  it('phases to start: lists nothing for the row while mainSync is not empty; SM<k>=ok moves it into mainSeen', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', SPEC);
    begin('#2', 'src/b.ts');
    const out = mergeStage('#9', SPEC);
    expect(lineOf(out, 'bring main:')).toBe('bring main: #1 (#9)');
    expect(lineOf(ok('show', dir), 'phases to start:')).toBe('phases to start: #2 P1');
    const phase = ok('phase', dir, '#1', 'SM1=ok');
    expect(rowOf('#1').mainSync).toBe('');
    expect(rowOf('#1').mainSeen).toBe('#9');
    expect(lineOf(phase, 'phases to start:')).toContain('#1 P1');
    expect(lineOf(ok('show', dir), 'bring main:')).toBe('bring main: none');
  });

  it('stage=Fechamento clears mainSync and the issues do not come back on the next write', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', SPEC);
    mergeStage('#9', SPEC);
    expect(rowOf('#1').mainSync).toBe('#9');
    ok('phase', dir, '#1', 'P1=ok');
    ok('row', dir, '#1', 'stage=Fechamento');
    expect(rowOf('#1').mainSync).toBe('');
    mergeStage('#10', SPEC); // the closing brings main in itself: a row in Fechamento collects nothing
    expect(rowOf('#1').mainSync).toBe('');
    expect(lineOf(ok('show', dir), 'bring main:')).toBe('bring main: none');
  });

  it('all merged is still reported for a row with mainSync (the closing brings main in)', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', SPEC);
    mergeStage('#9', SPEC);
    ok('phase', dir, '#1', 'P1=ok');
    expect(lineOf(ok('show', dir), 'phases to start:')).toBe(
      'phases to start: #1 all merged',
    );
  });

  it('--file-hold makes mainSync inert: phases start again and bring main: is none', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', SPEC);
    mergeStage('#9', SPEC);
    expect(lineOf(ok('show', dir), 'phases to start:')).toBe('phases to start: none');
    ok('start', dir, '--file-hold');
    const show = ok('show', dir);
    expect(lineOf(show, 'phases to start:')).toBe('phases to start: #1 P1');
    expect(lineOf(show, 'bring main:')).toBe('bring main: none');
  });

  it('a row created already started takes the merged issues as seen', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    mergeStage('#8', SPEC);
    ok(
      'row',
      dir,
      '#20',
      'title=Direct',
      `plan=${ficha(SPEC)}`,
      'status=em andamento',
      `started=${NOW}`,
      'stage=Fases',
    );
    expect(rowOf('#20').mainSeen).toBe('#8');
    expect(rowOf('#20').mainSync).toBe('');
  });

  it('mainSeen and mainSync are written by painel.py: by hand only empty', () => {
    ok('start', dir, '--paralelo', '3', '--merge-back');
    begin('#1', SPEC);
    expect(runRaw('row', dir, '#1', 'mainSync=#9').status).not.toBe(0);
    expect(runRaw('row', dir, '#1', 'mainSeen=#9').status).not.toBe(0);
    ok('row', dir, '#1', 'mainSync=');
  });
});

describe('painel.py merge-back across queues (DL3)', () => {
  let storeDir = '';
  let dirA = '';
  let dirB = '';
  let keyB = '';

  function reserve(queueKey: string, owner: string, issue: string) {
    const file = path.join(storeDir, 'reservations', `stage-${issue.slice(1)}.json`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        v: 1,
        issue,
        queue: queueKey,
        owner_login: owner,
        session: `sess-${queueKey}`,
        reserved_at: NOW,
        renewed_at: NOW,
        expires_at: EXPIRES,
      }),
    );
  }

  function add(
    queueKey: string,
    owner: string,
    folder: string,
    issue: string,
    toca: string,
    ...extra: string[]
  ) {
    reserve(queueKey, owner, issue);
    ok('row', folder, issue, `title=Stage ${issue}`, `plan=${ficha(toca)}`, ...extra);
  }

  beforeEach(() => {
    storeDir = path.join(dir, 'store');
    ok('init-store', storeDir);
    const added = ok('queue-add', storeDir, '--owner', 'maria', '--label', 'maria');
    keyB = /queue added: (q-[0-9a-f]{8})/.exec(added)?.[1] ?? '';
    dirA = path.join(storeDir, 'state');
    dirB = path.join(storeDir, 'queues', keyB, 'state');
    ok('start', dirA, '--paralelo', '3');
    ok('start', dirB, '--paralelo', '3');
  });

  it('a candidate is compared with started rows of other queues by its own queue mode', () => {
    add(
      keyB,
      'maria',
      dirB,
      '#101',
      SPEC,
      'status=em andamento',
      `started=${NOW}`,
      'stage=Fases',
    );
    add('default', 'fabianofranca', dirA, '#201', SPEC);
    expect(lineOf(ok('show', dirA), 'vagas:')).toContain(
      `#201 arquivo ${SPEC} com #101 (queue maria)`,
    );
    ok('start', dirA, '--merge-back');
    expect(lineOf(ok('show', dirA), 'come\u00e7ar agora:')).toBe(
      'come\u00e7ar agora: #201',
    );
    // queue B stays in file-hold mode: its candidate still waits for A's started row
    ok('row', dirB, '#101', 'status=conclu\u00edda');
    add(
      'default',
      'fabianofranca',
      dirA,
      '#201',
      SPEC,
      'status=em andamento',
      `started=${NOW}`,
      'stage=Fases',
    );
    add(keyB, 'maria', dirB, '#102', SPEC);
    expect(lineOf(ok('show', dirB), 'vagas:')).toContain(`#102 arquivo ${SPEC} com #201`);
  });

  it('a stage merged in another queue goes into mainSync of a started row that shares a citation', () => {
    ok('start', dirA, '--merge-back');
    add(
      'default',
      'fabianofranca',
      dirA,
      '#201',
      SPEC,
      'status=em andamento',
      `started=${NOW}`,
      'stage=Fases',
    );
    add(keyB, 'maria', dirB, '#101', SPEC, 'status=conclu\u00edda');
    ok('merged', dirB, '#101');
    expect(rowOf('#201', dirA).mainSync ?? '').toBe('');
    addRow2(dirA, '#202', 'src/other.ts'); // the next write of queue A reads the merged issues of every queue
    expect(rowOf('#201', dirA).mainSync).toBe('#101');
    expect(lineOf(ok('show', dirA), 'bring main:')).toBe('bring main: #201 (#101)');
  });

  it('start --merge-back on a queue already in the mode does not mark a pending merged issue as seen', () => {
    ok('start', dirA, '--merge-back');
    add(
      'default',
      'fabianofranca',
      dirA,
      '#201',
      SPEC,
      'status=em andamento',
      `started=${NOW}`,
      'stage=Fases',
    );
    add(keyB, 'maria', dirB, '#101', SPEC, 'status=conclu\u00edda');
    ok('merged', dirB, '#101');
    ok('start', dirA, '--merge-back'); // a successor coordinator repeats the call
    expect(rowOf('#201', dirA).mainSync).toBe('#101');
    expect(rowOf('#201', dirA).mainSeen ?? '').not.toContain('#101');
  });

  function addRow2(folder: string, issue: string, toca: string) {
    reserve('default', 'fabianofranca', issue);
    ok('row', folder, issue, `title=Stage ${issue}`, `plan=${ficha(toca)}`);
  }
});
