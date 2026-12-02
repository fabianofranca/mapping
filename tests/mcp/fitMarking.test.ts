import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  serialize,
  setFieldValue,
  setMarkingLocked,
  type Project,
} from '../../src/model';
import { changeType } from '../../src/model/proposalView';
import { runBatch, type BatchResult } from '../../mcp/batch';
import { planChanges } from '../../mcp/changes';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import {
  FIT_COMPONENTS,
  FIT_SPEC_ID,
  FIT_SPEC_JSON,
  LONG_LABEL,
  fitCatalog,
  fitSpec,
} from '../model/fitFixtures';
import {
  acceptAllAndApply,
  applyAcceptedOnDisk,
  ok,
  propose,
  readProposal,
  reviewDecide,
} from './proposalSupport';
import { connect, type Connection } from './workspace';
import { projectWithLayer } from '../support/projectWithLayer';

// MC3 (decisions 14 to 18 of #898): `fit_marking` in the MCP. The server never writes the project, so "direct"
// is the preview (`plan_changes`) and the batch (`runBatch`); the proposal takes the fit to the review as the
// usual Position change. Since the materialized layout runs after every operation (#3136, MZ2), an edit that
// changes the content already re-lays out the rectangle, so `fit_marking` finds the tree laid out and says
// nothing changes; a project whose stored rectangle is stale (written before the layout ran after every
// operation) is what `fit_marking` still fits.

const IMAGE = 'bbbbbbbb-0000-4000-8000-000000000001';
const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const BUTTON = 'dddddddd-0000-4000-8000-000000000001';
const BUTTON_A = 'eeeeeeee-0000-4000-8000-000000000001';
const LOCKED = 'dddddddd-0000-4000-8000-000000000002';
const PLAIN = 'dddddddd-0000-4000-8000-000000000003';
/** An observation marking (no component): nothing materializes it, so `fit_marking` gives `not-fittable`. */
const OBSERVED = 'dddddddd-0000-4000-8000-000000000009';
const EXPAND_ROW = 'dddddddd-0000-4000-8000-000000000004';
const EXPAND_ITEM = 'dddddddd-0000-4000-8000-000000000005';
const EXPAND_ITEM_A = 'eeeeeeee-0000-4000-8000-000000000005';

let base: string;
let roots: Roots;
let loaded: LoadedProject;
let mcp: Connection;

/** A short button (fits in the `minSize`), one with a long label that is locked, and one without an adjustable axis. */
function project(): Project {
  let p = projectWithLayer({
    name: 'Screens',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = addContainer(p, { id: IMAGE, file: 'images/foto.png', width: 600, height: 400 });
  p = applySpecialization(p, fitSpec(), { packageSpecName: 'fit.spec.json' });
  const add = (id: string, annotationId: string, typeId: string, x: number, y: number) =>
    addComponentMarking(
      p,
      fitCatalog(),
      {
        markingId: id,
        annotationId,
        containerId: IMAGE,
        parentId: null,
        specId: FIT_SPEC_ID,
        typeId,
        rect: { x, y, width: 120, height: 40 },
      },
      approximateMeasurer,
    );
  p = add(BUTTON, BUTTON_A, 'fit-button', 20, 20);
  p = add(LOCKED, 'eeeeeeee-0000-4000-8000-000000000002', 'fit-button', 200, 20);
  p = setFieldValue(p, 'eeeeeeee-0000-4000-8000-000000000002', 'label', LONG_LABEL);
  p = setMarkingLocked(p, LOCKED, true);
  p = createMarking(p, {
    id: OBSERVED,
    containerId: IMAGE,
    rect: { x: 20, y: 300, width: 60, height: 40 },
  });
  p = add(PLAIN, 'eeeeeeee-0000-4000-8000-000000000003', 'fit-plain', 380, 20);
  p = setFieldValue(p, 'eeeeeeee-0000-4000-8000-000000000003', 'label', LONG_LABEL);
  // LG6: a weighted `hug` item inside a row slot (the weight owns its width).
  p = addComponentMarking(
    p,
    fitCatalog(),
    {
      markingId: EXPAND_ROW,
      annotationId: 'eeeeeeee-0000-4000-8000-000000000004',
      containerId: IMAGE,
      parentId: null,
      specId: FIT_SPEC_ID,
      typeId: 'fit-expand-row',
      rect: { x: 20, y: 100, width: 400, height: 100 },
    },
    approximateMeasurer,
  );
  return addComponentMarking(
    p,
    fitCatalog(),
    {
      markingId: EXPAND_ITEM,
      annotationId: EXPAND_ITEM_A,
      containerId: IMAGE,
      parentId: EXPAND_ROW,
      specId: FIT_SPEC_ID,
      typeId: 'fit-expand-item',
      rect: { x: 20, y: 130, width: 120, height: 40 },
    },
    approximateMeasurer,
  );
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-fit-'));
  const dir = join(base, 'telas');
  mkdirSync(join(dir, 'specs', 'fit', 'components'), { recursive: true });
  writeFileSync(
    join(dir, 'specs', 'fit', 'fit.spec.json'),
    JSON.stringify(FIT_SPEC_JSON),
  );
  for (const [id, component] of Object.entries(FIT_COMPONENTS)) {
    writeFileSync(
      join(dir, 'specs', 'fit', 'components', `${id}.json`),
      JSON.stringify(component),
    );
  }
  writeFileSync(join(dir, 'mapping.json'), serialize(project()));
  roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'telas'));
  mcp = await connect([base]);
});

afterAll(async () => {
  await mcp.close();
  rmSync(base, { recursive: true, force: true });
});

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};

const run = (
  operations: Operation[],
  from: LoadedProject = loaded,
): Promise<BatchResult> => runBatch(from, operations, io);
const rectOf = (result: BatchResult, id: string) =>
  result.project.markings.find((m) => m.id === id)!.rect;
const fit = (marking = BUTTON): Operation =>
  ({ op: 'fit_marking', marking }) as Operation;
const relabel = (label: string, annotation = BUTTON_A): Operation =>
  ({ op: 'update_annotation', annotation, values: { label } }) as Operation;
/** The project with the long label stored but the rectangle still 120×40: the state `fit_marking` exists to fix. */
const stale = (): LoadedProject => ({
  ...loaded,
  project: setFieldValue(loaded.project, BUTTON_A, 'label', LONG_LABEL),
});

describe('fit_marking in the batch', () => {
  it('after changing the label the height already follows: fit_marking finds the marking fitted', async () => {
    const result = await run([relabel(LONG_LABEL), fit()]);
    expect(result.errors).toEqual([]);
    const rect = rectOf(result, BUTTON);
    expect(rect).toMatchObject({ x: 20, y: 20, width: 120 });
    expect(rect.height).toBeGreaterThanOrEqual(76);
    const step = result.steps.find((s) => s.index === 1)!;
    expect(step.description).toContain('is already the size of its materialization');
    expect(step.description).toContain(`120×${rect.height} px at (20, 20)`);
    expect(step.description).toContain('nothing changes');
    expect(result.invariantIssues).toEqual([]);
  });

  it('a stale stored rectangle is fitted; the summary gives the rectangle before and after', async () => {
    const result = await run([fit()], stale());
    expect(result.errors).toEqual([]);
    const rect = rectOf(result, BUTTON);
    expect(rect).toMatchObject({ x: 20, y: 20, width: 120 });
    expect(rect.height).toBeGreaterThanOrEqual(76);
    const step = result.steps.find((s) => s.index === 0)!;
    expect(step.description).toContain('Fit the marking');
    expect(step.description).toContain('120×40 px at (20, 20)');
    expect(step.description).toContain(`120×${rect.height} px at (20, 20)`);
    expect(result.invariantIssues).toEqual([]);
  });

  it('changing the value alone already re-lays out the rectangle (nothing waits for fit_marking)', async () => {
    const result = await run([relabel(LONG_LABEL)]);
    const rect = rectOf(result, BUTTON);
    expect(rect).toMatchObject({ x: 20, y: 20, width: 120 });
    expect(rect.height).toBeGreaterThanOrEqual(76);
  });

  it('nothing to change: the summary says so and the project is the same', async () => {
    const result = await run([fit()]);
    expect(result.errors).toEqual([]);
    expect(result.steps[0]!.description).toContain('nothing changes');
    expect(result.project.markings).toEqual(loaded.project.markings);
  });

  it('fitting twice: the second changes nothing', async () => {
    const result = await run([relabel(LONG_LABEL), fit(), fit()]);
    expect(result.steps[2]!.description).toContain('nothing changes');
    const fromStale = await run([fit(), fit()], stale());
    expect(fromStale.steps[0]!.description).toContain('Fit the marking');
    expect(fromStale.steps[1]!.description).toContain('nothing changes');
  });

  it('the errors: not-fittable (with the hint) and unknown reference; a locked marking is fitted', async () => {
    const plain = await run([fit(OBSERVED)]);
    expect(plain.errors[0]).toMatchObject({
      index: 0,
      op: 'fit_marking',
      code: 'not-fittable',
    });
    expect(plain.errors[0]!.hint).toContain('update_marking');
    // A lock stops the person's and the agent's geometry, not the layout (decision 18 of #3136).
    const locked = await run([fit(LOCKED)]);
    expect(locked.errors).toEqual([]);
    const missing = await run([fit('ffffffff-0000-4000-8000-000000000009')]);
    expect(missing.errors).toHaveLength(1);
    expect(missing.errors[0]!.op).toBe('fit_marking');
  });

  it('an alias of a marking created in the same batch is valid', async () => {
    const result = await run([
      {
        op: 'create_marking',
        as: '$b',
        container: IMAGE,
        rect: { x: 300, y: 100, width: 120, height: 40 },
        annotation: { type: `${FIT_SPEC_ID}/fit-button`, values: { label: LONG_LABEL } },
      } as Operation,
      { op: 'fit_marking', marking: '$b' } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    const id = (result.aliases.get('$b') as { id: string }).id;
    expect(rectOf(result, id).height).toBeGreaterThanOrEqual(76);
  });
});

describe('fit_marking on a weighted child of a row (LG6, decision 10 of #2829)', () => {
  it('the weight owns the width (the whole 400-wide slot) and the height follows the label', async () => {
    // Twice the long label: it wraps in the 384 px of text the slot leaves (one LONG_LABEL fits in one line).
    const result = await run([
      relabel(`${LONG_LABEL} ${LONG_LABEL}`, EXPAND_ITEM_A),
      fit(EXPAND_ITEM),
    ]);
    expect(result.errors).toEqual([]);
    const rect = rectOf(result, EXPAND_ITEM);
    expect(rect.width).toBe(400);
    expect(rect.height).toBeGreaterThan(40);
    expect(result.steps[1]!.description).toContain('nothing changes');
  });

  it('a label that fits in one line in the weighted width keeps the minimum height', async () => {
    const result = await run([relabel(LONG_LABEL, EXPAND_ITEM_A)]);
    expect(rectOf(result, EXPAND_ITEM)).toMatchObject({ width: 400, height: 40 });
  });

  it('the same item outside a weighted slot fits its width to the label', async () => {
    const result = await run([
      {
        op: 'create_marking',
        as: '$free',
        container: IMAGE,
        rect: { x: 20, y: 250, width: 120, height: 40 },
        annotation: {
          type: `${FIT_SPEC_ID}/fit-expand-item`,
          values: { label: LONG_LABEL },
        },
      } as Operation,
      fit('$free'),
    ]);
    expect(result.errors).toEqual([]);
    const id = (result.aliases.get('$free') as { id: string }).id;
    expect(rectOf(result, id).width).not.toBe(120);
  });
});

describe('create_marking without rect: born with the measured size (decision 16)', () => {
  const create = (
    annotation: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) =>
    ({
      op: 'create_marking',
      as: '$new',
      container: IMAGE,
      annotation: { type: `${FIT_SPEC_ID}/fit-button`, ...annotation },
      ...extra,
    }) as Operation;
  const created = (result: BatchResult) =>
    rectOf(result, (result.aliases.get('$new') as { id: string }).id);

  it('with the long label in the values, the height is already the content height', async () => {
    const result = await run([create({ values: { label: LONG_LABEL } })]);
    expect(result.errors).toEqual([]);
    const rect = created(result);
    expect(rect.width).toBe(120);
    expect(rect.height).toBeGreaterThanOrEqual(76);
  });

  it('with the short label, the usual size', async () => {
    const result = await run([create({ values: { label: 'Ok' } })]);
    expect(created(result)).toMatchObject({ width: 120, height: 40 });
  });

  it('with a given rect, the rect is the position and the materialization sizes it', async () => {
    const rect = { x: 300, y: 300, width: 120, height: 40 };
    const result = await run([create({ values: { label: LONG_LABEL } }, { rect })]);
    const made = created(result);
    expect(made).toMatchObject({ x: 300, y: 300, width: 120 });
    expect(made.height).toBeGreaterThanOrEqual(76);
  });

  it('with a given rect of another size, a plain marking keeps it and the component takes its sizing', async () => {
    const rect = { x: 300, y: 300, width: 200, height: 70 };
    const typed = await run([create({ values: { label: 'Ok' } }, { rect })]);
    expect(created(typed)).toEqual({ x: 300, y: 300, width: 120, height: 40 });
    const plain = await run([
      { op: 'create_marking', as: '$new', container: IMAGE, rect } as Operation,
    ]);
    expect(created(plain)).toEqual(rect);
  });
});

describe('the menu item: a hug width with a fill label (decision 6 of #2164)', () => {
  const ITEM = `${FIT_SPEC_ID}/menu-item`;
  const widthFor = async (label: string, extra: Record<string, unknown> = {}) => {
    const result = await run([
      {
        op: 'create_marking',
        as: '$item',
        container: IMAGE,
        annotation: { type: ITEM, values: { label } },
        ...extra,
      } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    return rectOf(result, (result.aliases.get('$item') as { id: string }).id);
  };

  it('creation without rect: short label 96, medium its content, long 136', async () => {
    expect(await widthFor('Ok')).toMatchObject({ width: 96, height: 40 });
    // The MCP measures with the project's font metrics (the default `sans-serif`): 107, not the model's 118.
    expect(await widthFor('Settings')).toMatchObject({ width: 107, height: 40 });
    expect(await widthFor(LONG_LABEL)).toMatchObject({ width: 136, height: 40 });
  });

  it('a 104-wide item is born the width of its label: fit_marking finds it fitted', async () => {
    // Away from the weighted row (20..420 × 100..200): a rect inside it would adopt the item as a child.
    const rect = { x: 20, y: 300, width: 104, height: 40 };
    const result = await run([
      {
        op: 'create_marking',
        as: '$item',
        container: IMAGE,
        rect,
        annotation: { type: ITEM, values: { label: LONG_LABEL } },
      } as Operation,
      { op: 'fit_marking', marking: '$item' } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    const id = (result.aliases.get('$item') as { id: string }).id;
    expect(rectOf(result, id)).toMatchObject({ x: 20, y: 300, width: 136, height: 40 });
    expect(result.steps[1]!.description).toContain('nothing changes');
  });

  it('measure_component gives the same size as the creation and the fit', async () => {
    const measured = ok(
      await mcp.call<{ units: { width: number; height: number } }>('measure_component', {
        project: 'telas',
        specId: FIT_SPEC_ID,
        type: 'menu-item',
        values: { label: 'Settings' },
      }),
    );
    expect(measured.units).toEqual({ width: 107, height: 40 });
  });
});

describe('plan_changes: the direct preview of fit_marking', () => {
  it('validates, summarizes that the laid-out rectangle is already fitted and writes nothing', async () => {
    const plan = await planChanges(
      roots,
      loaded.location,
      [relabel(LONG_LABEL), fit()],
      () => Date.parse(NOW),
    );
    expect(plan.valid).toBe(true);
    const summary = (plan.summary as string[]).join('\n');
    expect(summary).toContain('Change the annotation');
    expect(summary).toContain('is already the size of its materialization');
    expect(summary).toContain('nothing changes');
    const again = await planChanges(roots, loaded.location, [fit(OBSERVED)], () =>
      Date.parse(NOW),
    );
    expect(again.valid).toBe(false);
  });

  it('through the stdio client: the same preview and the not-fittable error', async () => {
    const plan = ok(
      await mcp.call<{ valid: boolean; summary: string[] }>('plan_changes', {
        project: 'telas',
        operations: [relabel(LONG_LABEL), fit()],
      }),
    );
    expect(plan.valid).toBe(true);
    expect(plan.summary.join('\n')).toContain(
      'is already the size of its materialization',
    );
    const failed = await mcp.call<{ valid: boolean; errors: { code: string }[] }>(
      'plan_changes',
      { project: 'telas', operations: [fit(OBSERVED)] },
    );
    expect(failed.data.valid).toBe(false);
    expect(failed.data.errors[0]!.code).toBe('not-fittable');
  });
});

describe('fit_marking in a proposal (decision 18)', () => {
  const dir = () => join(base, 'telas');

  it('the review shows the value and the Position with the new height; accepting only one is possible', async () => {
    const proposed = await propose(mcp, 'telas', [relabel(LONG_LABEL), fit()], {
      title: 'New label on the button',
    });
    expect(proposed.valid).toBe(true);
    const proposal = readProposal(dir(), proposed.proposal.id);
    const value = proposal.changes.find((c) => c.entity === 'annotation')!;
    const rect = proposal.changes.find(
      (c) => c.entity === 'marking' && c.field === 'rect',
    )!;
    expect(value).toBeDefined();
    expect(rect).toMatchObject({
      kind: 'update',
      from: { x: 20, y: 20, width: 120, height: 40 },
    });
    expect((rect.to as { height: number }).height).toBeGreaterThanOrEqual(76);
    // The app review: the Position is the usual geometry change (no new type).
    expect(changeType(rect)).toBe('moved');
    expect(rect.field).toBe('rect');

    // Accept only the value: the label changes, the rectangle does not.
    reviewDecide(
      dir(),
      proposed.proposal.id,
      { level: 'change', id: value.id },
      'accepted',
    );
    reviewDecide(
      dir(),
      proposed.proposal.id,
      { level: 'change', id: rect.id },
      'rejected',
    );
    const applied = applyAcceptedOnDisk(dir(), proposed.proposal.id);
    const marking = applied.markings.find((m) => m.id === BUTTON)!;
    expect(marking.rect).toMatchObject({ width: 120, height: 40 });
    expect(applied.annotations.find((a) => a.id === BUTTON_A)!.values).toMatchObject({
      label: LONG_LABEL,
    });
  });

  it('accepting everything applies the value and the fit', async () => {
    const proposed = await propose(mcp, 'telas', [fit()], { title: 'Fit to the label' });
    const applied = acceptAllAndApply(dir(), proposed.proposal.id);
    expect(
      applied.markings.find((m) => m.id === BUTTON)!.rect.height,
    ).toBeGreaterThanOrEqual(76);
  });
});
