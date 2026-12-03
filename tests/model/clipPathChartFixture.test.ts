import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../src/model/components/componentFormat';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import type {
  FrameNode,
  GroupNode,
  PathNode,
  SceneNode,
} from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

// The `clip-path-chart` fixture library (stage #3436, CL2 and CL4): the Ticket, the Cutout and the Tile show a frame's
// `clipPath` (an evenodd hole, a mirrored speech bubble and a slot that crosses the path's edge); the Line chart and the
// Sparkline show the `polyline` node (two linear series, and a smooth pinned one with a gap); the Join chart draws the
// same line with a `$join` (CL5). The numbers pinned here are
// the probe points `tests/mcp/sceneRasterClipPath.test.ts` and the parity spec read.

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

/** The rows the component declares as its `preview` (what the parity spec draws). */
const preview = (name: string): FieldValues =>
  (component(name) as { preview: FieldValues }).preview;

/** The `path` children (`area`, `line`) of each polyline group of a chart component, by group name. */
function polylines(name: string): Record<string, Record<string, string>> {
  const root = scene(name, preview(name));
  return Object.fromEntries(
    (root.children as GroupNode[]).map((group) => [
      group.name,
      Object.fromEntries(
        (group.children as PathNode[]).map((path) => [path.name, path.d]),
      ),
    ]),
  );
}

describe('the clip-path-chart fixture', () => {
  const report = validateLibrary({ files: pkg() });

  it('validates with zero errors and zero warnings, six types', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(6);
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

  it('Line chart: 320 × 160, a Points table with day, revenue and cost, two linear series on the range of their data', () => {
    const file = component('line-chart');
    expect(file.size).toEqual({ width: 320, height: 160 });
    const spec = JSON.parse(read('clip-path-chart.spec.json')) as {
      layers: {
        annotationTypes: {
          id: string;
          fields: { key: string; columns?: { key: string }[] }[];
        }[];
      }[];
    };
    const type = spec.layers
      .flatMap((l) => l.annotationTypes)
      .find((t) => t.id === 'line-chart');
    expect(type?.fields[0]?.key).toBe('points');
    expect(type?.fields[0]?.columns?.map((c) => c.key)).toEqual([
      'day',
      'revenue',
      'cost',
    ]);
    const root = scene('line-chart', preview('line-chart'));
    const [revenue, cost] = root.children as GroupNode[];
    expect([revenue?.name, cost?.name]).toEqual(['revenue', 'cost']);
    const [area, line] = revenue?.children as PathNode[];
    expect(area?.fills).toEqual([{ type: 'solid', color: '#2563EB40' }]);
    expect(line?.stroke).toMatchObject({
      paints: [{ type: 'solid', color: '#2563EB' }],
      width: 2,
    });
    // The cost has no fill: only its line.
    expect((cost?.children as PathNode[]).map((p) => p.name)).toEqual(['line']);
    expect((cost?.children[0] as PathNode).stroke).toMatchObject({
      paints: [{ type: 'solid', color: '#DC2626' }],
      width: 2,
    });
  });

  it('Line chart: pins the points the probes of the parity spec were chosen on', () => {
    // Revenue (20, 45, 30, 80, 65, 95) and cost (15, 25, 35, 30, 50, 45) on days 1 to 6, each on its own range, in the
    // 320 × 160 box. Probes: the revenue vertex (192, 32), the cost vertex (128, 68.57), the area under the revenue
    // line at (100, 155) and the empty corner (40, 20); editing a number means moving the probes in
    // `tests/e2e/clipPathChartParity.spec.ts`.
    const { revenue, cost } = polylines('line-chart');
    expect(revenue?.line).toBe(
      'M0 160 L64 106.6667 L128 138.6667 L192 32 L256 64 L320 0',
    );
    expect(revenue?.area).toBe(`${revenue?.line} L320 160 L0 160 Z`);
    expect(cost?.line).toBe(
      'M0 160 L64 114.2857 L128 68.5714 L192 91.4286 L256 0 L320 22.8571',
    );
    expect(cost?.area).toBeUndefined();
  });

  it('Sparkline: 120 × 32, smooth on a pinned 0 to 100 range, a gap at the fifth row', () => {
    const file = component('sparkline');
    expect(file.size).toEqual({ width: 120, height: 32 });
    const node = (file.template as unknown as { children: Record<string, unknown>[] })
      .children[0];
    expect(node).toMatchObject({ type: 'polyline', curve: 'smooth', yMin: 0, yMax: 100 });
    const rows = preview('sparkline').series as { value: number | null }[];
    expect(rows).toHaveLength(8);
    expect(rows.filter((r) => r.value === null)).toHaveLength(1);
    expect(rows[4]?.value).toBeNull();
  });

  it('Sparkline: pins the two smooth runs the probes of the parity spec were chosen on', () => {
    // Rows 0 to 3 and 5 to 7 (x is the row index, 0 to 7 across 120): the first run peaks at (34.2857, 4.8) (value 85
    // on the 0 to 100 range), then it ends at (51.4286, 14.4) and the second starts at (85.7143, 22.4); the gap between
    // them is empty. The peak is flat (no overshoot above it).
    const { trend } = polylines('sparkline');
    expect(trend?.line).toBe(
      'M0 28.8 C5.7143 26 11.4286 23.2 17.1429 19.2 C22.8571 15.2 28.5714 4.8 34.2857 4.8 C40 4.8 45.7143 9.6 51.4286 14.4 ' +
        'M85.7143 22.4 C91.4286 16 97.1429 9.6 102.8571 9.6 C108.5714 9.6 114.2857 17.6 120 25.6',
    );
    expect(trend?.area).toContain('L51.4286 32 L0 32 Z M85.7143 22.4');
    expect(trend?.area?.endsWith('L120 32 L85.7143 32 Z')).toBe(true);
  });

  it('Join chart: 320 × 160, the Points table of the Line chart and the Max day and Max value fields', () => {
    const file = component('join-chart');
    expect(file.size).toEqual({ width: 320, height: 160 });
    const spec = JSON.parse(read('clip-path-chart.spec.json')) as {
      layers: {
        annotationTypes: {
          id: string;
          fields: { key: string; label?: string; type: string; columns?: unknown }[];
        }[];
      }[];
    };
    const types = spec.layers.flatMap((l) => l.annotationTypes);
    const join = types.find((t) => t.id === 'join-chart');
    const line = types.find((t) => t.id === 'line-chart');
    expect(join?.fields[0]).toEqual(line?.fields[0]);
    expect(join?.fields.slice(1).map((f) => [f.key, f.label, f.type])).toEqual([
      ['maxDay', 'Max day', 'number'],
      ['maxValue', 'Max value', 'number'],
    ]);
    const [revenue] = scene('join-chart', preview('join-chart')).children as PathNode[];
    expect(revenue?.name).toBe('revenue');
    expect(revenue?.stroke).toMatchObject({
      paints: [{ type: 'solid', color: '#7C3AED' }],
      width: 2,
    });
  });

  it('Join chart: with the bounds equal to the data, its line covers the same pixels as the Line chart revenue line', () => {
    // The `$join` scales by hand (`x` = day / Max day, `y` = 1 - revenue / Max value, both from 0), so the polyline gets
    // the same bounds pinned: x from 0 to Max day and y from 0 to Max value.
    const values = { ...preview('join-chart'), maxDay: 6, maxValue: 95 };
    const [joined] = scene('join-chart', values).children as PathNode[];
    const lineFile = component('line-chart') as unknown as {
      template: { children: Record<string, unknown>[] };
    };
    Object.assign(lineFile.template.children[0] as Record<string, unknown>, {
      xMin: 0,
      xMax: 6,
      yMin: 0,
      yMax: 95,
    });
    const { root } = instantiate(
      lineFile as unknown as ComponentFile,
      preview('line-chart'),
      { x: 0, y: 0, width: 320, height: 160 },
      { measure: approximateMeasurer },
    );
    const group = (root.children as GroupNode[])[0] as GroupNode;
    const drawn = (group.children as PathNode[]).find((n) => n.name === 'line');
    // Both paths are in the 320 × 160 box with no scale (the `viewBox` of the `$join` path is the box).
    expect(joined?.transform).toEqual([1, 0, 0, 1, 0, 0]);
    const numbers = (d: string | undefined): number[] =>
      (d ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const got = numbers(joined?.d);
    const want = numbers(drawn?.d);
    expect(got).toHaveLength(12);
    expect(got).toHaveLength(want.length);
    got.forEach((n, i) => expect(n).toBeCloseTo(want[i] as number, 3));
    expect(joined?.d.startsWith('M')).toBe(true);
    expect(joined?.d.match(/L/g)).toHaveLength(5);
  });
});
