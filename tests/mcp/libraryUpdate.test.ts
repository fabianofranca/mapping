import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addBackgroundContainer,
  addContainer,
  addTableRow,
  addTypedAnnotation,
  applyAccepted,
  applySpecialization,
  createMarking,
  getAnnotationIssues,
  parseSpecText,
  serialize,
  setFieldValue,
  setTableCell,
  type Project,
  type Spec,
} from '../../src/model';
import { NOW } from '../model/fixtures';
import {
  errorOf,
  ok,
  propose,
  readProject,
  readProposal,
  reviewDecide,
} from './proposalSupport';
import { connect, type Connection } from './workspace';
import { projectWithLayer } from '../support/projectWithLayer';
import {
  CHILD_SPEC_ID,
  CHILD_SPEC_NAME,
  childMarkingsSpec,
  writeChildMarkingsLibrary,
} from '../support/childMarkingsLibrary';

// Library update through the server (B4): `plan_library_update` (preview) and the
// `apply_specialization`/`update_specialization` operations of `propose_changes` with the v4 package FOLDER.
// The test package is the Material 3 from `tests/fixtures/material3/` as v1.

const MATERIAL3 = 'tests/fixtures/material3';

interface Plan {
  specId: string;
  from: number | null;
  to: number;
  decision: 'apply' | 'update' | 'not-newer';
  validation: {
    valid: boolean;
    errors: { file: string; path: string; message: string }[];
    warnings: unknown[];
  };
  additive?: boolean;
  refused?: boolean;
  missingMigrations?: { message: string; path: string }[];
  changes?: { code: string; kind: string; path: string; message: string }[];
  steps?: {
    from: number;
    to: number;
    step: { op: string };
    annotations: number;
    values: number;
    lossCount: number;
    losses: unknown[];
  }[];
  stepsTotal?: number;
  losses?: {
    reason: string;
    message: string;
    annotation: string;
    markingLabel: string;
    field?: string;
    value?: unknown;
  }[];
  lossesTotal?: number;
  pending?: unknown[];
  pendingTotal?: number;
  brokenRefs?: number;
  addedLayers?: unknown[];
  freedLayers?: unknown[];
  hint: string;
}

type Json = Record<string, unknown>;

const ids = {
  layer: 'cccccccc-0000-4000-8000-000000000001',
  image: 'bbbbbbbb-0000-4000-8000-000000000001',
  marking: 'eeeeeeee-0000-4000-8000-000000000001',
  field: 'ffffffff-0000-4000-8000-000000000001',
  chip: 'ffffffff-0000-4000-8000-000000000002',
  emptyField: 'ffffffff-0000-4000-8000-000000000003',
};

let base: string;
let root: string;
let mcp: Connection;
let n = 0;
const newId = () => `dddddddd-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function material3(): Spec {
  const parsed = parseSpecText(
    readFileSync(join(MATERIAL3, 'material3.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** Project with Material 3 v1 applied (folder `specs/material3/`) and two typed annotations. */
function projectWithLibrary(): Project {
  let p = projectWithLayer({
    name: 'Screens',
    now: NOW,
    firstLayer: { id: ids.layer, name: 'Free', color: '#D32F2F' },
  });
  p = addContainer(p, {
    id: ids.image,
    file: 'images/photo.png',
    width: 400,
    height: 400,
  });
  p = applySpecialization(p, material3(), {
    newId,
    packageSpecName: 'material3.spec.json',
  });
  p = createMarking(p, {
    id: ids.marking,
    containerId: ids.image,
    rect: { x: 10, y: 10, width: 200, height: 60 },
    name: 'Field',
  });
  const layer = p.layers.find((l) => l.spec?.specId === 'material3')!;
  p = addTypedAnnotation(p, {
    id: ids.field,
    markingId: ids.marking,
    layerId: layer.id,
    type: { specId: 'material3', typeId: 'm3-text-field' },
  });
  p = setFieldValue(p, ids.field, 'label', 'Name');
  p = setFieldValue(p, ids.field, 'supporting', 'As in the document');
  p = addTypedAnnotation(p, {
    id: ids.chip,
    markingId: ids.marking,
    layerId: layer.id,
    type: { specId: 'material3', typeId: 'm3-chip' },
  });
  return p;
}

/** Project with the child-layout library v1 applied and a `row` whose table has one row. */
function projectWithRows(): Project {
  const parsed = parseSpecText(JSON.stringify(childMarkingsSpec(1)));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = projectWithLayer({
    name: 'Kids',
    now: NOW,
    firstLayer: { id: ids.layer, name: 'Free', color: '#D32F2F' },
  });
  p = applySpecialization(p, parsed.spec, {
    newId,
    packageSpecName: CHILD_SPEC_NAME,
  });
  p = addContainer(p, {
    id: ids.image,
    file: 'images/photo.png',
    width: 400,
    height: 400,
  });
  p = createMarking(p, {
    id: ids.marking,
    containerId: ids.image,
    rect: { x: 0, y: 0, width: 400, height: 100 },
  });
  const layer = p.layers.find((l) => l.spec?.specId === CHILD_SPEC_ID)!;
  p = addTypedAnnotation(p, {
    id: ids.field,
    markingId: ids.marking,
    layerId: layer.id,
    type: { specId: CHILD_SPEC_ID, typeId: 'row' },
  });
  p = addTableRow(p, ids.field, 'items', 'r1');
  return setTableCell(p, ids.field, 'items', 'r1', 'text', 'One');
}

/** One more `m3-text-field` next to `ids.field`, with `supporting` left empty (`null`, the default). */
function withEmptySupporting(p: Project): Project {
  const layer = p.layers.find((l) => l.spec?.specId === 'material3')!;
  const withField = addTypedAnnotation(p, {
    id: ids.emptyField,
    markingId: ids.marking,
    layerId: layer.id,
    type: { specId: 'material3', typeId: 'm3-text-field' },
  });
  return setFieldValue(withField, ids.emptyField, 'label', 'Empty supporting');
}

function writeProject(dir: string, p: Project, withSpecs: boolean): void {
  mkdirSync(dir, { recursive: true });
  if (withSpecs) cpSync(MATERIAL3, join(dir, 'specs', 'material3'), { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
}

function readJson(path: string): Json {
  return JSON.parse(readFileSync(path, 'utf8')) as Json;
}

/** Copies the package to `root/<name>/material3` and returns the folder. */
function copyPackage(name: string): string {
  const dir = join(root, name, 'material3');
  cpSync(MATERIAL3, dir, { recursive: true });
  return dir;
}

function editSpec(dir: string, edit: (spec: Spec) => void): void {
  const file = join(dir, 'material3.spec.json');
  const spec = JSON.parse(readFileSync(file, 'utf8')) as Spec;
  edit(spec);
  writeFileSync(file, JSON.stringify(spec, null, 2));
}

function typeOf(spec: Spec, typeId: string) {
  const type = spec.layers.flatMap((l) => l.annotationTypes).find((t) => t.id === typeId);
  if (!type) throw new Error(`type ${typeId}`);
  return type;
}

/** Additive v2: a new component (copy of the chip) and a new optional field on the chip. */
function makeAdditive(dir: string): void {
  editSpec(dir, (spec) => {
    spec.version = 2;
    const chip = typeOf(spec, 'm3-chip');
    chip.fields.push({ key: 'tooltip', label: 'Hint', type: 'string' });
    const badge = structuredClone(chip);
    badge.id = 'm3-badge';
    badge.name = 'Badge';
    badge.component = 'components/m3-badge.json';
    delete badge.doc;
    delete badge.examples;
    delete badge.sources;
    spec.layers[0]!.annotationTypes.push(badge);
  });
  const component = readJson(join(dir, 'components', 'm3-chip.json'));
  writeFileSync(
    join(dir, 'components', 'm3-badge.json'),
    JSON.stringify({ ...component, id: 'm3-badge', name: 'Badge' }, null, 2),
  );
}

/** v2 that renames the `supporting` field of the text field to `helper` (with or without a migration). */
function makeRename(dir: string, migration: boolean): void {
  editSpec(dir, (spec) => {
    spec.version = 2;
    const type = typeOf(spec, 'm3-text-field');
    const field = type.fields.find((f) => f.key === 'supporting')!;
    field.key = 'helper';
    for (const example of type.examples ?? []) {
      if (
        'values' in example &&
        example.values !== undefined &&
        'supporting' in example.values
      ) {
        example.values['helper'] = example.values['supporting']!;
        delete example.values['supporting'];
      }
    }
    if (migration) {
      spec.migrations = [
        {
          from: 1,
          to: 2,
          steps: [
            {
              op: 'rename-field',
              type: 'm3-text-field',
              from: 'supporting',
              to: 'helper',
            },
          ],
        },
      ];
    }
  });
  const file = join(dir, 'components', 'm3-text-field.json');
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll('"supporting"', '"helper"'));
}

/** v2: a new optional `helper` field on the text field, filled from `supporting` by a `copy-field` step (formatVersion 19). */
function makeCopy(dir: string): void {
  editSpec(dir, (spec) => {
    spec.version = 2;
    (spec as { formatVersion: number }).formatVersion = 19;
    typeOf(spec, 'm3-text-field').fields.push({ key: 'helper', type: 'string' });
    spec.migrations = [
      {
        from: 1,
        to: 2,
        steps: [
          {
            op: 'copy-field',
            type: 'm3-text-field',
            from: 'supporting',
            to: 'helper',
            when: { label: 'Name' },
          },
        ],
      },
    ];
  });
}

/**
 * v3 (formatVersion 24): the `supporting` field is removed in 1 → 2 and added again in 2 → 3 (`add-field`),
 * so the chain checks each version with its own fields.
 */
function makeAddField(dir: string): void {
  editSpec(dir, (spec) => {
    spec.version = 3;
    (spec as { formatVersion: number }).formatVersion = 24;
    // From 22 on, `origins` is refused (the fixture only uses it for the sources).
    delete (spec as { origins?: unknown }).origins;
    spec.migrations = [
      {
        from: 1,
        to: 2,
        steps: [{ op: 'remove-field', type: 'm3-text-field', field: 'supporting' }],
      },
      {
        from: 2,
        to: 3,
        steps: [{ op: 'add-field', type: 'm3-text-field', field: 'supporting' }],
      },
    ];
  });
}

/** v2 that changes the layer id (same types, no break): its typed annotations become free-form. */
function makeLayerRename(dir: string): void {
  editSpec(dir, (spec) => {
    spec.version = 2;
    spec.layers[0]!.id = 'screens';
  });
}

/** v2 that removes the `supporting` field (with `remove-field`): loses the annotation value. */
function makeRemoval(dir: string): void {
  editSpec(dir, (spec) => {
    spec.version = 2;
    const type = typeOf(spec, 'm3-text-field');
    type.fields = type.fields.filter((f) => f.key !== 'supporting');
    for (const example of type.examples ?? []) {
      if ('values' in example && example.values !== undefined) {
        delete example.values['supporting'];
      }
    }
    spec.migrations = [
      {
        from: 1,
        to: 2,
        steps: [{ op: 'remove-field', type: 'm3-text-field', field: 'supporting' }],
      },
    ];
  });
  const file = join(dir, 'components', 'm3-text-field.json');
  const component = JSON.parse(readFileSync(file, 'utf8')) as {
    preview?: Json;
    template: unknown;
  };
  delete component.preview?.['supporting'];
  // The drawing no longer has the supporting text, the only one that cited the removed field.
  const drop = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const children = Reflect.get(node, 'children');
    if (Array.isArray(children)) {
      const kept = children.filter(
        (child: unknown) => Reflect.get(child as object, 'name') !== 'apoio',
      );
      Reflect.set(node, 'children', kept);
      kept.forEach(drop);
    }
  };
  drop(component.template);
  writeFileSync(file, JSON.stringify(component, null, 2));
}

/** v2: the chip becomes a button with a required label (`formatVersion` 18); the chip of the project has none. */
function makeRequiredLabel(dir: string): void {
  editSpec(dir, (spec) => {
    spec.version = 2;
    (spec as { formatVersion: number }).formatVersion = 18;
    typeOf(spec, 'm3-chip').accessibility = {
      role: 'button',
      label: { fields: ['label'] },
    };
  });
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-libupd-'));
  root = join(base, 'root');
  mkdirSync(root, { recursive: true });
  cpSync(MATERIAL3, join(root, 'lib', 'material3'), { recursive: true });
  makeAdditive(copyPackage('v2-additive'));
  makeRename(copyPackage('v2-rename'), true);
  makeRename(copyPackage('v2-no-migration'), false);
  makeCopy(copyPackage('v2-copy'));
  makeAddField(copyPackage('v3-add-field'));
  makeRemoval(copyPackage('v2-remove'));
  makeRequiredLabel(copyPackage('v2-label'));
  makeLayerRename(copyPackage('v2-layer'));
  // A single-file specialization (formatVersion 3), for the path without a package.
  mkdirSync(join(root, 'legacy'), { recursive: true });
  cpSync('tests/fixtures/sdui-v2.json', join(root, 'legacy', 'sdui.json'));
  // The same, as v4 (and v5) that does not cite a package file: counts as an isolated file.
  for (const v of [4, 5]) {
    const raw = JSON.parse(readFileSync('tests/fixtures/sdui-v2.json', 'utf8')) as object;
    writeFileSync(
      join(root, 'legacy', `sdui-v${v}.json`),
      JSON.stringify({ ...raw, formatVersion: v }),
    );
  }

  writeProject(join(root, 'projetos', 'screens'), projectWithLibrary(), true);
  // Its own copy (stage #3160): one more text field with `supporting` empty, so the counts above stay.
  writeProject(
    join(root, 'projetos', 'screens-empty-values'),
    withEmptySupporting(projectWithLibrary()),
    true,
  );
  // Project without the library, with a container.
  let empty = projectWithLayer({
    name: 'Empty',
    now: NOW,
    firstLayer: { id: ids.layer, name: 'Free', color: '#D32F2F' },
  });
  empty = addBackgroundContainer(empty, {
    id: ids.image,
    width: 390,
    height: 844,
    background: '#FFFFFF',
  });
  writeProject(join(root, 'projetos', 'empty'), empty, false);
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

const plan = async (path: string, project = 'screens') =>
  ok(await mcp.call<Plan>('plan_library_update', { project, path }));

describe('plan_library_update', () => {
  it('additive update (new component and optional field): applies directly, without steps', async () => {
    const result = await plan('v2-additive/material3');
    expect(result).toMatchObject({
      specId: 'material3',
      from: 1,
      to: 2,
      decision: 'update',
      additive: true,
      refused: false,
      stepsTotal: 0,
      lossesTotal: 0,
      pendingTotal: 0,
    });
    expect(result.validation.valid).toBe(true);
    expect(result.validation.errors).toEqual([]);
    expect(result.steps).toEqual([]);
    expect(result.missingMigrations).toEqual([]);
    expect(result.changes?.map((c) => c.code)).toEqual(
      expect.arrayContaining(['added-type', 'added-field']),
    );
    expect(result.hint).toMatch(/additive/);
    expect(result.hint).toMatch(/update_specialization/);
  });

  it('a type that gains a required label: the annotation with no label is a new pending item', async () => {
    const result = await plan('v2-label/material3');
    expect(result.validation.errors).toEqual([]);
    expect(result.pendingTotal).toBe(1);
    expect(result.pending).toEqual([
      expect.objectContaining({ code: 'accessible-label-missing', field: 'label' }),
    ]);
  });

  it("a layer that disappears: is not additive and the hint asks for the person's confirmation", async () => {
    const result = await plan('v2-layer/material3');
    expect(result).toMatchObject({ decision: 'update', additive: false, refused: false });
    expect(result.validation.valid).toBe(true);
    expect(result.freedLayers?.length).toBe(1);
    expect(result.hint).not.toMatch(/without an impact dialog/);
    expect(result.hint).toMatch(/layers become free-form/);
    expect(result.hint).toMatch(/confirm with the person/);
    expect(result.hint).toMatch(/update_specialization/);
  });

  it('accepts the specialization file inside the folder', async () => {
    const result = await plan('v2-additive/material3/material3.spec.json');
    expect(result).toMatchObject({ decision: 'update', additive: true });
  });

  it('renames a field with rename-field: the step counts the value and nothing is lost', async () => {
    const result = await plan('v2-rename/material3');
    expect(result).toMatchObject({
      decision: 'update',
      additive: false,
      refused: false,
      stepsTotal: 1,
      lossesTotal: 0,
      pendingTotal: 0,
    });
    expect(result.validation.valid).toBe(true);
    expect(result.missingMigrations).toEqual([]);
    expect(result.steps?.[0]).toMatchObject({
      from: 1,
      to: 2,
      step: {
        op: 'rename-field',
        type: 'm3-text-field',
        from: 'supporting',
        to: 'helper',
      },
      annotations: 1,
      values: 1,
      lossCount: 0,
      losses: [],
    });
    expect(result.hint).toMatch(/cover the breaks/);
    expect(result.hint).not.toMatch(/loses data/);
  });

  it('copy-field: the step as declared, the values copied, no loss and the hint says it copies', async () => {
    const result = await plan('v2-copy/material3');
    expect(result).toMatchObject({
      decision: 'update',
      additive: true,
      refused: false,
      stepsTotal: 1,
      lossesTotal: 0,
    });
    expect(result.validation.valid).toBe(true);
    expect(result.steps?.[0]).toMatchObject({
      step: {
        op: 'copy-field',
        type: 'm3-text-field',
        from: 'supporting',
        to: 'helper',
        when: { label: 'Name' },
      },
      annotations: 1,
      values: 1,
      lossCount: 0,
      losses: [],
    });
    expect(result.hint).toMatch(/copy values/);
  });

  it('add-field: the chain 1 → 3 validates, the steps come as declared and nothing moves', async () => {
    const result = await plan('v3-add-field/material3');
    expect(result.to).toBe(3);
    expect(result.validation.errors).toEqual([]);
    expect(result.validation.valid).toBe(true);
    expect(result.refused).toBe(false);
    expect(result.stepsTotal).toBe(2);
    expect(result.steps?.[0]).toMatchObject({
      step: { op: 'remove-field', type: 'm3-text-field', field: 'supporting' },
    });
    expect(result.steps?.[1]).toMatchObject({
      step: { op: 'add-field', type: 'm3-text-field', field: 'supporting' },
      annotations: 0,
      values: 0,
      lossCount: 0,
      losses: [],
    });
  });

  it('a break without a migration: refused with the list of what is missing', async () => {
    const result = await plan('v2-no-migration/material3');
    expect(result.decision).toBe('update');
    expect(result.refused).toBe(true);
    expect(result.additive).toBe(false);
    expect(result.missingMigrations?.length).toBeGreaterThan(0);
    for (const m of result.missingMigrations ?? []) {
      expect(typeof m.message).toBe('string');
      expect(typeof m.path).toBe('string');
    }
    // Validation with the applied copy as `previous` also refuses the package.
    expect(result.validation.valid).toBe(false);
    expect(result.validation.errors.length).toBeGreaterThan(0);
    expect(result.hint).toMatch(/declare a step for each break in `missingMigrations`/);
    expect(result.hint).toMatch(/versions without an entry are skipped/);
    expect(result.hint).toMatch(/remove-role or set-role/);
  });

  it('remove-field loses the value: the loss comes with the annotation and the hint asks for confirmation', async () => {
    const result = await plan('v2-remove/material3');
    expect(result.validation.errors).toEqual([]);
    expect(result.refused).toBe(false);
    expect(result.lossesTotal).toBe(1);
    expect(result.losses?.[0]).toMatchObject({
      reason: 'removed-field',
      field: 'supporting',
      value: 'As in the document',
    });
    expect(result.losses?.[0]?.annotation).toMatch(/^mapping:\/\/screens\/a\//);
    expect(result.losses?.[0]?.markingLabel).toMatch(/Field/);
    expect(result.steps?.[0]?.lossCount).toBe(1);
    expect(result.hint).toMatch(/confirm with the person/);
  });

  it('version that did not grow and library not yet applied', async () => {
    const same = await plan('lib/material3');
    expect(same).toMatchObject({ decision: 'not-newer', from: 1, to: 1 });
    expect(same.hint).toMatch(/is not greater than/);
    const fresh = await plan('lib/material3', 'empty');
    expect(fresh).toMatchObject({ decision: 'apply', from: null, to: 1 });
    expect(fresh.validation.valid).toBe(true);
    expect(fresh.hint).toMatch(/apply_specialization/);
  });

  it('folder without a specialization returns the validation, not an error; invalid paths fail', async () => {
    mkdirSync(join(root, 'no-spec'), { recursive: true });
    writeFileSync(join(root, 'no-spec', 'LEIA-ME.md'), 'nothing');
    const result = await plan('no-spec');
    expect(result.validation.valid).toBe(false);
    expect(result.validation.errors[0]?.message).toMatch(/no specialization found/);
    expect(
      errorOf(
        await mcp.call('plan_library_update', { project: 'screens', path: 'x/missing' }),
      ).code,
    ).toBe('path-not-found');
    expect(
      errorOf(
        await mcp.call('plan_library_update', { project: 'screens', path: '../outside' }),
      ).code,
    ).toBe('outside-roots');
  });

  it('writes nothing', async () => {
    const dir = join(root, 'projetos', 'screens');
    const before = readFileSync(join(dir, 'mapping.json'), 'utf8');
    await plan('v2-rename/material3');
    expect(readFileSync(join(dir, 'mapping.json'), 'utf8')).toBe(before);
    expect(existsSync(join(dir, 'proposals'))).toBe(false);
  });
});

describe('propose_changes with the package folder', () => {
  it('apply_specialization of a v20 package: the proposal carries plugins/*.js with the folder, and nothing runs it', async () => {
    const source = join(root, 'lib', 'with-plugin');
    cpSync(MATERIAL3, source, { recursive: true });
    const specFile = join(source, 'material3.spec.json');
    const raw = JSON.parse(readFileSync(specFile, 'utf8')) as Record<string, unknown>;
    writeFileSync(
      specFile,
      JSON.stringify({
        ...raw,
        formatVersion: 20,
        fileFormats: [
          {
            id: 'csv',
            name: 'CSV',
            extension: 'csv',
            plugin: 'plugins/csv.js',
            contract: 1,
          },
        ],
      }),
    );
    mkdirSync(join(source, 'plugins'), { recursive: true });
    const code = 'throw new Error("must never run");\n';
    writeFileSync(join(source, 'plugins', 'csv.js'), code);

    const dir = join(root, 'projetos', 'empty');
    const result = await propose(mcp, 'empty', [
      { op: 'apply_specialization', file: 'lib/with-plugin' },
    ]);
    expect(result.proposed).toBe(true);
    const id = result.proposal.id;
    const packaged = join(dir, 'proposals', id, 'specs', 'material3');
    expect(readFileSync(join(packaged, 'plugins', 'csv.js'), 'utf8')).toBe(code);
  });

  it('apply_specialization of a v4 package: the proposal carries the folder in proposals/<id>/specs/…', async () => {
    const dir = join(root, 'projetos', 'empty');
    const result = await propose(mcp, 'empty', [
      { op: 'apply_specialization', file: 'lib/material3' },
    ]);
    expect(result.proposed).toBe(true);
    expect(result.summary[0]).toMatch(/Apply the specialization.*material3.*v1/);
    const id = result.proposal.id;
    const packaged = join(dir, 'proposals', id, 'specs', 'material3');
    expect(readdirSync(packaged).sort()).toEqual(readdirSync(MATERIAL3).sort());
    expect(existsSync(join(packaged, 'material3.spec.json'))).toBe(true);
    expect(existsSync(join(packaged, 'components', 'm3-button.json'))).toBe(true);
    expect(existsSync(join(packaged, 'fonts', 'LEIA-ME.txt'))).toBe(true);
    expect(readFileSync(join(packaged, 'docs', 'm3-button.md'), 'utf8')).toBe(
      readFileSync(join(MATERIAL3, 'docs', 'm3-button.md'), 'utf8'),
    );
    expect(result.files.packages).toEqual([
      {
        dir: `proposals/${id}/specs/material3`,
        files: expect.any(Number) as number,
      },
    ]);

    // The specialization change points to the final folder; the app copies it to `specs/`.
    const proposal = readProposal(dir, id);
    const change = proposal.changes.find((c) => c.entity === 'specialization')!;
    expect(change.kind).toBe('create');
    expect((change.to as { file: string }).file).toBe(
      'specs/material3/material3.spec.json',
    );
    reviewDecide(dir, id, { level: 'proposal', id: null }, 'accepted');
    const applied = applyAccepted(readProject(dir), readProposal(dir, id), NOW);
    if (!applied.ok) throw new Error(JSON.stringify(applied.issues));
    expect(applied.packages).toHaveLength(1);
    expect(existsSync(join(dir, applied.packages[0]!.from, 'material3.spec.json'))).toBe(
      true,
    );
    // Copied to `specs/<folder>/`, the folder passes the server validation.
    cpSync(join(dir, applied.packages[0]!.from), join(dir, applied.packages[0]!.dir), {
      recursive: true,
    });
    const valid = ok(
      await mcp.call<{ valid: boolean }>('validate_library', {
        path: join('projetos', 'empty', 'specs', 'material3'),
      }),
    );
    expect(valid.valid).toBe(true);
  });

  it('update_specialization with the v2 folder: files in the proposal and changes of the migrated annotations', async () => {
    const dir = join(root, 'projetos', 'screens');
    const result = await propose(mcp, 'screens', [
      { op: 'update_specialization', file: 'v2-rename/material3' },
    ]);
    expect(result.proposed).toBe(true);
    expect(result.summary[0]).toMatch(
      /Update the specialization "material3" to v2 \(migration in 1 step, 1 value changed/,
    );
    const id = result.proposal.id;
    const packaged = join(dir, 'proposals', id, 'specs', 'material3');
    expect(existsSync(join(packaged, 'material3.spec.json'))).toBe(true);
    expect(
      readFileSync(join(packaged, 'components', 'm3-text-field.json'), 'utf8'),
    ).toContain('"helper"');

    const proposal = readProposal(dir, id);
    const spec = proposal.changes.find((c) => c.entity === 'specialization')!;
    expect(spec.kind).toBe('update');
    expect((spec.to as { version: number; file: string }).version).toBe(2);
    expect((spec.to as { file: string }).file).toBe(
      'specs/material3/material3.spec.json',
    );
    const values = proposal.changes.filter(
      (c) => c.entity === 'annotation' && c.field?.startsWith('values.'),
    );
    const byField = new Map(values.map((c) => [c.field, c]));
    expect(byField.get('values.helper')?.to).toBe('As in the document');
    expect(byField.has('values.supporting')).toBe(true);
    expect(byField.get('values.supporting')?.to).toBeNull();
    expect(result.reviewChanges.total).toBe(proposal.changes.length);
  });

  it('an additive update goes through a proposal without changing the annotations', async () => {
    const dir = join(root, 'projetos', 'screens');
    const result = await propose(mcp, 'screens', [
      { op: 'update_specialization', file: 'v2-additive/material3/material3.spec.json' },
    ]);
    expect(result.proposed).toBe(true);
    const proposal = readProposal(dir, result.proposal.id);
    expect(proposal.changes.filter((c) => c.entity === 'annotation')).toEqual([]);
    expect(
      existsSync(
        join(
          dir,
          'proposals',
          result.proposal.id,
          'specs',
          'material3',
          'components',
          'm3-badge.json',
        ),
      ),
    ).toBe(true);
  });

  it('update_specialization with a copy-field step goes in a proposal and copies the value', async () => {
    const result = await propose(mcp, 'screens', [
      { op: 'update_specialization', file: 'v2-copy/material3' },
    ]);
    expect(result.proposed).toBe(true);
    expect(result.summary[0]).toMatch(/migration in 1 step, 1 value changed/);
    expect(result.summary[0]).not.toMatch(/lost/);
  });

  it('the loss appears in the operation description', async () => {
    const result = await propose(mcp, 'screens', [
      { op: 'update_specialization', file: 'v2-remove/material3' },
    ]);
    expect(result.summary[0]).toMatch(/1 value lost/);
  });

  it('remove-field with an empty value: no new pending item, and the applied project has no `supporting` key at all (#3160)', async () => {
    const project = 'screens-empty-values';
    const dir = join(root, 'projetos', project);
    const operations = [{ op: 'update_specialization', file: 'v2-remove/material3' }];
    const planned = ok(
      await mcp.call<{ valid: boolean; issues: { new: unknown[] } }>('plan_changes', {
        project,
        operations,
      }),
    );
    expect(planned.valid).toBe(true);
    expect(planned.issues.new).toEqual([]);

    const result = await propose(mcp, project, operations);
    expect(result.proposed).toBe(true);
    expect(result.issues.new).toEqual([]);
    const id = result.proposal.id;
    reviewDecide(dir, id, { level: 'proposal', id: null }, 'accepted');
    const applied = applyAccepted(readProject(dir), readProposal(dir, id), NOW);
    if (!applied.ok) throw new Error(JSON.stringify(applied.issues));
    expect(applied.project.annotations.map((a) => a.id)).toEqual(
      expect.arrayContaining([ids.field, ids.emptyField]),
    );
    for (const a of applied.project.annotations) {
      expect(a.values ?? {}, a.id).not.toHaveProperty('supporting');
      expect(
        getAnnotationIssues(applied.project, a.id).filter(
          (i) => i.code === 'unknown-field',
        ),
        a.id,
      ).toEqual([]);
    }
  });

  it('an update without a migration is refused with spec-missing-migrations and the list of what is missing', async () => {
    const result = ok(
      await mcp.call<{
        valid: boolean;
        proposed?: boolean;
        errors: {
          op: string;
          code: string;
          missingMigrations: { message: string; path: string }[];
        }[];
      }>('propose_changes', {
        project: 'screens',
        title: 'No migration',
        operations: [{ op: 'update_specialization', file: 'v2-no-migration/material3' }],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.proposed).toBe(false);
    const error = result.errors[0]!;
    expect(error.code).toBe('spec-missing-migrations');
    expect(error.missingMigrations.length).toBeGreaterThan(0);
    expect(error.missingMigrations[0]).toEqual({
      message: expect.any(String) as string,
      path: expect.any(String) as string,
    });
  });

  it('package with an error: invalid-library with the first errors', async () => {
    const dir = join(root, 'broken', 'material3');
    cpSync(MATERIAL3, dir, { recursive: true });
    rmSync(join(dir, 'components', 'm3-button.json'));
    const result = ok(
      await mcp.call<{ errors: { code: string; errors: { file: string }[] }[] }>(
        'plan_changes',
        {
          project: 'empty',
          operations: [{ op: 'apply_specialization', file: 'broken/material3' }],
        },
      ),
    );
    expect(result.errors[0]?.code).toBe('invalid-library');
    expect(result.errors[0]?.errors[0]?.file).toBe('material3.spec.json');
  });

  it('version that did not grow and update of a specialization not applied', async () => {
    const same = ok(
      await mcp.call<{ errors: { code: string }[] }>('plan_changes', {
        project: 'screens',
        operations: [{ op: 'update_specialization', file: 'lib/material3' }],
      }),
    );
    expect(same.errors[0]?.code).toBe('spec-not-newer');
    const missing = ok(
      await mcp.call<{ errors: { code: string }[] }>('plan_changes', {
        project: 'empty',
        operations: [{ op: 'update_specialization', file: 'v2-additive/material3' }],
      }),
    );
    expect(missing.errors[0]?.code).toBe('not-found');
  });

  it('never writes specs/ or the project mapping.json', async () => {
    const dir = join(root, 'projetos', 'screens');
    const text = readFileSync(join(dir, 'mapping.json'), 'utf8');
    expect(JSON.parse(text)).toMatchObject({ specializations: [{ version: 1 }] });
    expect(
      readFileSync(join(dir, 'specs', 'material3', 'material3.spec.json'), 'utf8'),
    ).toBe(readFileSync(join(MATERIAL3, 'material3.spec.json'), 'utf8'));
  });

  it('a v1 to v3 specialization in a file still goes only through the file', async () => {
    const result = ok(
      await mcp.call<{ valid: boolean; summary: string[] }>('plan_changes', {
        project: 'empty',
        operations: [{ op: 'apply_specialization', file: 'legacy/sdui.json' }],
      }),
    );
    expect(result.valid).toBe(true);
    expect(result.summary[0]).toMatch(/Apply the specialization/);
  });

  it('v4 and v5 without a package file count as an isolated file', async () => {
    for (const v of [4, 5]) {
      const result = ok(
        await mcp.call<{ valid: boolean; summary: string[] }>('plan_changes', {
          project: 'empty',
          operations: [{ op: 'apply_specialization', file: `legacy/sdui-v${v}.json` }],
        }),
      );
      expect(result.valid).toBe(true);
      expect(result.summary[0]).toMatch(/Apply the specialization/);
    }
  });
});

// `builtin` (stage #2081, TX2; renamed in stage #3136, MZ5): the notes library at version 4 or 5
// (then still the `notas` library) moves to the built-in version 9 of `notes`, with the id change.
describe('builtin: update to the built-in version of the notes library', () => {
  const name = 'projetos/notes-v4';
  let dir: string;
  const fixtures = join('tests', 'model', 'fixtures');

  /**
   * Turns a project created with the current notes library into an old `notas` project: the old
   * spec (and the table files it still had) under `specs/notas/`, the id `notas` in `mapping.json`.
   */
  function downgradeTo(spec: string, version: number, withText: boolean): void {
    renameSync(join(dir, 'specs', 'notes'), join(dir, 'specs', 'notas'));
    const notes = join(dir, 'specs', 'notas');
    rmSync(join(notes, 'notes.spec.json'));
    writeFileSync(
      join(notes, 'notas.spec.json'),
      readFileSync(join(fixtures, spec), 'utf8'),
    );
    for (const [dirName, ext, old] of [
      ['components', 'json', { note: 'nota', text: 'texto' }],
      ['docs', 'md', { note: 'nota', text: 'texto' }],
    ] as const) {
      renameSync(
        join(notes, dirName, `note.${ext}`),
        join(notes, dirName, `${old.note}.${ext}`),
      );
      renameSync(
        join(notes, dirName, `text.${ext}`),
        join(notes, dirName, `${old.text}.${ext}`),
      );
    }
    writeFileSync(
      join(notes, 'components', 'tabela.json'),
      readFileSync(join(fixtures, 'notas-tabela', 'tabela.json'), 'utf8'),
    );
    writeFileSync(
      join(notes, 'docs', 'tabela.md'),
      readFileSync(join(fixtures, 'notas-tabela', 'tabela.md'), 'utf8'),
    );
    if (!withText) {
      rmSync(join(notes, 'components', 'texto.json'));
      rmSync(join(notes, 'docs', 'texto.md'));
    }
    const file = join(dir, 'mapping.json');
    const project = JSON.parse(readFileSync(file, 'utf8')) as {
      specializations: { id: string; version: number; file: string }[];
      layers: { spec: { specId: string; layerId: string } | null }[];
    };
    for (const s of project.specializations) {
      if (s.id !== 'notes') continue;
      s.id = 'notas';
      s.file = 'specs/notas/notas.spec.json';
      s.version = version;
    }
    for (const l of project.layers) {
      if (l.spec?.specId === 'notes') l.spec = { specId: 'notas', layerId: 'notas' };
    }
    writeFileSync(file, JSON.stringify(project, null, 2));
  }

  const downgradeToV4 = () => downgradeTo('notas-v4.spec.json', 4, false);

  beforeAll(async () => {
    ok(await mcp.call('create_project', { path: name, name: 'Notes v4' }));
    dir = join(root, name);
    downgradeToV4();
  });

  it('plan_library_update with builtin: update from 4 to 13, not additive, builtin in the response', async () => {
    const plan = ok(
      await mcp.call<Plan & { builtin?: string; path?: string }>('plan_library_update', {
        project: name,
        builtin: 'notes',
      }),
    );
    expect(plan.decision).toBe('update');
    expect(plan.specId).toBe('notes');
    expect(plan.from).toBe(4);
    expect(plan.to).toBe(13);
    expect(plan.additive).toBe(false);
    expect(plan.builtin).toBe('notes');
    expect(plan.path).toBeUndefined();
    expect(plan.validation.valid).toBe(true);
    expect(plan.hint).toContain('builtin');
    expect(plan.steps?.map((s) => s.step)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ op: 'rename-type', from: 'nota', to: 'note' }),
      ]),
    );
  });

  it('the former id notas gives the same plan as notes', async () => {
    const byNew = ok(
      await mcp.call<Plan & { builtin?: string }>('plan_library_update', {
        project: name,
        builtin: 'notes',
      }),
    );
    const byOld = ok(
      await mcp.call<Plan & { builtin?: string }>('plan_library_update', {
        project: name,
        builtin: 'notas',
      }),
    );
    expect(byOld.decision).toBe('update');
    expect(byOld.specId).toBe('notes');
    expect(byOld.from).toBe(4);
    expect(byOld.to).toBe(13);
    expect(byOld.steps).toEqual(byNew.steps);
    expect(byOld.validation).toEqual(byNew.validation);
  });

  it('plan_library_update with builtin on a v5 project: from 5 to 13, not additive, lists the rename steps', async () => {
    const v5 = 'projetos/notes-v5';
    ok(await mcp.call('create_project', { path: v5, name: 'Notes v5' }));
    const previous = dir;
    dir = join(root, v5);
    downgradeTo('notas-v5.spec.json', 5, true);
    dir = previous;
    const plan = ok(
      await mcp.call<Plan & { builtin?: string }>('plan_library_update', {
        project: v5,
        builtin: 'notes',
      }),
    );
    expect(plan.decision).toBe('update');
    expect(plan.specId).toBe('notes');
    expect(plan.from).toBe(5);
    expect(plan.to).toBe(13);
    expect(plan.additive).toBe(false);
    expect(plan.validation.valid).toBe(true);
    expect(plan.missingMigrations ?? []).toEqual([]);
    expect(plan.steps?.map((s) => s.step)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ op: 'rename-type', from: 'tabela', to: 'note' }),
        expect.objectContaining({ op: 'rename-type', from: 'nota', to: 'note' }),
      ]),
    );
  });

  it('propose_changes: update_specialization builtin and create_marking notes/text in the same batch', async () => {
    const result = await propose(mcp, name, [
      { op: 'update_specialization', builtin: 'notes' },
      {
        op: 'add_container',
        name: 'Screen',
        width: 400,
        height: 300,
        background: '#FFFFFF',
      },
      {
        op: 'create_marking',
        container: 'Screen',
        annotation: { type: 'notes/text', values: { text: 'Hello' } },
        name: 'Label',
      },
    ]);
    expect(result.proposed, JSON.stringify(result)).toBe(true);
    expect(result.summary[0]).toMatch(/Update the specialization "notes" to v13/);
    expect(result.files.packages).toEqual([
      expect.objectContaining({ files: 12 }) as unknown,
    ]);
    const id = result.proposal.id;
    const proposal = readProposal(dir, id);
    const text = proposal.changes.find(
      (c) =>
        c.entity === 'annotation' &&
        JSON.stringify(c.to).includes('"text"') &&
        JSON.stringify(c.to).includes('Hello'),
    );
    expect(text).toBeDefined();
    reviewDecide(dir, id, { level: 'proposal', id: null }, 'accepted');
    const applied = applyAccepted(readProject(dir), readProposal(dir, id), NOW);
    if (!applied.ok) throw new Error(JSON.stringify(applied.issues));
    expect(applied.project.specializations.find((s) => s.id === 'notes')?.version).toBe(
      13,
    );
    expect(applied.project.specializations.some((s) => s.id === 'notas')).toBe(false);
    expect(applied.packages).toHaveLength(1);
    expect(applied.packages[0]).toMatchObject({ specId: 'notes', version: 13 });
    expect(applied.project.specializations.find((s) => s.id === 'notes')?.file).toBe(
      'specs/notes/notes.spec.json',
    );
    expect(readdirSync(join(dir, applied.packages[0]!.from)).sort()).toEqual([
      'components',
      'docs',
      'icons.json',
      'notes.spec.json',
    ]);
    expect(
      readdirSync(join(dir, applied.packages[0]!.from, 'components')).sort(),
    ).toEqual(['bracket.json', 'frame.json', 'line.json', 'note.json', 'text.json']);
  });

  it('builtin with path/file, neither, or an unknown id: invalid-arguments listing notes', async () => {
    const expectInvalid = (failure: ReturnType<typeof errorOf>) => {
      expect(failure.code).toBe('invalid-arguments');
      expect(failure.builtin).toEqual(expect.arrayContaining(['notes']));
    };
    expectInvalid(
      errorOf(
        await mcp.call('plan_library_update', {
          project: name,
          builtin: 'notes',
          path: 'lib/material3',
        }),
      ),
    );
    expectInvalid(errorOf(await mcp.call('plan_library_update', { project: name })));
    expectInvalid(
      errorOf(await mcp.call('plan_library_update', { project: name, builtin: 'xyz' })),
    );
    for (const op of [
      { op: 'update_specialization', builtin: 'notes', file: 'lib/material3' },
      { op: 'update_specialization' },
      { op: 'update_specialization', builtin: 'xyz' },
    ]) {
      const failed = await mcp.call<{
        errors?: { code: string; detail?: { builtin?: string[] } }[];
      }>('propose_changes', { project: name, title: 'x', operations: [op] });
      expect(JSON.stringify(failed), JSON.stringify(op)).toContain('invalid-arguments');
      expect(JSON.stringify(failed)).toContain('notes');
    }
  });
});

describe('plan_library_update over a step that creates child markings', () => {
  it('reports the pending item of a created child, referenced as plan_changes does', async () => {
    const dir = join(root, 'projetos', 'kids');
    mkdirSync(join(dir, 'specs', CHILD_SPEC_ID), { recursive: true });
    writeChildMarkingsLibrary(join(dir, 'specs', CHILD_SPEC_ID), 1);
    writeFileSync(join(dir, 'mapping.json'), serialize(projectWithRows()));
    // v2 also requires an `image` on the `text` child, which the rows do not have.
    const v2 = join(root, 'v2-kids', CHILD_SPEC_ID);
    writeChildMarkingsLibrary(v2, 2);
    const spec = childMarkingsSpec(2);
    const layers = spec.layers as Spec['layers'];
    const text = layers.flatMap((l) => l.annotationTypes).find((t) => t.id === 'text')!;
    text.fields.push({ key: 'image', type: 'string', required: true });
    writeFileSync(join(v2, CHILD_SPEC_NAME), JSON.stringify(spec));

    const result = await plan(`v2-kids/${CHILD_SPEC_ID}`, 'kids');

    expect(result.pendingTotal).toBe(1);
    expect(result.pending).toEqual([
      {
        annotation: expect.stringMatching(/^mapping:\/\/kids\/a\/[0-9a-f]{8}/),
        label: expect.stringContaining('Text'),
        code: 'required-empty',
        field: 'image',
      },
    ]);
  });
});
