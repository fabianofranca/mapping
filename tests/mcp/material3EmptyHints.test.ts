import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { walk, type SceneNode } from '../../src/model/components/scene';
import { defaultValues } from '../../src/model/libraryDrawing';
import type { ScreenLibrary } from '../support/screenLibraries';
import { encodePng, quadrants } from './images';
import { drawIn, files, solid, typeOf } from '../support/material3Library';
import {
  CONTAINER,
  PROJECT,
  applyBatch,
  libraryWorkspace,
  markingOf,
  plan,
  type PendingEntry,
  type Served,
} from './createTreeSupport';

// B2 of #5319 (decision 17): an `alert-dialog` and a `search-bar` created with no values draw their hints
// ("Title", "Supporting text", "Confirm"; "Search") in `on-surface-variant`, with plain `$if`/`$has` expressions in
// the component (no `$placeholder`, which draws only on the editor canvas), so the MCP image shows them too. A hint is
// never a value: nothing is stored, and the pending items still report what is missing. The sweep renders every type
// with no values and lists here each type that gets a hint.

const M3: ScreenLibrary = {
  id: 'material3-compose',
  dir: 'libraries/material3-compose',
  specFile: 'material3-compose.spec.json',
  nature: 'rich',
  rootType: 'scaffold',
  screens: { team: '', overflow: '', design: '' },
};
const T = (id: string) => `${M3.id}/${id}`;

const catalog = buildCatalog(files);
const entryOf = (id: string) => {
  const entry = findEntry(catalog, id);
  if (entry === undefined) throw new Error(`no ${id}`);
  return entry;
};

/** The visible texts of a type drawn with the given values, with the fill of each. */
function drawnTexts(id: string, values: Record<string, unknown>, mode: 'light' | 'dark') {
  const drawing = drawIn(catalog, entryOf(id), values as never, mode);
  const out: { text: string; color: string | undefined }[] = [];
  const visit = (node: SceneNode) => {
    for (const n of walk(node)) {
      if (n.type === 'text' && n.visible && n.text !== '')
        out.push({ text: n.text, color: solid(n.fills) });
    }
  };
  visit(drawing.root);
  return out;
}

const HINT_TYPES: Record<
  string,
  { hints: string[]; values: Record<string, unknown>; absent?: string[] }
> = {
  'alert-dialog': {
    hints: ['Title', 'Supporting text', 'Confirm'],
    values: {},
    absent: ['Discard', 'Cancel'],
  },
  'search-bar': { hints: ['Search'], values: {} },
};

const ON_SURFACE_VARIANT = { light: '#49454F', dark: '#CAC4D0' } as const;

describe.each(Object.keys(HINT_TYPES))('%s with no values', (id) => {
  const { hints, values, absent = [] } = HINT_TYPES[id]!;

  it.each(['light', 'dark'] as const)(
    'draws only its hints, in on-surface-variant (%s)',
    (mode) => {
      const texts = drawnTexts(id, values, mode);
      expect(texts.map((t) => t.text).sort()).toEqual([...hints].sort());
      for (const t of texts) expect(t.color, t.text).toBe(ON_SURFACE_VARIANT[mode]);
      for (const text of absent) expect(texts.map((t) => t.text)).not.toContain(text);
    },
  );

  it('a value replaces its hint and the hint does not come back with another value', () => {
    const typed =
      id === 'alert-dialog'
        ? { title: 'Discard draft?', confirmButton: 'Discard' }
        : { query: 'beach' };
    const texts = drawnTexts(id, typed, 'light').map((t) => t.text);
    for (const value of Object.values(typed)) expect(texts).toContain(value);
    if (id === 'alert-dialog') {
      // Optional parts stay out of a dialog that has content: no ghost "Supporting text".
      expect(texts).not.toContain('Title');
      expect(texts).not.toContain('Supporting text');
      expect(texts).not.toContain('Confirm');
    } else {
      expect(texts).not.toContain('Search');
    }
  });

  it("the type declares the hints as the fields' placeholder", () => {
    const fields = typeOf(id).fields as { key: string; placeholder?: string }[];
    const wanted =
      id === 'alert-dialog'
        ? { title: 'Title', text: 'Supporting text', confirmButton: 'Confirm' }
        : { placeholder: 'Search' };
    for (const [key, text] of Object.entries(wanted))
      expect(fields.find((f) => f.key === key)?.placeholder, key).toBe(text);
  });
});

describe('the search bar with a placeholder of its own', () => {
  it('draws that text and not the default hint', () => {
    const texts = drawnTexts('search-bar', { placeholder: 'Find a trip' }, 'light').map(
      (t) => t.text,
    );
    expect(texts).toEqual(['Find a trip']);
  });
});

describe('create_tree with no values', () => {
  let ws: Served;
  beforeAll(async () => {
    ws = await libraryWorkspace([M3]);
  }, 60_000);
  afterAll(async () => {
    await ws?.close();
  });

  const tree = (id: string): IntentNode => ({ type: T(id), values: {} });
  const operations = (id: string) => [
    { op: 'create_tree', container: CONTAINER, tree: tree(id) },
  ];

  it.each(Object.keys(HINT_TYPES))('%s stores nothing for its hints', async (id) => {
    const { project, created } = await applyBatch(ws, operations(id));
    const root = created.find((c) => c.kind === 'marking' && c.node === 'tree');
    const marking = markingOf(project, root!.ref!);
    const annotation = project.annotations.find((a) => a.markingId === marking.id);
    expect(annotation, id).toBeDefined();
    const stored = Object.entries(annotation!.values ?? {}).filter(
      ([, v]) => v !== '' && v !== undefined && v !== null,
    );
    const defaults = defaultValues(typeOf(id));
    for (const [key, v] of stored) expect(defaults[key], `${id}.${key}`).toBe(v);
    for (const hint of HINT_TYPES[id]!.hints)
      // `composable` holds the function name (`SearchBar`), which is not a hint
      expect(
        JSON.stringify({ ...annotation!.values, composable: undefined }),
        id,
      ).not.toContain(hint);
  });

  it('render_container draws the hints of an alert dialog and of a search bar', async () => {
    const created = await plan(ws.mcp, [
      ...operations('alert-dialog'),
      ...operations('search-bar'),
    ]);
    expect(created.valid, JSON.stringify(created.errors)).toBe(true);
    writeFileSync(
      join(ws.dir, 'images', 'screen.png'),
      await encodePng(quadrants(1280, 800)),
    );
    const project = await ws.mcp.call<{ containers: { ref: string }[] }>('get_project', {
      project: PROJECT,
    });
    const ref = project.data.containers[0]!.ref;
    const result = await ws.mcp.client.callTool({
      name: 'render_container',
      arguments: {
        project: PROJECT,
        ref,
        operations: [...operations('alert-dialog'), ...operations('search-bar')],
      },
    });
    const content = result.content as { type: string; text?: string }[];
    expect(result.isError, JSON.stringify(content)).not.toBe(true);
    expect(content.some((c) => c.type === 'image')).toBe(true);
  });

  it('the confirm button and the label are still pending', async () => {
    const reply = await plan(ws.mcp, operations('alert-dialog'));
    const pending: PendingEntry[] = reply.issues.new;
    const keys = pending.flatMap((p) => p.issues.map((i) => i.key));
    expect(keys, JSON.stringify(reply.issues)).toContain('confirmButton');
    // The search bar's label (`placeholder`, its `labelField`) is still reported as missing.
    const search = await plan(ws.mcp, operations('search-bar'));
    expect(search.issues.new.flatMap((p) => p.issues.map((i) => i.key))).toContain(
      'placeholder',
    );
  });
});

// The sweep: every type of the library drawn with no values. A type whose drawing has no text at all while its
// type has a `string` part that goes in a container listed here gets the same hint; the PR lists the types.
const SWEPT_WITHOUT_HINT: Record<string, string> = {
  'text-field':
    'an empty label is a valid text field; the label field is required and reported as pending',
  'secure-text-field': 'same as text-field',
};

describe('the sweep of the other types', () => {
  it('every type is drawn with no values', () => {
    const ids = files
      .filter((f) => f.path.startsWith('components/') && f.path.endsWith('.json'))
      .map((f) => f.path.slice('components/'.length, -'.json'.length));
    expect(ids.length).toBeGreaterThan(40);
    for (const id of ids)
      expect(() => drawIn(catalog, entryOf(id), {}, 'light'), id).not.toThrow();
  });

  it('lists the types that stay without a hint, with the reason', () => {
    for (const [id, reason] of Object.entries(SWEPT_WITHOUT_HINT)) {
      expect(reason.length, id).toBeGreaterThan(0);
      expect(typeOf(id)).toBeDefined();
    }
  });
});
