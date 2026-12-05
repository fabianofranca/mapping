import { describe, expect, it } from 'vitest';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { auditFixture, runFixture } from './designAuditSupport';

// The design audit on the fixture screens of the shared libraries (stage #3587, decision 27): the nine checks of the
// stage and the three accessibility codes.

const ACCESSIBILITY_CODES = [
  'touch-target-small',
  'touch-target-overlap',
  'accessible-label-missing',
];
const SPACING_CODES = [
  'spacing-off-scale',
  'spacing-inconsistent',
  'spacing-proximity',
  'edge-crowded',
] as const;
const GEOMETRY_CODES = [
  ...SPACING_CODES,
  'alignment-near-miss',
  'primary-action-count',
] as const;
const TEXT_CODES = ['contrast-low', 'text-too-small', 'type-scale'] as const;
const DESIGN_CODES = [...GEOMETRY_CODES, ...TEXT_CODES] as const;

const countByCheck = (findings: readonly { check: string }[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const f of findings) counts[f.check] = (counts[f.check] ?? 0) + 1;
  return counts;
};

const KNOWN_CODES = [...ACCESSIBILITY_CODES, ...DESIGN_CODES];

describe.each(SCREEN_LIBRARIES)(
  'the design audit on the fixture screens of $id',
  (lib: ScreenLibrary) => {
    it('Team audits with no error, picks the library and gives only known codes', async () => {
      const containers = await auditFixture(lib, lib.screens.team);
      expect(containers).toHaveLength(4);
      for (const { containerId, audit } of containers) {
        expect(audit.library.spec, containerId).toBe(lib.id);
        expect(
          audit.findings.every((f) => KNOWN_CODES.includes(f.check)),
          JSON.stringify(audit.findings),
        ).toBe(true);
        expect(audit.skipped.every((s) => s.reason !== 'no-instances')).toBe(true);
      }
    });

    it('Team has no accessibility finding on any of its screens', async () => {
      for (const { audit } of await auditFixture(lib, lib.screens.team)) {
        expect(
          audit.findings.filter((f) => ACCESSIBILITY_CODES.includes(f.check)),
        ).toEqual([]);
      }
    });
  },
);

const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const blocks = SCREEN_LIBRARIES.find((l) => l.id === 'blocks')!;

describe('the clean Team of the rich library', () => {
  it.each([
    ['light', { theme: 'light' }, [{ theme: 'dark' }]],
    ['dark', { theme: 'dark' }, [{ theme: 'light' }]],
  ])(
    'gives no finding of the nine checks in %s, reading the drawings of both modes',
    async (_name, mode, other) => {
      const { containers } = await runFixture(
        ui,
        ui.screens.team,
        undefined,
        mode,
        other,
      );
      expect(containers).toHaveLength(4);
      for (const { name, audit } of containers) {
        expect(
          audit.findings.filter((f) => KNOWN_CODES.includes(f.check)),
          name,
        ).toEqual([]);
        expect(audit.skipped, name).toEqual([]);
      }
    },
  );
});

// The Team of `blocks` is pinned as observed, each finding read and judged right: the library's components
// carry a literal 8-unit padding and the pane is 1280 units wide, where the default screen margin is 24, so
// every part that spans the pane is crowded on its two sides and the `action` on its left side; the `stack` of
// entries has 6 inside and 8 outside, 1.33 times and below the ratio of 1.5.
describe('the Team of the bare library, as observed', () => {
  it('gives edge-crowded findings at 8 units from a 24-unit default margin and one proximity finding', async () => {
    const { containers } = await runFixture(blocks, blocks.screens.team, [
      ...SPACING_CODES,
    ]);
    expect(containers.map((c) => countByCheck(c.audit.findings))).toEqual([
      { 'spacing-proximity': 1, 'edge-crowded': 7 },
      { 'edge-crowded': 5 },
      { 'edge-crowded': 6 },
      { 'edge-crowded': 5 },
    ]);
    for (const { audit } of containers) {
      for (const f of audit.findings.filter((x) => x.check === 'edge-crowded')) {
        expect(f.measured).toMatchObject({ distance: 8 });
        expect(f.expected).toEqual({ margin: 24 });
        expect(f.basis).toBe('default');
      }
    }
    const [main] = containers;
    const proximity = main!.audit.findings.find((f) => f.check === 'spacing-proximity');
    expect(proximity!.measured).toEqual({ inside: 6, outside: 8, ratio: 1.33 });
    expect(proximity!.expected).toEqual({ minRatio: 1.5 });
  });
});

// The text checks on the Team of `blocks`, pinned as observed and read: the library draws its secondary text
// (`input` caption, `entry` detail) at 10 units in a literal gray (#6b7280), below the 12 the guide asks for and at
// 4.35:1 on the screen's #f2f3f5 (below 4.5); and the outlined `action` of the error state is a literal blue (#2d6cdf)
// at 4.38:1 on the same gray. Both are what a library that declares nothing deserves, not a defect of the check or of
// the fixture. The sizes it draws are 10, 12, 15 and 16, four, so `type-scale` counts nothing and its role part is
// skipped with `unknown-input`.
describe('the Team of the bare library and the text checks', () => {
  it('gives the contrast and size findings of its small gray text and nothing for the type scale', async () => {
    const { containers, project } = await runFixture(blocks, blocks.screens.team, [
      ...TEXT_CODES,
    ]);
    expect(containers.map((c) => countByCheck(c.audit.findings))).toEqual([
      { 'contrast-low': 4, 'text-too-small': 4 },
      {},
      { 'contrast-low': 1, 'text-too-small': 1 },
      { 'contrast-low': 1 },
    ]);
    const samples = (i: number, check: string): unknown[] =>
      containers[i]!.audit.findings.filter((f) => f.check === check).map(
        (f) => (f.measured as { sample: string }).sample,
      );
    expect(samples(0, 'text-too-small')).toEqual([
      'Search',
      'Owner',
      'Designer',
      'Engineer',
    ]);
    expect(samples(2, 'text-too-small')).toEqual(['Search']);
    expect(samples(3, 'contrast-low')).toEqual(['Try again']);
    for (const f of containers[0]!.audit.findings.filter(
      (x) => x.check === 'contrast-low',
    )) {
      expect(f.measured).toMatchObject({
        ratio: 4.35,
        text: '#6b7280',
        background: '#f2f3f5',
      });
      expect(f.expected).toEqual({ min: 4.5 });
      expect(f.severity).toBe('must');
    }
    expect(containers[3]!.audit.findings[0]!.measured).toMatchObject({
      ratio: 4.38,
      text: '#2d6cdf',
    });
    for (const f of containers[0]!.audit.findings.filter(
      (x) => x.check === 'text-too-small',
    )) {
      expect(f.measured).toMatchObject({ size: 10 });
      expect(f.expected).toEqual({ min: 12 });
    }
    for (const { audit, name } of containers) {
      expect(
        audit.skipped.map((s) => `${s.check}:${s.rule}:${s.reason}`),
        name,
      ).toEqual(['type-scale:typography.roles-only:unknown-input']);
      expect(audit.skipped[0]!.inputs).toEqual(['typography.roles']);
    }
    expect(project.containers.length).toBeGreaterThan(0);
  });
});

describe('the Team of the bare library and the new checks', () => {
  it('gives no alignment or primary-action finding, and its actions come from the inference', async () => {
    const { containers } = await runFixture(blocks, blocks.screens.team, [
      'alignment-near-miss',
      'primary-action-count',
    ]);
    for (const { name, audit } of containers) {
      expect(audit.findings, name).toEqual([]);
      expect(audit.skipped, name).toEqual([]);
    }
  });
});

describe.each(SCREEN_LIBRARIES)('the design batch of $id', (lib: ScreenLibrary) => {
  const file = lib.screens.design;

  it('gives exactly one finding of each of the six checks, on the markings its group holds', async () => {
    const { containers, project } = await runFixture(lib, file, [...GEOMETRY_CODES]);
    expect(containers).toHaveLength(lib.id === 'ui' ? 2 : 3);
    const { audit } = containers[0]!;
    expect(containers[0]!.name).toBe('Team \u2014 spacing');
    expect(audit.library.spec).toBe(lib.id);
    expect(audit.skipped).toEqual([]);
    expect(countByCheck(audit.findings)).toEqual({
      'spacing-off-scale': 1,
      'spacing-inconsistent': 1,
      'spacing-proximity': 1,
      'edge-crowded': 1,
      'alignment-near-miss': 1,
      'primary-action-count': 1,
    });
    const labelOf = (id: string): string | undefined => {
      const a = project.annotations.find((x) => x.markingId === id);
      const value = a?.values?.label ?? a?.values?.caption;
      return typeof value === 'string' ? value : undefined;
    };
    const by = (check: string): string[] =>
      audit.findings
        .find((f) => f.check === check)!
        .markings.map((id) => labelOf(id) ?? 'group');
    expect(by('spacing-off-scale')).toEqual(['First', 'Second']);
    expect(by('spacing-inconsistent')).toEqual(['Two', 'Three']);
    expect(by('edge-crowded')).toEqual(['Crowded']);
    expect(by('alignment-near-miss')).toEqual(['Bravo charlie']);
    expect(by('primary-action-count')).toEqual(['Save', 'Publish']);
    expect(by('spacing-proximity')).toHaveLength(1);
  });

  it('measures each finding against the library: scale, gaps, ratio, margin, alignment line and primary actions', async () => {
    const { containers } = await runFixture(lib, file, [...GEOMETRY_CODES]);
    const find = (check: string) =>
      containers[0]!.audit.findings.find((f) => f.check === check)!;
    const off = find('spacing-off-scale');
    const rich = lib.id === 'ui';
    expect(off.measured).toEqual({ gap: rich ? 10 : 4, axis: 'vertical', count: 1 });
    expect(off.expected).toEqual({
      nearest: rich
        ? {
            below: { value: 8, token: 'space-8' },
            above: { value: 12, token: 'space-12' },
          }
        : { below: { value: 2 }, above: { value: 6 } },
    });
    expect(find('spacing-inconsistent').measured).toEqual({
      gaps: rich ? [12, 16] : [6, 8],
      axis: 'vertical',
    });
    expect(find('spacing-proximity').measured).toEqual(
      rich
        ? { inside: 16, outside: 16, ratio: 1 }
        : { inside: 6, outside: 8, ratio: 1.33 },
    );
    expect(find('edge-crowded').measured).toEqual({ side: 'left', distance: 8 });
    expect(find('edge-crowded').expected).toEqual({ margin: rich ? 16 : 24 });
    // The second button of a column starts 2 units to the right of the line the other two share.
    expect(find('alignment-near-miss').measured).toEqual({
      edge: 'left',
      offset: 2,
      at: rich ? 18 : 26,
    });
    expect(find('alignment-near-miss').expected).toEqual({
      at: rich ? 16 : 24,
      aligned: 2,
    });
    // The actions come from what the library declares (`ui`) or from the inference over its types (`blocks`).
    expect(find('primary-action-count').measured).toEqual({ count: 2 });
    expect(find('primary-action-count').expected).toEqual({ max: 1 });
    expect(find('primary-action-count').basis).toBe(rich ? 'declared' : 'types');
  });
});

// The three text checks on the design batches. `ui` allows only the contrast finding: its smallest role is 12 units,
// the minimum, and its five sizes are the five roles, which is the most its screens may use and all are on the scale.
// `blocks` allows the contrast and the size ones: its small copy is 10 units; it draws four sizes, which is its limit,
// so it cannot exceed the count either, and its role part is skipped (the roles are not declared).
describe.each(SCREEN_LIBRARIES)(
  'the text findings of the design batch of $id',
  (lib: ScreenLibrary) => {
    const rich = lib.id === 'ui';

    it('gives one contrast-low on the text of its own color, and one text-too-small where the library can', async () => {
      const { containers, project } = await runFixture(lib, lib.screens.design, [
        ...TEXT_CODES,
      ]);
      const counts = Object.fromEntries(
        containers.map((c) => [c.name, countByCheck(c.audit.findings)]),
      );
      expect(counts).toEqual(
        rich
          ? { 'Team \u2014 spacing': {}, 'Team \u2014 text': { 'contrast-low': 1 } }
          : {
              'Team \u2014 spacing': {},
              'Team \u2014 text': { 'contrast-low': 1 },
              'Team \u2014 size': { 'text-too-small': 1 },
            },
      );
      const contrast = containers
        .flatMap((c) => c.audit.findings)
        .find((f) => f.check === 'contrast-low')!;
      expect(contrast.rule).toBe('color.text-contrast');
      expect(contrast.severity).toBe('must');
      expect(contrast.measured).toMatchObject({
        ratio: 1,
        sample: 'Same as the background',
      });
      expect(contrast.expected).toEqual({ min: 4.5 });
      expect(project.annotations.some((a) => a.markingId === contrast.markings[0])).toBe(
        true,
      );
      if (!rich) {
        const small = containers
          .flatMap((c) => c.audit.findings)
          .find((f) => f.check === 'text-too-small')!;
        expect(small.measured).toEqual({ size: 10, sample: 'Fine print' });
        expect(small.expected).toEqual({ min: 12 });
      }
    });

    it('gives no type-scale finding, and skips the role part only where the roles are not declared', async () => {
      const { containers } = await runFixture(lib, lib.screens.design, ['type-scale']);
      for (const { name, audit } of containers) {
        expect(audit.findings, name).toEqual([]);
        expect(
          audit.skipped.map((s) => s.reason),
          name,
        ).toEqual(rich ? [] : ['unknown-input']);
      }
    });

    it('reads the contrast of the dark drawings too, with the container background of that mode', async () => {
      const { containers } = await runFixture(
        lib,
        lib.screens.design,
        ['contrast-low'],
        undefined,
        rich ? [{ theme: 'dark' }] : [],
      );
      const found = containers.flatMap((c) => c.audit.findings);
      expect(found).toHaveLength(1);
      expect(found[0]!.drawingModes).toEqual(rich ? [{}, { theme: 'dark' }] : [{}]);
    });
  },
);

describe('the known finding batch of the rich library', () => {
  const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;

  it('gives its touch-target-small as a finding of layout.touch-target, severity must', async () => {
    const { containers, project } = await runFixture(ui, ui.screens.finding!);
    expect(containers).toHaveLength(1);
    const { audit } = containers[0]!;
    expect(audit.library.spec).toBe('ui');
    const small = audit.findings.filter((f) => f.check === 'touch-target-small');
    expect(small).toHaveLength(2);
    const links = project.annotations
      .filter((a) => a.type?.typeId === 'link')
      .map((a) => a.markingId);
    expect(small.map((f) => f.markings[0]).sort()).toEqual([...links].sort());
    for (const f of small) {
      expect(f.rule).toBe('layout.touch-target');
      expect(f.severity).toBe('must');
      expect(f.measured).toHaveProperty('size.height', 20);
      expect(f.expected).toEqual({ min: { width: 24, height: 24 } });
      expect(f.measured).toHaveProperty('blockedBy');
    }
    expect(audit.findings.every((f) => ACCESSIBILITY_CODES.includes(f.check))).toBe(true);
  });
});
