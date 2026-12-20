import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applySpecialization,
  parseSpecText,
  serialize,
  type Project,
} from '../../src/model';
import { runBatch, type BatchIo, type BatchResult } from '../../mcp/batch';
import { readSpecInput } from '../../mcp/library';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { peopleLibrary, SPEC_ID as PEOPLE_SPEC } from '../support/peopleMentionsLibrary';
import { createPerson, personFilePath, serializePerson } from '../../src/model';

// Parity of the batch's layout (stage #3560, decision 7): the batch lays out the materialized trees at its flushes
// (before an operation that is not on the blind list, and at the end), and `layoutEach: true` (test only) lays out after
// every operation, as the batch did before. The two modes must give the same `project`, `errors`, `steps`, `warnings`
// (the library warnings and the deprecations, where the notes of an operation, such as a slot child's "did not fit", go),
// `created`, `deprecations` and `rolesCleared` on the whole corpus; a case that differs takes that operation (or that argument
// condition) off the blind list in `mcp/batchLayoutFlush.ts`. The expected results never change.

const FIXTURES = resolve('tests/fixtures');
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

type LibraryName = 'materialized-size' | 'slot-fill' | 'material3' | 'structure';
const SPEC_FILE: Record<LibraryName, string> = {
  'materialized-size': 'materialized-size.spec.json',
  'slot-fill': 'slot-fill.spec.json',
  material3: 'material3.spec.json',
  structure: 'structure.spec.json',
};

// Created at load: the cases cite the folder of the updated library.
const base = mkdtempSync(join(tmpdir(), 'mapping-parity-'));
const roots = new Roots([base]);
const loaded = new Map<LibraryName, LoadedProject>();

function projectWith(library: LibraryName): Project {
  const parsed = parseSpecText(
    readFileSync(join(FIXTURES, library, SPEC_FILE[library]), 'utf8'),
  );
  if (!parsed.ok) throw new Error(`invalid ${library}`);
  const p = projectWithLayer({
    name: 'Parity',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  return applySpecialization(p, parsed.spec, { packageSpecName: SPEC_FILE[library] });
}

beforeAll(async () => {
  for (const library of Object.keys(SPEC_FILE) as LibraryName[]) {
    const dir = join(base, library);
    mkdirSync(join(dir, 'specs'), { recursive: true });
    cpSync(join(FIXTURES, library), join(dir, 'specs', library), { recursive: true });
    writeFileSync(join(dir, 'mapping.json'), serialize(projectWith(library)));
    loaded.set(library, await loadProject(roots, await findProject(roots, library)));
  }
  // The tile gets a component minimum in this copy only (the shared fixture has none), as in `structure.test.ts`.
  const tileFile = join(
    base,
    'structure',
    'specs',
    'structure',
    'components',
    'tile.json',
  );
  const tile = JSON.parse(readFileSync(tileFile, 'utf8')) as Record<string, unknown>;
  writeFileSync(
    tileFile,
    JSON.stringify({ ...tile, minSize: { width: 40, height: 20 } }, null, 2),
  );
  // A newer version of `materialized-size` whose box has another padding and whose label has another default text.
  const updated = join(base, 'updated', 'materialized-size');
  cpSync(join(FIXTURES, 'materialized-size'), updated, { recursive: true });
  const specFile = join(updated, SPEC_FILE['materialized-size']);
  const spec = JSON.parse(readFileSync(specFile, 'utf8')) as { version: number };
  writeFileSync(specFile, JSON.stringify({ ...spec, version: spec.version + 1 }));
  const boxFile = join(updated, 'components', 'box.json');
  writeFileSync(
    boxFile,
    readFileSync(boxFile, 'utf8').replace('"default": 8', '"default": 20'),
  );
});

afterAll(() => {
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

/** The ids of a run come from a counter that starts over, so the two modes mint the same ones in the same order. */
function sequentialIds(): void {
  let next = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () => `00000000-0000-4000-8000-${(next++).toString(16).padStart(12, '0')}`,
  );
}

const io = (layoutEach: boolean): BatchIo => ({
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: (path) => readSpecInput(roots, path),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
  ...(layoutEach ? { layoutEach: true } : {}),
});

const SCREEN: Operation = {
  op: 'add_container',
  as: '$screen',
  name: 'Screen',
  width: 1000,
  height: 300,
  background: '#FFFFFF',
};
const op = (value: Record<string, unknown>): Operation => value as unknown as Operation;
const sized = (type: string, values?: Record<string, string | number>) => ({
  type: `materialized-size/${type}`,
  ...(values ? { values } : {}),
});
const box = (as: string, rect = { x: 20, y: 20, width: 20, height: 20 }): Operation =>
  op({
    op: 'create_marking',
    as,
    annotationAs: `${as}Type`,
    container: '$screen',
    annotation: sized('box'),
    rect,
  });
const labelIn = (as: string, inside: string, text = 'Ok', annotationAs?: string) =>
  op({
    op: 'create_marking',
    as,
    ...(annotationAs ? { annotationAs } : {}),
    inside,
    annotation: sized('label', { text }),
  });
const LONG = 'A much longer label that makes its box and its sibling move';

/** A `create_tree` operation (stage #3590): a tree equals its `create_marking` operations in pre-order. */
const tree = (value: Record<string, unknown>): Operation =>
  op({ op: 'create_tree', ...value });
const TREE_A = {
  type: 'materialized-size/box',
  as: '$root',
  children: [
    { type: 'materialized-size/label', values: { text: 'First' } },
    {
      type: 'materialized-size/box',
      as: '$inner',
      children: [
        {
          type: 'materialized-size/label',
          as: '$innerLabel',
          annotationAs: '$innerLabelType',
          values: { text: 'Inner' },
        },
        { type: 'materialized-size/label', values: { text: LONG } },
      ],
    },
  ],
};
const TREE_B = {
  type: 'materialized-size/box',
  values: { padding: 4 },
  children: [
    { type: 'materialized-size/label', values: { text: 'Second tree' } },
    { type: 'materialized-size/label', name: 'Named', values: { text: 'Leaf' } },
  ],
};

/** The batch of `materializedLayout.test.ts`: a box with two labels and a bar loose at x 40. */
const creation = (firstText = 'Ok'): Operation[] => [
  SCREEN,
  box('$box'),
  labelIn('$a', '$box', firstText, '$aText'),
  labelIn('$b', '$box'),
  op({
    op: 'create_marking',
    as: '$bar',
    container: '$screen',
    annotation: sized('bar'),
    rect: { x: 40, y: 200, width: 10, height: 10 },
  }),
];

const slot = (type: string, values?: Record<string, string | number>) => ({
  type: `slot-fill/${type}`,
  ...(values ? { values } : {}),
});
const m3 = (type: string, values?: Record<string, string | number>) => ({
  type: `material3/${type}`,
  ...(values ? { values } : {}),
});

interface Case {
  readonly name: string;
  readonly library: LibraryName;
  readonly operations: Operation[];
  /** Errors the corpus expects (the failing operations are part of what must match). */
  readonly errors?: number;
  /** The operations that carry a "did not fit" warning (the notes of the deprecations), in both modes. */
  readonly didNotFit?: readonly number[];
}

const CASES: Case[] = [
  // The batches of tests/mcp/materializedLayout.test.ts.
  { name: 'a created tree', library: 'materialized-size', operations: creation() },
  {
    name: 'a label text edited after the tree',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
    ],
  },
  // The batches of tests/mcp/materializedSize.test.ts.
  {
    name: 'a label with a rect gives the position only',
    library: 'materialized-size',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$a',
        container: '$screen',
        annotation: sized('label', { text: 'Ok' }),
        rect: { x: 30, y: 40, width: 300, height: 90 },
      }),
    ],
  },
  {
    name: 'a bar with a rect over the fill axis',
    library: 'materialized-size',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$bar',
        container: '$screen',
        annotation: sized('bar'),
        rect: { x: 40, y: 20, width: 380, height: 200 },
      }),
    ],
  },
  {
    name: 'a sized marking with the wrong size',
    library: 'materialized-size',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$sized',
        container: '$screen',
        annotation: sized('sized', { w: 100, h: 60 }),
        rect: { x: 20, y: 150, width: 10, height: 10 },
      }),
    ],
  },
  {
    name: 'a creation with a rect inside a row slot',
    library: 'materialized-size',
    operations: [
      SCREEN,
      box('$box'),
      op({
        ...labelIn('$a', '$box', 'Ok'),
        rect: { x: 500, y: 200, width: 300, height: 90 },
      }),
    ],
  },
  {
    name: 'a label moved by update_marking rect at the far edge',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({
        op: 'update_marking',
        marking: '$a',
        rect: { x: 900, y: 280, width: 8, height: 8 },
      }),
    ],
  },
  {
    name: 'a label moved by update_marking move',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({ op: 'update_marking', marking: '$a', move: { dx: 30, dy: 12 } }),
    ],
  },
  {
    name: 'fit_marking after a stretched rect',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({
        op: 'update_marking',
        marking: '$bar',
        rect: { x: 40, y: 200, width: 400, height: 90 },
      }),
      op({ op: 'fit_marking', marking: '$bar' }),
      op({ op: 'fit_marking', marking: '$box' }),
    ],
  },
  {
    name: 'fit_marking of an observation marking fails',
    library: 'materialized-size',
    errors: 1,
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$plain',
        container: '$screen',
        rect: { x: 600, y: 20, width: 50, height: 50 },
      }),
      op({ op: 'fit_marking', marking: '$plain' }),
    ],
  },
  {
    name: 'arrange_marking is an accepted no-op',
    library: 'materialized-size',
    operations: [...creation(), op({ op: 'arrange_marking', marking: '$box' })],
  },
  // Mixed batches.
  {
    name: 'a plain none-slot child with a rect, then a creation inside',
    library: 'slot-fill',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$panel',
        container: '$screen',
        annotation: slot('panel'),
        rect: { x: 20, y: 20, width: 200, height: 120 },
      }),
      op({
        op: 'create_marking',
        as: '$dot',
        inside: '$panel',
        annotation: slot('dot'),
        rect: { x: 60, y: 60, width: 40, height: 40 },
      }),
      op({
        op: 'create_marking',
        as: '$dot2',
        inside: '$panel',
        annotation: slot('dot'),
      }),
    ],
  },
  {
    name: 'a list that fills its container with labels inside',
    library: 'slot-fill',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$list',
        container: '$screen',
        annotation: slot('list', { align: 'center' }),
        rect: { x: 20, y: 20, width: 100, height: 100 },
      }),
      ...[1, 2, 3, 4, 5].map((n) =>
        op({
          op: 'create_marking',
          as: `$l${n}`,
          annotationAs: `$t${n}`,
          inside: '$list',
          annotation: slot('label', { text: `Item ${n}` }),
        }),
      ),
      op({ op: 'update_annotation', annotation: '$t2', values: { text: LONG } }),
    ],
  },
  {
    name: 'cells of a grid, then a row inside a cell',
    library: 'slot-fill',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$cells',
        container: '$screen',
        annotation: slot('cells', { columns: 3 }),
        rect: { x: 20, y: 20, width: 300, height: 100 },
      }),
      ...[1, 2, 3, 4].map((n) =>
        op({
          op: 'create_marking',
          as: `$d${n}`,
          inside: '$cells',
          annotation: slot('dot'),
        }),
      ),
      op({ op: 'create_marking', as: '$row', inside: '$cells', annotation: slot('row') }),
      op({
        op: 'create_marking',
        as: '$in',
        inside: '$row',
        annotation: slot('label', { text: 'x' }),
      }),
    ],
  },
  {
    name: 'update_annotation that grows a box, then a creation inside it',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
      labelIn('$c', '$box', 'After the growth'),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: 'Ok' } }),
    ],
  },
  {
    name: 'a creation with anchor after a deferred batch',
    library: 'materialized-size',
    operations: [
      SCREEN,
      box('$box'),
      labelIn('$a', '$box', LONG),
      op({
        op: 'create_marking',
        as: '$anchored',
        container: '$screen',
        annotation: sized('label', { text: 'Tip' }),
        anchor: { to: '$box' },
      }),
      labelIn('$b', '$box', 'Later'),
      op({ op: 'snap_to_anchor', marking: '$anchored' }),
    ],
  },
  {
    name: 'wrap_items over deferred creations',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({ op: 'wrap_items', as: '$wrap', items: ['$box', '$bar'], name: 'Wrap' }),
    ],
  },
  {
    name: 'update_specialization after a deferred batch',
    library: 'materialized-size',
    operations: [
      ...creation(),
      labelIn('$c', '$box', LONG),
      op({
        op: 'update_specialization',
        file: join(base, 'updated', 'materialized-size'),
      }),
      labelIn('$d', '$box', 'After the update'),
    ],
  },
  {
    name: 'delete_marking of a parent and update_marking parent null',
    library: 'materialized-size',
    operations: [
      ...creation(),
      labelIn('$c', '$box', 'Third'),
      op({ op: 'update_marking', marking: '$c', parent: null }),
      op({ op: 'delete_marking', marking: '$box' }),
    ],
  },
  {
    name: 'update_marking parent into another box',
    library: 'materialized-size',
    operations: [
      ...creation(),
      box('$box2', { x: 400, y: 20, width: 20, height: 20 }),
      op({ op: 'update_marking', marking: '$b', parent: '$box2' }),
    ],
  },
  {
    name: 'move_marking among siblings and renames',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({ op: 'move_marking', marking: '$b', index: 0 }),
      op({ op: 'update_marking', marking: '$a', name: 'First' }),
      op({ op: 'move_marking', marking: '$bar', index: 0 }),
    ],
  },
  {
    name: 'a component annotation on an observation marking with children',
    library: 'materialized-size',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$outer',
        container: '$screen',
        rect: { x: 20, y: 20, width: 400, height: 200 },
      }),
      op({
        op: 'create_marking',
        as: '$inner',
        container: '$screen',
        rect: { x: 60, y: 60, width: 40, height: 40 },
      }),
      op({ op: 'create_annotation', marking: '$outer', type: 'materialized-size/box' }),
      labelIn('$a', '$outer', 'Inside the new box'),
    ],
  },
  {
    name: 'an observation parent with a creation inside and a rect',
    library: 'materialized-size',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$outer',
        container: '$screen',
        rect: { x: 20, y: 20, width: 400, height: 200 },
      }),
      op({
        op: 'create_marking',
        as: '$a',
        inside: '$outer',
        annotation: sized('label', { text: 'On a plain parent' }),
        rect: { x: 100, y: 100, width: 50, height: 20 },
      }),
      op({
        op: 'create_marking',
        as: '$b',
        inside: '$outer',
        annotation: sized('label', { text: 'Centered' }),
      }),
    ],
  },
  {
    name: 'creations inside an observation parent next to a tree that grows',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({
        op: 'create_marking',
        as: '$outer',
        container: '$screen',
        rect: { x: 20, y: 60, width: 500, height: 200 },
      }),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
      op({
        op: 'create_marking',
        as: '$c',
        inside: '$outer',
        annotation: sized('label', { text: 'Centered in a plain parent' }),
      }),
      op({
        op: 'create_marking',
        as: '$d',
        inside: '$outer',
        annotation: sized('label', { text: 'Second one' }),
      }),
    ],
  },
  {
    name: 'a creation inside a reference that does not resolve',
    library: 'materialized-size',
    errors: 1,
    operations: [...creation(), labelIn('$bad', '$nowhere', 'x')],
  },
  {
    name: 'a growing box loses its component annotation while the layout is pending',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
      op({ op: 'delete_annotation', annotation: '$boxType' }),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: 'Ok' } }),
    ],
  },
  {
    name: 'an annotation created and deleted on a marking with children while the layout is pending',
    library: 'materialized-size',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$outer',
        container: '$screen',
        rect: { x: 20, y: 20, width: 400, height: 200 },
      }),
      op({
        op: 'create_marking',
        as: '$inner',
        container: '$screen',
        rect: { x: 60, y: 60, width: 40, height: 40 },
      }),
      op({
        op: 'create_annotation',
        as: '$outerType',
        marking: '$outer',
        type: 'materialized-size/box',
      }),
      op({ op: 'delete_annotation', annotation: '$outerType' }),
    ],
  },
  {
    name: 'an observation parent anchored to a box that grows while the layout is pending',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({
        op: 'create_marking',
        as: '$obs',
        container: '$screen',
        rect: { x: 600, y: 100, width: 200, height: 100 },
      }),
      op({ op: 'update_marking', marking: '$obs', anchor: { to: '$box' } }),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
      op({
        op: 'create_marking',
        as: '$c',
        inside: '$obs',
        annotation: sized('label', { text: 'Centered in the anchored parent' }),
      }),
    ],
  },
  {
    name: 'plain creations next to a tree that grows, with no anchored marking',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({
        op: 'create_marking',
        as: '$outer',
        container: '$screen',
        rect: { x: 20, y: 60, width: 500, height: 200 },
      }),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
      op({
        op: 'create_marking',
        as: '$inner',
        container: '$screen',
        rect: { x: 40, y: 80, width: 100, height: 50 },
      }),
      op({
        op: 'create_marking',
        as: '$beside',
        container: '$screen',
        rect: { x: 600, y: 80, width: 40, height: 40 },
      }),
    ],
  },
  {
    name: 'a plain creation where an anchored observation marking moves while the layout is pending',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({
        op: 'create_marking',
        as: '$obs',
        container: '$screen',
        rect: { x: 600, y: 100, width: 200, height: 100 },
      }),
      op({ op: 'update_marking', marking: '$obs', anchor: { to: '$box' } }),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
      // Inside the anchored marking's rectangle only once the layout moved it: it settles against the final one.
      op({
        op: 'create_marking',
        as: '$inside',
        container: '$screen',
        rect: { x: 610, y: 110, width: 20, height: 20 },
      }),
    ],
  },
  {
    name: 'delete_annotation of the component type of a parent',
    library: 'materialized-size',
    operations: [...creation(), op({ op: 'delete_annotation', annotation: '$aText' })],
  },
  {
    name: 'layers and project metadata between deferred creations',
    library: 'materialized-size',
    operations: [
      SCREEN,
      box('$box'),
      op({ op: 'create_layer', as: '$layer', name: 'Notes', color: '#1976D2' }),
      labelIn('$a', '$box', 'One'),
      op({ op: 'update_layer', layer: '$layer', name: 'Notes 2' }),
      labelIn('$b', '$box', 'Two'),
      op({ op: 'update_project', name: 'Renamed' }),
      labelIn('$c', '$box', 'Three'),
    ],
  },
  {
    name: 'a failing operation between deferred ones changes nothing',
    library: 'materialized-size',
    errors: 2,
    operations: [
      ...creation(),
      labelIn('$bad', '$nowhere', 'Lost'),
      labelIn('$c', '$box', 'Kept'),
      op({ op: 'fit_marking', marking: '$nowhere' }),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
    ],
  },
  {
    name: 'a second screen and a container operation between trees',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({
        op: 'add_container',
        as: '$other',
        name: 'Other',
        width: 500,
        height: 200,
        background: '#EEEEEE',
      }),
      op({
        op: 'create_marking',
        as: '$otherBox',
        container: '$other',
        annotation: sized('box'),
        rect: { x: 10, y: 10, width: 20, height: 20 },
      }),
      labelIn('$x', '$otherBox', 'Second screen'),
      op({ op: 'update_container', container: '$other', name: 'Other renamed' }),
      labelIn('$y', '$box', 'Back on the first'),
    ],
  },
  {
    name: 'a Material 3 column of buttons and a card',
    library: 'material3',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$column',
        container: '$screen',
        annotation: m3('m3-column', { spacing: 12, padding: 8 }),
        rect: { x: 20, y: 20, width: 100, height: 100 },
      }),
      op({
        op: 'create_marking',
        as: '$button',
        annotationAs: '$buttonText',
        inside: '$column',
        annotation: m3('m3-button', { label: 'Save' }),
      }),
      op({
        op: 'create_marking',
        as: '$card',
        inside: '$column',
        annotation: m3('m3-card', {
          headline: 'Headline',
          body: 'A body that wraps over more than one line',
        }),
      }),
      op({
        op: 'create_marking',
        as: '$button2',
        inside: '$column',
        annotation: m3('m3-button', { label: 'Cancel', variant: 'outlined' }),
      }),
      op({
        op: 'update_annotation',
        annotation: '$buttonText',
        values: { label: 'A much longer label for the first button' },
      }),
      op({ op: 'fit_marking', marking: '$column' }),
    ],
  },
  {
    name: 'a Material 3 row inside a column',
    library: 'material3',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$column',
        container: '$screen',
        annotation: m3('m3-column'),
        rect: { x: 20, y: 20, width: 100, height: 100 },
      }),
      op({
        op: 'create_marking',
        as: '$row',
        inside: '$column',
        annotation: m3('m3-row'),
      }),
      op({
        op: 'create_marking',
        as: '$chip',
        inside: '$row',
        annotation: m3('m3-chip', { label: 'Chip' }),
      }),
      op({
        op: 'create_marking',
        as: '$switch',
        inside: '$row',
        annotation: m3('m3-switch', { label: 'Switch' }),
      }),
      op({ op: 'update_marking', marking: '$row', move: { dx: 5, dy: 5 } }),
    ],
  },
  // Batches with trees (stage #3590, decision 14): `create_tree` is not on the blind list.
  {
    name: 'a tree after blind operations on existing instances',
    library: 'materialized-size',
    operations: [
      ...creation(),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
      op({ op: 'update_marking', marking: '$a', name: 'Renamed' }),
      op({ op: 'move_marking', marking: '$b', index: 0 }),
      op({ op: 'create_layer', as: '$layer', name: 'Notes', color: '#1976D2' }),
      op({ op: 'update_layer', layer: '$layer', name: 'Notes 2' }),
      tree({ container: '$screen', at: { x: 20, y: 120 }, tree: TREE_A }),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: 'Ok' } }),
    ],
  },
  {
    name: 'a tree inside an instance the same batch created',
    library: 'materialized-size',
    operations: [
      SCREEN,
      box('$col'),
      tree({ inside: '$col', tree: TREE_A }),
      op({ op: 'update_annotation', annotation: '$colType', values: { padding: 12 } }),
    ],
  },
  {
    name: 'two trees in one container at different places',
    library: 'materialized-size',
    operations: [
      SCREEN,
      tree({ container: '$screen', at: { x: 20, y: 20 }, tree: TREE_A }),
      tree({ container: '$screen', at: { x: 500, y: 100 }, tree: TREE_B }),
    ],
  },
  {
    name: 'a second tree inside a node of the first',
    library: 'materialized-size',
    operations: [
      SCREEN,
      tree({ container: '$screen', at: { x: 20, y: 20 }, tree: TREE_A }),
      tree({ inside: '$inner', tree: TREE_B }),
      op({
        op: 'update_annotation',
        annotation: '$innerLabelType',
        values: { text: LONG },
      }),
    ],
  },

  // The creations inside a component's slot are blind (stage #3596, decisions 1 to 4): their line and their fit warning
  // come from the batch's laid-out result, so both modes give the same text.
  {
    name: 'three labels in one box created one after another',
    library: 'materialized-size',
    operations: [
      SCREEN,
      box('$box'),
      labelIn('$a', '$box', 'One'),
      labelIn('$b', '$box', LONG),
      labelIn('$c', '$box', 'Three'),
    ],
  },
  {
    name: 'a clipping strip of four tiles warns for the fourth (the third gets what is left)',
    library: 'structure',
    operations: [
      SCREEN,
      op({
        op: 'create_marking',
        as: '$s',
        container: '$screen',
        name: 'Strip',
        annotation: { type: 'structure/strip' },
        rect: { x: 20, y: 230, width: 200, height: 60 },
      }),
      ...['S1', 'S2', 'S3', 'S4'].map((name) =>
        op({
          op: 'create_marking',
          as: `$${name}`,
          container: '$screen',
          inside: '$s',
          name,
          annotation: { type: 'structure/tile' },
        }),
      ),
    ],
    // The space is passed in order (decision 21 of #5491): the third is cut to what is left and fits; the fourth has none.
    didNotFit: [5],
  },
  {
    name: 'a slot child deleted later in the same batch',
    library: 'materialized-size',
    operations: [
      ...creation(),
      labelIn('$c', '$box', 'Short lived'),
      op({ op: 'delete_marking', marking: '$c' }),
    ],
  },
  {
    name: 'a slot child whose text a later update_annotation grows',
    library: 'materialized-size',
    operations: [
      SCREEN,
      box('$box'),
      labelIn('$a', '$box', 'Ok', '$aText'),
      labelIn('$b', '$box', 'Beside it'),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: LONG } }),
    ],
  },
  {
    name: 'a creation inside an anchored materialized target',
    library: 'materialized-size',
    operations: [
      SCREEN,
      box('$box'),
      labelIn('$a', '$box', LONG, '$aText'),
      op({
        op: 'create_marking',
        as: '$tip',
        container: '$screen',
        annotation: sized('box'),
        anchor: { to: '$box' },
      }),
      labelIn('$b', '$tip', 'In the anchored box'),
      op({ op: 'update_annotation', annotation: '$aText', values: { text: 'Ok' } }),
      labelIn('$c', '$tip', 'Another'),
    ],
  },
  {
    name: 'a create_tree after blind creations in the same box',
    library: 'materialized-size',
    operations: [
      SCREEN,
      box('$box'),
      labelIn('$a', '$box', 'One'),
      labelIn('$b', '$box', LONG),
      tree({ inside: '$box', tree: TREE_B }),
      labelIn('$c', '$box', 'After the tree'),
    ],
  },
];

async function both(
  library: LibraryName,
  operations: Operation[],
): Promise<{ deferred: BatchResult; each: BatchResult }> {
  const from = loaded.get(library)!;
  vi.restoreAllMocks();
  sequentialIds();
  const deferred = await runBatch(from, operations, io(false));
  vi.restoreAllMocks();
  sequentialIds();
  const each = await runBatch(from, operations, io(true));
  return { deferred, each };
}

describe('the deferred layout equals the per-operation layout', () => {
  it.each(CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const { deferred, each } = await both(c.library, c.operations);
    expect(each.errors.length, JSON.stringify(each.errors)).toBe(c.errors ?? 0);
    expect(deferred.errors).toEqual(each.errors);
    expect(deferred.steps).toEqual(each.steps);
    expect(deferred.libraryWarnings).toEqual(each.libraryWarnings);
    expect(deferred.created).toEqual(each.created);
    expect(deferred.deprecations).toEqual(each.deprecations);
    if (c.didNotFit !== undefined) {
      const fit = (r: BatchResult) =>
        r.deprecations
          .filter((d) => d.message.includes('did not fit'))
          .map((d) => d.index);
      expect(fit(each)).toEqual(c.didNotFit);
      expect(fit(deferred)).toEqual(c.didNotFit);
    }
    expect(deferred.rolesCleared).toEqual(each.rolesCleared);
    expect(deferred.project).toEqual(each.project);
  });

  it('the corpus lays out something: the trees of the batches are not at their stored size', async () => {
    const { deferred, each } = await both('materialized-size', creation(LONG));
    const before = loaded.get('materialized-size')!.project;
    expect(each.project.markings.length).toBeGreaterThan(before.markings.length);
    // The two labels sit side by side in the box, so the box is wider than its 20 × 20 creation rect.
    const widest = Math.max(...each.project.markings.map((m) => m.rect.width));
    expect(widest).toBeGreaterThan(100);
    expect(deferred.project).toEqual(each.project);
  });
});

// Mentions (stage #4149, MN3): the batch measures `@Name` from the project's people, in both modes, and a hug card whose
// summary mentions Ana is as wide as the one that spells `@Ana`.
describe('the batch layout reads the people', () => {
  let people: LoadedProject;

  beforeAll(async () => {
    const dir = join(base, 'people-project');
    const lib = join(dir, 'specs', PEOPLE_SPEC);
    mkdirSync(join(lib, 'components'), { recursive: true });
    cpSync(join(FIXTURES, 'people-mentions'), lib, { recursive: true });
    const cardFile = join(lib, 'components', 'card.json');
    const card = JSON.parse(readFileSync(cardFile, 'utf8')) as Record<string, unknown>;
    writeFileSync(
      cardFile,
      JSON.stringify({ ...card, sizing: { width: 'hug', height: 'hug' } }),
    );
    writeFileSync(
      join(dir, 'mapping.json'),
      serialize(peopleLibrary({ hug: true }).base),
    );
    const id = '11111111-1111-4111-8111-111111111111';
    mkdirSync(join(dir, 'people'), { recursive: true });
    writeFileSync(
      join(dir, personFilePath(id)),
      serializePerson(
        createPerson({
          id,
          name: 'Ana',
          email: 'ana@example.com',
          at: '2026-12-01T00:00:00.000Z',
        }),
      ),
    );
    people = await loadProject(roots, await findProject(roots, 'people-project'));
  });

  const card = (summary: string): Operation[] => [
    { ...SCREEN, width: 900, height: 600 },
    op({
      op: 'create_marking',
      as: '$card',
      container: '$screen',
      rect: { x: 10, y: 10, width: 240, height: 96 },
      annotation: { type: `${PEOPLE_SPEC}/review-card`, values: { summary } },
    }),
  ];

  async function run(summary: string, each: boolean) {
    vi.restoreAllMocks();
    sequentialIds();
    const result = await runBatch(people, card(summary), io(each));
    expect(result.errors).toEqual([]);
    return result.project.markings.at(-1)!.rect;
  }

  it('lays out the same in both modes and measures the name', async () => {
    const deferred = await run('Ask @[ana@example.com]', false);
    const each = await run('Ask @[ana@example.com]', true);
    const spelled = await run('Ask @Ana', true);
    const email = await run('Ask @[zzzz@example.com]', true);
    expect(deferred).toEqual(each);
    expect(each.width).toBe(spelled.width);
    expect(email.width).toBeGreaterThan(each.width);
  });
});
