// A1 of #5492 (decision 17): `anchor.offset.main`/`.cross` of the component root take a number or a numeric
// expression, evaluated with the instance's values. Read by the drawing (`instanceAnchorOf`), Snap
// (`markingAnchorDefaults`) and a new instance (`typeAnchorDefaults` with the creation's values).
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  loadSpecComponents,
  parseSpec,
  snapToAnchor,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { fileAnchorDefaults } from '../../src/model/components/anchor';
import {
  COMPONENT_FORMAT,
  type ComponentFile,
} from '../../src/model/components/componentFormat';
import { componentAnchorDefaults } from '../../src/model/components/anchor';
import { parseComponent } from '../../src/model/components/parseComponent';
import { instanceAnchorOf } from '../../src/model/drawingMode';
import {
  markingAnchorDefaults,
  typeAnchorDefaults,
} from '../../src/model/anchorDefaults';
import { emptyProject, marking } from './fixtures';

const SPEC_ID = 'ofs';
const SWITCH = {
  $switch: 'style',
  cases: { large: -12 },
  default: -6,
};

function componentJson(offset: Record<string, unknown>): Record<string, unknown> {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'badge',
    name: 'Badge',
    size: { width: 20, height: 10 },
    anchor: { side: 'top', align: 'center', offset },
    template: { type: 'frame', layout: { type: 'none' }, children: [] },
  };
}

function component(offset: Record<string, unknown>): ComponentFile {
  const parsed = parseComponent(componentJson(offset));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  return parsed.component;
}

function build(offset: Record<string, unknown>): {
  readonly catalog: ComponentCatalog;
  readonly project: Project;
} {
  const spec = parseSpec({
    format: 'mapping-spec',
    formatVersion: 7,
    id: SPEC_ID,
    name: 'Offset',
    version: 1,
    layers: [
      {
        id: 'components',
        name: 'Components',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'badge',
            name: 'Badge',
            component: 'components/badge.json',
            fields: [{ key: 'style', type: 'string', default: 'small' }],
          },
        ],
      },
    ],
  });
  if (!spec.ok) throw new Error(spec.errors.join('\n'));
  const loaded = loadSpecComponents(spec.spec, 'specs/ofs/ofs.spec.json', 1, (path) =>
    path === 'specs/ofs/components/badge.json'
      ? JSON.stringify(componentJson(offset))
      : undefined,
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let n = 0;
  let p = applySpecialization(emptyProject(), spec.spec, {
    newId: () => `FS${++n}`,
    packageSpecName: 'ofs.spec.json',
  });
  p = addContainer(p, { id: 'I1', file: 'images/s.png', width: 1000, height: 800 });
  p = createMarking(p, {
    id: 'T',
    containerId: 'I1',
    rect: { x: 400, y: 300, width: 200, height: 100 },
  });
  return { catalog: new Map([[SPEC_ID, loaded]]), project: p };
}

describe('fileAnchorDefaults with an expression offset', () => {
  it('a $switch on a field follows the instance values', () => {
    const file = component({ main: SWITCH });
    expect(fileAnchorDefaults(file, { style: 'large' })?.offset).toEqual({
      main: -12,
      cross: 0,
    });
    expect(fileAnchorDefaults(file, { style: 'small' })?.offset).toEqual({
      main: -6,
      cross: 0,
    });
  });

  it('an empty result or a non-finite number counts as 0', () => {
    const noDefault = component({ main: { $switch: 'style', cases: { large: -12 } } });
    expect(fileAnchorDefaults(noDefault, { style: 'x' })?.offset?.main).toBe(0);
    expect(fileAnchorDefaults(noDefault, { style: null })?.offset?.main).toBe(0);
    const log = component({ main: { $ln: 0 }, cross: { $div: [1, 0] } });
    expect(fileAnchorDefaults(log, {})?.offset).toEqual({ main: 0, cross: 0 });
  });

  it('a number still works with no values', () => {
    const file = component({ main: 4, cross: -2 });
    expect(fileAnchorDefaults(file)?.offset).toEqual({ main: 4, cross: -2 });
  });

  it('the cross axis takes an expression too', () => {
    const file = component({ cross: { $mul: [{ $field: 'n' }, 2] } });
    expect(fileAnchorDefaults(file, { n: 5 })?.offset).toEqual({ main: 0, cross: 10 });
  });
});

describe('the same offset in the drawing, in Snap and in a new instance', () => {
  const { catalog, project } = build({ main: SWITCH });
  const file = catalog.get(SPEC_ID)?.byType.get('badge') as ComponentFile;

  it('the drawing reads the offset with the instance values (px = units × density)', () => {
    expect(componentAnchorDefaults(file, 2, { style: 'large' }).offset).toEqual({
      main: -24,
      cross: 0,
    });
    const anchor = instanceAnchorOf({
      rect: { x: 0, y: 0, width: 20, height: 10 },
      anchorRect: { x: 0, y: 0, width: 20, height: 10 },
      side: undefined,
      component: file,
      density: 1,
      values: { style: 'large' },
    });
    expect(anchor.side).toBe('top');
  });

  const newBadge = (style: string, withValues: boolean): Project =>
    addComponentMarking(
      project,
      catalog,
      {
        markingId: 'B',
        annotationId: 'A_B',
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'badge',
        anchor: { to: 'T', side: 'top', align: 'center' },
        ...(withValues ? { values: { style } } : {}),
        anchorDefaults: typeAnchorDefaults(
          catalog,
          SPEC_ID,
          'badge',
          withValues ? { style } : { style: 'small' },
        ),
      },
      approximateMeasurer,
    );

  it('Snap places a large instance and a small one at different offsets', () => {
    const large = newBadge('large', true);
    const small = newBadge('small', true);
    const at = (p: Project) =>
      snapToAnchor(p, 'B', { defaults: markingAnchorDefaults(p, catalog) }).project;
    const yLarge = marking(at(large), 'B').rect.y;
    const ySmall = marking(at(small), 'B').rect.y;
    expect(ySmall - yLarge).toBe(-6);
    expect(yLarge).not.toBe(ySmall);
  });

  it('a new instance with the creation values is born at the offset of those values', () => {
    const large = marking(newBadge('large', true), 'B').rect;
    const small = marking(newBadge('small', true), 'B').rect;
    expect(small.y - large.y).toBe(-6);
  });

  it('typeAnchorDefaults takes the creation values, or none for the type defaults', () => {
    expect(
      typeAnchorDefaults(catalog, SPEC_ID, 'badge', { style: 'large' })?.offset?.main,
    ).toBe(-12);
    expect(typeAnchorDefaults(catalog, SPEC_ID, 'badge')?.offset?.main).toBe(-6);
  });
});
