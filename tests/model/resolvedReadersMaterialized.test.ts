// The materialized readers read the RESOLVED values (stage #4147, CL1, TS4): the intent tree reader (`readTrees`) and
// the resize by field (`resizeByField`), on a `sized` marking whose number field `w` follows a type style.
import { describe, expect, it } from 'vitest';
import {
  applyStyle,
  approximateMeasurer,
  createStyle,
  projectIndex,
  readTrees,
  resizeByField,
  setFieldValue,
  setFieldValues,
  type Project,
  type Rect,
} from '../../src/model';
import {
  addSized,
  libraryWith,
  SPEC_ID,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';
import { createTreeIn } from '../support/treeHarness';

const lib: SizeLibrary = libraryWith();
const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** The annotation of `S` uses a style that gives `w`; the annotation itself stores `w` empty. */
function styled(p: Project, w: number): Project {
  const made = createStyle(
    p,
    {
      id: 'ST1',
      type: { specId: SPEC_ID, typeId: 'sized' },
      name: 'Wide',
      values: { w },
    },
    { newId: () => 'ROW1' },
  );
  return applyStyle(made, 'A_S', 'ST1');
}

describe('fieldResize.ts', () => {
  it('guard: a drag that lands on the value the style gives keeps the field following the style', () => {
    let p = addSized(lib, lib.base, 'S', 'sized', r(100, 100, 100, 60));
    p = setFieldValue(p, 'A_S', 'h', 60);
    // The rectangle (100 wide) is stale against the style (150): the drag asks 150, which is what the style gives.
    const follower = styled(p, 150);
    expect(projectIndex(follower).annotations.get('A_S')?.values?.w).toBeNull();
    const resized = resizeByField(follower, lib.catalog, 'S', r(100, 100, 150, 60));
    expect(projectIndex(resized).annotations.get('A_S')?.values?.w).toBeNull();
  });
});

describe('intentTreeRead.ts', () => {
  it('a value the style gives is listed as a value of the node', () => {
    const { project } = createTreeIn(lib.catalog, lib.base, {
      container: 'I1',
      at: { x: 0, y: 0 },
      tree: { type: `${SPEC_ID}/sized` },
    });
    const ann = project.annotations.find((a) => a.type?.typeId === 'sized')!;
    const set = setFieldValues(project, ann.id, { w: 220, h: 90 });
    const made = createStyle(
      set,
      {
        id: 'ST1',
        type: { specId: SPEC_ID, typeId: 'sized' },
        name: 'Wide',
        values: { w: 220 },
      },
      { newId: () => 'ROW1' },
    );
    const follower = applyStyle(made, ann.id, 'ST1');
    expect(projectIndex(follower).annotations.get(ann.id)?.values?.w).toBeNull();
    const [entry] = readTrees(
      follower,
      {
        catalog: lib.catalog,
        measurer: approximateMeasurer,
        annotationRef: (id) => `mapping://t/a/${id}`,
      },
      { kind: 'container', id: 'I1' },
    );
    expect(entry!.tree.values).toEqual({ w: 220, h: 90 });
  });
});
