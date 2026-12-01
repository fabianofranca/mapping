import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blendChannels } from '../../mcp/image/blendModes';
import { parseComponentText } from '../../src/model/components/parseComponent';
import { parseIconsText } from '../../src/model/components/icons';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../src/model/components/instantiate';
import { walk, type FrameNode, type TextNode } from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';

const DIR = 'tests/fixtures/format-blend-runs-gap';
const PATHS = [
  'format-blend-runs-gap.spec.json',
  'components/blend-card.json',
  'components/blend-sticker.json',
  'components/status-text.json',
  'components/avatar-row.json',
  'components/bleed-card.json',
  'components/stack.json',
  'components/tile.json',
  'icons/icons.json',
];
const pack = (): LibraryFile[] =>
  PATHS.map((path) => ({ path, text: readFileSync(join(DIR, path), 'utf8') }));

describe('format-blend-runs-gap test library', () => {
  it('validates with zero errors and zero warnings', () => {
    const report = validateLibrary({ files: pack() });
    expect(report.errors.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.warnings.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.ok).toBe(true);
  });

  const component = (name: string) => {
    const parsed = parseComponentText(
      readFileSync(join(DIR, `components/${name}.json`), 'utf8'),
    );
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    return parsed.component;
  };
  const icons = (): NonNullable<Parameters<typeof instantiate>[3]>['icons'] => {
    const parsed = parseIconsText(readFileSync(join(DIR, 'icons/icons.json'), 'utf8'));
    if (!parsed.ok) throw new Error('icons');
    return parsed.set;
  };
  const build = (name: string, values: Record<string, unknown> = {}) => {
    const c = component(name);
    const { root } = instantiate(
      c,
      { ...c.preview, ...values } as never,
      { x: 0, y: 0, width: c.size.width, height: c.size.height },
      { measure: approximateMeasurer, icons: icons() },
    );
    return [...walk(root)];
  };
  const measure = (name: string) => {
    const c = component(name);
    return measureComponent(
      c,
      { ...c.preview } as never,
      {
        width: typeof c.sizing?.width === 'number' ? c.sizing.width : null,
        height: typeof c.sizing?.height === 'number' ? c.sizing.height : null,
      },
      { measure: approximateMeasurer, icons: icons() },
    );
  };
  const pieces = (values: Record<string, unknown>) => {
    const body = build('status-text', values).find((n) => n.name === 'body') as TextNode;
    return body.runLayout?.lines.map((l) =>
      l.pieces.map((p) => (p.inline === true ? '[icon]' : p.text)).join(''),
    );
  };

  it('the Blend card blends over its #808080 fill at the colors R59 expects', () => {
    const nodes = build('blend-card');
    const card = nodes.find((n) => n.name === 'card') as FrameNode;
    expect(card.fills[0]).toMatchObject({ color: '#808080' });
    const modes = nodes.filter((n) => n.blendMode !== undefined).map((n) => n.blendMode);
    expect(modes).toEqual(['multiply', 'screen', 'luminosity']);
    const round = (c: readonly number[]) => c.map(Math.round);
    const gray = [128, 128, 128] as const;
    expect(round(blendChannels('multiply', gray, [255, 128, 0]))).toEqual([128, 64, 0]);
    expect(round(blendChannels('screen', gray, [0, 128, 255]))).toEqual([128, 192, 255]);
    expect(round(blendChannels('luminosity', gray, [0, 255, 0]))).toEqual([
      150, 150, 150,
    ]);
  });

  it('the Blend sticker is an 80 × 80 multiply root', () => {
    const [root] = build('blend-sticker');
    expect(root?.blendMode).toBe('multiply');
    expect([root?.width, root?.height]).toEqual([80, 80]);
  });

  it('the Status text draws the text, the icon and the text in order', () => {
    expect(pieces({})).toEqual(['Paid [icon] today']);
  });

  it('an unknown kind gives no piece, and an icon kind replaces the text', () => {
    const rows = (kinds: string[]) => ({
      pieces: kinds.map((kind, i) => ({ kind, text: `t${i} `, name: 'check' })),
    });
    expect(pieces(rows(['text', 'bogus', 'text']))).toEqual(['t0 t2']);
    expect(pieces(rows(['text', 'icon', 'text']))).toEqual(['t0 [icon]t2']);
  });

  it('the Avatar row is 104 wide and its circles sit 24 apart', () => {
    expect(measure('avatar-row').width).toBe(104);
    const avatars = build('avatar-row').filter((n) => n.name === 'avatar');
    expect(avatars.map((n) => n.transform[4])).toEqual([0, 24, 48, 72]);
    const colors = avatars.map((n) => (n as FrameNode).fills[0]);
    expect(avatars.map((n) => (n as FrameNode).cornerRadius)).toEqual([16, 16, 16, 16]);
    expect(colors.map((f) => (f as { color: string }).color)).toEqual([
      '#EF4444',
      '#22C55E',
      '#3B82F6',
      '#EAB308',
    ]);
  });

  it('the Bleed card header is flush with the top and sides, and the card hugs 96', () => {
    const nodes = build('bleed-card');
    const header = nodes.find((n) => n.name === 'header');
    const title = nodes.find((n) => n.name === 'title');
    expect([
      header?.transform[4],
      header?.transform[5],
      header?.width,
      header?.height,
    ]).toEqual([0, 0, 240, 48]);
    expect([title?.transform[4], title?.transform[5], title?.width]).toEqual([
      16, 56, 208,
    ]);
    expect(measure('bleed-card').height).toBe(96);
  });

  it('the Bleed card is 240 wide: its sizing gives the root width', () => {
    expect(measure('bleed-card').width).toBe(240);
  });

  it('the Stack slot overlaps its 40 wide Tiles by 12 (offsets 8, 36 and 64)', () => {
    const slot = component('stack').template as unknown as {
      children: { layout: { gap: number; padding: number } }[];
    };
    const { gap, padding } = slot.children[0]!.layout;
    expect([padding, gap]).toEqual([8, -12]);
    const tile = component('tile').size.width;
    expect([0, 1, 2].map((i) => padding + i * (tile + gap))).toEqual([8, 36, 64]);
  });
});
