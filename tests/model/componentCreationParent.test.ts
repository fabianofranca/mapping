// A creation with a named parent (#4508, SC2): `addComponentMarking` skips the geometric creation parent.
// The reference is built with the exported functions in the order the path had before the change:
// createMarking -> addTypedAnnotation (no options) -> the named parent and slot -> settleFrom.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  loadSpecComponents,
  parseSpec,
  reorderMarking,
  setNewMarkingAnchor,
  settleFrom,
  slotReader,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject } from './fixtures';

interface Library {
  readonly specId: string;
  readonly spec: ReturnType<typeof specOf>;
  readonly catalog: ComponentCatalog;
  readonly project: () => Project;
}

function specOf(
  dir: string,
  name: string,
  tweak?: (raw: Record<string, unknown>) => void,
) {
  const raw = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<
    string,
    unknown
  >;
  tweak?.(raw);
  const parsed = parseSpec(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

function library(
  folder: string,
  specId: string,
  tweak?: (raw: Record<string, unknown>) => void,
): Library {
  const dir = `tests/fixtures/${folder}`;
  const spec = specOf(dir, `${specId}.spec.json`, tweak);
  const texts = new Map(
    readdirSync(join(dir, 'components')).map((name) => [
      `specs/${specId}/components/${name}`,
      readFileSync(join(dir, 'components', name), 'utf8'),
    ]),
  );
  const loaded = loadSpecComponents(
    spec,
    `specs/${specId}/${specId}.spec.json`,
    1,
    (path) => texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  const project = (): Project => {
    let n = 0;
    const p = applySpecialization(emptyProject(), spec, {
      newId: () => `LS${++n}`,
      packageSpecName: `${specId}.spec.json`,
    });
    return addContainer(p, {
      id: 'I1',
      file: 'images/screen.png',
      width: 1200,
      height: 4000,
    });
  };
  return { specId, spec, catalog: new Map([[specId, loaded]]), project };
}

const slots = library('slots', 'slots');
// A test-local library: the slots fixture with the pin type made decorative (formatVersion 25).
const decorativePins = library('slots', 'slots', (raw) => {
  raw.formatVersion = Math.max(Number(raw.formatVersion), 25);
  const layers = raw.layers as {
    annotationTypes: { id: string; decorative?: boolean }[];
  }[];
  for (const layer of layers)
    for (const type of layer.annotationTypes)
      if (type.id === 'pin') type.decorative = true;
});
const sizes = library('materialized-size', 'materialized-size');

function args(
  lib: Library,
  id: string,
  typeId: string,
  rect: Rect,
  extra: Partial<NewComponentArgs> = {},
): NewComponentArgs {
  return {
    markingId: id,
    annotationId: `A_${id}`,
    containerId: 'I1',
    parentId: null,
    specId: lib.specId,
    typeId,
    rect,
    ...extra,
  };
}

const add = (lib: Library, p: Project, a: NewComponentArgs): Project =>
  addComponentMarking(p, lib.catalog, a, approximateMeasurer);

/** The path as it was: the geometric parent first, then the named one over it, then one settle. */
function reference(
  lib: Library,
  p: Project,
  a: NewComponentArgs,
  decorative = false,
): Project {
  const layerId = addComponentMarking(
    p,
    lib.catalog,
    a,
    approximateMeasurer,
  ).annotations.find((x) => x.id === a.annotationId)!.layerId;
  let next = createMarking(p, {
    id: a.markingId,
    containerId: a.containerId,
    rect: a.rect!,
    ...(decorative ? { decorative: true } : {}),
  });
  if (decorative) next = reorderMarking(next, a.markingId, 0);
  next = addTypedAnnotation(next, {
    id: a.annotationId,
    markingId: a.markingId,
    layerId,
    type: { specId: a.specId, typeId: a.typeId },
  });
  const parentId = a.parentId!;
  const staged: Project = {
    ...next,
    markings: next.markings.map((m) => (m.id === a.markingId ? { ...m, parentId } : m)),
  };
  const slot =
    a.slot ?? slotReader(lib.catalog, approximateMeasurer)(staged, parentId, a.markingId);
  const stored: Project =
    slot === undefined
      ? staged
      : {
          ...staged,
          markings: staged.markings.map((m) =>
            m.id === a.markingId ? { ...m, slot } : m,
          ),
        };
  const settled = settleFrom(next, stored);
  return a.anchor ? setNewMarkingAnchor(settled, a.markingId, a.anchor) : settled;
}

const shape = (p: Project) =>
  p.markings.map((m) => ({
    id: m.id,
    parentId: m.parentId,
    slot: m.slot,
    rect: m.rect,
    decorative: m.decorative,
    anchor: m.anchor,
  }));

describe('addComponentMarking with a named parent: same result as the geometric pass', () => {
  it('a slot area that also holds an observation marking that would contain the label', () => {
    let p = slots.project();
    p = add(
      slots,
      p,
      args(slots, 'B', 'bar', { x: 100, y: 100, width: 360, height: 56 }),
    );
    // An observation marking that covers the whole bar: by geometry it would be the label's parent.
    p = createMarking(p, {
      id: 'OBS',
      containerId: 'I1',
      rect: { x: 90, y: 90, width: 400, height: 80 },
    });
    const a = args(
      slots,
      'L1',
      'pin',
      { x: 110, y: 110, width: 24, height: 24 },
      {
        parentId: 'B',
      },
    );
    expect(shape(add(slots, p, a))).toEqual(shape(reference(slots, p, a)));
  });

  it('50 labels into 5 boxes, compared after each one', () => {
    let p = sizes.project();
    for (let b = 0; b < 5; b++)
      p = add(
        sizes,
        p,
        args(sizes, `BX${b}`, 'box', { x: 20, y: 20 + b * 300, width: 600, height: 240 }),
      );
    let ref = p;
    for (let i = 0; i < 50; i++) {
      const parentId = `BX${i % 5}`;
      const rect = {
        x: 30 + (i % 10) * 4,
        y: 30 + (i % 5) * 300 + (i % 7) * 3,
        width: 40,
        height: 20,
      };
      const a = args(sizes, `LB${i}`, 'label', rect, { parentId });
      p = add(sizes, p, a);
      ref = reference(sizes, ref, a);
      expect(shape(p)).toEqual(shape(ref));
    }
  });

  it('the two-slot Bar, with the slot asked and without it', () => {
    const bar = add(
      slots,
      slots.project(),
      args(slots, 'B', 'bar', { x: 100, y: 100, width: 360, height: 56 }),
    );
    for (const slot of ['navigationIcon', 'actions', undefined]) {
      const a = args(
        slots,
        'P',
        'pin',
        { x: 110, y: 110, width: 24, height: 24 },
        {
          parentId: 'B',
          ...(slot === undefined ? {} : { slot }),
        },
      );
      expect(shape(add(slots, bar, a))).toEqual(shape(reference(slots, bar, a)));
    }
  });

  it('an asked slot the parent does not have fails with invalid-parent', () => {
    const bar = add(
      slots,
      slots.project(),
      args(slots, 'B', 'bar', { x: 100, y: 100, width: 360, height: 56 }),
    );
    const a = args(
      slots,
      'P',
      'pin',
      { x: 110, y: 110, width: 24, height: 24 },
      {
        parentId: 'B',
        slot: 'nope',
      },
    );
    expect(() => add(slots, bar, a)).toThrow(/invalid-parent|nope/);
  });

  it('a decorative type, born first among its siblings', () => {
    const lib = decorativePins;
    let p = add(
      lib,
      lib.project(),
      args(lib, 'B', 'bar', { x: 100, y: 100, width: 360, height: 56 }),
    );
    p = add(
      lib,
      p,
      args(
        lib,
        'P0',
        'pin',
        { x: 300, y: 110, width: 24, height: 24 },
        { parentId: 'B' },
      ),
    );
    const a = args(
      lib,
      'P1',
      'pin',
      { x: 110, y: 110, width: 24, height: 24 },
      { parentId: 'B' },
    );
    const got = add(lib, p, a);
    expect(got.markings.find((m) => m.id === 'P1')!.decorative).toBe(true);
    expect(shape(got)).toEqual(shape(reference(lib, p, a, true)));
  });

  it('an anchored creation keeps the anchor setNewMarkingAnchor applies', () => {
    let p = add(
      slots,
      slots.project(),
      args(slots, 'B', 'bar', { x: 100, y: 100, width: 360, height: 56 }),
    );
    p = createMarking(p, {
      id: 'OBS',
      containerId: 'I1',
      rect: { x: 600, y: 100, width: 100, height: 50 },
    });
    const a = args(
      slots,
      'P',
      'pin',
      { x: 110, y: 110, width: 24, height: 24 },
      { parentId: 'B', anchor: { to: 'OBS' } },
    );
    const got = add(slots, p, a);
    expect(got.markings.find((m) => m.id === 'P')!.anchor).toEqual({ to: 'OBS' });
    expect(shape(got)).toEqual(shape(reference(slots, p, a)));
  });
});
