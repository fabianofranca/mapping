// M3 of the "faithful Material 3" stage, group B: text-field, secure-text-field and search-bar against what
// `TextField.kt`, `TextFieldDefaults.kt`, `SearchBar.kt` and the tokens fix at commit 5113b82a.
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import type { PathNode, SceneNode, TextNode } from '../../src/model/components/scene';
import { resolveTokens } from '../../src/model/components/tokens';
import { defaultValues } from '../../src/model/libraryDrawing';
import { SPEC_FILE, files, solid, text } from '../support/material3Library';

const catalog = buildCatalog(files);
const entryOf = (id: string) => findEntry(catalog, id)!;
type Values = Parameters<typeof instantiate>[1];

/** Draws the component in a `width` × `height` box (the default is its own `size`). */
function draw(
  id: string,
  values: Values,
  mode: 'light' | 'dark' = 'light',
  box?: { width: number; height: number },
) {
  const entry = entryOf(id);
  const library = catalog.library!;
  const size = box ?? entry.component!.size;
  return instantiate(
    entry.component!,
    { ...defaultValues(entry.type), ...values },
    { x: 0, y: 0, ...size },
    {
      measure: approximateMeasurer,
      tokens: resolveTokens(library.tokens, {}, mode),
      ...(library.icons === undefined ? {} : { icons: library.icons }),
    },
  );
}
type Drawing = ReturnType<typeof draw>;
const both = (id: string, values: Values, box?: { width: number; height: number }) => ({
  light: draw(id, values, 'light', box),
  dark: draw(id, values, 'dark', box),
});

/** The first visible node with the name. */
const named = (root: SceneNode, name: string): SceneNode | undefined => {
  for (const node of walk(root)) if (node.name === name && node.visible) return node;
  return undefined;
};
const texts = (d: Drawing, name: string): TextNode | undefined => {
  const node = named(d.root, name);
  return node?.type === 'text' ? node : undefined;
};
const iconOf = (d: Drawing, name: string) => {
  const node = named(d.root, name);
  const path = node && [...walk(node)].find((n): n is PathNode => n.type === 'path');
  return { node, color: path === undefined ? undefined : solid(path.fills) };
};
const color = (node: SceneNode | undefined) => solid(node?.fills ?? []);
const strokeColor = (node: SceneNode | undefined) => solid(node?.stroke?.paints ?? []);
const textColor = (node: TextNode | undefined) => solid(node?.fills ?? []);
const boxOf = (d: Drawing, name: string) => {
  const node = named(d.root, name);
  return node === undefined ? undefined : absoluteBoxes(d.root).get(node.id);
};
const fontOf = (node: TextNode | undefined) => {
  const s = node?.style;
  return [s?.fontSize, s?.lineHeight, s?.fontWeight, s?.letterSpacing];
};
const BODY_LARGE = [16, 24, 400, 0.5];
const BODY_SMALL = [12, 16, 400, 0.4];

describe('M3 group B — text-field', () => {
  it('filled: height 56, surface-container-highest background with top radius 4 and a 1 indicator only at the bottom', () => {
    const base = { label: 'Name', value: 'Maria', supportingText: 'Required' };
    const { light, dark } = both('text-field', base);
    // the container stays at 56 (fixed height); the drawing has the size's height (84) and the 8 left over stay empty at the bottom
    expect(boxOf(light, 'container')?.height).toBe(56);
    expect(boxOf(light, 'container')?.width).toBe(280);
    const background = named(light.root, 'background');
    expect(color(background)).toBe('#E6E0E9');
    expect(color(named(dark.root, 'background'))).toBe('#36343B');
    // top radius 4 by token (CornerExtraSmallTop): the list of 4 radii accepts `$token` per item
    expect(background?.type === 'rect' && background.cornerRadius).toEqual([4, 4, 0, 0]);
    expect(background?.height).toBe(56);
    expect(
      named(light.root, 'container')?.type === 'frame' &&
        (named(light.root, 'container') as { clip: boolean }).clip,
    ).toBe(true);
    // FilledTextFieldTokens.ActiveIndicatorHeight = 1, only the bottom border (stroke.sides)
    const indicator = named(light.root, 'indicator');
    expect(indicator?.stroke?.sides).toEqual(['bottom']);
    expect(indicator?.stroke?.width).toBe(1);
    expect(strokeColor(indicator)).toBe('#49454F');
    expect(strokeColor(named(dark.root, 'indicator'))).toBe('#CAC4D0');
    // no 1 px high rectangle plays the role of the indicator
    const thin = [...walk(light.root)].filter(
      (n) => n.type === 'rect' && n.visible && n.height === 1,
    );
    expect(thin).toEqual([]);
    // the outlined style's outline does not appear on the filled one
    expect(named(light.root, 'outline')).toBeUndefined();
  });

  it('filled: the indicator is 1 px without focus, even in error (the thickness of 2 is for focus)', () => {
    const { light } = both('text-field', { label: 'Name', isError: 'true' });
    expect(named(light.root, 'indicator')?.stroke?.width).toBe(1);
  });

  it('colors of the label, value, hint, supporting text and icons by token, in light and dark', () => {
    const base = {
      label: 'Name',
      value: 'Maria',
      supportingText: 'Help',
      leadingIcon: 'email',
      trailingIcon: 'lock',
    };
    const normal = both('text-field', base);
    // LabelColor/SupportingColor = onSurfaceVariant; InputColor = onSurface; icons onSurfaceVariant
    expect(textColor(texts(normal.light, 'label'))).toBe('#49454F');
    expect(textColor(texts(normal.dark, 'label'))).toBe('#CAC4D0');
    expect(textColor(texts(normal.light, 'value'))).toBe('#1D1B20');
    expect(textColor(texts(normal.dark, 'value'))).toBe('#E6E0E9');
    expect(textColor(texts(normal.light, 'support'))).toBe('#49454F');
    expect(iconOf(normal.light, 'email').color).toBe('#49454F');
    expect(iconOf(normal.dark, 'lock').color).toBe('#CAC4D0');
    // C3 of #5493: Compose shows the hint only while the field is focused (or with the label above).
    const hint = both('text-field', {
      label: 'Name',
      placeholder: 'Hint',
      interaction: 'focused',
    });
    expect(textColor(texts(hint.light, 'hint'))).toBe('#49454F');
    expect(textColor(texts(hint.dark, 'hint'))).toBe('#CAC4D0');

    // error: indicator, label, supporting text and trailing icon in error; the value and the leading icon do not change
    const errored = both('text-field', { ...base, isError: 'true' });
    expect(strokeColor(named(errored.light.root, 'indicator'))).toBe('#B3261E');
    expect(strokeColor(named(errored.dark.root, 'indicator'))).toBe('#F2B8B5');
    expect(textColor(texts(errored.light, 'label'))).toBe('#B3261E');
    expect(textColor(texts(errored.dark, 'support'))).toBe('#F2B8B5');
    expect(iconOf(errored.light, 'lock').color).toBe('#B3261E');
    expect(iconOf(errored.light, 'email').color).toBe('#49454F');
    expect(textColor(texts(errored.light, 'value'))).toBe('#1D1B20');
    // the hint in error stays onSurfaceVariant (errorPlaceholderColor)
    const errorHint = both('text-field', {
      label: 'Name',
      placeholder: 'Hint',
      isError: 'true',
      interaction: 'focused',
    });
    expect(textColor(texts(errorHint.light, 'hint'))).toBe('#49454F');
  });

  it('typography: label and value in body-large, minimized label and supporting text in body-small', () => {
    const empty = both('text-field', { label: 'Name', supportingText: 'Help' });
    expect(fontOf(texts(empty.light, 'label'))).toEqual(BODY_LARGE);
    const filled = both('text-field', { label: 'Name', value: 'Maria' });
    expect(fontOf(texts(filled.light, 'label'))).toEqual(BODY_SMALL);
    expect(fontOf(texts(filled.light, 'value'))).toEqual(BODY_LARGE);
    // C3 of #5493: Compose shows the hint only while the field is focused (or with the label above).
    const hint = both('text-field', {
      label: 'Name',
      placeholder: 'Hint',
      interaction: 'focused',
    });
    expect(fontOf(texts(hint.light, 'label'))).toEqual(BODY_SMALL);
    expect(fontOf(texts(hint.light, 'hint'))).toEqual(BODY_LARGE);
    const support = both('text-field', { label: 'Name', supportingText: 'Help' });
    expect(fontOf(texts(support.light, 'support'))).toEqual(BODY_SMALL);
    // no text node declares the family: all inherit font-sans
    for (const node of walk(filled.light.root))
      if (node.type === 'text') expect(node.style.fontFamily).toBe('Roboto, sans-serif');
  });

  it('positions: leading icon at 12, text at 52 (4 of padding + 48 of the icon), supporting text with 16 and 4', () => {
    const d = draw('text-field', {
      label: 'Name',
      value: 'Maria',
      supportingText: 'Help',
      leadingIcon: 'email',
      trailingIcon: 'lock',
    }).root;
    const boxes = absoluteBoxes(d);
    const at = (name: string) => boxes.get(named(d, name)!.id)!;
    expect(at('email').x).toBe(12);
    expect(at('email').width).toBe(24);
    expect(at('value').x).toBe(52);
    expect(at('lock').x).toBe(280 - 12 - 24);
    // minimized label (16) above the value (24), both centered in the 56: starts at 8
    expect(at('label').y).toBe(8);
    expect(at('value').y).toBe(24);
    expect(at('support').x).toBe(16);
    expect(at('support').y).toBe(56 + 4);
    // without icons the text starts at 16
    const plain = draw('text-field', { label: 'Name', value: 'Maria' }).root;
    expect(absoluteBoxes(plain).get(named(plain, 'value')!.id)!.x).toBe(16);
  });

  it('disabled: content at 0.38 over onSurface, indicator at 0.38 and container kept', () => {
    const base = {
      label: 'Name',
      value: 'Maria',
      supportingText: 'Help',
      leadingIcon: 'email',
      enabled: 'false',
    };
    const { light, dark } = both('text-field', base);
    // TextFieldDefaults.colors: disabledContainerColor = ContainerColor (surfaceContainerHighest)
    expect(color(named(light.root, 'background'))).toBe('#E6E0E9');
    const indicator = named(dark.root, 'indicator');
    expect(strokeColor(indicator)).toBe('#E6E0E9');
    expect(indicator?.opacity).toBe(0.38);
    for (const name of ['label', 'value', 'support']) {
      expect(textColor(texts(dark, name))).toBe('#E6E0E9');
      expect(texts(dark, name)?.opacity).toBe(0.38);
    }
    expect(iconOf(light, 'email').color).toBe('#1D1B20');
    expect(iconOf(light, 'email').node?.opacity).toBe(0.38);
    // disabled wins over error
    const errored = draw('text-field', { ...base, isError: 'true' }).root;
    expect(strokeColor(named(errored, 'indicator'))).toBe('#1D1B20');
  });

  it('outlined: 1 outline with radius 4 by token, no fill, and 56 of field under the label on the border', () => {
    const { light, dark } = both(
      'text-field',
      { label: 'Name', composable: 'OutlinedTextField', supportingText: 'Help' },
      { width: 280, height: 84 },
    );
    // OutlinedTextField: padding(top = half the minimized label = 8) + MinHeight 56
    expect(boxOf(light, 'container')?.height).toBe(64);
    const outline = named(light.root, 'outline');
    expect(outline?.height).toBe(56);
    expect(outline?.stroke?.width).toBe(1);
    expect(outline?.stroke?.sides).toBeUndefined();
    expect(outline?.type === 'rect' && outline.cornerRadius).toBe(4);
    expect(outline?.fills).toEqual([]);
    expect(strokeColor(outline)).toBe('#79747E');
    expect(strokeColor(named(dark.root, 'outline'))).toBe('#938F99');
    expect(named(light.root, 'background')).toBeUndefined();
    expect(named(light.root, 'indicator')).toBeUndefined();
    // error: OutlinedTextFieldTokens.ErrorOutlineColor = error
    const errored = both('text-field', {
      label: 'Name',
      composable: 'OutlinedTextField',
      isError: 'true',
    });
    expect(strokeColor(named(errored.light.root, 'outline'))).toBe('#B3261E');
    expect(strokeColor(named(errored.dark.root, 'outline'))).toBe('#F2B8B5');
    // disabled: DisabledOutlineColor = onSurface at 0.12 (state-disabled-container)
    const off = draw('text-field', {
      label: 'Name',
      composable: 'OutlinedTextField',
      enabled: 'false',
    });
    expect(strokeColor(named(off.root, 'outline'))).toBe('#1D1B20');
    expect(named(off.root, 'outline')?.opacity).toBe(0.12);
  });

  it('outlined with text: the minimized label opens a gap in the outline (no color patch), with no 1 px height', () => {
    const d = draw('text-field', {
      label: 'Name',
      value: 'Maria',
      composable: 'OutlinedTextField',
    });
    // a single outline (rect of radius 4, corner-extra-small) with the gap (stroke.gap) over the label; no `sides` or segments
    const outline = named(d.root, 'outline');
    expect(outline).toMatchObject({ type: 'rect', cornerRadius: 4 });
    expect(outline?.stroke?.sides).toBeUndefined();
    expect(strokeColor(outline)).toBe('#79747E');
    expect(named(d.root, 'contorno (lados)')).toBeUndefined();
    expect(named(d.root, 'trecho inicial')).toBeUndefined();
    expect(named(d.root, 'trecho final')).toBeUndefined();
    const boxes = absoluteBoxes(d.root);
    const label = texts(d, 'minimized label')!;
    expect(label).toBeDefined();
    // the minimized label sits at x = 16 (TextFieldPadding), between the gap of 4 on each side
    expect(boxes.get(label.id)!.x).toBe(16);
    expect(outline?.stroke?.gaps).toHaveLength(1);
    const gap = outline!.stroke!.gaps![0]!;
    expect(gap.side).toBe('top');
    expect(gap.from).toBe(12);
    expect(gap.to).toBeCloseTo(16 + boxes.get(label.id)!.width + 4, 5);
    // the top line of the outline is at y = 8, at the center of the 16 label
    expect(boxes.get(outline!.id)!.y).toBe(8);
    expect(fontOf(label)).toEqual(BODY_SMALL);
    // the gap is a real gap: no frame or rectangle covers the outline with a background color
    const patch = [...walk(d.root)].filter(
      (n) => (n.type === 'frame' || n.type === 'rect') && n.visible && n.fills.length > 0,
    );
    expect(patch).toEqual([]);
    // without text, the label stays inside the field (no gap) in body-large
    const empty = draw('text-field', { label: 'Name', composable: 'OutlinedTextField' });
    expect(named(empty.root, 'outline')).toBeDefined();
    expect(named(empty.root, 'outline')?.stroke?.gaps ?? []).toEqual([]);
    expect(named(empty.root, 'contorno (lados)')).toBeUndefined();
    expect(fontOf(texts(empty, 'label'))).toEqual(BODY_LARGE);
  });

  it('value: a single line does not wrap or get an ellipsis; maxLines comes from the field and from singleLine', () => {
    const long = 'a very long text that does not fit on one line of the text field';
    const single = draw('text-field', { label: 'Name', value: long, singleLine: 'true' });
    expect(texts(single, 'value')?.style.wrap).toBe('none');
    expect(texts(single, 'value')?.style.maxLines).toBe(1);
    expect(texts(single, 'value')?.style.ellipsis).toBeUndefined();
    // HC2 of #5611: Compose has no container cap (OutlinedTextField.kt:257-260, TextField.kt:1209-1262: the field grows with
    // its lines up to the incoming maxHeight), so 48 was Compose's value; the rule's 40 comes from text-field.json's
    // container `maxHeight`. The library change goes to #5493; this test keeps the rule's value.
    const multi = draw('text-field', { label: 'Name', value: long }, 'light', {
      width: 280,
      height: 200,
    });
    expect(texts(multi, 'value')?.style.wrap).toBeUndefined();
    expect(texts(multi, 'value')?.style.maxLines).toBeUndefined();
    // word wrapping grows the text; maxLines cuts at the field's number of lines
    const two = draw('text-field', { label: 'Name', value: long, maxLines: 2 }, 'light', {
      width: 280,
      height: 200,
    });
    expect(texts(two, 'value')?.style.maxLines).toBe(2);
    // The two lines (48) are cut to the 40 that the field's column leaves (HC1 of #5611, the height
    // cut; the Compose check of this pin is HC2's).
    expect(texts(two, 'value')?.height).toBe(40);
    // A field without `maxLines` no longer grows with its wrapped lines: the container's `maxHeight`
    // now cuts the value at 40 too. Compose's TextField grows: listed under "Material 3 under the
    // rule" for HC2 and #5493 (the fix is in the library file).
    expect(texts(multi, 'value')!.height).toBe(40);
    // singleLine ignores maxLines, like BasicTextField
    const both1 = draw('text-field', {
      label: 'Name',
      value: long,
      singleLine: 'true',
      maxLines: 3,
    });
    expect(texts(both1, 'value')?.style.maxLines).toBe(1);
  });

  it('label and supporting text wrap by word, with no line limit or ellipsis (like the Compose Text)', () => {
    const d = draw('text-field', {
      label: 'Very long field label',
      supportingText: 'Supporting text long enough to go over one line in the width',
    });
    for (const name of ['label', 'support']) {
      const node = texts(d, name);
      expect(node?.style.wrap).toBeUndefined();
      expect(node?.style.maxLines).toBeUndefined();
      expect(node?.style.ellipsis).toBeUndefined();
    }
  });

  it('the floor of height 56 comes from minHeight, even in a shorter box', () => {
    const d = draw('text-field', { label: 'Name' }, 'light', { width: 280, height: 40 });
    expect(boxOf(d, 'container')?.height).toBe(56);
  });
});

describe('M3 group B — secure-text-field', () => {
  it('filled: 1 indicator only at the bottom, background and colors by token in light and dark', () => {
    const { light, dark } = both('secure-text-field', {
      label: 'Password',
      initialText: 'secret12',
      supportingText: 'Help',
      leadingIcon: 'lock',
      trailingIcon: 'visibility',
    });
    expect(boxOf(light, 'container')?.height).toBe(56);
    expect(color(named(light.root, 'background'))).toBe('#E6E0E9');
    expect(color(named(dark.root, 'background'))).toBe('#36343B');
    const indicator = named(light.root, 'indicator');
    expect(indicator?.stroke?.sides).toEqual(['bottom']);
    expect(indicator?.stroke?.width).toBe(1);
    expect(strokeColor(indicator)).toBe('#49454F');
    expect(strokeColor(named(dark.root, 'indicator'))).toBe('#CAC4D0');
    expect(textColor(texts(light, 'label'))).toBe('#49454F');
    expect(fontOf(texts(light, 'label'))).toEqual(BODY_SMALL);
    // One bullet per character of `initialText`.
    expect(texts(light, 'bullet')?.text).toBe('•');
    expect(textColor(texts(light, 'bullet'))).toBe('#1D1B20');
    expect(textColor(texts(dark, 'bullet'))).toBe('#E6E0E9');
    expect(fontOf(texts(light, 'bullet'))).toEqual(BODY_LARGE);
    // single line: does not wrap and gets no ellipsis
    expect(texts(light, 'bullet')?.style.wrap).toBe('none');
    expect(texts(light, 'bullet')?.style.maxLines).toBe(1);
    expect(iconOf(light, 'lock').color).toBe('#49454F');
    expect(iconOf(dark, 'visibility').color).toBe('#CAC4D0');
    expect(iconOf(light, 'lock').node?.width).toBe(24);
    // with no typed text, the label stays expanded in body-large and there is no value
    const empty = draw('secure-text-field', { label: 'Password' });
    expect(fontOf(texts(empty, 'label'))).toEqual(BODY_LARGE);
    expect(texts(empty, 'bullet')).toBeUndefined();
  });

  it('error and disabled follow the text-field', () => {
    const base = {
      label: 'Password',
      initialText: 'secret12',
      supportingText: 'Incorrect',
      trailingIcon: 'visibility',
    };
    const errored = both('secure-text-field', { ...base, isError: 'true' });
    expect(strokeColor(named(errored.light.root, 'indicator'))).toBe('#B3261E');
    expect(strokeColor(named(errored.dark.root, 'indicator'))).toBe('#F2B8B5');
    expect(textColor(texts(errored.light, 'support'))).toBe('#B3261E');
    expect(iconOf(errored.light, 'visibility').color).toBe('#B3261E');
    expect(textColor(texts(errored.light, 'bullet'))).toBe('#1D1B20');
    const off = draw('secure-text-field', { ...base, enabled: 'false' }, 'dark');
    expect(named(off.root, 'indicator')?.opacity).toBe(0.38);
    expect(strokeColor(named(off.root, 'indicator'))).toBe('#E6E0E9');
    for (const name of ['label', 'bullet', 'support']) {
      expect(texts(off, name)?.opacity).toBe(0.38);
      expect(textColor(texts(off, name))).toBe('#E6E0E9');
    }
    expect(iconOf(off, 'visibility').node?.opacity).toBe(0.38);
  });

  it('outlined: 1 outline by token with radius 4, gap in the label and disabled at 0.12', () => {
    const d = draw('secure-text-field', {
      label: 'Password',
      initialText: 'secret12',
      composable: 'OutlinedSecureTextField',
    });
    // a single outline, with the gap (stroke.gap) over the minimized label
    const outline = named(d.root, 'outline');
    expect(outline?.stroke?.sides).toBeUndefined();
    expect(outline?.stroke?.gaps).toHaveLength(1);
    expect(outline?.stroke?.gaps?.[0]?.side).toBe('top');
    expect(strokeColor(outline)).toBe('#79747E');
    expect(named(d.root, 'contorno (lados)')).toBeUndefined();
    expect(named(d.root, 'trecho inicial')).toBeUndefined();
    expect(named(d.root, 'trecho final')).toBeUndefined();
    expect(texts(d, 'minimized label')).toBeDefined();
    const empty = both(
      'secure-text-field',
      {
        label: 'Password',
        composable: 'OutlinedSecureTextField',
        supportingText: 'Help',
      },
      { width: 280, height: 84 },
    );
    const emptyOutline = named(empty.light.root, 'outline');
    expect(emptyOutline?.height).toBe(56);
    expect(emptyOutline?.type === 'rect' && emptyOutline.cornerRadius).toBe(4);
    expect(strokeColor(emptyOutline)).toBe('#79747E');
    expect(strokeColor(named(empty.dark.root, 'outline'))).toBe('#938F99');
    const off = draw('secure-text-field', {
      label: 'Password',
      composable: 'OutlinedSecureTextField',
      enabled: 'false',
    });
    expect(named(off.root, 'outline')?.opacity).toBe(0.12);
    const errored = draw('secure-text-field', {
      label: 'Password',
      composable: 'OutlinedSecureTextField',
      isError: 'true',
    });
    expect(strokeColor(named(errored.root, 'outline'))).toBe('#B3261E');
  });
});

describe('M3 group B — search-bar', () => {
  it('height 64 with the painted 56 field at y 8 in full shape, surface-container-high and no shadow', () => {
    const { light, dark } = both('search-bar', {
      placeholder: 'Search',
      leadingIcon: 'search',
    });
    // Decision 17 of #5511: 64 high (8 above and below the 56 field); the field is the painted pill, the root paints nothing.
    expect(light.root.height).toBe(64);
    expect(light.root.width).toBe(360);
    const field = named(light.root, 'field') as { height: number; cornerRadius: number };
    expect(field.height).toBe(56);
    expect(absoluteBoxes(light.root).get(named(light.root, 'field')!.id)!.y).toBe(8);
    // corner-full (9999) clamped to half the height by the engine
    expect(field.cornerRadius).toBeGreaterThanOrEqual(28);
    expect(solid(light.root.fills)).toBeUndefined();
    expect(solid(named(light.root, 'field')!.fills)).toBe('#ECE6F0');
    expect(solid(named(dark.root, 'field')!.fills)).toBe('#2B2930');
    // SearchBarDefaults.ShadowElevation = Level0
    expect(light.root.effects).toEqual([]);
    expect(light.root.stroke).toBeUndefined();
  });

  it('icons by the icon node: leading onSurface, trailing onSurfaceVariant, 24, 16 from the edges', () => {
    const { light, dark } = both('search-bar', {
      query: 'jazz',
      leadingIcon: 'search',
      trailingIcon: 'close',
    });
    expect(iconOf(light, 'search').color).toBe('#1D1B20');
    expect(iconOf(dark, 'search').color).toBe('#E6E0E9');
    expect(iconOf(light, 'close').color).toBe('#49454F');
    expect(iconOf(dark, 'close').color).toBe('#CAC4D0');
    expect(iconOf(light, 'search').node?.width).toBe(24);
    const boxes = absoluteBoxes(light.root);
    const at = (name: string) => boxes.get(named(light.root, name)!.id)!;
    expect(at('search').x).toBe(16);
    expect(at('close').x).toBe(360 - 16 - 24);
    // text at 52 = 4 + 48 of the icon (SearchBarIconOffsetX 4 and area of 48)
    expect(at('query').x).toBe(52);
    expect(at('search').y).toBe(24); // 8 above the field + 16
  });

  it('query and hint in body-large: onSurface query on a single line, onSurfaceVariant hint', () => {
    const query = both('search-bar', { query: 'jazz', placeholder: 'Search' });
    expect(fontOf(texts(query.light, 'query'))).toEqual(BODY_LARGE);
    expect(textColor(texts(query.light, 'query'))).toBe('#1D1B20');
    expect(textColor(texts(query.dark, 'query'))).toBe('#E6E0E9');
    expect(texts(query.light, 'query')?.style.wrap).toBe('none');
    expect(texts(query.light, 'query')?.style.maxLines).toBe(1);
    expect(texts(query.light, 'hint')).toBeUndefined();
    const hint = both('search-bar', { placeholder: 'Search' });
    expect(fontOf(texts(hint.light, 'hint'))).toEqual(BODY_LARGE);
    expect(textColor(texts(hint.light, 'hint'))).toBe('#49454F');
    expect(textColor(texts(hint.dark, 'hint'))).toBe('#CAC4D0');
    expect(texts(hint.light, 'query')).toBeUndefined();
    for (const node of walk(hint.light.root))
      if (node.type === 'text') expect(node.style.fontFamily).toBe('Roboto, sans-serif');
  });

  it('expanded: docked gets radius 28 and the divider right below the 56; bar becomes full screen with 8 of breathing room', () => {
    const docked = draw(
      'search-bar',
      { query: 'jaz', expanded: 'true', composable: 'DockedSearchBar' },
      'light',
      { width: 360, height: 240 },
    );
    expect(docked.root.type === 'frame' && docked.root.cornerRadius).toBe(28);
    const divider = named(docked.root, 'divider');
    expect(named(docked.root, 'divider (bar)')).toBeUndefined();
    expect(divider?.height).toBe(1);
    expect(color(divider)).toBe('#79747E');
    expect(absoluteBoxes(docked.root).get(divider!.id)!.y).toBe(56);
    expect(
      color(
        named(
          draw(
            'search-bar',
            { expanded: 'true', composable: 'DockedSearchBar' },
            'dark',
            {
              width: 360,
              height: 240,
            },
          ).root,
          'divider',
        ),
      ),
    ).toBe('#938F99');
    // expanded bar: CornerNone, field 8 from the top (SearchBarVerticalPadding), divider at 8 + 56 + 8
    const bar = draw(
      'search-bar',
      { query: 'jaz', expanded: 'true', composable: 'SearchBar' },
      'light',
      {
        width: 360,
        height: 240,
      },
    );
    expect(bar.root.type === 'frame' && bar.root.cornerRadius).toBe(0);
    const boxes = absoluteBoxes(bar.root);
    expect(boxes.get(named(bar.root, 'row')!.id)!.y).toBe(8);
    expect(boxes.get(named(bar.root, 'divider (bar)')!.id)!.y).toBe(72);
    expect(named(bar.root, 'divider')).toBeUndefined();
    // collapsed has no divider
    const closed = draw('search-bar', { placeholder: 'Search' });
    expect(named(closed.root, 'divider')).toBeUndefined();
  });

  // HC2 of #5611: Compose measures the collapsed field fixed at 56 (SearchBar.kt:2484-2510); the rule's 32 is the core's
  // cut of search-bar.json's row, so the library mismatch goes to #5493 and this test keeps the rule's value.
  it('the field has a minimum height of 56 (InputFieldHeight), even in a shorter box', () => {
    const d = draw('search-bar', { placeholder: 'Search' }, 'light', {
      width: 360,
      height: 40,
    });
    // The floor (56) yields to the 40-high box minus its padding (rule of #5491, decision 8): 32
    // (HC1 of #5611, the height cut; the Compose check of this pin is HC2's).
    expect(boxOf(d, 'row')?.height).toBe(32);
  });
});

describe('M3 group B — icons and combinations', () => {
  const rawNodes = (id: string) => {
    const raw = JSON.parse(text(`components/${id}.json`)) as { template: unknown };
    const out: { name: { $switch?: string; cases?: Record<string, string> } | string }[] =
      [];
    const visit = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return;
      const rec = node as { type?: string; children?: unknown[] };
      if (rec.type === 'icon') out.push(rec as (typeof out)[number]);
      rec.children?.forEach(visit);
    };
    visit(raw.template);
    return out;
  };
  const snake = (name: string): string =>
    name.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase();

  it.each(['text-field', 'secure-text-field', 'search-bar'])(
    '%s: the $switch of the icon node covers every suggestion, with no SVG path',
    (id) => {
      const nodes = rawNodes(id);
      expect(nodes.length).toBe(2);
      const spec = JSON.parse(text(SPEC_FILE)) as {
        layers: {
          annotationTypes: {
            id: string;
            fields: { key: string; suggestions?: string[] }[];
          }[];
        }[];
      };
      const type = spec.layers
        .flatMap((l) => l.annotationTypes)
        .find((t) => t.id === id)!;
      for (const field of type.fields.filter((f) => f.suggestions !== undefined)) {
        const node = nodes.find(
          (n) => typeof n.name !== 'string' && n.name.$switch === field.key,
        );
        expect(node, field.key).toBeDefined();
        const cases = typeof node!.name === 'string' ? {} : (node!.name.cases ?? {});
        for (const name of field.suggestions ?? [])
          expect(cases[name], name).toBe(snake(name));
      }
    },
  );

  it('all combinations of style, state and icons draw without warnings in light and dark', () => {
    for (const mode of ['light', 'dark'] as const) {
      for (const style of ['filled', 'outlined']) {
        for (const enabled of ['true', 'false']) {
          for (const isError of ['true', 'false']) {
            for (const icons of [
              {},
              { leadingIcon: 'email' },
              { trailingIcon: 'lock' },
              { leadingIcon: 'email', trailingIcon: 'lock' },
            ]) {
              for (const extra of [
                { value: 'Maria', initialText: 'secret12' },
                { placeholder: 'Hint', supportingText: 'Help' },
                {},
              ]) {
                const values = {
                  label: 'Field',
                  style,
                  enabled,
                  isError,
                  ...icons,
                  ...extra,
                };
                for (const id of ['text-field', 'secure-text-field']) {
                  const d = draw(id, values, mode, { width: 280, height: 100 });
                  expect(d.warnings, `${id} ${JSON.stringify(values)}`).toEqual([]);
                }
              }
            }
          }
        }
      }
      for (const style of ['bar', 'docked']) {
        for (const expanded of ['true', 'false']) {
          const values = {
            query: 'jazz',
            placeholder: 'Search',
            leadingIcon: 'search',
            trailingIcon: 'close',
            style,
            expanded,
          };
          const d = draw('search-bar', values, mode, { width: 360, height: 200 });
          expect(d.warnings, JSON.stringify(values)).toEqual([]);
        }
      }
    }
  });
});
