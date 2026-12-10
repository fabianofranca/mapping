import { afterEach, describe, expect, it } from 'vitest';
import { designRule, type Project, type Rect, type Spec } from '../../../../src/model';
import {
  CHECK_RUNNERS,
  DESIGN_CHECKS,
  type CheckInput,
  type CheckRunner,
} from '../../../../src/model/design/audit/checks';
import { auditContainer } from '../../../../src/model/design/audit';
import { accessibilityFindings } from '../../../../src/model/design/audit/accessibility';
import type { DesignFinding } from '../../../../src/model/design/audit/types';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, libraryOnly, type InstanceSpec } from './support';

// `auditContainer` (stage #3587, decisions 1, 3, 5, 6 and 17): the library of the container, the checks that run and
// the ones the library turned off, the order of the findings and the accessibility adapter. The runners of the new
// checks do not exist yet (DA2 to DA4), so the tests register temporary ones and delete them after each test.

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const KINDS = {
  ui: { leaf: 'ui/button', holder: 'ui/column', root: 'ui/screen' },
  blocks: { leaf: 'blocks/action', holder: 'blocks/stack', root: 'blocks/pane' },
} as const;
const kindsOf = (lib: ScreenLibrary) => KINDS[lib.id as keyof typeof KINDS];

const ROOT = R(0, 0, 1280, 800);

/** A root and two leaves inside it. */
function twoLeaves(lib: ScreenLibrary): InstanceSpec[] {
  const k = kindsOf(lib);
  return [
    { key: 'root', type: k.root, rect: ROOT },
    { key: 'a', type: k.leaf, parent: 'root', rect: R(20, 30, 100, 40) },
    { key: 'b', type: k.leaf, parent: 'root', rect: R(20, 90, 100, 40) },
  ];
}

type DesignRules = NonNullable<NonNullable<Spec['design']>['rules']>;

/** The project with the `design.rules` of the first specialization replaced (a library that changes rules). */
function withDesignRules(project: Project, rules: DesignRules): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) =>
      i === 0 && s.spec !== null
        ? { ...s, spec: { ...s.spec, design: { ...s.spec.design, rules } } }
        : s,
    ),
  };
}

const finding = (over: Partial<DesignFinding> = {}): DesignFinding => ({
  check: 'spacing-off-scale',
  rule: 'spacing.scale',
  severity: 'should',
  markings: [],
  measured: {},
  expected: {},
  message: 'm',
  messageText: { code: 'raw', params: {}, text: 'm' },
  hint: 'h',
  hintText: { code: 'raw', params: {}, text: 'h' },
  ...over,
});

afterEach(() => CHECK_RUNNERS.clear());

describe.each(SCREEN_LIBRARIES)('auditContainer on the library $id', (lib) => {
  it('picks the library of the container', () => {
    const { project, drawings, containerId } = buildScreen(lib, twoLeaves(lib));
    const audit = auditContainer(project, containerId, { drawings });
    expect(audit.library).toEqual({ spec: lib.id });
  });

  it('a container with no component instance gives no finding and one no-instances skip per check', () => {
    CHECK_RUNNERS.set('spacing-off-scale', () => [finding()]);
    const { project, drawings, containerId } = libraryOnly(lib);
    const audit = auditContainer(project, containerId, { drawings });
    expect(audit.library).toEqual({ spec: null });
    expect(audit.findings).toEqual([]);
    expect(audit.skipped.map((s) => s.check)).toEqual(DESIGN_CHECKS.map((c) => c.code));
    for (const skip of audit.skipped) {
      expect(skip.reason).toBe('no-instances');
      expect(skip.rule).toBe(DESIGN_CHECKS.find((c) => c.code === skip.check)!.rules[0]);
      expect(skip.message).toContain('no component instance');
    }
  });

  it('a container of another container is not read: no instance there', () => {
    const { project, drawings } = buildScreen(lib, twoLeaves(lib));
    const audit = auditContainer(project, 'unknown', { drawings });
    expect(audit.skipped.every((s) => s.reason === 'no-instances')).toBe(true);
    expect(audit.library).toEqual({ spec: null });
  });

  it('runs every check with a runner, with the container, the subjects and the active rules', () => {
    const seen: CheckInput[] = [];
    const runner: CheckRunner = (input) => {
      seen.push(input);
      return [];
    };
    CHECK_RUNNERS.set('spacing-off-scale', runner);
    CHECK_RUNNERS.set('type-scale', runner);
    const built = buildScreen(lib, twoLeaves(lib));
    const { project, drawings, containerId } = built;
    auditContainer(project, containerId, { drawings });
    expect(seen).toHaveLength(2);
    expect(seen[0]!.containerId).toBe(containerId);
    expect(seen[0]!.library?.id).toBe(lib.id);
    expect(seen[0]!.subjects.map((m) => m.id)).toEqual([
      built.ids.root,
      built.ids.a,
      built.ids.b,
    ]);
    expect(Object.keys(seen[0]!.rules)).toEqual(['spacing.scale']);
    expect(Object.keys(seen[1]!.rules)).toEqual([
      'typography.max-sizes',
      'typography.roles-only',
    ]);
    expect(seen[0]!.rules['spacing.scale']!.state).toBe('active');
  });

  it('`checks` narrows the run and ignores an unknown code', () => {
    const ran: string[] = [];
    for (const code of ['spacing-off-scale', 'spacing-proximity', 'edge-crowded']) {
      CHECK_RUNNERS.set(code, () => {
        ran.push(code);
        return [];
      });
    }
    const { project, drawings, containerId } = buildScreen(lib, twoLeaves(lib));
    const audit = auditContainer(project, containerId, {
      drawings,
      checks: ['spacing-proximity', 'no-such-check', 'edge-crowded'],
    });
    expect(ran).toEqual(['spacing-proximity', 'edge-crowded']);
    expect(audit.skipped).toEqual([]);
  });

  it('`checks` narrows the skips of a container with no instance too', () => {
    const { project, drawings, containerId } = libraryOnly(lib);
    const audit = auditContainer(project, containerId, {
      drawings,
      checks: ['edge-crowded', 'nonsense'],
    });
    expect(audit.skipped.map((s) => s.check)).toEqual(['edge-crowded']);
  });

  it('a check with no runner gives nothing and is not a skip', () => {
    const { project, drawings, containerId } = buildScreen(lib, twoLeaves(lib));
    const audit = auditContainer(project, containerId, {
      drawings,
      checks: ['contrast-low', 'alignment-near-miss'],
    });
    expect(audit.findings).toEqual([]);
    expect(audit.skipped).toEqual([]);
  });

  it('a rule the library turned off is one skip for its check, with the library and its reason, and the check does not run', () => {
    let ran = false;
    CHECK_RUNNERS.set('spacing-off-scale', () => {
      ran = true;
      return [finding()];
    });
    const built = buildScreen(lib, twoLeaves(lib));
    const project = withDesignRules(built.project, [
      { overrides: 'spacing.scale', reason: 'Spacing is free here.', off: true },
    ]);
    const audit = auditContainer(project, built.containerId, {
      drawings: built.drawings,
      checks: ['spacing-off-scale'],
    });
    expect(ran).toBe(false);
    expect(audit.findings).toEqual([]);
    expect(audit.skipped).toHaveLength(1);
    expect(audit.skipped[0]).toMatchObject({
      check: 'spacing-off-scale',
      rule: 'spacing.scale',
      reason: 'off',
      spec: lib.id,
      libraryReason: 'Spacing is free here.',
    });
    expect(audit.skipped[0]!.message).toContain('spacing.scale');
    expect(audit.skipped[0]!.message).toContain(lib.id);
  });

  it('`check: false` is a not-audited skip and the check does not run', () => {
    let ran = false;
    CHECK_RUNNERS.set('spacing-proximity', () => {
      ran = true;
      return [];
    });
    const built = buildScreen(lib, twoLeaves(lib));
    const project = withDesignRules(built.project, [
      { overrides: 'spacing.proximity', reason: 'Checked by hand.', check: false },
    ]);
    const audit = auditContainer(project, built.containerId, {
      drawings: built.drawings,
      checks: ['spacing-proximity'],
    });
    expect(ran).toBe(false);
    expect(audit.skipped).toEqual([
      expect.objectContaining({
        check: 'spacing-proximity',
        reason: 'not-audited',
        spec: lib.id,
        libraryReason: 'Checked by hand.',
      }),
    ]);
  });

  it('type-scale is skipped only when both its rules are off or not audited; with one it runs with the other', () => {
    const seen: CheckInput[] = [];
    CHECK_RUNNERS.set('type-scale', (input) => {
      seen.push(input);
      return [];
    });
    const built = buildScreen(lib, twoLeaves(lib));
    const base = { drawings: built.drawings, checks: ['type-scale'] };
    const one = withDesignRules(built.project, [
      { overrides: 'typography.max-sizes', reason: 'One more size.', off: true },
    ]);
    const partial = auditContainer(one, built.containerId, base);
    expect(partial.skipped).toEqual([]);
    expect(seen).toHaveLength(1);
    expect(Object.keys(seen[0]!.rules)).toEqual(['typography.roles-only']);

    const both = withDesignRules(built.project, [
      { overrides: 'typography.max-sizes', reason: 'One more size.', off: true },
      { overrides: 'typography.roles-only', reason: 'Roles are loose.', check: false },
    ]);
    const skipped = auditContainer(both, built.containerId, base);
    expect(seen).toHaveLength(1);
    expect(skipped.skipped).toHaveLength(1);
    expect(skipped.skipped[0]).toMatchObject({
      check: 'type-scale',
      rule: 'typography.max-sizes',
      reason: 'off',
      spec: lib.id,
      libraryReason: 'One more size.',
    });
  });

  it('changed params reach the runner with the rule state that carries `changed`', () => {
    let input: CheckInput | undefined;
    CHECK_RUNNERS.set('spacing-proximity', (i) => {
      input = i;
      return [];
    });
    const built = buildScreen(lib, twoLeaves(lib));
    const project = withDesignRules(built.project, [
      {
        overrides: 'spacing.proximity',
        reason: 'Tighter groups.',
        params: { minRatio: 2 },
      },
    ]);
    auditContainer(project, built.containerId, {
      drawings: built.drawings,
      checks: ['spacing-proximity'],
    });
    const rule = input!.rules['spacing.proximity']!;
    expect(rule.params['minRatio']).toBe(2);
    expect(rule.changed).toEqual({ spec: lib.id, reason: 'Tighter groups.' });
  });

  it('orders the findings: must before should, then the order of the checks', () => {
    CHECK_RUNNERS.set('spacing-off-scale', (i) => [
      finding({ markings: [i.subjects[0]!.id] }),
    ]);
    CHECK_RUNNERS.set('contrast-low', (i) => [
      finding({
        check: 'contrast-low',
        rule: 'color.text-contrast',
        severity: designRule('color.text-contrast')!.severity,
        markings: [i.subjects[1]!.id],
      }),
    ]);
    CHECK_RUNNERS.set('spacing-proximity', (i) => [
      finding({
        check: 'spacing-proximity',
        rule: 'spacing.proximity',
        markings: [i.subjects[0]!.id],
      }),
    ]);
    const { project, drawings, containerId } = buildScreen(lib, twoLeaves(lib));
    const audit = auditContainer(project, containerId, { drawings });
    expect(audit.findings.map((f) => [f.severity, f.check])).toEqual([
      ['must', 'contrast-low'],
      ['should', 'spacing-off-scale'],
      ['should', 'spacing-proximity'],
    ]);
  });

  it('two findings with the same key are one (the first stays); another discriminator is another finding', () => {
    CHECK_RUNNERS.set('spacing-off-scale', (i) => {
      const m = i.subjects[1]!.id;
      return [
        finding({ markings: [m], discriminator: 'top', message: 'first' }),
        finding({ markings: [m], discriminator: 'top', message: 'second' }),
        finding({ markings: [m], discriminator: 'left', message: 'third' }),
      ];
    });
    const { project, drawings, containerId } = buildScreen(lib, twoLeaves(lib));
    const audit = auditContainer(project, containerId, {
      drawings,
      checks: ['spacing-off-scale'],
    });
    expect(audit.findings.map((f) => f.message).sort()).toEqual(['first', 'third']);
  });

  it('does not change the project or the drawings', () => {
    const { project, drawings, containerId } = buildScreen(lib, twoLeaves(lib));
    const before = JSON.stringify(project);
    auditContainer(project, containerId, { drawings });
    expect(JSON.stringify(project)).toBe(before);
  });
});

describe('the accessibility findings of auditContainer', () => {
  const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
  const blocks = SCREEN_LIBRARIES.find((l) => l.id === 'blocks')!;

  /** Two buttons 100 x 16 units, one above the other with no gap: too small, and each in the way of the other. */
  const smallButtons: InstanceSpec[] = [
    { key: 'root', type: 'ui/screen', rect: ROOT },
    { key: 'a', type: 'ui/button', parent: 'root', rect: R(20, 20, 100, 16) },
    { key: 'b', type: 'ui/button', parent: 'root', rect: R(20, 36, 100, 16) },
  ];

  it('a too-small control is a touch-target-small finding of layout.touch-target, severity must', () => {
    const built = buildScreen(ui, smallButtons);
    const audit = auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
    });
    const small = audit.findings.filter((f) => f.check === 'touch-target-small');
    expect(small.length).toBeGreaterThan(0);
    for (const f of small) {
      expect(f.rule).toBe('layout.touch-target');
      expect(f.severity).toBe('must');
      expect(f.markings).toHaveLength(1);
      expect([built.ids.a, built.ids.b]).toContain(f.markings[0]);
      expect(f.annotation).toBeDefined();
      expect(f.measured).toMatchObject({ size: { width: 100, height: 16 } });
      expect(f.expected).toEqual({ min: { width: 24, height: 24 } });
      expect(f.message).toContain('16');
      expect(f.hint.length).toBeGreaterThan(0);
    }
  });

  it('a missing required label is an accessible-label-missing finding of accessibility.accessible-name', () => {
    const built = buildScreen(ui, [
      { key: 'root', type: 'ui/screen', rect: ROOT },
      { key: 'i', type: 'ui/icon-button', parent: 'root', rect: R(20, 20, 48, 48) },
    ]);
    const audit = auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
    });
    const missing = audit.findings.filter((f) => f.check === 'accessible-label-missing');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({
      rule: 'accessibility.accessible-name',
      severity: 'must',
      markings: [built.ids.i],
      measured: { field: 'label' },
    });
    expect(missing[0]!.annotation).toBeDefined();
  });

  it('the accessibility findings come before the should findings of the other checks', () => {
    CHECK_RUNNERS.set('spacing-off-scale', (i) => [
      finding({ markings: [i.subjects[0]!.id] }),
    ]);
    const built = buildScreen(ui, smallButtons);
    const audit = auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
    });
    const severities = audit.findings.map((f) => f.severity);
    expect(severities[0]).toBe('must');
    expect(severities[severities.length - 1]).toBe('should');
  });

  it('`checks` keeps only the accessibility codes asked for', () => {
    const built = buildScreen(ui, smallButtons);
    const audit = auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
      checks: ['accessible-label-missing'],
    });
    expect(audit.findings).toEqual([]);
    const small = auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
      checks: ['touch-target-small'],
    });
    expect(small.findings.every((f) => f.check === 'touch-target-small')).toBe(true);
    expect(small.findings.length).toBeGreaterThan(0);
  });

  it('a library that turned layout.touch-target off skips both touch checks and still checks the label', () => {
    const built = buildScreen(ui, [
      ...smallButtons,
      { key: 'i', type: 'ui/icon-button', parent: 'root', rect: R(20, 80, 48, 48) },
    ]);
    const project = withDesignRules(built.project, [
      { overrides: 'layout.touch-target', reason: 'Pointer only.', off: true },
    ]);
    const audit = auditContainer(project, built.containerId, {
      drawings: built.drawings,
    });
    expect(audit.skipped.map((s) => [s.check, s.reason, s.rule])).toEqual([
      ['touch-target-small', 'off', 'layout.touch-target'],
      ['touch-target-overlap', 'off', 'layout.touch-target'],
    ]);
    expect(audit.findings.map((f) => f.check)).toEqual(['accessible-label-missing']);
  });

  it('a library that turned accessibility.accessible-name off skips the label check', () => {
    const built = buildScreen(ui, [
      { key: 'root', type: 'ui/screen', rect: ROOT },
      { key: 'i', type: 'ui/icon-button', parent: 'root', rect: R(20, 20, 48, 48) },
    ]);
    const project = withDesignRules(built.project, [
      {
        overrides: 'accessibility.accessible-name',
        reason: 'Named in code.',
        check: false,
      },
    ]);
    const audit = auditContainer(project, built.containerId, {
      drawings: built.drawings,
    });
    expect(audit.findings).toEqual([]);
    expect(audit.skipped).toEqual([
      expect.objectContaining({
        check: 'accessible-label-missing',
        reason: 'not-audited',
      }),
    ]);
  });

  it('a library that declares no accessibility gives no accessibility finding', () => {
    const k = kindsOf(blocks);
    const built = buildScreen(blocks, [
      { key: 'root', type: k.root, rect: ROOT },
      { key: 'a', type: k.leaf, parent: 'root', rect: R(20, 20, 20, 8) },
      { key: 'b', type: k.leaf, parent: 'root', rect: R(20, 28, 20, 8) },
    ]);
    const audit = auditContainer(built.project, built.containerId, {
      drawings: built.drawings,
    });
    expect(audit.findings).toEqual([]);
    expect(audit.skipped).toEqual([]);
  });

  it('accessibilityFindings reads only the annotations of the container', () => {
    const built = buildScreen(ui, smallButtons);
    expect(
      accessibilityFindings(built.project, built.containerId, built.drawings).length,
    ).toBeGreaterThan(0);
    expect(accessibilityFindings(built.project, 'other', built.drawings)).toEqual([]);
  });

  it('accessibilityFindings carries `changed` only when the rule state has it', () => {
    const built = buildScreen(ui, smallButtons);
    const changed = { spec: 'ui', reason: 'Bigger targets.' };
    const state = {
      state: 'active' as const,
      rule: designRule('layout.touch-target')!,
      params: { min: 24 },
      changed,
    };
    const withChange = accessibilityFindings(
      built.project,
      built.containerId,
      built.drawings,
      {
        'layout.touch-target': state,
      },
    );
    expect(withChange.length).toBeGreaterThan(0);
    for (const f of withChange.filter((x) => x.rule === 'layout.touch-target')) {
      expect(f.changed).toEqual(changed);
    }
    const without = accessibilityFindings(
      built.project,
      built.containerId,
      built.drawings,
    );
    for (const f of without) expect(f.changed).toBeUndefined();
  });

  it('the overlap of expanded touch areas gives one finding per annotation, told apart by their key', () => {
    // Two 16-unit controls whose expanded areas (24) meet: needs an `expanded` area; the `ui` library has none,
    // so the adapter is proved with the spec of the library changed to the expanded mode.
    const built = buildScreen(ui, smallButtons);
    const expanded: Project = {
      ...built.project,
      specializations: built.project.specializations.map((s) =>
        s.spec === null
          ? s
          : {
              ...s,
              spec: {
                ...s.spec,
                accessibility: {
                  touchTarget: { width: 24, height: 24, mode: 'expanded' },
                },
              },
            },
      ),
    };
    const found = accessibilityFindings(expanded, built.containerId, built.drawings);
    const overlaps = found.filter((f) => f.check === 'touch-target-overlap');
    expect(overlaps).toHaveLength(2);
    expect(overlaps[0]!.rule).toBe('layout.touch-target');
    expect(overlaps[0]!.severity).toBe('must');
    expect([...overlaps[0]!.markings].sort()).toEqual([built.ids.a, built.ids.b].sort());
    expect(overlaps[0]!.markings).toEqual(overlaps[1]!.markings);
    expect(overlaps[0]!.annotation).not.toBe(overlaps[1]!.annotation);
    expect(overlaps[0]!.discriminator).not.toBe(overlaps[1]!.discriminator);
    expect(overlaps[0]!.measured).toHaveProperty('overlap.width');
    expect(overlaps[0]!.measured).toHaveProperty('overlap.height');
    expect(overlaps[0]!.expected).toEqual({ overlap: 0 });
  });
});
