// @vitest-environment node
// Phase MQ2 (stage #4476, issue #4545): Coordinator lock in the store (`lock`,
// `queues --holder`, `queues` lock status, and `show` lock line).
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

function createBareAndClones(opts?: {
  guestQueues?: { owner: string; label: string; lockTtlMinutes?: number }[];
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

  const keys: string[] = [];
  for (const gq of opts?.guestQueues ?? []) {
    const addRes = runPainel('queue-add', seed, '--owner', gq.owner, '--label', gq.label);
    expect(addRes.status, addRes.stderr).toBe(0);
    const key = extractAddedKey(addRes.stdout);
    keys.push(key);
    if (gq.lockTtlMinutes !== undefined) {
      const queuesPath = path.join(seed, 'config', 'queues.json');
      const cfg = readJson<{ queues: Record<string, JsonObj> }>(queuesPath);
      const entry = cfg.queues[key];
      if (entry) {
        entry.lock_ttl_minutes = gq.lockTtlMinutes;
      }
      writeJson(queuesPath, cfg);
    }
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
  'painel.py coordinator lock (MQ2, #4545)',
  { timeout: SUBPROCESS_TIMEOUT },
  () => {
    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), 'mapping-mq2-'));
    });

    afterEach(() => {
      if (root && existsSync(root)) {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('acquires lock with decision 10 fields, supports default queue, and refuses dirty, unpushed, or apply', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
      });
      const guestKey = mustKey(keys, 0);

      // Guest queue lock: writes queues/<key>/coordinator.json, commits, pushes
      const resGuest = runPainel(
        'lock',
        cloneA,
        '--queue',
        guestKey,
        '--session',
        'sess-m1',
        '--login',
        'maria',
      );
      expect(resGuest.status, resGuest.stderr).toBe(0);
      expect(resGuest.stdout.trim()).toBe(
        `lock: ${guestKey} held by sess-m1 until 14:30Z`,
      );

      const guestLockPath = path.join(cloneA, 'queues', guestKey, 'coordinator.json');
      expect(existsSync(guestLockPath)).toBe(true);
      expect(readJson<JsonObj>(guestLockPath)).toEqual({
        v: 1,
        queue: guestKey,
        session: 'sess-m1',
        owner_login: 'maria',
        acquired_at: NOW,
        renewed_at: NOW,
        expires_at: '2026-12-07T14:30:00Z',
      });

      // Verify pushed to remote by pulling in cloneB
      git(cloneB, 'pull', '--rebase', 'origin', 'main');
      expect(
        readJson<JsonObj>(path.join(cloneB, 'queues', guestKey, 'coordinator.json')),
      ).toEqual(readJson<JsonObj>(guestLockPath));

      // Default queue lock: writes queues/default/coordinator.json
      const resDefault = runPainel(
        'lock',
        cloneA,
        '--queue',
        'default',
        '--session',
        'sess-d1',
        '--login',
        'fabianofranca',
      );
      expect(resDefault.status, resDefault.stderr).toBe(0);
      expect(resDefault.stdout.trim()).toBe('lock: default held by sess-d1 until 14:30Z');
      expect(
        readJson<JsonObj>(path.join(cloneA, 'queues', 'default', 'coordinator.json')),
      ).toEqual({
        v: 1,
        queue: 'default',
        session: 'sess-d1',
        owner_login: 'fabianofranca',
        acquired_at: NOW,
        renewed_at: NOW,
        expires_at: '2026-12-07T14:30:00Z',
      });

      // Dirty checkout is refused (exit 2)
      writeFileSync(path.join(cloneB, 'dirty.txt'), 'uncommitted\n', 'utf8');
      const dirtyRes = runPainel(
        'lock',
        cloneB,
        '--queue',
        guestKey,
        '--session',
        'sess-m1',
        '--login',
        'maria',
      );
      expect(dirtyRes.status).toBe(2);
      expect(dirtyRes.stderr).toContain('uncommitted');
      rmSync(path.join(cloneB, 'dirty.txt'));

      // Unpushed commit is refused (exit 2)
      writeFileSync(path.join(cloneB, 'unpushed.txt'), 'local\n', 'utf8');
      git(cloneB, 'add', 'unpushed.txt');
      git(cloneB, 'commit', '-m', 'local commit');
      const unpushedRes = runPainel(
        'lock',
        cloneB,
        '--queue',
        guestKey,
        '--session',
        'sess-m1',
        '--login',
        'maria',
      );
      expect(unpushedRes.status).toBe(2);
      expect(unpushedRes.stderr).toContain('unpushed');

      // Refused inside `apply` (exit 2)
      const applyRes = runPainelWithInput(
        `lock --queue ${guestKey} --session sess-m1 --login maria\n`,
        'apply',
        path.join(cloneA, 'state'),
        '-',
      );
      expect(applyRes.status).toBe(2);
      expect(applyRes.stderr).toContain('lock');
    });

    it('resolves the race between two clones from the same commit so first push wins and loser resets to remote', async () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
      });
      const guestKey = mustKey(keys, 0);

      const [resA, resB] = await Promise.all([
        runPainelAsync(
          NOW,
          'lock',
          cloneA,
          '--queue',
          guestKey,
          '--session',
          'sess-a',
          '--login',
          'maria',
        ),
        runPainelAsync(
          NOW,
          'lock',
          cloneB,
          '--queue',
          guestKey,
          '--session',
          'sess-b',
          '--login',
          'maria',
        ),
      ]);

      const codes = [resA.status, resB.status].sort();
      expect(codes).toEqual([0, 1]);

      const winnerIsA = resA.status === 0;
      const winnerId = winnerIsA ? 'sess-a' : 'sess-b';
      const winnerRes = winnerIsA ? resA : resB;
      const loserRes = winnerIsA ? resB : resA;
      const loserClone = winnerIsA ? cloneB : cloneA;

      expect(winnerRes.stdout.trim()).toBe(
        `lock: ${guestKey} held by ${winnerId} until 14:30Z`,
      );
      expect(loserRes.stdout.trim()).toBe(
        `locked: ${guestKey} by ${winnerId} (renewed 12:00Z, until 14:30Z)`,
      );
      expect(git(loserClone, 'rev-parse', 'HEAD')).toBe(
        git(loserClone, 'rev-parse', 'origin/main'),
      );
      expect(git(loserClone, 'status', '--porcelain')).toBe('');
      expect(
        readJson<JsonObj>(path.join(loserClone, 'queues', guestKey, 'coordinator.json'))
          .session,
      ).toBe(winnerId);
    });

    it('renews for the holder, honors default 150 min TTL and lock_ttl_minutes override, and allows --previous takeover', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [
          { owner: 'maria', label: 'maria' },
          { owner: 'alice', label: 'alice', lockTtlMinutes: 45 },
        ],
      });
      const mariaKey = mustKey(keys, 0);
      const aliceKey = mustKey(keys, 1);

      // Acquire with default 150 min TTL at 12:00Z -> expires 14:30Z
      expect(
        runPainelWithNow(
          '2026-12-07T12:00:00Z',
          'lock',
          cloneA,
          '--queue',
          mariaKey,
          '--session',
          'sess-1',
          '--login',
          'maria',
        ).status,
      ).toBe(0);

      // Same holder renews at 13:00Z -> acquired_at stays 12:00Z, renewed_at 13:00Z, expires_at 15:30Z
      const renewRes = runPainelWithNow(
        '2026-12-07T13:00:00Z',
        'lock',
        cloneA,
        '--queue',
        mariaKey,
        '--session',
        'sess-1',
        '--login',
        'maria',
      );
      expect(renewRes.status, renewRes.stderr).toBe(0);
      expect(renewRes.stdout.trim()).toBe(
        `lock: ${mariaKey} held by sess-1 until 15:30Z`,
      );
      expect(
        readJson<JsonObj>(path.join(cloneA, 'queues', mariaKey, 'coordinator.json')),
      ).toEqual({
        v: 1,
        queue: mariaKey,
        session: 'sess-1',
        owner_login: 'maria',
        acquired_at: '2026-12-07T12:00:00Z',
        renewed_at: '2026-12-07T13:00:00Z',
        expires_at: '2026-12-07T15:30:00Z',
      });

      // Another session at exact expires_at (15:30Z) is still refused
      const atExpiry = runPainelWithNow(
        '2026-12-07T15:30:00Z',
        'lock',
        cloneB,
        '--queue',
        mariaKey,
        '--session',
        'sess-2',
        '--login',
        'maria',
      );
      expect(atExpiry.status).toBe(1);
      expect(atExpiry.stdout.trim()).toBe(
        `locked: ${mariaKey} by sess-1 (renewed 13:00Z, until 15:30Z)`,
      );

      // Another session with wrong --previous is refused
      const wrongPrev = runPainelWithNow(
        '2026-12-07T14:00:00Z',
        'lock',
        cloneB,
        '--queue',
        mariaKey,
        '--session',
        'sess-2',
        '--login',
        'maria',
        '--previous',
        'sess-wrong',
      );
      expect(wrongPrev.status).toBe(1);
      expect(wrongPrev.stdout.trim()).toBe(
        `locked: ${mariaKey} by sess-1 (renewed 13:00Z, until 15:30Z)`,
      );

      // Successor takes over live lock with --previous sess-1
      const takeover = runPainelWithNow(
        '2026-12-07T14:00:00Z',
        'lock',
        cloneB,
        '--queue',
        mariaKey,
        '--session',
        'sess-2',
        '--login',
        'maria',
        '--previous',
        'sess-1',
      );
      expect(takeover.status, takeover.stderr).toBe(0);
      expect(takeover.stdout.trim()).toBe(
        `lock: ${mariaKey} held by sess-2 until 16:30Z`,
      );
      expect(
        readJson<JsonObj>(path.join(cloneB, 'queues', mariaKey, 'coordinator.json')),
      ).toEqual({
        v: 1,
        queue: mariaKey,
        session: 'sess-2',
        owner_login: 'maria',
        acquired_at: '2026-12-07T14:00:00Z',
        renewed_at: '2026-12-07T14:00:00Z',
        expires_at: '2026-12-07T16:30:00Z',
      });

      // After expires_at (16:31Z), another session takes it without --previous
      const afterExpiry = runPainelWithNow(
        '2026-12-07T16:31:00Z',
        'lock',
        cloneA,
        '--queue',
        mariaKey,
        '--session',
        'sess-3',
        '--login',
        'maria',
      );
      expect(afterExpiry.status, afterExpiry.stderr).toBe(0);
      expect(afterExpiry.stdout.trim()).toBe(
        `lock: ${mariaKey} held by sess-3 until 19:01Z`,
      );

      // Custom lock_ttl_minutes (45 min) overrides 150 min default
      const aliceLock = runPainelWithNow(
        '2026-12-07T12:00:00Z',
        'lock',
        cloneA,
        '--queue',
        aliceKey,
        '--session',
        'alice-1',
        '--login',
        'alice',
      );
      expect(aliceLock.status, aliceLock.stderr).toBe(0);
      expect(aliceLock.stdout.trim()).toBe(
        `lock: ${aliceKey} held by alice-1 until 12:45Z`,
      );

      // Refused at 12:44Z, succeeds at 12:46Z
      const aliceBlocked = runPainelWithNow(
        '2026-12-07T12:44:00Z',
        'lock',
        cloneB,
        '--queue',
        aliceKey,
        '--session',
        'alice-2',
        '--login',
        'alice',
      );
      expect(aliceBlocked.status).toBe(1);
      expect(aliceBlocked.stdout.trim()).toBe(
        `locked: ${aliceKey} by alice-1 (renewed 12:00Z, until 12:45Z)`,
      );

      const aliceExpired = runPainelWithNow(
        '2026-12-07T12:46:00Z',
        'lock',
        cloneB,
        '--queue',
        aliceKey,
        '--session',
        'alice-2',
        '--login',
        'alice',
      );
      expect(aliceExpired.status, aliceExpired.stderr).toBe(0);
      expect(aliceExpired.stdout.trim()).toBe(
        `lock: ${aliceKey} held by alice-2 until 13:31Z`,
      );
    });

    it('refuses wrong --login and locks two queues of the same login independently', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [
          { owner: 'maria', label: 'maria-a' },
          { owner: 'maria', label: 'maria-b' },
        ],
      });
      const keyA = mustKey(keys, 0);
      const keyB = mustKey(keys, 1);

      const wrongLogin = runPainel(
        'lock',
        cloneA,
        '--queue',
        keyA,
        '--session',
        'sess-intruder',
        '--login',
        'bob',
      );
      expect(wrongLogin.status).toBe(1);
      expect(wrongLogin.stdout.trim()).toBe(`not your queue: ${keyA} belongs to @maria`);
      expect(existsSync(path.join(cloneA, 'queues', keyA, 'coordinator.json'))).toBe(
        false,
      );

      // Lock both queues owned by maria from separate clones independently
      const lockA = runPainel(
        'lock',
        cloneA,
        '--queue',
        keyA,
        '--session',
        'sess-ma',
        '--login',
        'maria',
      );
      expect(lockA.status, lockA.stderr).toBe(0);
      expect(lockA.stdout.trim()).toBe(`lock: ${keyA} held by sess-ma until 14:30Z`);

      const lockB = runPainel(
        'lock',
        cloneB,
        '--queue',
        keyB,
        '--session',
        'sess-mb',
        '--login',
        'maria',
      );
      expect(lockB.status, lockB.stderr).toBe(0);
      expect(lockB.stdout.trim()).toBe(`lock: ${keyB} held by sess-mb until 14:30Z`);

      git(cloneA, 'pull', '--rebase', 'origin', 'main');
      expect(
        readJson<JsonObj>(path.join(cloneA, 'queues', keyA, 'coordinator.json')).session,
      ).toBe('sess-ma');
      expect(
        readJson<JsonObj>(path.join(cloneA, 'queues', keyB, 'coordinator.json')).session,
      ).toBe('sess-mb');
    });

    it('releases the lock only for its holder and deletes the lock file on remote', () => {
      const { cloneA, cloneB, keys } = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria' }],
      });
      const guestKey = mustKey(keys, 0);

      // Release when no lock exists -> exit 1
      const releaseEmpty = runPainel(
        'lock',
        cloneA,
        '--queue',
        guestKey,
        '--session',
        'sess-1',
        '--release',
      );
      expect(releaseEmpty.status).toBe(1);

      // Acquire lock
      expect(
        runPainel(
          'lock',
          cloneA,
          '--queue',
          guestKey,
          '--session',
          'sess-1',
          '--login',
          'maria',
        ).status,
      ).toBe(0);

      // Non-holder cannot release -> exit 1, file stays
      const releaseOther = runPainel(
        'lock',
        cloneB,
        '--queue',
        guestKey,
        '--session',
        'sess-other',
        '--release',
      );
      expect(releaseOther.status).toBe(1);
      expect(existsSync(path.join(cloneB, 'queues', guestKey, 'coordinator.json'))).toBe(
        true,
      );

      // Holder releases -> exit 0, file deleted on both clones
      const releaseOk = runPainel(
        'lock',
        cloneA,
        '--queue',
        guestKey,
        '--session',
        'sess-1',
        '--release',
      );
      expect(releaseOk.status, releaseOk.stderr).toBe(0);
      expect(releaseOk.stdout.trim()).toBe(`lock released: ${guestKey}`);
      expect(existsSync(path.join(cloneA, 'queues', guestKey, 'coordinator.json'))).toBe(
        false,
      );

      git(cloneB, 'pull', '--rebase', 'origin', 'main');
      expect(existsSync(path.join(cloneB, 'queues', guestKey, 'coordinator.json'))).toBe(
        false,
      );
    });

    it('supports queues --holder (live and expired locks) and shows live lock state in queues listing', () => {
      const { cloneA, keys } = createBareAndClones({
        guestQueues: [
          { owner: 'maria', label: 'maria' },
          { owner: 'alice', label: 'alice', lockTtlMinutes: 30 },
        ],
      });
      const mariaKey = mustKey(keys, 0);
      const aliceKey = mustKey(keys, 1);

      expect(
        runPainelWithNow(
          '2026-12-07T12:00:00Z',
          'lock',
          cloneA,
          '--queue',
          mariaKey,
          '--session',
          'sess-maria',
          '--login',
          'maria',
        ).status,
      ).toBe(0);
      expect(
        runPainelWithNow(
          '2026-12-07T12:00:00Z',
          'lock',
          cloneA,
          '--queue',
          aliceKey,
          '--session',
          'sess-alice',
          '--login',
          'alice',
        ).status,
      ).toBe(0);

      // At 12:40Z: maria's lock is live (until 14:30Z), alice's lock is expired (until 12:30Z), default is free
      const listRes = runPainelWithNow('2026-12-07T12:40:00Z', 'queues', cloneA);
      expect(listRes.status, listRes.stderr).toBe(0);
      const lines = listRes.stdout.trim().split('\n');
      expect(lines).toContain('default default @fabianofranca state lock free');
      expect(lines).toContain(
        `${mariaKey} maria @maria queues/${mariaKey}/state lock sess-maria`,
      );
      expect(lines).toContain(
        `${aliceKey} alice @alice queues/${aliceKey}/state lock free`,
      );

      // --holder matches live lock and prints folder:
      const holderLive = runPainelWithNow(
        '2026-12-07T12:40:00Z',
        'queues',
        cloneA,
        '--holder',
        'sess-maria',
      );
      expect(holderLive.status, holderLive.stderr).toBe(0);
      expect(holderLive.stdout.trim().split('\n')).toEqual([
        `${mariaKey} maria @maria queues/${mariaKey}/state lock sess-maria`,
        `folder: ${path.join(cloneA, 'queues', mariaKey, 'state')}`,
      ]);

      // --holder also matches expired lock and prints folder:
      const holderExpired = runPainelWithNow(
        '2026-12-07T12:40:00Z',
        'queues',
        cloneA,
        '--holder',
        'sess-alice',
      );
      expect(holderExpired.status, holderExpired.stderr).toBe(0);
      expect(holderExpired.stdout.trim().split('\n')).toEqual([
        `${aliceKey} alice @alice queues/${aliceKey}/state lock free`,
        `folder: ${path.join(cloneA, 'queues', aliceKey, 'state')}`,
      ]);

      // --holder with no matching queue exits 1 with `no queue held by <id>`
      const holderMissing = runPainelWithNow(
        '2026-12-07T12:40:00Z',
        'queues',
        cloneA,
        '--holder',
        'sess-none',
      );
      expect(holderMissing.status).toBe(1);
      expect(holderMissing.stdout.trim()).toBe('no queue held by sess-none');
    });

    it('prints lock line right after queue: in show only with a registry of two or more queues', () => {
      // Single-queue store (no registry): show has no queue: and no lock:, even if lock file exists
      const single = createBareAndClones();
      expect(
        runPainel(
          'lock',
          single.cloneA,
          '--queue',
          'default',
          '--session',
          'sess-single',
          '--login',
          'fabianofranca',
        ).status,
      ).toBe(0);
      const showSingle = runPainel('show', path.join(single.cloneA, 'state'));
      expect(showSingle.status, showSingle.stderr).toBe(0);
      expect(showSingle.stdout).not.toMatch(/^queue:/m);
      expect(showSingle.stdout).not.toMatch(/^lock:/m);

      // Multi-queue store: show prints lock: free, lock: <holder> until <HH:MMZ>, or lock: expired <HH:MMZ>
      const multi = createBareAndClones({
        guestQueues: [{ owner: 'maria', label: 'maria', lockTtlMinutes: 30 }],
      });
      const guestKey = mustKey(multi.keys, 0);
      const guestState = path.join(multi.cloneA, 'queues', guestKey, 'state');

      // Free
      const showFree = runPainelWithNow('2026-12-07T12:00:00Z', 'show', guestState);
      expect(showFree.status, showFree.stderr).toBe(0);
      const freeLines = showFree.stdout.split('\n');
      expect(freeLines[0]).toBe(`queue: ${guestKey} (maria, @maria)`);
      expect(freeLines[1]).toBe('lock: free');

      // Live
      expect(
        runPainelWithNow(
          '2026-12-07T12:00:00Z',
          'lock',
          multi.cloneA,
          '--queue',
          guestKey,
          '--session',
          'sess-m1',
          '--login',
          'maria',
        ).status,
      ).toBe(0);
      const showLive = runPainelWithNow('2026-12-07T12:15:00Z', 'show', guestState);
      expect(showLive.status, showLive.stderr).toBe(0);
      const liveLines = showLive.stdout.split('\n');
      expect(liveLines[0]).toBe(`queue: ${guestKey} (maria, @maria)`);
      expect(liveLines[1]).toBe('lock: sess-m1 until 12:30Z');

      // Expired
      const showExpired = runPainelWithNow('2026-12-07T12:31:00Z', 'show', guestState);
      expect(showExpired.status, showExpired.stderr).toBe(0);
      const expiredLines = showExpired.stdout.split('\n');
      expect(expiredLines[0]).toBe(`queue: ${guestKey} (maria, @maria)`);
      expect(expiredLines[1]).toBe('lock: expired 12:30Z');
    });
  },
);
