import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../src/model/components/componentFormat';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import type { FrameNode, SceneNode } from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

// The `clip-path-chart` fixture library (stage #3436, CL2): the Ticket, the Cutout and the Tile show a frame's
// `clipPath` (an evenodd hole, a mirrored speech bubble and a slot that crosses the path's edge). The numbers
// pinned here are the probe points `tests/mcp/sceneRasterClipPath.test.ts` and the parity spec read.

const DIR = 'tests/fixtures/clip-path-chart';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function pkg(): LibraryFile[] {
  const components = readdirSync(join(DIR, 'components')).map((name) => ({
    path: `components/${name}`,
    text: read(`components/${name}`),
  }));
  return [
    { path: 'clip-path-chart.spec.json', text: read('clip-path-chart.spec.json') },
    ...components,
  ];
}

const component = (name: string): ComponentFile =>
  JSON.parse(read(`components/${name}.json`)) as ComponentFile;

function walk(node: SceneNode, visit: (n: SceneNode) => void): void {
  visit(node);
  if ('children' in node) for (const child of node.children) walk(child, visit);
}

function scene(name: string, values: FieldValues = {}): FrameNode {
  const file = component(name);
  const { root, warnings } = instantiate(
    file,
    values,
    { x: 0, y: 0, width: file.size.width, height: file.size.height },
    { measure: approximateMeasurer },
  );
  expect(warnings).toEqual([]);
  return root;
}

describe('the clip-path-chart fixture', () => {
  const report = validateLibrary({ files: pkg() });

  it('validates with zero errors and zero warnings, three types', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(3);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(read('clip-path-chart.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
  });

  it('Ticket: 160 × 96, a gray root with an evenodd path and a full-size blue child', () => {
    const root = scene('ticket');
    expect([root.width, root.height]).toEqual([160, 96]);
    expect(root.fills).toEqual([{ type: 'solid', color: '#D1D5DB' }]);
    expect(root.clipPath?.fillRule).toBe('evenodd');
    expect(root.clipPath?.transform).toEqual([1, 0, 0, 1, 0, 0]);
    const [blue] = root.children;
    expect(blue).toMatchObject({ width: 160, height: 96 });
    expect(blue?.fills).toEqual([{ type: 'solid', color: '#2563EB' }]);
  });

  it('Ticket: pins the path literal that the probe points of the raster and parity tests were chosen on', () => {
    // The probes read (30, 48) and (130, 20) inside the path, (80, 48) and (70, 48) in the hole (a circle of radius 20
    // at (80, 48)) and the four corners outside (the chamfer cuts x + y < 16 at the top left): editing the literal
    // means moving the probes in `tests/mcp/sceneRasterClipPath.test.ts` and `tests/e2e/clipPathChartParity.spec.ts`.
    const d = scene('ticket').clipPath?.d ?? '';
    expect(d).toBe(
      'M16 0H144L160 16V80L144 96H16L0 80V16ZM60 48a20 20 0 1 0 40 0a20 20 0 1 0 -40 0Z',
    );
  });

  it('Cutout: the bubble is a 96 × 96 rtl frame at (52, 12) with a mirrored path', () => {
    const root = scene('cutout');
    const [bubble] = root.children as FrameNode[];
    expect(bubble).toMatchObject({ width: 96, height: 96 });
    expect(bubble?.transform.slice(4)).toEqual([52, 12]);
    expect(bubble?.clipPath?.fillRule).toBe('nonzero');
    // Mirrored in rtl: [-sx, 0, 0, sy, w, 0] with a 96 × 96 viewBox on a 96 × 96 box.
    expect(bubble?.clipPath?.transform).toEqual([-1, 0, 0, 1, 96, 0]);
    const green = bubble?.children[0];
    expect(green?.fills).toEqual([{ type: 'solid', color: '#16A34A' }]);
  });

  it('Cutout: the slot is 40 × 40 at the bubble top right, so it crosses the path edge', () => {
    const root = scene('cutout');
    let slot: SceneNode | undefined;
    walk(root, (n) => {
      if (n.type === 'unknown' && n.slotId === 'content') slot = n;
    });
    expect(slot).toMatchObject({ width: 40, height: 40 });
    // In the bubble's space: x from 56 to 96, y from 0 to 40 (component units 108 to 148 and 12 to 52, since the
    // bubble sits at (52, 12)), where the circle's edge (center (48, 44), radius 40) crosses the box.
    expect(slot?.transform.slice(4)).toEqual([56, 0]);
  });

  it('Tile: 40 × 40, the Color field is the fill and #DB2777 the default', () => {
    expect(scene('tile', { color: '#DB2777' }).fills).toEqual([
      { type: 'solid', color: '#DB2777' },
    ]);
    expect(scene('tile', { color: '#112233' }).fills).toEqual([
      { type: 'solid', color: '#112233' },
    ]);
    expect(component('tile').size).toEqual({ width: 40, height: 40 });
  });
});
