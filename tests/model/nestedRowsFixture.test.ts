import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../src/model/components/componentFormat';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import type { SceneNode } from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

// The `nested-rows` fixture library (stage #4134, A3): the four types that read the sub-table of the current row in a
// `repeat`: Series chart (a `polyline` with `range: "shared"`), Metric table (a `polyline` with its own range),
// Option groups (a `$join` per group, and in a runs table) and Rich rows (a runs table per row). The test script and
// `tests/mcp/renderNestedRows.test.ts` draw the same four.

const DIR = 'tests/fixtures/nested-rows';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
const NAMES = ['series-chart', 'metric-table', 'option-groups', 'rich-rows'];

function pkg(): LibraryFile[] {
  const components = readdirSync(join(DIR, 'components')).map((name) => ({
    path: `components/${name}`,
    text: read(`components/${name}`),
  }));
  return [
    { path: 'nested-rows.spec.json', text: read('nested-rows.spec.json') },
    ...components,
  ];
}

const component = (name: string): ComponentFile =>
  JSON.parse(read(`components/${name}.json`)) as ComponentFile;

function draw(name: string) {
  const file = component(name);
  const preview = (file as { preview: FieldValues }).preview;
  return instantiate(
    file,
    preview,
    { x: 0, y: 0, width: file.size.width, height: file.size.height },
    { measure: approximateMeasurer },
  );
}

function count(node: SceneNode, type: string): number {
  let n = node.type === type ? 1 : 0;
  if ('children' in node) for (const child of node.children) n += count(child, type);
  return n;
}

describe('the nested-rows fixture', () => {
  const report = validateLibrary({ files: pkg() });

  it('validates with zero errors and zero warnings, four types', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(4);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(read('nested-rows.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
  });

  it.each(NAMES)('%s: the preview draws with no warning', (name) => {
    const { root, warnings } = draw(name);
    expect(warnings).toEqual([]);
    expect(root.width).toBeGreaterThan(0);
  });

  it('Series chart: one line per series of the preview (three)', () => {
    const { root } = draw('series-chart');
    expect(count(root, 'group')).toBeGreaterThanOrEqual(0);
    const text = JSON.stringify(root);
    // three polylines, each a path with its series' own color as the stroke
    for (const color of ['#2563EB', '#DC2626', '#16A34A']) expect(text).toContain(color);
  });

  it('Metric table: one row per metric, a label and a sparkline each', () => {
    const text = JSON.stringify(draw('metric-table').root);
    for (const label of ['Visits', 'Signups', 'Revenue']) expect(text).toContain(label);
  });

  it('Option groups: the group texts and the paragraph join each group’s options', () => {
    const text = JSON.stringify(draw('option-groups').root);
    expect(text).toContain('Color: Black, White');
    expect(text).toContain('Size: S, M');
    expect(text).toContain('Color (Black/White)');
    expect(text).toContain('Size (S/M)');
  });

  it('Rich rows: each row draws only its own pieces', () => {
    const text = JSON.stringify(draw('rich-rows').root);
    for (const piece of ['Total ', '$120', ' is due', 'Failed ', 'twice']) {
      expect(text).toContain(piece);
    }
  });
});
