import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addLayer,
  addBackgroundContainer,
  applySpecialization,
  createIconPack,
  createMarking,
  iconPackFiles,
  parseSpecText,
  serialize,
  setFieldValue,
  type Project,
} from '../../src/model';
import { LocalFileChecker } from '../../mcp/codeFiles';
import { decodeImage } from '../../mcp/image/codecs';
import type { Raster } from '../../mcp/image/raster';
import type { Operation } from '../../mcp/operations';
import { openPreview, previewContainer, previewMarking } from '../../mcp/renderPreview';
import { Refs } from '../../mcp/items';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { annotationDetail, markingView, projectDetail } from '../../mcp/views';
import { addChip, addStyle, specText } from '../model/styleFixtures';
import { emptyProject } from '../model/fixtures';

// TS6 (#4147, decision 27): `get_annotation`, each annotation of `get_marking` and `get_project` carry the type
// styles: `style`, `resolved`, `overrides`, and the project's `styles` and `iconPacks`.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const square = { paths: [{ d: 'M0 0h24v24H0z', fill: true }] };
const iconFile = (names: string[]) => ({
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: Object.fromEntries(names.map((n) => [n, square])),
});

let base: string;
let roots: Roots;

async function open(
  name: string,
  build: (p: Project) => Project,
): Promise<LoadedProject> {
  const dir = join(base, name);
  mkdirSync(join(dir, 'icons'), { recursive: true });
  mkdirSync(join(dir, 'specs', 'styles'), { recursive: true });
  const text = specText();
  writeFileSync(join(dir, 'specs', 'styles', 'styles.spec.json'), text);
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => 'LSTYLE',
    packageSpecName: 'styles.spec.json',
  });
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 100, height: 50 },
  });
  p = build(p);
  for (const [file, content] of iconPackFiles(p)) writeFileSync(join(dir, file), content);
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  return loadProject(roots, await findProject(roots, name));
}

const ctxOf = (loaded: LoadedProject) => ({
  refs: new Refs(loaded),
  files: new LocalFileChecker(base),
});

async function annotation(loaded: LoadedProject, id: string): Promise<Doc> {
  const a = loaded.project.annotations.find((x) => x.id === id)!;
  return (await annotationDetail(ctxOf(loaded), a)) as Doc;
}

/** A free layer with one free annotation F1 on M1, beside the typed annotations. */
const withFree = (p: Project): Project =>
  addAnnotation(addLayer(p, { id: 'LFREE', name: 'Free', color: '#336699' }), {
    id: 'F1',
    markingId: 'M1',
    layerId: 'LFREE',
  });

/** S1 sets tint and size; A1 uses it with its own tint (an override); A2 uses it plain; A3 has no style. */
const fixture = (p: Project): Project => {
  let q = addStyle(p, 'S1', { tint: '#00AA00', size: 's' }, 'Primary');
  q = addChip(q, 'A1', { style: 'S1' });
  q = setFieldValue(q, 'A1', 'tint', '#0000AA');
  q = addChip(q, 'A2', { style: 'S1' });
  q = addChip(q, 'A3');
  return withFree(q);
};

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'mapping-style-reads-'));
  roots = new Roots([base]);
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('get_annotation: type styles', () => {
  it('a styled annotation: style, resolved from the style or the marking, overrides', async () => {
    const loaded = await open('annotation-styled', fixture);
    const a1 = await annotation(loaded, 'A1');
    expect(a1.style).toEqual({ id: 'S1', name: 'Primary' });
    expect(a1.overrides).toEqual(['tint']);
    // the override wins and says so; the linked field the annotation stores empty follows the style.
    expect(a1.resolved.tint).toEqual({ value: '#0000AA', from: 'marking' });
    expect(a1.resolved.size).toEqual({ value: 's', from: 'style' });

    const a2 = await annotation(loaded, 'A2');
    expect(a2.style).toEqual({ id: 'S1', name: 'Primary' });
    expect(a2.overrides).toEqual([]);
    expect(a2.resolved.tint).toEqual({ value: '#00AA00', from: 'style' });
    expect(a2.resolved.size).toEqual({ value: 's', from: 'style' });
    // every field of the type is there, in its order.
    expect(Object.keys(a2.resolved)).toEqual(
      expect.arrayContaining(['tint', 'glyph', 'size', 'weight', 'label']),
    );
  });

  it('an unstyled typed annotation: style null, no overrides, everything from the marking', async () => {
    const a3 = await annotation(await open('annotation-plain', fixture), 'A3');
    expect(a3.style).toBeNull();
    expect(a3.overrides).toEqual([]);
    expect(Object.values(a3.resolved as Record<string, Doc>).length).toBeGreaterThan(0);
    for (const entry of Object.values(a3.resolved as Record<string, Doc>)) {
      expect(entry.from).toBe('marking');
    }
  });

  it('a free-form annotation: style null, no resolved', async () => {
    const f1 = await annotation(await open('annotation-free', fixture), 'F1');
    expect(f1.kind).toBe('free');
    expect(f1.style).toBeNull();
    expect(f1.overrides).toEqual([]);
    expect('resolved' in f1).toBe(false);
  });
});

describe('get_marking: type styles per annotation', () => {
  it('each annotation carries style, resolved and overrides', async () => {
    const loaded = await open('marking', fixture);
    const marking = loaded.project.markings.find((m) => m.id === 'M1')!;
    const view = (await markingView(ctxOf(loaded), marking)) as Doc;
    const all = (view.layers as Doc[]).flatMap((l) => l.annotations as Doc[]);
    expect(all).toHaveLength(4);
    const styled = all.filter((a) => a.style !== null);
    expect(styled).toHaveLength(2);
    expect(styled.map((a) => a.style)).toEqual([
      { id: 'S1', name: 'Primary' },
      { id: 'S1', name: 'Primary' },
    ]);
    expect(styled.map((a) => a.overrides).sort()).toEqual([[], ['tint']]);
    const free = all.find((a) => a.kind === 'free')!;
    expect(free.style).toBeNull();
    expect('resolved' in free).toBe(false);
  });
});

describe('get_project: styles and iconPacks', () => {
  it('lists each style with type, stored values, users, orphan and invalidValues', async () => {
    const loaded = await open('project-styles', (p) => {
      let q = fixture(p);
      q = addStyle(q, 'S2', { tint: '#112233' }, 'Unused');
      // a value the field refuses now (kept, ignored) and a style whose type is not declared (orphan).
      q = {
        ...q,
        styles: [
          ...(q.styles ?? []).map((s) =>
            s.id === 'S2' ? { ...s, values: { ...s.values, size: 'xxl' } } : s,
          ),
          {
            id: 'S3',
            name: 'Gone',
            type: { specId: 'gone', typeId: 'chip' },
            values: { tint: '#000000' },
          },
        ],
      };
      return q;
    });
    const detail = projectDetail(new Refs(loaded)) as Doc;
    const styles = detail.styles as Doc[];
    expect(styles.map((s) => s.id)).toEqual(['S1', 'S2', 'S3']);
    const [s1, s2, s3] = styles;
    expect(s1).toMatchObject({
      id: 'S1',
      name: 'Primary',
      type: { specId: 'styles', typeId: 'chip', name: 'Chip' },
      values: { tint: '#00AA00', size: 's' },
      users: 2,
      orphan: false,
      invalidValues: [],
    });
    expect(s2).toMatchObject({ users: 0, orphan: false, invalidValues: ['size'] });
    expect(s3).toMatchObject({
      type: { specId: 'gone', typeId: 'chip', name: null },
      users: 0,
      orphan: true,
      invalidValues: [],
    });
  });

  it('lists the icon packs with their icon names, and flags a missing file', async () => {
    const loaded = await open('project-packs', (p) =>
      createIconPack(
        createIconPack(p, {
          id: 'brand',
          name: 'Brand',
          icons: iconFile(['logo', 'mark']) as never,
        }),
        { id: 'extra', name: 'Extra', icons: iconFile(['x']) as never },
      ),
    );
    const detail = projectDetail(new Refs(loaded)) as Doc;
    expect(detail.iconPacks).toEqual([
      { id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: ['logo', 'mark'] },
      { id: 'extra', name: 'Extra', file: 'icons/extra.json', icons: ['x'] },
    ]);

    // the file of a pack is gone: the pack is listed with no icons and `missing`.
    rmSync(join(base, 'project-packs', 'icons', 'extra.json'));
    const broken = await loadProject(roots, await findProject(roots, 'project-packs'));
    const packs = (projectDetail(new Refs(broken)) as Doc).iconPacks as Doc[];
    expect(packs[1]).toEqual({
      id: 'extra',
      name: 'Extra',
      file: 'icons/extra.json',
      icons: [],
      missing: true,
    });
  });

  it('a project with no styles and no packs carries empty lists', async () => {
    const detail = projectDetail(new Refs(await open('project-none', (p) => p))) as Doc;
    expect(detail.styles).toEqual([]);
    expect(detail.iconPacks).toEqual([]);
  });
});

// TS6 (#4147, decision 27): `render_marking` and `render_container` preview a style through their batch argument,
// before any proposal exists: the batch creates the style (`create_style` with `as`), the marking that applies it and,
// for the icon, a pack; nothing is written.

const CHIP = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'chip',
  name: 'chip',
  size: { width: 100, height: 50 },
  template: {
    type: 'frame',
    layout: { type: 'column', align: 'center', justify: 'start' },
    children: [
      { type: 'rect', name: 'bar', width: 100, height: 10, fill: { $field: 'tint' } },
      {
        type: 'icon',
        name: { $field: 'glyph' },
        width: 20,
        height: 20,
        color: '#000000',
      },
    ],
  },
};
// A hugging text: the linked `caption` the style sets decides the size of the materialized marking.
const HUG = {
  ...CHIP,
  size: { width: 80, height: 24 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'column' },
    fill: '#E8DEF8',
    children: [
      {
        type: 'text',
        name: 'text',
        text: { $field: 'caption', default: '' },
        width: 'fill',
        height: 'hug',
        font: { family: 'Mapping Sans', size: 14, lineHeight: 20 },
      },
    ],
  },
};

/** A project folder with a library whose type `chip` is drawn by `component`, one container I1 and no marking. */
async function library(name: string, component: object): Promise<string> {
  const dir = join(base, name);
  const lib = join(dir, 'specs', 'styles');
  mkdirSync(join(lib, 'components'), { recursive: true });
  mkdirSync(join(dir, 'icons'), { recursive: true });
  const text = specText((s) => {
    s.icons = 'icons.json';
    s.layers[0].annotationTypes[0].component = 'components/chip.json';
  });
  writeFileSync(join(lib, 'styles.spec.json'), text);
  writeFileSync(join(lib, 'components', 'chip.json'), JSON.stringify(component));
  writeFileSync(join(lib, 'icons.json'), JSON.stringify(iconFile(['star'])));
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const p = addBackgroundContainer(
    applySpecialization(emptyProject(), parsed.spec, {
      newId: () => 'LSTYLE',
      packageSpecName: 'styles.spec.json',
    }),
    { id: 'I1', width: 400, height: 200, background: '#FFFFFF' },
  );
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  return name;
}

const disk = (name: string) => ({
  json: readFileSync(join(base, name, 'mapping.json'), 'utf8'),
  proposals: existsSync(join(base, name, 'proposals')),
});

const pixel = (raster: Raster, x: number, y: number): number[] => {
  const i = (y * raster.width + x) * 4;
  return [...raster.data.subarray(i, i + 4)];
};

interface Drawn {
  raster: Raster;
  warning: string | undefined;
}

async function drawBatch(name: string, operations: unknown[]): Promise<Drawn> {
  const out = await previewMarking(
    roots,
    () => 0,
    { ref: '$m', project: name, operations: operations as Operation[] },
    { background: 'none' },
    null,
  );
  return {
    raster: (await decodeImage(out.image.bytes)).raster,
    warning: out.json.warning as string | undefined,
  };
}

const MARKING = (annotation: Record<string, unknown>) => ({
  op: 'create_marking',
  as: '$m',
  container: 'I1',
  rect: { x: 0, y: 0, width: 100, height: 50 },
  annotation: { type: 'styles/chip', ...annotation },
});
const STYLE = (values: Record<string, unknown>, extra: object = {}) => ({
  op: 'create_style',
  type: 'chip',
  name: 'Warm',
  as: '$s',
  values,
  ...extra,
});

describe('render_marking previews a style created in the batch', () => {
  it('draws the style color and icon, differs from the batch without it, and writes nothing', async () => {
    const name = await library('render-style', CHIP);
    const before = disk(name);
    const styled = await drawBatch(name, [
      STYLE({ tint: '#00AA00', glyph: 'star' }),
      MARKING({ style: '$s' }),
    ]);
    expect(pixel(styled.raster, 50, 5)).toEqual([0, 170, 0, 255]);
    expect(pixel(styled.raster, 50, 20)).toEqual([0, 0, 0, 255]);

    const plain = await drawBatch(name, [MARKING({})]);
    expect(pixel(plain.raster, 50, 5)).not.toEqual([0, 170, 0, 255]);
    expect(pixel(plain.raster, 50, 20)).not.toEqual([0, 0, 0, 255]);

    // an own value stored after the style is an override and wins (in the same step the style wins over `values`).
    const overridden = await drawBatch(name, [
      STYLE({ tint: '#00AA00', glyph: 'star' }),
      { ...MARKING({ style: '$s' }), annotationAs: '$a' },
      { op: 'update_annotation', annotation: '$a', values: { tint: '#0000AA' } },
    ]);
    expect(pixel(overridden.raster, 50, 5)).toEqual([0, 0, 170, 255]);

    expect(disk(name)).toEqual(before);
    expect(before.proposals).toBe(false);
  });

  it('render_container draws the same style preview', async () => {
    const name = await library('render-style-container', CHIP);
    const out = await previewContainer(
      roots,
      () => 0,
      {
        ref: 'I1',
        project: name,
        operations: [STYLE({ tint: '#00AA00' }), MARKING({ style: '$s' })] as Operation[],
      },
      { background: 'none' },
      null,
    );
    const raster = (await decodeImage(out.image.bytes)).raster;
    expect(pixel(raster, 50, 5)).toEqual([0, 170, 0, 255]);
    expect(disk(name).proposals).toBe(false);
  });

  it('update_style after the annotation uses the style changes the drawing', async () => {
    const name = await library('render-update', CHIP);
    const ops = [STYLE({ tint: '#00AA00' }), MARKING({ style: '$s' })];
    const without = await drawBatch(name, ops);
    const withUpdate = await drawBatch(name, [
      ...ops,
      { op: 'update_style', style: '$s', values: { tint: '#AA0000' } },
    ]);
    expect(pixel(without.raster, 50, 5)).toEqual([0, 170, 0, 255]);
    expect(pixel(withUpdate.raster, 50, 5)).toEqual([170, 0, 0, 255]);
  });

  it('update_style that sets a field the size depends on lays the marking out again', async () => {
    const name = await library('render-layout', HUG);
    const ops = [STYLE({ caption: 'ok' }), MARKING({ style: '$s' })];
    const widthOf = async (more: unknown[]) => {
      const out = await openPreviewOf(name, [...ops, ...more]);
      return out.refs.project.markings.find((m) => m.containerId === 'I1')!.rect.width;
    };
    const short = await widthOf([]);
    const long = await widthOf([
      {
        op: 'update_style',
        style: '$s',
        values: { caption: 'a much longer label that makes the hugging chip wider' },
      },
    ]);
    expect(long).toBeGreaterThan(short);
  });
});

async function openPreviewOf(name: string, operations: unknown[]) {
  return openPreview(roots, () => 0, {
    ref: '$m',
    project: name,
    operations: operations as Operation[],
  });
}

describe('icon packs created in the batch draw in the preview', () => {
  const packOp = {
    op: 'create_icon_pack',
    id: 'brand',
    name: 'Brand',
    file: 'sets/brand.json',
  };

  it('a style icon <pack>:<name> draws the pack icon with no unknown-icon warning', async () => {
    mkdirSync(join(base, 'sets'), { recursive: true });
    writeFileSync(join(base, 'sets', 'brand.json'), JSON.stringify(iconFile(['logo'])));
    const name = await library('render-pack', CHIP);
    const before = disk(name);
    const drawn = await drawBatch(name, [
      packOp,
      STYLE({ glyph: 'brand:logo' }),
      MARKING({ style: '$s' }),
    ]);
    expect(pixel(drawn.raster, 50, 20)).toEqual([0, 0, 0, 255]);

    // without the pack the same name is the placeholder.
    const missing = await drawBatch(name, [
      STYLE({ glyph: 'brand:logo' }),
      MARKING({ style: '$s' }),
    ]);
    expect(pixel(missing.raster, 50, 20)).not.toEqual([0, 0, 0, 255]);
    expect(disk(name)).toEqual(before);
    expect(existsSync(join(base, name, 'icons', 'brand.json'))).toBe(false);
  });

  it('a pack-less name warns `unknown icon`, the pack one does not', async () => {
    const name = await library('render-pack-warn', CHIP);
    const withPack = await drawBatch(name, [
      packOp,
      STYLE({ glyph: 'brand:logo' }),
      MARKING({ style: '$s' }),
    ]);
    expect(withPack.warning ?? '').not.toContain('unknown icon');
    const without = await drawBatch(name, [
      STYLE({ glyph: 'brand:logo' }),
      MARKING({ style: '$s' }),
    ]);
    expect(without.warning ?? '').toContain('unknown icon: brand:logo');
    const nothing = await drawBatch(name, [
      packOp,
      STYLE({ glyph: 'brand:nothing' }),
      MARKING({ style: '$s' }),
    ]);
    expect(nothing.warning ?? '').toContain('unknown icon: brand:nothing');
  });
});
