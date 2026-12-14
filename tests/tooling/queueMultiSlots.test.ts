// @vitest-environment node
// Phase MQ4 (stage #4476, issue #4547): Slot rules across all registered queues
// (files, `(append)`, `APPEND_ONLY`, `pair`, `formato=`, schema, exclusive, early start,
// `dep=`), `pair` and `conflito --pasta` across queues, and `show`'s `other queues:` line.
import { painel } from '../support/painel';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendOnlyList } from '../support/appendOnly';

const NOW = '2026-12-07T12:00:00Z';
const EXPIRES = '2026-12-08T12:00:00Z';
const SUBPROCESS_TIMEOUT = 30_000;

type JsonObj = Record<string, unknown>;

let root = '';

function runRaw(...args: string[]) {
  const r = painel(['--now', NOW, ...args]);
  return { status: r.code, stdout: r.out, stderr: r.err };
}

function run(...args: string[]): string {
  const res = runRaw(...args);
  if (res.status !== 0) {
    throw new Error(
      `painel.py ${args.join(' ')} failed (${res.status}): ${res.stderr}${res.stdout}`,
    );
  }
  return res.stdout;
}

function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function writeJson(filePath: string, data: unknown) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function line(text: string, prefix: string): string {
  return text.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

function extractAddedKey(stdout: string): string {
  const match = /^queue added: (q-[0-9a-f]{8}) \(/m.exec(stdout);
  expect(match?.[1], `unexpected queue-add output: ${stdout}`).toBeDefined();
  return match?.[1] ?? '';
}

type FichaOpts = {
  dep?: string;
  schema?: string;
  formato?: string | null;
};

const NO = 'n\u00e3o';

function ficha(toca: string, o: FichaOpts = {}): string {
  const parts = [
    `dep=${o.dep ?? 'nenhuma'}`,
    'nivel=impact: low',
    `mcp=${NO}`,
    `schema=${o.schema ?? NO}`,
  ];
  if (o.formato !== null) parts.push(`formato=${o.formato ?? NO}`);
  parts.push(`toca=${toca}`, 'fases=X1:#1:high');
  return parts.join(' | ');
}

interface MultiStore {
  storeDir: string;
  dirA: string;
  dirB: string;
  keyB: string;
}

function reserve(storeDir: string, queueKey: string, ownerLogin: string, issue: string) {
  const num = issue.replace(/^#/, '');
  writeJson(path.join(storeDir, 'reservations', `stage-${num}.json`), {
    v: 1,
    issue,
    queue: queueKey,
    owner_login: ownerLogin,
    session: `sess-${queueKey}`,
    reserved_at: NOW,
    renewed_at: NOW,
    expires_at: EXPIRES,
  });
}

function createTwoQueueStore(
  name = 'store',
  opts: { ownerB?: string; labelB?: string; paraleloA?: string; paraleloB?: string } = {},
): MultiStore {
  const storeDir = path.join(root, name);
  run('init-store', storeDir);
  const ownerB = opts.ownerB ?? 'maria';
  const labelB = opts.labelB ?? 'maria';
  const added = run('queue-add', storeDir, '--owner', ownerB, '--label', labelB);
  const keyB = extractAddedKey(added);
  const dirA = path.join(storeDir, 'state');
  const dirB = path.join(storeDir, 'queues', keyB, 'state');
  run('start', dirA, '--paralelo', opts.paraleloA ?? '3');
  run('start', dirB, '--paralelo', opts.paraleloB ?? '3');
  return { storeDir, dirA, dirB, keyB };
}

function addStage(
  storeDir: string,
  queueKey: string,
  ownerLogin: string,
  stateDir: string,
  issue: string,
  toca: string,
  o: FichaOpts = {},
  ...extra: string[]
) {
  reserve(storeDir, queueKey, ownerLogin, issue);
  run('row', stateDir, issue, `title=Stage ${issue}`, `plan=${ficha(toca, o)}`, ...extra);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'multi-slots-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('painel.py — multi-queue slot rules (MQ4, #4547)', () => {
  it(
    'decision 22: shared citation holds with (queue <label>); (append), APPEND_ONLY and free pair release it; other queue takes no slot or quota',
    () => {
      const { storeDir, dirA, dirB, keyB } = createTwoQueueStore('d22', {
        paraleloA: '1',
      });
      const appendOnlyCite = appendOnlyList()[0] ?? 'src/i18n/en-US.ts';

      // Queue B has two started stages: #101 (src/a.ts) and #102 (src/b.ts)
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#101',
        `src/a.ts, src/c.ts, ${appendOnlyCite}`,
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#102',
        'src/b.ts',
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );

      // Queue A candidate #201 shares src/a.ts -> held with (queue maria), Vagas stays 0/1
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#201', 'src/a.ts');
      const show1 = run('show', dirA);
      expect(line(show1, 'vagas:')).toContain('Vagas 0/1');
      expect(line(show1, 'vagas:')).toContain(
        '#201 arquivo src/a.ts com #101 (queue maria)',
      );
      expect(line(show1, 'começar agora:')).toBe('começar agora: nenhuma');

      // Queue A candidate #202 touches only an APPEND_ONLY citation + an (append) citation of #101 -> starts immediately
      addStage(
        storeDir,
        'default',
        'fabianofranca',
        dirA,
        '#202',
        `${appendOnlyCite}, src/c.ts (append)`,
      );
      const show2 = run('show', dirA);
      expect(line(show2, 'vagas:')).toContain('Vagas 0/1');
      expect(line(show2, 'começar agora:')).toBe('começar agora: #202');

      // Remove #202 from starting by holding it, then test `pair` free release on #201 vs #101
      run('row', dirA, '#202', 'hold=pausada pelo dono');
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#203', 'src/a.ts');
      run('pair', dirA, '#201', '#101', 'free=src/a.ts', 'evidence=different sections');
      const show3 = run('show', dirA);
      expect(line(show3, 'começar agora:')).toBe('começar agora: #201');
      // Third stage #203 sharing src/a.ts is still held by #101 (queue maria)
      expect(line(show3, 'vagas:')).toContain(
        '#203 arquivo src/a.ts com #101 (queue maria)',
      );

      // Quota hold in queue B stays per queue (semantic neighbor #4514): does not hold queue A
      const quotaReading = JSON.stringify({
        status: 'allowed_warning',
        rateLimitType: 'seven_day',
        resetsAt: 1796652000,
      });
      // The stage hold is opt-in (decision 3 of #4514).
      const queueCfg = path.join(storeDir, 'config', 'queue.json');
      const cfg = existsSync(queueCfg)
        ? (JSON.parse(readFileSync(queueCfg, 'utf8')) as Record<string, unknown>)
        : {};
      writeJson(queueCfg, { ...cfg, quota_stage_hold: true });
      run('quota', dirB, quotaReading);
      addStage(storeDir, keyB, 'maria', dirB, '#103', 'src/z.ts');
      expect(line(run('show', dirB), 'vagas:')).toContain('#103 quota hold until');
      expect(line(run('show', dirA), 'começar agora:')).toBe('começar agora: #201');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'decision 22: schema changes and formato= families wait across queues with (queue <label>)',
    () => {
      const { storeDir, dirA, dirB, keyB } = createTwoQueueStore('schema-fmt');

      // Queue B has started #101 changing schema=v31 (different file)
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#101',
        'src/schema-b.ts',
        { schema: 'v31' },
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      // Queue A has candidate #201 changing schema=v31
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#201', 'src/schema-a.ts', {
        schema: 'v31',
      });
      const showSchema = run('show', dirA);
      expect(line(showSchema, 'vagas:')).toContain('#201 schema com #101 (queue maria)');
      expect(line(showSchema, 'começar agora:')).toBe('começar agora: nenhuma');

      // Queue B has eligible holder #102 in Testador with formato=spec and src/f.ts
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#102',
        'src/f.ts',
        { formato: 'spec' },
        'status=em andamento',
        `started=${NOW}`,
        'stage=Testador',
      );
      // Queue A candidate #202 shares src/f.ts and formato=spec -> format_block holds it with (queue maria)
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#202', 'src/f.ts', {
        formato: 'spec',
      });
      const showFmt = run('show', dirA);
      expect(line(showFmt, 'vagas:')).toContain(
        '#202 arquivo src/f.ts com #102 (queue maria)',
      );
      expect(line(showFmt, 'começar agora:')).toBe('começar agora: nenhuma');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'decision 23: early start against another queue holder, pode sincronizar on concluída/merged, and dep= on concluída of another queue',
    () => {
      const { storeDir, dirA, dirB, keyB } = createTwoQueueStore('early-dep');

      // Eligible holders in queue B (`Testador`, `Correção`, `Fechamento`) open `começa cedo` for queue A
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#101',
        'src/shared.ts',
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Testador',
      );
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#201', 'src/shared.ts');
      for (const stage of ['Testador', 'Correção', 'Fechamento']) {
        run('row', dirB, '#101', `stage=${stage}`);
        const out = run('show', dirA);
        expect(line(out, 'vagas:')).toContain(`#201 ${'começa cedo'}`);
        expect(line(out, 'vagas:')).toContain('#101');
        expect(line(out, 'começar agora:')).toBe('começar agora: #201 (cedo: #101)');
      }

      // Full early-start lifecycle: #201 starts early in queue A while #101 is in Fechamento in queue B
      run('row', dirA, '#201', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
      run('phase', dirA, '#201', 'X1=ok');
      run('row', dirA, '#201', 'status=esperando entrega');

      const waitingOut = run('show', dirA);
      expect(line(waitingOut, 'esperando merge para testar:')).toBe(
        'esperando merge para testar: #201 (espera #101)',
      );
      expect(line(waitingOut, 'pode sincronizar:')).toBe('pode sincronizar: nenhuma');

      // Once #101 is `concluída` in queue B, `pode sincronizar:` lists #201
      run('row', dirB, '#101', 'status=concluída');
      const syncOut = run('show', dirA);
      expect(line(syncOut, 'esperando merge para testar:')).toBe(
        'esperando merge para testar: nenhuma',
      );
      expect(line(syncOut, 'pode sincronizar:')).toBe(
        'pode sincronizar: #201 (#101 mesclada)',
      );

      // A `dep=` on a `concluída` row of queue B counts as merged
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#202', 'src/other.ts', {
        dep: '#101',
      });
      const depOut = run('show', dirA);
      expect(line(depOut, 'começar agora:')).toBe('começar agora: #202');

      // Also verify merged in queue B's meta.merged resolves pode sincronizar
      const subMerged = createTwoQueueStore('early-merged');
      addStage(
        subMerged.storeDir,
        subMerged.keyB,
        'maria',
        subMerged.dirB,
        '#301',
        'src/m.ts',
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fechamento',
      );
      addStage(
        subMerged.storeDir,
        'default',
        'fabianofranca',
        subMerged.dirA,
        '#302',
        'src/m.ts',
      );
      run(
        'row',
        subMerged.dirA,
        '#302',
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      run('phase', subMerged.dirA, '#302', 'X1=ok');
      run('row', subMerged.dirA, '#302', 'status=esperando entrega');
      run('merged', subMerged.dirB, '#301');
      expect(line(run('show', subMerged.dirA), 'pode sincronizar:')).toBe(
        'pode sincronizar: #302 (#301 mesclada)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'decision 24: exclusive=sim guard for non-owner queue, drains all queues at front, starts only when all queues empty, holds all queues once started',
    () => {
      const { storeDir, dirA, dirB, keyB } = createTwoQueueStore('exclusive');

      // Non-repo-owner queue B cannot set exclusive=sim (exit 2)
      reserve(storeDir, keyB, 'maria', '#101');
      const denied = runRaw(
        'row',
        dirB,
        '#101',
        'title=Stage #101',
        `plan=${ficha('src/b.ts')}`,
        'exclusive=sim',
      );
      expect(denied.status).toBe(2);
      expect(denied.stderr).toContain("exclusive: only the repository owner's queues");

      // A second queue owned by the repository owner IS allowed to set exclusive=sim
      const addedOwner2 = run(
        'queue-add',
        storeDir,
        '--owner',
        'fabianofranca',
        '--label',
        'owner-two',
      );
      const keyOwner2 = extractAddedKey(addedOwner2);
      const dirOwner2 = path.join(storeDir, 'queues', keyOwner2, 'state');
      run('start', dirOwner2, '--paralelo', '2');
      reserve(storeDir, keyOwner2, 'fabianofranca', '#150');
      const allowed = runRaw(
        'row',
        dirOwner2,
        '#150',
        'title=Stage #150',
        `plan=${ficha('src/o2.ts')}`,
        'exclusive=sim',
      );
      expect(allowed.status, allowed.stderr).toBe(0);
      run('row', dirOwner2, '#150', 'exclusive=');

      // Queue B has started #101 and candidate #102
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#101',
        'src/b1.ts',
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      addStage(storeDir, keyB, 'maria', dirB, '#102', 'src/b2.ts');

      // Queue A (repo owner) adds exclusive #201 at its front
      addStage(
        storeDir,
        'default',
        'fabianofranca',
        dirA,
        '#201',
        'src/x.ts',
        {},
        'exclusive=sim',
      );

      // #201 waits because queue B has started #101
      const showA1 = run('show', dirA);
      expect(line(showA1, 'vagas:')).toContain('#201 exclusiva (espera a fila esvaziar)');
      expect(line(showA1, 'começar agora:')).toBe('começar agora: nenhuma');

      // Queue B's candidate #102 is held by #201 at the front of default
      const showB1 = run('show', dirB);
      expect(line(showB1, 'vagas:')).toContain(
        '#102 segurada para a exclusiva #201 (queue default)',
      );
      expect(line(showB1, 'começar agora:')).toBe('começar agora: nenhuma');

      // Once #101 finishes in queue B, #201 starts in queue A
      run('row', dirB, '#101', 'status=concluída');
      const showA2 = run('show', dirA);
      expect(line(showA2, 'começar agora:')).toBe('começar agora: #201');

      // Once #201 is started in queue A, it holds queue B's candidates
      run('row', dirA, '#201', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
      const showB2 = run('show', dirB);
      expect(line(showB2, 'vagas:')).toContain(
        '#102 exclusiva #201 em andamento (queue default)',
      );
      expect(line(showB2, 'começar agora:')).toBe('começar agora: nenhuma');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'decision 25: pair accepts another queue stage, conflito --pasta reports other queue conflicts, and show prints other queues:',
    () => {
      const { storeDir, dirA, dirB, keyB } = createTwoQueueStore('pair-conflito-show');

      // Initially no started stages in other queues -> `other queues: none`
      expect(line(run('show', dirA), 'other queues:')).toBe('other queues: none');

      // Start #101 and #102 in queue B
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#101',
        'src/a.ts',
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#102',
        'src/b.ts',
        {},
        'status=esperando dono',
        `started=${NOW}`,
        'stage=Fechamento',
      );

      // show on queue A prints `other queues: maria 2 started (#101, #102)`
      expect(line(run('show', dirA), 'other queues:')).toBe(
        'other queues: maria 2 started (#101, #102)',
      );

      // Add candidate #201 in queue A; pair '#201' '#101' succeeds and persists in queue A's meta
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#201', 'src/a.ts');
      const pairRes = runRaw(
        'pair',
        dirA,
        '#201',
        '#101',
        'free=src/a.ts',
        'evidence=disjoint',
      );
      expect(pairRes.status, pairRes.stderr).toBe(0);
      const metaA = readJson<JsonObj[]>(path.join(dirA, 'meta.json'))[0] ?? {};
      const conflictPairs = (metaA.conflictPairs ?? {}) as Record<string, JsonObj>;
      expect(conflictPairs['#101 #201']).toBeDefined();

      // `conflito --pasta` reports both local `começa agora` (#201 freed by pair) and queue B's started stages with `(queue maria)`
      const conf = runRaw('conflito', 'src/a.ts, src/b.ts', '--pasta', dirA);
      expect(conf.status).toBe(1);
      expect(conf.stdout.trim().split('\n')).toEqual([
        'conflito: src/a.ts com #201 (começa agora)',
        'conflito: src/a.ts com #101 (em andamento) (queue maria)',
        'conflito: src/b.ts com #102 (esperando dono) (queue maria)',
      ]);

      // No conflict -> `livre` (exit 0)
      const freeConf = runRaw('conflito', 'src/unrelated.ts', '--pasta', dirA);
      expect(freeConf.status).toBe(0);
      expect(freeConf.stdout).toBe('livre\n');

      // `pair` against a `concluída` stage in queue B is refused (exit 2)
      run('row', dirB, '#102', 'status=concluída');
      const closedPair = runRaw('pair', dirA, '#201', '#102', 'free=src/b.ts');
      expect(closedPair.status).toBe(2);
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'decision 32: without a registry or with only the default queue, vagas:, começar agora:, conflito and show stay identical',
    () => {
      // 1. Plain folder without a store or registry
      const plainDir = path.join(root, 'plain');
      run('init', plainDir);
      run('start', plainDir, '--paralelo', '2');
      run(
        'row',
        plainDir,
        '#1',
        'title=Stage #1',
        `plan=${ficha('src/a.ts')}`,
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      run('row', plainDir, '#2', 'title=Stage #2', `plan=${ficha('src/a.ts')}`);
      const plainShow = run('show', plainDir);
      expect(plainShow).not.toContain('other queues:');
      expect(line(plainShow, 'vagas:')).toBe(
        'vagas: Vagas 1/2 · #2 arquivo src/a.ts com #1 · nenhuma ready elegível',
      );
      expect(line(plainShow, 'começar agora:')).toBe('começar agora: nenhuma');
      const plainConf = runRaw('conflito', 'src/a.ts', '--pasta', plainDir);
      expect(plainConf.status).toBe(1);
      expect(plainConf.stdout).toBe('conflito: src/a.ts com #1 (em andamento)\n');

      // 2. Store with a registry containing only the default queue
      const singleStore = path.join(root, 'single-store');
      run('init-store', singleStore);
      writeJson(path.join(singleStore, 'config', 'queues.json'), {
        queues: {
          default: {
            owner_login: 'fabianofranca',
            label: 'default',
            folder: 'state',
          },
        },
      });
      const singleDir = path.join(singleStore, 'state');
      run('start', singleDir, '--paralelo', '2');
      addStage(
        singleStore,
        'default',
        'fabianofranca',
        singleDir,
        '#1',
        'src/a.ts',
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      addStage(singleStore, 'default', 'fabianofranca', singleDir, '#2', 'src/a.ts');
      const singleShow = run('show', singleDir);
      expect(singleShow).not.toContain('other queues:');
      expect(line(singleShow, 'vagas:')).toBe(
        'vagas: Vagas 1/2 · #2 arquivo src/a.ts com #1 · nenhuma ready elegível',
      );
      expect(line(singleShow, 'começar agora:')).toBe('começar agora: nenhuma');
      const singleConf = runRaw('conflito', 'src/a.ts', '--pasta', singleDir);
      expect(singleConf.status).toBe(1);
      expect(singleConf.stdout).toBe('conflito: src/a.ts com #1 (em andamento)\n');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'review finding 1: two repository-owner queues both with a front exclusive break ties deterministically without deadlock',
    () => {
      const { storeDir, dirA, dirB, keyB } = createTwoQueueStore('excl-tie', {
        ownerB: 'fabianofranca',
        labelB: 'owner-two',
      });
      addStage(
        storeDir,
        'default',
        'fabianofranca',
        dirA,
        '#201',
        'src/x1.ts',
        {},
        'exclusive=sim',
      );
      addStage(
        storeDir,
        keyB,
        'fabianofranca',
        dirB,
        '#150',
        'src/x2.ts',
        {},
        'exclusive=sim',
      );

      // `default` precedes `owner-two` in `ordered_queue_keys` order: `default` wins and starts `#201`,
      // while `owner-two` holds `#150` for `#201 (queue default)`.
      expect(line(run('show', dirA), 'começar agora:')).toBe('começar agora: #201');
      const showB = run('show', dirB);
      expect(line(showB, 'vagas:')).toContain(
        '#150 segurada para a exclusiva #201 (queue default)',
      );
      expect(line(showB, 'começar agora:')).toBe('começar agora: nenhuma');
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'review finding 2: stale local recusada row does not shadow another queue live or concluída row in pair and holder_outcome',
    () => {
      const { storeDir, dirA, dirB, keyB } = createTwoQueueStore('stale-recusada');

      // Queue A previously had `#101` as `recusada` (released reservation), then Queue B took and started `#101`
      addStage(
        storeDir,
        'default',
        'fabianofranca',
        dirA,
        '#101',
        'src/a.ts',
        {},
        'status=recusada',
      );
      addStage(
        storeDir,
        keyB,
        'maria',
        dirB,
        '#101',
        'src/a.ts',
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Testador',
      );
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#201', 'src/a.ts');

      // `pair` in Queue A must see Queue B's open `#101`, not Queue A's stale `recusada` row
      const pairRes = runRaw(
        'pair',
        dirA,
        '#201',
        '#101',
        'real=src/a.ts',
        'evidence=same lines',
      );
      expect(pairRes.status, pairRes.stderr).toBe(0);

      // Early start `#201` in Queue A -> `esperando entrega` must wait on Queue B's live `#101`
      run('row', dirA, '#201', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
      run('phase', dirA, '#201', 'X1=ok');
      run('row', dirA, '#201', 'status=esperando entrega');

      const waitingOut = run('show', dirA);
      expect(line(waitingOut, 'esperando merge para testar:')).toBe(
        'esperando merge para testar: #201 (espera #101)',
      );
      expect(line(waitingOut, 'pode sincronizar:')).toBe('pode sincronizar: nenhuma');

      // Once Queue B finishes `#101`, `pode sincronizar:` reports `#101 mesclada` (not `recusada`)
      run('row', dirB, '#101', 'status=concluída');
      expect(line(run('show', dirA), 'pode sincronizar:')).toBe(
        'pode sincronizar: #201 (#101 mesclada)',
      );
    },
    SUBPROCESS_TIMEOUT,
  );

  it(
    'review finding 3: queue_graph graph_blockers honors other queues concluída/merged rows for dep= in meta.grafoNos',
    () => {
      const { storeDir, dirA, dirB, keyB } = createTwoQueueStore('graph-dep', {
        paraleloA: '1',
      });

      // Queue B finishes `#101`
      addStage(storeDir, keyB, 'maria', dirB, '#101', 'src/b.ts', {}, 'status=concluída');

      // Queue A has `#200` running (taking the only slot, so `#202` lands in wave >= 1 as `vagas cheias`)
      addStage(
        storeDir,
        'default',
        'fabianofranca',
        dirA,
        '#200',
        'src/a.ts',
        {},
        'status=em andamento',
        `started=${NOW}`,
        'stage=Fases',
      );
      addStage(storeDir, 'default', 'fabianofranca', dirA, '#202', 'src/c.ts', {
        dep: '#101',
      });

      const metaA = readJson<JsonObj[]>(path.join(dirA, 'meta.json'))[0] ?? {};
      const grafoNos = (metaA.grafoNos ?? []) as Array<Record<string, unknown>>;
      const node202 = grafoNos.find((n) => n.issue === '#202');
      expect(node202).toBeDefined();
      expect(String(node202?.motivo ?? '')).not.toContain('dep #101');
    },
    SUBPROCESS_TIMEOUT,
  );
});
