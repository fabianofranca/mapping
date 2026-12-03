import {
  approximateMeasurer,
  layoutTrees,
  setFieldValue,
  type Annotation,
  type Marking,
  type Project,
} from '../../src/model';
import { addSized, libraryWith } from '../support/materializedSizeLibrary';

// A project of laid-out materialized trees for the layout budgets (stage #3136, MZ1): `trees` boxes of
// `labelsPerTree` labels each, on a grid of a wide container, plus `observations` bare markings in a row below.
// One tree is built and laid out, then copied (new ids, shifted rectangles): the copies are already what the layout
// gives and are far enough apart not to contain one another, so the fixture costs O(n) to build.

const library = libraryWith({}, { container: { width: 60000, height: 60000 } });
export const layoutCatalog = library.catalog;

const COLUMNS = 25;
const CELL_W = 1400;
const CELL_H = 200;

export interface LayoutProject {
  readonly project: Project;
  /** The annotation of the first label of the first tree: editing its text changes one tree. */
  readonly editable: string;
}

function oneTree(labels: number): Project {
  let p = addSized(library, library.base, 'B', 'box', {
    x: 20,
    y: 20,
    width: 20,
    height: 20,
  });
  for (let l = 0; l < labels; l++)
    p = addSized(
      library,
      p,
      `L${l}`,
      'label',
      { x: 24 + l, y: 24, width: 10, height: 10 },
      { parentId: 'B' },
    );
  return layoutTrees(p, layoutCatalog, approximateMeasurer).project;
}

const renamed = (id: string, t: number): string => (t === 0 ? id : `${id}_${t}`);

/** The annotation of the first label of tree `t`, as `buildLayoutProject` names it: `LayoutProject.editable` for `t` = 0. */
export const editableOf = (t: number): string => renamed('A_L0', t);

export function buildLayoutProject(
  trees: number,
  labelsPerTree = 4,
  observations = 0,
): LayoutProject {
  const unit = oneTree(labelsPerTree);
  const markings: Marking[] = [];
  const annotations: Annotation[] = [];
  for (let t = 0; t < trees; t++) {
    const dx = (t % COLUMNS) * CELL_W;
    const dy = Math.floor(t / COLUMNS) * CELL_H;
    for (const m of unit.markings)
      markings.push({
        ...m,
        id: renamed(m.id, t),
        parentId: m.parentId === null ? null : renamed(m.parentId, t),
        rect: { ...m.rect, x: m.rect.x + dx, y: m.rect.y + dy },
      });
    for (const a of unit.annotations)
      annotations.push({
        ...a,
        id: renamed(a.id, t),
        markingId: renamed(a.markingId, t),
      });
  }
  const below = Math.ceil(trees / COLUMNS) * CELL_H + 100;
  const template = unit.markings[0] as Marking;
  for (let o = 0; o < observations; o++)
    markings.push({
      ...template,
      id: `O${o}`,
      parentId: null,
      rect: {
        x: (o % 190) * 21 + 5,
        y: below + Math.floor(o / 190) * 22,
        width: 20,
        height: 20,
      },
    });
  return {
    project: { ...unit, markings, annotations },
    editable: editableOf(0),
  };
}

/** `p` (from `buildLayoutProject(trees, …)`) with the text of the first label of **every** tree set to `text`: every tree's inputs changed. */
export function withEveryTreeText(p: Project, trees: number, text: string): Project {
  let next = p;
  for (let t = 0; t < trees; t++) next = setFieldValue(next, editableOf(t), 'text', text);
  return next;
}
