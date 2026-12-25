// `npm run perf:app`: measures the app on a large project (stage #4083), in a real Chromium, against dist/index.html
// and dist-mcp/mapping-mcp.js (run `npm run build && npm run build:mcp` first). Outside CI (browser timing varies too
// much). Prints one table: a row per action with the longest long task, the total blocked, the DOM nodes and the rows
// the Marking tree draws.
//   npm run perf:app                     one run
//   npm run perf:app -- --runs 3         the median of 3 runs of each cell
//   npm run perf:app -- --write <dir>    only writes the project (mapping.json, specs/ and an open proposal of 200
//                                        creations, written through the MCP) into <dir> and exits: script R92 opens it
// Options:
//   --runs <k>       runs k times and prints the median of each cell (default 1)
//   --write <dir>    writes the project and the proposal into <dir> (created if missing), no browser
//   --profile <dir>  with a run, also saves a CPU profile of each action (Chrome DevTools format) into <dir>
//   --copias <k>     duplicates the first k screens beside their originals, with their markings and annotations
//   --espelhos <k>   a mirror container beside each of the first k screens (compare with `--copias <k>`)
// The project is `perfAppProject` (`scripts/perf/project.ts`): 14 MB, 12,100 markings, 100 containers on 5 pages and
// 2,000 arrows. The proposal has 200 creations. A "long task" is what the `longtask` PerformanceObserver reports (50 ms
// or more on the main thread). The page is driven with CSS locators only: `getByRole` scans the whole DOM in the page's
// main thread and would inflate the first readings.
// Chromium comes from Playwright; PLAYWRIGHT_CHROMIUM_EXECUTABLE points to another one, if needed.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const { runs, write, profile, copies, mirrors } = parseArgs(process.argv.slice(2));
const FOLDER = 'perf-app';
const PROPOSAL_CREATIONS = 200;
const PAGES = ['PG1', 'PG2', 'PG3', 'PG4', 'PG5'];

const tmp = mkdtempSync(join(tmpdir(), 'perf-app-'));
const projectDir = write ? resolve(write) : join(tmp, 'projects', 'big');
let server;
let browser;
try {
  await writeProject(projectDir);
  if (write) {
    console.log(`perf:app — project and proposal written to ${projectDir}`);
  } else {
    server = await startPreview();
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    });
    const files = readFolder(projectDir);
    const results = [];
    for (let k = 0; k < runs; k++) {
      results.push(await measure(files, k));
      console.log(JSON.stringify(results.at(-1)));
    }
    console.log(
      `\nperf:app — Chromium ${browser.version()}, window 1440×900, en-US, ms` +
        (runs > 1 ? ` (median of ${runs} runs)` : '') +
        (copies > 0 ? `, ${copies} screens copied` : '') +
        (mirrors > 0 ? `, ${mirrors} screens mirrored` : ''),
    );
    console.table(medianRows(results));
  }
} finally {
  await browser?.close();
  server?.kill();
  rmSync(tmp, { recursive: true, force: true });
}

/** Builds `perfAppProject`, writes the folder and the 200-creation proposal through the built MCP over stdio. */
async function writeProject(dir) {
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
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), perfAppMappingJson(copies, mirrors));
  for (const file of perfLibraryFiles()) {
    const path = join(dir, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(file.base64, 'base64'));
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve(root, 'dist-mcp/mapping-mcp.js'), '--root', dirname(dir)],
    stderr: 'pipe',
  });
  const client = new Client({ name: 'perf-app', version: '0' });
  await client.connect(transport);
  try {
    const result = await client.callTool({
      name: 'propose_changes',
      arguments: {
        project: basename(dir),
        title: 'Perf: 200 creations',
        operations: creations(),
      },
    });
    const reply = JSON.parse(result.content[0].text);
    if (result.isError || reply.proposed === false || reply.valid === false) {
      throw new Error(`propose_changes failed: ${JSON.stringify(reply).slice(0, 600)}`);
    }
  } finally {
    await client.close();
  }
}

/** 200 markings, two in each of the 100 containers (so every page has some), below the recipe's markings. */
function creations() {
  return Array.from({ length: PROPOSAL_CREATIONS }, (_, i) => ({
    op: 'create_marking',
    container: `I${i % 100}`,
    rect: { x: 100 + Math.floor(i / 100) * 80, y: 3900, width: 50, height: 40 },
    name: `Created ${i}`,
  }));
}

/** Every file of the project folder as `{ path, base64 }`. */
function readFolder(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? readFolder(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [
          {
            path: `${prefix}${entry.name}`,
            base64: readFileSync(join(dir, entry.name)).toString('base64'),
          },
        ],
  );
}

async function startPreview() {
  const child = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], {
    cwd: root,
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch('http://localhost:4174/')).ok) return child;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  child.kill();
  throw new Error('vite preview did not start on port 4174');
}

function median(xs) {
  return [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
}

/** One run: a fresh context, the folder in OPFS, every action in order. Returns `{ action: { longest, blocked, nodes, drawn } }`. */
async function measure(files, run) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
  });
  const page = await context.newPage();
  await page.addInitScript(
    ([folder]) => {
      localStorage.setItem(
        'mapping.toolWindows',
        JSON.stringify({ open: ['tree', 'details'], left: 300, right: 300 }),
      );
      window.__tasks = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__tasks.push(entry.duration);
      }).observe({ type: 'longtask', buffered: true });
      // The status bar's "Saving…" → "Saved" transitions, with their times.
      window.__saves = [];
      let savingAt = null;
      setInterval(() => {
        const text = document.querySelector('.status-item')?.textContent ?? '';
        if (text.includes('Saving') && savingAt === null) savingAt = performance.now();
        else if (text.includes('Saved') && savingAt !== null) {
          window.__saves.push(performance.now() - savingAt);
          savingAt = null;
        }
      }, 5);
      Reflect.set(window, 'showDirectoryPicker', async () => {
        const dir = await navigator.storage.getDirectory();
        return dir.getDirectoryHandle(folder, { create: true });
      });
    },
    [FOLDER],
  );
  await page.goto('http://localhost:4174/');
  await page.evaluate(
    async ([folder, list]) => {
      const dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(folder, { create: true });
      for (const file of list) {
        const parts = file.path.split('/');
        const name = parts.pop();
        let parent = dir;
        for (const part of parts) {
          parent = await parent.getDirectoryHandle(part, { create: true });
        }
        const w = await (
          await parent.getFileHandle(name, { create: true })
        ).createWritable();
        await w.write(Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)));
        await w.close();
      }
    },
    [FOLDER, files],
  );

  const cdp = profile ? await context.newCDPSession(page) : null;
  const out = {};
  /** Runs `act`, waits for the page to go quiet and records the long tasks, the DOM size and the Tree's drawn rows. */
  const action = async (name, act) => {
    await page.evaluate(() => {
      window.__tasks.length = 0;
      window.__saves.length = 0;
    });
    if (cdp) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.start');
    }
    await act();
    await quiet(page);
    if (cdp) {
      const { profile: prof } = await cdp.send('Profiler.stop');
      mkdirSync(profile, { recursive: true });
      writeFileSync(
        join(profile, `${run}-${name.replaceAll(/[^a-z0-9]+/gi, '-')}.cpuprofile`),
        JSON.stringify(prof),
      );
    }
    const r = await page.evaluate(() => ({
      tasks: [...window.__tasks],
      saves: [...window.__saves],
      nodes: document.getElementsByTagName('*').length,
      drawn: document.querySelector('ul.tree')?.getAttribute('data-drawn') ?? null,
    }));
    return r;
  };
  const record = (name, r, extra = {}) => {
    (out[name] ??= []).push({
      longest: Math.max(0, ...r.tasks),
      blocked: r.tasks.reduce((a, b) => a + b, 0),
      nodes: r.nodes,
      drawn: r.drawn === null ? NaN : Number(r.drawn),
      ...extra,
    });
  };

  // Each page switch goes to the next of the five pages.
  let current = 0;
  const nextPage = () => switchPage(page, (current = (current + 1) % PAGES.length));

  // Open.
  record(
    'open',
    await action('open', async () => {
      await page.locator('button', { hasText: 'Open folder' }).first().click();
      await page.locator('.canvas-host').waitFor({ timeout: 120_000 });
      await page.waitForFunction(
        () => document.querySelector('.canvas-host')?.dataset.fits !== undefined,
        null,
        { timeout: 120_000 },
      );
    }),
  );
  // A project opens in View: the rename below needs Edit.
  await page.locator('button.segmented-item[title="Edit"]').click();
  await quiet(page);

  // Page switch, six times round the five pages.
  for (let i = 1; i <= 6; i++) {
    record('page switch', await action(`switch-${i}`, nextPage));
  }

  // Rename + autosave, three times.
  for (let i = 0; i < 3; i++) {
    const r = await action(`rename-${i}`, async () => {
      await page.locator('ul.tree li[data-key^="marking:"] .tree-item').first().click();
      const name = page.locator('[data-window="details"] input[placeholder="No name"]');
      await name.fill(`Perf ${run}-${i}`);
      await name.press('Enter');
      await page.waitForFunction(() => window.__saves.length > 0, null, {
        timeout: 60_000,
      });
    });
    record('rename + autosave', r, { saveMs: r.saves[0] ?? NaN });
  }

  // The review: enter and accept all.
  // Shortcuts are ignored while a text field has focus (the rename above leaves it in the Name field).
  await page.evaluate(() => document.activeElement?.blur());

  await page.keyboard.press('Control+Shift+7');
  record(
    'enter review',
    await action('enter-review', async () => {
      await page
        .locator('[data-window="proposals"] button:text-matches("^Review")')
        .first()
        .click();
      await page.locator('.review-levels').waitFor({ timeout: 120_000 });
    }),
  );
  record(
    'accept all',
    await action('accept-all', async () => {
      await page.locator('button[title="Accept everything in the list"]').click();
    }),
  );
  for (let i = 0; i < 2; i++) {
    record('page switch in review', await action(`review-switch-${i}`, nextPage));
  }
  const apply = await action('apply', async () => {
    await page.locator('button.button-primary:has-text("Apply accepted")').click();
    await page.waitForFunction(() => window.__saves.length > 0, null, {
      timeout: 120_000,
    });
  });
  record('apply accepted + save', apply, { saveMs: apply.saves[0] ?? NaN });

  // The Tree closed: the same page switch without its rows.
  await page.locator('[data-window="tree"] button[aria-label^="Close the"]').click();
  await quiet(page);
  for (let i = 0; i < 2; i++) {
    record('page switch, Tree closed', await action(`closed-switch-${i}`, nextPage));
  }
  await context.close();
  return Object.fromEntries(
    Object.entries(out).map(([name, list]) => [
      name,
      Object.fromEntries(
        Object.keys(list[0]).map((key) => [key, median(list.map((r) => r[key]))]),
      ),
    ]),
  );
}

/** Opens the page picker and chooses the `index`th option; waits for the picker to name it. */
async function switchPage(page, index) {
  const picker = page.locator('button[aria-haspopup="listbox"][aria-label^="Page:"]');
  const before = await picker.getAttribute('aria-label');
  await picker.click();
  await page.locator('[role="option"]').nth(index).click();
  await page.waitForFunction(
    ([label]) =>
      document
        .querySelector('button[aria-haspopup="listbox"][aria-label^="Page:"]')
        ?.getAttribute('aria-label') !== label,
    [before],
    { timeout: 60_000 },
  );
}

/** Waits until the main thread has been quiet for a while (frames and timers drained). */
async function quiet(page) {
  await page.evaluate(
    () =>
      new Promise((resolveQuiet) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => setTimeout(resolveQuiet, 400)),
        ),
      ),
  );
}

/** The median of each cell across the runs, one table row per action. */
function medianRows(results) {
  return Object.keys(results[0]).map((action) => {
    const cells = results.map((r) => r[action]);
    const cell = (key) => Math.round(median(cells.map((c) => c[key])) * 10) / 10;
    return {
      action,
      'longest task (ms)': cell('longest'),
      'blocked (ms)': cell('blocked'),
      'DOM nodes': cell('nodes'),
      'tree drawn': Number.isNaN(cell('drawn')) ? '–' : cell('drawn'),
      ...(cells[0].saveMs !== undefined ? { 'Saving→Saved (ms)': cell('saveMs') } : {}),
    };
  });
}

/** Arguments: `--runs <k>`, `--write <dir>`, `--profile <dir>`, `--copias <k>`, `--espelhos <k>`. */
function parseArgs(argv) {
  const out = { runs: 1, write: null, profile: null, copies: 0, mirrors: 0 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--runs') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) throw new Error('--runs needs an integer ≥ 1');
      out.runs = n;
    } else if (arg === '--write') {
      out.write = argv[++i];
      if (!out.write) throw new Error('--write needs a folder');
    } else if (arg === '--copias') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 0) throw new Error('--copias needs an integer ≥ 0');
      out.copies = n;
    } else if (arg === '--espelhos') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 0)
        throw new Error('--espelhos needs an integer ≥ 0');
      out.mirrors = n;
    } else if (arg === '--profile') {
      out.profile = argv[++i];
      if (!out.profile) throw new Error('--profile needs a folder');
    } else throw new Error(`unknown option: ${arg}`);
  }
  return out;
}
