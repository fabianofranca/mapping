import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ScreenLibrary } from '../support/screenLibraries';
import { libraryWorkspace, plan, type Served, type TreePlan } from './createTreeSupport';

// Decision 13 of #5511 (A2, owner's decision 5): a Scaffold whose bars fit gets no "did not fit in the slot" warning
// from `plan_changes`, whatever order its children are created in; a slot that really is full still warns (the cases
// of `itemSizeBatch.test.ts` and `containerComponents.test.ts` stay as they are).

const M3: ScreenLibrary = {
  id: 'material3-compose',
  dir: 'libraries/material3-compose',
  specFile: 'material3-compose.spec.json',
  nature: 'rich',
  rootType: 'scaffold',
  screens: { team: '', overflow: '', design: '' },
};
const T = (type: string) => `material3-compose/${type}`;
const PHONE = {
  op: 'add_container',
  as: '$c',
  name: 'Phone',
  width: 360,
  height: 800,
  background: '#FFFFFF',
};

const topBar = { type: T('top-app-bar'), slot: 'topBar', values: { title: 'Title' } };
const content = {
  type: T('lazy-column'),
  slot: 'content',
  values: { width: 'fillMaxWidth', height: 'fillMaxHeight' },
};
const bottom = (type: string) => ({ type: T(type), slot: 'bottomBar' });

function screen(children: unknown[]): unknown[] {
  return [
    PHONE,
    {
      op: 'create_tree',
      container: '$c',
      at: { x: 0, y: 0 },
      tree: {
        type: T('scaffold'),
        values: { width: 'fillMaxWidth', height: 'fillMaxHeight' },
        children,
      },
    },
  ];
}

const didNotFit = (reply: TreePlan): string[] =>
  (reply.warnings ?? [])
    .map((w) => w.message ?? '')
    .filter((m) => /did not fit in the slot/.test(m));

let served: Served;

beforeAll(async () => {
  served = await libraryWorkspace([M3]);
}, 60_000);

afterAll(async () => {
  await served.close();
});

describe('plan_changes of a Scaffold with a bottom bar', () => {
  const cases: [string, unknown[]][] = [
    [
      'top bar, navigation bar, content (bars first)',
      [topBar, bottom('navigation-bar'), content],
    ],
    [
      'content, top bar, navigation bar (content first)',
      [content, topBar, bottom('navigation-bar')],
    ],
    [
      'top bar, bottom app bar, content (bars first)',
      [topBar, bottom('bottom-app-bar'), content],
    ],
    [
      'content, top bar, bottom app bar (content first)',
      [content, topBar, bottom('bottom-app-bar')],
    ],
  ];
  for (const [name, children] of cases) {
    it(`${name}: no "did not fit in the slot" warning`, async () => {
      const reply = await plan(served.mcp, screen(children));
      expect(reply.valid, JSON.stringify(reply.errors)).toBe(true);
      expect(didNotFit(reply)).toEqual([]);
    });
  }
});
