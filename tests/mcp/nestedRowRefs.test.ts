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
import { nestedWorld } from '../model/nestedFixtures';
import { readThread } from './threadSupport';
import { allIds, codeOf, PNG_1X1, uuidFor, withUuids } from './workspace';

// Nested rows over the MCP (stage #4119, NT3, decisions 15 and 16): `resolve`, `get_annotation`, `refs`/`backlinks` and
// the conversations of a row of a nested table. The project is the `nestedWorld()` of the model tests with UUID ids.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const rowRef = (rowId: string) => ({ annotationId: 'P', key: 'variations', rowId });

/** `nestedWorld()` plus the chooser's references: `pick` and `picks[1].choice` → O1, `picks[1].inner[1].target` → O2. */
function referencedWorld(): Project {
  let p = nestedWorld();
  p = setFieldValue(p, 'C', 'pick', rowRef('O1'));
  p = addTableRow(p, 'C', 'picks', 'P1');
  p = setTableCell(p, 'C', 'picks', 'P1', 'choice', rowRef('O1'));
  p = addTableRow(p, 'C', 'picks', 'I1', { rowId: 'P1', column: 'inner' });
  p = setTableCell(p, 'C', 'picks', 'I1', 'target', rowRef('O2'));
  return p;
}

let base: string;
let dir: string;
let client: Client;
let uuids: Record<string, string>;

const id = (name: string): string => uuids[name] as string;
const annotationRef = (name: string) => `mapping://nested/a/${codeOf(id(name))}`;
const rowAt = (...path: string[]): string => {
  const [first, ...rest] = path;
  const tail = rest.map((part, i) =>
    i % 2 === 0 ? `/f/${part}` : `/r/${codeOf(id(part))}`,
  );
  return `${annotationRef('P')}/f/variations/r/${codeOf(id(first as string))}${tail.join('')}`;
};

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  if (text.startsWith('MCP error')) throw new Error(text);
  const data = JSON.parse(text) as Doc;
  return result.isError === true ? { isError: true, ...data } : data;
}
const errorCode = (doc: Doc): string => (doc.isError ? doc.error.code : 'ok');

beforeAll(async () => {
  const project = referencedWorld();
  const all = allIds(project);
  for (const row of ['V1', 'V2', 'O1', 'O2', 'O3', 'X1', 'P1', 'I1']) all.add(row);
  uuids = Object.fromEntries([...all].map((x) => [x, uuidFor(x)]));
  base = mkdtempSync(join(tmpdir(), 'mapping-nested-'));
  dir = join(base, 'nested');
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

describe('resolve of a nested row', () => {
  it('level 1 stays as it was', async () => {
    const r = await call('resolve', { ref: rowAt('V1') });
    expect(r).toMatchObject({
      kind: 'row',
      ref: rowAt('V1'),
      key: 'variations',
      rowId: id('V1'),
      index: 0,
    });
  });

  it('level 2 gives the nested row, its address and its index in its own table', async () => {
    const r = await call('resolve', { ref: rowAt('V1', 'options', 'O2') });
    expect(r).toMatchObject({
      kind: 'row',
      ref: rowAt('V1', 'options', 'O2'),
      annotation: annotationRef('P'),
      key: 'variations',
      rowId: id('O2'),
      index: 1,
    });
    expect(r.value).toMatchObject({ _id: id('O2'), value: 'White' });
  });

  it('level 3 gives the innermost row', async () => {
    const r = await call('resolve', {
      ref: rowAt('V1', 'options', 'O1', 'extras', 'X1'),
    });
    expect(r).toMatchObject({
      kind: 'row',
      ref: rowAt('V1', 'options', 'O1', 'extras', 'X1'),
      rowId: id('X1'),
      index: 0,
    });
  });

  it('a path through a column that is not a table, a row of another table or a missing row is not found', async () => {
    for (const bad of [
      rowAt('V1', 'section', 'O1'),
      rowAt('V2', 'options', 'O1'),
      rowAt('V1', 'nope', 'O1'),
      `${rowAt('V1')}/f/options/r/ffffffff`,
    ]) {
      expect(errorCode(await call('resolve', { ref: bad })), bad).toBe('not-found');
    }
  });

  it('a path deeper than four rows or with a bad segment is invalid-ref', async () => {
    const deep = `${rowAt('V1', 'options', 'O1', 'extras', 'X1')}/f/a/r/${codeOf(id('X1'))}/f/b/r/${codeOf(id('X1'))}`;
    for (const bad of [
      deep,
      `${rowAt('V1')}/f/options/r`, // an empty row code
      `${rowAt('V1')}/x/options/r/abc`,
    ]) {
      expect(errorCode(await call('resolve', { ref: bad })), bad).toBe('invalid-ref');
    }
  });
});

describe('the annotation tools with nested tables', () => {
  it('get_annotation with a nested address returns the annotation whose values hold the nested rows with their _id', async () => {
    const a = await call('get_annotation', { ref: rowAt('V1', 'options', 'O1') });
    expect(a.ref).toBe(annotationRef('P'));
    const variations = a.values.variations as Doc[];
    expect(variations.map((r) => r._id)).toEqual([id('V1'), id('V2')]);
    const options = variations[0]!.options as Doc[];
    expect(options.map((r) => [r._id, r.value])).toEqual([
      [id('O1'), 'Black'],
      [id('O2'), 'White'],
    ]);
    expect((options[0]!.extras as Doc[]).map((r) => r._id)).toEqual([id('X1')]);
  });

  it('refs and backlinks give the extended path of a nested cell, with row and column of the innermost row', async () => {
    const chooser = await call('get_annotation', { ref: annotationRef('C') });
    expect(chooser.refs.map((r: Doc) => [r.field, r.row, r.column])).toEqual([
      ['pick', null, null],
      ['picks[1].choice', 0, 'choice'],
      ['picks[1].inner[1].target', 0, 'target'],
    ]);
    const picker = await call('get_annotation', { ref: annotationRef('P') });
    const fields = picker.backlinks[0].fields as Doc[];
    expect(fields.map((f) => [f.field, f.row, f.column])).toEqual([
      ['pick', null, null],
      ['picks[1].choice', 0, 'choice'],
      ['picks[1].inner[1].target', 0, 'target'],
    ]);
  });

  it('get_marking carries the same paths', async () => {
    const m = await call('get_marking', {
      ref: `mapping://nested/m/${codeOf(id('M2'))}`,
    });
    const annotation = (m.layers[0].annotations as Doc[])[0]!;
    expect((annotation.refs as Doc[]).map((r) => r.field)).toEqual([
      'pick',
      'picks[1].choice',
      'picks[1].inner[1].target',
    ]);
  });
});

describe('conversations on a nested row', () => {
  let threadId = '';

  it('open_thread anchors at the stored row id and shows the nested address', async () => {
    const ref = rowAt('V1', 'options', 'O2');
    const opened = await call('open_thread', {
      project: 'nested',
      anchor: ref,
      text: 'Is White right?',
    });
    expect(opened.opened).toBe(true);
    expect(opened.anchor).toMatchObject({ kind: 'row', ref });
    threadId = opened.id as string;
    expect(readThread(dir, threadId).anchor).toEqual({
      kind: 'row',
      annotationId: id('P'),
      key: 'variations',
      rowId: id('O2'),
    });
  });

  it('list_threads and get_thread show the nested address, also after a reply', async () => {
    const ref = rowAt('V1', 'options', 'O2');
    const listed = await call('list_threads', { project: 'nested', status: 'all' });
    expect(listed.threads[0].anchor).toBe(ref);
    const got = await call('get_thread', {
      ref: `mapping://nested/c/${threadId.slice(0, 8)}`,
    });
    expect(got.anchor).toMatchObject({ ref });
    const last = got.messages[got.messages.length - 1].id as string;
    const posted = await call('post_message', {
      ref: `mapping://nested/c/${threadId.slice(0, 8)}`,
      text: 'Yes',
      after: last,
    });
    expect(posted.posted).toBe(true);
    const again = await call('get_thread', {
      ref: `mapping://nested/c/${threadId.slice(0, 8)}`,
    });
    expect(again.anchor).toMatchObject({ ref });
  });

  it('a nested row that does not exist is not an anchor', async () => {
    const bad = await call('open_thread', {
      project: 'nested',
      anchor: rowAt('V2', 'options', 'O1'),
      text: 'x',
    });
    expect(errorCode(bad)).toBe('anchor-not-found');
  });
});
