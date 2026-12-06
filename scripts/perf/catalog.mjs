// `npm run perf:catalog`: measures the Catalog on a large library (stage #4339), in a real Chromium, against
// dist/index.html (run `npm run build` first). Outside CI (browser timing varies too much). Prints one table: a row per
// action with the longest long task, the total blocked, the time until the validation line stops checking
// (`data-validating="false"`), the longest long task while the proofs ran, and whether the line went back to checking.
//   npm run perf:catalog                      one run
//   npm run perf:catalog -- --runs 3          the median of 3 runs of each cell
//   npm run perf:catalog -- --write <dir>     only writes the library and the project into <dir> and exits: script R101
// Options:
//   --runs <k>       runs k times and prints the median of each cell (default 1)
//   --write <dir>    writes the project folder (mapping.json and specs/, the 80-component library and the small
//                    pinned-mode one) into <dir> (created if missing), no browser; the library alone, ready to open from
//                    the home screen, goes into <dir>/specs/large-library
//   --cpu <rate>     CPU throttling by CDP (Emulation.setCPUThrottlingRate), for example 4 (default: none)
//   --profile <dir>  with a run, also saves a CPU profile of each action (Chrome DevTools format) into <dir>
// The environment variable PERF_CATALOG_DIST points `vite preview` at another build folder (the "before" of the
// performance record is a build of `main` in a temporary worktree).
// The project is `catalogPerfFiles` (`scripts/perf/catalogProject.ts`). A "long task" is what the `longtask`
// PerformanceObserver reports (50 ms or more on the main thread). The page is driven with CSS locators only.
// Chromium comes from Playwright; PLAYWRIGHT_CHROMIUM_EXECUTABLE points to another one, if needed.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import JSZip from 'jszip';

const root = resolve(import.meta.dirname, '../..');
const { runs, write, cpu, profile } = parseArgs(process.argv.slice(2));
const FOLDER = 'perf-catalog';
const COMPONENTS = 80;
const PROOFS_TIMEOUT = 300_000;
/** The external-change poll runs every 3 s (`EXTERNAL_POLL_MS`); the reload notice shows within this. */
const RELOAD_WAIT_MS = 20_000;

const tmp = mkdtempSync(join(tmpdir(), 'perf-catalog-'));
let server;
let browser;
try {
  const files = await projectFiles();
  if (write) {
    writeFolder(resolve(write), files);
    console.log(`perf:catalog — project written to ${resolve(write)}`);
  } else {
    server = await startPreview();
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    });
    const zip = await libraryZip(files);
    const results = [];
    for (let k = 0; k < runs; k++) {
      results.push({
        ...(await measureHome(zip, k)),
        ...(await measureProject(files, k)),
      });
      console.log(JSON.stringify(results.at(-1)));
    }
    console.log(
      `\nperf:catalog — Chromium ${browser.version()}, window 1440×900, en-US, ms, ${COMPONENTS} components` +
        (cpu > 1 ? `, CPU ${cpu}× slower` : '') +
        (runs > 1 ? `, median of ${runs} runs` : ''),
    );
    console.table(medianRows(results));
  }
} finally {
  await browser?.close();
  server?.kill();
  rmSync(tmp, { recursive: true, force: true });
}

/** Bundles `catalogProject.ts` and returns the project folder's files as `{ path, base64 }`. */
async function projectFiles() {
  await build({
    entryPoints: [join(root, 'scripts/perf/catalogProject.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: join(tmp, 'catalogProject.mjs'),
    logLevel: 'error',
  });
  const { catalogPerfFiles } = await import(
    pathToFileURL(join(tmp, 'catalogProject.mjs')).href
  );
  return catalogPerfFiles();
}

function writeFolder(dir, files) {
  for (const file of files) {
    const path = join(dir, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(file.base64, 'base64'));
  }
}

/** The large library's package as a zip, what the home screen's "Open library" takes. */
async function libraryZip(files) {
  const zip = new JSZip();
  for (const file of files) {
    if (file.path.startsWith('specs/large-library/')) {
      zip.file(
        file.path.slice('specs/large-library/'.length),
        Buffer.from(file.base64, 'base64'),
      );
    }
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function startPreview() {
  const dist = process.env.PERF_CATALOG_DIST;
  // Node runs Vite directly (not `npx`), so `kill()` stops the server itself and no orphan keeps the port.
  const args = [
    join(root, 'node_modules/vite/bin/vite.js'),
    'preview',
    '--port',
    '4174',
    '--strictPort',
  ];
  if (dist) args.push('--outDir', resolve(dist));
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch('http://localhost:4174/')).ok) return child;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error('vite preview did not start on port 4174');
}

function median(xs) {
  const sorted = xs.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? NaN;
}

/** A fresh context and page with the long task observer, the validating counter and the stubbed folder picker. */
async function newPage(run) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
  });
  const page = await context.newPage();
  await page.addInitScript(
    ([folder]) => {
      window.__tasks = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__tasks.push(entry.duration);
      }).observe({ type: 'longtask', buffered: true });
      // Rising edges of a validation line checking (`data-validating="true"`) and of the "Project updated from outside"
      // notice (a reload happened), sampled every 20 ms.
      window.__validating = 0;
      window.__reloads = 0;
      let checking = false;
      let notice = false;
      setInterval(() => {
        const now =
          document.querySelector('.catalog-validation[data-validating="true"]') !== null;
        if (now && !checking) window.__validating++;
        checking = now;
        const toast = (document.body?.textContent ?? '').includes(
          'Project updated from outside',
        );
        if (toast && !notice) window.__reloads++;
        notice = toast;
      }, 20);
      Reflect.set(window, 'showDirectoryPicker', async () => {
        const dir = await navigator.storage.getDirectory();
        return dir.getDirectoryHandle(folder, { create: true });
      });
    },
    [FOLDER],
  );
  const cdp = await context.newCDPSession(page);
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  return { context, page, cdp, run };
}

/**
 * Runs `act` and records its row: the long tasks until `act` returns, then until the line says `data-validating="false"`
 * (`validated`, in ms since the start, and `proofsLongest`, the longest task after `act`). `act` returns `false` when
 * the action has no validation line to wait for.
 */
function recorder(env, out) {
  const { page, cdp, run } = env;
  const flush = () => page.waitForTimeout(150);
  const tasks = () => page.evaluate(() => [...window.__tasks]);
  return async (name, act) => {
    await page.evaluate(() => {
      window.__tasks.length = 0;
      window.__validating = 0;
      window.__reloads = 0;
    });
    if (profile) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.start');
    }
    const started = Date.now();
    const waits = await act();
    await flush();
    const first = await tasks();
    let validated = NaN;
    if (waits !== false) {
      await page.waitForFunction(
        () => {
          const line = document.querySelector('.catalog-validation');
          // A build without `data-validating` (the "before" of the record) has no proofs left to wait for.
          return line !== null && line.getAttribute('data-validating') !== 'true';
        },
        null,
        { timeout: PROOFS_TIMEOUT },
      );
      validated = Date.now() - started;
    }
    await quiet(page);
    await flush();
    const all = await tasks();
    if (profile) {
      const { profile: prof } = await cdp.send('Profiler.stop');
      mkdirSync(profile, { recursive: true });
      writeFileSync(
        join(profile, `${run}-${name.replaceAll(/[^a-z0-9]+/gi, '-')}.cpuprofile`),
        JSON.stringify(prof),
      );
    }
    const again = await page.evaluate(() => window.__validating);
    const rest = all.slice(first.length);
    out[name] = {
      longest: Math.max(0, ...first),
      blocked: first.reduce((a, b) => a + b, 0),
      validated,
      proofsLongest: Number.isNaN(validated) ? NaN : Math.max(0, ...rest),
      again,
    };
  };
}

/** The home screen: open the large library, tap a component. */
async function measureHome(zip, run) {
  const env = await newPage(run);
  const { page } = env;
  const out = {};
  const record = recorder(env, out);
  await page.goto('http://localhost:4174/');
  await record('home: open library', async () => {
    await page.locator('input[data-library-zip]').setInputFiles({
      name: 'large-library.zip',
      mimeType: 'application/zip',
      buffer: zip,
    });
    await page
      .locator('button[data-type-id]')
      .nth(COMPONENTS - 1)
      .waitFor({ timeout: 120_000 });
  });
  await record('home: tap a component', async () => {
    await page.locator('button[data-type-id="label-01"]').click();
    await page.locator('article[aria-label="Label 01"]').waitFor();
    return false;
  });
  await env.context.close();
  return out;
}

/** The project: open it, the Catalog window, tap, switch library, then two external changes. */
async function measureProject(files, run) {
  const env = await newPage(run);
  const { page } = env;
  const out = {};
  const record = recorder(env, out);
  await page.goto('http://localhost:4174/');
  await putFolder(page, files);
  await page.locator('button', { hasText: 'Open folder' }).first().click();
  await page.locator('.canvas-host').waitFor({ timeout: 120_000 });
  await quiet(page);
  await page.evaluate(() => document.activeElement?.blur());

  await record('project: open Catalog window', async () => {
    await page.keyboard.press('Control+Shift+9');
    await page.locator('.catalog-window select').selectOption({ label: 'Large library' });
    await page
      .locator('.catalog-window button[data-type-id]')
      .nth(COMPONENTS - 1)
      .waitFor({
        timeout: 120_000,
      });
  });
  await record('project: tap a component', async () => {
    await page.locator('.catalog-window button[data-type-id="label-01"]').click();
    await page.locator('dialog[open]').waitFor();
    return false;
  });
  await page.keyboard.press('Escape');
  await quiet(page);
  await record('project: switch library', async () => {
    await page.locator('.catalog-window select').selectOption({ index: 1 });
    await page.locator('.catalog-window button[data-type-id]').first().waitFor();
  });
  await record('project: switch back', async () => {
    await page.locator('.catalog-window select').selectOption({ label: 'Large library' });
    await page.locator('.catalog-window button[data-type-id="label-01"]').waitFor();
  });
  await record('reload: other library file', async () => {
    await externalEdit(page, { library: true });
    await waitForReload(page);
    return false;
  });
  await record('reload: mapping.json only', async () => {
    await externalEdit(page, { library: false });
    await waitForReload(page);
    return false;
  });
  await env.context.close();
  return out;
}

/** Waits for the "Project updated from outside" notice (the poll found the change and reloaded). */
async function waitForReload(page) {
  await page.waitForFunction(() => window.__reloads > 0, null, {
    timeout: RELOAD_WAIT_MS,
  });
}

/** Writes the project folder into OPFS under `FOLDER`. */
async function putFolder(page, files) {
  await page.evaluate(
    async ([folder, list]) => {
      const dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(folder, { create: true });
      for (const file of list) {
        const parts = file.path.split('/');
        const name = parts.pop();
        let parent = dir;
        for (const part of parts)
          parent = await parent.getDirectoryHandle(part, { create: true });
        const w = await (
          await parent.getFileHandle(name, { create: true })
        ).createWritable();
        await w.write(Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)));
        await w.close();
      }
    },
    [FOLDER, files],
  );
}

/**
 * What the MCP or a text editor does: the revision goes up and either a file of the small library (a trailing newline
 * on a component) or only a marking's name changes. No `eval`: the app's CSP applies to `evaluate` too.
 */
async function externalEdit(page, { library }) {
  await page.evaluate(
    async ([folder, touchLibrary]) => {
      const dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(folder);
      if (touchLibrary) {
        const comps = await (
          await (await dir.getDirectoryHandle('specs')).getDirectoryHandle('pinned-mode')
        ).getDirectoryHandle('components');
        const handle = await comps.getFileHandle('label.json');
        const text = await (await handle.getFile()).text();
        const w = await handle.createWritable();
        await w.write(`${text}\n`);
        await w.close();
      }
      const handle = await dir.getFileHandle('mapping.json');
      const mapping = JSON.parse(await (await handle.getFile()).text());
      mapping.revision += 1;
      if (!touchLibrary) mapping.markings[0].name = `Edited ${mapping.revision}`;
      const w = await handle.createWritable();
      await w.write(JSON.stringify(mapping, null, 2));
      await w.close();
    },
    [FOLDER, library],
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
    const cell = (key) => {
      const v = median(cells.map((c) => c[key]));
      return Number.isNaN(v) ? '–' : Math.round(v * 10) / 10;
    };
    return {
      action,
      'longest task (ms)': cell('longest'),
      'blocked (ms)': cell('blocked'),
      'until validated (ms)': cell('validated'),
      'longest while proving (ms)': cell('proofsLongest'),
      'checking again': cell('again'),
    };
  });
}

/** Arguments: `--runs <k>`, `--write <dir>`, `--cpu <rate>`, `--profile <dir>`. */
function parseArgs(argv) {
  const out = { runs: 1, write: null, cpu: 1, profile: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--runs') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) throw new Error('--runs needs an integer ≥ 1');
      out.runs = n;
    } else if (arg === '--cpu') {
      const n = Number(argv[++i]);
      if (!(n >= 1)) throw new Error('--cpu needs a number ≥ 1');
      out.cpu = n;
    } else if (arg === '--write' || arg === '--profile') {
      const value = argv[++i];
      if (!value) throw new Error(`${arg} needs a folder`);
      out[arg.slice(2)] = value;
    } else throw new Error(`unknown option: ${arg}`);
  }
  return out;
}
