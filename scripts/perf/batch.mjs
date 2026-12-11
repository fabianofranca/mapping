// `npm run perf:batch`: times the R75.13 batch (4,040 creations inside 40 Boxes of a 10,000-marking project) over
// stdio, against dist-mcp/mapping-mcp.js (run `npm run build:mcp` first). Outside CI (cloud timing varies).
// Stage #4508, SC1.
//   npm run perf:batch                         one run
//   npm run perf:batch -- --runs 3             the median of 3 runs (a new server per run)
//   npm run perf:batch -- --workspace <dir>    a folder that is reused (it skips the generation of `grande10k` when it exists)
//   npm run perf:batch -- --profile <dir>      one more run with `node --cpu-prof`; prints the breakdown of the profile
//   npm run perf:batch -- --response <file>    writes the first run's response, with the random ids normalized
//                                              (each UUID becomes `#u<n>`, each standalone 8-hex code `#c<n>`), so two
//                                              builds can be compared with `cmp`
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BREAKDOWN_NAMES, breakdown, topSelf } from './cpuBreakdown.mjs';

const root = resolve(import.meta.dirname, '../..');
const server = join(root, 'dist-mcp/mapping-mcp.js');
const client = join(root, 'scripts/testing/mcp-stdio-client.mjs');
const generator = join(root, 'scripts/testing/library-update-project.mjs');
const PROJECT = 'grande10k';
const ROOT_DIR = 'design/mapeamentos';
const CREATED = 4040;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const CODE = /(?<![0-9A-Za-z-])[0-9a-f]{8}(?![0-9A-Za-z-])/g;

/** The R75 setup's operations: a container, 40 Boxes and 4,000 labels inside them, round-robin. */
export function batchOperations() {
  const ops = [
    {
      op: 'add_container',
      name: 'A',
      width: 6000,
      height: 4400,
      background: '#FFFFFF',
      as: '$A',
    },
  ];
  for (let i = 0; i < 40; i++)
    ops.push({
      op: 'create_marking',
      container: '$A',
      rect: { x: 10, y: 10 + 100 * i, width: 300, height: 80 },
      annotation: { type: 'materialized-size/box' },
      as: `$b${i}`,
    });
  for (let i = 0; i < 4000; i++)
    ops.push({
      op: 'create_marking',
      inside: `$b${i % 40}`,
      annotation: { type: 'materialized-size/label', values: { text: `L${i}` } },
    });
  return ops;
}

/** Replaces each distinct UUID by `#u<n>` and each distinct standalone 8-hex code by `#c<n>`, in order of first appearance. */
export function normalizeIds(text) {
  const maps = { u: new Map(), c: new Map() };
  const swap = (kind) => (match) => {
    if (!maps[kind].has(match)) maps[kind].set(match, `#${kind}${maps[kind].size + 1}`);
    return maps[kind].get(match);
  };
  return text.replace(UUID, swap('u')).replace(CODE, swap('c'));
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function parseArgs(argv) {
  const out = { runs: 1, workspace: undefined, profile: undefined, response: undefined };
  const value = (i, flag) => {
    if (argv[i + 1] === undefined) throw new Error(`${flag} takes a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--runs') out.runs = Number(value(i++, flag));
    else if (flag === '--workspace') out.workspace = resolve(value(i++, flag));
    else if (flag === '--profile') out.profile = resolve(value(i++, flag));
    else if (flag === '--response') out.response = resolve(value(i++, flag));
    else throw new Error(`Unknown argument: ${flag}`);
  }
  if (!Number.isInteger(out.runs) || out.runs < 1)
    throw new Error('--runs takes a positive integer');
  return out;
}

/** Generates `grande10k` and the batch file in the workspace (the project is reused when it exists). */
function prepare(workspace) {
  const projects = join(workspace, ROOT_DIR);
  mkdirSync(join(workspace, 'scratch'), { recursive: true });
  mkdirSync(projects, { recursive: true });
  if (!existsSync(join(projects, PROJECT))) {
    const r = spawnSync(
      process.execPath,
      [generator, '--containers', '50', '--name', PROJECT, '--root', projects],
      { encoding: 'utf8', stdio: ['ignore', 'inherit', 'inherit'] },
    );
    if (r.status !== 0) throw new Error('the generator of grande10k failed');
  }
  writeFileSync(
    join(workspace, 'scratch/boxes10k.json'),
    JSON.stringify(batchOperations()),
  );
  writeFileSync(
    join(workspace, 'calls.json'),
    JSON.stringify([
      {
        name: 'plan_changes',
        args: { project: PROJECT, operationsFile: 'boxes10k.json' },
      },
    ]),
  );
}

/** One run: a new server (optionally profiled) through the stdio client. Returns { ms, response }. */
function runOnce(workspace, nodeFlags) {
  const r = spawnSync(
    process.execPath,
    [
      client,
      join(workspace, 'calls.json'),
      '--',
      ...nodeFlags,
      server,
      '--root',
      ROOT_DIR,
      '--scratch',
      'scratch',
    ],
    {
      cwd: workspace,
      env: { ...process.env, WS: workspace, IMGDIR: workspace },
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    },
  );
  if (r.status !== 0) throw new Error(`the client failed (${r.status}): ${r.stderr}`);
  const ms = Number(/^time plan_changes (\d+) ms$/m.exec(r.stderr)?.[1]);
  if (!Number.isFinite(ms))
    throw new Error(`no "time plan_changes" line in:\n${r.stderr}`);
  const text = r.stdout.slice(r.stdout.indexOf('=== plan_changes'));
  const body = JSON.parse(text.slice(text.indexOf('\n') + 1))[0];
  const result = JSON.parse(body);
  if (result.valid !== true || result.changes?.markings?.created !== CREATED)
    throw new Error(
      `unexpected response: valid=${result.valid}, created=${result.changes?.markings?.created}`,
    );
  return { ms, response: body };
}

function printBreakdown(dir, before) {
  const file = readdirSync(dir)
    .filter((f) => f.endsWith('.cpuprofile') && !before.has(f))
    .sort()
    .pop();
  if (!file) throw new Error(`no .cpuprofile written in ${dir}`);
  const profile = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const fmt = (rows) =>
    rows.map((r) => ({
      name: r.name,
      ms: Math.round(r.ms),
      share: `${(r.share * 100).toFixed(1)}%`,
    }));
  console.log(`\nBreakdown of ${join(dir, file)} (inclusive ms; nested calls overlap):`);
  console.table(fmt(breakdown(profile, BREAKDOWN_NAMES)));
  console.log('The 15 largest self times:');
  console.table(fmt(topSelf(profile, 15)));
}

function main() {
  if (!existsSync(server))
    throw new Error('dist-mcp/mapping-mcp.js is missing: run `npm run build:mcp`');
  const opts = parseArgs(process.argv.slice(2));
  const tmp = opts.workspace ? null : mkdtempSync(join(tmpdir(), 'perf-batch-'));
  const workspace = opts.workspace ?? tmp;
  try {
    prepare(workspace);
    console.log(`perf:batch — nproc ${cpus().length}, node ${process.version}`);
    const times = [];
    for (let k = 0; k < opts.runs; k++) {
      const { ms, response } = runOnce(workspace, []);
      if (k === 0 && opts.response)
        writeFileSync(opts.response, normalizeIds(response) + '\n');
      times.push(ms);
      console.log(`run ${k + 1}: ${ms} ms`);
    }
    console.log(`median of ${opts.runs}: ${median(times)} ms`);
    if (opts.profile) {
      mkdirSync(opts.profile, { recursive: true });
      const before = new Set(readdirSync(opts.profile));
      const { ms } = runOnce(workspace, ['--cpu-prof', '--cpu-prof-dir', opts.profile]);
      console.log(`profiled run: ${ms} ms`);
      printBreakdown(opts.profile, before);
    }
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

main();
