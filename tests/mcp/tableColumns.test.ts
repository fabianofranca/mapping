import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectIndex, serialize, specFiles } from '../../src/model';
import { parseAnyRef } from '../../src/model/refGrammar';
import { createServer } from '../../mcp/server';
import { colsProject, withItems } from '../model/tableColumnsFixture';
import { acceptAllAndApply, readProject, readProposal } from './proposalSupport';
import { allIds, codeOf, PNG_1X1, uuidFor, withUuids } from './workspace';

// Custom columns and section rows in the MCP (stage #5100, A3, decision 24): `columns` in `create_annotation`,
// `update_annotation`, `create_marking`, `create_style` and `update_style` (new ids, `null` drops), section rows
// through `values`, `get_annotation` with `from`, the `/r/<row>/c/<id>` address, and the proposal format that carries
// the columns (an earlier reader refuses it). The project is the `colsProject()` of the model tests with UUID ids.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let base: string;
let dir: string;
let client: Client;
let uuids: Record<string, string>;

const id = (name: string): string => uuids[name] as string;
const ref = (letter: string, name: string): string =>
  `mapping://cols/${letter}/${codeOf(id(name))}`;

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  if (text.startsWith('MCP error')) throw new Error(text);
  const data = JSON.parse(text) as Doc;
  return result.isError === true ? { isError: true, ...data } : data;
}

const plan = (operations: unknown[]) =>
  call('plan_changes', { project: 'cols', operations });
const propose = (title: string, operations: unknown[]) =>
  call('propose_changes', { project: 'cols', title, operations });

const DONE = { id: 'done', name: 'Done', type: 'boolean' };
const NAME = { id: 'name', name: 'name', type: 'string' };
const QTY = { id: 'qty', name: 'qty', type: 'number' };

const stored = (name: string) =>
  projectIndex(readProject(dir)).annotations.get(id(name))!;

beforeAll(async () => {
  const project = withItems(colsProject(), [
    { _id: uuidFor('ROW1'), name: 'bolt', qty: 2 },
    { _id: uuidFor('ROW2'), name: 'nut' },
  ]);
  uuids = Object.fromEntries([...allIds(project)].map((x) => [x, uuidFor(x)]));
  base = mkdtempSync(join(tmpdir(), 'mapping-table-columns-'));
  dir = join(base, 'cols');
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

describe('reading', () => {
  it('get_annotation shows the resolved columns of each custom-columns field with where they come from', async () => {
    const own = await call('get_annotation', { project: 'cols', ref: ref('a', 'A1') });
    expect(own.columns.items.from).toBe('spec');
    expect(own.columns.items.columns.map((c: Doc) => c.id)).toEqual(['name', 'qty']);
    expect(own.columns.items.columns[0]).toMatchObject({ fixed: true, required: true });
    expect(own.columns.plain).toBeUndefined();
  });

  it('the /r/<row>/c/<column id> address resolves in resolve and parses in refs', async () => {
    const row = `${ref('a', 'A1')}/f/items/r/${codeOf(id(uuidFor('ROW1')))}`;
    const parsed = parseAnyRef(`${row}/c/qty`);
    expect(parsed?.ref).toMatchObject({ type: 'row', cell: 'qty', column: true });
    const resolved = await call('resolve', { project: 'cols', ref: `${row}/c/qty` });
    expect(resolved, JSON.stringify(resolved)).toMatchObject({
      kind: 'row',
      cell: 'qty',
      cellValue: 2,
    });
    const missing = await call('resolve', { project: 'cols', ref: `${row}/c/nope` });
    expect(missing.isError).toBe(true);
    // `/f/<key>` keeps naming a declared column, and `/c/` must end the address of a row.
    expect(parseAnyRef(`${row}/f/qty`)?.ref).toMatchObject({ cell: 'qty' });
    expect(parseAnyRef(`${ref('a', 'A1')}/f/items/c/qty`)).toBeNull();
    expect(parseAnyRef(`${row}/c/qty/f/x`)).toBeNull();
  });
});

describe('columns in update_annotation', () => {
  it('writes the list whole, gives a new column an id, and section rows go through values', async () => {
    const result = await propose('Columns', [
      {
        op: 'update_annotation',
        annotation: ref('a', 'A1'),
        columns: { items: [NAME, QTY, { name: 'Note', type: 'string' }, DONE] },
        values: { items: [{ _section: 'Parts' }, { name: 'bolt', qty: 3, done: true }] },
      },
    ]);
    expect(result.proposed, JSON.stringify(result)).toBe(true);
    acceptAllAndApply(dir, result.proposal.id as string);
    const a = stored('A1');
    const list = (a.columns as Doc).items as Doc[];
    expect(list.map((c) => [c.name, c.type])).toEqual([
      ['name', 'string'],
      ['qty', 'number'],
      ['Note', 'string'],
      ['Done', 'boolean'],
    ]);
    // The column without an id got one of its own; the ones given kept theirs.
    expect(list[2]!.id).toMatch(/^c./);
    expect(list.map((c) => c.id)).toContain('done');
    const rows = (a.values as Doc).items as Doc[];
    expect(rows[0]).toMatchObject({ _section: 'Parts' });
    expect(rows[0]!._id).toEqual(expect.any(String));
    expect(rows[1]).toMatchObject({ name: 'bolt', qty: 3, done: true });
  });

  it('refuses what the model refuses: a fixed column dropped or renamed, a duplicate name, a bad id', async () => {
    const op = (columns: unknown) => ({
      op: 'update_annotation',
      annotation: ref('a', 'A1'),
      columns: { items: columns },
    });
    for (const [columns, code] of [
      [[QTY], 'fixed-column'],
      [[{ ...NAME, name: 'Other' }, QTY], 'fixed-column'],
      [[NAME, { id: 'x', name: 'QTY', type: 'number' }, QTY], 'column-name-taken'],
      [[NAME, { id: '_id', name: 'Z', type: 'string' }], 'invalid-arguments'],
      [[], 'invalid-arguments'],
    ] as const) {
      const result = await plan([op(columns)]);
      expect(result.valid, JSON.stringify(columns)).toBe(false);
      expect((result.errors as Doc[])[0]!.code).toBe(code);
    }
    const unknownField = await plan([
      {
        op: 'update_annotation',
        annotation: ref('a', 'A1'),
        columns: { plain: [{ name: 'x', type: 'string' }] },
      },
    ]);
    expect(unknownField.valid).toBe(false);
    expect((unknownField.errors as Doc[])[0]!.code).toBe('not-custom-columns');
  });

  it("null drops the annotation's own list, so it follows the declared columns again", async () => {
    const result = await propose('Reset', [
      { op: 'update_annotation', annotation: ref('a', 'A1'), columns: { items: null } },
    ]);
    expect(result.proposed, JSON.stringify(result)).toBe(true);
    acceptAllAndApply(dir, result.proposal.id as string);
    expect(stored('A1').columns).toBeUndefined();
  });

  it('refuses a cell that does not fit its column and a section row in a table without sections', async () => {
    const bad = await plan([
      {
        op: 'update_annotation',
        annotation: ref('a', 'A1'),
        values: { items: [{ name: 'x', qty: 'many' }] },
      },
    ]);
    expect(bad.valid).toBe(false);
    expect((bad.errors as Doc[])[0]!.code).toBe('invalid-value');
    const unknownColumn = await plan([
      {
        op: 'update_annotation',
        annotation: ref('a', 'A1'),
        values: { items: [{ name: 'x', nope: 1 }] },
      },
    ]);
    expect(unknownColumn.valid).toBe(false);
    expect((unknownColumn.errors as Doc[])[0]!.code).toBe('unknown-field');
  });
});

describe('columns in create_annotation, create_marking and the styles', () => {
  it('create_annotation and the annotation of create_marking take columns and use their ids in values', async () => {
    const result = await propose('Create', [
      {
        op: 'create_annotation',
        as: '$a',
        marking: ref('m', 'M1'),
        type: 'cols/chip',
        columns: { items: [NAME, DONE] },
        values: { items: [{ name: 'one', done: false }] },
      },
      {
        op: 'create_marking',
        as: '$m',
        rect: { x: 300, y: 300, width: 20, height: 20 },
        annotation: {
          type: 'cols/chip',
          columns: { items: [NAME, { id: 'tag', name: 'Tag', type: 'string' }] },
          values: { items: [{ name: 'two', tag: 'x' }] },
        },
      },
    ]);
    expect(result.proposed, JSON.stringify(result)).toBe(true);
    const applied = acceptAllAndApply(dir, result.proposal.id as string);
    const made = applied.annotations.filter((a) => a.id !== id('A1') && a.type !== null);
    const lists = made.map((a) => ((a.columns as Doc).items as Doc[]).map((c) => c.id));
    expect(lists).toContainEqual(['name', 'done']);
    expect(lists).toContainEqual(['name', 'tag']);
  });

  it("create_style and update_style take columns the same way; null drops the style's list", async () => {
    const created = await propose('Style', [
      {
        op: 'create_style',
        as: '$s',
        type: 'cols/chip',
        name: 'Compact',
        columns: { items: [NAME, { name: 'Extra', type: 'number' }] },
      },
    ]);
    expect(created.proposed, JSON.stringify(created)).toBe(true);
    const applied = acceptAllAndApply(dir, created.proposal.id as string);
    const style = (applied.styles ?? []).find((s) => s.name === 'Compact')!;
    expect(style.columns!.items!.map((c) => c.name)).toEqual(['name', 'Extra']);
    const updated = await propose('Style update', [
      {
        op: 'update_style',
        style: style.id,
        columns: { items: [NAME, QTY, { id: 'e2', name: 'Extra 2', type: 'string' }] },
      },
    ]);
    expect(updated.proposed, JSON.stringify(updated)).toBe(true);
    const after = acceptAllAndApply(dir, updated.proposal.id as string);
    expect(
      (after.styles ?? []).find((s) => s.id === style.id)!.columns!.items!.length,
    ).toBe(3);
    const dropped = await propose('Style reset', [
      { op: 'update_style', style: style.id, columns: { items: null } },
    ]);
    const last = acceptAllAndApply(dir, dropped.proposal.id as string);
    expect((last.styles ?? []).find((s) => s.id === style.id)!.columns).toBeUndefined();
  });
});

describe('the proposal format', () => {
  it('a proposal that carries columns is written at the new format version, and an earlier reader refuses it', async () => {
    const result = await propose('Format', [
      {
        op: 'update_annotation',
        annotation: ref('a', 'A1'),
        columns: { items: [NAME, QTY, { id: 'extra', name: 'Extra', type: 'string' }] },
      },
    ]);
    expect(result.proposed, JSON.stringify(result)).toBe(true);
    const file = join(dir, result.files.proposal as string);
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Doc;
    expect(raw.formatVersion).toBe(20);
    const proposal = readProposal(dir, result.proposal.id as string);
    expect(proposal.formatVersion).toBe(20);
    // The same file at an earlier version is refused with the version named.
    writeFileSync(file, JSON.stringify({ ...raw, formatVersion: 19 }));
    expect(() => readProposal(dir, result.proposal.id as string)).toThrow(
      /columns only exist in formatVersion 20 or later/,
    );
    writeFileSync(file, JSON.stringify(raw));
  });

  it('a proposal with no columns keeps the version it had', async () => {
    const result = await propose('Plain', [
      {
        op: 'update_annotation',
        annotation: ref('a', 'A1'),
        values: { plain: [{ text: 'x' }] },
      },
    ]);
    expect(result.proposed, JSON.stringify(result)).toBe(true);
    const raw = JSON.parse(
      readFileSync(join(dir, result.files.proposal as string), 'utf8'),
    ) as Doc;
    expect(raw.formatVersion).toBeLessThan(20);
  });

  it('plan_changes and propose_changes agree: the plan summarizes what the proposal then writes', async () => {
    const operations = [
      {
        op: 'update_annotation',
        annotation: ref('a', 'A1'),
        columns: { items: [NAME, QTY, { id: 'extra', name: 'Extra', type: 'string' }] },
      },
    ];
    const planned = await plan(operations);
    expect(planned.valid, JSON.stringify(planned)).toBe(true);
    const proposed = await propose('Round trip', operations);
    expect(proposed.proposed).toBe(true);
    const applied = acceptAllAndApply(dir, proposed.proposal.id as string);
    const a = applied.annotations.find((x) => x.id === id('A1'))!;
    expect(((a.columns as Doc).items as Doc[]).map((c) => c.id)).toEqual([
      'name',
      'qty',
      'extra',
    ]);
  });
});

describe('columns in create_tree', () => {
  it('a node takes `columns`; update_tree does not', async () => {
    const created = await plan([
      {
        op: 'create_tree',
        container: undefined,
        tree: { type: 'cols/chip', columns: { items: [NAME, DONE] } },
      },
    ]);
    // The type of the fixture has no component, so the tree is refused for that, never for the key.
    const text = JSON.stringify(created);
    expect(text).not.toContain('unknown key `columns`');
    const updated = await plan([
      {
        op: 'update_tree',
        marking: ref('m', 'M1'),
        tree: {
          type: 'cols/chip',
          ref: ref('a', 'A1'),
          columns: { items: [NAME, DONE] },
        },
      },
    ]);
    expect(JSON.stringify(updated)).toContain('unknown key `columns`');
  });
});
