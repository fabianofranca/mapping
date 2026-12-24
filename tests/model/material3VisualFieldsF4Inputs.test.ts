// F4 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `text-field` and `secure-text-field` change the
// drawing like Compose's `TextField`/`OutlinedTextField` and `SecureTextField`, and an empty field draws exactly what the
// component drew before.
import { renameV1Values } from '../support/material3Renames';
import { describe, expect, it } from 'vitest';
import { GitUnavailableError, gitShowAtHead } from '../support/gitBaseline';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { measureComponent } from '../../src/model/components/instantiate';
import { defaultValues } from '../../src/model/libraryDrawing';
import { resolveTokens } from '../../src/model/components/tokens';
import { drawIn, files, instantiateOptions } from '../support/material3Library';

const catalog = buildCatalog(files);
type Values = Record<string, unknown>;
const IDS = ['text-field', 'secure-text-field'] as const;

const entryOf = (id: string) => findEntry(catalog, id)!;
/** The tables name the values by the short keys; `renameV1Values` gives the Compose names (B3 of #5493). */
const draw = (id: string, values: Values) =>
  drawIn(catalog, entryOf(id), renameV1Values(id, values) as never, 'light');
const tokens = () => resolveTokens(catalog.library!.tokens, {}, 'light');

/** The catalog of the library as the component files were before F4 (`git show HEAD:`), or null without git. */
function beforeCatalog() {
  try {
    return buildCatalog(
      files.map((f) => {
        const id = IDS.find((x) => f.path === `components/${x}.json`);
        if (id === undefined) return f;
        const text = gitShowAtHead(`libraries/material3-compose/components/${id}.json`);
        return { ...f, text };
      }),
    );
  } catch (error) {
    if (error instanceof GitUnavailableError) return null;
    throw error;
  }
}
const before = beforeCatalog();

function all(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const c of node.children) all(c, out);
  return out;
}
const named = (id: string, values: Values, name: string) =>
  all(draw(id, values).root).filter((n) => n.name === name);
const radius = (n: SceneNode) => (n as { cornerRadius: unknown }).cornerRadius;
const containerHeight = (id: string, values: Values) =>
  named(id, values, 'container')[0]!.height;
/** The box of the `texts` column: its left edge and width show the side padding and the gap to the icons. */
const textsBox = (id: string, values: Values) => {
  const n = named(id, values, 'texts')[0]!;
  return { x: n.transform[4], width: n.width };
};
/** The height a wrapped field measures at its 280 of width (C3 of #5493: the text fields hug their content). */
const wrapHeight = (id: string, values: Values) =>
  measureComponent(
    entryOf(id).component!,
    { ...defaultValues(entryOf(id).type), ...renameV1Values(id, values) } as never,
    { width: 280, height: null },
    instantiateOptions(catalog, 'light'),
  ).height;
/** Drops the invisible nodes and the positional `id`s. */
function visibleOnly(n: unknown): unknown {
  if (Array.isArray(n)) return n.filter((c) => c.visible !== false).map(visibleOnly);
  if (n !== null && typeof n === 'object')
    return Object.fromEntries(
      Object.entries(n as Record<string, unknown>)
        .filter(([k]) => k !== 'id')
        .map(([k, v]) => [k, visibleOnly(v)]),
    );
  return n;
}
function expectSameAsBefore(id: string, values: Values) {
  if (before === null) return;
  const old = drawIn(
    before,
    findEntry(before, id)!,
    renameV1Values(id, values) as never,
    'light',
  );
  const now = draw(id, values);
  expect(visibleOnly(now.root), JSON.stringify(values)).toEqual(visibleOnly(old.root));
  expect(now.provides).toEqual(old.provides);
}

const SHAPES: Record<string, string> = {
  none: 'corner-none',
  extraSmall: 'corner-extra-small',
  small: 'corner-small',
  medium: 'corner-medium',
  large: 'corner-large',
  extraLarge: 'corner-extra-large',
};
const BASES: Values[] = [
  { label: 'Name' },
  { label: 'Name', style: 'outlined', value: 'Maria' },
  { label: 'Name', supportingText: 'Help', isError: 'true' },
  { label: 'Name', enabled: 'false', leadingIcon: 'search', trailingIcon: 'close' },
  { label: 'Name', style: 'outlined', interaction: 'hovered' },
];

describe.each(IDS)('%s: an empty field draws what it drew before', (id) => {
  for (const base of BASES)
    it(`unchanged for ${JSON.stringify(base)}`, () => {
      expectSameAsBefore(id, base);
    });
});

describe.each(IDS)('%s: shape', (id) => {
  for (const [shape, token] of Object.entries(SHAPES)) {
    it(`${shape} filled rounds the four corners of the container (${token})`, () => {
      const r = Number(tokens()[token]);
      expect(radius(named(id, { label: 'Name', shape }, 'background')[0]!)).toEqual([
        r,
        r,
        r,
        r,
      ]);
    });
    it(`${shape} outlined draws the outline with ${token}`, () => {
      expect(
        radius(named(id, { label: 'Name', style: 'outlined', shape }, 'outline')[0]!),
      ).toBe(Number(tokens()[token]));
    });
  }
  it('without a shape the filled one keeps the square bottom and the outlined one extra small', () => {
    const xs = Number(tokens()['corner-extra-small']);
    expect(radius(named(id, { label: 'Name' }, 'background')[0]!)).toEqual([
      xs,
      xs,
      0,
      0,
    ]);
    expect(radius(named(id, { label: 'Name', style: 'outlined' }, 'outline')[0]!)).toBe(
      xs,
    );
  });
});

describe('text-field: minLines', () => {
  it.each([
    [{ composable: 'TextField' }, 56],
    [{ composable: 'OutlinedTextField' }, 64],
  ])('3 lines of %j grow the container by two lines (24 each)', (v, h) => {
    const values = { label: 'Name', value: 'x', ...v };
    expect(containerHeight('text-field', { ...values, minLines: 3 })).toBe(h + 48);
    expect(wrapHeight('text-field', { ...values, minLines: 3 })).toBe(h + 48);
    expect(
      wrapHeight('text-field', { ...values, minLines: 3, supportingText: 'a' }),
    ).toBe(h + 48 + 20);
  });
  it('1 line, or singleLine, keeps the height', () => {
    expect(containerHeight('text-field', { label: 'N', minLines: 1 })).toBe(56);
    expect(
      containerHeight('text-field', { label: 'N', minLines: 3, singleLine: 'true' }),
    ).toBe(56);
    expect(
      wrapHeight('text-field', { label: 'N', minLines: 3, singleLine: 'true' }),
    ).toBe(56);
  });
});

describe('secure-text-field: horizontal and vertical (content padding)', () => {
  it('horizontal sets the side padding and the gap to the icons', () => {
    expect(
      textsBox('secure-text-field', { label: 'P', contentPaddingHorizontal: 24 }),
    ).toEqual({
      x: 24,
      width: 232,
    });
    const icons = { label: 'P', leadingIcon: 'lock', trailingIcon: 'done' };
    expect(
      textsBox('secure-text-field', { ...icons, contentPaddingHorizontal: 24 }),
    ).toEqual({
      x: 60,
      width: 160,
    });
    expect(textsBox('secure-text-field', icons)).toEqual({ x: 52, width: 176 });
  });
  it('vertical grows the container by twice the difference from the default (8 filled, 16 outlined)', () => {
    expect(
      containerHeight('secure-text-field', { label: 'P', contentPaddingVertical: 16 }),
    ).toBe(72);
    expect(
      containerHeight('secure-text-field', {
        label: 'P',
        composable: 'OutlinedSecureTextField',
        contentPaddingVertical: 24,
      }),
    ).toBe(80);
    expect(
      wrapHeight('secure-text-field', { label: 'P', contentPaddingVertical: 16 }),
    ).toBe(72);
    expect(
      wrapHeight('secure-text-field', {
        label: 'P',
        composable: 'OutlinedSecureTextField',
        contentPaddingVertical: 24,
        supportingText: 'a',
      }),
    ).toBe(100);
  });
  it('a vertical smaller than the default never goes below the 56 minimum', () => {
    expect(
      containerHeight('secure-text-field', { label: 'P', contentPaddingVertical: 2 }),
    ).toBe(56);
  });
});
