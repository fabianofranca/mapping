import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectIndex, serialize, specFiles } from '../../src/model';
import { createServer } from '../../mcp/server';
import { objectProject } from '../model/objectFixtures';
import { acceptAllAndApply, readProject } from './proposalSupport';
import { allIds, codeOf, PNG_1X1, uuidFor, withUuids } from './workspace';

// Object values in the MCP batch (stage #4557, OB3, decisions 3 and 19): `plan_changes` and `propose_changes`
// creating the issue's `variant` payload, an update that changes ONE subfield and keeps the others, `null` clearing,
// the errors at the dotted path, a `ref` to a tagged subfield in the same batch, and a proposal with objects that
// applies and revises. The project is the `objectProject()` of the model tests with UUID ids.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let base: string;
let dir: string;
let client: Client;
let uuids: Record<string, string>;

const id = (name: string): string => uuids[name] as string;
const ref = (letter: string, name: string): string =>
  `mapping://objects/${letter}/${codeOf(id(name))}`;

async function call(name: string, args: Record<string, unknown>): Promise<Doc> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  if (text.startsWith('MCP error')) throw new Error(text);
  const data = JSON.parse(text) as Doc;
  return result.isError === true ? { isError: true, ...data } : data;
}

const plan = (operations: unknown[]) =>
  call('plan_changes', { project: 'objects', operations });
const propose = (title: string, operations: unknown[]) =>
  call('propose_changes', { project: 'objects', title, operations });

const update = (annotation: string, values: unknown) => ({
  op: 'update_annotation',
  annotation: ref('a', annotation),
  values,
});

/** The errors of a refused plan: code, the path the error names and the message. */
function errorsOf(result: Doc): [string, string][] {
  expect(result.valid).toBe(false);
  return (result.errors as Doc[]).map((e) => [
    e.code as string,
    `${e.detail ?? ''} ${e.message ?? ''}`,
  ]);
}

/** The `values` of annotation `name` as the project on disk holds them. */
function stored(name: string): Doc {
  return projectIndex(readProject(dir)).annotations.get(id(name))!.values as Doc;
}

beforeAll(async () => {
  const project = objectProject();
  uuids = Object.fromEntries([...allIds(project)].map((x) => [x, uuidFor(x)]));
  base = mkdtempSync(join(tmpdir(), 'mapping-batch-object-'));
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

describe('plan_changes with object values', () => {
  it('plans the issue payload: a partial `variant` on a new annotation', async () => {
    const result = await plan([
      {
        op: 'create_annotation',
        marking: ref('m', 'M2'),
        type: 'objects/avatar',
        values: { variant: { url: 'https://x/y.png' } },
      },
    ]);
    expect(result.valid).toBe(true);
    expect(result.changes.annotations.created).toBe(1);
  });

  it('refuses a value that is not an object, at the field', async () => {
    const [code, text] = errorsOf(await plan([update('A', { variant: 'x' })]))[0]!;
    expect(code).toBe('invalid-value');
    expect(text).toContain('variant');
  });

  it('refuses an unknown subfield at its dotted path', async () => {
    const found = errorsOf(await plan([update('A', { meta: { deep: { bogus: 1 } } })]));
    expect(found[0]![0]).toBe('unknown-field');
    expect(found[0]![1]).toContain('meta.deep.bogus');
  });

  it('checks every subfield like a field of its type', async () => {
    const option = errorsOf(await plan([update('A', { variant: { kind: 'zzz' } })]));
    expect(option[0]![0]).toBe('unknown-option');
    expect(option[0]![1]).toContain('variant.kind');
    const number = errorsOf(await plan([update('A', { variant: { size: 'big' } })]));
    expect(number[0]![0]).toBe('invalid-value');
    expect(number[0]![1]).toContain('variant.size');
  });

  it('a `ref` to a tagged subfield takes the dotted key; an untagged or unknown one is refused', async () => {
    const good = await plan([
      update('A', { link: { annotation: ref('a', 'A2'), key: 'form.fieldName' } }),
    ]);
    expect(good.valid).toBe(true);
    for (const key of ['variant.label', 'form.nope']) {
      const bad = errorsOf(
        await plan([update('A', { link: { annotation: ref('a', 'A2'), key } })]),
      );
      expect(bad[0]![0]).toBe('ref-not-accepted');
    }
  });

  it('a `ref` inside an object cites an alias of the same batch, and a row alias of a table inside an object', async () => {
    const result = await plan([
      {
        op: 'create_annotation',
        as: '$x',
        marking: ref('m', 'M2'),
        type: 'objects/avatar',
        values: {
          form: { fieldName: 'email' },
          filters: { chips: [{ label: 'red', _as: '$chip' }] },
        },
      },
      update('A', {
        meta: { owner: { annotation: '$x', key: 'form.fieldName' } },
        link: { annotation: '$x', key: 'filters', row: '$chip' },
      }),
    ]);
    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
  });
});

describe('propose_changes with object values', () => {
  it('creates the annotation with the object over its defaults; the proposal applies', async () => {
    const proposed = await propose('Create', [
      {
        op: 'create_annotation',
        as: '$n',
        marking: ref('m', 'M2'),
        type: 'objects/avatar',
        values: { variant: { url: 'https://x/y.png' } },
      },
    ]);
    expect(proposed.proposed).toBe(true);
    const file = join(dir, proposed.files.proposal as string);
    const created = JSON.parse(readFileSync(file, 'utf8')).changes.find(
      (c: Doc) => c.entity === 'annotation' && c.kind === 'create',
    );
    expect(created.to.values.variant).toMatchObject({
      kind: 'initial',
      size: 12,
      url: 'https://x/y.png',
    });
    const applied = acceptAllAndApply(dir, proposed.proposal.id as string);
    const made = applied.annotations.find(
      (a) => a.id !== id('A') && a.markingId === id('M2') && a.id !== id('A2'),
    )!;
    expect((made.values as Doc).variant).toMatchObject({
      kind: 'initial',
      url: 'https://x/y.png',
    });
  });

  it('an update changes only the subfield given and keeps the others; null clears one', async () => {
    const first = await propose('Fill', [
      update('A', { variant: { kind: 'photo', label: 'Ana', size: 20 } }),
    ]);
    acceptAllAndApply(dir, first.proposal.id as string);
    const second = await propose('One subfield', [
      update('A', { variant: { url: 'https://x/a.png' } }),
    ]);
    expect(second.proposed, JSON.stringify(second)).toBe(true);
    const changes = JSON.parse(
      readFileSync(join(dir, second.files.proposal as string), 'utf8'),
    ).changes.filter((c: Doc) => c.entity === 'annotation');
    expect(changes.map((c: Doc) => c.field)).toEqual(['values.variant']);
    expect(changes[0].to).toMatchObject({
      kind: 'photo',
      label: 'Ana',
      url: 'https://x/a.png',
    });
    acceptAllAndApply(dir, second.proposal.id as string);
    expect(stored('A').variant).toMatchObject({
      kind: 'photo',
      label: 'Ana',
      size: 20,
      url: 'https://x/a.png',
    });
    const third = await propose('Clear', [update('A', { variant: { url: null } })]);
    acceptAllAndApply(dir, third.proposal.id as string);
    expect(stored('A').variant).toMatchObject({ kind: 'photo', label: 'Ana', url: null });
  });

  it('writes a `ref` to a tagged subfield and a row of a table inside an object; the proposal applies in order', async () => {
    const proposed = await propose('Refs', [
      {
        op: 'create_annotation',
        as: '$x',
        marking: ref('m', 'M3'),
        type: 'objects/avatar',
        values: {
          form: { fieldName: 'email' },
          filters: { chips: [{ label: 'red', _as: '$chip' }] },
        },
      },
      update('A2', {
        meta: { owner: { annotation: '$x', key: 'form.fieldName' } },
        link: { annotation: '$x', key: 'filters', row: '$chip' },
      }),
    ]);
    expect(proposed.proposed, JSON.stringify(proposed)).toBe(true);
    const applied = acceptAllAndApply(dir, proposed.proposal.id as string);
    const target = applied.annotations.find(
      (a) => a.markingId === id('M3') && a.type?.typeId === 'avatar',
    )!;
    const values = projectIndex(applied).annotations.get(id('A2'))!.values as Doc;
    expect(values.meta.owner).toEqual({ annotationId: target.id, key: 'form.fieldName' });
    const chips = (target.values as Doc).filters.chips;
    expect(values.link).toEqual({
      annotationId: target.id,
      key: 'filters',
      rowId: chips[0]._id,
    });
  });

  it('a proposal with objects is revised in place', async () => {
    const proposed = await propose('Draft', [
      update('A2', { variant: { label: 'Bia' }, meta: { deep: { note: 'one' } } }),
    ]);
    expect(proposed.proposed).toBe(true);
    const file = join(dir, proposed.files.proposal as string);
    const revised = await call('revise_proposal', {
      project: 'objects',
      ref: proposed.proposal.ref,
      operations: [
        update('A2', { variant: { label: 'Cleo' }, meta: { deep: { note: 'two' } } }),
      ],
    });
    expect(revised.isError, JSON.stringify(revised)).toBeUndefined();
    const text = readFileSync(file, 'utf8');
    const changes = (JSON.parse(text).changes as Doc[]).filter(
      (c) => c.entity === 'annotation',
    );
    expect(changes.map((c) => c.to.label ?? c.to.deep?.note)).toEqual(['Cleo', 'two']);
    acceptAllAndApply(dir, proposed.proposal.id as string);
    expect(stored('A2').variant).toMatchObject({ label: 'Cleo' });
    expect(stored('A2').meta.deep).toMatchObject({ note: 'two' });
  });
});
