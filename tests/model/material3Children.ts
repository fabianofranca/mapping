// A6 of #5493: the items of the bottom sheet and of the carousel are child markings. This draws one of the two parents
// with its children the way the store does (layout, then drawing) and gives back one scene, so a test can query the
// parent and the children together. The `items` of `values` are the rows the children come from.
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  layoutAfterOperation,
  type Project,
  type TextMeasurer,
} from '../../src/model';
import type { Instantiated } from '../../src/model/components/instantiate';
import type { FrameNode, SceneNode } from '../../src/model/components/scene';
import { defaultValues } from '../../src/model/libraryDrawing';
import { catalog, spec } from '../support/material3Adoption';
import { typeOf } from '../support/material3Library';
import { emptyProject } from './fixtures';

type Values = Record<string, unknown>;

export type ItemsParent = 'bottom-sheet' | 'carousel';

/** The child type and values a row of the version-24 table of `parent` becomes. */
function childOf(parent: ItemsParent, row: Values): [string, Values] {
  if (parent === 'carousel')
    return ['carousel-item', { image: row['image'] ?? '', label: row['label'] ?? '' }];
  return [
    'list-item',
    {
      headlineContent: row['label'] ?? '',
      leadingContentIcon: row['icon'] || null,
      supportingContent: '',
    },
  ];
}

export interface ItemsDrawing extends Instantiated {
  readonly project: Project;
}

/** Without the invisible subtrees (a carousel item past the slot), prefixed so the node ids stay unique. */
function joined(node: SceneNode, prefix: string): SceneNode {
  return {
    ...node,
    id: `${prefix}/${node.id}`,
    ...('children' in node
      ? {
          children: node.children.filter((c) => c.visible).map((c) => joined(c, prefix)),
        }
      : {}),
  } as SceneNode;
}

/**
 * The parent in a marking of `box` (`height: null` lets the bottom sheet hug its rows). The root of each list item is
 * named `item`, as the row of the table was; a carousel item has its own `item` frame.
 */
export function drawWithItems(
  parent: ItemsParent,
  values: Values,
  mode: 'light' | 'dark',
  box: { width: number; height: number | null },
  /** The text measurer of the layout and of the drawing (the MCP raster brings its own). */
  measure: TextMeasurer = approximateMeasurer,
): ItemsDrawing {
  const { items = [], ...own } = values as Values & { items?: Values[] };
  let n = 0;
  const empty = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  const size = { width: box.width, height: box.height ?? 1000 };
  const base = addContainer(empty, { id: 'I1', file: null, ...size } as never);
  const sizing =
    parent === 'carousel' ? { width: 'fillMaxWidth', height: 'fillMaxHeight' } : {};
  const wanted = new Map<string, Values>();
  const put = (p: Project, id: string, typeId: string, v: Values, parentId?: string) => {
    wanted.set(`A_${id}`, { ...defaultValues(typeOf(typeId)), ...v });
    return addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId: parentId ?? null,
        specId: spec.id,
        typeId,
        rect: parentId ? { x: 0, y: 0, width: 40, height: 40 } : { x: 0, y: 0, ...size },
        // Written below, past the store's checks: a value the store refuses is still drawn (and warned about).
        values: {},
      },
      measure,
    );
  };
  let p = put(base, 'P', parent, { ...own, ...sizing });
  items.forEach((row, i) => {
    const [type, v] = childOf(parent, row);
    p = put(p, `K${i}`, type, v, 'P');
  });
  // The values are the given ones over the fields' defaults, as `drawIn` draws them: not the component's preview.
  p = {
    ...p,
    annotations: p.annotations.map((a) =>
      wanted.has(a.id) ? { ...a, values: wanted.get(a.id) as never } : a,
    ),
  };
  const laid = layoutAfterOperation(base, p, catalog, measure).project;
  const project = { ...laid, drawingMode: { mode } };
  const drawings = createDrawingCache()(project, catalog, measure, 0);
  const own2 = joined(drawings.get('P')!.root, 'P') as FrameNode;
  const kids = items.flatMap((_, i) => {
    // The child's drawing is already placed at its marking's rect, and the parent is at 0, 0.
    const root = joined(drawings.get(`K${i}`)!.root, `K${i}`);
    const placed = (
      parent === 'bottom-sheet' ? { ...root, name: 'item' } : root
    ) as SceneNode;
    return placed.visible ? [placed] : [];
  });
  const messages = [...drawings.values()].flatMap((d) => d.warnings ?? []);
  return {
    root: { ...own2, children: [...own2.children, ...kids] },
    warnings: messages.map((w) => w.text),
    messages,
    project,
  };
}
