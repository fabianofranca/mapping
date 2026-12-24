// D1 (#5608): inside a `primary` Scaffold, the top app bar's icons keep their own content color, as
// Compose's `TopAppBar` wraps `navigationIcon` and `actions` in their own `CompositionLocalProvider`.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  loadSpecComponents,
  setFieldValue,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { resolveTokens } from '../../src/model/components/tokens';
import type { SceneNode } from '../../src/model/components/scene';
import { emptyProject } from './fixtures';
import { solid, spec, SPEC_FILE, text } from '../support/material3Library';

const DIR = 'specs/material3-compose/';
const loaded = loadSpecComponents(spec, DIR + SPEC_FILE, spec.version, (path) =>
  text(path.slice(DIR.length)),
);
const cat = new Map([[spec.id, loaded]]);
const tokens = resolveTokens(spec.tokens, {}, 'light');

function base(): Project {
  let n = 0;
  const p = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: SPEC_FILE,
  });
  return addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
}

function add(
  p: Project,
  id: string,
  typeId: string,
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    cat,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId: null,
      specId: spec.id,
      typeId,
      ...extra,
    },
    approximateMeasurer,
  );
}

function screen(): Project {
  let p = add(base(), 'S', 'scaffold', {
    rect: { x: 0, y: 0, width: 360, height: 800 },
  });
  p = setFieldValue(p, 'A_S', 'containerColor', 'primary');
  p = add(p, 'T', 'top-app-bar', { parentId: 'S', slot: 'topBar' });
  p = add(p, 'N', 'icon-button', { parentId: 'T', slot: 'navigationIcon' });
  p = add(p, 'X', 'icon-button', { parentId: 'T', slot: 'actions' });
  p = add(p, 'Y', 'icon-button', { parentId: 'T', slot: 'actions' });
  p = add(p, 'C', 'text', { parentId: 'S', slot: 'content' });
  for (const id of ['N', 'X', 'Y']) p = setFieldValue(p, `A_${id}`, 'content', 'home');
  return p;
}

/** The solid color of the first painted leaf: the icon's path or the text. */
function paint(node: SceneNode): string | undefined {
  if ((node.type === 'path' || node.type === 'text') && node.fills?.length)
    return solid(node.fills);
  if (!('children' in node)) return undefined;
  for (const child of node.children) {
    const found = paint(child);
    if (found !== undefined) return found;
  }
  return undefined;
}

function colors(p: Project): Record<string, string | undefined> {
  const drawings = createDrawingCache()(p, cat, approximateMeasurer, 0);
  return Object.fromEntries(
    ['N', 'X', 'Y', 'C'].map((id) => [id, paint(drawings.get(id)!.root)]),
  );
}

describe('Material 3 top app bar inside a primary scaffold', () => {
  it('navigation draws on-surface, actions on-surface-variant, content on-primary', () => {
    expect(loaded.problems).toEqual([]);
    expect(colors(screen())).toEqual({
      N: tokens['on-surface'],
      X: tokens['on-surface-variant'],
      Y: tokens['on-surface-variant'],
      C: tokens['on-primary'],
    });
  });

  it('navigationIconContentColor and actionIconContentColor win on their side', () => {
    let p = setFieldValue(screen(), 'A_T', 'navigationIconContentColor', 'primary');
    p = setFieldValue(p, 'A_T', 'actionIconContentColor', 'error');
    expect(colors(p)).toMatchObject({
      N: tokens.primary,
      X: tokens.error,
      C: tokens['on-primary'],
    });
  });
});
