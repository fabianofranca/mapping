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
 * (`2>&1`, `&>`) does not split, and a backslash-escaped character never splits or opens a quote. A `$(…)` or a
 * backtick substitution inside double quotes still runs, so its command is added as segments of its own.
 */
export function segments(line) {
  const s = { out: [], cur: '', quote: '' };
  for (let i = 0; i < line.length; i++) i = segmentStep(s, line, i);
  s.out.push(s.cur);
  return s.out.map((x) => x.trim()).filter((x) => x !== '');
}

const SPLITTERS = ';|&\n`()';

/** Reads `line[i]` into the segmenter state; returns the index of the last character it consumed. */
function segmentStep(s, line, i) {
  const c = line[i];
  if (c === '\\' && s.quote !== "'") {
    s.cur += line.slice(i, i + 2);
    return i + 1;
  }
  if (s.quote === '') return unquotedStep(s, line, i);
  if (s.quote === '"' && (c === '`' || line.startsWith('$(', i)))
    return substitution(s, line, i);
  s.cur += c;
  if (c === s.quote) s.quote = '';
  return i;
}

function unquotedStep(s, line, i) {
  const c = line[i];
  const redirect = c === '&' && (line[i - 1] === '>' || line[i + 1] === '>');
  if (!redirect && SPLITTERS.includes(c)) {
    s.out.push(s.cur);
    s.cur = '';
    return i;
  }
  if (c === '"' || c === "'") s.quote = c;
  s.cur += c;
  return i;
}

/** A `$(…)` or backtick substitution inside double quotes: its command becomes segments; the text stays. */
function substitution(s, line, i) {
  const backtick = line[i] === '`';
  const end = backtick ? closing(line, i + 1, '', '`') : closing(line, i + 2, '(', ')');
  for (const inner of segments(line.slice(i + (backtick ? 1 : 2), end)))
    s.out.push(inner);
  s.cur += line.slice(i, end + 1);
  return end;
}

/** The index of the `close` that ends a substitution opened before `from` (the line's end when none does). */
function closing(line, from, open, close) {
  let depth = 1;
  for (let j = from; j < line.length; j++) {
    if (line[j] === '\\') j++;
    else if (line[j] === open) depth++;
    else if (line[j] === close && --depth === 0) return j;
  }
  return line.length;
}

/** Splits one segment into words, removing quotes and backslash escapes. */
export function tokenize(segment) {
  const s = { words: [], cur: null, quote: '' };
  for (let i = 0; i < segment.length; i++)
    i += tokenStep(s, segment[i], segment.slice(i + 1, i + 2));
  if (s.cur !== null) s.words.push(s.cur);
  return s.words;
}

/** Reads one character into the tokenizer state; returns how many more characters it consumed. */
function tokenStep(s, c, next) {
  if (s.quote === '' && /\s/.test(c)) {
    if (s.cur !== null) s.words.push(s.cur);
    s.cur = null;
    return 0;
  }
  if (s.cur === null) s.cur = '';
  if (c === '\\' && s.quote !== "'") {
    s.cur += next;
    return 1;
  }
  if (c === s.quote) s.quote = '';
  else if (s.quote === '' && QUOTES.includes(c)) s.quote = c;
  else s.cur += c;
  return 0;
}

const QUOTES = `"'`;
const WRAPPERS = new Set([
  'sudo',
  'doas',
  'env',
  'nohup',
  'time',
  'timeout',
  'command',
  'exec',
  'xargs',
  'nice',
  'ionice',
  'stdbuf',
  'setsid',
  'taskset',
  'chrt',
  'flock',
  'watch',
]);
const SHELLS = /^(?:ba|z|da|k)?sh$/;
const SHELL_C_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/;
// Every alias of `npm install`, `npm install-test`, `npm ci` and `npm install-ci-test` (npm 10).
const NPM_INSTALLS = new Set([
  'install',
  'add',
  'i',
  'in',
  'ins',
  'inst',
  'insta',
  'instal',
  'isnt',
  'isnta',
  'isntal',
  'isntall',
  'install-test',
  'it',
  'ci',
  'clean-install',
  'ic',
  'install-clean',
  'isntall-clean',
  'install-ci-test',
  'cit',
  'clean-install-test',
  'sit',
]);

function base(word) {
  return word.replace(/^.*\//, '');
}

/**
 * The reason a segment is forbidden, or null. After a wrapper (`sudo`, `timeout`, `nice -n 10`…) the program is
 * not told apart from the wrapper's flags and their values: every later word is checked as a program (fail closed).
 */
export function forbiddenReason(segment) {
  const ws = tokenize(segment);
  while (ws.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(ws[0])) ws.shift();
  if (ws.length === 0) return null;
  const starts = WRAPPERS.has(base(ws[0])) ? ws.length : 1;
  for (let i = 0; i < starts; i++) {
    const why = programReason(ws.slice(i), segment);
    if (why) return why;
  }
  return null;
}

/** The reason the command that starts at `ws[0]` is forbidden, or null. */
function programReason(ws, segment) {
  const program = base(ws[0]);
  const forbidden = `forbidden command: ${segment}`;
  if (FORBIDDEN_PROGRAMS.has(program)) return forbidden;
  if (SHELLS.test(program)) return shellReason(ws);
  const args = ws.slice(1);
  if (program === 'npm') {
    const end = args.indexOf('--');
    const own = end === -1 ? args : args.slice(0, end);
    if (own.some((w) => NPM_INSTALLS.has(w))) return forbidden;
  }
  if (program === 'npx' && args.some((w) => w === '--yes' || w === '-y'))
    return forbidden;
  return null;
}

/** `sh -c '<script>'` (any flags with `c`, any later arguments): the script's own segments are checked. */
function shellReason(ws) {
  const flag = ws.findIndex((w, i) => i > 0 && SHELL_C_FLAG.test(w));
  if (flag === -1 || ws[flag + 1] === undefined) return null;
  for (const inner of segments(ws[flag + 1])) {
    const why = forbiddenReason(inner);
    if (why) return why;
  }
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
 * audit fails. The counts are those read so far (zero when the folder cannot be read at all). `security` is true
 * when the failure holds a security finding (a denied bypass or step, a forbidden command) or comes from an
 * unexpected error while reading the folder (fail closed): such a run is never retried. A missing
 * `bypass-denied.log` or stream log fails the audit without being a finding (a run that never started has none).
 */
export function audit(folder, allowFile) {
  const r = {
    ok: false,
    reason: '',
    security: false,
    findings: [],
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
    failWith(r, e);
  }
  return r;
}

function failWith(r, e) {
  const found = r.findings.join('; ');
  if (!(e instanceof AuditFailure)) {
    const message = e instanceof Error ? e.message : String(e);
    r.reason = [`audit error: ${message}`, found].filter((x) => x !== '').join('; ');
    r.security = true;
    return;
  }
  r.reason = e.message.includes(found) ? e.message : `${e.message}; ${found}`;
  r.security = found !== '';
}

function check(folder, allowFile, r) {
  const allowed = parseAllowlist(allowFile);
  let names;
  try {
    names = readdirSync(folder).filter((f) => f.endsWith('.jsonl'));
  } catch {
    return fail(`run folder unreadable: ${folder}`);
  }
  const problems = r.findings;
  const missing = [];
  const logFile = path.join(folder, 'bypass-denied.log');
  if (existsSync(logFile)) {
    r.bypass = readFileSync(logFile, 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '').length;
    if (r.bypass > 0)
      problems.push(`bypass denied ${r.bypass} time(s) (bypass-denied.log)`);
  } else missing.push('bypass-denied.log missing');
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
  if (problems.length + missing.length > 0) fail([...problems, ...missing].join('; '));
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
