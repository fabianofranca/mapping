// Helpers for the Material 3 named-values parity test (stage #1905, LA1): every example of the 50 types, in light
// and dark, drawn at the type's own size, as text lines. The fixture tests/fixtures/material3-named-values-before.json
// was recorded from the package before the type-scale and elevation composites; the test compares the scenes after the
// change with it (no tolerance).
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { resolveTokens } from '../../src/model/components/tokens';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import type {
  PathNode,
  Shadow,
  SceneNode,
  TextNode,
} from '../../src/model/components/scene';
import { drawIn, files, solid, spec, types } from './material3Library';

export type Mode = 'light' | 'dark';
export const MODES: readonly Mode[] = ['light', 'dark'];

/** The fixture's line format: the same columns as material3-ex6-v1.json, plus the resolved font and shadow list. */
export const LINE_FORMAT = 't|n|x,y,w,h|fill|opacity|text|d|font|shadows';

const catalog = buildCatalog(files);

const num = (n: number): string => String(Math.round(n * 1000) / 1000);

function fontOf(node: SceneNode): string {
  if (node.type !== 'text') return '';
  const s = (node as TextNode).style;
  return [
    s.fontFamily,
    num(s.fontSize),
    num(s.fontWeight),
    num(s.lineHeight ?? -1),
    num(s.letterSpacing ?? 0),
  ].join(',');
}

function shadowOf(s: Shadow): string {
  return `${s.color}:${num(s.offset.x)},${num(s.offset.y)},${num(s.blur)},${num(s.spread ?? 0)}${s.inner === true ? ',inner' : ''}`;
}

/** The visible nodes of a drawn example as `t|n|x,y,w,h|fill|opacity|text|d|font|shadows` lines. */
export function sceneLines(
  id: string,
  values: Parameters<typeof drawIn>[2],
  mode: Mode,
): string[] {
  const drawing = drawIn(catalog, findEntry(catalog, id)!, values, mode);
  const boxes = absoluteBoxes(drawing.root);
  return [...walk(drawing.root)]
    .filter((n: SceneNode) => n.visible)
    .map((n) => {
      const b = boxes.get(n.id)!;
      const fill = solid(n.fills) ?? '';
      const opacity = n.opacity === 1 ? '' : num(n.opacity);
      const text = n.type === 'text' ? (n as TextNode).text : '';
      const d = n.type === 'path' ? (n as PathNode).d : '';
      return [
        n.type,
        n.name,
        [b.x, b.y, b.width, b.height].map(num).join(','),
        fill,
        opacity,
        text,
        d,
        fontOf(n),
        n.effects.map(shadowOf).join(';'),
      ].join('|');
    });
}

/** Every example of every type, in both modes: key → the example's scene lines. */
export function allScenes(): Record<
  string,
  { id: string; example: string; mode: Mode; values: unknown; nodes: string[] }
> {
  const out: Record<
    string,
    { id: string; example: string; mode: Mode; values: unknown; nodes: string[] }
  > = {};
  // the arrow-only Transition type has no component to draw
  for (const t of types.filter((type) => type.component !== undefined)) {
    (t.examples ?? []).forEach((ex, i) => {
      for (const mode of MODES) {
        const values = ex.values ?? {};
        out[`${t.id}-ex${i}-${mode}`] = {
          id: t.id,
          example: ex.name,
          mode,
          values,
          nodes: sceneLines(t.id, values as Parameters<typeof drawIn>[2], mode),
        };
      }
    });
  }
  return out;
}

/** The token table of the package in a mode (scalars by name, each composite field as `name.field`). */
export function resolvedTokens(mode: Mode): Readonly<Record<string, string | number>> {
  return resolveTokens(spec.tokens, {}, mode);
}
