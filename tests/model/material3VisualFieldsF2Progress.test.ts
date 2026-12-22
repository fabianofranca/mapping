// Stage #5492, F2 (decisions 45-48): the progress-indicator draws `color`, `colorCustom`, `strokeWidth` and `gapSize`
// like Compose's CircularProgressIndicator/LinearProgressIndicator; an empty field draws exactly as before.
import { describe, expect, it } from 'vitest';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import type { PathNode, SceneNode } from '../../src/model/components/scene';
import { plainTokens, solid } from '../support/material3Library';
import { draw, drawnPathPoints } from '../support/material3Ex6Fixture';
import type { Drawing, Mode, Values } from '../support/material3Ex6Fixture';

const HEX = '#1E88E5';
const tok = (name: string, mode: Mode = 'light'): string => {
  const value = plainTokens[name] as string | Record<Mode, string>;
  return typeof value === 'string' ? value : value[mode];
};
const circ = (values: Values = {}, mode: Mode = 'light'): Drawing =>
  draw(
    'progress-indicator',
    { composable: 'CircularProgressIndicator', ...values },
    mode,
  );
const lin = (values: Values = {}, mode: Mode = 'light'): Drawing =>
  draw('progress-indicator', { composable: 'LinearProgressIndicator', ...values }, mode);
const visible = (d: Drawing): SceneNode[] => [...walk(d.root)].filter((n) => n.visible);
const named = (d: Drawing, name: string): SceneNode[] =>
  visible(d).filter((n) => n.name === name);
const one = (d: Drawing, name: string): SceneNode => {
  const nodes = named(d, name);
  if (nodes.length === 0) throw new Error(`no visible "${name}"`);
  return nodes[0]!;
};
const box = (d: Drawing, n: SceneNode) => absoluteBoxes(d.root).get(n.id)!;
const strokeOf = (n: SceneNode) =>
  (n as { stroke?: { paints: never[]; width: number } }).stroke;
const strokeColor = (n: SceneNode): string | undefined =>
  solid(strokeOf(n)?.paints ?? []);
const fillColor = (n: SceneNode): string | undefined =>
  solid((n as unknown as { fills?: never[] }).fills ?? []);
const near = (a: number, b: number, eps = 0.01): boolean => Math.abs(a - b) <= eps;
/** Degrees from 12 o'clock, clockwise, of a point around the center (20, 20). */
const angleOf = (p: { x: number; y: number }): number =>
  ((((Math.atan2(p.x - 20, 20 - p.y) * 180) / Math.PI) % 360) + 360) % 360;

describe('progress-indicator F2: color and colorCustom', () => {
  it.each(['light', 'dark'] as const)(
    'circular, %s: the indicator follows color',
    (mode) => {
      const d = circ({ progress: 0.5, color: 'error' }, mode);
      expect(strokeColor(one(d, 'indicator'))).toBe(tok('error', mode));
      const full = circ({ progress: 1, color: 'tertiary' }, mode);
      expect(strokeColor(one(full, 'full ring'))).toBe(tok('tertiary', mode));
      const ind = circ({ color: 'custom', colorCustom: HEX }, mode);
      expect(strokeColor(one(ind, 'indeterminate indicator'))?.toLowerCase()).toBe(
        HEX.toLowerCase(),
      );
      const custom = circ({ progress: 0.5, color: 'custom', colorCustom: HEX }, mode);
      expect(strokeColor(one(custom, 'indicator'))?.toLowerCase()).toBe(
        HEX.toLowerCase(),
      );
    },
  );

  it.each(['light', 'dark'] as const)(
    'linear, %s: the bar, the indeterminate bar and the stop follow color',
    (mode) => {
      const d = lin({ progress: 0.5, color: 'error' }, mode);
      expect(fillColor(one(d, 'bar'))).toBe(tok('error', mode));
      expect(fillColor(one(d, 'stop'))).toBe(tok('error', mode));
      const ind = lin({ color: 'custom', colorCustom: HEX }, mode);
      expect(fillColor(one(ind, 'indeterminate bar'))?.toLowerCase()).toBe(
        HEX.toLowerCase(),
      );
    },
  );

  it('the track does not follow color', () => {
    const d = lin({ progress: 0.5, color: 'error' });
    expect(fillColor(one(d, 'segment'))).toBe(tok('secondary-container'));
  });
});

describe('progress-indicator F2: strokeWidth', () => {
  it.each([2, 4, 8])('circular: stroke width %s with the arc inside the 40 box', (sw) => {
    const d = circ({ progress: 0.5, strokeWidth: sw });
    for (const name of ['indicator', 'arc track']) {
      const n = one(d, name) as PathNode;
      expect(strokeOf(n)?.width, name).toBe(sw);
      const pts = drawnPathPoints(n)!;
      for (const p of pts) {
        expect(near(Math.hypot(p.x - 20, p.y - 20), 20 - sw / 2), name).toBe(true);
      }
    }
    expect(
      strokeOf(one(circ({ progress: 0, strokeWidth: sw }), 'full track'))?.width,
    ).toBe(sw);
    expect(
      strokeOf(one(circ({ progress: 1, strokeWidth: sw }), 'full ring'))?.width,
    ).toBe(sw);
    const ind = one(circ({ strokeWidth: sw }), 'indeterminate indicator') as PathNode;
    expect(strokeOf(ind)?.width).toBe(sw);
    for (const p of drawnPathPoints(ind)!) {
      expect(near(Math.hypot(p.x - 20, p.y - 20), 20 - sw / 2, 0.05)).toBe(true);
    }
  });

  it.each([2, 4, 8])('linear: bar and track height %s', (sw) => {
    const d = lin({ progress: 0.5, strokeWidth: sw });
    expect(box(d, one(d, 'bar')).height).toBe(sw);
    expect(box(d, one(d, 'segment')).height).toBe(sw);
    const ind = lin({ strokeWidth: sw });
    expect(box(ind, one(ind, 'indeterminate bar')).height).toBe(sw);
    expect(box(ind, one(ind, 'segment before')).height).toBe(sw);
  });
});

describe('progress-indicator F2: gapSize', () => {
  it.each([0, 4, 10])(
    'linear, %s dp: gap between the bar end and the track segment',
    (gap) => {
      for (const strokeCap of ['Round', 'Butt', 'Square']) {
        const d = lin({ progress: 0.5, gapSize: gap, strokeCap });
        const bar = box(d, one(d, 'bar'));
        const seg = box(d, one(d, 'segment'));
        expect(near(seg.x - (bar.x + bar.width), gap), `${strokeCap}`).toBe(true);
        const ind = lin({ gapSize: gap, strokeCap });
        const b = box(ind, one(ind, 'indeterminate bar'));
        const before = box(ind, one(ind, 'segment before'));
        expect(near(b.x - (before.x + before.width), gap), `${strokeCap} indet`).toBe(
          true,
        );
      }
    },
  );

  it.each([0, 4, 10])(
    'circular, %s dp: sweep between the indicator end and the track start',
    (gap) => {
      const p = 0.5;
      const d = circ({ progress: p, gapSize: gap });
      const ind = drawnPathPoints(one(d, 'indicator') as PathNode)!;
      const track = drawnPathPoints(one(d, 'arc track') as PathNode)!;
      const expected = ((gap + 4) / (Math.PI * 40)) * 360;
      const delta = (angleOf(track[0]!) - angleOf(ind[1]!) + 360) % 360;
      expect(near(delta, expected, 0.05)).toBe(true);
    },
  );
});

describe('progress-indicator F2: empty fields draw as before', () => {
  const baseline = (
    shape: string,
    progress: unknown,
    cap: string,
    track: string,
    mode: Mode,
  ) =>
    draw(
      'progress-indicator',
      {
        shape,
        strokeCap: cap,
        trackColor: track,
        ...(progress === undefined ? {} : { progress }),
      } as Values,
      mode,
    );
  it('drawing with the four fields empty equals drawing with them set to the defaults', () => {
    for (const shape of ['circular', 'linear'])
      for (const progress of [undefined, 0, 0.25, 0.5, 0.99, 1])
        for (const cap of ['Round', 'Butt', 'Square'])
          for (const track of ['secondaryContainer', 'error', 'primary'])
            for (const mode of ['light', 'dark'] as const) {
              const empty = baseline(shape, progress, cap, track, mode);
              const set = draw(
                'progress-indicator',
                {
                  shape,
                  strokeCap: cap,
                  trackColor: track,
                  color: 'primary',
                  strokeWidth: 4,
                  gapSize: 4,
                  ...(progress === undefined ? {} : { progress }),
                } as Values,
                mode,
              );
              const key = `${shape} ${progress} ${cap} ${track} ${mode}`;
              const a = [...walk(empty.root)].filter((n) => n.visible);
              const b = [...walk(set.root)].filter((n) => n.visible);
              expect(
                b.map((n) => n.name),
                key,
              ).toEqual(a.map((n) => n.name));
              expect(
                a.map((n) => absoluteBoxes(empty.root).get(n.id)),
                key,
              ).toEqual(b.map((n) => absoluteBoxes(set.root).get(n.id)));
              for (const [i, n] of a.entries()) {
                const m = b[i]!;
                expect(strokeColor(m), key).toBe(strokeColor(n));
                expect(fillColor(m), key).toBe(fillColor(n));
                if (n.type === 'path' && n.name !== 'indeterminate indicator') {
                  expect(
                    near(
                      (m as PathNode).rotation ?? 0,
                      (n as PathNode).rotation ?? 0,
                      1e-6,
                    ),
                    key,
                  ).toBe(true);
                  const nums = (d: string) => (d.match(/-?\d+\.?\d*/g) ?? []).map(Number);
                  nums((m as PathNode).d).forEach((v, k) =>
                    expect(near(v, nums((n as PathNode).d)[k]!, 1e-5), key).toBe(true),
                  );
                }
              }
            }
  });
});
