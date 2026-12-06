import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  serialize,
  setProjectDrawingMode,
  type ComponentDrawings,
  type DrawingModeSelection,
  type Project,
} from '../../src/model';
import { auditContainer, type DesignAudit } from '../../src/model/design/audit';
import { runBatch, type BatchIo } from '../../mcp/batch';
import { projectDrawings } from '../../mcp/drawings';
import { readSpecInput } from '../../mcp/library';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { readOperations, type ScreenLibrary } from '../support/screenLibraries';

// The design audit on the fixture screens (stage #3587, decision 27): a batch of
// `tests/fixtures/screen-libraries/screens/` runs through the MCP's own batch (`runBatch`, the code `plan_changes`
// and `propose_changes` run) on an empty project, with `apply_specialization` first as whoever starts from an empty
// project writes it, and the audit reads the project the batch ends with: its containers, its component drawings
// (`projectDrawings`, the cache the MCP reads use) and its catalog. Nothing is written to a project; the workspace is a
// temporary folder that is removed when the call ends.

const LAYER = 'cccccccc-0000-4000-8000-000000000001';

/** One container the batch created, with the audit of it. */
export interface FixtureAudit {
  readonly containerId: string;
  readonly name: string;
  readonly audit: DesignAudit;
}

export interface FixtureRun {
  /** The project the batch ends with. */
  readonly project: Project;
  readonly drawings: ComponentDrawings;
  /** The audit of each container the batch created, in the batch's order. */
  readonly containers: readonly FixtureAudit[];
}

/** The batch with `apply_specialization` first, as whoever starts from an empty project writes it. */
const batchOf = (lib: ScreenLibrary, operations: readonly unknown[]): Operation[] =>
  [
    { op: 'apply_specialization', file: `specializations/${lib.id}` },
    ...operations,
  ] as unknown as Operation[];

async function emptyProjectIn(base: string, roots: Roots): Promise<LoadedProject> {
  const dir = join(base, 'screens');
  mkdirSync(dir, { recursive: true });
  const project = projectWithLayer({
    name: 'Screens',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  return loadProject(roots, await findProject(roots, 'screens'));
}

/**
 * Runs the fixture batch `file` of the library on an empty project and audits every container it created.
 * `checks` narrows the run like `DesignAuditContext.checks`; `mode` is the project's drawing mode the audit reads
 * (`{ theme: 'dark' }`), applied after the batch; `extraModes` are further modes whose drawings the contrast check
 * reads too (decision 19: the drawings of a second mode, as `audit_container` reads them). A batch that has an error
 * fails the call.
 */
export async function runFixture(
  lib: ScreenLibrary,
  file: string,
  checks?: readonly string[],
  mode?: DrawingModeSelection,
  extraModes: readonly DrawingModeSelection[] = [],
): Promise<FixtureRun> {
  return runOperations(lib, readOperations(file), checks, mode, extraModes);
}

/** `runFixture` over the operations themselves (what a fixture file holds), for a batch a test builds. */
export async function runOperations(
  lib: ScreenLibrary,
  operations: readonly unknown[],
  checks?: readonly string[],
  mode?: DrawingModeSelection,
  extraModes: readonly DrawingModeSelection[] = [],
): Promise<FixtureRun> {
  const base = mkdtempSync(join(tmpdir(), 'mapping-design-audit-'));
  try {
    cpSync(resolve(lib.dir), join(base, 'specializations', lib.id), { recursive: true });
    const roots = new Roots([base]);
    const loaded = await emptyProjectIn(base, roots);
    const io: BatchIo = {
      readSource: () => Promise.reject(new Error('no files')),
      readSpecInput: (path) => readSpecInput(roots, path),
      takenImageFiles: new Set<string>(),
      now: () => new Date(NOW),
    };
    const result = await runBatch(loaded, batchOf(lib, operations), io);
    if (result.errors.length > 0) throw new Error(JSON.stringify(result.errors));
    const project =
      mode === undefined ? result.project : setProjectDrawingMode(result.project, mode);
    const after: LoadedProject = {
      ...loaded,
      project,
      catalog: result.catalog,
      ...(result.fonts === undefined ? {} : { fonts: result.fonts }),
    };
    const drawings = projectDrawings(after);
    const modes = extraModes.map((extra) => ({
      mode: extra,
      drawings: projectDrawings({
        ...after,
        project: setProjectDrawingMode(project, extra),
      }),
    }));
    const created = result.created.filter((c) => c.kind === 'i');
    const containers = created.map(({ id }) => ({
      containerId: id,
      name: project.containers.find((c) => c.id === id)?.name ?? '',
      audit: auditContainer(project, id, {
        drawings,
        catalog: result.catalog,
        ...(modes.length === 0 ? {} : { modes }),
        ...(checks === undefined ? {} : { checks }),
      }),
    }));
    return { project, drawings, containers };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

/** The audit of each container the fixture batch created (see `runFixture`). */
export async function auditFixture(
  lib: ScreenLibrary,
  file: string,
): Promise<{ containerId: string; audit: DesignAudit }[]> {
  const { containers } = await runFixture(lib, file);
  return containers.map(({ containerId, audit }) => ({ containerId, audit }));
}
