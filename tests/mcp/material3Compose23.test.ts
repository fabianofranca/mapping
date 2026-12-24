import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  serialize,
  type Project,
  type Spec,
  type SpecField,
} from '../../src/model';
import { NOW } from '../model/fixtures';
import { annotationOf, setRaw } from '../model/libraryMigrationFixtures';
import { LIB, asVersion22, spec23 } from '../support/material3V22';
import { projectWithLayer } from '../support/projectWithLayer';
import { layerOf } from '../model/specFixtures';
import { PROJECT, serveRoots } from './createTreeSupport';
import { acceptAllAndApply, ok, propose, readProject } from './proposalSupport';
import { PNG_1X1, type Connection } from './workspace';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

// INT of #5319 (decisions 10, 24): what only the whole delivery proves. A v22 project of the Material 3 (Compose)
// library (Compose icon names, role colors, cards) goes through the real update (`plan_library_update` and
// `update_specialization`, which run the 22 -> 23 `map-values` migration); the updated project then gets a card with
// slot content, a transition arrow and an empty alert dialog, drawn and audited with no warning.

const PNG = Buffer.from(PNG_1X1);
const OLD = 'bbbbbbbb-0000-4000-8000-000000000001';
const NEW = 'bbbbbbbb-0000-4000-8000-000000000002';
const T = (id: string) => `material3-compose/${id}`;
const MARK = (n: number) => `eeeeeeee-0000-4000-8000-00000000000${n}`;

let base: string;
let dir: string;
let mcp: Connection;

/** Version 22 had the `items` table of the bottom sheet (children since A6 of #5493), its icon column mapped by 22 -> 23. */
function v22Spec(): Spec {
  const items: SpecField = {
    key: 'items',
    label: 'items',
    type: 'table',
    columns: [
      { key: 'label', label: 'label', type: 'string' },
      { key: 'icon', label: 'icon', type: 'icon' },
    ],
  };
  const layers = spec23.layers.map((l) => ({
    ...l,
    annotationTypes: l.annotationTypes.map((t) =>
      t.id === 'bottom-sheet' ? { ...t, fields: [...t.fields, items] } : t,
    ),
  }));
  return asVersion22({ ...spec23, layers });
}

/** The v22 project: a text field and an icon with Compose names, a text with a role color and a card. */
function v22Project(): Project {
  const v22 = v22Spec();
  let p = projectWithLayer({
    name: 'Screens',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Layer 1',
      color: '#D32F2F',
    },
  });
  p = addContainer(p, { id: OLD, file: 'images/old.png', width: 360, height: 800 });
  p = addContainer(p, { id: NEW, file: 'images/new.png', width: 360, height: 800 });
  p = applySpecialization(p, v22, { packageSpecName: 'material3-compose.spec.json' });
  const rows: [number, string, number, Record<string, unknown>][] = [
    [
      1,
      'text-field',
      0,
      { label: 'Email', leadingIcon: 'Email', trailingIcon: 'ShoppingCart' },
    ],
    [2, 'icon', 100, { imageVector: 'Home' }],
    [3, 'text', 200, { text: 'Hello', color: 'primary' }],
    [4, 'card', 300, { title: 'Praia do Rosa' }],
  ];
  for (const [n, type, y, values] of rows) {
    p = createMarking(p, {
      id: MARK(n),
      containerId: OLD,
      rect: { x: 20, y: 20 + y, width: 300, height: 80 },
    });
    const layer = v22.layers.find((l) => l.annotationTypes.some((t) => t.id === type))!;
    p = addTypedAnnotation(p, {
      id: `ffffffff-0000-4000-8000-00000000000${n}`,
      markingId: MARK(n),
      layerId: layerOf(p, v22.id, layer.id),
      type: { specId: v22.id, typeId: type },
    });
    const id = `ffffffff-0000-4000-8000-00000000000${n}`;
    p = setRaw(p, id, { ...annotationOf(p, id).values, ...values } as never);
  }
  return p;
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-m3-int-'));
  dir = join(base, 'root', PROJECT);
  mkdirSync(join(dir, 'images'), { recursive: true });
  for (const f of ['old.png', 'new.png']) writeFileSync(join(dir, 'images', f), PNG);
  writeFileSync(join(dir, 'mapping.json'), serialize(v22Project()));
  // The project's own package is the v22 one; the v23 one is the folder the update reads.
  cpSync(LIB, join(dir, 'specs', 'material3-compose'), { recursive: true });
  writeFileSync(
    join(dir, 'specs', 'material3-compose', 'material3-compose.spec.json'),
    JSON.stringify(v22Spec()),
  );
  cpSync(LIB, join(base, 'root', 'v23', 'material3-compose'), { recursive: true });
  mcp = await serveRoots([join(base, 'root')]);
}, 60_000);

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

interface Update {
  from: number;
  to: number;
  decision: string;
  refused?: boolean;
  lossesTotal?: number;
  pendingTotal?: number;
  validation: { valid: boolean; errors: unknown[]; warnings: unknown[] };
}

describe('a v22 project of material3-compose updated to v23 and then built on', () => {
  let updated: Project;

  it('plan_library_update finds the 22 -> 23 step with no loss and no pending item', async () => {
    const plan = ok(
      await mcp.call<Update>('plan_library_update', {
        project: PROJECT,
        path: 'v23/material3-compose',
      }),
    );
    expect(plan).toMatchObject({ from: 22, to: 28, decision: 'update', refused: false });
    expect(plan.validation.errors).toEqual([]);
    expect(withoutFieldOnlyInCode(plan.validation.warnings)).toEqual([]);
    expect(plan.lossesTotal ?? 0).toBe(0);
    expect(plan.pendingTotal ?? 0).toBe(0);
  });

  it('update_specialization keeps the icons and the free-color-ready fields, and leaves nothing pending', async () => {
    const proposed = await propose(mcp, PROJECT, [
      { op: 'update_specialization', file: 'v23/material3-compose' },
    ]);
    expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
    updated = acceptAllAndApply(dir, proposed.proposal.id);
    expect(
      updated.specializations.find((s) => s.id === 'material3-compose')?.version,
    ).toBe(28);
    const values = (n: number) =>
      annotationOf(updated, `ffffffff-0000-4000-8000-00000000000${n}`).values ?? {};
    expect(values(1)).toMatchObject({
      leadingIcon: 'email',
      trailingIcon: 'shopping_cart',
    });
    expect(values(2)).toMatchObject({ imageVector: 'home' });
    expect(values(3)).toMatchObject({ color: 'primary' });
    expect(readProject(dir).markings.filter((m) => m.containerId === OLD)).toHaveLength(
      4,
    );
  });

  it('a card with slot content, a transition arrow and an empty alert dialog draw with no warning', async () => {
    const projectInfo = await mcp.call<{ containers: { ref: string }[] }>('get_project', {
      project: PROJECT,
    });
    const newRef = projectInfo.data.containers[1]!.ref;
    const operations = [
      {
        op: 'create_tree',
        container: newRef,
        tree: {
          type: T('card'),
          values: { title: 'Praia do Rosa' },
          children: [
            {
              type: T('row'),
              slot: 'content',
              children: [
                { type: T('chip'), values: { label: 'Beach' } },
                { type: T('chip'), values: { label: 'Sun' } },
              ],
            },
          ],
        },
      },
      {
        op: 'create_marking',
        as: '$empty',
        container: newRef,
        annotation: { type: T('alert-dialog') },
        rect: { x: 20, y: 400, width: 312, height: 188 },
      },
      {
        op: 'create_marking',
        as: '$next',
        container: newRef,
        annotation: { type: T('button'), values: { contentText: 'Next' } },
        rect: { x: 20, y: 700, width: 78, height: 48 },
      },
      { op: 'create_arrow', as: '$flow', from: '$empty', to: '$next' },
      {
        op: 'create_annotation',
        marking: '$flow',
        type: T('transition'),
        values: { kind: 'container-transform' },
      },
    ];
    const planned = ok(
      await mcp.call<{ valid: boolean; errors?: unknown[]; warnings?: unknown[] }>(
        'plan_changes',
        { project: PROJECT, operations },
      ),
    );
    expect(planned.valid, JSON.stringify(planned.errors)).toBe(true);
    expect(planned.warnings ?? []).toEqual([]);

    const rendered = await mcp.client.callTool({
      name: 'render_container',
      arguments: { project: PROJECT, ref: newRef, operations },
    });
    const content = rendered.content as { type: string; text?: string }[];
    expect(rendered.isError, JSON.stringify(content)).not.toBe(true);
    expect(content.some((c) => c.type === 'image')).toBe(true);
    for (const c of content)
      if (c.type === 'text') expect(c.text ?? '').not.toMatch(/"warnings":\s*\[\s*\{/);

    const audit = ok(
      await mcp.call<{ findings: { rule: string; markings?: { name: string }[] }[] }>(
        'audit_container',
        {
          project: PROJECT,
          ref: newRef,
          operations,
        },
      ),
    );
    // The chip's outline-variant border on the card is Material 3's own choice (1.31:1): the only finding. Nothing
    // is said about the slot, the empty alert dialog or the transition arrow.
    expect(
      audit.findings.map(
        (f) => `${f.rule}:${f.markings?.map((m) => m.name.split(' ')[0])}`,
      ),
    ).toEqual(Array(audit.findings.length).fill('color.non-text-contrast:Chip'));
  });
});
