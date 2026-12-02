// The mechanical steps of one headless runner run (stage #3404, decision 20). Node only, no dependencies.
//   runnerSteps.mjs --job-dir <dir> --run <n> --worktree <dir> --script <private script> --prompt <file>
//     --allow <file> --touch "<the sub-issue's Toca em:>" --epic <name> --timeout <minutes>m
//     [--model <m>] [--effort <e>] [--quota q5h=<id>,qweek=<id>]
//   In order: the private script (output to `run-<n>/script.log`); the audit (`audit-<n>.txt`); only when the
//   audit passed and the run exited 0, the scope check; then the gates (`gates-<n>.log`). It stops at the first
//   failure and updates `<job-dir>/usage.json`. It prints one JSON line
//     {"run", "step": "run|audit|scope|gates|done", "result": "ok|failed", "reason", "tail", "usage"}
//   and exits 0 on `done`, 1 on a failed step and 2 on a usage error (message on stderr).
// The private script is only an argument: nothing here names it (docs/WORKER-PROTOCOL.md, "The runner script").
import { execFileSync, spawnSync } from 'node:child_process';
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

function runPrivateScript(args, runDir) {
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
  const r = runLogged(
    path.resolve(args.script),
    argv,
    { timeout: graceMs },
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

/** The quota reading of one `quota.txt`: `before` and `after` blocks of `  <id> <fraction>` lines. */
export function readQuota(file) {
  const out = { before: {}, after: {} };
  if (!existsSync(file)) return out;
  let block = '';
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const head = /^\s*(before|after)\s*:?\s*$/i.exec(line);
    if (head) block = head[1].toLowerCase();
    else if (block) {
      const m = /^\s+(\S+)\s+([0-9]*\.?[0-9]+)\s*$/.exec(line);
      if (m) out[block][m[1]] = m[2];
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

function runGates(args, logFile) {
  for (const [command, ...argv] of GATES) {
    const label = [command, ...argv].join(' ');
    writeFileSync(logFile, `$ ${label}\n`, { flag: 'a' });
    const r = runLogged(command, argv, { cwd: args.worktree }, logFile);
    if (r.status !== 0)
      return { gate: label, status: r.status, tail: tailOf(r.output), error: r.error };
  }
  return null;
}

export function execute(args) {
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

  const run = runPrivateScript(args, runDir);
  const a = audit(runDir, args.allow);
  const line = summaryLine(a);
  writeFileSync(path.join(jobDir, `audit-${n}.txt`), `${line}\n`);
  const usage = updateUsage(args, runDir, a, run.wall);
  const failed = (step, reason, tail) => report(step, 'failed', reason, tail, usage);

  if (run.status !== 0) {
    const reason = describeRunFailure(run);
    return failed('run', a.ok ? reason : `${reason}; ${line}`, errorLogTail(runDir));
  }
  if (!a.ok) return failed('audit', a.reason, line);
  let outside;
  try {
    outside = scopeCheck(args);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return failed(
      'scope',
      `scope check failed: ${message.split('\n')[0]}`,
      tailOf(message),
    );
  }
  if (outside.length > 0)
    return failed(
      'scope',
      `${outside.length} changed path(s) outside the sub-issue's "Toca em:" were reverted`,
      outside.slice(-TAIL_LINES).join('\n'),
    );
  const gate = runGates(args, path.join(jobDir, `gates-${n}.log`));
  if (gate)
    return failed(
      'gates',
      `${gate.gate} failed (exit ${gate.status ?? 'none'})`,
      gate.tail,
    );
  return report('done', 'ok', '', '', usage);
}

export function main(argv) {
  const r = execute(parseArgs(argv));
  return { code: r.step === 'done' ? 0 : 1, line: JSON.stringify(r) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { code, line } = main(process.argv.slice(2));
    process.stdout.write(`${line}\n`);
    process.exit(code);
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(2);
  }
}
