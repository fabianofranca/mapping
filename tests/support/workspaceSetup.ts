// Shared harness of the `setup.sh` tests (stage #681, phase WA2; split in stage #4717, phase A2): the
// skeleton copy, `setup()`, `run()` and the local HTTP server that imitates GitHub.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildWorkspaceAssets } from '../../scripts/release/workspaceAssets.mjs';

export const REPO = process.cwd();
export const SKELETON = join(REPO, 'examples/workspace');
export const BEGIN =
  '<!-- mapping:begin (gerenciado pelo setup.sh; não edite entre estas linhas) -->';
export const END = '<!-- mapping:end -->';
export const OLD_AGENTS = readFileSync(
  join(REPO, 'tests/fixtures/workspace/AGENTS.old.md'),
  'utf8',
);
export const REAL_SETUP = readFileSync(join(SKELETON, 'setup.sh'), 'utf8');
export const REAL_AGENTS = readFileSync(join(SKELETON, 'AGENTS.md'), 'utf8');
export const BLOCK = `${REAL_AGENTS.slice(REAL_AGENTS.indexOf(BEGIN), REAL_AGENTS.indexOf(END) + END.length)}\n`;
export const RELEASE_SKILL = '# skill from the release\n';
export const RAW_SKILL = '# skill from raw (main)\n';
export const RELEASE_WATCHER = '// watcher from the release\n';
export const OLD_WATCHER = '// watcher copied by hand, old\n';
export const RELEASE_WATCH_SKILL = '# watch skill from the release\n';
export const OLD_WATCH_SKILL = '# old watch skill\n';
export const WATCH_DIR = '.agents/skills/watch-conversations';
export const RELEASE_SCREEN_SKILL = '# screen skill from the release\n';
export const OLD_SCREEN_SKILL = '# old screen skill\n';
export const SCREEN_DIR = '.agents/skills/screen-builder';
export const RELEASE_EXTRACTOR = '// extractor from the release\n';
export const OLD_EXTRACTOR = '// old extractor\n';

const dirs: string[] = [];
/** Removes the temporary folders of the test; each file registers it with `afterEach(cleanupTmp)`. */
export const cleanupTmp = (): void => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
};
export const tmp = (name: string): string => {
  const dir = mkdtempSync(join(tmpdir(), `wa-setup-${name}-`));
  dirs.push(dir);
  return dir;
};
export const sha = (data: string | Buffer): string =>
  createHash('sha256').update(data).digest('hex');

/** The real `setup.sh` with a line that counts the runs, right after `set -euo pipefail`. */
export const COUNTED = REAL_SETUP.replace(
  'set -euo pipefail\n',
  'set -euo pipefail\n[ -z "${MAPPING_TEST_COUNT:-}" ] || echo run >> "$MAPPING_TEST_COUNT"\n',
);
export const LOCAL_SETUP = `${COUNTED}# old version, only to differ\n`;

export interface Env {
  release: string;
  raw: string;
  ws: string;
  count: string;
}

export interface Options {
  /** Release files not to publish (nor their `.sha256`). */
  omit?: string[];
  /** Does not copy the local `setup.sh` to the workspace. */
  noLocalSetup?: boolean;
  /** Source of the release's `mapping-mcp.js` (default: answers `--version` only). */
  server?: string;
}

/** Builds a fake release, a fake raw and a copy of the skeleton as the workspace. */
export function setup(options: Options = {}): Env {
  const root = tmp('root');
  mkdirSync(join(root, 'examples/workspace'), { recursive: true });
  mkdirSync(join(root, '.agents/skills/spec-author'), { recursive: true });
  writeFileSync(join(root, 'examples/workspace/setup.sh'), COUNTED);
  writeFileSync(join(root, 'examples/workspace/AGENTS.md'), REAL_AGENTS);
  writeFileSync(join(root, '.agents/skills/spec-author/SKILL.md'), RELEASE_SKILL);
  writeFileSync(join(root, 'examples/workspace/watch-comments.mjs'), RELEASE_WATCHER);
  mkdirSync(join(root, 'examples/workspace', WATCH_DIR), { recursive: true });
  writeFileSync(
    join(root, 'examples/workspace', WATCH_DIR, 'SKILL.md'),
    RELEASE_WATCH_SKILL,
  );
  mkdirSync(join(root, 'examples/workspace', SCREEN_DIR), { recursive: true });
  writeFileSync(
    join(root, 'examples/workspace', SCREEN_DIR, 'SKILL.md'),
    RELEASE_SCREEN_SKILL,
  );
  const release = join(tmp('release'), 'rel');
  buildWorkspaceAssets(release, root);
  const server =
    options.server ??
    "if (process.argv.includes('--version')) console.log('0.0.0-test');\n";
  writeFileSync(join(release, 'mapping-mcp.js'), server);
  writeFileSync(
    join(release, 'mapping-mcp.js.sha256'),
    `${sha(server)}  mapping-mcp.js\n`,
  );
  writeFileSync(join(release, 'mapping-signature.mjs'), RELEASE_EXTRACTOR);
  writeFileSync(
    join(release, 'mapping-signature.mjs.sha256'),
    `${sha(RELEASE_EXTRACTOR)}  mapping-signature.mjs\n`,
  );
  for (const name of options.omit ?? []) {
    rmSync(join(release, name));
    rmSync(join(release, `${name}.sha256`));
  }
  const raw = tmp('raw');
  mkdirSync(join(raw, '.agents/skills/spec-author'), { recursive: true });
  writeFileSync(join(raw, '.agents/skills/spec-author/SKILL.md'), RAW_SKILL);
  const ws = tmp('ws');
  cpSync(SKELETON, ws, { recursive: true, filter: (src) => !src.endsWith('setup.sh') });
  // The skeleton carries the skill source; a workspace starts without its installed copy.
  rmSync(join(ws, WATCH_DIR), { recursive: true, force: true });
  rmSync(join(ws, SCREEN_DIR), { recursive: true, force: true });
  if (!options.noLocalSetup) {
    writeFileSync(join(ws, 'setup.sh'), LOCAL_SETUP);
    chmodSync(join(ws, 'setup.sh'), 0o755);
  }
  return { release, raw, ws, count: join(tmp('count'), 'count') };
}

/** Runs the workspace `setup.sh` (synchronous: `file://` needs no server). */
export function run(
  env: Env,
  args: string[] = [],
  extraEnv: Record<string, string> = {},
) {
  const result = spawnSync('bash', ['setup.sh', ...args], {
    cwd: env.ws,
    encoding: 'utf8',
    env: {
      ...process.env,
      MAPPING_RELEASE_BASE: `file://${env.release}`,
      MAPPING_RAW_BASE: `file://${env.raw}`,
      MAPPING_TEST_COUNT: env.count,
      ...extraEnv,
    },
  });
  return {
    status: result.status,
    out: result.stdout,
    err: result.stderr,
    all: result.stdout + result.stderr,
  };
}

export const executions = (env: Env): number =>
  existsSync(env.count)
    ? readFileSync(env.count, 'utf8').split('\n').filter(Boolean).length
    : 0;

/** Relative path -> hash of the content (or link target) of everything in the folder. */
export function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      const key = relative(dir, path);
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) out[key] = `link:${readlinkSync(path)}`;
      else if (stat.isDirectory()) {
        out[key] = 'dir';
        walk(path);
      } else out[key] = sha(readFileSync(path));
    }
  };
  walk(dir);
  return out;
}

export const read = (env: Env, path: string): string =>
  readFileSync(join(env.ws, path), 'utf8');
export const write = (env: Env, path: string, text: string): void => {
  mkdirSync(join(env.ws, path, '..'), { recursive: true });
  writeFileSync(join(env.ws, path), text);
};
export const backups = (env: Env): string[] =>
  readdirSync(env.ws).filter((name) => name.startsWith('AGENTS.md.bak-'));
export const leftovers = (env: Env): string[] =>
  readdirSync(env.ws).filter(
    (name) => name.startsWith('.mapping-setup.') || name === 'setup.sh.new',
  );

// Stage #877 (SD1): the release download shows the reason for the failure, retries and, when
// GitHub answers 5xx or does not answer, uses the assets API. A local `node:http` server imitates
// `github.com`, `api.github.com` and the assets CDN; the real `setup.sh` points to it through
// `MAPPING_GITHUB_BASE` and `MAPPING_GITHUB_API`, without `MAPPING_RELEASE_BASE`.
export const SLOW = 40_000;

export interface MockOptions {
  /** Status of the direct download (file, request number to that URL); 200 serves the file. */
  direct?: (file: string, n: number) => number;
  /** Status of the release JSON (`releases/latest` or `releases/tags/<tag>`). */
  api?: number;
  /** Status of the asset download through the API. */
  asset?: number;
  /** Assets whose content, through the API, comes out tampered. */
  tamper?: string[];
}

export interface Mock {
  base: string;
  calls: string[];
  close: () => Promise<void>;
}

export const REPO_PATH = '/fabianofranca/mapping';
export const API_PATH = '/api/repos/fabianofranca/mapping';

export async function startMock(env: Env, options: MockOptions = {}): Promise<Mock> {
  const calls: string[] = [];
  const counts = new Map<string, number>();
  const names = readdirSync(env.release).sort();
  const idOf = (name: string): number => names.indexOf(name) + 1;
  const body = (name: string, tamper: boolean): Buffer => {
    const data = readFileSync(join(env.release, name));
    return tamper ? Buffer.concat([data, Buffer.from('tampered\n')]) : data;
  };
  const server: Server = createServer((req, res) => {
    const url = req.url ?? '';
    calls.push(`${req.method} ${url}`);
    const n = (counts.get(url) ?? 0) + 1;
    counts.set(url, n);
    const send = (
      status: number,
      data: string | Buffer = 'error',
      headers = {},
    ): void => {
      res.writeHead(status, headers);
      res.end(data);
    };
    const direct = new RegExp(
      `^${REPO_PATH}/releases/(?:latest/download|download/[^/]+)/([^/]+)$`,
    ).exec(url);
    if (direct) {
      const file = direct[1] as string;
      const status = options.direct?.(file, n) ?? 200;
      if (status !== 200) return send(status);
      return names.includes(file)
        ? send(200, body(file, false))
        : send(404, 'does not exist');
    }
    if (new RegExp(`^${API_PATH}/releases/(?:latest|tags/[^/]+)$`).test(url)) {
      const status = options.api ?? 200;
      if (status !== 200) return send(status);
      const assets = names.map((name) => ({ name, id: idOf(name) }));
      return send(200, JSON.stringify({ tag_name: 'mcp-v0.0.0', assets }), {
        'content-type': 'application/json',
      });
    }
    const asset = new RegExp(`^${API_PATH}/releases/assets/(\\d+)$`).exec(url);
    if (asset) {
      const status = options.asset ?? 200;
      if (status !== 200) return send(status);
      if (req.headers.accept !== 'application/octet-stream') return send(415);
      return send(302, '', { location: `/cdn/${asset[1]}` });
    }
    const cdn = /^\/cdn\/(\d+)$/.exec(url);
    if (cdn) {
      const name = names[Number(cdn[1]) - 1] as string;
      return send(200, body(name, options.tamper?.includes(name) ?? false));
    }
    return send(404);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    base,
    calls,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** Runs `setup.sh` pointing at the local server (asynchronous, so the server can answer). */
export function runMock(
  env: Env,
  base: string,
  args: string[] = [],
  extraEnv: Record<string, string> = {},
): Promise<{ status: number | null; out: string; err: string; all: string }> {
  const childEnv: Record<string, string | undefined> = {
    ...process.env,
    MAPPING_GITHUB_BASE: base,
    MAPPING_GITHUB_API: `${base}/api`,
    MAPPING_RAW_BASE: `file://${env.raw}`,
    MAPPING_TEST_COUNT: env.count,
    NO_PROXY: '127.0.0.1,localhost',
    no_proxy: '127.0.0.1,localhost',
    ...extraEnv,
  };
  delete childEnv.MAPPING_RELEASE_BASE;
  Object.assign(childEnv, extraEnv);
  return new Promise((resolve) => {
    const child = spawn('bash', ['setup.sh', ...args], {
      cwd: env.ws,
      env: childEnv as NodeJS.ProcessEnv,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()));
    child.on('close', (status) => resolve({ status, out, err, all: out + err }));
  });
}

export const apiCalls = (mock: Mock): string[] =>
  mock.calls.filter((c) => c.includes('/api/'));
export const releaseJsonCalls = (mock: Mock): string[] =>
  mock.calls.filter((c) => /\/releases\/(latest|tags\/[^/]+)$/.test(c));
