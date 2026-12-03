// The mechanical steps of one headless runner run (stage #3404, decision 20). Node only, no dependencies.
//   runnerSteps.mjs --job-dir <dir> --run <n> --worktree <dir> --script <private script> --prompt <file>
//     --allow <file> --touch "<the sub-issue's Toca em:>" --epic <name> --timeout <minutes>m
//     [--model <m>] [--effort <e>] [--quota q5h=<id>,qweek=<id>]
//   In order: the private script (output to `run-<n>/script.log`, its process group killed on timeout); the audit
//   (`audit-<n>.txt`); only when the audit passed and the run exited 0, the scope check; then the gates
//   (`gates-<n>.log`) and the scope check again. It stops at the first failure and updates `<job-dir>/usage.json`.
//   `npm test` failing only on test timeouts runs once more; if it passes, the `done` line has `"flaky": "<files>"`.
//   An audit security finding is the `audit` step even when the run also failed. It prints one JSON line
//     {"run", "step": "run|audit|scope|gates|done", "result": "ok|failed", "reason", "tail", "usage"}
//   and exits 0 on `done`, 1 on a failed step and 2 on a usage error (message on stderr).
// The private script is only an argument: nothing here names it (docs/WORKER-PROTOCOL.md, "The runner script").
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { pathToFileURL } from 'node:url';
import { audit, summaryLine } from './runnerAudit.mjs';

const TAIL_LINES = 30;
const SIGN_IN_EXIT = 3;
const GATES = [
  ['npm', 'run', 'lint'],
  ['npm', 'run', 'typecheck'],
  ['npm', 'test'],
  ['npm', 'run', 'build'],
];
const REQUIRED = [
  'job-dir',
  'run',
  'worktree',
  'script',
  'prompt',
  'allow',
  'touch',
  'epic',
  'timeout',
];
const OPTIONAL = ['model', 'effort', 'quota'];
const USAGE_KEYS = ['in', 'out', 'cache', 'wall', 'runs', 'bypass'];
const QUOTA_KEYS = ['q5h', 'qweek'];

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const name = a.startsWith('--') ? a.slice(2) : '';
    if (!REQUIRED.includes(name) && !OPTIONAL.includes(name))
      throw new Error(`Unknown argument: ${a}.`);
    const value = argv[++i];
    if (value === undefined || (value.startsWith('--') && value !== ''))
      throw new Error(`--${name} needs a value.`);
    out[name] = value;
  }
  for (const k of REQUIRED)
    if (out[k] === undefined) throw new Error(`--${k} is required.`);
  if (!/^[1-9][0-9]*$/.test(out.run))
    throw new Error('--run must be a positive integer.');
  if (!/^[1-9][0-9]*m$/.test(out.timeout))
    throw new Error('--timeout must be <minutes>m, such as 20m.');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(out.epic))
    throw new Error('--epic must be an epic name without slashes.');
  for (const k of ['worktree', 'script', 'prompt', 'allow'])
    if (!existsSync(out[k])) throw new Error(`--${k} does not exist: ${out[k]}`);
  out.quota = parseQuota(out.quota);
  const runDir = path.join(out['job-dir'], `run-${out.run}`);
  if (existsSync(runDir) && readdirSync(runDir).length > 0)
    throw new Error(`${runDir} already has files: use a new --run number.`);
  return out;
}

/** `q5h=<id>,qweek=<id>` → `{ q5h: id, qweek: id }`. */
function parseQuota(text) {
  if (text === undefined) return {};
  const out = {};
  for (const part of text.split(',')) {
    const [key, id, ...rest] = part.split('=');
    if (!QUOTA_KEYS.includes(key) || !id || rest.length > 0)
      throw new Error('--quota must be q5h=<id>,qweek=<id>.');
    out[key] = id;
  }
  return out;
}

/** The sub-issue's "Toca em:" → path patterns (anchors and ` (novo)` dropped). */
export function parseTouch(text) {
  return text
    .split(',')
    .map((e) =>
      e
        .replace(/`/g, '')
        .replace(/\s*\(novo\)\s*$/i, '')
        .replace(/#.*$/, '')
        .trim(),
    )
    .filter((e) => e !== '');
}

function patternRegex(pattern) {
  const body = pattern
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*');
  return new RegExp(`^${body}$`);
}

/** True when `file` matches a pattern (`*` stays within one path segment) or is one of the epic's records. */
export function inScope(file, patterns, epic) {
  const records = [`changelog/${epic}.md`, `docs/design-system/${epic}.md`];
  return [...patterns, ...records].some((p) => patternRegex(p).test(file));
}

function tailOf(text) {
  return text.replace(/\n+$/, '').split('\n').slice(-TAIL_LINES).join('\n');
}

function readTail(file) {
  return existsSync(file) ? tailOf(readFileSync(file, 'utf8')) : '';
}

function git(cwd, args) {
  return execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function gitOk(cwd, args) {
  try {
    git(cwd, args);
    return true;
  } catch {
    return false;
  }
}

/** Every changed or new path of the worktree (renames count with both names). */
function changedPaths(worktree) {
  const parts = git(worktree, ['status', '--porcelain=v1', '-z', '-uall']).split('\0');
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    files.push(entry.slice(3));
    if (entry[0] === 'R' || entry[0] === 'C') files.push(parts[++i]);
  }
  return files;
}

/** Restores a tracked path from HEAD, or deletes a new one. */
function revert(worktree, file) {
  if (gitOk(worktree, ['cat-file', '-e', `HEAD:${file}`]))
    git(worktree, ['restore', '--source=HEAD', '--staged', '--worktree', '--', file]);
  else {
    gitOk(worktree, ['rm', '-r', '-f', '--cached', '--ignore-unmatch', '-q', '--', file]);
    rmSync(path.join(worktree, file), { recursive: true, force: true });
  }
}

function scopeCheck(args) {
  const patterns = parseTouch(args.touch);
  const outside = changedPaths(args.worktree).filter(
    (f) => !inScope(f, patterns, args.epic),
  );
  for (const f of outside) revert(args.worktree, f);
  return outside;
}

/** Runs one command with its output appended to `logFile`; returns the exit code and the output it added. */
function runLogged(command, argv, options, logFile) {
  const before = existsSync(logFile) ? statSync(logFile).size : 0;
  const fd = openSync(logFile, 'a');
  let status;
  let signal;
  let error;
  try {
    const r = spawnSync(command, argv, { ...options, stdio: ['ignore', fd, fd] });
    status = r.status;
    signal = r.signal;
    error = r.error;
  } finally {
    closeSync(fd);
  }
  const added = readFileSync(logFile).subarray(before).toString('utf8');
  return { status, signal, error, output: added };
}

/**
 * Runs one command in a process group of its own, with its output appended to `logFile`. On `timeoutMs` the whole
 * group is killed (the command and every process it started, such as the headless CLI), and `error.code` is
 * `ETIMEDOUT`. Resolves to the exit code, the signal and the error, like `spawnSync`.
 */
export function runGroup(command, argv, { timeoutMs }, logFile) {
  const fd = openSync(logFile, 'a');
  return new Promise((resolve) => {
    let error;
    let child;
    try {
      child = spawn(command, argv, { stdio: ['ignore', fd, fd], detached: true });
    } catch (e) {
      closeSync(fd);
      resolve({ status: null, signal: null, error: e });
      return;
    }
    const timer = setTimeout(() => {
      error = Object.assign(new Error(`timed out after ${timeoutMs} ms`), {
        code: 'ETIMEDOUT',
      });
      killGroup(child.pid);
    }, timeoutMs);
    let done = false;
    const finish = (status, signal, e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      closeSync(fd);
      resolve({ status, signal, error: error ?? e });
    };
    child.once('error', (e) => finish(null, null, e));
    child.once('exit', (status, signal) => finish(status, signal, undefined));
  });
}

function killGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // the group is already gone
  }
}

async function runPrivateScript(args, runDir) {
  const argv = [
    '--workdir',
    args.worktree,
    '--prompt-file',
    args.prompt,
    '--allow-file',
    args.allow,
    '--out-dir',
    runDir,
    '--timeout',
    args.timeout,
  ];
  if (args.model) argv.push('--model', args.model);
  if (args.effort) argv.push('--effort', args.effort);
  const graceMs = (Number.parseInt(args.timeout, 10) + 2) * 60_000;
  const started = Date.now();
  const r = await runGroup(
    path.resolve(args.script),
    argv,
    { timeoutMs: graceMs },
    path.join(runDir, 'script.log'),
  );
  return { ...r, wall: Math.round((Date.now() - started) / 1000) };
}

/** The error log of the run folder: a file whose name has `err` in it (not the stream log). */
function errorLogTail(runDir) {
  const name = readdirSync(runDir).find((f) => /err/i.test(f) && !f.endsWith('.jsonl'));
  const own = name ? readTail(path.join(runDir, name)) : '';
  return own !== '' ? own : readTail(path.join(runDir, 'script.log'));
}

function describeRunFailure(run) {
  if (run.error?.code === 'ETIMEDOUT') return 'the private script timed out';
  if (run.error) return `the private script could not run: ${run.error.message}`;
  if (run.status === null)
    return `the private script was killed by ${run.signal ?? 'a signal'}`;
  if (run.status === SIGN_IN_EXIT)
    return `the private script could not decrypt the sign-in token (exit ${SIGN_IN_EXIT})`;
  return `the private script exited ${run.status}`;
}

/** A remaining fraction as `painel.py emit --usage` accepts it: digits, an optional decimal part, 0 to 1. */
function isFraction(text) {
  return /^[0-9]+(?:\.[0-9]+)?$/.test(text) && Number(text) <= 1;
}

/** The quota reading of one `quota.txt`: `before` and `after` blocks of `  <id> <fraction>` lines. */
export function readQuota(file) {
  const out = { before: {}, after: {} };
  if (!existsSync(file)) return out;
  let block = '';
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const head = /^\s*(before|after)\s*:?\s*$/i.exec(line);
    if (head) block = head[1].toLowerCase();
    else if (block) {
      const m = /^\s+(\S+)\s+(\S+)\s*$/.exec(line);
      if (m && isFraction(m[2])) out[block][m[1]] = m[2];
    }
  }
  return out;
}

export function usageString(usage) {
  const keys = [...USAGE_KEYS, ...QUOTA_KEYS].filter((k) => usage[k] !== undefined);
  return keys.map((k) => `${k}=${usage[k]}`).join(',');
}

function updateUsage(args, runDir, auditResult, wall) {
  const file = path.join(args['job-dir'], 'usage.json');
  let usage = {};
  try {
    usage = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    usage = {};
  }
  const add = (k, v) => {
    usage[k] = (Number.isFinite(usage[k]) ? usage[k] : 0) + v;
  };
  add('in', auditResult.input);
  add('out', auditResult.output);
  add('cache', auditResult.cache);
  add('wall', auditResult.duration > 0 ? Math.round(auditResult.duration) : wall);
  add('runs', 1);
  add('bypass', auditResult.bypass);
  const quota = readQuota(path.join(runDir, 'quota.txt'));
  for (const [key, id] of Object.entries(args.quota)) {
    const [first] = typeof usage[key] === 'string' ? usage[key].split('-') : [undefined];
    const before = first ?? quota.before[id];
    const after =
      quota.after[id] ??
      (typeof usage[key] === 'string' ? usage[key].split('-')[1] : undefined);
    if (before !== undefined && after !== undefined) usage[key] = `${before}-${after}`;
  }
  const ordered = {};
  for (const k of [...USAGE_KEYS, ...QUOTA_KEYS])
    if (usage[k] !== undefined) ordered[k] = usage[k];
  writeFileSync(file, `${JSON.stringify(ordered, null, 2)}\n`);
  return usageString(ordered);
}

/** The test files of a failed `npm test` whose every failure is a timeout, or null (any other failure, or none found). */
export function timeoutOnlyFiles(output) {
  const titles = [...output.matchAll(/^\u23af+ (.+?) \u23af+$/gm)].map((m) => m[1]);
  if (titles.length === 0 || titles.some((t) => !t.startsWith('Failed Tests')))
    return null;
  const fails = [
    ...output.matchAll(/^ *FAIL +(?:\|[^|]*\| +)?(\S+)[^\n]*\n\s*([^\n]*)/gm),
  ];
  const timedOut = /^(?:\w*Error: )?(?:Test|Hook) timed out in \d+ms/;
  if (fails.length === 0 || fails.some((m) => !timedOut.test(m[2]))) return null;
  return [...new Set(fails.map((m) => m[1]))].sort();
}

/** Stops at the first failed gate; a timeout-only `npm test` failure that passes on its one re-run adds its files to `flaky`. */
function runGates(args, logFile, flaky) {
  for (const [command, ...argv] of GATES) {
    const label = [command, ...argv].join(' ');
    const run = () => {
      writeFileSync(logFile, `$ ${label}\n`, { flag: 'a' });
      return runLogged(command, argv, { cwd: args.worktree }, logFile);
    };
    let r = run();
    const files =
      r.status !== 0 && label === 'npm test' ? timeoutOnlyFiles(r.output) : null;
    if (files) {
      writeFileSync(logFile, `flaky: ${files.join(', ')}\n`, { flag: 'a' });
      r = run();
      if (r.status === 0) flaky.push(...files);
    }
    if (r.status !== 0)
      return { gate: label, status: r.status, tail: tailOf(r.output), error: r.error };
  }
  return null;
}

/** The scope step: null when every changed path is in scope, else the failed report's reason and tail. */
function scopeStep(args) {
  let outside;
  try {
    outside = scopeCheck(args);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      reason: `scope check failed: ${message.split('\n')[0]}`,
      tail: tailOf(message),
    };
  }
  if (outside.length === 0) return null;
  return {
    reason: `${outside.length} changed path(s) outside the sub-issue's "Toca em:" were reverted`,
    tail: outside.slice(-TAIL_LINES).join('\n'),
  };
}

/**
 * The failure of the run or of its audit, or null. A security finding of the audit is always the `audit` step,
 * whatever the exit code (it is never retried); another audit failure of a failed run is the `run` step.
 */
function runOrAuditFailure(run, a, line, runDir) {
  const runReason = run.status === 0 ? '' : describeRunFailure(run);
  if (!a.ok && (a.security || runReason === ''))
    return {
      step: 'audit',
      reason: runReason ? `${a.reason}; ${runReason}` : a.reason,
      tail: line,
    };
  if (runReason === '') return null;
  const reason = a.ok ? runReason : `${runReason}; ${line}`;
  return { step: 'run', reason, tail: errorLogTail(runDir) };
}

export async function execute(args) {
  const n = Number.parseInt(args.run, 10);
  const jobDir = args['job-dir'];
  const runDir = path.join(jobDir, `run-${n}`);
  mkdirSync(runDir, { recursive: true });
  const report = (step, result, reason, tail, usage) => ({
    run: n,
    step,
    result,
    reason,
    tail,
    usage,
  });

  const run = await runPrivateScript(args, runDir);
  const a = audit(runDir, args.allow);
  const line = summaryLine(a);
  writeFileSync(path.join(jobDir, `audit-${n}.txt`), `${line}\n`);
  const usage = updateUsage(args, runDir, a, run.wall);
  const failed = (f) => report(f.step, 'failed', f.reason, f.tail, usage);

  const first = runOrAuditFailure(run, a, line, runDir);
  if (first) return failed(first);
  const scope = scopeStep(args);
  if (scope) return failed({ step: 'scope', ...scope });
  const flaky = [];
  const gate = runGates(args, path.join(jobDir, `gates-${n}.log`), flaky);
  if (gate)
    return failed({
      step: 'gates',
      reason: `${gate.gate} failed (exit ${gate.status ?? 'none'})`,
      tail: gate.tail,
    });
  // the gates (`npm run build`) can rewrite tracked files outside the scope: check again before the commit
  const after = scopeStep(args);
  if (after) return failed({ step: 'scope', ...after });
  const done = report('done', 'ok', '', '', usage);
  return flaky.length > 0 ? { ...done, flaky: flaky.join(', ') } : done;
}

export async function main(argv) {
  const r = await execute(parseArgs(argv));
  return { code: r.step === 'done' ? 0 : 1, line: JSON.stringify(r) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { code, line } = await main(process.argv.slice(2));
    process.stdout.write(`${line}\n`);
    process.exit(code);
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(2);
  }
}
