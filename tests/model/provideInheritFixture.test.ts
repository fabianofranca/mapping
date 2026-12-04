import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSpecComponents } from '../../src/model/componentCatalog';
import {
  approximateMeasurer,
  instantiate,
  type InstantiateOptions,
} from '../../src/model/components/instantiate';
import { walk, type SceneNode } from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { parseSpecText } from '../../src/model/spec';

const DIR = 'tests/fixtures/provide-inherit';
const SPEC = 'provide-inherit.spec.json';
const PATHS = [
  SPEC,
  'components/surface.json',
  'components/list-item.json',
  'components/radio.json',
  'components/toggle.json',
  'components/glyph.json',
];
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
const pack = (): LibraryFile[] => PATHS.map((path) => ({ path, text: read(path) }));

const components = (() => {
  const parsed = parseSpecText(read(SPEC));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const loaded = loadSpecComponents(parsed.spec, SPEC, 1, (path) =>
    PATHS.includes(path) ? read(path) : undefined,
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return loaded.byType;
})();

/** Draws a type at its own size, with the options of an ancestor marking when given. */
function draw(
  type: string,
  values: Record<string, unknown> = {},
  options: Partial<InstantiateOptions> = {},
): SceneNode {
  const c = components.get(type);
  if (c === undefined) throw new Error(`no component ${type}`);
  return instantiate(
    c,
    values as never,
    { x: 0, y: 0, width: c.size.width, height: c.size.height },
    { measure: approximateMeasurer, ...options },
  ).root;
}

const named = (root: SceneNode, name: string): SceneNode[] =>
  [...walk(root)].filter((n) => n.name === name);
const colorOf = (n: SceneNode | undefined): string | undefined => {
  const fill = n?.fills[0];
  return fill?.type === 'solid' ? fill.color : undefined;
};
const fill = (root: SceneNode, name: string, i = 0): string | undefined =>
  colorOf(named(root, name)[i]);
/** The `disc` of each Radio of the List item, in order: `radio-a`, `radio-b` and the Toggle's knob. */
const discs = (root: SceneNode): (string | undefined)[] =>
  named(root, 'disc').map((n) => colorOf(n));
/** The Toggle's box: the first node named `toggle` (the `component` node, as wide as its inner drawing). */
const toggleBox = (root: SceneNode): SceneNode => named(root, 'toggle')[0] as SceneNode;
const titleStart = (root: SceneNode): number => {
  const title = named(root, 'title')[0] as SceneNode;
  return title.transform[4];
};

describe('provide-inherit test library', () => {
  it('validates with zero errors and zero warnings', () => {
    const report = validateLibrary({ files: pack() });
    expect(report.errors.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.warnings.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('the List item in enabled: blue radios and knob, a green Toggle, a dark Glyph', () => {
    const root = draw('list-item', { state: 'enabled' });
    expect(discs(root)).toEqual(['#2563EB', '#2563EB', '#2563EB']);
    expect(fill(root, 'toggle')).toBe('#16A34A');
  });

  it('in disabled: radio-a, the Toggle and the knob are gray, and radio-b stays blue', () => {
    const root = draw('list-item', { state: 'disabled' });
    expect(discs(root)).toEqual(['#9CA3AF', '#2563EB', '#9CA3AF']);
    expect(fill(root, 'toggle')).toBe('#9CA3AF');
  });

  it('in skeleton: light gray shapes, radio-b blue, a 24 wide Toggle and the title 16 px earlier', () => {
    const enabled = draw('list-item', { state: 'enabled' });
    const skeleton = draw('list-item', { state: 'skeleton' });
    expect(discs(skeleton)).toEqual(['#E5E7EB', '#2563EB', '#E5E7EB']);
    expect(fill(skeleton, 'toggle')).toBe('#E5E7EB');
    expect(titleStart(enabled) - titleStart(skeleton)).toBe(16);
    expect(skeleton.width).toBe(enabled.width);
    expect(skeleton.height).toBe(enabled.height);
  });

  it('the Glyph is red inside the Surface and #111827 outside it', () => {
    const inside = draw(
      'list-item',
      {},
      { provided: { 'content-color': '#DC2626', state: 'disabled' } },
    );
    expect(fill(inside, 'shape')).toBe('#DC2626');
    expect(fill(draw('list-item'), 'shape')).toBe('#111827');
  });

  it("the Surface's `state` never reaches an inherit: the List item draws its own field", () => {
    const provided = { 'content-color': '#DC2626', state: 'disabled' };
    expect(discs(draw('list-item', { state: 'enabled' }, { provided }))).toEqual([
      '#2563EB',
      '#2563EB',
      '#2563EB',
    ]);
  });

  it('a loose Radio in the Surface stays #2563EB', () => {
    const provided = { 'content-color': '#DC2626', state: 'disabled' };
    expect(fill(draw('radio', {}, { provided }), 'disc')).toBe('#2563EB');
  });

  it('the Toggle alone is 40 wide in enabled and 24 in skeleton', () => {
    expect(toggleBox(draw('list-item', { state: 'enabled' })).width).toBe(40);
    expect(toggleBox(draw('list-item', { state: 'skeleton' })).width).toBe(24);
  });
});

// R67.11 to R67.13 (decision 12 of #2405): the three edited copies of the package that the script makes.
describe('provide-inherit edited copies (R67.11 to R67.13)', () => {
  type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  /** The package with `edit` applied to the JSON of the given component files (the script's `node -e`). */
  function copy(edits: Record<string, (json: Json) => void>): Map<string, string> {
    const texts = new Map(PATHS.map((path) => [path, read(path)]));
    for (const [path, edit] of Object.entries(edits)) {
      const json = JSON.parse(texts.get(path) as string) as Json;
      edit(json);
      texts.set(path, JSON.stringify(json, null, 2));
    }
    return texts;
  }
  const validate = (texts: Map<string, string>) =>
    validateLibrary({
      files: PATHS.map((path) => ({ path, text: texts.get(path) as string })),
    });
  const drawFrom = (texts: Map<string, string>, type: string): SceneNode => {
    const parsed = parseSpecText(texts.get(SPEC) as string);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const loaded = loadSpecComponents(parsed.spec, SPEC, 1, (path) => texts.get(path));
    const c = loaded.byType.get(type);
    if (c === undefined) throw new Error(`no component ${type}`);
    return instantiate(
      c,
      { state: 'enabled' } as never,
      { x: 0, y: 0, width: c.size.width, height: c.size.height },
      { measure: approximateMeasurer },
    ).root;
  };

  it('pi-sate: an inherit name no provide offers is the one warning', () => {
    const report = validate(
      copy({
        'components/radio.json': (json) => {
          json.inherit = { state: 'sate' };
        },
      }),
    );
    expect(report.errors).toEqual([]);
    expect(report.warnings.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([
      'components/radio.json inherit.state: no frame or component node of the library offers "sate"',
    ]);
  });

  it('pi-enum: an offered value outside the enum warns and radio-b draws the default', () => {
    const texts = copy({
      'components/list-item.json': (json) => {
        json.template.children[2].provide = { state: 'pressed' };
      },
      'components/radio.json': (json) => {
        json.template.children[0].fill.default = '#000000';
      },
    });
    const report = validate(texts);
    expect(report.errors).toEqual([]);
    expect(report.warnings.map((i) => i.message).join('\n')).toContain(
      'inherited value does not fit',
    );
    const root = drawFrom(texts, 'list-item');
    expect(discs(root)[1]).toBe('#2563EB');
  });

  it('pi-color: a text offered under a color name is no warning and the Glyph keeps its default', () => {
    const texts = copy({
      'components/list-item.json': (json) => {
        json.template.provide['content-color'] = 'enabled';
      },
    });
    const report = validate(texts);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(fill(drawFrom(texts, 'list-item'), 'shape')).toBe('#111827');
  });
});
