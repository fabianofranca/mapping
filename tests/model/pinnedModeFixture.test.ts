import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  layoutAfterOperation,
  loadSpecComponents,
  parseSpec,
  setContainerDrawingMode,
  setFieldValue,
  setProjectDrawingMode,
  type ComponentCatalog,
  type Project,
  type Rect,
} from '../../src/model';
import { absoluteBoxes, walk, type SceneNode } from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';
import { emptyProject } from './fixtures';

// The `pinned-mode` fixture library (stage #3438, PM2; script R75 of PM3): the table of decision 18, drawn from
// the model (the drawing cache, as the app draws), with the probe positions R75 will read.

const DIR = 'tests/fixtures/pinned-mode';
const SPEC = 'pinned-mode.spec.json';
const SPEC_ID = 'pinned-mode';
const IDS = ['page-indicator', 'carousel', 'panel', 'label'] as const;
const PATHS = [SPEC, ...IDS.map((id) => `components/${id}.json`)];
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
const pack = (): LibraryFile[] => PATHS.map((path) => ({ path, text: read(path) }));

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** The probe layout of R75: a 440 × 320 container with the Carousel `C`, the Panel `P` and the Label `L` in `P`. */
const RECTS = {
  C: r(20, 10, 240, 120),
  P: r(20, 150, 320, 160),
  L: r(76, 186, 80, 24),
};

function setup(): { catalog: ComponentCatalog; base: Project } {
  const parsed = parseSpec(JSON.parse(read(SPEC)));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const loaded = loadSpecComponents(
    parsed.spec,
    `specs/${SPEC_ID}/${SPEC}`,
    1,
    (path) => {
      const id = IDS.find((i) => path === `specs/${SPEC_ID}/components/${i}.json`);
      return id === undefined ? undefined : read(`components/${id}.json`);
    },
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let n = 0;
  const applied = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: SPEC,
  });
  const base = addContainer(applied, {
    id: 'I1',
    file: 'images/screen.png',
    width: 440,
    height: 320,
  });
  return { catalog: new Map([[SPEC_ID, loaded]]), base };
}

const { catalog, base } = setup();

/** Adds a marking, then lays the project out as the store does after the operation. */
function add(
  p: Project,
  id: string,
  typeId: string,
  rect: Rect,
  parentId: string | null = null,
): Project {
  const after = addComponentMarking(
    p,
    catalog,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId,
      specId: SPEC_ID,
      typeId,
      rect,
    },
    approximateMeasurer,
  );
  return layoutAfterOperation(p, after, catalog, approximateMeasurer).project;
}

function build(): Project {
  let p = add(base, 'C', 'carousel', RECTS.C);
  p = add(p, 'P', 'panel', RECTS.P);
  return add(p, 'L', 'label', RECTS.L, 'P');
}

const markingRect = (p: Project, id: string): Rect => {
  const m = p.markings.find((x) => x.id === id);
  if (m === undefined) throw new Error(`no marking ${id}`);
  return m.rect;
};

const drawingOf = (p: Project, id: string): SceneNode => {
  const drawing = createDrawingCache()(p, catalog, approximateMeasurer, 0).get(id);
  if (drawing === undefined) throw new Error(`no drawing of ${id}`);
  return drawing.root;
};

const named = (root: SceneNode, name: string): SceneNode | undefined =>
  [...walk(root)].find((n) => n.name === name);
const colorOf = (n: SceneNode | undefined): string | undefined => {
  const fill = n?.fills[0];
  return fill?.type === 'solid' ? fill.color : undefined;
};
const fill = (p: Project, marking: string, name?: string): string | undefined => {
  const root = drawingOf(p, marking);
  return colorOf(name === undefined ? root : named(root, name));
};

describe('the pinned-mode fixture', () => {
  it('validates with zero errors and zero warnings, four types, at the current formatVersion', () => {
    const report = validateLibrary({ files: pack() });
    expect(report.errors.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.warnings.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(4);
    expect(JSON.parse(read(SPEC)).formatVersion).toBe(SPEC_FORMAT_VERSION);
  });

  it('declares the axes and the three tokens of decision 18', () => {
    const spec = JSON.parse(read(SPEC));
    expect(spec.tokens.axes).toEqual({
      theme: ['light', 'dark'],
      contrast: ['standard', 'high'],
    });
    expect(Object.keys(spec.tokens.values)).toEqual(['surface', 'on-surface', 'accent']);
  });
});

describe('the pinned-mode fixture: the table of decision 18', () => {
  it('light + standard, indicatorMode light', () => {
    const p = build();
    expect(fill(p, 'C')).toBe('#FFFFFF');
    expect(fill(p, 'C', 'indicator')).toBe('#FFFFFF');
    expect(['dot-a', 'dot-b', 'dot-c'].map((n) => fill(p, 'C', n))).toEqual([
      '#2563EB',
      '#111827',
      '#2563EB',
    ]);
    expect(fill(p, 'C', 'badge')).toBe('#1F2937');
    expect(fill(p, 'C', 'badge-dot')).toBe('#93C5FD');
  });

  it('indicatorMode dark: the indicator dark, dot-c keeps the accent offered where it was offered', () => {
    const p = setFieldValue(build(), 'A_C', 'indicatorMode', 'dark');
    expect(fill(p, 'C', 'indicator')).toBe('#1F2937');
    expect(['dot-a', 'dot-b', 'dot-c'].map((n) => fill(p, 'C', n))).toEqual([
      '#93C5FD',
      '#F9FAFB',
      '#2563EB',
    ]);
    expect(fill(p, 'C')).toBe('#FFFFFF');
  });

  it("the project's contrast high: nested axes under the pins", () => {
    const p = setFieldValue(
      setProjectDrawingMode(build(), { contrast: 'high' }),
      'A_C',
      'indicatorMode',
      'dark',
    );
    expect(fill(p, 'C', 'dot-a')).toBe('#DBEAFE');
    expect(fill(p, 'C', 'dot-c')).toBe('#1E3A8A');
    expect(fill(p, 'C', 'badge-dot')).toBe('#DBEAFE');
  });

  it('the container pinned to dark + standard, indicatorMode light', () => {
    const p = setContainerDrawingMode(build(), 'I1', {
      theme: 'dark',
      contrast: 'standard',
    });
    expect(fill(p, 'C')).toBe('#1F2937');
    expect(fill(p, 'C', 'indicator')).toBe('#FFFFFF');
    expect(fill(p, 'C', 'badge')).toBe('#1F2937');
  });

  it('the Panel and the Label in its slot (project in light)', () => {
    const p = build();
    expect(fill(p, 'P', 'dark-zone')).toBe('#1F2937');
    expect(fill(p, 'L')).toBe('#FFFFFF'); // the Label draws in its own space (P2)
    expect(fill(p, 'L', 'label-square')).toBe('#F9FAFB'); // the slot's provide, resolved in the pin
    expect(fill(p, 'P')).toBe('#FFFFFF');
  });
});

describe('the pinned-mode fixture: the probe positions of R75 (container pixels)', () => {
  const p = build();

  it('the markings sit where the layout puts them, the Label in the slot of the dark zone', () => {
    expect(markingRect(p, 'C')).toEqual(RECTS.C);
    expect(markingRect(p, 'P')).toEqual(RECTS.P);
    // the zone is at P + (40, 20) and the slot pads 16: the Label's origin is at (76, 186)
    expect(markingRect(p, 'L')).toMatchObject({ x: 76, y: 186 });
    expect(markingRect(p, 'L')).toEqual(RECTS.L);
  });

  /** The center of a named node of a marking's drawing, in container pixels. */
  const center = (marking: string, name: string): { x: number; y: number } => {
    const root = drawingOf(p, marking);
    const node = named(root, name);
    if (node === undefined) throw new Error(`no node ${name}`);
    const box = absoluteBoxes(root).get(node.id);
    if (box === undefined) throw new Error(`no box of ${name}`);
    // the drawing's root already sits at the marking's position
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  it('the dots, the badge and its square of the Carousel', () => {
    // the indicator is 56 wide, centered in 240: it starts at 20 + 92; it sits 8 above the bottom: 10 + 96
    expect(center('C', 'dot-a')).toEqual({ x: 20 + 92 + 4 + 4, y: 10 + 96 + 4 + 4 });
    expect(center('C', 'dot-b')).toEqual({ x: 20 + 92 + 4 + 8 + 8 + 4, y: 10 + 96 + 8 });
    expect(center('C', 'dot-c')).toEqual({
      x: 20 + 92 + 4 + 16 + 16 + 4,
      y: 10 + 96 + 8,
    });
    expect(center('C', 'badge-dot')).toEqual({ x: 20 + 8 + 20, y: 10 + 8 + 8 });
  });

  it('the Panel zone and the Label square', () => {
    expect(center('P', 'dark-zone')).toEqual({ x: 20 + 40 + 120, y: 150 + 20 + 60 });
    expect(center('L', 'label-square')).toEqual({ x: 76 + 6 + 6, y: 186 + 12 });
  });
});
