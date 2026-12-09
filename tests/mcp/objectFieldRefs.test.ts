import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addTableRow,
  serialize,
  setFieldValue,
  setTableCell,
  specFiles,
  type Project,
} from '../../src/model';
import { createServer } from '../../mcp/server';
import { objectProject } from '../model/objectFixtures';
import { readThread } from './threadSupport';
import { allIds, codeOf, PNG_1X1, uuidFor, withUuids } from './workspace';

// Object fields over the MCP (stage #4557, OB3, decisions 16, 17 and 18): `resolve`, `get_annotation`, `refs` and
// `backlinks` of a subfield, and the conversations opened on a subfield and on a subfield inside a row. The project is
// the `objectProject()` of the model tests with UUID ids.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const field = (annotationId: string, key: string) => ({ annotationId, key });

/** `A` points at `A2`'s subfield and chip; `L` has a row with a price, a tier and a reference in its object column. */
function world(): Project {
  let p = objectProject();
  p = setFieldValue(p, 'A', ['variant', 'category'], 'b');
  p = setFieldValue(p, 'A2', ['form', 'fieldName'], 'email');
  p = addTableRow(p, 'A2', 'filters.chips', 'C1');
  p = setTableCell(p, 'A2', 'filters', 'C1', 'label', 'Primary');
  p = setFieldValue(p, 'A', ['meta', 'owner'], field('A2', 'form.fieldName'));
  p = setFieldValue(p, 'A', 'link', { annotationId: 'A2', key: 'filters', rowId: 'C1' });
  p = addTableRow(p, 'L', 'items', 'R1');
  p = setTableCell(p, 'L', 'items', 'R1', 'name', 'Basic');
  p = setTableCell(p, 'L', 'items', 'R1', 'price.amount', 5);
  p = setTableCell(p, 'L', 'items', 'R1', 'price.link', field('A2', 'form.fieldName'));
  p = addTableRow(p, 'L', 'items', 'T1', { rowId: 'R1', column: 'price.tiers' });
  p = setTableCell(p, 'L', 'items', 'T1', 'name', 'Bulk');
  return p;
}

let base: string;
let dir: string;
let client: Client;
let uuids: Record<string, string>;

const id = (name: string): string => uuids[name] as string;
const at = (name: string) => `mapping://objects/a/${codeOf(id(name))}`;
const rowCode = (name: string) => codeOf(id(name));

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  if (text.startsWith('MCP error')) throw new Error(text);
  const data = JSON.parse(text) as Doc;
  return result.isError === true ? { isError: true, ...data } : data;
}
const errorCode = (doc: Doc): string => (doc.isError ? doc.error.code : 'ok');

beforeAll(async () => {
  const project = world();
  const all = allIds(project);
  for (const row of ['C1', 'R1', 'T1']) all.add(row);
  uuids = Object.fromEntries([...all].map((x) => [x, uuidFor(x)]));
  base = mkdtempSync(join(tmpdir(), 'mapping-object-refs-'));
  dir = join(base, 'objects');
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'images', 'a.png'), PNG_1X1);
  writeFileSync(
    join(dir, 'mapping.json'),
    withUuids(serialize(project), Object.keys(uuids)),
  );
  for (const [file, content] of specFiles(project)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});
afterAll(async () => {
  await client?.close();
});

describe('resolve of a subfield', () => {
  it('gives the field, its dotted key, the value and its own address', async () => {
    const ref = `${at('A')}/f/variant/f/category`;
    const r = await call('resolve', { ref });
    expect(r).toMatchObject({
      kind: 'field',
      ref,
      annotation: at('A'),
      key: 'variant.category',
      value: 'b',
    });
  });

  it('reads a subfield two objects down, and an object as a whole', async () => {
    const deep = await call('resolve', { ref: `${at('A')}/f/meta/f/deep/f/count` });
    expect(deep).toMatchObject({ kind: 'field', key: 'meta.deep.count' });
    const whole = await call('resolve', { ref: `${at('A')}/f/form` });
    expect(whole).toMatchObject({ kind: 'field', key: 'form' });
    expect(whole.value).toMatchObject({ fieldName: null });
  });

  it('a path that does not fit the type is not found', async () => {
    for (const bad of [
      `${at('A')}/f/variant/f/nope`,
      `${at('A')}/f/title/f/x`,
      `${at('A')}/f/variant/f/kind/f/x`,
      `${at('A')}/f/variant/r/${rowCode('C1')}`,
    ]) {
      expect(errorCode(await call('resolve', { ref: bad })), bad).toBe('not-found');
    }
  });

  it('more levels than the cap is invalid-ref', async () => {
    const deep = `${at('A')}/f/a/f/b/f/c/f/d/f/e/f/f`;
    expect(errorCode(await call('resolve', { ref: deep }))).toBe('invalid-ref');
  });

  it('a row of a table inside an object is a row; its key is the top-level field', async () => {
    const ref = `${at('A2')}/f/filters/f/chips/r/${rowCode('C1')}`;
    const r = await call('resolve', { ref });
    expect(r).toMatchObject({
      kind: 'row',
      ref,
      annotation: at('A2'),
      key: 'filters',
      rowId: id('C1'),
      index: 0,
    });
    expect(r.value).toMatchObject({ _id: id('C1'), label: 'Primary' });
  });

  it('a row of a table inside a row object, and a subfield below a row', async () => {
    const tier = `${at('L')}/f/items/r/${rowCode('R1')}/f/price/f/tiers/r/${rowCode('T1')}`;
    expect(await call('resolve', { ref: tier })).toMatchObject({
      kind: 'row',
      ref: tier,
      key: 'items',
      rowId: id('T1'),
    });
    const cell = `${at('L')}/f/items/r/${rowCode('R1')}/f/price/f/amount`;
    const r = await call('resolve', { ref: cell });
    expect(r).toMatchObject({
      kind: 'row',
      ref: cell,
      key: 'items',
      rowId: id('R1'),
      cell: 'price.amount',
      cellValue: 5,
    });
    expect(
      errorCode(await call('resolve', { ref: `${cell.replace('amount', 'nope')}` })),
    ).toBe('not-found');
  });
});

describe('the annotation tools with objects', () => {
  it('get_annotation with a subfield address returns the annotation with the nested object values', async () => {
    const a = await call('get_annotation', {
      ref: `${at('A')}/f/variant/f/category`,
    });
    expect(a.ref).toBe(at('A'));
    expect(a.values.variant).toMatchObject({ kind: 'initial', category: 'b' });
    expect(a.values.meta.owner).toBeTruthy();
  });

  it('refs and backlinks carry the dotted path of a subfield, of a cell in a row object and of a row', async () => {
    const source = await call('get_annotation', { ref: at('A') });
    expect(source.refs.map((r: Doc) => [r.field, r.row, r.column])).toEqual([
      ['meta.owner', null, null],
      ['link', null, null],
    ]);
    expect(source.refs[0].target).toMatchObject({
      kind: 'field',
      key: 'form.fieldName',
      annotation: at('A2'),
    });
    expect(source.refs[1].target).toMatchObject({ kind: 'row', key: 'filters' });
    const list = await call('get_annotation', { ref: at('L') });
    expect(list.refs.map((r: Doc) => [r.field, r.row, r.column])).toEqual([
      ['items[1].price.link', 0, 'price.link'],
    ]);
    const target = await call('get_annotation', { ref: at('A2') });
    const fields = target.backlinks.flatMap((b: Doc) => b.fields as Doc[]);
    expect(fields.map((f: Doc) => f.field).sort()).toEqual([
      'items[1].price.link',
      'link',
      'meta.owner',
    ]);
  });

  it('get_marking carries the same paths', async () => {
    const m = await call('get_marking', {
      ref: `mapping://objects/m/${codeOf(id('M1'))}`,
    });
    const annotation = (m.layers[0].annotations as Doc[])[0]!;
    expect((annotation.refs as Doc[]).map((r) => r.field)).toEqual([
      'meta.owner',
      'link',
    ]);
  });
});

describe('conversations on a subfield', () => {
  it('open_thread on a subfield stores a field anchor with the dotted key', async () => {
    const ref = `${at('A')}/f/variant/f/category`;
    const opened = await call('open_thread', {
      project: 'objects',
      anchor: ref,
      text: 'Is b right?',
    });
    expect(opened.opened).toBe(true);
    expect(opened.anchor).toMatchObject({ kind: 'field', ref });
    expect(readThread(dir, opened.id as string).anchor).toEqual({
      kind: 'field',
      annotationId: id('A'),
      key: 'variant.category',
    });
    const listed = await call('list_threads', { project: 'objects', status: 'all' });
    expect(listed.threads.map((t: Doc) => t.anchor)).toContain(ref);
    const got = await call('get_thread', {
      ref: `mapping://objects/c/${(opened.id as string).slice(0, 8)}`,
    });
    expect(got.anchor).toMatchObject({ kind: 'field', ref });
  });

  it('open_thread on a subfield inside a row anchors at the row', async () => {
    const cell = `${at('L')}/f/items/r/${rowCode('R1')}/f/price/f/amount`;
    const rowRef = `${at('L')}/f/items/r/${rowCode('R1')}`;
    const opened = await call('open_thread', {
      project: 'objects',
      anchor: cell,
      text: 'Is 5 right?',
    });
    expect(opened.opened).toBe(true);
    expect(opened.anchor).toMatchObject({ kind: 'row', ref: rowRef });
    expect(readThread(dir, opened.id as string).anchor).toEqual({
      kind: 'row',
      annotationId: id('L'),
      key: 'items',
      rowId: id('R1'),
    });
  });

  it('a row of a table inside an object is an anchor with its own address', async () => {
    const ref = `${at('A2')}/f/filters/f/chips/r/${rowCode('C1')}`;
    const opened = await call('open_thread', {
      project: 'objects',
      anchor: ref,
      text: 'Chip?',
    });
    expect(opened.anchor).toMatchObject({ kind: 'row', ref });
    expect(readThread(dir, opened.id as string).anchor).toMatchObject({
      kind: 'row',
      key: 'filters',
      rowId: id('C1'),
    });
  });

  it('a subfield that does not exist is not an anchor', async () => {
    const bad = await call('open_thread', {
      project: 'objects',
      anchor: `${at('A')}/f/variant/f/nope`,
      text: 'x',
    });
    expect(errorCode(bad)).toBe('anchor-not-found');
  });
});
