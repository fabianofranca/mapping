// `npm run perf:mcp`: measures the MCP server on a large workspace (stage #4074), over stdio, against
// dist-mcp/mapping-mcp.js (run `npm run build:mcp` first). Outside CI (cloud timing varies). Prints one table (call, ms,
// response bytes) and a second one with the eight largest tools' schema bytes.
//   npm run perf:mcp                  one run
//   npm run perf:mcp -- --runs 3      the median of 3 runs of each cell (a new server per run)
//   npm run perf:mcp -- --write <dir> only writes `<dir>/big` (mapping.json and specs/) and `<dir>/m3c` and exits
// The workspace: `big` is `perfAppProject` (`scripts/perf/project.ts`: 14 MB, 12,100 markings, 100 containers on 5
// pages, no conversation) and `m3c` is a copy of `libraries/material3-compose` (a package folder, not a project).
import { build } from 'esbuild';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve(import.meta.dirname, '../..');
const TIMEOUT_MS = 10 * 60 * 1000;
const COMPONENTS = ['chip', 'date-picker', 'top-app-bar'];
const { runs, write } = parseArgs(process.argv.slice(2));

const tmp = mkdtempSync(join(tmpdir(), 'perf-mcp-'));
try {
  const workspace = write ? resolve(write) : tmp;
  await writeWorkspace(workspace);
  if (write) {
    console.log(`perf:mcp — workspace written to ${workspace} (big, m3c)`);
  } else {
    const results = [];
    for (let k = 0; k < runs; k++) results.push(await measure(workspace));
    console.log(
      `\nperf:mcp — MCP over stdio, ms and response bytes` +
        (runs > 1 ? ` (median of ${runs} runs)` : ''),
    );
    console.table(medianRows(results.map((r) => r.rows)));
    console.log('\nThe eight largest tools (schema bytes, from tools/list):');
    console.table(results[0].schemas);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

function parseArgs(argv) {
  let runs = 1;
  let write;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--runs') runs = Number(argv[++i]);
    else if (argv[i] === '--write') write = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (!Number.isInteger(runs) || runs < 1)
    throw new Error('--runs takes a positive integer');
  if (argv.includes('--write') && !write) throw new Error('--write takes a folder');
  return { runs, write };
}

/** Writes `<dir>/big` and `<dir>/m3c`. Refuses a `<dir>/big` that exists. */
async function writeWorkspace(dir) {
  const big = join(dir, 'big');
  if (existsSync(big)) throw new Error(`${big} already exists`);
  await build({
    entryPoints: [join(root, 'scripts/perf/project.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: join(tmp, 'project.mjs'),
    logLevel: 'error',
  });
  const { perfAppMappingJson, perfLibraryFiles } = await import(
    pathToFileURL(join(tmp, 'project.mjs')).href
  );
  mkdirSync(big, { recursive: true });
  writeFileSync(join(big, 'mapping.json'), perfAppMappingJson());
  for (const file of perfLibraryFiles()) {
    const path = join(big, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(file.base64, 'base64'));
  }
  cpSync(join(root, 'libraries/material3-compose'), join(dir, 'm3c'), {
    recursive: true,
  });
}

/** One run: a new server, every call of decision 4 in order. Returns the rows and the schema table. */
async function measure(workspace) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve(root, 'dist-mcp/mapping-mcp.js'), '--no-http', '--root', workspace],
    stderr: 'pipe',
  });
  const client = new Client({ name: 'perf-mcp', version: '0' });
  await client.connect(transport);
  const rows = [];
  const options = { timeout: TIMEOUT_MS, resetTimeoutOnProgress: true };
  const timed = async (label, fn) => {
    const start = performance.now();
    const result = await fn();
    const ms = performance.now() - start;
    if (result.isError) {
      throw new Error(
        `${label} failed: ${String(result.content?.[0]?.text).slice(0, 600)}`,
      );
    }
    const bytes = result.tools
      ? JSON.stringify(result).length
      : (result.content ?? []).reduce((n, c) => n + (c.text?.length ?? 0), 0);
    rows.push({ call: label, ms: Math.round(ms), bytes });
    return result;
  };
  const tool = (name, args) =>
    client.callTool({ name, arguments: args }, undefined, options);
  try {
    const list = await timed('tools/list', () => client.listTools(undefined, options));
    const schemas = list.tools
      .map((t) => ({ tool: t.name, schemaBytes: JSON.stringify(t.inputSchema).length }))
      .sort((a, b) => b.schemaBytes - a.schemaBytes)
      .slice(0, 8);
    const hasInclude = Boolean(
      list.tools.find((t) => t.name === 'get_component')?.inputSchema?.properties
        ?.include,
    );
    for (const n of [1, 2])
      await timed(`list_projects #${n}`, () => tool('list_projects', {}));
    for (const n of [1, 2])
      await timed(`list_threads big #${n}`, () =>
        tool('list_threads', { project: 'big' }),
      );
    for (const n of [1, 2])
      await timed(`get_project big #${n}`, () => tool('get_project', { project: 'big' }));
    const container = firstContainerOfPage(workspace);
    for (const n of [1, 2])
      await timed(`get_container ${container} #${n}`, () =>
        tool('get_container', { ref: `mapping://big/i/${container}` }),
      );
    for (const type of COMPONENTS) {
      await timed(`get_component ${type}`, () =>
        tool('get_component', { path: 'm3c', type }),
      );
      if (hasInclude)
        await timed(`get_component ${type} (include all)`, () =>
          tool('get_component', {
            path: 'm3c',
            type,
            include: ['component', 'code', 'examples'],
          }),
        );
    }
    await packageFlow(timed, tool);
    return { rows, schemas };
  } finally {
    await client.close();
  }
}

/** The id of the first container on page PG1, read from the `mapping.json` the script wrote. */
function firstContainerOfPage(workspace) {
  const project = JSON.parse(
    readFileSync(join(workspace, 'big', 'mapping.json'), 'utf8'),
  );
  const container = project.containers.find((c) => c.pageId === 'PG1');
  if (!container) throw new Error('No container on page PG1');
  return container.id;
}

/** `plan_changes` ×2, `render_container` ×2 and `propose_changes` once, on the batch of decision 4. */
async function packageFlow(timed, tool) {
  const operations = [
    { op: 'apply_specialization', file: 'm3c' },
    {
      op: 'add_container',
      as: '$c',
      page: 'PG1',
      name: 'Perf',
      width: 390,
      height: 844,
      background: '#FFFFFF',
    },
    {
      op: 'create_marking',
      container: '$c',
      annotation: { type: 'material3-compose/button' },
    },
  ];
  const args = { project: 'big', operations };
  const checked = (label, result) => {
    if (
      result.isError ||
      /"(valid":false|proposed":false)/.test(String(result.content?.[0]?.text))
    ) {
      throw new Error(
        `${label} failed: ${String(result.content?.[0]?.text).slice(0, 600)}`,
      );
    }
    return result;
  };
  for (const n of [1, 2])
    checked(
      'plan_changes',
      await timed(`plan_changes #${n}`, () => tool('plan_changes', args)),
    );
  for (const n of [1, 2])
    checked(
      'render_container',
      await timed(`render_container #${n}`, () =>
        tool('render_container', { ...args, ref: '$c' }),
      ),
    );
  checked(
    'propose_changes',
    await timed('propose_changes', () =>
      tool('propose_changes', { ...args, title: 'Perf: package flow' }),
    ),
  );
}

/** The median of each cell over the runs (rows have the same calls in the same order). */
function medianRows(runsRows) {
  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  return runsRows[0].map((row, i) => ({
    call: row.call,
    ms: median(runsRows.map((r) => r[i].ms)),
    bytes: median(runsRows.map((r) => r[i].bytes)),
  }));
}
