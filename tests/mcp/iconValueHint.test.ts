import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ScreenLibrary } from '../support/screenLibraries';
import {
  ADD_CONTAINER,
  libraryWorkspace,
  plan,
  withTree,
  type Served,
} from './createTreeSupport';

// `invalid-value` on an `icon` field says what is right (stage #5393, decision 17): the value is not an icon name,
// the accepted form, and the normalized name as `suggestion` when the icon set has it. The library is the bundled
// `type-styles` one (its `tag` type has an `icon` field) with `email` and `shopping_cart` added to its set.

let base: string;
let ws: Served;

type Problem = Record<string, unknown> & {
  message?: string;
  detail?: string;
  code?: string;
};

/** What a problem says: the message of a tree node, or the detail of the model error of an annotation. */
const said = (found: Problem): string => `${found.message ?? ''} ${found.detail ?? ''}`;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-icon-hint-'));
  const dir = join(base, 'type-styles');
  cpSync('examples/libraries/type-styles', dir, { recursive: true });
  const setFile = join(dir, 'icons', 'icons.json');
  const set = JSON.parse(readFileSync(setFile, 'utf8')) as {
    icons: Record<string, unknown>;
  };
  set.icons.email = set.icons.dot;
  set.icons.shopping_cart = set.icons.dot;
  writeFileSync(setFile, JSON.stringify(set));
  const lib = {
    id: 'type-styles',
    dir,
    specFile: 'type-styles.spec.json',
  } as unknown as ScreenLibrary;
  ws = await libraryWorkspace([lib]);
}, 60_000);

afterAll(async () => {
  await ws?.close();
  rmSync(base, { recursive: true, force: true });
});

async function treeProblem(icon: unknown): Promise<Problem> {
  const reply = await plan(
    ws.mcp,
    withTree({ type: 'type-styles/tag', values: { icon } }),
  );
  expect(reply.valid).toBe(false);
  return reply.errors![0] as unknown as Problem;
}

async function annotationProblem(icon: unknown): Promise<Problem> {
  const reply = await plan(ws.mcp, [
    ADD_CONTAINER,
    {
      op: 'create_marking',
      as: '$m',
      container: '$c',
      rect: { x: 10, y: 10, width: 100, height: 40 },
    },
    {
      op: 'create_annotation',
      marking: '$m',
      type: 'type-styles/tag',
      values: { icon },
    },
  ]);
  expect(reply.valid).toBe(false);
  return reply.errors![0] as unknown as Problem;
}

describe.each([
  ['create_tree', treeProblem],
  ['create_annotation', annotationProblem],
] as const)('%s with a bad icon value', (_name, problem) => {
  it('says it is not an icon name, the accepted form and the suggestion', async () => {
    const found = await problem('Email');
    expect(said(found)).not.toMatch(/\ba icon\b/);
    expect(found.code).toBe('invalid-value');
    expect(said(found)).toContain('is not an icon name');
    expect(found.expected).toEqual(expect.stringContaining('lowercase'));
    expect(found.suggestion).toBe('email');
  });

  it('normalizes a PascalCase name into the set', async () => {
    expect((await problem('ShoppingCart')).suggestion).toBe('shopping_cart');
  });

  it('offers no suggestion when the normalized name is not in the set', async () => {
    const found = await problem('Rocket');
    expect(found.code).toBe('invalid-value');
    expect(found.expected).toEqual(expect.any(String));
    expect(found).not.toHaveProperty('suggestion');
  });
});
