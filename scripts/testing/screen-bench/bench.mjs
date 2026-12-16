#!/usr/bin/env node
// The screen-quality benchmark runner (stage #3584, decisions 20 to 26). Ten fixed cases, each built on both shared
// libraries by a fresh builder agent, scored by a fresh reviewer agent against a rubric. Run on demand by an agent
// session, never by CI or by the cloud tester. The procedure and the index of the measurements are in `README.md`.
//
//   node scripts/testing/screen-bench/bench.mjs <command> [options]
//
// Commands (each resumable: a pair already done is skipped):
//   prepare              builds the throwaway workspace from the commit's local release, copies the libraries,
//                        draws the references and puts the recorder in `.mcp.json`
//   run                  one empty project and one fresh builder per case and library
//   collect              reads each log and proposal: outcome, operations, plan, drawings and process metrics
//   review               one fresh reviewer per pair, with the rubric; its JSON is validated (one retry)
//   report --label <l>   writes `results/run-<nn>-<label>.json` and prints the table
//   compare <a> <b>      per library and criterion the difference, with the moved, uneven and dropped flags
//
// Options: --work <dir> (default: a folder in the system temp), --results <dir>, --case <id>, --library <id>,
// --parallel <n> (builders at once, default 3), --timeout-minutes <n> (default 20), --builder-cmd <template>,
// --reviewer-cmd <template>, --dry-run (the scripted builder, reviewer and server of `dry-run.mjs`).
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { McpClient } from './mcpclient.mjs';
import * as metrics from './metrics.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');

/** The two shared libraries (`tests/fixtures/screen-libraries/README.md`) and the drawing modes each is shown in. */
const LIBRARIES = [
  { id: 'ui', dir: 'tests/fixtures/screen-libraries/ui', modes: ['light', 'dark'] },
  { id: 'blocks', dir: 'tests/fixtures/screen-libraries/blocks', modes: [null] },
];

const COMMANDS = ['prepare', 'run', 'collect', 'review', 'report', 'compare'];
const DEFAULT_TIMEOUT_MINUTES = 20;

// The builder and reviewer command templates (owner's decision 4: Sonnet at medium builds, Opus at high reviews).
// `{mcpConfig}` is the pair's MCP configuration file. The prompt always arrives on stdin. File access stays inside
// the folder the agent starts in (the workspace, or the pair's review folder): with no path rule, `acceptEdits` and
// `dontAsk` let the file tools work in the working folder only.
const BUILDER_TEMPLATE =
  'claude -p --model claude-sonnet-5-5 --effort medium --output-format json --mcp-config {mcpConfig} --strict-mcp-config ' +
  '--setting-sources project --tools Read,Write,Edit,Glob,Grep --allowedTools mcp__mapping ' +
  '--permission-mode acceptEdits --no-session-persistence';
const REVIEWER_TEMPLATE =
  'claude -p --model claude-opus-5-5 --effort high --output-format json --setting-sources project --tools Read ' +
  '--permission-mode dontAsk --no-session-persistence';
const DRY_BUILDER_TEMPLATE = `node ${path.join(HERE, 'dry-run.mjs')} builder --mcp-config {mcpConfig}`;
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
const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function loadData() {
  const cases = readJson(path.join(HERE, 'cases.json'));
  const rubric = readJson(path.join(HERE, 'rubric.json'));
  return { cases, rubric };
}

function context(options) {
  const work = path.resolve(options.work ?? path.join(tmpdir(), 'screen-bench'));
  const dry = options['dry-run'] === true;
  return {
    options,
    dry,
    work,
    workspace: path.join(work, 'workspace'),
    runs: path.join(work, 'runs'),
    results: path.resolve(options.results ?? path.join(HERE, 'results')),
    builderTemplate:
      options['builder-cmd'] ?? (dry ? DRY_BUILDER_TEMPLATE : BUILDER_TEMPLATE),
    reviewerTemplate:
      options['reviewer-cmd'] ?? (dry ? DRY_REVIEWER_TEMPLATE : REVIEWER_TEMPLATE),
    timeoutMs:
      Number(
        options['timeout-seconds'] ??
          Number(options['timeout-minutes'] ?? DEFAULT_TIMEOUT_MINUTES) * 60,
      ) * 1000,
    parallel: Math.max(1, Number(options.parallel ?? 3)),
  };
}

/** The pairs to work on: every case on every library, narrowed by `--case` and `--library`. */
function pairsOf(ctx, cases) {
  const only = (list, key) =>
    ctx.options[key] ? list.filter((x) => x.id === ctx.options[key]) : list;
  const chosenCases = only(cases, 'case');
  const chosenLibraries = only(LIBRARIES, 'library');
  if (chosenCases.length === 0) throw new UsageError(`no case "${ctx.options.case}"`);
  if (chosenLibraries.length === 0)
    throw new UsageError(`no library "${ctx.options.library}"`);
  return chosenCases.flatMap((c) =>
    chosenLibraries.map((library) => ({
      case: c,
      library,
      name: `${c.id}-${library.id}`,
      dir: path.join(ctx.runs, `${c.id}-${library.id}`),
      project: `bench-${c.id}-${library.id}`,
    })),
  );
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

/** The server command in the workspace: the real one, or the stand-in of `--dry-run`. */
function serverCommand(ctx) {
  if (ctx.dry)
    return {
      command: process.execPath,
      args: [path.join(HERE, 'dry-run.mjs'), 'server'],
    };
  return {
    command: process.execPath,
    args: [
      'tools/mapping-mcp.js',
      '--root',
      'projects',
      '--root',
      'specializations',
      '--scratch',
      'scratch',
    ],
  };
}

async function withServer(ctx, task, { roots } = {}) {
  const server = serverCommand(ctx);
  const args = roots
    ? [
        'tools/mapping-mcp.js',
        ...roots.flatMap((r) => ['--root', r]),
        '--scratch',
        'scratch',
      ]
    : server.args;
  const client = new McpClient(server.command, ctx.dry ? server.args : args, {
    cwd: ctx.workspace,
  });
  await client.start();
  try {
    return await task(client);
  } finally {
    client.close();
  }
}

function git(args) {
  const out = spawnSync('git', args, { cwd: REPO, encoding: 'utf8' });
  return out.status === 0 ? out.stdout.trim() : '';
}

function sourceVersion() {
  const text = readFileSync(path.join(REPO, 'mcp/version.ts'), 'utf8');
  return /SERVER_VERSION\s*=\s*'([^']+)'/.exec(text)?.[1] ?? 'unknown';
}

const state = (ctx) => readJson(path.join(ctx.work, 'state.json'));

// --------------------------------------------------------------------------------------------------
// prepare

function must(result, what) {
  if (result.status !== 0)
    throw new Error(
      `${what} failed${result.error ? ` (${result.error.message})` : ''}:\n${result.stderr || result.stdout}`,
    );
}

function buildWorkspace(ctx) {
  const release = path.join(ctx.work, 'release');
  must(
    spawnSync('npm', ['run', 'build:mcp'], {
      cwd: REPO,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    }),
    'npm run build:mcp',
  );
  mkdirSync(release, { recursive: true });
  must(
    spawnSync(process.execPath, ['scripts/release/workspaceAssets.mjs', release], {
      cwd: REPO,
      encoding: 'utf8',
    }),
    'workspaceAssets.mjs',
  );
  for (const name of ['mapping-mcp.js', 'mapping-signature.mjs']) {
    cpSync(path.join(REPO, 'dist-mcp', name), path.join(release, name));
    const hash = createHash('sha256')
      .update(readFileSync(path.join(release, name)))
      .digest('hex');
    writeFileSync(path.join(release, `${name}.sha256`), `${hash}  ${name}\n`);
  }
  cpSync(path.join(REPO, 'examples/workspace'), ctx.workspace, { recursive: true });
  const setup = spawnSync('bash', ['setup.sh', '--no-self-update'], {
    cwd: ctx.workspace,
    encoding: 'utf8',
    env: { ...process.env, MAPPING_RELEASE_BASE: `file://${release}` },
  });
  must(setup, 'setup.sh');
}

function bareWorkspace(ctx) {
  for (const dir of ['projects', 'specializations', 'scratch'])
    mkdirSync(path.join(ctx.workspace, dir), { recursive: true });
}

function writeMcpConfig(ctx, file, log) {
  const server = serverCommand(ctx);
  const config = {
    mcpServers: {
      mapping: {
        command: process.execPath,
        args: [
          path.join(HERE, 'recorder.mjs'),
          log,
          '--',
          server.command,
          ...server.args,
        ],
      },
    },
  };
  writeJson(file, config);
}

/** Draws each reference with the commit's server, into `scratch/refs/<case>.png` of the workspace. */
async function drawReferences(ctx, cases) {
  const refsRoot = path.join(ctx.work, 'refs-root');
  rmSync(refsRoot, { recursive: true, force: true });
  mkdirSync(refsRoot, { recursive: true });
  const refs = path.join(ctx.workspace, 'scratch', 'refs');
  mkdirSync(refs, { recursive: true });
  const drawn = [];
  await withServer(
    ctx,
    async (client) => {
      for (const c of cases.filter((x) => x.kind === 'reference')) {
        const ref = c.reference;
        const operations = readJson(path.join(HERE, ref.operations));
        const batch =
          ref.drawnWith === 'notes'
            ? operations
            : [{ op: 'apply_specialization', file: ref.drawnWith }, ...operations];
        const created = await client.call('create_project', {
          path: `ref-${c.id}`,
          name: `ref-${c.id}`,
          root: refsRoot,
        });
        if (created.isError)
          throw new Error(`create_project ref-${c.id}: ${created.text}`);
        const image = await client.call('render_container', {
          project: path.join(refsRoot, `ref-${c.id}`),
          ref: '$ref',
          operations: batch,
        });
        const png = image.images[0];
        if (image.isError || !png)
          throw new Error(`drawing reference ${c.id}: ${image.text}`);
        writeFileSync(path.join(refs, `${c.id}.png`), Buffer.from(png.data, 'base64'));
        drawn.push(c.id);
      }
    },
    { roots: [path.join(ctx.work, 'refs-root'), 'specializations'] },
  );
  return drawn;
}

async function prepare(ctx) {
  const { cases } = loadData();
  // A new measurement starts clean: the pairs of an earlier one are not reused.
  rmSync(ctx.workspace, { recursive: true, force: true });
  rmSync(ctx.runs, { recursive: true, force: true });
  mkdirSync(ctx.work, { recursive: true });
  if (ctx.dry) bareWorkspace(ctx);
  else buildWorkspace(ctx);
  for (const lib of LIBRARIES)
    cpSync(
      path.join(REPO, lib.dir),
      path.join(ctx.workspace, 'specializations', lib.id),
      { recursive: true },
    );
  const drawn = await drawReferences(ctx, cases);
  writeMcpConfig(
    ctx,
    path.join(ctx.workspace, '.mcp.json'),
    path.join(ctx.work, 'default.jsonl'),
  );
  const info = {
    preparedAt: new Date().toISOString(),
    commit: git(['rev-parse', 'HEAD']),
    dirty: git(['status', '--porcelain']) !== '',
    mcpVersion: sourceVersion(),
    dryRun: ctx.dry,
  };
  writeJson(path.join(ctx.work, 'state.json'), info);
  console.log(
    `prepared ${ctx.workspace}\ncommit ${info.commit}${info.dirty ? ' (uncommitted changes)' : ''}, MCP ${info.mcpVersion}, references drawn: ${drawn.join(', ')}`,
  );
}

// --------------------------------------------------------------------------------------------------
// run

function subjectOf(c) {
  if (c.kind === 'request') return `The screen: ${c.request}.`;
  return `The screen shown in the image \`scratch/refs/${c.id}.png\`.`;
}

function builderPrompt(pair) {
  const template = readFileSync(path.join(HERE, 'prompt-builder.md'), 'utf8');
  return template
    .replaceAll('{{project}}', pair.project)
    .replaceAll('{{library}}', pair.library.id)
    .replaceAll('{{subject}}', subjectOf(pair.case));
}

async function runPair(ctx, pair) {
  const runFile = path.join(pair.dir, 'run.json');
  if (existsSync(runFile)) return console.log(`skip ${pair.name} (done)`);
  rmSync(pair.dir, { recursive: true, force: true });
  mkdirSync(pair.dir, { recursive: true });
  // an interrupted pair may have left its project behind
  rmSync(path.join(ctx.workspace, 'projects', pair.project), {
    recursive: true,
    force: true,
  });
  const log = path.join(pair.dir, 'session.jsonl');
  const config = path.join(pair.dir, 'mcp.json');
  writeMcpConfig(ctx, config, log);
  await withServer(ctx, async (client) => {
    const made = await client.call('create_project', {
      path: pair.project,
      name: pair.project,
      root: 'projects',
    });
    if (made.isError) throw new Error(`create_project ${pair.project}: ${made.text}`);
  });
  const prompt = builderPrompt(pair);
  writeFileSync(path.join(pair.dir, 'prompt.md'), prompt);
  const words = splitCommand(ctx.builderTemplate, { mcpConfig: config });
  const started = Date.now();
  console.log(`run ${pair.name}`);
  const out = await runCommand(words, {
    cwd: ctx.workspace,
    input: prompt,
    timeoutMs: ctx.timeoutMs,
  });
  writeFileSync(path.join(pair.dir, 'builder.out.txt'), out.stdout);
  writeFileSync(path.join(pair.dir, 'builder.err.txt'), out.stderr);
  const reply = clientReply(out.stdout);
  writeJson(runFile, {
    case: pair.case.id,
    library: pair.library.id,
    project: pair.project,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    exitCode: out.code,
    timedOut: out.timedOut,
    builderError: !out.timedOut && (out.code !== 0 || reply?.is_error === true),
    costUsd: typeof reply?.total_cost_usd === 'number' ? reply.total_cost_usd : null,
    // tokens by billing class, so a measurement can tell cache misses from longer runs
    usage: reply?.usage && typeof reply.usage === 'object' ? reply.usage : null,
  });
}

async function run(ctx) {
  const { cases } = loadData();
  if (!existsSync(path.join(ctx.work, 'state.json')))
    throw new UsageError('run `prepare` first');
  await pool(pairsOf(ctx, cases), ctx.parallel, (pair) => runPair(ctx, pair));
}

// --------------------------------------------------------------------------------------------------
// collect

function findOperationsFile(ctx, file) {
  const candidates = path.isAbsolute(file)
    ? [file]
    : ['projects', 'specializations', 'scratch', '.'].map((root) =>
        path.join(ctx.workspace, root, file),
      );
  return candidates.find((candidate) => existsSync(candidate));
}

function operationsFromFile(ctx, name) {
  const file = name && findOperationsFile(ctx, name);
  if (!file) return [];
  const parsed = readJson(file);
  return Array.isArray(parsed) ? parsed : (parsed.operations ?? []);
}

/** The proposal's operations: the batch (inline or file) followed by its revisions (inline, then by file). */
function operationsOf(ctx, proposal) {
  if (proposal.operations) return proposal.operations;
  return [
    ...operationsFromFile(ctx, proposal.operationsFile),
    ...(proposal.revisionOperations ?? []),
    ...(proposal.revisionFiles ?? []).flatMap((name) => operationsFromFile(ctx, name)),
  ];
}

async function drawProposal(ctx, pair, proposal) {
  const drawings = [];
  if (proposal.unlistedContainers > 0) {
    console.warn(
      `${proposal.unlistedContainers} container(s) of the proposal have no alias and are not drawn or audited`,
    );
  }
  if (!proposal.ref || proposal.containers.length === 0) return drawings;
  const dir = path.join(pair.dir, 'drawings');
  mkdirSync(dir, { recursive: true });
  await withServer(ctx, async (client) => {
    for (const [index, container] of proposal.containers.entries()) {
      for (const mode of pair.library.modes) {
        const answer = await client.call('render_container', {
          project: pair.project,
          ref: container.ref,
          proposal: proposal.ref,
          ...(mode ? { drawingMode: mode } : {}),
        });
        const png = answer.images[0];
        if (answer.isError || !png) continue;
        const name = `${index + 1}-${slug(container.alias ?? 'container')}${mode ? `-${mode}` : ''}.png`;
        writeFileSync(path.join(dir, name), Buffer.from(png.data, 'base64'));
        drawings.push({
          container: container.ref,
          alias: container.alias,
          mode,
          file: `drawings/${name}`,
        });
      }
    }
  });
  return drawings;
}

/** The design audit of each container the proposal created (`audit_container` with `proposal`), summed. */
async function auditProposal(ctx, pair, proposal) {
  if (!proposal.ref || proposal.containers.length === 0) return null;
  const counts = [];
  await withServer(ctx, async (client) => {
    for (const container of proposal.containers) {
      try {
        const answer = await client.call('audit_container', {
          project: pair.project,
          ref: container.ref,
          proposal: proposal.ref,
        });
        const c = answer.data?.counts;
        counts.push(answer.isError || !c ? null : c);
      } catch {
        counts.push(null);
      }
    }
  });
  return metrics.designTotals(counts);
}

async function collectPair(ctx, pair) {
  const file = path.join(pair.dir, 'collect.json');
  if (existsSync(file)) return;
  const run = readJson(path.join(pair.dir, 'run.json'));
  const logPath = path.join(pair.dir, 'session.jsonl');
  const text = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
  const calls = metrics.toolCalls(metrics.parseLog(text));
  const proposal = metrics.lastProposal(calls);
  const operations = proposal ? operationsOf(ctx, proposal) : [];
  const drawings = proposal ? await drawProposal(ctx, pair, proposal) : [];
  const design = proposal ? await auditProposal(ctx, pair, proposal) : null;
  writeJson(file, {
    case: pair.case.id,
    library: pair.library.id,
    outcome: metrics.outcome(calls, {
      timedOut: run.timedOut,
      builderError: run.builderError,
    }),
    proposal: proposal && { ...proposal, operations },
    builtTypes: metrics.typesOf(operations),
    overflow: metrics.overflowCount(proposal),
    drawings,
    design,
    process: metrics.processMetrics(calls, {
      costUsd: run.costUsd,
      durationMs: run.durationMs,
    }),
  });
  console.log(
    `collect ${pair.name}: ${metrics.outcome(calls, { timedOut: run.timedOut, builderError: run.builderError })}`,
  );
}

async function collect(ctx) {
  const { cases } = loadData();
  for (const pair of pairsOf(ctx, cases)) {
    if (!existsSync(path.join(pair.dir, 'run.json')))
      console.log(`skip ${pair.name} (not run)`);
    else await collectPair(ctx, pair);
  }
}

// --------------------------------------------------------------------------------------------------
// review

async function componentList(ctx, library) {
  const text = await withServer(ctx, async (client) => {
    const answer = await client.call('list_components', { path: library.id });
    const list = answer.data?.components ?? [];
    return list
      .map(
        (c) =>
          `- ${c.type}${c.name && c.name !== c.type ? ` (${c.name})` : ''}${c.layerName ? ` — layer ${c.layerName}` : ''}`,
      )
      .join('\n');
  });
  return `Components of the library \`${library.id}\`:\n\n${text}\n`;
}

function reviewerPrompt(pair, files, rubric) {
  const c = pair.case;
  const expected = c.expectedStates;
  const brief =
    c.kind === 'request'
      ? `Build ${c.request}.`
      : 'Build the screen shown in the image `reference.png`.';
  const states = expected.length
    ? `The brief expects these states, each as its own container linked to the main one as a variant: ${expected.join(', ')}.`
    : 'No state is expected for this brief: do not score `states`.';
  const criteria = metrics.reviewedCriteria(rubric, expected).join(', ');
  return readFileSync(path.join(HERE, 'prompt-reviewer.md'), 'utf8')
    .replaceAll('{{brief}}', brief)
    .replaceAll('{{files}}', files.map((f) => `- \`${f}\``).join('\n'))
    .replaceAll('{{criteria}}', criteria)
    .replaceAll('{{states}}', states);
}

async function assembleReviewInput(ctx, pair, collected, rubric) {
  const dir = path.join(pair.dir, 'review');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const files = ['rubric.json', 'operations.json', 'description.md', 'components.md'];
  writeJson(path.join(dir, 'rubric.json'), rubric);
  writeJson(path.join(dir, 'operations.json'), collected.proposal.operations);
  writeFileSync(
    path.join(dir, 'description.md'),
    `# ${collected.proposal.title ?? ''}\n\n${collected.proposal.description ?? ''}\n`,
  );
  writeFileSync(path.join(dir, 'components.md'), await componentList(ctx, pair.library));
  for (const [i, drawing] of collected.drawings.entries()) {
    const name = `drawing-${i + 1}${drawing.mode ? `-${drawing.mode}` : ''}-${slug(drawing.alias ?? 'container')}.png`;
    cpSync(path.join(pair.dir, drawing.file), path.join(dir, name));
    files.push(name);
  }
  if (pair.case.kind === 'reference') {
    const ref = path.join(ctx.workspace, 'scratch', 'refs', `${pair.case.id}.png`);
    if (existsSync(ref)) {
      cpSync(ref, path.join(dir, 'reference.png'));
      files.push('reference.png');
    }
  }
  return { dir, files };
}

async function askReviewer(ctx, dir, prompt, rubric, expected) {
  const words = splitCommand(ctx.reviewerTemplate, {});
  const out = await runCommand(words, {
    cwd: dir,
    input: prompt,
    timeoutMs: ctx.timeoutMs,
  });
  const reply = clientReply(out.stdout);
  const answer = typeof reply?.result === 'string' ? reply.result : out.stdout;
  return {
    parsed: metrics.parseReview(answer, rubric, expected),
    costUsd: typeof reply?.total_cost_usd === 'number' ? reply.total_cost_usd : null,
    answer,
    code: out.code,
  };
}

async function reviewPair(ctx, pair, rubric) {
  const file = path.join(pair.dir, 'review.json');
  // a review that came out invalid (ok: false) is asked again; a valid or skipped one stays
  if (existsSync(file) && readJson(file).ok !== false) return;
  const collected = readJson(path.join(pair.dir, 'collect.json'));
  if (collected.outcome !== 'proposed') {
    writeJson(file, {
      ok: true,
      skipped: true,
      reason: `outcome ${collected.outcome}`,
      scores: null,
      reasons: {},
      costUsd: 0,
    });
    return console.log(`review ${pair.name}: no proposal, scores 0`);
  }
  const expected = pair.case.expectedStates;
  const { dir, files } = await assembleReviewInput(ctx, pair, collected, rubric);
  const prompt = reviewerPrompt(pair, files, rubric);
  let attempt = await askReviewer(ctx, dir, prompt, rubric, expected);
  let cost = attempt.costUsd ?? 0;
  const attempts = [attempt.parsed.errors];
  if (!attempt.parsed.ok) {
    const retry = `${prompt}\n\nYour previous answer was not valid: ${attempt.parsed.errors.join('; ')}. Answer again with the JSON only.`;
    attempt = await askReviewer(ctx, dir, retry, rubric, expected);
    cost += attempt.costUsd ?? 0;
    attempts.push(attempt.parsed.errors);
  }
  writeJson(file, {
    ok: attempt.parsed.ok,
    scores: attempt.parsed.ok ? attempt.parsed.scores : null,
    reasons: attempt.parsed.reasons,
    errors: attempt.parsed.errors,
    attempts: attempts.length,
    costUsd: cost,
    answer: attempt.answer,
  });
  console.log(
    `review ${pair.name}: ${attempt.parsed.ok ? 'ok' : 'INVALID'}${attempts.length > 1 ? ' (retry)' : ''}`,
  );
}

async function review(ctx) {
  const { cases, rubric } = loadData();
  const todo = [];
  for (const pair of pairsOf(ctx, cases)) {
    if (!existsSync(path.join(pair.dir, 'collect.json')))
      console.log(`skip ${pair.name} (not collected)`);
    else todo.push(pair);
  }
  await pool(todo, ctx.parallel, (pair) => reviewPair(ctx, pair, rubric));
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

function referenceKey(c) {
  return metrics.typesOf(readJson(path.join(HERE, c.reference.operations)));
}

function gatherPairs(ctx, cases, rubric) {
  const rows = [];
  const missing = [];
  for (const pair of pairsOf(ctx, cases)) {
    const collectFile = path.join(pair.dir, 'collect.json');
    const reviewFile = path.join(pair.dir, 'review.json');
    if (!existsSync(collectFile) || !existsSync(reviewFile)) {
      missing.push(
        `${pair.name} (not ${existsSync(collectFile) ? 'reviewed' : 'collected'})`,
      );
      continue;
    }
    const collected = readJson(collectFile);
    const reviewed = readJson(reviewFile);
    if (!reviewed.ok) {
      missing.push(
        `${pair.name} (the review is invalid: ${reviewed.errors?.join('; ')})`,
      );
      continue;
    }
    const proposal = collected.proposal && {
      ...collected.proposal,
      issues: collected.proposal.issues ?? [],
      warnings: collected.proposal.warnings ?? [],
    };
    const scores = metrics.pairScores({
      review: reviewed.scores,
      proposal,
      expectedStates: pair.case.expectedStates,
      rubric,
    });
    rows.push({ pair, collected, reviewed, scores });
  }
  return { rows, missing };
}

async function report(ctx) {
  const label = slug(ctx.options.label ?? '');
  if (!label) throw new UsageError('report needs --label <label>');
  const { cases, rubric } = loadData();
  const { rows, missing } = gatherPairs(ctx, cases, rubric);
  if (missing.length > 0) {
    throw new Error(
      `cannot report: ${missing.length} pair(s) not ready:\n  ${missing.join('\n  ')}\nRun the missing commands (they resume).`,
    );
  }
  const info = state(ctx);
  const sameLibraryRefs = rows.flatMap(({ pair, collected }) =>
    pair.case.kind === 'reference' && pair.case.reference.drawnWith === pair.library.id
      ? [
          {
            library: pair.library.id,
            built: collected.builtTypes ?? [],
            key: referenceKey(pair.case),
          },
        ]
      : [],
  );
  const builderUsd = rows.reduce((sum, r) => sum + (r.collected.process.costUsd ?? 0), 0);
  const reviewerUsd = rows.reduce((sum, r) => sum + (r.reviewed.costUsd ?? 0), 0);
  const result = {
    label,
    date: new Date().toISOString(),
    commit: info.commit,
    dirty: info.dirty,
    mcpVersion: info.mcpVersion,
    dryRun: info.dryRun,
    builder: { command: ctx.builderTemplate },
    reviewer: { command: ctx.reviewerTemplate },
    libraries: metrics.totals(
      rows.map((r) => ({
        case: r.pair.case.id,
        library: r.pair.library.id,
        scores: r.scores,
      })),
      rubric,
    ),
    wrongComponent: metrics.wrongComponentShare(sameLibraryRefs),
    design: metrics.designPerLibrary(
      rows.map((r) => ({ library: r.pair.library.id, design: r.collected.design })),
    ),
    cases: rows.map(({ pair, collected, reviewed, scores }) => ({
      case: pair.case.id,
      library: pair.library.id,
      outcome: collected.outcome,
      scores,
      reasons: reviewed.reasons,
      overflow: collected.overflow,
      design: collected.design ?? null,
      process: collected.process,
      proposal: collected.proposal && {
        title: collected.proposal.title,
        ref: collected.proposal.ref,
      },
    })),
    cost: {
      builderUsd,
      reviewerUsd,
      totalUsd: builderUsd + reviewerUsd,
      builderCostMissing: rows.filter((r) => r.collected.process.costUsd === null).length,
    },
    durationMs: {
      builders: rows.reduce((sum, r) => sum + (r.collected.process.durationMs ?? 0), 0),
    },
  };
  const file = path.join(ctx.results, `run-${nextNumber(ctx.results)}-${label}.json`);
  writeJson(file, result);
  console.log(`wrote ${path.relative(process.cwd(), file)}\n`);
  console.log(metrics.renderTable(result, rubric));
  console.log(
    `\nDesign audit (audit_container on each created container; sums, no score):\n\n${metrics.renderDesign(result.design, Object.keys(result.libraries))}`,
  );
  console.log(
    `\nWrong-component share (references in the same library): ${JSON.stringify(result.wrongComponent)}`,
  );
  console.log(
    `Cost: $${result.cost.totalUsd.toFixed(2)} (builders $${builderUsd.toFixed(2)}, reviewers $${reviewerUsd.toFixed(2)}); duration of the builders: ${Math.round(result.durationMs.builders / 60000)} min`,
  );
}

function resolveResult(ctx, name) {
  if (existsSync(name)) return name;
  const direct = path.join(ctx.results, name.endsWith('.json') ? name : `${name}.json`);
  if (existsSync(direct)) return direct;
  const found = existsSync(ctx.results)
    ? readdirSync(ctx.results).filter(
        (f) =>
          f.startsWith(`run-${name}-`) ||
          f === `run-${name}.json` ||
          f.endsWith(`-${name}.json`),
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
  console.log(metrics.renderComparison(metrics.compare(left, right)));
}

// --------------------------------------------------------------------------------------------------

const HELP = `Screen-quality benchmark (scripts/testing/screen-bench/README.md)

Usage: node scripts/testing/screen-bench/bench.mjs <command> [options]

Commands:
  prepare              build the throwaway workspace from the commit, draw the references
  run                  one fresh builder per case and library
  collect              read each log and proposal, draw the proposals
  review               one fresh reviewer per pair
  report --label <l>   write results/run-<nn>-<label>.json and print the table
  compare <a> <b>      the difference per library and criterion (moved, uneven, dropped)

Options:
  --work <dir>             work folder (default: <tmp>/screen-bench)
  --results <dir>          where run-*.json go (default: scripts/testing/screen-bench/results)
  --case <id>              only this case (w1..w5, r1..r5)
  --library <id>           only this library (ui, blocks)
  --parallel <n>           builders and reviewers at once (default 3)
  --timeout-minutes <n>    limit per pair (default ${DEFAULT_TIMEOUT_MINUTES})
  --builder-cmd <t>        builder command template ({mcpConfig}; the prompt arrives on stdin)
  --reviewer-cmd <t>       reviewer command template (runs in the review folder; the prompt arrives on stdin)
  --dry-run                the scripted builder, reviewer and server of dry-run.mjs: no model, no built server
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
