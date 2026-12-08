import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addBackgroundContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  serialize,
  setFieldValue,
  type Project,
  type Spec,
} from '../../src/model';
import { NOW } from '../model/fixtures';
import { ok, propose, readProject } from './proposalSupport';
import { connect, type Connection } from './workspace';
import { projectWithLayer } from '../support/projectWithLayer';

// Library update across versions without `migrations` entries (stage #4555, MG1; decisions 15 to
// 19), through the server: `plan_library_update` reports `skippedVersions`, the refusal carries
// them, and `update_specialization` is accepted when the later steps cover every break. The
// package is `tests/fixtures/migration-gap/` (v1 applied; v5 declares only 3 → 4 and 4 → 5).

const FIXTURE = 'tests/fixtures/migration-gap';

interface Plan {
  specId: string;
  from: number | null;
  to: number;
  decision: string;
  refused?: boolean;
  additive?: boolean;
  missingMigrations?: { message: string; path: string }[];
  skippedVersions?: { from: number; to: number }[];
  steps?: { from: number; to: number; step: { op: string } }[];
  stepsTotal?: number;
  hint: string;
}

const ids = {
  layer: 'cccccccc-0000-4000-8000-000000000001',
  image: 'bbbbbbbb-0000-4000-8000-000000000001',
  marking: 'eeeeeeee-0000-4000-8000-000000000001',
  card: 'ffffffff-0000-4000-8000-000000000001',
  badge: 'ffffffff-0000-4000-8000-000000000002',
};

let base: string;
let root: string;
let mcp: Connection;
let n = 0;
const newId = () => `dddddddd-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function load(version: 'v1' | 'v5'): Spec {
  const parsed = parseSpecText(
    readFileSync(join(FIXTURE, version, 'migration-gap.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** A project with the fixture's v1 applied, one `card` (with `legacy`) and one `badge`. */
function projectAtV1(): Project {
  let p = projectWithLayer({
    name: 'Gaps',
    now: NOW,
    firstLayer: { id: ids.layer, name: 'Free', color: '#D32F2F' },
  });
  p = addBackgroundContainer(p, {
    id: ids.image,
    width: 400,
    height: 400,
    background: '#FFFFFF',
  });
  p = applySpecialization(p, load('v1'), {
    newId,
    packageSpecName: 'migration-gap.spec.json',
  });
  p = createMarking(p, {
    id: ids.marking,
    containerId: ids.image,
    rect: { x: 10, y: 10, width: 200, height: 60 },
    name: 'Card',
  });
  const layer = p.layers.find((l) => l.spec?.specId === 'migration-gap')!;
  p = addTypedAnnotation(p, {
    id: ids.card,
    markingId: ids.marking,
    layerId: layer.id,
    type: { specId: 'migration-gap', typeId: 'card' },
  });
  p = setFieldValue(p, ids.card, 'title', 'Home');
  p = setFieldValue(p, ids.card, 'legacy', 'old text');
  return addTypedAnnotation(p, {
    id: ids.badge,
    markingId: ids.marking,
    layerId: layer.id,
    type: { specId: 'migration-gap', typeId: 'badge' },
  });
}

/** `lib/<name>/migration-gap.spec.json` with `edit` applied to the v5 file. */
function writePackage(name: string, edit: (spec: Spec) => void): void {
  const dir = join(root, 'lib', name);
  mkdirSync(dir, { recursive: true });
  const spec = structuredClone(load('v5'));
  edit(spec);
  writeFileSync(join(dir, 'migration-gap.spec.json'), JSON.stringify(spec, null, 2));
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-libgap-'));
  root = join(base, 'root');
  mkdirSync(root, { recursive: true });
  cpSync(join(FIXTURE, 'v5'), join(root, 'lib', 'v5'), { recursive: true });
  // The same v5 with the `rename-field` step removed: `legacy` has no step covering it.
  writePackage('v5-no-rename', (spec) => {
    spec.migrations = spec.migrations!.slice(1);
  });
  // v2 with a 1 → 2 entry that covers both breaks: an update with no gap.
  writePackage('v2-no-gap', (spec) => {
    spec.version = 2;
    spec.migrations = [
      {
        from: 1,
        to: 2,
        steps: [
          { op: 'rename-field', type: 'card', from: 'legacy', to: 'note' },
          { op: 'remove-type', type: 'badge', mode: 'convert' },
        ],
      },
    ];
  });
  const project = join(root, 'projetos', 'gaps');
  mkdirSync(project, { recursive: true });
  cpSync(join(FIXTURE, 'v1'), join(project, 'specs', 'migration-gap'), {
    recursive: true,
  });
  writeFileSync(join(project, 'mapping.json'), serialize(projectAtV1()));
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

const plan = async (path: string) =>
  ok(await mcp.call<Plan>('plan_library_update', { project: 'gaps', path }));

describe('plan_library_update across a gap', () => {
  it('v1 → v5: not refused, with the skipped range and the two steps', async () => {
    const result = await plan('lib/v5');
    expect(result).toMatchObject({
      specId: 'migration-gap',
      from: 1,
      to: 5,
      decision: 'update',
      refused: false,
      skippedVersions: [{ from: 1, to: 3 }],
      stepsTotal: 2,
    });
    expect(result.missingMigrations).toEqual([]);
    expect(result.steps?.map((s) => [s.from, s.to, s.step.op])).toEqual([
      [3, 4, 'rename-field'],
      [4, 5, 'remove-type'],
    ]);
  });

  it('a copy without the rename-field step: refused, with the missing break, the skipped range and the new hint', async () => {
    const result = await plan('lib/v5-no-rename');
    expect(result.refused).toBe(true);
    expect(result.missingMigrations).toHaveLength(1);
    expect(result.missingMigrations?.[0]?.message).toMatch(/legacy/);
    expect(result.skippedVersions).toEqual([{ from: 1, to: 4 }]);
    expect(result.hint).toMatch(/versions without an entry are skipped/);
    expect(result.hint).toMatch(/skippedVersions/);
  });

  it('an update with no gap carries an empty skippedVersions', async () => {
    const result = await plan('lib/v2-no-gap');
    expect(result.refused).toBe(false);
    expect(result.skippedVersions).toEqual([]);
  });
});

describe('update_specialization across a gap', () => {
  it('is accepted in propose_changes and moves legacy to note', async () => {
    const result = await propose(mcp, 'gaps', [
      { op: 'update_specialization', file: 'lib/v5' },
    ]);
    expect(result.proposed).toBe(true);
    expect(result.summary[0]).toMatch(/Update the specialization "migration-gap" to v5/);
    expect(readProject(join(root, 'projetos', 'gaps')).specializations[0]?.version).toBe(
      1,
    );
  });

  it('is refused with spec-missing-migrations, listing the skipped versions and the new hint', async () => {
    const failed = await mcp.call('propose_changes', {
      project: 'gaps',
      title: 'Refused',
      operations: [{ op: 'update_specialization', file: 'lib/v5-no-rename' }],
    });
    const text = JSON.stringify(failed.data);
    expect(text).toMatch(/spec-missing-migrations/);
    expect(text).toMatch(/skippedVersions/);
    expect(text).toMatch(/versions without an entry are skipped/);
  });
});
