import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applySpecialization,
  parseSpecText,
  projectIssues,
  serialize,
  type Project,
  type Rect,
} from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// A1 (#5133, delivery #5128, decision 16): a `create_tree` of a `hug` column with a long and a short `fill × hug` label,
// in a 393 px container, lays out as the model test says: the long label as tall as its lines, the short one right
// under it, the box as tall as both, and no `component-overflow` item (the batch lays out in one call).

const FIXTURE = resolve('tests/fixtures/materialized-size');
const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const LONG =
  'The quick brown fox jumps over the lazy dog while the sun sets behind the hills and the river runs quietly past the old stone bridge near the village market square today';

type Json = Record<string, unknown>;
const readJson = (path: string): Json =>
  JSON.parse(readFileSync(join(FIXTURE, path), 'utf8')) as Json;

/** The fixture's `box` with its slot as a gap-0 column and its `label` as `fill × hug` (as the model test edits them). */
function edited(id: string, boxWidth: 'hug' | number): string {
  const component = readJson(`components/${id}.json`);
  if (id === 'label')
    return JSON.stringify({ ...component, sizing: { width: 'fill', height: 'hug' } });
  if (id !== 'box') return JSON.stringify(component);
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return JSON.stringify({
    ...component,
    sizing: { width: boxWidth, height: 'hug' },
    template: {
      ...template,
      children: [{ ...slot, layout: { type: 'column', gap: 0, padding: 0 } }],
    },
  });
}

let base: string;
let hug: LoadedProject;
let fixed: LoadedProject;

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};

/** A project folder whose `box` has this width (the `hug` one, or fixed at 393 px: the control). */
async function load(name: string, boxWidth: 'hug' | number): Promise<LoadedProject> {
  const dir = join(base, name);
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(FIXTURE, join(dir, 'specs', 'materialized-size'), { recursive: true });
  for (const id of ['label', 'box', 'bar', 'sized'])
    writeFileSync(
      join(dir, 'specs', 'materialized-size', 'components', `${id}.json`),
      edited(id, boxWidth),
    );
  const parsed = parseSpecText(
    readFileSync(join(FIXTURE, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const project: Project = applySpecialization(
    projectWithLayer({
      name: 'Reflow',
      now: NOW,
      firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
    }),
    parsed.spec,
    { packageSpecName: 'materialized-size.spec.json' },
  );
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const roots = new Roots([base]);
  return loadProject(roots, await findProject(roots, name));
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-hugfill-'));
  hug = await load('reflow', 'hug');
  fixed = await load('control', 393);
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

const TYPE = (id: string) => `materialized-size/${id}`;
const tree = {
  type: TYPE('box'),
  as: '$box',
  children: [
    { type: TYPE('label'), as: '$long', values: { text: LONG } },
    { type: TYPE('label'), as: '$short', values: { text: 'Short' } },
  ],
};
const run = (from: LoadedProject): Promise<BatchResult> =>
  runBatch(
    from,
    [
      {
        op: 'add_container',
        as: '$screen',
        name: 'Screen',
        width: 393,
        height: 852,
        background: '#FFFFFF',
      },
      { op: 'create_tree', container: '$screen', at: { x: 0, y: 0 }, tree },
    ] as unknown as Operation[],
    io,
  );
const rectOf = (result: BatchResult, alias: string): Rect => {
  const id = (result.aliases.get(alias) as { id: string }).id;
  return result.project.markings.find((m) => m.id === id)!.rect;
};

describe('create_tree of a `hug` column with `fill × hug` labels', () => {
  it('lays out as the same tree inside a box fixed at 393 px', async () => {
    const [result, control] = await Promise.all([run(hug), run(fixed)]);
    expect(result.errors).toEqual([]);
    const long = rectOf(control, '$long');
    const short = rectOf(control, '$short');
    expect(long.height).toBeGreaterThan(short.height * 2);
    expect(rectOf(result, '$long')).toEqual(long);
    expect(rectOf(result, '$short')).toEqual(short);
    expect(rectOf(result, '$box')).toEqual(rectOf(control, '$box'));
    expect(rectOf(result, '$box').height).toBe(long.height + short.height);
  });

  it('gives no `component-overflow` item', async () => {
    const result = await run(hug);
    const kinds = [...projectIssues(result.project).values()].flatMap((issues) =>
      issues.map((issue) => issue.code),
    );
    expect(kinds).not.toContain('component-overflow');
  });
});
