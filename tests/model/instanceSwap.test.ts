// Instance swap (stage #3132, IS1): a `component` node whose `id` is an expression draws the type
// the outer annotation's `enum` field chooses. The fixture `tests/fixtures/instance-swap/` is the
// package that script R60 copies: it validates with no issue and draws `none`, `icon`, `avatar`
// and `badge` (decisions 1, 2, 4, 5 and 11).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import {
  attachResolvedComponents,
  resolvedFields,
} from '../../src/model/components/nesting';
import { parseComponent } from '../../src/model/components/parseComponent';
import { walk, type SceneNode } from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

const DIR = 'tests/fixtures/instance-swap';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function pkg(): LibraryFile[] {
  const components = readdirSync(join(DIR, 'components')).map((name) => ({
    path: `components/${name}`,
    text: read(`components/${name}`),
  }));
  return [
    { path: 'instance-swap.spec.json', text: read('instance-swap.spec.json') },
    ...components,
  ];
}

/** The List item with its candidates attached, the way the loaders do it. */
function listItem(): ComponentFile {
  const spec = JSON.parse(read('instance-swap.spec.json')) as {
    layers: { annotationTypes: { id: string; fields: never[] }[] }[];
  };
  const types = new Map(spec.layers[0]!.annotationTypes.map((type) => [type.id, type]));
  const files = new Map<string, ComponentFile>();
  for (const id of types.keys()) {
    const parsed = parseComponent(JSON.parse(read(`components/${id}.json`)));
    if (!parsed.ok) throw new Error(`${id}: ${JSON.stringify(parsed.errors)}`);
    files.set(id, parsed.component);
  }
  const resolved = attachResolvedComponents(files, (id) => {
    const type = types.get(id);
    return type === undefined ? undefined : resolvedFields(type.fields);
  });
  return resolved.get('list-item')!;
}

const box = { x: 0, y: 0, width: 240, height: 48 };
/** Every field of the List item is given, as the app does (an empty one is `null`). */
const draw = (values: Record<string, string>) =>
  instantiate(
    listItem(),
    { title: null, leading: null, initial: null, badgeLabel: null, ...values },
    box,
    { measure: approximateMeasurer, idPrefix: 'o' },
  );

const fills = (root: SceneNode): string[] =>
  [...walk(root)].flatMap((node) => {
    const fill = node.fills[0];
    return fill?.type === 'solid' ? [fill.color.toLowerCase()] : [];
  });
const titleX = (root: SceneNode): number => {
  const title = [...walk(root)].find(
    (node) => node.type === 'text' && node.name === 'title',
  );
  return title!.transform[4]!;
};

describe('the instance-swap fixture', () => {
  const report = validateLibrary({ files: pkg() });

  it('validates with no error and no warning, four types', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(4);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(read('instance-swap.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
  });

  it('icon draws the blue 24 px dot and the title after it', () => {
    const drawn = draw({ title: 'T', leading: 'icon' });
    expect(drawn.warnings).toEqual([]);
    expect(fills(drawn.root)).toContain('#2563eb');
    expect(titleX(drawn.root)).toBe(48);
  });

  it('avatar draws the green disc with the initial and the title 8 px further right', () => {
    const drawn = draw({ title: 'T', leading: 'avatar', initial: 'F' });
    expect(drawn.warnings).toEqual([]);
    expect(fills(drawn.root)).toContain('#16a34a');
    expect(fills(drawn.root)).not.toContain('#2563eb');
    expect([...walk(drawn.root)].some((n) => n.type === 'text' && n.text === 'F')).toBe(
      true,
    );
    expect(titleX(drawn.root)).toBe(56);
  });

  it('badge draws the red pill with the label', () => {
    const drawn = draw({ title: 'T', leading: 'badge', badgeLabel: 'Hot' });
    expect(drawn.warnings).toEqual([]);
    expect(fills(drawn.root)).toContain('#dc2626');
    expect([...walk(drawn.root)].some((n) => n.type === 'text' && n.text === 'Hot')).toBe(
      true,
    );
  });

  it('none draws nothing, takes no space and gives no warning', () => {
    const drawn = draw({ title: 'T', leading: 'none' });
    expect(drawn.warnings).toEqual([]);
    const colors = fills(drawn.root);
    expect(colors).not.toContain('#2563eb');
    expect(colors).not.toContain('#16a34a');
    expect(colors).not.toContain('#dc2626');
    expect(titleX(drawn.root)).toBe(12);
  });
});
