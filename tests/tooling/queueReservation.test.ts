// @vitest-environment node
// Phase MQ3 (stage #4476, issue #4546): Stage reservation (`take`, `renew`,
// `drop`, `reservations`), 24 h TTL (`stage_reservation_ttl_hours`), row guard,
// `show` lines, and README `Reservations` section.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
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

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-07T12:00:00Z';
const SUBPROCESS_TIMEOUT = 30_000;

type JsonObj = Record<string, unknown>;

let root = '';

function runPainelWithNow(nowIso: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', nowIso, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function runPainel(...args: string[]) {
  return runPainelWithNow(NOW, ...args);
}

function runPainelAsync(
  nowIso: string,
  ...args: string[]
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn('python3', [SCRIPT, '--now', nowIso, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('close', (code) => resolve({ status: code, stdout, stderr }));
  });
}

function runPainelWithInput(input: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    input,
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  }).trim();
}

function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function writeJson(filePath: string, data: unknown) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function extractAddedKey(stdout: string): string {
  const match = /^queue added: (q-[0-9a-f]{8}) \(/m.exec(stdout);
  expect(match?.[1], `unexpected queue-add output: ${stdout}`).toBeDefined();
  return match?.[1] ?? '';
}

function mustKey(keys: string[], idx: number): string {
  const key = keys[idx];
  expect(key).toBeDefined();
  return key ?? '';
}

function queueStateDir(cloneDir: string, queueKey: string): string {
  return queueKey === 'default'
    ? path.join(cloneDir, 'state')
    : path.join(cloneDir, 'queues', queueKey, 'state');
}

function commitAndPush(cloneDir: string, message: string) {
  git(cloneDir, 'add', '-A');
  git(cloneDir, 'commit', '-m', message);
  git(cloneDir, 'push', 'origin', 'main');
}

function createBareAndClones(opts?: {
  guestQueues?: { owner: string; label: string }[];
  stageReservationTtlHours?: number;
}) {
  const tag = String(Math.random()).slice(2, 8);
  const bare = path.join(root, `origin-${tag}.git`);
  const seed = path.join(root, `seed-${tag}`);
  const cloneA = path.join(root, `clone-a-${tag}`);
  const cloneB = path.join(root, `clone-b-${tag}`);

  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--bare', bare], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', seed], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  git(seed, 'config', 'user.name', 'Test Agent');
  git(seed, 'config', 'user.email', 'test@example.com');
  git(seed, 'remote', 'add', 'origin', bare);

  const initRes = runPainel('init-store', seed);
  expect(initRes.status, initRes.stderr).toBe(0);

  if (opts?.stageReservationTtlHours !== undefined) {
    const qCfgPath = path.join(seed, 'config', 'queue.json');
    const qCfg = readJson<JsonObj>(qCfgPath);
    qCfg.stage_reservation_ttl_hours = opts.stageReservationTtlHours;
    writeJson(qCfgPath, qCfg);
  }

  const keys: string[] = [];
  for (const gq of opts?.guestQueues ?? []) {
    const addRes = runPainel('queue-add', seed, '--owner', gq.owner, '--label', gq.label);
    expect(addRes.status, addRes.stderr).toBe(0);
    keys.push(extractAddedKey(addRes.stdout));
  }

  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'chore: initial store');
  git(seed, 'push', '-u', 'origin', 'main');

  for (const cloneDir of [cloneA, cloneB]) {
    execFileSync('git', ['clone', '--branch', 'main', bare, cloneDir], {
      encoding: 'utf8',
      timeout: SUBPROCESS_TIMEOUT,
    });
    git(cloneDir, 'config', 'user.name', 'Test Agent');
    git(cloneDir, 'config', 'user.email', 'test@example.com');
  }

  return { bare, cloneA, cloneB, keys };
}

describe(
  'painel.py stage reservation (MQ3, #4546)',
  { timeout: SUBPROCESS_TIMEOUT },
  () => {
    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), 'mapping-mq3-'));
    });

    afterEach(() => {
      if (root && existsSync(root)) {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('takes a stage, writes decision 15 fields, pushes cleanly, and refuses dirty, unpushed, or apply', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
      });
      const mariaKey = mustKey(keys, 0);
      const defaultState = queueStateDir(cloneA, 'default');
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      const res = runPainel('take', defaultState, '#101', '--session', 'sess-d1');
      expect(res.status, res.stderr).toBe(0);
      expect(res.stdout.trim()).toBe('reserved: #101 until 2026-12-08T12:00:00Z');

      const resPath = path.join(cloneA, 'reservations', 'stage-101.json');
      expect(existsSync(resPath)).toBe(true);
      expect(readJson<JsonObj>(resPath)).toEqual({
        v: 1,
        issue: '#101',
        queue: 'default',
        owner_login: 'fabianofranca',
        session: 'sess-d1',
        reserved_at: NOW,
        renewed_at: NOW,
        expires_at: '2026-12-08T12:00:00Z',
      });

      // Verify pushed to remote by pulling in cloneB
      git(cloneB, 'pull', '--rebase', 'origin', 'main');
      expect(
        readJson<JsonObj>(path.join(cloneB, 'reservations', 'stage-101.json')),
      ).toEqual(readJson<JsonObj>(resPath));

      // Dirty checkout is refused (exit 2)
      writeFileSync(path.join(cloneB, 'dirty.txt'), 'uncommitted\n', 'utf8');
      const dirtyRes = runPainel('take', mariaStateB, '#102', '--session', 'sess-m1');
      expect(dirtyRes.status).toBe(2);
      expect(dirtyRes.stderr).toContain('uncommitted');
      rmSync(path.join(cloneB, 'dirty.txt'));

      // Unpushed commit is refused (exit 2)
      writeFileSync(path.join(cloneB, 'unpushed.txt'), 'local\n', 'utf8');
      git(cloneB, 'add', 'unpushed.txt');
      git(cloneB, 'commit', '-m', 'local commit');
      const unpushedRes = runPainel('take', mariaStateB, '#102', '--session', 'sess-m1');
      expect(unpushedRes.status).toBe(2);
      expect(unpushedRes.stderr).toContain('unpushed');

      // Refused inside `apply` (exit 2)
      const applyRes = runPainelWithInput(
        "take '#103' --session sess-d1\n",
        'apply',
        defaultState,
        '-',
      );
      expect(applyRes.status).toBe(2);
      expect(applyRes.stderr).toContain('take');
    });

    it('resolves the race when two clones take the same issue from the same commit so first push wins and loser resets to remote', async () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
      });
      const mariaKey = mustKey(keys, 0);
      const stateA = queueStateDir(cloneA, 'default');
      const stateB = queueStateDir(cloneB, mariaKey);

      const [resA, resB] = await Promise.all([
        runPainelAsync(NOW, 'take', stateA, '#200', '--session', 'sess-d1'),
        runPainelAsync(NOW, 'take', stateB, '#200', '--session', 'sess-m1'),
      ]);

      const codes = [resA.status, resB.status].sort();
      expect(codes).toEqual([0, 1]);

      const winnerIsA = resA.status === 0;
      const winnerRes = winnerIsA ? resA : resB;
      const loserRes = winnerIsA ? resB : resA;
      const loserClone = winnerIsA ? cloneB : cloneA;
      const winnerLabel = winnerIsA ? 'default' : 'maria';
      const winnerLogin = winnerIsA ? 'fabianofranca' : 'maria';
      const winnerKey = winnerIsA ? 'default' : mariaKey;

      expect(winnerRes.stdout.trim()).toBe('reserved: #200 until 2026-12-08T12:00:00Z');
      expect(loserRes.stdout.trim()).toBe(
        `taken: #200 by queue ${winnerLabel} (@${winnerLogin}) until 12:00Z`,
      );
      expect(git(loserClone, 'rev-parse', 'HEAD')).toBe(
        git(loserClone, 'rev-parse', 'origin/main'),
      );
      expect(git(loserClone, 'status', '--porcelain')).toBe('');
      expect(
        readJson<JsonObj>(path.join(loserClone, 'reservations', 'stage-200.json')).queue,
      ).toBe(winnerKey);
    });

    it('refuses non-final rows of another queue, renews own live reservation, supports multiple issues, and separates two queues of the same login', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [
          { owner: 'maria', label: 'maria' },
          { owner: 'fabianofranca', label: 'fab-2' },
        ],
      });
      const mariaKey = mustKey(keys, 0);
      const fab2Key = mustKey(keys, 1);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const fab2StateA = queueStateDir(cloneA, fab2Key);
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Seed a legacy non-final row (#301) in maria's queue without a reservation file
      writeJson(path.join(mariaStateB, 'queue.json'), [
        {
          issue: '#301',
          order: 1,
          title: 'Legacy stage',
          kind: 'etapa',
          status: 'aguardando',
          stage: '',
          started: '',
          ended: '',
          pr: '',
          step: '',
          child: '',
          childAt: '',
          wait: '',
          waitChild: '',
          ciWait: '',
          ciWaitAt: '',
          hold: '',
          plan: '',
          phases: '',
          phasesTotal: 0,
          phasesDone: 0,
          cedo: '',
          freed: '',
          sessions: [],
          toolPin: '',
          review: '',
        },
      ]);
      commitAndPush(cloneB, 'seed legacy row #301');

      // Default queue tries to take #301 -> refused because it is a non-final row of queue maria
      const rowTaken = runPainel('take', defaultStateA, '#301', '--session', 'sess-d1');
      expect(rowTaken.status).toBe(1);
      expect(rowTaken.stdout.trim()).toBe('taken: #301 is a row of queue maria');

      // Multi-issue take: #302 free, #301 refused -> reserves #302, exits 1
      const multiPartial = runPainel(
        'take',
        defaultStateA,
        '#302',
        '#301',
        '--session',
        'sess-d1',
      );
      expect(multiPartial.status).toBe(1);
      expect(multiPartial.stdout).toContain('reserved: #302 until 2026-12-08T12:00:00Z');
      expect(multiPartial.stdout).toContain('taken: #301 is a row of queue maria');
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-302.json'))).toBe(true);

      // Multi-issue take: #303 and #304 both free -> exit 0
      const multiAll = runPainel(
        'take',
        defaultStateA,
        '#303',
        '#304',
        '--session',
        'sess-d1',
      );
      expect(multiAll.status, multiAll.stderr).toBe(0);
      expect(multiAll.stdout).toContain('reserved: #303 until 2026-12-08T12:00:00Z');
      expect(multiAll.stdout).toContain('reserved: #304 until 2026-12-08T12:00:00Z');

      // Taking own live reservation renews it (keeps reserved_at, updates renewed_at and expires_at)
      const later = '2026-12-07T15:00:00Z';
      const ownRenew = runPainelWithNow(
        later,
        'take',
        defaultStateA,
        '#302',
        '--session',
        'sess-d2',
      );
      expect(ownRenew.status, ownRenew.stderr).toBe(0);
      expect(ownRenew.stdout.trim()).toBe('reserved: #302 until 2026-12-08T15:00:00Z');
      const renewedData = readJson<JsonObj>(
        path.join(cloneA, 'reservations', 'stage-302.json'),
      );
      expect(renewedData.reserved_at).toBe(NOW);
      expect(renewedData.renewed_at).toBe(later);
      expect(renewedData.expires_at).toBe('2026-12-08T15:00:00Z');
      expect(renewedData.session).toBe('sess-d2');

      // Two queues of the same login (default and fab-2, both @fabianofranca) are separate queues
      const sameLoginConflict = runPainelWithNow(
        later,
        'take',
        fab2StateA,
        '#302',
        '--session',
        'sess-f2',
      );
      expect(sameLoginConflict.status).toBe(1);
      expect(sameLoginConflict.stdout.trim()).toBe(
        'taken: #302 by queue default (@fabianofranca) until 15:00Z',
      );
    });

    it('validates stage_reservation_ttl_hours, expires not-started reservations past TTL, and never expires started rows (falhou included)', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
        stageReservationTtlHours: 6,
      });
      const mariaKey = mustKey(keys, 0);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Config validation rejects invalid stage_reservation_ttl_hours (0, -1, bool, string)
      const qCfgPath = path.join(cloneA, 'config', 'queue.json');
      const origCfg = readJson<JsonObj>(qCfgPath);
      for (const bad of [0, -2, true, '24', 1.5]) {
        writeJson(qCfgPath, { ...origCfg, stage_reservation_ttl_hours: bad });
        const check = runPainel('config-check', cloneA);
        expect(check.status).toBe(1);
        expect(check.stdout).toContain(
          'invalid: config/queue.json: stage_reservation_ttl_hours — must be an integer >= 1',
        );
      }
      writeJson(qCfgPath, origCfg);
      expect(runPainel('config-check', cloneA).status).toBe(0);

      // Default takes #401 (will remain not-started), #402 (started), #403 (falhou with started)
      expect(
        runPainelWithNow(
          '2026-12-07T12:00:00Z',
          'take',
          defaultStateA,
          '#401',
          '#402',
          '#403',
          '--session',
          'sess-d1',
        ).status,
      ).toBe(0);
      expect(
        readJson<JsonObj>(path.join(cloneA, 'reservations', 'stage-401.json')).expires_at,
      ).toBe('2026-12-07T18:00:00Z');

      // Add rows: #401 aguardando (not started), #402 em andamento (started), #403 falhou (started)
      expect(
        runPainel('row', defaultStateA, '#401', 'title=Waiting', 'kind=etapa').status,
      ).toBe(0);
      expect(
        runPainel(
          'row',
          defaultStateA,
          '#402',
          'title=Running',
          'kind=etapa',
          'status=em andamento',
          `started=${NOW}`,
        ).status,
      ).toBe(0);
      expect(
        runPainel(
          'row',
          defaultStateA,
          '#403',
          'title=Failed',
          'kind=etapa',
          'status=falhou',
          `started=${NOW}`,
        ).status,
      ).toBe(0);
      commitAndPush(cloneA, 'add rows 401-403');

      // At 18:01Z (past 6h TTL): #401 is free for maria, while #402 and #403 never expire
      const afterTtl = '2026-12-07T18:01:00Z';
      const takeExpired = runPainelWithNow(
        afterTtl,
        'take',
        mariaStateB,
        '#401',
        '--session',
        'sess-m1',
      );
      expect(takeExpired.status, takeExpired.stderr).toBe(0);
      expect(takeExpired.stdout.trim()).toBe('reserved: #401 until 2026-12-08T00:01:00Z');

      const takeStarted = runPainelWithNow(
        '2026-12-10T12:00:00Z',
        'take',
        mariaStateB,
        '#402',
        '#403',
        '--session',
        'sess-m1',
      );
      expect(takeStarted.status).toBe(1);
      expect(takeStarted.stdout).toContain(
        'taken: #402 by queue default (@fabianofranca) until 18:00Z',
      );
      expect(takeStarted.stdout).toContain(
        'taken: #403 by queue default (@fabianofranca) until 18:00Z',
      );
    });

    it('renew refreshes own reservations in one commit, re-takes expired unclaimed ones, removes lost not-started rows with log, and deletes concluída/recusada reservations', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
        stageReservationTtlHours: 6,
      });
      const mariaKey = mustKey(keys, 0);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Default takes #501 (will stay expired & unclaimed), #502 (will expire and be taken by maria),
      // #503 (`concluída`), #504 (`recusada`), #505 (`falhou` - stays)
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'take',
          defaultStateA,
          '#501',
          '#502',
          '#503',
          '#504',
          '#505',
          '--session',
          'sess-d1',
        ).status,
      ).toBe(0);

      for (const [issue, pairs] of [
        ['#501', ['title=Unclaimed expired', 'kind=etapa']],
        ['#502', ['title=Lost stage', 'kind=etapa']],
        [
          '#503',
          [
            'title=Done stage',
            'kind=etapa',
            'status=concluída',
            'started=2026-12-07T10:00:00Z',
          ],
        ],
        ['#504', ['title=Refused stage', 'kind=etapa', 'status=recusada']],
        [
          '#505',
          [
            'title=Failed stage',
            'kind=etapa',
            'status=falhou',
            'started=2026-12-07T10:00:00Z',
          ],
        ],
      ] as const) {
        expect(
          runPainelWithNow('2026-12-07T10:00:00Z', 'row', defaultStateA, issue, ...pairs)
            .status,
        ).toBe(0);
      }
      commitAndPush(cloneA, 'add rows 501-505');

      // At 16:30Z (past 16:00Z expiry): maria takes #502
      expect(
        runPainelWithNow(
          '2026-12-07T16:30:00Z',
          'take',
          mariaStateB,
          '#502',
          '--session',
          'sess-m1',
        ).status,
      ).toBe(0);

      // Refused inside `apply`
      const applyRenew = runPainelWithInput('renew\n', 'apply', defaultStateA, '-');
      expect(applyRenew.status).toBe(2);
      expect(applyRenew.stderr).toContain('renew');

      // Now default runs `renew` at 17:00Z:
      // - #501 expired unclaimed -> re-taken/renewed until 23:00Z
      // - #505 `falhou` -> renewed until 23:00Z
      // - #502 taken by maria -> prints lost: #502 (expired 16:00Z, now queue maria), removes row with log
      // - #503 `concluída` and #504 `recusada` -> reservations deleted
      // - All in ONE commit and push!
      git(cloneA, 'pull', '--rebase', 'origin', 'main');
      const headBefore = git(cloneA, 'rev-parse', 'HEAD');
      const renewRes = runPainelWithNow('2026-12-07T17:00:00Z', 'renew', defaultStateA);
      expect(renewRes.status, renewRes.stderr).toBe(0);
      expect(renewRes.stdout).toContain('renewed: #501, #505');
      expect(renewRes.stdout).toContain('lost: #502 (expired 16:00Z, now queue maria)');

      // Exactly 1 new commit pushed
      const commitCount = Number(
        git(cloneA, 'rev-list', '--count', `${headBefore}..HEAD`),
      );
      expect(commitCount).toBe(1);
      expect(git(cloneA, 'rev-parse', 'HEAD')).toBe(
        git(cloneA, 'rev-parse', 'origin/main'),
      );

      // Check files
      expect(
        readJson<JsonObj>(path.join(cloneA, 'reservations', 'stage-501.json')).expires_at,
      ).toBe('2026-12-07T23:00:00Z');
      expect(
        readJson<JsonObj>(path.join(cloneA, 'reservations', 'stage-505.json')).expires_at,
      ).toBe('2026-12-07T23:00:00Z');
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-503.json'))).toBe(false);
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-504.json'))).toBe(false);
      expect(
        readJson<JsonObj>(path.join(cloneA, 'reservations', 'stage-502.json')).queue,
      ).toBe(mariaKey);

      // #502 row removed from default queue, with a log entry
      const defaultRows = readJson<JsonObj[]>(path.join(defaultStateA, 'queue.json'));
      expect(defaultRows.map((r) => r.issue)).not.toContain('#502');
      const defaultLog = readJson<{ at: string; text: string }[]>(
        path.join(defaultStateA, 'log.json'),
      );
      expect(
        defaultLog.some((e) => e.text.includes('#502') && e.text.includes('maria')),
      ).toBe(true);
    });

    it('renew finds original expiry in git history even after >10 renewals by the new holder', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
        stageReservationTtlHours: 6,
      });
      const mariaKey = mustKey(keys, 0);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Default takes #510 at 10:00Z (expires 16:00Z) and adds a not-started row
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'take',
          defaultStateA,
          '#510',
          '--session',
          'sess-d1',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'row',
          defaultStateA,
          '#510',
          'title=Lost after many renewals',
          'kind=etapa',
        ).status,
      ).toBe(0);
      commitAndPush(cloneA, 'add row 510');

      // Maria takes #510 at 17:00Z (after 16:00Z expiry) and renews 11 times
      expect(
        runPainelWithNow(
          '2026-12-07T17:00:00Z',
          'take',
          mariaStateB,
          '#510',
          '--session',
          'sess-m1',
        ).status,
      ).toBe(0);
      for (let i = 1; i <= 11; i++) {
        const minute = String(i).padStart(2, '0');
        expect(
          runPainelWithNow(`2026-12-07T17:${minute}:00Z`, 'renew', mariaStateB).status,
        ).toBe(0);
      }

      // Default runs renew at 18:00Z and must still report its original 16:00Z expiry (not 17:00Z)
      const renewRes = runPainelWithNow('2026-12-07T18:00:00Z', 'renew', defaultStateA);
      expect(renewRes.status, renewRes.stderr).toBe(0);
      expect(renewRes.stdout).toContain('lost: #510 (expired 16:00Z, now queue maria)');
    });

    it('drop releases not-started stage, refuses started rows (including falhou), and restricts --force to repository owner on another queue not-started reservation', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [
          { owner: 'maria', label: 'maria' },
          { owner: 'fabianofranca', label: 'fab-2' },
        ],
      });
      const mariaKey = mustKey(keys, 0);
      const fab2Key = mustKey(keys, 1);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const fab2StateA = queueStateDir(cloneA, fab2Key);
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Refused inside `apply`
      const applyDrop = runPainelWithInput("drop '#601'\n", 'apply', defaultStateA, '-');
      expect(applyDrop.status).toBe(2);
      expect(applyDrop.stderr).toContain('drop');

      // Default takes #601 (not started), #602 (started), #603 (falhou)
      expect(
        runPainel('take', defaultStateA, '#601', '#602', '#603', '--session', 'sess-d1')
          .status,
      ).toBe(0);
      expect(
        runPainel('row', defaultStateA, '#601', 'title=Not started', 'kind=etapa').status,
      ).toBe(0);
      expect(
        runPainel(
          'row',
          defaultStateA,
          '#602',
          'title=Started',
          'kind=etapa',
          'status=em andamento',
          `started=${NOW}`,
        ).status,
      ).toBe(0);
      expect(
        runPainel(
          'row',
          defaultStateA,
          '#603',
          'title=Failed',
          'kind=etapa',
          'status=falhou',
          `started=${NOW}`,
        ).status,
      ).toBe(0);
      commitAndPush(cloneA, 'add rows 601-603');

      // Drop not-started #601 -> deletes reservation, removes row with log, pushes
      const dropOk = runPainel('drop', defaultStateA, '#601');
      expect(dropOk.status, dropOk.stderr).toBe(0);
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-601.json'))).toBe(false);
      expect(
        readJson<JsonObj[]>(path.join(defaultStateA, 'queue.json')).map((r) => r.issue),
      ).not.toContain('#601');
      expect(
        readJson<{ text: string }[]>(path.join(defaultStateA, 'log.json')).some((e) =>
          e.text.includes('#601'),
        ),
      ).toBe(true);

      // Drop started #602 and falhou #603 -> refused with exact message and exit 1
      for (const issue of ['#602', '#603']) {
        const res = runPainel('drop', defaultStateA, issue);
        expect(res.status).toBe(1);
        expect(res.stdout.trim()).toBe(
          `drop: ${issue} started; a started stage stays with its queue`,
        );
        expect(
          existsSync(path.join(cloneA, 'reservations', `stage-${issue.slice(1)}.json`)),
        ).toBe(true);
      }

      // Maria takes #604 (not started) and #605 (started)
      expect(
        runPainel('take', mariaStateB, '#604', '#605', '--session', 'sess-m1').status,
      ).toBe(0);
      expect(
        runPainel('row', mariaStateB, '#604', 'title=Maria waiting', 'kind=etapa').status,
      ).toBe(0);
      expect(
        runPainel(
          'row',
          mariaStateB,
          '#605',
          'title=Maria started',
          'kind=etapa',
          'status=em andamento',
          `started=${NOW}`,
        ).status,
      ).toBe(0);
      commitAndPush(cloneB, 'maria rows 604-605');

      // Default also takes #606 (not started) to verify --force checks on a not-started reservation
      expect(
        runPainel('take', defaultStateA, '#606', '--session', 'sess-d1').status,
      ).toBe(0);
      expect(
        runPainel('row', defaultStateA, '#606', 'title=Default waiting', 'kind=etapa')
          .status,
      ).toBe(0);
      commitAndPush(cloneA, 'default row 606');

      // Maria cannot --force drop default's #602 or not-started #606 (not repository owner)
      const mariaForce = runPainel('drop', mariaStateB, '#602', '--force');
      expect(mariaForce.status).toBe(1);
      expect(mariaForce.stdout).toContain('--force requires the repository owner');

      const mariaForceNotStarted = runPainel('drop', mariaStateB, '#606', '--force');
      expect(mariaForceNotStarted.status).toBe(1);
      expect(mariaForceNotStarted.stdout).toContain(
        '--force requires the repository owner',
      );
      git(cloneA, 'pull', '--rebase', 'origin', 'main');
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-606.json'))).toBe(true);
      expect(
        readJson<JsonObj[]>(path.join(defaultStateA, 'queue.json')).map((r) => r.issue),
      ).toContain('#606');

      // Repo owner cannot --force drop its own queue's reservation
      const selfForce = runPainel('drop', defaultStateA, '#606', '--force');
      expect(selfForce.status).toBe(1);
      expect(selfForce.stdout).toContain(
        "--force is only for another queue's reservation",
      );
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-606.json'))).toBe(true);

      // Repo owner's second queue (fab-2, owner_login = fabianofranca) cannot --force drop started #605
      const forceStarted = runPainel('drop', fab2StateA, '#605', '--force');
      expect(forceStarted.status).toBe(1);
      expect(forceStarted.stdout.trim()).toBe(
        'drop: #605 started; a started stage stays with its queue',
      );

      // Repo owner's queue (fab-2) CAN --force drop maria's not-started #604
      const forceOk = runPainel('drop', fab2StateA, '#604', '--force');
      expect(forceOk.status, forceOk.stderr).toBe(0);
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-604.json'))).toBe(false);
      git(cloneB, 'pull', '--rebase', 'origin', 'main');
      expect(
        readJson<JsonObj[]>(path.join(mariaStateB, 'queue.json')).map((r) => r.issue),
      ).not.toContain('#604');
    });

    it('drop and drop --force preserve historical concluída and recusada rows', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
      });
      const mariaKey = mustKey(keys, 0);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Default takes #611 (`concluída`, reservation deleted by renew) and #612 (`recusada`, lingering reservation)
      expect(
        runPainel('take', defaultStateA, '#611', '#612', '--session', 'sess-d1').status,
      ).toBe(0);
      expect(
        runPainel(
          'row',
          defaultStateA,
          '#611',
          'title=Done history',
          'kind=etapa',
          'status=concluída',
          `started=${NOW}`,
        ).status,
      ).toBe(0);
      expect(
        runPainel(
          'row',
          defaultStateA,
          '#612',
          'title=Refused history',
          'kind=etapa',
          'status=recusada',
        ).status,
      ).toBe(0);
      commitAndPush(cloneA, 'default final rows');

      // Delete only #611 reservation via renew after temporarily keeping #612? Instead unlink #611 via renew then re-test #612 separately:
      // Run renew -> both #611 and #612 reservations are deleted, rows stay.
      expect(runPainel('renew', defaultStateA).status).toBe(0);
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-611.json'))).toBe(false);

      // `drop` on #611 (final row, no reservation) must exit 1 and keep the historical row
      const dropNoRes = runPainel('drop', defaultStateA, '#611');
      expect(dropNoRes.status).toBe(1);
      expect(dropNoRes.stdout).toContain('is not reserved by this queue');
      expect(
        readJson<JsonObj[]>(path.join(defaultStateA, 'queue.json')).map((r) => r.issue),
      ).toContain('#611');

      // Maria has a `concluída` row #613 with a lingering reservation (before renew)
      expect(runPainel('take', mariaStateB, '#613', '--session', 'sess-m1').status).toBe(
        0,
      );
      expect(
        runPainel(
          'row',
          mariaStateB,
          '#613',
          'title=Maria done',
          'kind=etapa',
          'status=concluída',
          `started=${NOW}`,
        ).status,
      ).toBe(0);
      commitAndPush(cloneB, 'maria done row 613');

      // Repo owner `drop --force` on #613 deletes the lingering reservation but preserves Maria's historical row
      const forceDropFinal = runPainel('drop', defaultStateA, '#613', '--force');
      expect(forceDropFinal.status, forceDropFinal.stderr).toBe(0);
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-613.json'))).toBe(false);
      git(cloneB, 'pull', '--rebase', 'origin', 'main');
      expect(
        readJson<JsonObj[]>(path.join(mariaStateB, 'queue.json')).map((r) => r.issue),
      ).toContain('#613');

      // Own `drop` on a `recusada` row #614 with a lingering reservation also preserves the historical row
      expect(
        runPainel('take', defaultStateA, '#614', '--session', 'sess-d1').status,
      ).toBe(0);
      expect(
        runPainel(
          'row',
          defaultStateA,
          '#614',
          'title=Default refused lingering',
          'kind=etapa',
          'status=recusada',
        ).status,
      ).toBe(0);
      commitAndPush(cloneA, 'default refused row 614');
      const ownDropFinal = runPainel('drop', defaultStateA, '#614');
      expect(ownDropFinal.status, ownDropFinal.stderr).toBe(0);
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-614.json'))).toBe(false);
      expect(
        readJson<JsonObj[]>(path.join(defaultStateA, 'queue.json')).map((r) => r.issue),
      ).toContain('#614');
    });

    it('treats STARTED_STATUS rows with empty started as started across take, drop, renew, and reservations', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
        stageReservationTtlHours: 6,
      });
      const mariaKey = mustKey(keys, 0);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Default takes #621 at 10:00Z (expires 16:00Z) and creates a row with status=`em andamento` and NO `started=`
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'take',
          defaultStateA,
          '#621',
          '--session',
          'sess-d1',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'row',
          defaultStateA,
          '#621',
          'title=Active without started timestamp',
          'kind=etapa',
          'status=em andamento',
        ).status,
      ).toBe(0);
      commitAndPush(cloneA, 'add row 621 without started timestamp');

      // Past 16:00Z expiry (18:00Z): `reservations` reports `started`, not `expired`
      const listRes = runPainelWithNow('2026-12-07T18:00:00Z', 'reservations', cloneA);
      expect(listRes.status, listRes.stderr).toBe(0);
      expect(listRes.stdout.trim()).toBe(
        '#621 queue default (@fabianofranca) started until 16:00Z',
      );

      // Maria cannot steal #621 at 18:00Z
      const takeRes = runPainelWithNow(
        '2026-12-07T18:00:00Z',
        'take',
        mariaStateB,
        '#621',
        '--session',
        'sess-m1',
      );
      expect(takeRes.status).toBe(1);
      expect(takeRes.stdout).toContain('taken: #621');

      // Default cannot drop #621
      const dropRes = runPainelWithNow(
        '2026-12-07T18:00:00Z',
        'drop',
        defaultStateA,
        '#621',
      );
      expect(dropRes.status).toBe(1);
      expect(dropRes.stdout.trim()).toBe(
        'drop: #621 started; a started stage stays with its queue',
      );
    });

    it('enforces the row guard in store queue folders for new row and reentra while leaving updates and outside-store folders unchanged', () => {
      const { cloneA, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
        stageReservationTtlHours: 6,
      });
      const mariaKey = mustKey(keys, 0);
      const defaultState = queueStateDir(cloneA, 'default');
      const mariaState = queueStateDir(cloneA, mariaKey);

      // New row without reservation in default and guest -> exit 2, exact error, nothing written
      for (const stateDir of [defaultState, mariaState]) {
        const before = readFileSync(path.join(stateDir, 'queue.json'), 'utf8');
        const res = runPainel('row', stateDir, '#701', 'title=No res', 'kind=etapa');
        expect(res.status).toBe(2);
        expect(res.stderr).toContain('no reservation: take #701 first');
        expect(readFileSync(path.join(stateDir, 'queue.json'), 'utf8')).toBe(before);
      }

      // Take #701 for default; maria still cannot add #701
      expect(runPainel('take', defaultState, '#701', '--session', 'sess-d1').status).toBe(
        0,
      );
      const mariaBlocked = runPainel(
        'row',
        mariaState,
        '#701',
        'title=Wrong queue',
        'kind=etapa',
      );
      expect(mariaBlocked.status).toBe(2);
      expect(mariaBlocked.stderr).toContain('no reservation: take #701 first');

      // Expired reservation also blocks new row
      const expiredRow = runPainelWithNow(
        '2026-12-07T19:00:00Z',
        'row',
        defaultState,
        '#701',
        'title=Expired',
        'kind=etapa',
      );
      expect(expiredRow.status).toBe(2);
      expect(expiredRow.stderr).toContain('no reservation: take #701 first');

      // With live reservation, default adds #701, then updates it even without re-taking
      expect(
        runPainel('row', defaultState, '#701', 'title=Reserved', 'kind=etapa').status,
      ).toBe(0);
      expect(runPainel('row', defaultState, '#701', 'status=recusada').status).toBe(0);
      commitAndPush(cloneA, 'row 701 refused');

      // Renew deletes the reservation of the recusada row
      expect(runPainel('renew', defaultState).status).toBe(0);
      expect(existsSync(path.join(cloneA, 'reservations', 'stage-701.json'))).toBe(false);

      // reentra without a new live reservation exits 2 and writes nothing
      const qBefore = readFileSync(path.join(defaultState, 'queue.json'), 'utf8');
      const logBefore = readFileSync(path.join(defaultState, 'log.json'), 'utf8');
      const reentraBlocked = runPainel(
        'reentra',
        defaultState,
        '#701',
        'kind=etapa',
        'plan=toca=src/a.ts',
      );
      expect(reentraBlocked.status).toBe(2);
      expect(reentraBlocked.stderr).toContain('no reservation: take #701 first');
      expect(readFileSync(path.join(defaultState, 'queue.json'), 'utf8')).toBe(qBefore);
      expect(readFileSync(path.join(defaultState, 'log.json'), 'utf8')).toBe(logBefore);

      // After taking #701 again, reentra succeeds
      expect(runPainel('take', defaultState, '#701', '--session', 'sess-d1').status).toBe(
        0,
      );
      expect(
        runPainel('reentra', defaultState, '#701', 'kind=etapa', 'plan=toca=src/a.ts')
          .status,
      ).toBe(0);

      // Outside a store: row and reentra work without any reservation
      const standalone = path.join(root, 'standalone');
      expect(runPainel('init', standalone).status).toBe(0);
      expect(
        runPainel('row', standalone, '#702', 'title=Outside store', 'kind=etapa').status,
      ).toBe(0);
      expect(runPainel('row', standalone, '#702', 'status=recusada').status).toBe(0);
      expect(
        runPainel('reentra', standalone, '#702', 'kind=etapa', 'plan=toca=src/a.ts')
          .status,
      ).toBe(0);

      // Bare `../config/queue.json` fixture (no `reservations/`, `config/queues.json`, `config/tools.json`, or `.git`)
      const bareFixture = path.join(root, 'bare-fixture');
      const bareState = path.join(bareFixture, 'state');
      mkdirSync(path.join(bareFixture, 'config'), { recursive: true });
      writeJson(path.join(bareFixture, 'config', 'queue.json'), { max_sessions: 1 });
      expect(runPainel('init', bareState).status).toBe(0);
      expect(
        runPainel('row', bareState, '#703', 'title=Bare config fixture', 'kind=etapa')
          .status,
      ).toBe(0);
    });

    it('lists reservations via reservations <store>, prints show lines, and renders or omits README Reservations section', () => {
      const { cloneA, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
        stageReservationTtlHours: 6,
      });
      const mariaKey = mustKey(keys, 0);
      const defaultState = queueStateDir(cloneA, 'default');
      const mariaState = queueStateDir(cloneA, mariaKey);

      // With no reservations, README has no `Reservations` section
      const mdEmpty = runPainel('render-md', defaultState);
      expect(mdEmpty.status, mdEmpty.stderr).toBe(0);
      expect(mdEmpty.stdout).not.toContain('<summary>Reservations');

      // Default takes #801 (at 10:00Z -> expires 16:00Z, will be expired at 17:00Z)
      // and #802 (at 10:00Z, started -> stays started at 17:00Z)
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'take',
          defaultState,
          '#801',
          '#802',
          '--session',
          'sess-d1',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'row',
          defaultState,
          '#802',
          'title=Started 802',
          'kind=etapa',
          'status=em andamento',
          'started=2026-12-07T10:00:00Z',
        ).status,
      ).toBe(0);

      // Seed a legacy non-final row #804 in default with no reservation file
      const qRows = readJson<JsonObj[]>(path.join(defaultState, 'queue.json'));
      qRows.push({
        ...(qRows[0] ?? {}),
        issue: '#804',
        order: 2,
        title: 'Unreserved legacy',
        status: 'aguardando',
        started: '',
      });
      writeJson(path.join(defaultState, 'queue.json'), qRows);
      commitAndPush(cloneA, 'add 802 and legacy 804');

      // Maria takes #803 at 15:00Z -> expires 21:00Z (reserved at 17:00Z)
      expect(
        runPainelWithNow(
          '2026-12-07T15:00:00Z',
          'take',
          mariaState,
          '#803',
          '--session',
          'sess-m1',
        ).status,
      ).toBe(0);

      // `reservations <store>` at 17:00Z lists all three states
      const listRes = runPainelWithNow('2026-12-07T17:00:00Z', 'reservations', cloneA);
      expect(listRes.status, listRes.stderr).toBe(0);
      expect(listRes.stdout.trim().split('\n')).toEqual([
        '#801 queue default (@fabianofranca) expired until 16:00Z',
        '#802 queue default (@fabianofranca) started until 16:00Z',
        '#803 queue maria (@maria) reserved until 21:00Z',
      ]);

      // `show` at 17:00Z prints `reservations:` (this queue's) and `without reservation:`
      const showDefault = runPainelWithNow('2026-12-07T17:00:00Z', 'show', defaultState);
      expect(showDefault.status, showDefault.stderr).toBe(0);
      expect(showDefault.stdout).toMatch(/^reservations: .*#801.*#802/m);
      expect(showDefault.stdout).toMatch(/^without reservation: #804$/m);

      // README at 17:00Z has `Reservations` and shows expired as `expired`
      const mdWithRes = runPainelWithNow(
        '2026-12-07T17:00:00Z',
        'render-md',
        defaultState,
      );
      expect(mdWithRes.status, mdWithRes.stderr).toBe(0);
      expect(mdWithRes.stdout).toContain('<summary>Reservations');
      expect(mdWithRes.stdout).toContain('#801');
      expect(mdWithRes.stdout).toContain('expired');
      expect(mdWithRes.stdout).toContain('#802');
      expect(mdWithRes.stdout).toContain('started');
      expect(mdWithRes.stdout).toContain('#803');
      expect(mdWithRes.stdout).toContain('reserved');
    });

    it('reconcile leaves reservations/ untouched', () => {
      const { cloneA } = createBareAndClones();
      const defaultState = queueStateDir(cloneA, 'default');

      expect(runPainel('take', defaultState, '#901', '--session', 'sess-d1').status).toBe(
        0,
      );
      const resPath = path.join(cloneA, 'reservations', 'stage-901.json');
      const before = readFileSync(resPath, 'utf8');

      // Run reconcile (even well past TTL, reconcile only manages leases/, never reservations/)
      const rec = runPainelWithNow('2026-12-10T12:00:00Z', 'reconcile', cloneA);
      expect(rec.status, rec.stderr).toBe(0);
      expect(existsSync(resPath)).toBe(true);
      expect(readFileSync(resPath, 'utf8')).toBe(before);
    });

    it('renew reports lost reservations that never became a row, ignores explicitly dropped ones, and does not repeat on subsequent runs', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
        stageReservationTtlHours: 6,
      });
      const mariaKey = mustKey(keys, 0);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Default takes #910 and #911 at 10:00Z (expires 16:00Z) and creates NO rows
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'take',
          defaultStateA,
          '#910',
          '#911',
          '--session',
          'sess-d1',
        ).status,
      ).toBe(0);

      // Default explicitly drops #911 at 11:00Z
      expect(
        runPainelWithNow('2026-12-07T11:00:00Z', 'drop', defaultStateA, '#911').status,
      ).toBe(0);

      // Maria takes #911 at 12:00Z (after explicit drop) and #910 at 17:00Z (after expiry)
      expect(
        runPainelWithNow(
          '2026-12-07T12:00:00Z',
          'take',
          mariaStateB,
          '#911',
          '--session',
          'sess-m1',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T17:00:00Z',
          'take',
          mariaStateB,
          '#910',
          '--session',
          'sess-m1',
        ).status,
      ).toBe(0);

      // Default runs renew at 18:00Z: must report lost #910 (never had a row), must NOT report #911
      const firstRenew = runPainelWithNow('2026-12-07T18:00:00Z', 'renew', defaultStateA);
      expect(firstRenew.status, firstRenew.stderr).toBe(0);
      expect(firstRenew.stdout).toContain('lost: #910 (expired 16:00Z, now queue maria)');
      expect(firstRenew.stdout).not.toContain('#911');

      const defaultLog = readJson<{ at: string; text: string }[]>(
        path.join(defaultStateA, 'log.json'),
      );
      expect(
        defaultLog.some((e) => e.text === 'lost: #910 (expired 16:00Z, now queue maria)'),
      ).toBe(true);

      // Subsequent renew at 19:00Z must NOT repeat lost: #910
      const secondRenew = runPainelWithNow(
        '2026-12-07T19:00:00Z',
        'renew',
        defaultStateA,
      );
      expect(secondRenew.status, secondRenew.stderr).toBe(0);
      expect(secondRenew.stdout.trim()).toBe('renewed: none');
    });

    it('drop, drop --force, and renew with lost rows refresh affected meta.json and store README.md in the same pushed commit', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
        stageReservationTtlHours: 6,
      });
      const mariaKey = mustKey(keys, 0);
      const defaultStateA = queueStateDir(cloneA, 'default');
      const mariaStateB = queueStateDir(cloneB, mariaKey);

      // Default takes #920 (for own drop) and #921 (for renew lost), adds rows, and pushes
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'take',
          defaultStateA,
          '#920',
          '#921',
          '--session',
          'sess-d1',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'row',
          defaultStateA,
          '#920',
          'title=Own drop stage',
          'kind=etapa',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'row',
          defaultStateA,
          '#921',
          'title=Lost renew stage',
          'kind=etapa',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T10:00:00Z',
          'push',
          cloneA,
          '--message',
          'publish default rows',
        ).status,
      ).toBe(0);

      // Precondition: default meta.json and README.md cite #920 and #921
      const metaBeforeDrop = readJson<JsonObj[]>(
        path.join(defaultStateA, 'meta.json'),
      )[0]!;
      expect(String(metaBeforeDrop.vagas)).toContain('#920');
      expect(JSON.stringify(metaBeforeDrop.grafoNos)).toContain('#920');
      expect(readFileSync(path.join(cloneA, 'README.md'), 'utf8')).toContain('#920');

      // 1. Own drop of #920 refreshes default meta.json and remote README.md in one commit
      const headBeforeDrop = git(cloneA, 'rev-parse', 'HEAD');
      const dropRes = runPainelWithNow(
        '2026-12-07T11:00:00Z',
        'drop',
        defaultStateA,
        '#920',
      );
      expect(dropRes.status, dropRes.stderr).toBe(0);
      expect(Number(git(cloneA, 'rev-list', '--count', `${headBeforeDrop}..HEAD`))).toBe(
        1,
      );
      const metaAfterDrop = readJson<JsonObj[]>(
        path.join(defaultStateA, 'meta.json'),
      )[0]!;
      expect(String(metaAfterDrop.vagas)).not.toContain('#920');
      expect(JSON.stringify(metaAfterDrop.grafoNos)).not.toContain('#920');
      git(cloneB, 'pull', '--rebase', 'origin', 'main');
      const readmeAfterDrop = readFileSync(path.join(cloneB, 'README.md'), 'utf8');
      expect(readmeAfterDrop).not.toContain('[#920]');
      expect(readmeAfterDrop).not.toContain('Own drop stage');
      expect(readmeAfterDrop.split('<summary>Reservations')[1] ?? '').not.toContain(
        '#920',
      );
      expect(readmeAfterDrop).toContain('dropped #920');

      // 2. Maria takes #922, adds a row, pushes; default force-drops #922
      expect(
        runPainelWithNow(
          '2026-12-07T11:30:00Z',
          'take',
          mariaStateB,
          '#922',
          '--session',
          'sess-m1',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T11:30:00Z',
          'row',
          mariaStateB,
          '#922',
          'title=Maria force drop stage',
          'kind=etapa',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T11:30:00Z',
          'push',
          cloneB,
          '--message',
          'publish maria row',
        ).status,
      ).toBe(0);

      const mariaMetaBefore = readJson<JsonObj[]>(
        path.join(mariaStateB, 'meta.json'),
      )[0]!;
      expect(String(mariaMetaBefore.vagas)).toContain('#922');
      expect(JSON.stringify(mariaMetaBefore.grafoNos)).toContain('#922');
      expect(readFileSync(path.join(cloneB, 'README.md'), 'utf8')).toContain('[#922]');

      const forceRes = runPainelWithNow(
        '2026-12-07T12:00:00Z',
        'drop',
        defaultStateA,
        '#922',
        '--force',
      );
      expect(forceRes.status, forceRes.stderr).toBe(0);
      git(cloneB, 'pull', '--rebase', 'origin', 'main');
      const mariaMetaAfter = readJson<JsonObj[]>(path.join(mariaStateB, 'meta.json'))[0]!;
      expect(String(mariaMetaAfter.vagas)).not.toContain('#922');
      expect(JSON.stringify(mariaMetaAfter.grafoNos)).not.toContain('#922');
      const readmeAfterForce = readFileSync(path.join(cloneB, 'README.md'), 'utf8');
      expect(readmeAfterForce).not.toContain('[#922]');
      expect(readmeAfterForce).not.toContain('Maria force drop stage');
      expect(readmeAfterForce.split('<summary>Reservations')[1] ?? '').not.toContain(
        '#922',
      );
      expect(readmeAfterForce).toContain('dropped #922 (force by queue default)');

      // 3. After TTL expires, maria takes #921; default runs renew -> refreshes default meta.json and README.md
      expect(
        runPainelWithNow(
          '2026-12-07T17:00:00Z',
          'take',
          mariaStateB,
          '#921',
          '--session',
          'sess-m1',
        ).status,
      ).toBe(0);
      const renewRes = runPainelWithNow('2026-12-07T18:00:00Z', 'renew', defaultStateA);
      expect(renewRes.status, renewRes.stderr).toBe(0);
      expect(renewRes.stdout).toContain('lost: #921 (expired 16:00Z, now queue maria)');
      const metaAfterRenew = readJson<JsonObj[]>(
        path.join(defaultStateA, 'meta.json'),
      )[0]!;
      expect(String(metaAfterRenew.vagas)).not.toContain('#921');
      expect(JSON.stringify(metaAfterRenew.grafoNos)).not.toContain('#921');
      git(cloneB, 'pull', '--rebase', 'origin', 'main');
      const readmeAfterRenew = readFileSync(path.join(cloneB, 'README.md'), 'utf8');
      expect(readmeAfterRenew).not.toContain('[#921]');
      expect(readmeAfterRenew).not.toContain('Lost renew stage');
      expect(readmeAfterRenew).toContain('lost: #921 (expired 16:00Z, now queue maria)');
    });
  },
);
