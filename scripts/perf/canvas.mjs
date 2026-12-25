// `npm run perf:canvas`: measures the canvas in a real Chromium, against dist/index.html (run
// `npm run build` first). Outside CI (browser timing varies too much). Prints the table.
//   npm run perf:canvas                    2,000 and 5,000 markings
//   npm run perf:canvas -- 500 2000        other sizes (multiples of 100)
// Options (with none, the table is the usual one):
//   --setas <n>      n arrows in the scenario (default: half the markings)
//   --sem-setas      the canvas filter's Arrows unchecked (the eye's panel), right after the first draw:
//                    the "open" column still holds that first draw with the arrows
//   --componentes    adds, in each container, the 21 instances of the M3_SCREEN screen (Material 3;
//                    the library goes to the folder's specs/material3/)
//   --vezes <k>      runs k times and prints the median of each cell (default 1)
//   --copias <k>     duplicates the first k screens beside their originals, with their markings and
//                    annotations (the `markings` column stays the recipe's)
//   --espelhos <k>   a mirror container beside each of the first k screens (compare with `--copias <k>`)
// Chromium comes from Playwright; PLAYWRIGHT_CHROMIUM_EXECUTABLE points to another one, if needed.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const { sizes, arrows, noArrows, components, times, copies, mirrors } = parseArgs(
  process.argv.slice(2),
);
if (sizes.length === 0) sizes.push(2000, 5000);
const FOLDER = 'perf-canvas';

const tmp = mkdtempSync(join(tmpdir(), 'perf-canvas-'));
await build({
  entryPoints: [join(root, 'scripts/perf/project.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: join(tmp, 'project.mjs'),
  logLevel: 'error',
});
const { perfMappingJson, perfLibraryFiles } = await import(
  pathToFileURL(join(tmp, 'project.mjs')).href
);

const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
});
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch('http://localhost:4174/')).ok) break;
  } catch {
    await new Promise((r) => setTimeout(r, 200));
  }
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
});
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
const rows = [];
try {
  for (const size of sizes) {
    const runs = [];
    for (let k = 0; k < times; k++) {
      runs.push(await measure(size));
      console.log(JSON.stringify(runs.at(-1)));
    }
    rows.push(medianRow(runs));
  }
} finally {
  await browser.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}

const extras = [
  arrows !== undefined ? `${arrows} arrows` : null,
  noArrows ? 'no arrows' : null,
  components ? 'with components' : null,
  copies > 0 ? `${copies} screens copied` : null,
  mirrors > 0 ? `${mirrors} screens mirrored` : null,
  times > 1 ? `median of ${times} runs` : null,
].filter(Boolean);
console.log(
  `\nperf:canvas — Chromium ${browser.version()}, window 1280×860, ms (median)` +
    (extras.length > 0 ? ` — ${extras.join(', ')}` : ''),
);
console.table(rows);

async function measure(size) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    locale: 'pt-BR',
  });
  const page = await context.newPage();
  // Sums the time of the `requestAnimationFrame` callbacks (the controller's frame and Konva's
  // drawing) and counts the cleared canvases (`clearRect`): two per redrawn layer (scene and hit).
  await page.addInitScript(
    ([folder]) => {
      window.__frameMs = 0;
      window.__clears = new Map();
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) =>
        raf((t) => {
          const start = performance.now();
          try {
            cb(t);
          } finally {
            window.__frameMs += performance.now() - start;
          }
        });
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        window.__clears.set(this.canvas, (window.__clears.get(this.canvas) ?? 0) + 1);
        return clear.apply(this, args);
      };
      Reflect.set(window, 'showDirectoryPicker', async () => {
        const dir = await navigator.storage.getDirectory();
        return dir.getDirectoryHandle(folder, { create: true });
      });
    },
    [FOLDER],
  );
  await page.goto('http://localhost:4174/');
  await page.evaluate(
    async ([folder, json, library]) => {
      const dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(folder, {
        create: true,
      });
      const write = async (parent, name, data) => {
        const w = await (
          await parent.getFileHandle(name, { create: true })
        ).createWritable();
        await w.write(data);
        await w.close();
      };
      await write(dir, 'mapping.json', json);
      for (const file of library) {
        const parts = file.path.split('/');
        const name = parts.pop();
        let parent = dir;
        for (const part of parts) {
          parent = await parent.getDirectoryHandle(part, { create: true });
        }
        const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
        await write(parent, name, bytes);
      }
    },
    [
      FOLDER,
      perfMappingJson(size, { arrows, components, copies, mirrors }),
      components ? perfLibraryFiles() : [],
    ],
  );
  await page.evaluate(() => {
    window.__frameMs = 0;
  });
  const t0 = Date.now();
  await page.getByRole('button', { name: /Abrir pasta/ }).click();
  const main = page.getByRole('main', { name: 'Canvas do projeto' });
  await main.waitFor({ timeout: 120_000 });
  await page.waitForFunction(
    () => document.querySelector('.canvas-host')?.dataset.fits !== undefined,
    null,
    {
      timeout: 120_000,
    },
  );
  if (noArrows) await uncheckArrows(page);
  await settle(page);
  const open = await page.evaluate(() => window.__frameMs);
  const openWall = Date.now() - t0;
  // A project opens in View (stage #3181): the gestures below (Navigate/Draw, drag) need Edit.
  await page.getByRole('button', { name: /^(Editar|Edit)$/ }).click();
  await page.getByRole('button', { name: 'Enquadrar tudo' }).click();
  await settle(page);
  const box = await main.boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  const sample = async (n, act) => {
    const ms = [];
    let layers = 0;
    for (let i = 0; i < n + 2; i++) {
      await page.evaluate(() => {
        window.__frameMs = 0;
        window.__clears.clear();
      });
      await act(i);
      await settle(page);
      const r = await page.evaluate(() => [window.__frameMs, window.__clears.size]);
      if (i >= 2) {
        ms.push(r[0]);
        layers = Math.max(layers, r[1] / 2); // each layer clears the scene canvas and the hit canvas
      }
    }
    return { ms: median(ms), layers };
  };
  const zoom = await sample(8, async (i) => {
    await page.mouse.move(cx, cy);
    // Control makes the wheel zoom (a plain wheel pans; #2810).
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, i % 2 ? 40 : -40);
    await page.keyboard.up('Control');
  });
  const pan = await sample(8, async (i) => {
    await page
      .getByRole('button', { name: 'Navegar' })
      .click()
      .catch(() => undefined);
    await page.mouse.move(box.x + 6, box.y + 6);
    await page.mouse.down();
    await page.mouse.move(box.x + 6 + (i % 2 ? 40 : 80), box.y + 6 + 20, { steps: 2 });
    await page.mouse.up();
  });
  await page
    .getByRole('button', { name: 'Desenhar' })
    .click()
    .catch(() => undefined);
  // Selects the first marking through the tree and reads its box on screen (`data-selection-box`).
  await page.locator('.tree-row').first().click();
  await page.waitForFunction(
    () => document.querySelector('.canvas-host')?.dataset.selectionBox,
  );
  const sel = await page.evaluate(
    () => document.querySelector('.canvas-host').dataset.selectionBox,
  );
  const [sx, sy, sw, sh] = sel.split(' ').map(Number);
  const px = box.x + sx + sw / 2;
  const py = box.y + sy + sh / 2;
  const details = page.locator('[data-window="details"]');
  if (!(await details.isVisible())) {
    await page
      .getByRole('button', { name: /Detalhes/ })
      .first()
      .click();
  }
  const edit = await sample(6, async (i) => {
    const name = page
      .locator('[data-window="details"]')
      .getByRole('textbox', { name: 'Nome' })
      .first();
    await name.fill(`Nome ${i}`);
    await name.press('Enter');
  });
  const dragSample = await sample(5, async (i) => {
    await page.mouse.move(px, py);
    await page.mouse.down();
    for (let s = 1; s <= 10; s++)
      await page.mouse.move(px + (i % 2 ? -s : s) * 2, py + s);
    await page.mouse.up();
  });
  await context.close();
  const f = (x) => Math.round(x * 10) / 10;
  return {
    markings: size,
    'open (frame ms)': f(open),
    'open (wall clock)': openWall,
    'pan (frame)': f(pan.ms),
    'pan (layers)': pan.layers,
    'zoom (frame)': f(zoom.ms),
    'zoom (layers)': zoom.layers,
    'edit (frame)': f(edit.ms),
    'edit (layers)': edit.layers,
    'drag 10 moves (sum)': f(dragSample.ms),
    'drag (layers)': dragSample.layers,
  };
}

/** Unchecks Arrows in the eye's panel (the canvas filter), then closes it. */
async function uncheckArrows(page) {
  await page.getByRole('button', { name: 'Mostrar no canvas' }).click();
  await page.getByRole('checkbox', { name: /^Setas/ }).uncheck();
  await page.keyboard.press('Escape');
}

/** Arguments: sizes (numbers) and the options `--setas <n>`, `--sem-setas`, `--componentes`, `--vezes <k>`. */
function parseArgs(argv) {
  const out = {
    sizes: [],
    arrows: undefined,
    noArrows: false,
    components: false,
    times: 1,
    copies: 0,
    mirrors: 0,
  };
  const count = (flag, raw) => {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) throw new Error(`${flag} needs an integer`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--setas') out.arrows = count(arg, argv[++i]);
    else if (arg === '--sem-setas') out.noArrows = true;
    else if (arg === '--componentes') out.components = true;
    else if (arg === '--copias') out.copies = count(arg, argv[++i]);
    else if (arg === '--espelhos') out.mirrors = count(arg, argv[++i]);
    else if (arg === '--vezes') out.times = Math.max(1, count(arg, argv[++i]));
    else if (arg.startsWith('--')) throw new Error(`unknown option: ${arg}`);
    else if (Number(arg)) out.sizes.push(Number(arg));
  }
  return out;
}

/** Median of each numeric cell across the runs (the `markings` column is the same in all of them). */
function medianRow(runs) {
  const first = runs[0];
  return Object.fromEntries(
    Object.keys(first).map((key) => [
      key,
      key === 'markings'
        ? first[key]
        : Math.round(median(runs.map((r) => r[key])) * 10) / 10,
    ]),
  );
}

/** Waits for the scheduled frames (the controller's and the Konva one it schedules). */
async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => setTimeout(resolve, 30)),
          ),
        ),
      ),
  );
}
