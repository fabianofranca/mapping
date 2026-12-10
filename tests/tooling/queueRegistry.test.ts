// @vitest-environment node
// Phase MQ1 (stage #4476, issue #4544): Queue registry by key (`config/queues.json`),
// `queue-add`, `queues`, store root lookup, README per queue, `show` queue line,
// default push paths (`queues`, `reservations`), and `pin` guard in guest folders.
import { execFileSync, spawnSync } from 'node:child_process';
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

function runPainel(...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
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

function initStore(name = 'store'): string {
  const storeDir = path.join(root, name);
  const res = runPainel('init-store', storeDir);
  expect(res.status, res.stderr).toBe(0);
  return storeDir;
}

function createBareAndClone(name = 'store') {
  const bare = path.join(root, `${name}.git`);
  const clone = path.join(root, `${name}-clone`);

  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--bare', bare], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });

  const seed = path.join(root, `${name}-seed`);
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', seed], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  git(seed, 'config', 'user.name', 'Test Agent');
  git(seed, 'config', 'user.email', 'test@example.com');
  git(seed, 'remote', 'add', 'origin', bare);

  const initRes = runPainel('init-store', seed);
  expect(initRes.status, initRes.stderr).toBe(0);
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'chore: initial store');
  git(seed, 'push', '-u', 'origin', 'main');

  execFileSync('git', ['clone', '--branch', 'main', bare, clone], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
  git(clone, 'config', 'user.name', 'Test Agent');
  git(clone, 'config', 'user.email', 'test@example.com');

  return { bare, clone };
}

function extractAddedKey(stdout: string): string {
  const match = /^queue added: (q-[0-9a-f]{8}) \(/m.exec(stdout);
  expect(match?.[1], `unexpected queue-add output: ${stdout}`).toBeDefined();
  return match?.[1] ?? '';
}

describe('painel.py queue registry (MQ1, #4544)', { timeout: SUBPROCESS_TIMEOUT }, () => {
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'mapping-mq1-'));
  });

  afterEach(() => {
    if (root && existsSync(root)) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  describe('config-check for config/queues.json (decision 6)', () => {
    it('accepts a valid config/queues.json with default, guest, shared login, and lock_ttl_minutes >= 30', () => {
      const storeDir = initStore();
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: {
            owner_login: 'fabianofranca',
            label: 'default',
            folder: 'state',
            lock_ttl_minutes: 150,
          },
          'q-1a2b3c4d': {
            owner_login: 'fabianofranca',
            label: 'night run',
            folder: 'queues/q-1a2b3c4d/state',
            lock_ttl_minutes: 30,
          },
          'q-deadbeef': {
            owner_login: 'maria',
            label: 'maria.dev_1',
            folder: 'queues/q-deadbeef/state',
          },
        },
      });

      const res = runPainel('config-check', storeDir);
      expect(res.status, res.stdout + res.stderr).toBe(0);
      expect(res.stdout).toMatch(/^config ok:/);
    });

    it('refuses a bad key, bad label, and repeated label', () => {
      const storeDir = initStore();

      // Bad key (uppercase / too short)
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
          ab: { owner_login: 'maria', label: 'maria', folder: 'queues/ab/state' },
        },
      });
      let res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');

      // Bad label (uppercase)
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
          'q-11223344': {
            owner_login: 'maria',
            label: 'Maria',
            folder: 'queues/q-11223344/state',
          },
        },
      });
      res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');

      // Repeated label
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
          'q-11223344': {
            owner_login: 'maria',
            label: 'team',
            folder: 'queues/q-11223344/state',
          },
          'q-55667788': {
            owner_login: 'alice',
            label: 'team',
            folder: 'queues/q-55667788/state',
          },
        },
      });
      res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');
    });

    it('refuses zero or two state folders, non-default key on state, and owner mismatch with config/queue.json', () => {
      const storeDir = initStore();

      // Zero state folders
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          'q-11223344': {
            owner_login: 'maria',
            label: 'maria',
            folder: 'queues/q-11223344/state',
          },
        },
      });
      let res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');

      // Two state folders
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
          'q-11223344': { owner_login: 'maria', label: 'maria', folder: 'state' },
        },
      });
      res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');

      // Non-default key using state folder
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          primary: { owner_login: 'fabianofranca', label: 'primary', folder: 'state' },
        },
      });
      res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');

      // Default owner_login differs from config/queue.json
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'someoneelse', label: 'default', folder: 'state' },
        },
      });
      res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');
    });

    it('refuses a bad guest folder and lock_ttl_minutes below 30', () => {
      const storeDir = initStore();

      // Bad guest folder
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
          'q-11223344': {
            owner_login: 'maria',
            label: 'maria',
            folder: 'queues/wrong-key/state',
          },
        },
      });
      let res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');

      // lock_ttl_minutes below 30
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
          'q-11223344': {
            owner_login: 'maria',
            label: 'maria',
            folder: 'queues/q-11223344/state',
            lock_ttl_minutes: 29,
          },
        },
      });
      res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('config/queues.json');
    });

    it('gates owner_login mismatch on key default (catches default with bad folder + wrong owner, avoids spurious error on non-default using state)', () => {
      const storeDir = initStore();

      // default with bad folder AND wrong owner_login must report both errors
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: {
            owner_login: 'someoneelse',
            label: 'default',
            folder: 'queues/default/state',
          },
        },
      });
      let res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('queues.default.folder');
      expect(res.stdout).toContain('queues.default.owner_login');

      // non-default with folder "state" must report folder error, NOT spurious owner_login error
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
          'q-11223344': { owner_login: 'maria', label: 'maria', folder: 'state' },
        },
      });
      res = runPainel('config-check', storeDir);
      expect(res.status).toBe(1);
      expect(res.stdout).toContain('queues.q-11223344.folder');
      expect(res.stdout).not.toContain('queues.q-11223344.owner_login');
    });
  });

  describe('queue-add (decision 7)', () => {
    it('creates default entry on first add, creates guest state dir, allows shared login, and refuses used labels', () => {
      const storeDir = initStore();
      const queuesPath = path.join(storeDir, 'config', 'queues.json');
      expect(existsSync(queuesPath)).toBe(false);

      const add1 = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'maria',
        '--label',
        'maria',
      );
      expect(add1.status, add1.stderr).toBe(0);
      const key1 = extractAddedKey(add1.stdout);
      expect(add1.stdout.trim()).toBe(
        `queue added: ${key1} (maria, @maria), folder queues/${key1}/state`,
      );

      // State files initialized like `init`
      const guestState1 = path.join(storeDir, 'queues', key1, 'state');
      expect(readJson(path.join(guestState1, 'queue.json'))).toEqual([]);
      expect(readJson(path.join(guestState1, 'log.json'))).toEqual([]);
      expect(readJson(path.join(guestState1, 'meta.json'))).toEqual([
        { runStart: '', waitingSince: NOW, updatedAt: NOW, current: '' },
      ]);

      // Registry has default entry first + new entry
      const reg1 = readJson<{ queues: Record<string, JsonObj> }>(queuesPath);
      expect(reg1.queues.default).toEqual({
        owner_login: 'fabianofranca',
        label: 'default',
        folder: 'state',
      });
      expect(reg1.queues[key1]).toEqual({
        owner_login: 'maria',
        label: 'maria',
        folder: `queues/${key1}/state`,
      });

      // Second queue for the same login succeeds with a distinct key
      const add2 = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'maria',
        '--label',
        'maria-2',
      );
      expect(add2.status, add2.stderr).toBe(0);
      const key2 = extractAddedKey(add2.stdout);
      expect(key2).not.toBe(key1);

      // Refuses a used label
      const dup = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'alice',
        '--label',
        'maria',
      );
      expect(dup.status).toBe(2);
      const dupDefault = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'alice',
        '--label',
        'default',
      );
      expect(dupDefault.status).toBe(2);

      // config-check passes on the generated registry
      const check = runPainel('config-check', storeDir);
      expect(check.status, check.stdout).toBe(0);
    });
  });

  describe('queues listing and filters (decision 8)', () => {
    it('lists default queue without registry, lists all with registry, filters by --login and --key, and exits 1 on unknown --key', () => {
      const storeDir = initStore();

      // Without registry: default queue only, no folder: line
      const bare = runPainel('queues', storeDir);
      expect(bare.status, bare.stderr).toBe(0);
      expect(bare.stdout.trim()).toBe('default default @fabianofranca state lock free');

      // Add two queues for maria and one for alice
      const addM1 = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'maria',
        '--label',
        'maria-1',
      );
      const keyM1 = extractAddedKey(addM1.stdout);
      const addM2 = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'maria',
        '--label',
        'maria-2',
      );
      const keyM2 = extractAddedKey(addM2.stdout);
      const addA = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'alice',
        '--label',
        'alice',
      );
      const keyA = extractAddedKey(addA.stdout);

      // List all: 4 lines, no folder: line
      const all = runPainel('queues', storeDir);
      expect(all.status, all.stderr).toBe(0);
      const allLines = all.stdout.trim().split('\n');
      expect(allLines).toHaveLength(4);
      expect(allLines[0]).toBe('default default @fabianofranca state lock free');
      expect(all.stdout).toContain(
        `${keyM1} maria-1 @maria queues/${keyM1}/state lock free`,
      );
      expect(all.stdout).toContain(
        `${keyM2} maria-2 @maria queues/${keyM2}/state lock free`,
      );
      expect(all.stdout).toContain(`${keyA} alice @alice queues/${keyA}/state lock free`);
      expect(all.stdout).not.toContain('folder:');

      // Filter by --login matching two queues: 2 lines, no folder: line
      const byMaria = runPainel('queues', storeDir, '--login', 'maria');
      expect(byMaria.status, byMaria.stderr).toBe(0);
      expect(byMaria.stdout.trim().split('\n')).toHaveLength(2);
      expect(byMaria.stdout).not.toContain('folder:');

      // Filter by --login matching one queue: prints folder: <path>
      const byAlice = runPainel('queues', storeDir, '--login', 'alice');
      expect(byAlice.status, byAlice.stderr).toBe(0);
      expect(byAlice.stdout.trim().split('\n')).toEqual([
        `${keyA} alice @alice queues/${keyA}/state lock free`,
        `folder: ${path.join(storeDir, 'queues', keyA, 'state')}`,
      ]);

      // Filter by --key matching one queue: prints folder: <path>
      const byKey = runPainel('queues', storeDir, '--key', keyM1);
      expect(byKey.status, byKey.stderr).toBe(0);
      expect(byKey.stdout.trim().split('\n')).toEqual([
        `${keyM1} maria-1 @maria queues/${keyM1}/state lock free`,
        `folder: ${path.join(storeDir, 'queues', keyM1, 'state')}`,
      ]);

      // Unknown --key exits 1 with `no queue <key>`
      const missing = runPainel('queues', storeDir, '--key', 'q-00000000');
      expect(missing.status).toBe(1);
      expect(missing.stdout.trim()).toBe('no queue q-00000000');
    });

    it('rejects queue-add and queues inside apply', () => {
      const storeDir = initStore();
      const stateDir = path.join(storeDir, 'state');

      const res1 = runPainelWithInput(
        'queue-add --owner maria --label maria\n',
        'apply',
        stateDir,
        '-',
      );
      expect(res1.status).toBe(2);

      const res2 = runPainelWithInput('queues\n', 'apply', stateDir, '-');
      expect(res2.status).toBe(2);
    });

    it('exits 2 on a nonexistent or non-store directory instead of fabricating a default queue', () => {
      const missingDir = path.join(root, 'does-not-exist');
      const resMissing = runPainel('queues', missingDir);
      expect(resMissing.status).toBe(2);
      expect(resMissing.stderr).toContain('not a queue store');

      const emptyDir = path.join(root, 'not-a-store');
      mkdirSync(emptyDir, { recursive: true });
      const resEmpty = runPainel('queues', emptyDir);
      expect(resEmpty.status).toBe(2);
      expect(resEmpty.stderr).toContain('not a queue store');
    });
  });

  describe('store root lookup (decision 11)', () => {
    it('reads config/queue.json from store root for guest folders (max_sessions and render-md config) while outside-store folders behave as before', () => {
      const storeDir = initStore();
      const qCfgPath = path.join(storeDir, 'config', 'queue.json');
      const qCfg = readJson<JsonObj>(qCfgPath);
      qCfg.max_sessions = 3;
      qCfg.auto_merge = true;
      qCfg.target_repo = 'acme/widgets';
      writeJson(qCfgPath, qCfg);

      const add = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'maria',
        '--label',
        'maria',
      );
      const key = extractAddedKey(add.stdout);
      const guestState = path.join(storeDir, 'queues', key, 'state');

      // show on guest folder reads max_sessions through QUOTA_DIR -> store root
      const showGuest = runPainel('show', guestState);
      expect(showGuest.status, showGuest.stderr).toBe(0);
      expect(showGuest.stdout).toContain('sessions: 0 of 3');

      // render-md on guest folder reads auto_merge from store root config/queue.json
      const mdGuest = runPainel('render-md', guestState);
      expect(mdGuest.status, mdGuest.stderr).toBe(0);
      expect(mdGuest.stdout).toContain('**Merge mode:** `auto`');

      // Standalone folder outside a store behaves as today
      const standalone = path.join(root, 'standalone');
      expect(runPainel('init', standalone).status).toBe(0);
      const showStandalone = runPainel('show', standalone);
      expect(showStandalone.status, showStandalone.stderr).toBe(0);
      expect(showStandalone.stdout).not.toContain('sessions:');
      expect(showStandalone.stdout).not.toContain('queue:');
    });
  });

  describe('README per queue (decision 12)', () => {
    it('keeps render-md byte-identical with no registry or only the default entry', () => {
      const storeDir = initStore();
      const stateDir = path.join(storeDir, 'state');

      const mdNoReg = runPainel('render-md', stateDir);
      expect(mdNoReg.status, mdNoReg.stderr).toBe(0);
      expect(mdNoReg.stdout).not.toContain('## Queue ');
      expect(mdNoReg.stdout).toContain('## Active & Waiting Queue');

      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: {
            owner_login: 'fabianofranca',
            label: 'default',
            folder: 'state',
          },
        },
      });

      const mdDefaultOnly = runPainel('render-md', stateDir);
      expect(mdDefaultOnly.status, mdDefaultOnly.stderr).toBe(0);
      expect(mdDefaultOnly.stdout).toBe(mdNoReg.stdout);
    });

    it('renders one section per queue with headings shifted down when two queues exist, and push updates README even when paths only include queues', () => {
      const { clone } = createBareAndClone('readme-multi');
      const add = runPainel('queue-add', clone, '--owner', 'maria', '--label', 'maria');
      const key = extractAddedKey(add.stdout);

      // Push initial registry and guest queue
      const push1 = runPainel('push', clone, '--message', 'chore: add maria queue');
      expect(push1.status, push1.stderr).toBe(0);

      // Verify render-md output has one section per queue with demoted headings
      const mdRes = runPainel('render-md', path.join(clone, 'state'));
      expect(mdRes.status, mdRes.stderr).toBe(0);
      const md = mdRes.stdout;
      expect(md).toContain('# Development Queue');
      expect(md).toContain('## Queue default (default, @fabianofranca)');
      expect(md).toContain(`## Queue maria (${key}, @maria)`);
      expect(md).toContain('### Active & Waiting Queue');
      expect(md).toContain('<summary>Rules in Force');
      expect(md).toContain('<summary>Canaries');
      expect(md).toContain('<summary>Recent Log');
      expect(md).not.toContain('\n## Active & Waiting Queue\n');

      // Mutate only the guest queue and push with --paths queues
      const guestState = path.join(clone, 'queues', key, 'state');
      const logRes = runPainel('log', guestState, 'guest queue update');
      expect(logRes.status, logRes.stderr).toBe(0);

      const pushQueuesOnly = runPainel(
        'push',
        clone,
        '--message',
        'chore: update guest queue',
        '--paths',
        'queues',
      );
      expect(pushQueuesOnly.status, pushQueuesOnly.stderr).toBe(0);

      const readme = readFileSync(path.join(clone, 'README.md'), 'utf8');
      expect(readme).toContain('## Queue default (default, @fabianofranca)');
      expect(readme).toContain(`## Queue maria (${key}, @maria)`);
      expect(readme).toContain('guest queue update');
    });
  });

  describe('show queue line and store layout/push paths (decision 13)', () => {
    it('prints queue: line first in show only with two or more queues', () => {
      const storeDir = initStore();
      const stateDir = path.join(storeDir, 'state');

      // No registry -> no queue: line
      const show0 = runPainel('show', stateDir);
      expect(show0.status, show0.stderr).toBe(0);
      expect(show0.stdout.startsWith('queue:')).toBe(false);

      // Registry with only default -> no queue: line
      writeJson(path.join(storeDir, 'config', 'queues.json'), {
        queues: {
          default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
        },
      });
      const show1 = runPainel('show', stateDir);
      expect(show1.status, show1.stderr).toBe(0);
      expect(show1.stdout.startsWith('queue:')).toBe(false);

      // Registry with two queues -> queue: line first for both default and guest
      const add = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'maria',
        '--label',
        'maria',
      );
      const key = extractAddedKey(add.stdout);
      const guestState = path.join(storeDir, 'queues', key, 'state');

      const showDefault = runPainel('show', stateDir);
      expect(showDefault.status, showDefault.stderr).toBe(0);
      expect(showDefault.stdout.split('\n')[0]).toBe(
        'queue: default (default, @fabianofranca)',
      );

      const showGuest = runPainel('show', guestState);
      expect(showGuest.status, showGuest.stderr).toBe(0);
      expect(showGuest.stdout.split('\n')[0]).toBe(`queue: ${key} (maria, @maria)`);
    });

    it('creates reservations/.gitkeep in init-store and includes queues and reservations in default push paths', () => {
      const { bare, clone } = createBareAndClone('push-paths');
      expect(existsSync(path.join(clone, 'reservations', '.gitkeep'))).toBe(true);

      const add = runPainel('queue-add', clone, '--owner', 'maria', '--label', 'maria');
      const key = extractAddedKey(add.stdout);
      writeJson(path.join(clone, 'reservations', 'stage-999.json'), { issue: '#999' });

      // Default push (no --paths flag) must push both queues/ and reservations/
      const pushRes = runPainel(
        'push',
        clone,
        '--message',
        'chore: push queues and reservations',
      );
      expect(pushRes.status, pushRes.stderr).toBe(0);
      expect(pushRes.stdout).toMatch(/^pushed:/);

      const tree = git(bare, 'ls-tree', '-r', '--name-only', 'main');
      expect(tree).toContain(`queues/${key}/state/queue.json`);
      expect(tree).toContain('reservations/stage-999.json');
    });
  });

  describe('pin guard in guest folder (decision 14)', () => {
    it('exits 2 with the exact message in a guest folder while still working in the default folder', () => {
      const storeDir = initStore();
      const stateDir = path.join(storeDir, 'state');
      const add = runPainel(
        'queue-add',
        storeDir,
        '--owner',
        'maria',
        '--label',
        'maria',
      );
      const key = extractAddedKey(add.stdout);
      const guestState = path.join(storeDir, 'queues', key, 'state');

      // Seed live reservations (Decision 20 row guard) and add a row to both default and guest
      writeJson(path.join(storeDir, 'reservations', 'stage-101.json'), {
        v: 1,
        issue: '#101',
        queue: 'default',
        owner_login: 'fabianofranca',
        session: 'sess-d1',
        reserved_at: NOW,
        renewed_at: NOW,
        expires_at: '2026-12-08T12:00:00Z',
      });
      writeJson(path.join(storeDir, 'reservations', 'stage-202.json'), {
        v: 1,
        issue: '#202',
        queue: key,
        owner_login: 'maria',
        session: 'sess-m1',
        reserved_at: NOW,
        renewed_at: NOW,
        expires_at: '2026-12-08T12:00:00Z',
      });
      expect(
        runPainel('row', stateDir, '#101', 'title=Default stage', 'kind=etapa').status,
      ).toBe(0);
      expect(
        runPainel('row', guestState, '#202', 'title=Guest stage', 'kind=etapa').status,
      ).toBe(0);

      // Guest folder pin fails with exit 2
      const guestPin = runPainel('pin', guestState, '#202', 'claude-code');
      expect(guestPin.status).toBe(2);
      expect(guestPin.stderr).toContain(
        'pin: runner jobs run only from the default queue',
      );
      const guestQueue = readJson<JsonObj[]>(path.join(guestState, 'queue.json'));
      expect(guestQueue[0]?.toolPin ?? '').toBe('');

      // Default folder pin still succeeds
      const defaultPin = runPainel('pin', stateDir, '#101', 'claude-code');
      expect(defaultPin.status, defaultPin.stderr).toBe(0);
      expect(defaultPin.stdout).toContain('pinned: #101 -> claude-code');
    });
  });
});
