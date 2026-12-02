import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { Session } from 'node:inspector';
const log = (...a: unknown[]) => appendFileSync('/tmp/claude-0/scratch/log.txt', a.join(' ') + '\n');
import { runBatch } from '../../mcp/batch';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject } from '../../mcp/projects';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { buildLargeProject } from '../model/largeProject';
import { NOW } from '../model/fixtures';

const LIB = resolve('tests/fixtures/materialized-size');
const IO = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};
it('scratch', { timeout: 3_000_000 }, async () => {
  const images = Number(process.env.IMAGES ?? 400);
  const boxesN = Number(process.env.BOXES ?? 40);
  const counts = (process.env.COUNTS ?? '50,100,200').split(',').map(Number);
  const root = mkdtempSync(join(tmpdir(), 'scratch-'));
  const parsed = parseSpecText(readFileSync(join(LIB, 'materialized-size.spec.json'), 'utf8'));
  if (!parsed.ok) throw new Error('x');
  const project = applySpecialization(buildLargeProject({ images }), parsed.spec, { packageSpecName: 'materialized-size.spec.json' });
  const dir = join(root, 'grande');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(LIB, join(dir, 'specs', 'materialized-size'), { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const roots = new Roots([root]);
  const loaded = await loadProject(roots, await findProject(roots, 'grande'));
  let t = performance.now();
  const built = await runBatch(loaded, Array.from({ length: boxesN }, (_, i) => ({
    op: 'create_marking', as: `$box${i}`, container: `mapping://grande/i/i${i % 10}`,
    annotation: { type: 'materialized-size/box' },
    rect: { x: 5, y: 2750 + Math.floor(i / 10) * 20, width: 120, height: 60 },
  })) as never, IO as never);
  log('setup boxes', boxesN, (performance.now() - t).toFixed(0), 'ms', built.errors.length);
  const boxes = Array.from({ length: boxesN }, (_, i) => (built.aliases.get(`$box${i}`) as { id: string }).id);
  const l2 = { ...loaded, project: built.project };
  const g = globalThis as unknown as { __idx?: Map<string, number>; __builds?: number };
  g.__idx = new Map(); g.__builds = 0;
  const session = new Session();
  session.connect();
  const post = (m: string, p?: object) => new Promise<any>((res, rej) => session.post(m, p ?? {}, (e, r) => (e ? rej(e) : res(r))));
  await post('Profiler.enable');
  await post('Profiler.setSamplingInterval', { interval: 200 });
  await post('Profiler.start');
  for (const n of counts) {
    t = performance.now();
    const r = await runBatch(l2, Array.from({ length: n }, (_, i) => ({
      op: 'create_marking', inside: boxes[i % boxes.length]!,
      annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
    })) as never, IO as never);
    log('inside', n, (performance.now() - t).toFixed(0), 'ms', r.errors.length);
  }
  { const c2 = new Map<string, number>(); for (const l of ((globalThis as any).__why ?? [])) c2.set(l, (c2.get(l) ?? 0) + 1); for (const [k, v] of [...c2].sort((a, b) => b[1] - a[1]).slice(0, 12)) log('why', v, k); }
  { const c2 = new Map<string, number>(); for (const l of ((globalThis as any).__why2 ?? [])) c2.set(l, (c2.get(l) ?? 0) + 1); for (const [k, v] of [...c2].sort((a, b) => b[1] - a[1]).slice(0, 12)) log('why2', v, k); }
  log('builds', ((globalThis as any).__dbg ?? []).length); const cnt = new Map<string, number>(); for (const l of ((globalThis as any).__dbg ?? [])) cnt.set(l, (cnt.get(l) ?? 0) + 1); for (const [k, v] of [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 8)) log(v, k);
  const rows = [...g.__idx!].sort((a, b) => b[1] - a[1]).slice(0, 60);
  for (const [k, v] of rows) log(v, k);
  const { profile } = await post('Profiler.stop');
  writeFileSync('/tmp/claude-0/scratch/prof/run.cpuprofile', JSON.stringify(profile));
});
