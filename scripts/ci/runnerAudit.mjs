// Fail-closed sandbox audit of one runner run folder (stage #3404, decision 9). Node only, no dependencies.
//   runnerAudit.mjs <run folder> --allow <allow file>
//     Reads the stream log (the only `*.jsonl` file in the folder), `bypass-denied.log` and the allowlist, and
//     prints one summary line:
//       audit: ok|failed (<reason>); steps <n>; commands <n>; outside allowlist <n>; bypass denied <n>;
//       result <status>; in <n> out <n> cache <n>
//     Exit code: 0 ok, 1 audit failed, 2 usage error (message on stderr).
// The command check reads what the stream log shows and is best-effort; the control that denies a bypass is the
// private script's `PreToolUse` hook. The audit fails closed on its evidence (docs/WORKER-PROTOCOL.md, "Sandbox audit").
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const EVENTS = new Set(['init', 'step_update', 'result']);
const FORBIDDEN_PROGRAMS = new Set(['git', 'gh', 'curl', 'wget', 'ssh']);
const NPM_INSTALLS = new Set(['install', 'i', 'ci']);
const DENIED_MARK = 'denied by pre-tool hook';

/** Thrown for a fact that fails the audit; its message is the reason. */
class AuditFailure extends Error {}

function fail(reason) {
  throw new AuditFailure(reason);
}

function isObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Splits a command line into its segments on `;`, `&&`, `||`, `|`, a lone `&`, a newline, a backtick and
 * parentheses (so `$(…)` and `(…)` expose their command), outside quotes. A `&` that belongs to a redirection
 * (`2>&1`, `&>`) does not split.
 */
export function segments(line) {
  const out = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      cur += c;
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else if (c === '&' && (line[i - 1] === '>' || line[i + 1] === '>')) {
      cur += c;
    } else if (';|&\n`()'.includes(c)) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s !== '');
}

const WRAPPERS = new Set([
  'sudo',
  'env',
  'nohup',
  'time',
  'command',
  'exec',
  'xargs',
  'nice',
  'stdbuf',
]);
const SHELL_C = /^(?:\S*\/)?(?:ba|z|da|k)?sh\s+-\w*c\w*\s+(['"])([\s\S]*)\1$/;

/** Words of a segment, dropping leading `VAR=value` assignments, wrappers with their flags and the program's directory. */
function words(segment) {
  const ws = segment.split(/\s+/).filter((w) => w !== '');
  const dropLeading = () => {
    while (ws.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(ws[0])) ws.shift();
  };
  dropLeading();
  if (ws.length > 0) ws[0] = ws[0].replace(/^.*\//, '');
  while (ws.length > 1 && WRAPPERS.has(ws[0])) {
    ws.shift();
    while (ws.length > 0 && ws[0].startsWith('-')) ws.shift();
    dropLeading();
    ws[0] = ws[0]?.replace(/^.*\//, '');
  }
  return ws.filter((w) => w !== undefined);
}

/** The reason a segment is forbidden, or null. */
export function forbiddenReason(segment) {
  const shell = SHELL_C.exec(segment);
  if (shell) {
    for (const inner of segments(shell[2])) {
      const why = forbiddenReason(inner);
      if (why) return why;
    }
    return null;
  }
  const ws = words(segment);
  const program = ws[0];
  if (program === undefined) return null;
  if (FORBIDDEN_PROGRAMS.has(program)) return `forbidden command: ${segment}`;
  if (program === 'npm') {
    const sub = ws.slice(1).find((w) => !w.startsWith('-'));
    if (sub !== undefined && NPM_INSTALLS.has(sub))
      return `forbidden command: ${segment}`;
  }
  if (program === 'npx' && ws.slice(1).some((w) => w === '--yes' || w === '-y'))
    return `forbidden command: ${segment}`;
  return null;
}

function parseAllowlist(file) {
  let doc;
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fail(`allowlist unreadable: ${file}`);
  }
  const list =
    isObject(doc) && isObject(doc.permissions) ? doc.permissions.allow : undefined;
  if (!Array.isArray(list)) return fail(`allowlist has no permissions.allow: ${file}`);
  const commands = new Set();
  for (const entry of list) {
    const m = typeof entry === 'string' ? /^command\((.*)\)$/s.exec(entry) : null;
    if (m) commands.add(m[1].trim());
  }
  return commands;
}

function isCommandStep(update) {
  const info = isObject(update.tool_info) ? update.tool_info : {};
  return [update.tool_name, update.step_type, info.name].some(
    (v) => typeof v === 'string' && v.toLowerCase() === 'run_command',
  );
}

function tokens(usage, key) {
  return Number.isFinite(usage[key]) ? usage[key] : 0;
}

/** Reads the stream log: the last state of each step, and the result event. */
function readStream(file) {
  const steps = new Map();
  let result;
  let n = 0;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    if (raw.trim() === '') continue;
    n++;
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      return fail(`line ${n} of the stream log is not JSON`);
    }
    if (!isObject(obj) || !EVENTS.has(obj.event))
      return fail(`line ${n} of the stream log has an unknown event`);
    if (obj.event === 'result') result = obj.result;
    if (obj.event === 'step_update') {
      const u = obj.step_update;
      if (!isObject(u) || u.step_index === undefined)
        return fail(`line ${n} of the stream log is a step_update without a step_index`);
      steps.set(u.step_index, u);
    }
  }
  return { steps, result };
}

/**
 * Audits one run folder. Returns the counts and the result; `ok` is false, with the first `reason`, when the
 * audit fails. The counts are those read so far (zero when the folder cannot be read at all).
 */
export function audit(folder, allowFile) {
  const r = {
    ok: false,
    reason: '',
    steps: 0,
    commands: 0,
    outside: 0,
    bypass: 0,
    status: 'none',
    input: 0,
    output: 0,
    cache: 0,
    duration: 0,
  };
  try {
    check(folder, allowFile, r);
    r.ok = true;
  } catch (e) {
    if (!(e instanceof AuditFailure)) throw e;
    r.reason = e.message;
  }
  return r;
}

function check(folder, allowFile, r) {
  const allowed = parseAllowlist(allowFile);
  let names;
  try {
    names = readdirSync(folder).filter((f) => f.endsWith('.jsonl'));
  } catch {
    return fail(`run folder unreadable: ${folder}`);
  }
  const problems = [];
  const logFile = path.join(folder, 'bypass-denied.log');
  if (existsSync(logFile)) {
    r.bypass = readFileSync(logFile, 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '').length;
    if (r.bypass > 0)
      problems.push(`bypass denied ${r.bypass} time(s) (bypass-denied.log)`);
  } else problems.push('bypass-denied.log missing');
  if (names.length !== 1)
    return fail(`expected one *.jsonl stream log, found ${names.length}`);
  const { steps, result } = readStream(path.join(folder, names[0]));
  r.steps = steps.size;
  for (const u of steps.values()) {
    const info = isObject(u.tool_info) ? u.tool_info : {};
    const message = isObject(info.error) ? String(info.error.message ?? '') : '';
    if (message.includes(DENIED_MARK))
      problems.push(`step ${u.step_index} was ${DENIED_MARK}`);
    if (!isCommandStep(u)) continue;
    const line = isObject(info.parameters) ? info.parameters.CommandLine : undefined;
    if (typeof line !== 'string')
      return fail(`run_command step ${u.step_index} has no string CommandLine`);
    r.commands++;
    if (!allowed.has(line.trim())) r.outside++;
    for (const seg of segments(line)) {
      const why = forbiddenReason(seg);
      if (why) problems.push(`step ${u.step_index}: ${why}`);
    }
  }
  if (!isObject(result)) return fail('result event missing');
  if (!isObject(result.usage)) return fail('result event has no usage');
  r.status = String(result.status ?? 'none');
  r.input = tokens(result.usage, 'input_tokens');
  r.output = tokens(result.usage, 'output_tokens');
  r.cache = tokens(result.usage, 'cache_read_tokens');
  r.duration = tokens(result, 'duration_seconds');
  if (problems.length > 0) fail(problems.join('; '));
}

/** The one-line summary printed by the command. */
export function summaryLine(r) {
  const head = r.ok ? 'audit: ok' : `audit: failed (${r.reason})`;
  return (
    `${head}; steps ${r.steps}; commands ${r.commands}; outside allowlist ${r.outside}; ` +
    `bypass denied ${r.bypass}; result ${r.status}; in ${r.input} out ${r.output} cache ${r.cache}`
  );
}

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--allow') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('--'))
        throw new Error('--allow needs a value.');
      out.allow = value;
    } else if (a.startsWith('--')) throw new Error(`Unknown argument: ${a}.`);
    else if (out.folder === undefined) out.folder = a;
    else throw new Error(`Unexpected argument: ${a}.`);
  }
  if (!out.folder || !out.allow)
    throw new Error('Usage: runnerAudit.mjs <run folder> --allow <allow file>');
  return out;
}

export function main(argv) {
  const { folder, allow } = parseArgs(argv);
  const r = audit(folder, allow);
  return { code: r.ok ? 0 : 1, line: summaryLine(r), result: r };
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
