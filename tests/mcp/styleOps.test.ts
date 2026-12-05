import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addBackgroundContainer,
  applySpecialization,
  buildProposal,
  createMarking,
  parseSpecText,
  resolvedValues,
  serialize,
  setFieldValue,
  type Project,
} from '../../src/model';
import { findSpecType } from '../../src/model/specLookup';
import { runBatch } from '../../mcp/batch';
import { prepareBatch } from '../../mcp/changes';
import { MCP_ERROR_CODES } from '../../mcp/errors';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject } from '../../mcp/projects';
import { addChip, addStyle, specText, SPEC_ID, LAYER } from '../model/styleFixtures';
import { emptyProject, NOW } from '../model/fixtures';

// The style operations of the batch (stage #4147, TS6, decision 26): `create_style`, `update_style`, `delete_style`
// and `style` on `create_marking`, `create_annotation` and `update_annotation`. The fixture is the type `chip` of
// the style tests: `tint`, `glyph`, `size` and `weight` are linked fields, `label` is a copied one.

let base: string;
let roots: Roots;

/** I1 with M1 (annotation A1 uses S1, A2 stores its own tint), the style S1 of `chip` and S2 of `other`. */
function sample(): Project {
  const parsed = parseSpecText(specText());
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => LAYER,
    packageSpecName: 'styles.spec.json',
  });
  p = addBackgroundContainer(p, {
    id: 'I1',
    width: 400,
    height: 300,
    background: '#FFFFFF',
  });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 10, y: 10, width: 100, height: 50 },
  });
  p = addStyle(p, 'S1', { tint: '#00AA00', size: 'm', label: 'Hello' }, 'Warm');
  p = addStyle(p, 'S2', { tint: '#0000AA' }, 'Other one', 'other');
  p = addChip(p, 'A1', { style: 'S1' });
  p = addChip(p, 'A2');
  return setFieldValue(p, 'A2', 'tint', '#FF0000');
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'mapping-style-ops-'));
  const dir = join(base, 'styled');
  mkdirSync(join(dir, 'specs', 'styles'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'styles', 'styles.spec.json'), specText());
  writeFileSync(join(dir, 'mapping.json'), serialize(sample()));
  roots = new Roots([dir]);
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};

async function run(operations: unknown[]) {
  const loaded = await loadProject(roots, await findProject(roots, 'styled'));
  return runBatch(loaded, operations as Operation[], io);
}

const codes = (r: { errors: readonly { code: string }[] }) => r.errors.map((e) => e.code);
const annotation = (p: Project, id: string) => p.annotations.find((a) => a.id === id)!;
const style = (p: Project, id: string) => (p.styles ?? []).find((s) => s.id === id);
const resolved = (p: Project, id: string, key: string) => {
  const a = annotation(p, id);
  const { type } = findSpecType(p, a.type!)!;
  return resolvedValues(p, a, type)[key];
};
const idOf = (r: { aliases: ReadonlyMap<string, { kind: string }> }, name: string) =>
  (r.aliases.get(name) as unknown as { id: string }).id;
const chip = { specId: SPEC_ID, typeId: 'chip' };

describe('create_style', () => {
  it('creates a style of the type given as specId/typeId, typeId or type name', async () => {
    for (const type of ['styles/chip', 'chip', 'Chip']) {
      const r = await run([
        { op: 'create_style', type, name: 'Cool', values: { tint: '#112233' } },
      ]);
      expect(r.errors, type).toEqual([]);
      const made = (r.project.styles ?? []).find((s) => s.name === 'Cool')!;
      expect(made.type).toEqual(chip);
      expect(made.values).toEqual({ tint: '#112233' });
      expect(r.created).toEqual([
        expect.objectContaining({ kind: 'style', id: made.id }),
      ]);
      expect(r.steps[0]!.description).toBe('Create the style "Cool" of type styles/chip');
    }
  });

  it('values are optional (the style sets nothing)', async () => {
    const r = await run([{ op: 'create_style', type: 'chip', name: 'Empty' }]);
    expect(r.errors).toEqual([]);
    expect((r.project.styles ?? []).find((s) => s.name === 'Empty')!.values).toEqual({});
  });

  it('`as` names the style in the later operations of the batch', async () => {
    const r = await run([
      {
        op: 'create_style',
        type: 'chip',
        name: 'Cool',
        values: { tint: '#112233' },
        as: '$cool',
      },
      { op: 'create_annotation', marking: 'M1', type: 'chip', style: '$cool' },
    ]);
    expect(r.errors).toEqual([]);
    const id = idOf(r, '$cool');
    expect(r.aliases.get('$cool')!.kind).toBe('style');
    expect(r.created[0]).toEqual(
      expect.objectContaining({ kind: 'style', alias: '$cool', id }),
    );
    const made = r.project.annotations.find((a) => a.id === r.created[1]!.id)!;
    expect(made.style).toBe(id);
  });

  it('an alias that is not a style is refused (wrong-kind)', async () => {
    const r = await run([
      { op: 'add_page', as: '$page', name: 'Other' },
      { op: 'delete_style', style: '$page' },
    ]);
    expect(codes(r)).toEqual(['wrong-kind']);
  });

  it('an unknown type fails with unknown-type', async () => {
    const r = await run([{ op: 'create_style', type: 'styles/nothing', name: 'X' }]);
    expect(codes(r)).toEqual(['unknown-type']);
  });

  it('a name already used by a style of the same type (case-insensitive) fails with duplicate-style-name', async () => {
    const r = await run([{ op: 'create_style', type: 'chip', name: ' WARM ' }]);
    expect(codes(r)).toEqual(['duplicate-style-name']);
    expect(r.errors[0]!.message).toContain('already has that name');
  });

  it('the same name on another type is fine', async () => {
    const r = await run([{ op: 'create_style', type: 'other', name: 'Warm' }]);
    expect(r.errors).toEqual([]);
  });

  it('a ref field, an unknown field and a value the field refuses go through the model errors', async () => {
    const r = await run([
      {
        op: 'create_style',
        type: 'chip',
        name: 'A',
        values: { target: { annotation: 'A1' } },
      },
      { op: 'create_style', type: 'chip', name: 'B', values: { nothing: 'x' } },
      { op: 'create_style', type: 'chip', name: 'C', values: { size: 'xxl' } },
    ]);
    expect(codes(r)).toEqual(['style-ref-field', 'unknown-field', 'unknown-option']);
  });
});

describe('update_style', () => {
  it('renames and sets values; a key with null is removed, the others stay (patch)', async () => {
    const r = await run([
      {
        op: 'update_style',
        style: 'S1',
        name: 'Hot',
        values: { size: null, weight: 3, tint: '#010203' },
      },
    ]);
    expect(r.errors).toEqual([]);
    const s = style(r.project, 'S1')!;
    expect(s.name).toBe('Hot');
    expect(s.values).toEqual({ tint: '#010203', label: 'Hello', weight: 3 });
    expect(r.steps[0]!.description).toBe(
      'Change the style "Warm": name "Hot", fields size, weight, tint',
    );
  });

  it('only values or only the name', async () => {
    const r = await run([
      { op: 'update_style', style: 'S1', values: { weight: 2 } },
      { op: 'update_style', style: 'S1', name: 'Hotter' },
    ]);
    expect(r.errors).toEqual([]);
    const s = style(r.project, 'S1')!;
    expect(s.name).toBe('Hotter');
    expect(s.values).toEqual({ tint: '#00AA00', size: 'm', label: 'Hello', weight: 2 });
  });

  it('cites the style by the alias of an earlier create_style', async () => {
    const r = await run([
      {
        op: 'create_style',
        type: 'chip',
        name: 'Cool',
        values: { tint: '#112233' },
        as: '$cool',
      },
      { op: 'update_style', style: '$cool', values: { tint: null, size: 's' } },
    ]);
    expect(r.errors).toEqual([]);
    const s = (r.project.styles ?? []).find((x) => x.name === 'Cool')!;
    expect(s.values).toEqual({ size: 's' });
  });

  it('an unknown style fails with unknown-style', async () => {
    const r = await run([{ op: 'update_style', style: 'nope', name: 'X' }]);
    expect(codes(r)).toEqual(['unknown-style']);
  });

  it('a name taken by another style of the type fails with duplicate-style-name', async () => {
    const r = await run([
      { op: 'create_style', type: 'chip', name: 'Cool', as: '$cool' },
      { op: 'update_style', style: '$cool', name: 'warm' },
    ]);
    expect(codes(r)).toEqual(['duplicate-style-name']);
  });

  it('keeping its own name is not a duplicate', async () => {
    const r = await run([{ op: 'update_style', style: 'S1', name: 'WARM' }]);
    expect(r.errors).toEqual([]);
  });

  it('a value the field refuses fails with unknown-option', async () => {
    const r = await run([{ op: 'update_style', style: 'S1', values: { size: 'xxl' } }]);
    expect(codes(r)).toEqual(['unknown-option']);
  });
});

describe('delete_style', () => {
  it('deletes the style and detaches its users without changing their look', async () => {
    const loaded = await loadProject(roots, await findProject(roots, 'styled'));
    const lookBefore = {
      tint: resolved(loaded.project, 'A1', 'tint')!.value,
      size: resolved(loaded.project, 'A1', 'size')!.value,
    };
    const r = await run([{ op: 'delete_style', style: 'S1' }]);
    expect(r.errors).toEqual([]);
    expect(style(r.project, 'S1')).toBeUndefined();
    expect(annotation(r.project, 'A1').style).toBeUndefined();
    expect(resolved(r.project, 'A1', 'tint')!.value).toBe(lookBefore.tint);
    expect(resolved(r.project, 'A1', 'size')!.value).toBe(lookBefore.size);
    expect(annotation(r.project, 'A1').values).toMatchObject({
      tint: '#00AA00',
      size: 'm',
    });
    expect(r.steps[0]!.description).toBe(
      'Delete the style "Warm" (1 annotation detached)',
    );
  });

  it('an unknown style fails with unknown-style', async () => {
    const r = await run([{ op: 'delete_style', style: 'nope' }]);
    expect(codes(r)).toEqual(['unknown-style']);
  });

  it('deleting a style created in the same batch works through its alias', async () => {
    const r = await run([
      { op: 'create_style', type: 'chip', name: 'Cool', as: '$cool' },
      { op: 'delete_style', style: '$cool' },
    ]);
    expect(r.errors).toEqual([]);
    expect((r.project.styles ?? []).map((s) => s.id)).toEqual(['S1', 'S2']);
  });
});

describe('style on annotations', () => {
  it('create_marking: annotation.style applies a style created in the same batch', async () => {
    const r = await run([
      {
        op: 'create_style',
        type: 'chip',
        name: 'Cool',
        values: { tint: '#112233' },
        as: '$cool',
      },
      {
        op: 'create_marking',
        container: 'I1',
        rect: { x: 200, y: 10, width: 60, height: 40 },
        annotation: { type: 'chip', style: '$cool', values: { label: 'Own' } },
        annotationAs: '$a',
      },
    ]);
    expect(r.errors).toEqual([]);
    const made = annotation(r.project, idOf(r, '$a'));
    expect(made.style).toBe(idOf(r, '$cool'));
    expect(resolved(r.project, made.id, 'tint')).toEqual({
      value: '#112233',
      from: 'style',
    });
    expect(made.values).toMatchObject({ label: 'Own' });
  });

  it('create_marking: annotation.style accepts the id of an existing style', async () => {
    const r = await run([
      {
        op: 'create_marking',
        container: 'I1',
        rect: { x: 200, y: 10, width: 60, height: 40 },
        annotation: { type: 'chip', style: 'S1' },
        annotationAs: '$a',
      },
    ]);
    expect(r.errors).toEqual([]);
    expect(annotation(r.project, idOf(r, '$a')).style).toBe('S1');
  });

  it('create_annotation: style applies after the values, so a linked value gives way to the style', async () => {
    const r = await run([
      {
        op: 'create_annotation',
        marking: 'M1',
        type: 'chip',
        style: 'S1',
        values: { tint: '#ABCDEF', weight: 5 },
        as: '$a',
      },
    ]);
    expect(r.errors).toEqual([]);
    const id = idOf(r, '$a');
    expect(annotation(r.project, id).style).toBe('S1');
    expect(resolved(r.project, id, 'tint')).toEqual({ value: '#00AA00', from: 'style' });
    expect(resolved(r.project, id, 'weight')!.value).toBe(5);
  });

  it('update_annotation: a style id applies it', async () => {
    const r = await run([{ op: 'update_annotation', annotation: 'A2', style: 'S1' }]);
    expect(r.errors).toEqual([]);
    expect(annotation(r.project, 'A2').style).toBe('S1');
    expect(resolved(r.project, 'A2', 'tint')).toEqual({
      value: '#00AA00',
      from: 'style',
    });
    expect(r.steps[0]!.description).toContain('style "Warm"');
  });

  it('update_annotation: values and style in one step apply the values first, then the style', async () => {
    const r = await run([
      {
        op: 'update_annotation',
        annotation: 'A2',
        values: { tint: '#123456', weight: 7 },
        style: 'S1',
      },
    ]);
    expect(r.errors).toEqual([]);
    // The style clears the linked field it sets (`tint`), also the value of this same step.
    expect(resolved(r.project, 'A2', 'tint')).toEqual({
      value: '#00AA00',
      from: 'style',
    });
    expect(resolved(r.project, 'A2', 'weight')!.value).toBe(7);
  });

  it('update_annotation: style null detaches and writes the linked values of the style', async () => {
    const r = await run([{ op: 'update_annotation', annotation: 'A1', style: null }]);
    expect(r.errors).toEqual([]);
    const a = annotation(r.project, 'A1');
    expect(a.style).toBeUndefined();
    expect(a.values).toMatchObject({ tint: '#00AA00', size: 'm' });
    expect(r.steps[0]!.description).toContain('no style');
  });

  it('update_annotation: no style argument leaves the style as it is', async () => {
    const r = await run([
      { op: 'update_annotation', annotation: 'A1', values: { label: 'x' } },
    ]);
    expect(r.errors).toEqual([]);
    expect(annotation(r.project, 'A1').style).toBe('S1');
  });

  it('update_annotation: style null on an annotation without style changes nothing', async () => {
    const r = await run([{ op: 'update_annotation', annotation: 'A2', style: null }]);
    expect(r.errors).toEqual([]);
    expect(annotation(r.project, 'A2')).toEqual(annotation(r.before, 'A2'));
  });

  it('an unknown style fails with unknown-style on each operation', async () => {
    const r = await run([
      { op: 'update_annotation', annotation: 'A2', style: 'nope' },
      { op: 'create_annotation', marking: 'M1', type: 'chip', style: 'nope' },
      {
        op: 'create_marking',
        container: 'I1',
        rect: { x: 200, y: 10, width: 60, height: 40 },
        annotation: { type: 'chip', style: 'nope' },
      },
    ]);
    expect(codes(r)).toEqual(['unknown-style', 'unknown-style', 'unknown-style']);
    expect(r.errors[0]!.message).toContain('nope');
  });

  it('a style of another type fails with style-type-mismatch', async () => {
    const r = await run([
      { op: 'update_annotation', annotation: 'A2', style: 'S2' },
      { op: 'create_annotation', marking: 'M1', type: 'chip', style: 'S2' },
    ]);
    expect(codes(r)).toEqual(['style-type-mismatch', 'style-type-mismatch']);
  });

  it('a style on a free-form annotation (update_annotation) fails with not-typed', async () => {
    const r = await run([
      { op: 'create_layer', as: '$free', name: 'Free', color: '#123456' },
      {
        op: 'create_annotation',
        marking: 'M1',
        layer: '$free',
        entries: [{ key: 'k', value: 'v' }],
        as: '$note',
      },
      { op: 'update_annotation', annotation: '$note', style: 'S1' },
    ]);
    expect(codes(r)).toEqual(['not-typed']);
  });

  it('a failed operation leaves nothing of its own in the project', async () => {
    const r = await run([
      { op: 'create_annotation', marking: 'M1', type: 'chip', style: 'S2' },
    ]);
    expect(r.project.annotations).toHaveLength(r.before.annotations.length);
  });
});

describe('proposals and plans', () => {
  const operations: Operation[] = [
    {
      op: 'create_style',
      type: 'chip',
      name: 'Cool',
      values: { tint: '#112233' },
      as: '$cool',
    },
    { op: 'update_annotation', annotation: 'A2', style: '$cool' },
  ] as Operation[];

  it('plan_changes (prepareBatch) writes nothing', async () => {
    const dir = join(base, 'styled');
    const before = readFileSync(join(dir, 'mapping.json'), 'utf8');
    const prepared = await prepareBatch(
      roots,
      await findProject(roots, 'styled'),
      operations,
      {
        now: () => Date.parse(NOW),
      },
    );
    expect(prepared.valid).toBe(true);
    expect(prepared.result.steps.map((s) => s.description)).toEqual([
      'Create the style "Cool" of type styles/chip',
      expect.stringContaining('style "Cool"'),
    ]);
    expect(readFileSync(join(dir, 'mapping.json'), 'utf8')).toBe(before);
  });

  it('the proposal carries the style entity and the annotation style field', async () => {
    const prepared = await prepareBatch(
      roots,
      await findProject(roots, 'styled'),
      operations,
      {
        now: () => Date.parse(NOW),
      },
    );
    const proposal = buildProposal(
      prepared.loaded.project,
      prepared.result.project,
      { title: 'Styles', createdAt: NOW, operations: [] },
      { catalog: prepared.loaded.catalog },
    );
    const made = prepared.result.created[0]!.id;
    expect(proposal.changes).toContainEqual(
      expect.objectContaining({ entity: 'style', kind: 'create', entityId: made }),
    );
    expect(proposal.changes).toContainEqual(
      expect.objectContaining({
        entity: 'annotation',
        entityId: 'A2',
        field: 'style',
        to: made,
      }),
    );
  });

  it('delete_style and style: null become a style removal and an annotation style change', async () => {
    const prepared = await prepareBatch(
      roots,
      await findProject(roots, 'styled'),
      [{ op: 'delete_style', style: 'S1' }] as Operation[],
      { now: () => Date.parse(NOW) },
    );
    const proposal = buildProposal(
      prepared.loaded.project,
      prepared.result.project,
      { title: 'Styles', createdAt: NOW, operations: [] },
      { catalog: prepared.loaded.catalog },
    );
    expect(proposal.changes).toContainEqual(
      expect.objectContaining({ entity: 'style', kind: 'remove', entityId: 'S1' }),
    );
  });
});

describe('error codes', () => {
  it('duplicate-style-name is a registered code of the server', () => {
    expect(MCP_ERROR_CODES).toContain('duplicate-style-name');
  });
});
