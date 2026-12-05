import { describe, expect, it } from 'vitest';
import {
  createMarking,
  designRule,
  libraryRules,
  type ComponentDrawing,
  type ComponentDrawings,
  type Project,
  type Rect,
} from '../../../../src/model';
import {
  TOLERANCE,
  auditedMarkings,
  libraryOf,
  round1,
  ruleState,
  unitBox,
  type DesignLibrary,
} from '../../../../src/model/design/audit/scope';
import { emptyProject } from '../../fixtures';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { specOf } from '../designSupport';
import { buildScreen, libraryOnly, type InstanceSpec } from './support';

// The scope of the design audit (stage #3587, decisions 3, 4 and 5): the library of a container, the state of a
// rule in it, the markings that are audited and the stored rectangle in units.

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** The ids, by library, of the types the tests use (the libraries' contract). */
const KINDS = {
  ui: { leaf: 'ui/button', holder: 'ui/column', slot: 'items', root: 'ui/screen' },
  blocks: {
    leaf: 'blocks/action',
    holder: 'blocks/stack',
    slot: 'parts',
    root: 'blocks/pane',
  },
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

describe('constants', () => {
  it('has a tolerance of half a unit', () => {
    expect(TOLERANCE).toBe(0.5);
  });

  it('rounds to one decimal, negatives included', () => {
    expect(round1(1.24)).toBe(1.2);
    expect(round1(1.25)).toBe(1.3);
    expect(round1(-1.24)).toBe(-1.2);
    expect(round1(-0.04)).toBe(0);
    expect(round1(7)).toBe(7);
  });
});

describe('libraryOf', () => {
  it('is null for a project with no specialization', () => {
    expect(libraryOf(emptyProject(), 'I1')).toBeNull();
  });

  describe.each(SCREEN_LIBRARIES)('with the library $id', (lib) => {
    const other = SCREEN_LIBRARIES.find((l) => l.id !== lib.id)!;
    const own = kindsOf(lib);
    const foreign = kindsOf(other);

    it('is null for a container with no instance', () => {
      expect(libraryOf(libraryOnly(lib).project, 'I1')).toBeNull();
    });

    it('is the library with the instances, with its id, spec and rules', () => {
      const { project, spec } = buildScreen(lib, twoLeaves(lib));
      const found = libraryOf(project, 'I1');
      expect(found?.id).toBe(lib.id);
      expect(found?.spec).toBe(
        project.specializations.find((s) => s.id === lib.id)?.spec,
      );
      expect(found?.spec.id).toBe(spec.id);
      expect(found?.rules).toEqual(libraryRules(spec));
    });

    it('is the library with more instances when two are applied', () => {
      const { project } = buildScreen(
        lib,
        [
          { key: 'root', type: own.root, rect: ROOT },
          { key: 'f1', type: foreign.leaf, rect: R(10, 10, 100, 40) },
          { key: 'f2', type: foreign.leaf, rect: R(10, 200, 100, 40) },
        ],
        { also: [other] },
      );
      expect(libraryOf(project, 'I1')?.id).toBe(other.id);
    });

    it('breaks a tie by the order of the project specializations', () => {
      const instances: InstanceSpec[] = [
        { key: 'o', type: own.leaf, rect: R(10, 10, 100, 40) },
        { key: 'f', type: foreign.leaf, rect: R(10, 200, 100, 40) },
      ];
      const first = buildScreen(lib, instances, { also: [other] });
      expect(libraryOf(first.project, 'I1')?.id).toBe(lib.id);
      const second = buildScreen(other, instances, { also: [lib] });
      expect(libraryOf(second.project, 'I1')?.id).toBe(other.id);
    });

    it('counts only the instances of the container asked', () => {
      const built = buildScreen(lib, twoLeaves(lib));
      expect(libraryOf(built.project, 'I2')).toBeNull();
    });
  });
});

describe('ruleState', () => {
  const consistent = designRule('spacing.consistent')!;
  const scale = designRule('spacing.scale')!;
  const libraryWith = (rules: unknown[]): DesignLibrary => {
    const spec = specOf({ design: { rules } });
    return { id: spec.id, spec, rules: libraryRules(spec) };
  };

  it('is active with the defaults when there is no library', () => {
    const state = ruleState(null, consistent);
    expect(state).toEqual({
      state: 'active',
      rule: consistent,
      params: { maxDifference: 4 },
    });
    expect('changed' in state).toBe(false);
  });

  it('is active with the defaults when the library does not change the rule', () => {
    const library = libraryWith([
      { overrides: 'spacing.scale', off: true, reason: 'Gaps are free here.' },
    ]);
    const state = ruleState(library, consistent);
    expect(state).toEqual({
      state: 'active',
      rule: consistent,
      params: { maxDifference: 4 },
    });
  });

  it('is off, with the library and its reason', () => {
    const library = libraryWith([
      { overrides: 'spacing.scale', off: true, reason: 'Gaps are free here.' },
    ]);
    expect(ruleState(library, scale)).toEqual({
      state: 'off',
      spec: library.id,
      reason: 'Gaps are free here.',
    });
  });

  it('is not-audited for `check: false`', () => {
    const library = libraryWith([
      { overrides: 'spacing.scale', check: false, reason: 'Checked by hand.' },
    ]);
    expect(ruleState(library, scale)).toEqual({
      state: 'not-audited',
      spec: library.id,
      reason: 'Checked by hand.',
    });
  });

  it('is off when the change is both off and not audited', () => {
    // The file format refuses both together, so the library is written by hand.
    const library: DesignLibrary = {
      ...libraryWith([{ overrides: 'spacing.scale', off: true, reason: 'Gaps.' }]),
      rules: {
        own: [],
        changes: { 'spacing.scale': { reason: 'Both.', off: true, audited: false } },
      },
    };
    expect(ruleState(library, scale)).toEqual({
      state: 'off',
      spec: library.id,
      reason: 'Both.',
    });
  });

  it('is active with the library numbers and `changed`', () => {
    const library = libraryWith([
      {
        overrides: 'spacing.consistent',
        params: { maxDifference: 8 },
        reason: 'Loose rows.',
      },
    ]);
    expect(ruleState(library, consistent)).toEqual({
      state: 'active',
      rule: consistent,
      params: { maxDifference: 8 },
      changed: { spec: library.id, reason: 'Loose rows.' },
    });
  });

  it('keeps the other rules untouched by a change', () => {
    const library = libraryWith([
      { overrides: 'spacing.consistent', params: { maxDifference: 8 }, reason: 'Loose.' },
    ]);
    expect(ruleState(library, scale).state).toBe('active');
  });
});

describe.each(SCREEN_LIBRARIES)('auditedMarkings with the library $id', (lib) => {
  const k = kindsOf(lib);

  /** The drawings with the drawing of `key` replaced by `change` applied to it. */
  function withDrawing(
    drawings: ComponentDrawings,
    id: string,
    change: (d: ComponentDrawing) => ComponentDrawing,
  ): ComponentDrawings {
    return new Map([...drawings].map(([key, d]) => [key, key === id ? change(d) : d]));
  }

  const idsOf = (list: readonly { id: string }[]): string[] => list.map((m) => m.id);

  it('gives every component instance of the container in drawing order', () => {
    const { project, drawings, ids } = buildScreen(lib, twoLeaves(lib));
    expect(idsOf(auditedMarkings(project, 'I1', drawings))).toEqual([
      ids.root,
      ids.a,
      ids.b,
    ]);
  });

  it('follows the order of the drawings, not of the markings', () => {
    const { project, drawings, ids } = buildScreen(lib, twoLeaves(lib));
    const reversed: ComponentDrawings = new Map([...drawings].reverse());
    expect(idsOf(auditedMarkings(project, 'I1', reversed))).toEqual([
      ids.b,
      ids.a,
      ids.root,
    ]);
  });

  it('leaves out an observation marking, and one with no drawing', () => {
    const built = buildScreen(lib, twoLeaves(lib));
    const project: Project = createMarking(built.project, {
      id: 'plain',
      containerId: 'I1',
      rect: R(400, 400, 50, 50),
    });
    const given: ComponentDrawings = new Map([
      ...built.drawings,
      ['plain', built.drawings.get(built.ids.a!)!],
    ]);
    expect(idsOf(auditedMarkings(project, 'I1', given))).not.toContain('plain');
    expect(idsOf(auditedMarkings(project, 'I1', built.drawings))).toEqual([
      built.ids.root,
      built.ids.a,
      built.ids.b,
    ]);
  });

  it('leaves out the instances of another container', () => {
    const { project, drawings } = buildScreen(lib, twoLeaves(lib));
    expect(auditedMarkings(project, 'I2', drawings)).toEqual([]);
  });

  it('leaves out an anchored marking and its descendants', () => {
    const { project, drawings, ids } = buildScreen(lib, [
      ...twoLeaves(lib),
      { key: 'box', type: k.holder, rect: R(400, 90, 200, 100), anchor: { to: 'a' } },
      {
        key: 'inner',
        type: k.leaf,
        parent: 'box',
        slot: k.slot,
        rect: R(410, 100, 80, 30),
      },
    ]);
    const kept = idsOf(auditedMarkings(project, 'I1', drawings));
    expect(kept).toEqual([ids.root, ids.a, ids.b]);
  });

  it('leaves out a decorative marking', () => {
    const { project, drawings, ids } = buildScreen(lib, [
      ...twoLeaves(lib),
      {
        key: 'deco',
        type: k.leaf,
        parent: 'root',
        rect: R(300, 30, 40, 40),
        decorative: true,
      },
    ]);
    expect(project.markings.find((m) => m.id === ids.deco)?.decorative).toBe(true);
    expect(idsOf(auditedMarkings(project, 'I1', drawings))).toEqual([
      ids.root,
      ids.a,
      ids.b,
    ]);
  });

  it('leaves out a component with `screen`, with its descendants', () => {
    const built = buildScreen(lib, [
      { key: 'root', type: k.root, rect: ROOT },
      { key: 'box', type: k.holder, parent: 'root', rect: R(20, 30, 300, 200) },
      {
        key: 'inner',
        type: k.leaf,
        parent: 'box',
        slot: k.slot,
        rect: R(30, 40, 80, 30),
      },
      { key: 'last', type: k.leaf, parent: 'root', rect: R(20, 300, 100, 40) },
    ]);
    const drawings = withDrawing(built.drawings, built.ids.box!, (d) => ({
      ...d,
      screen: { anchor: 'top-left', rect: R(20, 30, 300, 200) } as NonNullable<
        ComponentDrawing['screen']
      >,
    }));
    expect(idsOf(auditedMarkings(built.project, 'I1', drawings))).toEqual([
      built.ids.root,
      built.ids.last,
    ]);
  });

  it('leaves out a hidden drawing, with its descendants', () => {
    const built = buildScreen(lib, [
      { key: 'root', type: k.root, rect: ROOT },
      { key: 'box', type: k.holder, parent: 'root', rect: R(20, 30, 300, 200) },
      {
        key: 'inner',
        type: k.leaf,
        parent: 'box',
        slot: k.slot,
        rect: R(30, 40, 80, 30),
      },
      { key: 'last', type: k.leaf, parent: 'root', rect: R(20, 300, 100, 40) },
    ]);
    const drawings = withDrawing(built.drawings, built.ids.box!, (d) => ({
      ...d,
      hidden: true,
    }));
    expect(idsOf(auditedMarkings(built.project, 'I1', drawings))).toEqual([
      built.ids.root,
      built.ids.last,
    ]);
  });
});

describe.each(SCREEN_LIBRARIES)('unitBox with the library $id', (lib) => {
  const rect = R(20, 30, 100, 41);

  it('is the stored rectangle at density 1', () => {
    const { project, ids } = buildScreen(
      lib,
      twoLeaves(lib)
        .slice(0, 1)
        .concat([{ key: 'a', type: kindsOf(lib).leaf, parent: 'root', rect }]),
    );
    const marking = project.markings.find((m) => m.id === ids.a)!;
    expect(unitBox(project, marking)).toEqual(rect);
  });

  it('divides by the density of the container, without rounding', () => {
    const { project, ids } = buildScreen(
      lib,
      [
        { key: 'root', type: kindsOf(lib).root, rect: ROOT },
        { key: 'a', type: kindsOf(lib).leaf, parent: 'root', rect },
      ],
      { density: 2 },
    );
    const marking = project.markings.find((m) => m.id === ids.a)!;
    expect(unitBox(project, marking)).toEqual(R(10, 15, 50, 20.5));
  });
});
