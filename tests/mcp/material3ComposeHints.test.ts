import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import type { ScreenLibrary } from '../support/screenLibraries';
import {
  CONTAINER,
  applyBatch,
  libraryWorkspace,
  type Served,
} from './createTreeSupport';

// B2 of #5511 (decisions 20 and 21): `get_code_hints` of a `button` writes `elevation` only for `filled` (when a field is
// filled), `tonal` and `elevated`; `outlined` and `text` never write it. A `secure-text-field` writes its `label`.

const M3: ScreenLibrary = {
  id: 'material3-compose',
  dir: 'libraries/material3-compose',
  specFile: 'material3-compose.spec.json',
  nature: 'rich',
  rootType: 'scaffold',
  screens: { team: '', overflow: '', design: '' },
};
const T = (id: string) => `${M3.id}/${id}`;

interface HintArg {
  name?: string;
  value?: unknown;
  call?: { symbol?: string; args?: HintArg[] };
  [key: string]: unknown;
}
interface Hints {
  tree: { annotations?: { code?: { symbol?: string }; args?: HintArg[] }[] };
}

let ws: Served;
beforeAll(async () => {
  ws = await libraryWorkspace([M3]);
}, 60_000);
afterAll(async () => {
  await ws?.close();
});

/** The `get_code_hints` text of one marking of `type` with `values`, as one JSON string. */
async function hintsOf(type: string, values: Record<string, unknown>) {
  const tree: IntentNode = { type: T(type), values: values as IntentNode['values'] };
  const { created } = await applyBatch(ws, [
    { op: 'create_tree', container: CONTAINER, tree },
  ]);
  const root = created.find((c) => c.kind === 'marking' && c.node === 'tree');
  const result = await ws.mcp.call<Hints>('get_code_hints', {
    ref: root!.ref,
    platform: 'compose',
  });
  expect(result.isError, JSON.stringify(result.data)).not.toBe(true);
  const args = JSON.stringify(result.data.tree.annotations?.[0]?.args ?? []);
  return args;
}

describe('button elevation (decision 20)', () => {
  it('a filled button with nothing filled writes no elevation', async () => {
    const out = await hintsOf('button', { contentText: 'Save', composable: 'Button' });
    expect(out).not.toContain('levation');
  });

  it('a filled button with defaultElevation 2 writes the buttonElevation factory', async () => {
    const out = await hintsOf('button', {
      contentText: 'Save',
      composable: 'Button',
      defaultElevation: 2,
    });
    expect(out).toContain(
      '"call":"androidx.compose.material3.ButtonDefaults.buttonElevation"',
    );
    expect(out).toContain(
      '{"field":"defaultElevation","name":"defaultElevation","value":"2.dp"}',
    );
    expect(out).not.toContain('disabledElevation');
  });

  it.each(['OutlinedButton', 'TextButton'])(
    'a %s button writes no elevation',
    async (composable) => {
      expect(await hintsOf('button', { contentText: 'Save', composable })).not.toContain(
        'levation',
      );
      const filled = await hintsOf('button', {
        contentText: 'Save',
        composable,
        defaultElevation: 2,
        disabledElevation: 1,
      });
      expect(filled).not.toContain('levation');
    },
  );

  it.each([
    ['FilledTonalButton', 'filledTonalButtonElevation'],
    ['ElevatedButton', 'elevatedButtonElevation'],
  ])('a %s button keeps its own factory', async (composable, factory) => {
    const out = await hintsOf('button', {
      contentText: 'Save',
      composable,
      defaultElevation: 2,
    });
    expect(out).toContain(factory);
  });
});

describe('secure text field label (decision 21)', () => {
  it.each(['SecureTextField', 'OutlinedSecureTextField'])(
    'writes label = { Text("Password") } (%s)',
    async (composable) => {
      const out = await hintsOf('secure-text-field', { label: 'Password', composable });
      expect(out).toContain(
        '{"field":"label","name":"label","value":"{ Text(\\"Password\\") }"}',
      );
    },
  );
});

describe('card enabled (decision 3 of #5619)', () => {
  it('a disabled card writes enabled = false, on each style', async () => {
    for (const composable of ['Card', 'ElevatedCard', 'OutlinedCard']) {
      const out = await hintsOf('card', { title: 'Title', composable, enabled: 'false' });
      expect(out, composable).toContain(
        '{"field":"enabled","name":"enabled","value":"false"}',
      );
    }
  });
  it('an enabled card writes no enabled', async () => {
    for (const enabled of [undefined, 'true']) {
      const out = await hintsOf('card', {
        title: 'Title',
        composable: 'ElevatedCard',
        ...(enabled === undefined ? {} : { enabled }),
      });
      expect(out).not.toContain('"enabled"');
    }
  });
});

describe('weighted child of a row or column (decision 2 of #5692)', () => {
  interface Child {
    layout?: { parent?: string; code?: string[] };
  }
  interface Tree {
    tree: { children?: Child[] };
  }

  /** The `layout` of the one child of a `parent` component, with the child's own `keys`. */
  async function layoutOf(parent: 'row' | 'column', keys: Partial<IntentNode>) {
    const tree: IntentNode = {
      type: T(parent),
      children: [{ type: T('text'), values: { text: 'Title' }, ...keys }],
    };
    const { created } = await applyBatch(ws, [
      { op: 'create_tree', container: CONTAINER, tree },
    ]);
    const root = created.find((c) => c.kind === 'marking' && c.node === 'tree');
    const result = await ws.mcp.call<Tree>('get_code_hints', {
      ref: root!.ref,
      platform: 'compose',
    });
    expect(result.isError, JSON.stringify(result.data)).not.toBe(true);
    return result.data.tree.children![0]!.layout;
  }

  it.each(['row', 'column'] as const)(
    'a %s child with weight 1 and weightFill false writes fill = false',
    async (parent) => {
      const layout = await layoutOf(parent, { weight: 1, weightFill: false });
      expect(layout).toEqual({
        parent,
        weight: 1,
        weightFill: false,
        code: ['Modifier.weight(1f, fill = false)'],
      });
    },
  );

  it.each(['row', 'column'] as const)(
    'a %s child with weight and no weightFill, or true, writes no fill',
    async (parent) => {
      expect((await layoutOf(parent, { weight: 1 }))?.code).toEqual([
        'Modifier.weight(1f)',
      ]);
      expect((await layoutOf(parent, { weight: 2, weightFill: true }))?.code).toEqual([
        'Modifier.weight(2f)',
      ]);
    },
  );

  it.each(['row', 'column'] as const)(
    'a %s child with weightFill false and no weight has no weight line',
    async (parent) => {
      expect(await layoutOf(parent, { weightFill: false })).toEqual({
        parent,
        weightFill: false,
      });
    },
  );
});
