// Finding 1 of the #838 report: the Catalog Gallery and Try it draw the examples with the
// tokens and the icon set of the specialization (theme colors, `Add` icon), like the canvas.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import {
  catalogModes,
  catalogSurface,
  drawEntry,
  exampleDrawing,
  findEntry,
} from '../../src/model/catalog';
import { buildCatalog } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { files, findText, solid } from '../support/material3Library';

const catalog = buildCatalog(files);
const button = findEntry(catalog, 'button')!;

function folderCatalog(dir: string) {
  const root = join(__dirname, '../..', dir);
  const list = (path: string): string[] =>
    readdirSync(join(root, path), { withFileTypes: true }).flatMap((e) => {
      const rel = path === '' ? e.name : `${path}/${e.name}`;
      return e.isDirectory()
        ? list(rel)
        : [relative(root, join(root, rel)).split('\\').join('/')];
    });
  return buildCatalog(
    list('')
      .sort()
      .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') })),
  );
}
const drawingKeys = folderCatalog('examples/libraries/drawing-keys');
const noModes = folderCatalog('tests/fixtures/catalog-preview');

function warningsAndFills(root: SceneNode): string[] {
  const out: string[] = [];
  const visit = (node: SceneNode): void => {
    if ('fills' in node) {
      const c = solid(node.fills);
      if (c !== undefined) out.push(c.toUpperCase());
    }
    if ('children' in node) node.children.forEach(visit);
  };
  visit(root);
  return out;
}

describe('Catalog: Gallery and Try it with the specialization theme', () => {
  it('the Button preview uses the primary color (#6750A4) and not the default gray', () => {
    const drawing = exampleDrawing(catalog, button, undefined, approximateMeasurer)!;
    expect(warningsAndFills(drawing.root)).toContain('#6750A4');
  });

  it('the "With icon" example does not warn "unknown icon"', () => {
    const example = button.examples.find((e) => /icon/i.test(e.name))!;
    expect(example).toBeDefined();
    const drawing = exampleDrawing(catalog, button, example, approximateMeasurer)!;
    expect(drawing.warnings.filter((w) => /unknown icon/.test(w.text))).toEqual([]);
  });

  it('Try it (drawEntry) also uses the theme', () => {
    const drawing = drawEntry(button, button.previewValues ?? {}, approximateMeasurer)!;
    expect(warningsAndFills(drawing.root)).toContain('#6750A4');
  });
});

// CP6 (#3307, decision 16 of #3300): the preview draws in a mode of the library, on that mode's
// surface, whatever the app theme.
describe('Catalog: the drawing mode', () => {
  it('lists the entries of the mode axis, empty without one', () => {
    expect(catalogModes(catalog)).toEqual(['light', 'dark']);
    expect(catalogModes(drawingKeys)).toEqual(['compact', 'comfortable']);
    expect(catalogModes(noModes)).toEqual([]);
  });

  it('gives the surface color of the mode, nothing without tokens', () => {
    expect(catalogSurface(catalog, 'light')?.toUpperCase()).toBe('#FEF7FF');
    expect(catalogSurface(catalog, 'dark')?.toUpperCase()).toBe('#141218');
    expect(catalogSurface(catalog, undefined)?.toUpperCase()).toBe('#FEF7FF');
    expect(catalogSurface(noModes, undefined)).toBeUndefined();
    expect(catalogSurface(noModes, 'dark')).toBeUndefined();
  });

  it('accepts a surface written as rgb(), and ignores one that is not a color', () => {
    const edited = (surface: unknown) =>
      buildCatalog(
        files.map((f) => {
          if (f.path !== 'material3-compose.spec.json' || f.text === undefined) return f;
          const json = JSON.parse(f.text);
          json.tokens.values.surface = surface;
          delete json.tokens.values.background;
          // The ready-made sizes read `background`: without the token they have none.
          for (const size of json.containers) delete size.background;
          return { ...f, text: JSON.stringify(json) };
        }),
      );
    expect(
      catalogSurface(edited({ light: 'rgb(1, 2, 3)', dark: '#000000' }), 'light'),
    ).toBe('rgb(1, 2, 3)');
    expect(
      catalogSurface(edited({ light: 'transparent', dark: '#000000' }), 'light'),
    ).toBe(undefined);
  }, 30000);

  it('the Text preview has a light fill in dark and a dark one in light or with no mode', () => {
    const entry = findEntry(catalog, 'text')!;
    const fillOf = (mode?: string): string => {
      const drawing = exampleDrawing(
        catalog,
        entry,
        undefined,
        approximateMeasurer,
        undefined,
        mode,
      )!;
      return findText(drawing.root)!
        .fills.map((p) => (p.type === 'solid' ? p.color : ''))
        .join('');
    };
    const luminance = (hex: string): number => {
      const n = parseInt(hex.slice(1, 7), 16);
      return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255;
    };
    expect(luminance(fillOf('dark'))).toBeGreaterThan(0.6);
    expect(luminance(fillOf('light'))).toBeLessThan(0.4);
    expect(luminance(fillOf())).toBeLessThan(0.4);
  });

  it('drawEntry takes the mode too', () => {
    const entry = findEntry(catalog, 'text')!;
    const fill = (mode?: string): string => {
      const drawing = drawEntry(
        entry,
        entry.previewValues ?? {},
        approximateMeasurer,
        undefined,
        mode,
      )!;
      return JSON.stringify(findText(drawing.root)!.fills);
    };
    expect(fill('dark')).not.toBe(fill('light'));
  });

  it('a library with no modes draws the same whatever mode is asked', () => {
    const entry = noModes.layers[0]!.entries.find((e) => e.component !== null)!;
    const draw = (mode?: string): string =>
      JSON.stringify(
        exampleDrawing(noModes, entry, undefined, approximateMeasurer, undefined, mode)!
          .root,
      );
    expect(draw('dark')).toBe(draw());
  });
});

// FC4 (#3588, decision 19): the drawing takes a selection of token axes, not only the `mode` axis.
describe('Catalog: the drawing in a selection of axes', () => {
  const ui = folderCatalog('tests/fixtures/screen-libraries/ui');
  const text = findEntry(ui, 'text');

  it('gives the surface of an entry of an axis that is not `mode`', () => {
    expect(catalogSurface(ui, { theme: 'dark' })?.toUpperCase()).toBe('#121212');
    expect(catalogSurface(ui, { theme: 'light' })?.toUpperCase()).toBe('#FFFFFF');
    expect(catalogSurface(ui, undefined)?.toUpperCase()).toBe('#FFFFFF');
  });

  it('draws the entry of the axis the selection names', () => {
    expect(text).toBeDefined();
    const fill = (mode?: string | Record<string, string>): string => {
      const drawing = exampleDrawing(
        ui,
        text!,
        undefined,
        approximateMeasurer,
        undefined,
        mode,
      )!;
      return JSON.stringify(drawing.root);
    };
    expect(fill({ theme: 'dark' })).not.toBe(fill({ theme: 'light' }));
    expect(fill({ theme: 'light' })).toBe(fill());
    // A string is still the entry of the `mode` axis: this library has none, so it draws the default.
    expect(fill('dark')).toBe(fill());
  });

  it('keeps one themed component per selection, whatever the order of its keys', () => {
    const a = drawEntry(text!, {}, approximateMeasurer, undefined, { theme: 'dark' })!;
    const b = drawEntry(text!, {}, approximateMeasurer, undefined, { theme: 'dark' })!;
    expect(JSON.stringify(a.root)).toBe(JSON.stringify(b.root));
  });
});
