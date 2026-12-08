// The projection of a `marking` format (stage #4555, MX1, decisions 2, 3, 5 and 7): the target
// marking and its descendants, with `target: { container, marking }`, and the file name of the
// export. Built on the `formatProject()` fixture (see tests/model/formatFixtures.ts):
//
//   M1 ⊃ M2 ⊃ M3 (A3 holds a `ref` to A4 and a table row that points to A4)    M4 (A4)    M5 (other)
//   R1 arrow M1 → M4 holds A5; the arrow R2 below goes M4 → M3 and holds A6.
import { describe, expect, it } from 'vitest';
import {
  MARKING_SCOPE_VERSION,
  addTypedAnnotation,
  buildFormatInput,
  checkFormatResult,
  createArrow,
  createMarking,
  markingExportName,
  type FormatInput,
  type FormatSlotDrawings,
  type Project,
} from '../../src/model';
import { FORMAT_SPEC_ID, formatProject } from './formatFixtures';
import { layerOf } from './specFixtures';

const NAME = 'shop';
const m = (code: string) => `mapping://${NAME}/m/${code}`;
const i = (code: string) => `mapping://${NAME}/i/${code}`;
const a = (code: string) => `mapping://${NAME}/a/${code}`;

const TREE = {
  id: 'tree',
  name: 'Tree of a node',
  extension: 'json',
  plugin: 'plugins/tree.js',
  contract: 1 as const,
  scope: 'marking' as const,
};

/** The fixture with a `marking` format added to its specialization, and an arrow that starts outside. */
function markingProject(): Project {
  let p = formatProject();
  p = {
    ...p,
    specializations: p.specializations.map((s) => {
      const spec = s.spec;
      if (spec === null || spec.id !== FORMAT_SPEC_ID) return s;
      const fileFormats = [...(spec.fileFormats ?? []), TREE];
      return {
        ...s,
        spec: { ...spec, formatVersion: MARKING_SCOPE_VERSION, fileFormats },
      };
    }),
  };
  p = createArrow(p, { id: 'R2', from: 'M4', to: 'M3' });
  return addTypedAnnotation(p, {
    id: 'A6',
    markingId: 'R2',
    layerId: layerOf(p, FORMAT_SPEC_ID, 'classes'),
    type: { specId: FORMAT_SPEC_ID, typeId: 'flow' },
    name: 'Comes',
  });
}

const build = (p: Project, marking: string | undefined, extra = {}): FormatInput =>
  buildFormatInput(p, 'data-model/tree', {
    projectName: NAME,
    ...(marking === undefined ? {} : { marking }),
    ...extra,
  });

describe('buildFormatInput: scope marking', () => {
  it('lists only the subtree, in project order', () => {
    const input = build(markingProject(), 'M1');
    expect(input.format.scope).toBe('marking');
    // M2 holds no typed annotation of the format (only a free one): it is not listed.
    expect(input.markings.map((x) => x.ref)).toEqual([m('m1'), m('m3')]);
    expect(input.annotations.map((x) => x.ref)).toEqual([a('a1'), a('a3'), a('a5')]);
  });

  it('leaves out what is outside the subtree', () => {
    const input = build(markingProject(), 'M3');
    expect(input.markings.map((x) => x.ref)).toEqual([m('m3')]);
    expect(input.annotations.map((x) => x.ref)).toEqual([a('a3')]);
    expect(input.containers.map((x) => x.ref)).toEqual([i('c1')]);
  });

  it('lists an arrow that starts inside the subtree, and not one that starts outside', () => {
    const inside = build(markingProject(), 'M1');
    expect(inside.arrows.map((x) => x.ref)).toEqual([m('r1')]);
    // R2 goes from M4 (outside) to M3 (inside): it is not listed and its annotation neither.
    expect(inside.annotations.some((x) => x.ref === a('a6'))).toBe(false);
    const outside = build(markingProject(), 'M4');
    expect(outside.arrows.map((x) => x.ref)).toEqual([m('r2')]);
    expect(outside.annotations.map((x) => x.ref)).toEqual([a('a4'), a('a6')]);
  });

  it('gives the root a null parent, and the slot get_marking reports', () => {
    const drawings: FormatSlotDrawings = new Map([
      ['M2', { slots: [{ id: 's1', name: 'Body' }], slotOf: new Map([['M3', 's1']]) }],
    ]);
    const input = build(markingProject(), 'M3', { drawings });
    const root = input.markings[0]!;
    expect(root.ref).toBe(m('m3'));
    expect(root.parent).toBeNull();
    expect(root.slot).toEqual({ id: 's1', name: 'Body' });
  });

  it('keeps the parent link of a descendant inside the subtree', () => {
    let p = markingProject();
    p = createMarking(p, {
      id: 'M7',
      containerId: 'C1',
      rect: { x: 25, y: 25, width: 10, height: 10 },
    });
    p = addTypedAnnotation(p, {
      id: 'A7',
      markingId: 'M7',
      layerId: layerOf(p, FORMAT_SPEC_ID, 'classes'),
      type: { specId: FORMAT_SPEC_ID, typeId: 'class' },
      name: 'Inner',
    });
    const input = build(p, 'M3');
    expect(input.markings.map((x) => [x.ref, x.parent])).toEqual([
      [m('m3'), null],
      [m('m7'), m('m3')],
    ]);
  });

  it('target is { container, marking }, and the container is null for a canvas marking', () => {
    const input = build(markingProject(), 'M1');
    expect(input.target).toEqual({ container: i('c1'), marking: m('m1') });
    let p = markingProject();
    p = createMarking(p, {
      id: 'MC',
      containerId: null,
      rect: { x: 9000, y: 9000, width: 50, height: 50 },
    });
    p = addTypedAnnotation(p, {
      id: 'AC',
      markingId: 'MC',
      layerId: layerOf(p, FORMAT_SPEC_ID, 'classes'),
      type: { specId: FORMAT_SPEC_ID, typeId: 'class' },
      name: 'On the canvas',
    });
    const onCanvas = build(p, 'MC');
    expect(onCanvas.target).toEqual({ container: null, marking: m('mc') });
    expect(onCanvas.containers).toEqual([]);
    expect(onCanvas.markings.map((x) => x.container)).toEqual([null]);
  });

  it("lists the marking's container even when the subtree holds nothing of the format", () => {
    const input = build(markingProject(), 'M2');
    expect(input.markings.map((x) => x.ref)).toEqual([m('m3')]);
    const empty = build(markingProject(), 'M5');
    expect(empty.annotations).toEqual([]);
    expect(empty.markings).toEqual([]);
    expect(empty.containers.map((x) => x.ref)).toEqual([i('c2')]);
    expect(empty.target).toEqual({ container: i('c2'), marking: m('m5') });
  });

  it('keeps a ref value that points outside as a reference, and does not list the item it points to', () => {
    const input = build(markingProject(), 'M3');
    const a3 = input.annotations.find((x) => x.ref === a('a3'))!;
    expect(a3.values['parent']).toBe(a('a4'));
    expect(a3.rows['attributes']![0]!.values['of']).toBe(a('a4'));
    expect(input.annotations.some((x) => x.ref === a('a4'))).toBe(false);
    expect(input.markings.some((x) => x.ref === m('m4'))).toBe(false);
  });

  it('refuses a call without a marking with invalid-value', () => {
    expect(() => build(markingProject(), undefined)).toThrow(/invalid-value/);
    expect(() => build(markingProject(), undefined)).toThrow(/needs a marking/);
  });

  it('refuses an unknown id and an arrow id with not-found', () => {
    expect(() => build(markingProject(), 'NOPE')).toThrow(/not-found/);
    expect(() => build(markingProject(), 'R1')).toThrow(/not-found/);
    expect(() => build(markingProject(), 'C1')).toThrow(/not-found/);
  });

  it('targetOptional without a marking gives target null and the whole project', () => {
    const input = build(markingProject(), undefined, { targetOptional: true });
    expect(input.target).toBeNull();
    expect(input.markings.map((x) => x.ref)).toEqual([m('m1'), m('m3'), m('m4')]);
    // An unknown marking is still refused with targetOptional.
    expect(() => build(markingProject(), 'NOPE', { targetOptional: true })).toThrow(
      /not-found/,
    );
  });

  it('ignores `target` in this scope', () => {
    const input = build(markingProject(), 'M3', { target: 'C2' });
    expect(input.target).toEqual({ container: i('c1'), marking: m('m3') });
  });
});

describe('buildFormatInput: the other scopes ignore `marking`', () => {
  it('scope project: the whole project and a null target', () => {
    const p = markingProject();
    const plain = buildFormatInput(p, 'data-model/openapi', { projectName: NAME });
    const input = buildFormatInput(p, 'data-model/openapi', {
      projectName: NAME,
      marking: 'M3',
    });
    expect(input).toEqual(plain);
    expect(input.target).toBeNull();
  });

  it('scope container: the target container, not the marking', () => {
    const p = markingProject();
    const input = buildFormatInput(p, 'data-model/csv', {
      projectName: NAME,
      target: 'C1',
      marking: 'M5',
    });
    expect(input.target).toEqual({ container: i('c1') });
    expect(input.markings.map((x) => x.ref)).toEqual([m('m1'), m('m3'), m('m4')]);
  });
});

describe('checkFormatResult: target.marking', () => {
  it('accepts target.marking as a reference the plugin was handed', () => {
    const input = build(markingProject(), 'M2');
    // M2 holds nothing of the format: only `target` mentions it.
    expect(input.markings.some((x) => x.ref === m('m2'))).toBe(false);
    const result = {
      operations: [{ op: 'update_marking', marking: m('m2'), name: 'X' }],
    };
    expect(checkFormatResult(result, input).ok).toBe(true);
    const stranger = {
      operations: [{ op: 'update_marking', marking: m('m5'), name: 'X' }],
    };
    expect(checkFormatResult(stranger, input).ok).toBe(false);
  });

  it('accepts target.container too', () => {
    const input = build(markingProject(), 'M2');
    const result = {
      operations: [
        {
          op: 'create_marking',
          container: i('c1'),
          rect: { x: 0, y: 0, width: 5, height: 5 },
        },
      ],
    };
    expect(checkFormatResult(result, input).ok).toBe(true);
  });
});

describe('markingExportName', () => {
  it('follows its four fallbacks', () => {
    const p = markingProject();
    // 1. The marking's own trimmed name.
    expect(markingExportName(p, 'M2')).toBe('Middle');
    const padded = {
      ...p,
      markings: p.markings.map((x) => (x.id === 'M2' ? { ...x, name: '  Padded  ' } : x)),
    };
    expect(markingExportName(padded, 'M2')).toBe('Padded');
    // 2. The name of its first typed annotation, in project order.
    expect(markingExportName(p, 'M1')).toBe('Root');
    // 3. The type's name when that annotation has no name.
    const noName = {
      ...p,
      annotations: p.annotations.map((x) => (x.id === 'A4' ? { ...x, name: null } : x)),
    };
    expect(markingExportName(noName, 'M4')).toBe('Class');
    // A blank name falls through like no name.
    const blank = {
      ...p,
      markings: p.markings.map((x) => (x.id === 'M1' ? { ...x, name: '   ' } : x)),
    };
    expect(markingExportName(blank, 'M1')).toBe('Root');
    // A typed annotation of another specialization counts too.
    expect(markingExportName(p, 'M5')).toBe('Note');
    // 4. The short code, with no name and no typed annotation (a free annotation does not count).
    const bare = createMarking(p, {
      id: 'M9',
      containerId: 'C1',
      rect: { x: 700, y: 400, width: 20, height: 20 },
    });
    expect(markingExportName(bare, 'M9')).toBe('m9');
  });
});
