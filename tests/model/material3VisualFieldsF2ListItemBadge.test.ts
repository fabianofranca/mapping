// Stage #5492, phase F2 (decisions 45-48): the `list-item` and `badge` visual fields draw like Compose when filled and
// change nothing when empty.
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { walk } from '../../src/model/components/scene';
import type { PathNode, SceneNode, TextNode } from '../../src/model/components/scene';
import { drawIn, plainTokens, solid } from '../support/material3Library';
import { files } from '../support/material3Library';

type Mode = 'light' | 'dark';
const MODES: Mode[] = ['light', 'dark'];
const tokens = plainTokens as Record<string, Record<Mode, string> | number | string>;
const color = (name: string, mode: Mode): string =>
  (tokens[name] as Record<Mode, string>)[mode];
const number = (name: string): number => tokens[name] as number;

const catalog = buildCatalog(files);
const draw = (id: string, values: Record<string, unknown>, mode: Mode) =>
  drawIn(catalog, findEntry(catalog, id)!, values as Record<string, string>, mode);
const named = (root: SceneNode, name: string): SceneNode | undefined => {
  for (const node of walk(root)) if (node.name === name && node.visible) return node;
  return undefined;
};
const iconColor = (root: SceneNode, name: string): string | undefined => {
  const node = named(root, name);
  const path = node && [...walk(node)].find((n): n is PathNode => n.type === 'path');
  return path === undefined ? undefined : solid(path.fills);
};
const textColor = (root: SceneNode, name: string): string | undefined => {
  const node = named(root, name) as TextNode | undefined;
  return node === undefined ? undefined : solid(node.fills);
};
const composeOpacity = (dp: number): number => (4.5 * Math.log(dp + 1) + 2) / 100;

const FULL = {
  headlineContent: 'Ana Souza',
  overlineContent: 'Overline',
  supportingContent: 'Shall we get lunch?',
  leadingContentIcon: 'person',
  trailingContentText: '12:30',
  trailingContentIcon: 'star',
};

describe('list-item: filled color fields draw the role', () => {
  for (const mode of MODES) {
    it(`containerColor fills the item (${mode})`, () => {
      const d = draw('list-item', { ...FULL, containerColor: 'tertiaryContainer' }, mode);
      expect(solid(d.root.fills)).toBe(color('tertiary-container', mode));
    });
    it(`headlineColor, overlineColor and supportingColor color the texts (${mode})`, () => {
      const d = draw(
        'list-item',
        {
          ...FULL,
          headlineColor: 'primary',
          overlineColor: 'error',
          supportingColor: 'secondary',
        },
        mode,
      );
      expect(textColor(d.root, 'title')).toBe(color('primary', mode));
      expect(textColor(d.root, 'overline')).toBe(color('error', mode));
      expect(textColor(d.root, 'supporting')).toBe(color('secondary', mode));
    });
    it(`leadingIconColor colors the leading icon (${mode})`, () => {
      const d = draw('list-item', { ...FULL, leadingIconColor: 'tertiary' }, mode);
      expect(iconColor(d.root, 'person')).toBe(color('tertiary', mode));
    });
    it(`trailingIconColor colors the trailing icon and the trailing text (${mode})`, () => {
      const d = draw('list-item', { ...FULL, trailingIconColor: 'outline' }, mode);
      expect(iconColor(d.root, 'star')).toBe(color('outline', mode));
      expect(textColor(d.root, 'trailing content')).toBe(color('outline', mode));
    });
  }
});

describe('list-item: tonalElevation', () => {
  const overlay = (values: Record<string, unknown>, mode: Mode = 'light') => {
    const d = draw('list-item', { ...FULL, ...values }, mode);
    return named(d.root, 'tonal elevation');
  };
  for (const dp of [1, 3, 8]) {
    it(`${dp} dp draws surface-tint at Compose's opacity, over the surface`, () => {
      for (const mode of MODES) {
        const node = overlay({ tonalElevation: dp }, mode)!;
        expect(node.opacity).toBeCloseTo(composeOpacity(dp), 4);
        expect(solid(node.fills)).toBe(color('surface-tint', mode));
        expect(
          overlay({ tonalElevation: dp, containerColor: 'surface' }, mode),
        ).toBeDefined();
      }
    });
  }
  it('a container color other than surface draws none', () => {
    expect(overlay({ tonalElevation: 3, containerColor: 'primary' })).toBeUndefined();
  });
  it('empty or 0 draws none', () => {
    expect(overlay({})).toBeUndefined();
    expect(overlay({ tonalElevation: 0 })).toBeUndefined();
  });
});

describe('list-item: shadowElevation', () => {
  const LEVELS: [number, number][] = [
    [1, 1],
    [2, 2],
    [3, 2],
    [4, 3],
    [6, 3],
    [7, 4],
    [9, 4],
    [10, 5],
    [14, 5],
  ];
  const levelNodes = (d: ReturnType<typeof draw>) =>
    [...walk(d.root)].filter((n) => /^shadow level \d$/.test(n.name) && n.visible);
  for (const [dp, level] of LEVELS) {
    it(`${dp} dp draws only level ${level}`, () => {
      for (const mode of MODES) {
        const d = draw('list-item', { ...FULL, shadowElevation: dp }, mode);
        const nodes = levelNodes(d);
        expect(nodes.map((n) => n.name)).toEqual([`shadow level ${level}`]);
        const [point, ambient] = nodes[0]!.effects;
        expect(point?.blur).toBe(number(`elevation-${level}-point.blur`));
        expect(point?.offset.y).toBe(number(`elevation-${level}-point.y`));
        expect(ambient?.blur).toBe(number(`elevation-${level}-ambient.blur`));
        expect(ambient?.offset.y).toBe(number(`elevation-${level}-ambient.y`));
      }
    });
  }
  it('0 draws none and replaces the dragged shadow', () => {
    const d = draw(
      'list-item',
      { ...FULL, shadowElevation: 0, interaction: 'dragged' },
      'light',
    );
    expect(levelNodes(d)).toEqual([]);
    expect(d.root.effects).toEqual([]);
  });
  it('filled replaces the dragged shadow (no double drawing)', () => {
    const d = draw(
      'list-item',
      { ...FULL, shadowElevation: 6, interaction: 'dragged' },
      'light',
    );
    expect(d.root.effects).toEqual([]);
    expect(levelNodes(d)).toHaveLength(1);
  });
  it('the shadow rect carries the container color', () => {
    const d = draw(
      'list-item',
      { ...FULL, shadowElevation: 3, containerColor: 'primary' },
      'light',
    );
    expect(solid(levelNodes(d)[0]!.fills)).toBe(color('primary', 'light'));
  });
});

describe('list-item: empty fields draw as today', () => {
  for (const mode of MODES) {
    for (const interaction of ['none', 'hovered', 'focused', 'pressed', 'dragged']) {
      it(`${mode} / ${interaction}: tokens, no tonal, no level shadow`, () => {
        const d = draw('list-item', { ...FULL, interaction }, mode);
        expect(solid(d.root.fills)).toBe(color('surface', mode));
        expect(textColor(d.root, 'title')).toBe(color('on-surface', mode));
        expect(textColor(d.root, 'overline')).toBe(color('on-surface-variant', mode));
        expect(textColor(d.root, 'supporting')).toBe(color('on-surface-variant', mode));
        expect(textColor(d.root, 'trailing content')).toBe(
          color('on-surface-variant', mode),
        );
        expect(iconColor(d.root, 'person')).toBe(color('on-surface-variant', mode));
        expect(iconColor(d.root, 'star')).toBe(color('on-surface-variant', mode));
        expect(named(d.root, 'tonal elevation')).toBeUndefined();
        expect(
          [...walk(d.root)].some((n) => /^shadow level/.test(n.name) && n.visible),
        ).toBe(false);
        const visibleShadows = d.root.effects.filter(
          (e) => e.color !== 'none' && e.color !== undefined,
        );
        expect(visibleShadows.length > 0).toBe(interaction === 'dragged');
      });
    }
  }
});

describe('badge: container and content colors', () => {
  // B2: `style` is gone; a badge with `content` is the counter, one without is the dot.
  const styles = ['small', 'large'];
  const content = (style: string) => (style === 'large' ? { content: '3' } : {});
  for (const mode of MODES) {
    for (const style of styles) {
      const shape = style === 'large' ? 'counter' : 'dot';
      it(`containerColor fills the ${shape} (${mode})`, () => {
        const d = draw('badge', { ...content(style), containerColor: 'primary' }, mode);
        expect(solid(named(d.root, shape)!.fills)).toBe(color('primary', mode));
      });
      it(`containerColor custom reads containerColorCustom (${shape}, ${mode})`, () => {
        const d = draw(
          'badge',
          {
            ...content(style),
            containerColor: 'custom',
            containerColorCustom: '#1E88E5',
          },
          mode,
        );
        expect(solid(named(d.root, shape)!.fills)?.toUpperCase()).toBe('#1E88E5');
      });
    }
    it(`contentColor colors the number (${mode})`, () => {
      const d = draw('badge', { content: '3', contentColor: 'tertiary' }, mode);
      expect(textColor(d.root, 'number')).toBe(color('tertiary', mode));
    });
    it(`contentColor custom reads contentColorCustom (${mode})`, () => {
      const d = draw(
        'badge',
        {
          content: '3',
          contentColor: 'custom',
          contentColorCustom: '#43A047',
        },
        mode,
      );
      expect(textColor(d.root, 'number')?.toUpperCase()).toBe('#43A047');
    });
    it(`a filled container with no content color gives the matching on- role (${mode})`, () => {
      const pairs: [string, string][] = [
        ['primary', 'on-primary'],
        ['secondaryContainer', 'on-secondary-container'],
        ['error', 'on-error'],
        ['errorContainer', 'on-error-container'],
        ['surfaceVariant', 'on-surface-variant'],
        ['inverseSurface', 'inverse-on-surface'],
        ['background', 'on-background'],
        ['outline', 'on-surface'],
        ['surfaceContainerHigh', 'on-surface'],
        ['custom', 'on-surface'],
      ];
      for (const [role, on] of pairs) {
        const d = draw(
          'badge',
          {
            content: '3',
            containerColor: role,
            containerColorCustom: '#1E88E5',
          },
          mode,
        );
        expect(textColor(d.root, 'number'), role).toBe(color(on, mode));
      }
    });
    it(`a filled content color wins over the container pair (${mode})`, () => {
      const d = draw(
        'badge',
        {
          content: '3',
          containerColor: 'primary',
          contentColor: 'tertiary',
        },
        mode,
      );
      expect(textColor(d.root, 'number')).toBe(color('tertiary', mode));
    });
    it(`empty fields keep error / on-error (${mode})`, () => {
      const large = draw('badge', { content: '3' }, mode);
      expect(solid(named(large.root, 'counter')!.fills)).toBe(color('error', mode));
      expect(textColor(large.root, 'number')).toBe(color('on-error', mode));
      const small = draw('badge', {}, mode);
      expect(solid(named(small.root, 'dot')!.fills)).toBe(color('error', mode));
    });
  }
});
