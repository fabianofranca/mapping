import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, ok } from './proposalSupport';
import { seedThread } from './threadSupport';
import { codeOf, connect, createWorkspace } from './workspace';
import type { Connection, Workspace } from './workspace';

// The new reference grammar in the MCP (decision 27): `l` (layer), `c` (conversation) and the
// segments `/f/`, `/e/` and `/r/` after the code. Today's references stay the same, and the
// sufixo estranho continua `invalid-ref`.

let ws: Workspace;
let mcp: Connection;
const dir = () => ws.projectDir('apps/cadastro');
const id = (name: string): string => ws.ids[name] as string;
const base = (letter: string, uuid: string) =>
  `mapping://cadastro/${letter}/${codeOf(uuid)}`;

interface Resolved {
  kind: string;
  ref: string;
  id?: string;
  name?: string | null;
  annotation?: string;
  key?: string;
  value?: unknown;
  entryId?: string;
  rowId?: string;
  project: { name: string };
  [key: string]: unknown;
}

beforeAll(async () => {
  ws = createWorkspace();
  mcp = await connect([ws.root]);
});
afterAll(async () => {
  await mcp?.close();
});

describe('resolve with the new grammar', () => {
  it('layer (l)', async () => {
    const r = ok(await mcp.call<Resolved>('resolve', { ref: base('l', id('LM')) }));
    expect(r).toMatchObject({
      kind: 'layer',
      ref: base('l', id('LM')),
      id: id('LM'),
      name: 'Model',
      project: { name: 'cadastro' },
    });
  });

  it('conversa (c)', async () => {
    const t = seedThread(dir(), {
      anchor: { kind: 'marking', id: id('MF') },
      messages: [{ by: 'human', text: 'Oi' }],
    });
    const r = ok(await mcp.call<Resolved>('resolve', { ref: base('c', t.id) }));
    expect(r).toMatchObject({ kind: 'thread', ref: base('c', t.id), id: t.id });
  });

  it('field, pair and row, with the reference of the annotation that contains them', async () => {
    const field = ok(
      await mcp.call<Resolved>('resolve', { ref: `${base('a', id('AC'))}/f/name` }),
    );
    expect(field).toMatchObject({
      kind: 'field',
      ref: `${base('a', id('AC'))}/f/name`,
      annotation: base('a', id('AC')),
      key: 'name',
      value: 'Contato',
    });
    const entry = ok(
      await mcp.call<Resolved>('resolve', {
        ref: `${base('a', id('AU'))}/e/${codeOf(id('EN'))}`,
      }),
    );
    expect(entry).toMatchObject({
      kind: 'entry',
      annotation: base('a', id('AU')),
      entryId: id('EN'),
    });
    const row = ok(
      await mcp.call<Resolved>('resolve', {
        ref: `${base('a', id('AC'))}/f/attributes/r/${codeOf(id('R1'))}`,
      }),
    );
    expect(row).toMatchObject({
      kind: 'row',
      annotation: base('a', id('AC')),
      key: 'attributes',
      rowId: id('R1'),
    });
  });

  it("today's references stay the same", async () => {
    const m = ok(await mcp.call<Resolved>('resolve', { ref: base('m', id('MF')) }));
    expect(m).toMatchObject({ kind: 'marking', id: id('MF'), name: 'Formulário' });
    const i = ok(await mcp.call<Resolved>('resolve', { ref: base('i', id('I1')) }));
    expect(i.kind).toBe('container');
    const a = ok(await mcp.call<Resolved>('resolve', { ref: base('a', id('AU')) }));
    expect(a.kind).toBe('annotation');
  });

  it('odd suffix, incomplete segment or a field/pair/row that does not exist', async () => {
    for (const bad of [
      `${base('m', id('MF'))}/extra`,
      `${base('m', id('MF'))}?x=1`,
      `${base('a', id('AC'))}/f`,
      `${base('a', id('AC'))}/x/name`,
      `${base('a', id('AC'))}/f/name/r`,
      `${base('l', id('LM'))}/f/name`,
    ]) {
      expect(errorOf(await mcp.call('resolve', { ref: bad })).code, bad).toBe(
        'invalid-ref',
      );
    }
    expect(
      errorOf(await mcp.call('resolve', { ref: `${base('a', id('AC'))}/f/inexistente` }))
        .code,
    ).toBe('not-found');
    expect(
      errorOf(
        await mcp.call('resolve', {
          ref: base('l', 'abcdef12-0000-4000-8000-000000000000'),
        }),
      ).code,
    ).toBe('not-found');
  });
});

describe('the item tools accept the sub-reference', () => {
  it('get_annotation with a field, pair or row returns the annotation that contains them', async () => {
    for (const ref of [
      `${base('a', id('AC'))}/f/name`,
      `${base('a', id('AC'))}/f/attributes/r/${codeOf(id('R1'))}`,
    ]) {
      const a = ok(await mcp.call<{ ref: string }>('get_annotation', { ref }));
      expect(a.ref, ref).toBe(base('a', id('AC')));
    }
    const free = ok(
      await mcp.call<{ ref: string }>('get_annotation', {
        ref: `${base('a', id('AU'))}/e/${codeOf(id('EN'))}`,
      }),
    );
    expect(free.ref).toBe(base('a', id('AU')));
  });

  it('a sub-reference in a marking or container tool is wrong-kind', async () => {
    expect(
      errorOf(await mcp.call('get_marking', { ref: `${base('a', id('AC'))}/f/name` }))
        .code,
    ).toBe('wrong-kind');
    expect(
      errorOf(await mcp.call('get_marking', { ref: base('l', id('LM')) })).code,
    ).toBe('wrong-kind');
  });
});

describe('a nested row address is refused when malformed', () => {
  it('a conversation anchor with a path through a column that is not a table is not found', async () => {
    const bad = `${base('a', id('AC'))}/f/attributes/r/${codeOf(id('R1'))}/f/name/r/${codeOf(id('R1'))}`;
    expect(errorOf(await mcp.call('resolve', { ref: bad })).code).toBe('not-found');
  });

  it('five row segments are invalid-ref', async () => {
    const segment = `/f/c/r/${codeOf(id('R1'))}`;
    const bad = `${base('a', id('AC'))}/f/attributes/r/${codeOf(id('R1'))}${segment.repeat(4)}`;
    expect(errorOf(await mcp.call('resolve', { ref: bad })).code).toBe('invalid-ref');
  });
});

describe('an object level address is refused when malformed', () => {
  it('a subfield under a field that is not an object is not found', async () => {
    const bad = `${base('a', id('AC'))}/f/name/f/deeper`;
    expect(errorOf(await mcp.call('resolve', { ref: bad })).code).toBe('not-found');
  });

  it('more than four containers above a leaf is invalid-ref', async () => {
    const bad = `${base('a', id('AC'))}/f/a/f/b/f/c/f/d/f/e/f/f`;
    expect(errorOf(await mcp.call('resolve', { ref: bad })).code).toBe('invalid-ref');
  });

  it('an empty object level is invalid-ref', async () => {
    const bad = `${base('a', id('AC'))}/f/name/f/`;
    expect(errorOf(await mcp.call('resolve', { ref: bad })).code).toBe('invalid-ref');
  });
});
