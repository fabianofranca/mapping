import { spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  constants,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { constants as osConstants, tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

/**
 * The `painel.py` test harness (decision 14 of #4717): `painel(args, opts?)` runs one call of the queue's panel and
 * returns `{ code, out, err }`; `painelOk` returns stdout and throws like `execFileSync` on a non-zero exit.
 *
 * One `python3` worker per test file (`painelWorker.py`) imports `painel` once and forks per call, so every call
 * starts from the freshly imported module. The calls stay synchronous in Node: the FIFOs are written and read with
 * `writeSync` and `readSync`. `PAINEL_HARNESS=process` runs the real `python3 painel.py` per call instead (for
 * debugging and as the parity test's reference). Linux and macOS only (`fork`, `mkfifo`).
 */

const PAINEL_FOLDER = '.agents/skills/implementar-fila/painel';
const PAINEL_SCRIPT = `${PAINEL_FOLDER}/painel.py`;
const WORKER = path.resolve(__dirname, 'painelWorker.py');

export interface PainelOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  input?: string;
}

export interface PainelResult {
  code: number;
  out: string;
  err: string;
}

interface Worker {
  folder: string;
  requestFd: number;
  responseFd: number;
}

let worker: Worker | undefined;
const root = process.cwd();

function useRealProcess(): boolean {
  return process.env.PAINEL_HARNESS === 'process';
}

function closeWorker(): void {
  const w = worker;
  worker = undefined;
  if (!w) return;
  // Closing the request FIFO is the end of file the worker leaves on.
  for (const fd of [w.requestFd, w.responseFd]) {
    try {
      closeSync(fd);
    } catch {
      // already closed
    }
  }
  try {
    rmSync(w.folder, { recursive: true, force: true });
  } catch {
    // nothing to remove
  }
}

function workerStderr(folder: string): string {
  try {
    return readFileSync(path.join(folder, 'stderr'), 'utf8');
  } catch {
    return '';
  }
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const START_TIMEOUT_MS = 30_000;

function startWorker(): Worker {
  const folder = mkdtempSync(path.join(tmpdir(), 'painel-worker-'));
  const requestFifo = path.join(folder, 'req');
  const responseFifo = path.join(folder, 'res');
  const ready = path.join(folder, 'ready');
  const mk = spawnSync('mkfifo', [requestFifo, responseFifo]);
  if (mk.status !== 0) throw new Error(`mkfifo failed: ${String(mk.stderr)}`);
  // The worker's stderr goes to a file: the calls are synchronous, so a pipe would never be drained or read.
  const stderrFd = openSync(path.join(folder, 'stderr'), 'w');
  const child = spawn(
    'python3',
    [WORKER, path.resolve(root, PAINEL_FOLDER), requestFifo, responseFifo, ready],
    { stdio: ['ignore', 'ignore', stderrFd] },
  );
  closeSync(stderrFd);
  child.on('error', () => undefined);
  child.unref();
  // Opening a FIFO blocks until the other end opens, and the event loop cannot report a worker that never starts.
  // So: hold the request FIFO read-write (never blocks), wait for the worker's `ready` file (written once `painel`
  // is imported, polling the stderr file for a failure), and only then open the response FIFO, which the worker
  // opens for writing right after `ready`.
  const requestFd = openSync(requestFifo, constants.O_RDWR);
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!existsSync(ready)) {
    const err = workerStderr(folder);
    if (err || Date.now() > deadline) {
      closeSync(requestFd);
      rmSync(folder, { recursive: true, force: true });
      throw new Error(`painel worker did not start${err ? `:\n${err}` : ' (timeout)'}`);
    }
    sleepSync(5);
  }
  const responseFd = openSync(responseFifo, 'r');
  worker = { folder, requestFd, responseFd };
  return worker;
}

function readLine(fd: number): string | undefined {
  const chunks: Buffer[] = [];
  const byte = Buffer.alloc(65536);
  for (;;) {
    const n = readSync(fd, byte, 0, byte.length, null);
    if (n === 0)
      return chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined;
    const slice = byte.subarray(0, n);
    const nl = slice.indexOf(0x0a);
    if (nl >= 0) {
      chunks.push(slice.subarray(0, nl));
      return Buffer.concat(chunks).toString('utf8');
    }
    chunks.push(Buffer.from(slice));
  }
}

function viaWorker(args: string[], opts: PainelOptions): PainelResult {
  const w = worker ?? startWorker();
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(opts.env ?? process.env))
    if (v !== undefined) env[k] = v;
  const request = JSON.stringify({
    argv: args,
    cwd: path.resolve(opts.cwd ?? root),
    env,
    input: opts.input ?? '',
  });
  const died = (): Error => {
    const stderr = workerStderr(w.folder);
    closeWorker();
    return new Error(`painel worker died${stderr ? `:\n${stderr}` : ''}`);
  };
  try {
    writeSync(w.requestFd, `${request}\n`);
  } catch {
    throw died();
  }
  const line = readLine(w.responseFd);
  if (line === undefined) throw died();
  return JSON.parse(line) as PainelResult;
}

function signalNumber(signal: NodeJS.Signals): number {
  return osConstants.signals[signal] ?? 0;
}

function viaProcess(args: string[], opts: PainelOptions): PainelResult {
  const r = spawnSync('python3', [path.resolve(root, PAINEL_SCRIPT), ...args], {
    encoding: 'utf8',
    cwd: opts.cwd ?? root,
    env: opts.env as NodeJS.ProcessEnv | undefined,
    input: opts.input,
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    code: r.status ?? (r.signal ? 128 + signalNumber(r.signal) : -1),
    out: r.stdout,
    err: r.stderr,
  };
}

export function painel(args: string[], opts: PainelOptions = {}): PainelResult {
  return useRealProcess() ? viaProcess(args, opts) : viaWorker(args, opts);
}

export function painelOk(args: string[], opts: PainelOptions = {}): string {
  const r = painel(args, opts);
  if (r.code !== 0) {
    throw new Error(`painel ${args.join(' ')} exited with code ${r.code}\n${r.err}`);
  }
  return r.out;
}

afterAll(closeWorker);
process.on('exit', closeWorker);
