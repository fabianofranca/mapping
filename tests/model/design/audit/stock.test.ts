import { describe, expect, it } from 'vitest';
import type { ComponentDrawings, Project } from '../../../../src/model';
import { auditContainer } from '../../../../src/model/design/audit';
import { SCREEN_LIBRARIES } from '../../../support/screenLibraries';
import { drawingOf, sceneScreen, solid, text, type SceneSpec } from './scenes';

// The library's own drawing apart (stage #4002, phase D3, decisions 5 and 30): a finding an instance shares with its
// type's default drawing is reported once per type in `library`, not once per screen.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const FAINT = { fills: [solid('#f0f0f0')] };

/** The drawer of the stock project: every stock marking is drawn with `paint` and the given texts. */
function drawer(paint: SceneSpec['rootPaint'], sizes: readonly number[] = []) {
  return (p: Project): ComponentDrawings =>
    new Map(
      p.markings
        .filter((m) => m.id.startsWith('stock:'))
        .map((m) => [
          m.id,
          drawingOf(
            m.id,
            sizes.map((s, i) => text(`s${i}`, `Text ${s}`, { style: { fontSize: s } })),
            m.rect,
            new Map(),
            paint,
          ),
        ]),
    );
}

function run(
  specs: readonly SceneSpec[],
  checks: string[],
  drawStock?: (p: Project) => ComponentDrawings,
) {
  const built = sceneScreen(UI, specs);
  const audit = auditContainer(built.project, built.containerId, {
    drawings: built.drawings,
    catalog: built.catalog,
    checks,
    ...(drawStock === undefined ? {} : { drawStock }),
  });
  return { built, audit };
}

describe('the library apart', () => {
  it('reports a finding of the default drawing once per type, with the instance count', () => {
    const { audit } = run(
      [
        { key: 'a', children: [], rootPaint: FAINT },
        { key: 'b', children: [], rootPaint: FAINT },
      ],
      ['contrast-parts-low'],
      drawer(FAINT),
    );
    expect(audit.findings).toEqual([]);
    const entries = audit.library.entries ?? [];
    expect(entries).toHaveLength(1);
    expect(entries[0]!.instances).toBe(2);
    expect(entries[0]!.findings).toHaveLength(1);
    expect(entries[0]!.findings[0]!.check).toBe('contrast-parts-low');
    expect(entries[0]!.findings[0]!.severity).toBe('must');
  });

  it('keeps in findings an instance that changed what causes it', () => {
    const { built, audit } = run(
      [
        { key: 'a', children: [], rootPaint: FAINT },
        { key: 'b', children: [], rootPaint: { fills: [solid('#eaeaea')] } },
      ],
      ['contrast-parts-low'],
      drawer(FAINT),
    );
    expect(audit.findings.map((f) => f.markings)).toEqual([[built.ids.b]]);
    expect(audit.library.entries?.[0]?.instances).toBe(1);
  });

  it('does not separate anything without a drawer', () => {
    const { audit } = run(
      [{ key: 'a', children: [], rootPaint: FAINT }],
      ['contrast-parts-low'],
    );
    expect(audit.findings).toHaveLength(1);
    expect(audit.library.entries ?? []).toEqual([]);
  });

  it('does not count in typography.max-sizes the sizes that only the default drawing brings', () => {
    const sizes = [10, 12, 14, 16, 20, 24];
    const children = sizes.map((s, i) =>
      text(`t${i}`, `Text ${s}`, { style: { fontSize: s } }),
    );
    const specs: SceneSpec[] = [{ key: 'a', children }];
    const max = (a: { findings: readonly { rule: string }[] }) =>
      a.findings.filter((f) => f.rule === 'typography.max-sizes');
    expect(max(run(specs, ['type-scale']).audit)).toHaveLength(1);
    const { audit } = run(specs, ['type-scale'], drawer({}, [20]));
    expect(max(audit)).toEqual([]);
    expect(audit.library.entries?.[0]?.sizes).toEqual([20]);
  });
});
