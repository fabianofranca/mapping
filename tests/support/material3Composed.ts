// A5 of #5493: the tabs, the segments and the menu items are child markings. This draws a parent with its children the
// way the store does (layout, then drawing) and gives back one scene, so a test can query the parent and the children
// together. The `items`/`options` keys of `values` are the rows the children come from.
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  createMarking,
  layoutAfterOperation,
  setMarkingAnchor,
  type Project,
} from '../../src/model';
import type { FrameNode, SceneNode } from '../../src/model/components/scene';
import { emptyProject } from '../model/fixtures';
import { catalog, spec } from './material3Adoption';

type Values = Record<string, unknown>;
type Row = Record<string, unknown>;

/** The child type and values each row of the old table of `parent` becomes. */
function childOf(parent: string, row: Row, values: Values): [string, Values] {
  const icon = (key: string) => row[key] || null;
  if (parent === 'tabs') {
    const type = values['iconPosition'] === 'leading' ? 'leading-icon-tab' : 'tab';
    return [
      type,
      {
        text: row['label'] ?? '',
        icon: icon('icon'),
        selected: row['selected'] ?? 'false',
      },
    ];
  }
  if (parent === 'segmented-button') {
    return [
      'segmented-button-item',
      {
        label: row['label'] ?? '',
        icon: icon('icon'),
        selected: row['selected'] ?? 'false',
        enabled: values['enabled'] ?? 'true',
      },
    ];
  }
  return [
    'dropdown-menu-item',
    {
      text: row['text'] ?? '',
      leadingIcon: icon('leadingIcon'),
      trailingIcon: icon('trailingIcon'),
      enabled: row['enabled'] ?? 'true',
      interaction: row['interaction'] ?? 'none',
    },
  ];
}

export interface Composed {
  /** The parent's scene with the scenes of the children (in the same coordinates) appended. */
  readonly root: FrameNode;
  readonly parent: FrameNode;
  readonly kids: readonly FrameNode[];
  readonly warnings: readonly unknown[];
  readonly project: Project;
}

export function drawComposed(
  parent: 'tabs' | 'segmented-button' | 'dropdown-menu',
  values: Values,
  mode: 'light' | 'dark' = 'light',
  box: { width: number; height: number } = { width: 412, height: 400 },
  /** Anchors the parent to a marking of this width and fits it, as the app does (the exposed menu). */
  anchorWidth?: number,
): Composed {
  const table = parent === 'segmented-button' ? 'options' : 'items';
  const rows = (values[table] ?? []) as Row[];
  const own = Object.fromEntries(
    Object.entries(values).filter(
      ([key]) => key !== table && key !== 'iconPosition' && key !== 'enabled',
    ),
  );
  let n = 0;
  const empty = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  const base = addContainer(empty, { id: 'I1', file: null, ...box } as never);
  const put = (p: Project, id: string, typeId: string, v: Values, parentId?: string) =>
    addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId: parentId ?? null,
        specId: spec.id,
        typeId,
        rect: parentId ? { x: 0, y: 0, width: 80, height: 40 } : { x: 0, y: 0, ...box },
        values: v as never,
      },
      approximateMeasurer,
    );
  let p = put(base, 'P', parent, own);
  rows.forEach((row, i) => {
    const [type, v] = childOf(parent, row, values);
    p = put(p, `K${i}`, type, v, 'P');
  });
  if (anchorWidth !== undefined) {
    p = createMarking(p, {
      id: 'ANCHOR',
      containerId: 'I1',
      rect: { x: 0, y: box.height - 56, width: anchorWidth, height: 56 },
    });
    p = setMarkingAnchor(p, 'P', { to: 'ANCHOR', side: 'bottom', align: 'start' });
  }
  const laid = layoutAfterOperation(base, p, catalog, approximateMeasurer).project;
  const project = { ...laid, drawingMode: { mode } };
  const drawings = createDrawingCache()(project, catalog, approximateMeasurer, 0);
  // Node ids are positions in one drawing: prefixed by the marking so they stay unique in the joined scene.
  const unique = (node: SceneNode, prefix: string): SceneNode =>
    ({
      ...node,
      id: `${prefix}/${node.id}`,
      ...('children' in node
        ? { children: node.children.map((c) => unique(c, prefix)) }
        : {}),
    }) as SceneNode;
  const rootOf = (id: string) => unique(drawings.get(id)!.root, id) as FrameNode;
  const kids = rows.map((_, i) => rootOf(`K${i}`));
  const own2 = rootOf('P');
  const all: SceneNode[] = [...own2.children, ...kids];
  return {
    root: { ...own2, children: all },
    parent: own2,
    kids,
    warnings: [...drawings.values()].flatMap((d) => d.warnings ?? []),
    project,
  };
}
