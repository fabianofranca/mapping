import { describe, expect, it } from 'vitest';
import type { ComponentDrawings, Project } from '../../../../src/model';
import { auditContainer } from '../../../../src/model/design/audit';
import { valuesWithoutColors } from '../../../../src/model/design/audit/stock';
import { SCREEN_LIBRARIES } from '../../../support/screenLibraries';
import { drawingOf, sceneScreen, solid, text, type SceneSpec } from './scenes';
import type { Rect } from '../../../../src/model';

// A finding the same instance drawn alone also has is the library's (stage #5441, decision 24): it leaves the
// project's answers. What the agent typed (a free color) and what the screen puts behind it stay.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const FAINT_STROKE = {
  fills: [solid('#ffffff')],
  stroke: { paints: [solid('#e0e0e0')], width: 1 },
} as never;
const DARK = '#222222';

/** A project whose button type also declares a `color` field, set on the i-th instance from `colors[i]`. */
const withColorField =
  (colors: readonly (string | undefined)[] = []) =>
  (project: Project): Project => {
    const typed = project.annotations.filter((a) => a.type !== null);
    const p: Project = {
      ...project,
      annotations: project.annotations.map((a) => {
        const color = colors[typed.indexOf(a)];
        return color === undefined ? a : { ...a, values: { ...a.values, color } };
      }),
    };
    return withField(p);
  };

const withField = (p: Project): Project => ({
  ...p,
  specializations: p.specializations.map((s) => ({
    ...s,
    spec:
      s.spec === null
        ? null
        : {
            ...s.spec,
            layers: s.spec.layers.map((l) => ({
              ...l,
              annotationTypes: l.annotationTypes.map((t) =>
                t.id === 'button'
                  ? { ...t, fields: [...t.fields, { key: 'color', type: 'color' }] }
                  : t,
              ),
            })),
          },
  })),
});

/** The alone drawer: each copy is drawn from its own values (an outlined style, a free color). */
function drawer(counter?: { drawn: number }) {
  return (p: Project): ComponentDrawings => {
    const out = new Map<string, ReturnType<typeof drawingOf>>();
    for (const m of p.markings.filter((x) => x.id.startsWith('stock:'))) {
      if (counter !== undefined) counter.drawn += 1;
      const values = p.annotations.find((a) => a.markingId === m.id)?.values ?? {};
      const color = typeof values.color === 'string' ? values.color : undefined;
      out.set(
        m.id,
        drawingOf(
          m.id,
          values.variant === 'ghost'
            ? [text('small', 'Trailing', { style: { fontSize: 11 } })]
            : color === undefined
              ? []
              : [text('t', 'Label', { style: { fontSize: 14 }, fills: [solid(color)] })],
          m.rect,
          new Map(),
          values.variant === 'secondary' ? FAINT_STROKE : { fills: [solid('#ffffff')] },
        ),
      );
    }
    return out;
  };
}

function run(
  specs: readonly SceneSpec[],
  checks: string[],
  background = '#ffffff',
  colors: readonly (string | undefined)[] = [],
) {
  const built = sceneScreen(UI, specs, { background, project: withColorField(colors) });
  return {
    built,
    audit: auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
      catalog: built.catalog,
      checks,
      drawStock: drawer(),
    }),
  };
}

describe('the instance drawn alone', () => {
  it('drops the finding of an outlined button the library draws with a faint border', () => {
    const { audit } = run(
      [
        {
          key: 'a',
          children: [],
          rootPaint: FAINT_STROKE,
          values: { variant: 'secondary' },
        },
      ],
      ['contrast-parts-low'],
    );
    expect(audit.findings).toEqual([]);
  });

  it('drops the finding of a trailing text the library draws small', () => {
    const small = [text('small', 'Trailing', { style: { fontSize: 11 } })];
    const lone = run([{ key: 'a', children: small }], ['type-scale']);
    const { audit } = run(
      [{ key: 'a', children: small, values: { variant: 'ghost' } }],
      ['type-scale'],
    );
    expect(audit.findings).toEqual([]);
    expect(lone.audit.findings.length).toBeGreaterThan(0);
  });

  it('keeps the finding of a free color the agent typed', () => {
    const { built, audit } = run(
      [
        {
          key: 'a',
          children: [
            text('t', 'Label', { style: { fontSize: 14 }, fills: [solid('#cccccc')] }),
          ],
        },
      ],
      ['contrast-low'],
      '#ffffff',
      ['#cccccc'],
    );
    expect(audit.findings.map((f) => f.markings)).toEqual([[built.ids.a]]);
  });

  it('drops a finding the instance drawn alone also has in another drawing mode', () => {
    // The library draws this text pale in `dark` only: the screen and the copy alone both fail there, so it is the library's.
    const pale = (id: string, rect: Rect) =>
      drawingOf(
        id,
        [text('t', 'fixed', { style: { fontSize: 14 }, fills: [solid('#938f99')] })],
        rect,
      );
    const built = sceneScreen(UI, [
      {
        key: 'a',
        children: [
          text('t', 'fixed', { style: { fontSize: 14 }, fills: [solid('#000000')] }),
        ],
      },
    ]);
    const rectOf = (p: Project, id: string) => p.markings.find((m) => m.id === id)!.rect;
    const darkOf = (p: Project) =>
      new Map(
        p.markings
          .filter((m) => m.id === built.ids.a || m.id.startsWith('stock:'))
          .map((m) => [m.id, pale(m.id, rectOf(p, m.id))]),
      );
    const audit = auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
      catalog: built.catalog,
      checks: ['contrast-low'],
      modes: [{ mode: { theme: 'dark' }, drawings: darkOf(built.project) }],
      drawStock: (p, mode) => {
        const out = new Map<string, ReturnType<typeof drawingOf>>();
        for (const m of p.markings.filter((x) => x.id.startsWith('stock:')))
          out.set(
            m.id,
            mode?.theme === 'dark'
              ? pale(m.id, m.rect)
              : drawingOf(
                  m.id,
                  [
                    text('t', 'fixed', {
                      style: { fontSize: 14 },
                      fills: [solid('#000000')],
                    }),
                  ],
                  m.rect,
                ),
          );
        return out;
      },
    });
    expect(audit.findings).toEqual([]);
  });

  it('keeps a contrast the screen background causes', () => {
    const { built, audit } = run(
      [
        {
          key: 'a',
          children: [
            text('t', 'Label', { style: { fontSize: 14 }, fills: [solid('#333333')] }),
          ],
        },
      ],
      ['contrast-low'],
      DARK,
    );
    expect(audit.findings.map((f) => f.markings)).toEqual([[built.ids.a]]);
  });

  it('draws one copy per (type, values without color) and only for an instance a finding names', () => {
    const counter = { drawn: 0 };
    const specs: SceneSpec[] = [
      {
        key: 'a',
        children: [],
        rootPaint: FAINT_STROKE,
        values: { variant: 'secondary' },
      },
      {
        key: 'b',
        children: [],
        rootPaint: FAINT_STROKE,
        values: { variant: 'secondary' },
      },
      { key: 'c', children: [] },
    ];
    const built = sceneScreen(UI, specs, {
      project: withColorField(['#111111', '#222222', undefined]),
    });
    auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
      catalog: built.catalog,
      checks: ['contrast-parts-low'],
      drawStock: drawer(counter),
    });
    expect(counter.drawn).toBe(1);
  });
});

describe('valuesWithoutColors', () => {
  const fields = [
    { key: 'color', type: 'color' },
    { key: 'label', type: 'string' },
    {
      key: 'rows',
      type: 'table',
      columns: [
        { key: 'tint', type: 'color' },
        { key: 'name', type: 'string' },
      ],
    },
  ] as never;

  it('removes the color fields at the top level and in table columns', () => {
    expect(
      valuesWithoutColors(fields, {
        color: '#fff',
        label: 'x',
        rows: [{ _id: 'r1', tint: '#000', name: 'n' }],
      }),
    ).toEqual({ label: 'x', rows: [{ _id: 'r1', name: 'n' }] });
  });
});
