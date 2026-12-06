import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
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
import { decodeImage } from '../../mcp/image/codecs';
import type { Raster } from '../../mcp/image/raster';
import { Refs } from '../../mcp/items';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { renderMarking } from '../../mcp/renderImage';
import { addChip, addStyle, specText } from '../model/styleFixtures';
import { emptyProject } from '../model/fixtures';

// TS4 (#4147, decision 22): `render_marking` draws a styled annotation like the app: a linked field the annotation
// stores empty follows its style (the bar color and the icon), an override wins, and an icon of a project pack
// (`<pack>:<name>`) draws.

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

const square = { paths: [{ d: 'M0 0h24v24H0z', fill: true }] };
const iconFile = (names: string[]) => ({
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: Object.fromEntries(names.map((n) => [n, square])),
});

let base: string;
let roots: Roots;

/** Writes the project (and the library files, and the pack files) to a folder and loads it like the MCP does. */
async function open(
  name: string,
  build: (p: Project) => Project,
): Promise<LoadedProject> {
  const dir = join(base, name);
  const lib = join(dir, 'specs', 'styles');
  mkdirSync(join(lib, 'components'), { recursive: true });
  const text = specText((s) => {
    s.icons = 'icons.json';
    s.layers[0].annotationTypes[0].component = 'components/chip.json';
  });
  writeFileSync(join(lib, 'styles.spec.json'), text);
  writeFileSync(join(lib, 'components', 'chip.json'), JSON.stringify(CHIP));
  writeFileSync(join(lib, 'icons.json'), JSON.stringify(iconFile(['star'])));
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => 'LSTYLE',
    packageSpecName: 'styles.spec.json',
  });
  p = build(p);
  mkdirSync(join(dir, 'icons'), { recursive: true });
  for (const [file, content] of iconPackFiles(p)) writeFileSync(join(dir, file), content);
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  return loadProject(roots, await findProject(roots, name));
}

const pixel = (raster: Raster, x: number, y: number): number[] => {
  const i = (y * raster.width + x) * 4;
  return [...raster.data.subarray(i, i + 4)];
};

async function render(loaded: LoadedProject): Promise<Raster> {
  const marking = loaded.project.markings.find((m) => m.id === 'M1')!;
  const out = await renderMarking(roots, new Refs(loaded), marking, {
    background: 'none',
  });
  return (await decodeImage(out.image.bytes)).raster;
}

const withMarking = (p: Project): Project =>
  createMarking(
    addBackgroundContainer(p, {
      id: 'I1',
      width: 200,
      height: 100,
      background: '#FFFFFF',
    }),
    { id: 'M1', containerId: 'I1', rect: { x: 0, y: 0, width: 100, height: 50 } },
  );

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'mapping-render-styles-'));
  roots = new Roots([base]);
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('render_marking of a styled annotation', () => {
  it('draws the style color and icon; an override wins', async () => {
    const styled = (p: Project) =>
      addChip(addStyle(withMarking(p), 'S1', { tint: '#00AA00', glyph: 'star' }), 'A1', {
        style: 'S1',
      });
    const plain = await render(await open('styled', styled));
    expect(pixel(plain, 50, 5)).toEqual([0, 170, 0, 255]);
    // the icon is the black square of the style's `star`.
    expect(pixel(plain, 50, 20)).toEqual([0, 0, 0, 255]);

    const overridden = await render(
      await open('override', (p) => setFieldValue(styled(p), 'A1', 'tint', '#0000AA')),
    );
    expect(pixel(overridden, 50, 5)).toEqual([0, 0, 170, 255]);
    expect(pixel(overridden, 50, 20)).toEqual([0, 0, 0, 255]);
  });

  it('draws an icon of a project pack (<pack>:<name>); an unknown one is the placeholder', async () => {
    const withPack = (glyph: string) => (p: Project) =>
      addChip(
        addStyle(
          createIconPack(withMarking(p), {
            id: 'brand',
            name: 'Brand',
            icons: iconFile(['logo']) as never,
          }),
          'S1',
          { glyph },
        ),
        'A1',
        { style: 'S1' },
      );
    const pack = await render(await open('pack', withPack('brand:logo')));
    expect(pixel(pack, 50, 20)).toEqual([0, 0, 0, 255]);
    const unknown = await render(await open('unknown', withPack('brand:nothing')));
    expect(pixel(unknown, 50, 20)).not.toEqual([0, 0, 0, 255]);
  });
});
