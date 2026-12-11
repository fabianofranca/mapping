#!/usr/bin/env node
// The discovery measurement runner (stage #3088, decisions 28 to 36). Four fixed cases, each given to a fresh agent
// that holds two MCP servers (a design stand-in and the Mapping server under test) and writes a library; a fresh
// reviewer scores how faithful the library's drawing is to the reference. Run on demand by an agent session, never by
// CI or by the cloud tester (they only run `--dry-run`). The procedure and the index of the measurements are in
// `README.md`.
//
//   node scripts/testing/discovery-bench/bench.mjs <command> [options]
//
// Commands (each resumable: a case already done is skipped):
//   prepare              builds the Mapping server (or takes `--mcp`), draws the references from the answer key
//   run                  one empty folder and one fresh agent per case
//   collect              reads both logs, validates the library, draws it in both modes
//   review               one fresh reviewer per case, with the rubric; its JSON is validated (one retry)
//   report --label <l>   writes `results/run-<nn>-<label>.json` and prints the table
//   compare <a> <b>      per part the difference, with the moved and dropped flags, and the process side by side
//
// Options: --work <dir> (default: a folder in the system temp), --results <dir>, --case <id>, --parallel <n> (agents at
// once, default 2), --timeout-minutes <n> (default 20), --agent-cmd <template>, --reviewer-cmd <template>,
// --mcp <file> (the Mapping server to measure), --dry-run (the scripted agent, reviewer and server of `dry-run.mjs`).
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { McpClient } from '../screen-bench/mcpclient.mjs';
import * as metrics from './metrics.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');

const COMMANDS = ['prepare', 'run', 'collect', 'review', 'report', 'compare'];
const DEFAULT_TIMEOUT_MINUTES = 20;
/** The drawing modes of the answer key, and the container background the harness gives each (the key's surface). */
const MODES = ['light', 'dark'];
const BACKGROUND = { light: '#FFFFFF', dark: '#17181C' };

// The agent and reviewer command templates (decisions 32 and 33). `{mcpConfig}` is the case's `.mcp.json`. The prompt
// always arrives on stdin. File access stays inside the folder the client starts in: with no path rule, `acceptEdits`
// and `dontAsk` let the file tools work in the working folder only.
const AGENT_TEMPLATE =
  'claude -p --model claude-sonnet-5-5 --effort medium --output-format json --mcp-config {mcpConfig} --strict-mcp-config ' +
  '--setting-sources project --tools Read,Write,Edit,Glob,Grep,ListMcpResourcesTool,ReadMcpResourceTool ' +
  '--allowedTools mcp__mapping,mcp__design --permission-mode acceptEdits --no-session-persistence';
const REVIEWER_TEMPLATE =
  'claude -p --model claude-opus-5-5 --effort high --output-format json --setting-sources project --tools Read ' +
  '--permission-mode dontAsk --no-session-persistence';
const DRY_AGENT_TEMPLATE = `node ${path.join(HERE, 'dry-run.mjs')} agent --mcp-config {mcpConfig}`;
const DRY_REVIEWER_TEMPLATE = `node ${path.join(HERE, 'dry-run.mjs')} reviewer`;

class UsageError extends Error {}

// --------------------------------------------------------------------------------------------------
// Options and small helpers.

function parseArgs(argv) {
  const options = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) options._.push(arg);
    else if (arg === '--dry-run' || arg === '--help') options[arg.slice(2)] = true;
    else {
      const value = argv[++i];
      if (value === undefined) throw new UsageError(`${arg} needs a value`);
      options[arg.slice(2)] = value;
    }
  }
  return options;
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
};
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const fileOrNull = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

function loadData() {
  return {
    cases: readJson(path.join(HERE, 'cases.json')),
    rubric: readJson(path.join(HERE, 'rubric.json')),
  };
}

/** A numeric option: a finite number of at least `min`, else a usage error. */
function numberOption(options, name, fallback, min) {
  const value = Number(options[name] ?? fallback);
  if (!Number.isFinite(value) || value < min)
    throw new UsageError(`--${name} must be a number of ${min} or more`);
  return value;
}

function context(options) {
  const work = path.resolve(options.work ?? path.join(tmpdir(), 'discovery-bench'));
  if (!path.relative(REPO, work).startsWith('..'))
    throw new UsageError(
      `--work must be outside the repository (${work}): the agent would read its CLAUDE.md and skills`,
    );
  const dry = options['dry-run'] === true;
  const seconds =
    options['timeout-seconds'] === undefined
      ? numberOption(options, 'timeout-minutes', DEFAULT_TIMEOUT_MINUTES, 0.1) * 60
      : numberOption(options, 'timeout-seconds', 0, 1);
  return {
    options,
    dry,
    work,
    refs: path.join(work, 'refs'),
    refsRoot: path.join(work, 'refs-root'),
    candRoot: path.join(work, 'cand-root'),
    runs: path.join(work, 'runs'),
    mcpFile: path.join(work, 'mapping-mcp.js'),
    // a dry run never writes into the committed results
    results: path.resolve(
      options.results ?? (dry ? path.join(work, 'results') : path.join(HERE, 'results')),
    ),
    agentTemplate: options['agent-cmd'] ?? (dry ? DRY_AGENT_TEMPLATE : AGENT_TEMPLATE),
    reviewerTemplate:
      options['reviewer-cmd'] ?? (dry ? DRY_REVIEWER_TEMPLATE : REVIEWER_TEMPLATE),
    timeoutMs: seconds * 1000,
    parallel: Math.floor(numberOption(options, 'parallel', 2, 1)),
  };
}

/** The cases to work on, narrowed by `--case`, each with its folders. */
function casesOf(ctx, cases) {
  const chosen = ctx.options.case
    ? cases.filter((c) => c.id === ctx.options.case)
    : cases;
  if (chosen.length === 0) throw new UsageError(`no case "${ctx.options.case}"`);
  return chosen.map((c) => {
    const dir = path.join(ctx.runs, c.id);
    return { case: c, name: c.id, dir, agent: path.join(dir, 'agent') };
  });
}

/** Splits a command template into words; double quotes keep a word together. */
function splitCommand(template, values = {}) {
  const words = [];
  const pattern = /"([^"]*)"|(\S+)/g;
  let match;
  while ((match = pattern.exec(template)) !== null) words.push(match[1] ?? match[2]);
  return words.map((w) => w.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all));
}

/** Runs a command with the text on stdin; resolves with `{ code, stdout, stderr, timedOut }`. */
function runCommand(words, { cwd, input, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn(words[0], words.slice(1), {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: 127, stdout, stderr: stderr + error.message, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr, timedOut });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

/** The client's JSON reply (`claude -p --output-format json`): `{ result, total_cost_usd, ... }`, or null. */
function clientReply(stdout) {
  const tryParse = (text) => {
    try {
      const value = JSON.parse(text);
      return value && typeof value === 'object' ? value : null;
    } catch {
      return null;
    }
  };
  const whole = tryParse(stdout.trim());
  if (whole) return whole;
  const lines = stdout.trim().split('\n');
  return tryParse(lines[lines.length - 1] ?? '');
}

/** Runs `task` over the items, `size` at a time; a failing item does not stop the others, and the failures throw at the end. */
async function pool(items, size, task) {
  const queue = [...items];
  const failures = [];
  const workers = Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      try {
        await task(item);
      } catch (error) {
        failures.push(error.message);
        console.error(`[bench] ${error.message}`);
      }
    }
  });
  await Promise.all(workers);
  if (failures.length > 0)
    throw new Error(`${failures.length} item(s) failed:\n  ${failures.join('\n  ')}`);
}

function git(args) {
  const out = spawnSync('git', args, { cwd: REPO, encoding: 'utf8' });
  return out.status === 0 ? out.stdout.trim() : '';
}

const state = (ctx) => readJson(path.join(ctx.work, 'state.json'));

// --------------------------------------------------------------------------------------------------
// The servers.

/** The Mapping server's command: the one under test, or the stand-in of `--dry-run`. `roots` are its `--root`s. */
function mappingCommand(ctx, roots) {
  const rootArgs = roots.flatMap((r) => ['--root', r]);
  if (ctx.dry)
    return {
      command: process.execPath,
      args: [path.join(HERE, 'dry-run.mjs'), 'server', ...rootArgs],
    };
  return { command: process.execPath, args: [ctx.mcpFile, ...rootArgs] };
}

function designCommand(ctx) {
  return {
    command: process.execPath,
    args: [
      path.join(HERE, 'design-server.mjs'),
      '--export',
      path.join(HERE, 'export'),
      '--images',
      ctx.refs,
    ],
  };
}

async function withMapping(ctx, roots, task) {
  const server = mappingCommand(ctx, roots);
  const client = new McpClient(server.command, server.args, { cwd: ctx.work });
  await client.start();
  try {
    return await task(client);
  } finally {
    client.close();
  }
}

/** The agent's `.mcp.json`: the two servers, each behind the recorder, the logs outside the agent's folder. */
function writeMcpConfig(ctx, file, agentDir, logs) {
  const behind = (log, server) => ({
    command: process.execPath,
    args: [
      path.join(HERE, '..', 'screen-bench', 'recorder.mjs'),
      log,
      '--',
      server.command,
      ...server.args,
    ],
  });
  writeJson(file, {
    mcpServers: {
      mapping: behind(logs.mapping, mappingCommand(ctx, [agentDir])),
      design: behind(logs.design, designCommand(ctx)),
    },
  });
}

// --------------------------------------------------------------------------------------------------
// Drawing: the answer key and the agent's library, with the same batch.

/** The batch that draws a case's instances with the library at `file`: `<specId>/<typeId>` markings in one container. */
function drawingBatch(c, { file, specId, mode }) {
  return [
    { op: 'apply_specialization', file },
    {
      op: 'add_container',
      as: '$ref',
      name: c.name,
      width: c.container.width,
      height: c.container.height,
      background: BACKGROUND[mode],
    },
    ...c.instances.map((instance) => ({
      op: 'create_marking',
      container: '$ref',
      annotation: { type: `${specId}/${c.typeId}`, values: instance.values },
      rect: instance.rect,
    })),
  ];
}

/** Draws a case in each mode into a throwaway project under `root`; returns `[{ mode, png }]` or throws. */
async function drawCase(client, root, c, { file, specId }) {
  const project = path.join(root, `draw-${c.id}`);
  mkdirSync(root, { recursive: true });
  rmSync(project, { recursive: true, force: true });
  const created = await client.call('create_project', {
    path: `draw-${c.id}`,
    name: `draw-${c.id}`,
    root,
  });
  if (created.isError) throw new Error(`create_project draw-${c.id}: ${created.text}`);
  const drawn = [];
  for (const mode of MODES) {
    const answer = await client.call('render_container', {
      project,
      ref: '$ref',
      drawingMode: mode,
      operations: drawingBatch(c, { file, specId, mode }),
    });
    const png = answer.images[0];
    if (answer.isError || !png)
      throw new Error(`drawing ${c.id} in ${mode}: ${answer.text.slice(0, 300)}`);
    drawn.push({ mode, png: Buffer.from(png.data, 'base64') });
  }
  return drawn;
}

// --------------------------------------------------------------------------------------------------
// prepare

function must(result, what) {
  if (result.status !== 0)
    throw new Error(
      `${what} failed${result.error ? ` (${result.error.message})` : ''}:\n${result.stderr || result.stdout}`,
    );
}

/** The Mapping server to measure, copied to `<work>/mapping-mcp.js`: `--mcp <file>`, or the commit's own build. */
function placeServer(ctx) {
  if (ctx.dry) return { source: 'dry-run' };
  let source = ctx.options.mcp ? path.resolve(ctx.options.mcp) : null;
  if (!source) {
    must(
      spawnSync('npm', ['run', 'build:mcp'], {
        cwd: REPO,
        encoding: 'utf8',
        maxBuffer: 1 << 28,
      }),
      'npm run build:mcp',
    );
    source = path.join(REPO, 'dist-mcp', 'mapping-mcp.js');
  }
  if (!existsSync(source)) throw new UsageError(`no Mapping server at ${source}`);
  cpSync(source, ctx.mcpFile);
  const sha256 = createHash('sha256').update(readFileSync(ctx.mcpFile)).digest('hex');
  return { source: ctx.options.mcp ? source : 'built from this commit', sha256 };
}

async function prepare(ctx) {
  const { cases } = loadData();
  // A new measurement starts clean: the cases of an earlier one are not reused.
  for (const dir of [ctx.runs, ctx.refs, ctx.refsRoot, ctx.candRoot])
    rmSync(dir, { recursive: true, force: true });
  mkdirSync(ctx.work, { recursive: true });
  mkdirSync(ctx.refs, { recursive: true });
  const server = placeServer(ctx);
  cpSync(path.join(HERE, 'answer-key'), path.join(ctx.refsRoot, 'key'), {
    recursive: true,
  });
  await withMapping(ctx, [ctx.refsRoot], async (client) => {
    for (const c of cases)
      for (const { mode, png } of await drawCase(client, ctx.refsRoot, c, {
        file: 'key',
        specId: 'key',
      }))
        writeFileSync(path.join(ctx.refs, `${c.id}-${mode}.png`), png);
  });
  writeJson(path.join(ctx.work, 'state.json'), {
    preparedAt: new Date().toISOString(),
    commit: git(['rev-parse', 'HEAD']),
    dirty: git(['status', '--porcelain']) !== '',
    mcp: server,
    dryRun: ctx.dry,
  });
  console.log(
    `prepared ${ctx.work}\nMapping server: ${server.source}; references drawn: ${cases.map((c) => c.id).join(', ')}`,
  );
}

// --------------------------------------------------------------------------------------------------
// run

function agentPrompt(c) {
  return readFileSync(path.join(HERE, 'prompt-agent.md'), 'utf8')
    .replaceAll('{{node}}', c.node)
    .replaceAll('{{typeId}}', c.typeId);
}

async function runCase(ctx, item) {
  const runFile = path.join(item.dir, 'run.json');
  if (existsSync(runFile)) return console.log(`skip ${item.name} (done)`);
  rmSync(item.dir, { recursive: true, force: true });
  mkdirSync(item.agent, { recursive: true });
  const config = path.join(item.agent, '.mcp.json');
  const logs = {
    mapping: path.join(item.dir, 'mapping.jsonl'),
    design: path.join(item.dir, 'design.jsonl'),
  };
  writeMcpConfig(ctx, config, item.agent, logs);
  const prompt = agentPrompt(item.case);
  writeFileSync(path.join(item.dir, 'prompt.md'), prompt);
  const words = splitCommand(ctx.agentTemplate, { mcpConfig: config });
  const started = Date.now();
  console.log(`run ${item.name}`);
  const out = await runCommand(words, {
    cwd: item.agent,
    input: prompt,
    timeoutMs: ctx.timeoutMs,
  });
  writeFileSync(path.join(item.dir, 'agent.out.txt'), out.stdout);
  writeFileSync(path.join(item.dir, 'agent.err.txt'), out.stderr);
  const reply = clientReply(out.stdout);
  writeJson(runFile, {
    case: item.case.id,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    exitCode: out.code,
    timedOut: out.timedOut,
    agentError: !out.timedOut && (out.code !== 0 || reply?.is_error === true),
    costUsd: typeof reply?.total_cost_usd === 'number' ? reply.total_cost_usd : null,
    // tokens by billing class, so a measurement can tell cache misses from longer runs
    usage: reply?.usage && typeof reply.usage === 'object' ? reply.usage : null,
  });
}

async function run(ctx) {
  const { cases } = loadData();
  if (!existsSync(path.join(ctx.work, 'state.json')))
    throw new UsageError('run `prepare` first');
  await pool(casesOf(ctx, cases), ctx.parallel, (item) => runCase(ctx, item));
}

// --------------------------------------------------------------------------------------------------
// collect

/** The id of the specialization the agent wrote: the JSON with `"format": "mapping-spec"` at the root of `library/`. */
function libraryIdOf(agentDir) {
  const dir = path.join(agentDir, 'library');
  if (!existsSync(dir)) return null;
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort()) {
    try {
      const doc = readJson(path.join(dir, name));
      if (doc?.format === 'mapping-spec' && typeof doc.id === 'string') return doc.id;
    } catch {
      // not a JSON the harness can read: the validation says so
    }
  }
  return null;
}

function outcomeOf(specId, run) {
  if (specId) return 'library';
  if (run.timedOut) return 'timeout';
  return run.agentError ? 'agent-error' : 'no-library';
}

async function drawCandidate(ctx, item, specId) {
  const drawings = [];
  const dir = path.join(item.dir, 'drawings');
  mkdirSync(dir, { recursive: true });
  await withMapping(ctx, [ctx.candRoot, item.agent], async (client) => {
    for (const { mode, png } of await drawCase(client, ctx.candRoot, item.case, {
      file: 'library',
      specId,
    })) {
      writeFileSync(path.join(dir, `${mode}.png`), png);
      drawings.push({ mode, file: `drawings/${mode}.png` });
    }
  });
  return drawings;
}

async function collectCase(ctx, item) {
  const file = path.join(item.dir, 'collect.json');
  if (existsSync(file)) return;
  const run = readJson(path.join(item.dir, 'run.json'));
  const specId = libraryIdOf(item.agent);
  let validation = null;
  let drawings = [];
  let drawError = null;
  if (specId) {
    validation = await withMapping(ctx, [item.agent], async (client) => {
      const answer = await client.call('validate_library', { path: 'library' });
      return !answer.isError && answer.data && typeof answer.data === 'object'
        ? answer.data
        : null;
    });
    try {
      drawings = await drawCandidate(ctx, item, specId);
    } catch (error) {
      drawError = error.message;
    }
  }
  const mapping = metrics.toolCalls(
    metrics.parseLog(fileOrNull(path.join(item.dir, 'mapping.jsonl'))),
  );
  const design = metrics.toolCalls(
    metrics.parseLog(fileOrNull(path.join(item.dir, 'design.jsonl'))),
  );
  const reads = metrics.resourceReads(
    metrics.parseLog(fileOrNull(path.join(item.dir, 'mapping.jsonl'))),
  );
  const outcome = outcomeOf(specId, run);
  // a review belongs to the drawings it saw: a new collection asks for a new one
  rmSync(path.join(item.dir, 'review.json'), { force: true });
  writeJson(file, {
    case: item.case.id,
    outcome,
    specId,
    validation,
    validScore: metrics.validScore(validation),
    drawings,
    drawError,
    process: metrics.processMetrics({
      mapping,
      design,
      reads,
      costUsd: run.costUsd,
      durationMs: run.durationMs,
    }),
  });
  console.log(`collect ${item.name}: ${outcome}`);
}

async function collect(ctx) {
  const { cases } = loadData();
  for (const item of casesOf(ctx, cases)) {
    if (!existsSync(path.join(item.dir, 'run.json')))
      console.log(`skip ${item.name} (not run)`);
    else await collectCase(ctx, item);
  }
}

// --------------------------------------------------------------------------------------------------
// review

function reviewerPrompt(c, files, rubric) {
  return readFileSync(path.join(HERE, 'prompt-reviewer.md'), 'utf8')
    .replaceAll('{{name}}', c.name)
    .replaceAll('{{files}}', files.map((f) => `- \`${f}\``).join('\n'))
    .replaceAll('{{criteria}}', metrics.reviewedCriteria(rubric).join(', '));
}

function assembleReviewInput(ctx, item, collected, rubric) {
  const dir = path.join(item.dir, 'review');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const files = ['rubric.json'];
  writeJson(path.join(dir, 'rubric.json'), rubric);
  for (const { mode } of collected.drawings) {
    cpSync(
      path.join(ctx.refs, `${item.case.id}-${mode}.png`),
      path.join(dir, `reference-${mode}.png`),
    );
    cpSync(
      path.join(item.dir, 'drawings', `${mode}.png`),
      path.join(dir, `candidate-${mode}.png`),
    );
    files.push(`reference-${mode}.png`, `candidate-${mode}.png`);
  }
  return { dir, files };
}

async function askReviewer(ctx, dir, prompt, rubric) {
  const out = await runCommand(splitCommand(ctx.reviewerTemplate), {
    cwd: dir,
    input: prompt,
    timeoutMs: ctx.timeoutMs,
  });
  const reply = clientReply(out.stdout);
  const answer = typeof reply?.result === 'string' ? reply.result : out.stdout;
  return {
    parsed: metrics.parseReview(answer, rubric),
    costUsd: typeof reply?.total_cost_usd === 'number' ? reply.total_cost_usd : null,
    answer,
  };
}

const zeros = (rubric) =>
  Object.fromEntries(metrics.reviewedCriteria(rubric).map((id) => [id, 0]));

async function reviewCase(ctx, item, rubric) {
  const file = path.join(item.dir, 'review.json');
  // a review that came out invalid (ok: false) is asked again; a valid or skipped one stays
  if (existsSync(file) && readJson(file).ok !== false) return;
  const collected = readJson(path.join(item.dir, 'collect.json'));
  if (collected.drawings.length === 0) {
    const reason = collected.outcome === 'library' ? 'no drawing' : 'no library';
    writeJson(file, {
      ok: true,
      skipped: true,
      reason,
      scores: zeros(rubric),
      reasons: {},
      costUsd: 0,
    });
    return console.log(`review ${item.name}: ${reason}, scores 0`);
  }
  const { dir, files } = assembleReviewInput(ctx, item, collected, rubric);
  const prompt = reviewerPrompt(item.case, files, rubric);
  let attempt = await askReviewer(ctx, dir, prompt, rubric);
  let cost = attempt.costUsd ?? 0;
  let attempts = 1;
  if (!attempt.parsed.ok) {
    const retry = `${prompt}\n\nYour previous answer was not valid: ${attempt.parsed.errors.join('; ')}. Answer again with the JSON only.`;
    attempt = await askReviewer(ctx, dir, retry, rubric);
    cost += attempt.costUsd ?? 0;
    attempts = 2;
  }
  writeJson(file, {
    ok: attempt.parsed.ok,
    scores: attempt.parsed.ok ? attempt.parsed.scores : null,
    reasons: attempt.parsed.reasons,
    errors: attempt.parsed.errors,
    attempts,
    costUsd: cost,
    answer: attempt.answer,
  });
  console.log(
    `review ${item.name}: ${attempt.parsed.ok ? 'ok' : 'INVALID'}${attempts > 1 ? ' (retry)' : ''}`,
  );
}

async function review(ctx) {
  const { cases, rubric } = loadData();
  const todo = [];
  for (const item of casesOf(ctx, cases)) {
    if (!existsSync(path.join(item.dir, 'collect.json')))
      console.log(`skip ${item.name} (not collected)`);
    else todo.push(item);
  }
  await pool(todo, ctx.parallel, (item) => reviewCase(ctx, item, rubric));
}

// --------------------------------------------------------------------------------------------------
// report and compare

function nextNumber(dir) {
  const numbers = existsSync(dir)
    ? readdirSync(dir).flatMap((f) =>
        /^run-(\d+)-/.test(f) ? [Number(/^run-(\d+)-/.exec(f)[1])] : [],
      )
    : [];
  return String(Math.max(0, ...numbers) + 1).padStart(2, '0');
}

/** The cases with a collection and a valid review; the others, with why, are `missing`. */
function gather(ctx, cases) {
  const rows = [];
  const missing = [];
  for (const item of casesOf(ctx, cases)) {
    const collectFile = path.join(item.dir, 'collect.json');
    const reviewFile = path.join(item.dir, 'review.json');
    if (!existsSync(collectFile) || !existsSync(reviewFile)) {
      missing.push(
        `${item.name} (not ${existsSync(collectFile) ? 'reviewed' : 'collected'})`,
      );
      continue;
    }
    const reviewed = readJson(reviewFile);
    if (!reviewed.ok) {
      missing.push(
        `${item.name} (the review is invalid: ${reviewed.errors?.join('; ')})`,
      );
      continue;
    }
    rows.push({ item, collected: readJson(collectFile), reviewed });
  }
  return { rows, missing };
}

async function report(ctx) {
  const label = slug(ctx.options.label ?? '');
  if (!label) throw new UsageError('report needs --label <label>');
  const { cases, rubric } = loadData();
  const { rows, missing } = gather(ctx, cases);
  if (missing.length > 0)
    throw new Error(
      `cannot report: ${missing.length} case(s) not ready:\n  ${missing.join('\n  ')}\nRun the missing commands (they resume).`,
    );
  const info = state(ctx);
  const graded = rows.map(({ item, collected, reviewed }) => ({
    case: item.case.id,
    name: item.case.name,
    outcome: collected.outcome,
    ...metrics.caseGrade(
      { valid: collected.validScore, fidelity: reviewed.scores },
      rubric,
    ),
    reasons: reviewed.reasons,
    skipped: reviewed.skipped === true,
    process: collected.process,
  }));
  const agentUsd = rows.reduce((sum, r) => sum + (r.collected.process.costUsd ?? 0), 0);
  const reviewerUsd = rows.reduce((sum, r) => sum + (r.reviewed.costUsd ?? 0), 0);
  const result = {
    label,
    date: new Date().toISOString(),
    commit: info.commit,
    dirty: info.dirty,
    mcp: info.mcp,
    dryRun: info.dryRun,
    caseIds: graded.map((g) => g.case),
    agent: { command: ctx.agentTemplate },
    reviewer: { command: ctx.reviewerTemplate },
    totals: metrics.totals(
      graded.map((g) => ({ valid: g.valid.score, fidelity: g.fidelity.scores })),
      rubric,
    ),
    cases: graded,
    cost: {
      agentUsd,
      reviewerUsd,
      totalUsd: agentUsd + reviewerUsd,
      agentCostMissing: rows.filter((r) => r.collected.process.costUsd === null).length,
    },
    durationMs: {
      agents: rows.reduce((sum, r) => sum + (r.collected.process.durationMs ?? 0), 0),
    },
  };
  const file = path.join(ctx.results, `run-${nextNumber(ctx.results)}-${label}.json`);
  writeJson(file, result);
  console.log(`wrote ${path.relative(process.cwd(), file)}\n`);
  console.log(metrics.renderTable(result, rubric));
  console.log(
    `\nCost: $${result.cost.totalUsd.toFixed(2)} (agents $${agentUsd.toFixed(2)}, reviewers $${reviewerUsd.toFixed(2)}); duration of the agents: ${Math.round(result.durationMs.agents / 60000)} min`,
  );
}

const isFile = (file) => existsSync(file) && statSync(file).isFile();

function resolveResult(ctx, name) {
  if (isFile(name)) return name;
  const direct = path.join(ctx.results, name.endsWith('.json') ? name : `${name}.json`);
  if (isFile(direct)) return direct;
  const found = existsSync(ctx.results)
    ? readdirSync(ctx.results).filter(
        (f) =>
          f === `run-${name}.json` ||
          new RegExp(`^run-(\\d+-)?${escapeRegExp(name)}\\.json$`).test(f),
      )
    : [];
  if (found.length === 1) return path.join(ctx.results, found[0]);
  throw new UsageError(`no unique result for "${name}" in ${ctx.results}`);
}

function compareResults(ctx) {
  const [a, b] = ctx.options._.slice(1);
  if (!a || !b) throw new UsageError('compare needs two results: compare <a> <b>');
  const left = readJson(resolveResult(ctx, a));
  const right = readJson(resolveResult(ctx, b));
  if (JSON.stringify(left.caseIds) !== JSON.stringify(right.caseIds))
    throw new UsageError(
      `the two results cover different cases (${left.caseIds?.join(', ')} and ${right.caseIds?.join(', ')}): report all four cases to compare`,
    );
  console.log(metrics.renderComparison(metrics.compare(left, right)));
}

// --------------------------------------------------------------------------------------------------

const HELP = `Discovery measurement (scripts/testing/discovery-bench/README.md)

Usage: node scripts/testing/discovery-bench/bench.mjs <command> [options]

Commands:
  prepare              build the Mapping server (or take --mcp), draw the references from the answer key
  run                  one empty folder and one fresh agent per case
  collect              read both logs, validate the library, draw it in both modes
  review               one fresh reviewer per case
  report --label <l>   write results/run-<nn>-<label>.json and print the table
  compare <a> <b>      the difference per part (moved, dropped) and the process side by side

Options:
  --work <dir>             work folder (default: <tmp>/discovery-bench)
  --results <dir>          where run-*.json go (default: scripts/testing/discovery-bench/results)
  --case <id>              only this case (c1..c4)
  --parallel <n>           agents and reviewers at once (default 2)
  --timeout-minutes <n>    limit per case (default ${DEFAULT_TIMEOUT_MINUTES})
  --agent-cmd <t>          agent command template ({mcpConfig}; the prompt arrives on stdin)
  --reviewer-cmd <t>       reviewer command template (runs in the review folder; the prompt arrives on stdin)
  --mcp <file>             the Mapping server to measure (default: dist-mcp/mapping-mcp.js, built by prepare)
  --dry-run                the scripted agent, reviewer and server of dry-run.mjs: no model, no built server
`;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const command = options._[0];
  if (options.help || !command) {
    console.log(HELP);
    return options.help ? 0 : 2;
  }
  if (!COMMANDS.includes(command)) throw new UsageError(`unknown command "${command}"`);
  const ctx = context(options);
  const table = { prepare, run, collect, review, report, compare: compareResults };
  await table[command](ctx);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(
      error instanceof UsageError
        ? `${error.message}\n\nRun with --help.`
        : `[bench] ${error.message}`,
    );
    process.exit(error instanceof UsageError ? 2 : 1);
  },
);
