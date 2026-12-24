import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  applyAccepted,
  deserialize,
  layoutAfterOperation,
  loadSpecComponents,
  parseProposalText,
  parseSpecText,
  serialize,
  serializeProposal,
  updateSpecialization,
  type ComponentCatalog,
  type Project,
  type Proposal,
  type Spec,
} from '../../src/model';
import { measurerFor } from '../../mcp/image/textMeasurer';
import { buildPreviewFonts } from '../../mcp/previewFonts';
import { EXAMPLE_DIR, exampleFiles } from '../../scripts/exampleProject.mjs';

// `examples/full-example` is its Material 3 version 26 state (the fixture) after the update the person runs: the new
// version's migration chain and the layout (#5493, decision 25). `UPDATE_EXAMPLES=1 npx vitest run <this file>`
// writes the example again from that run.

const FIXTURE = 'tests/fixtures/full-example-m3-v26';
const M3 = 'material3-compose';
const PROPOSAL = 'proposals/c843deff-15f1-4430-bcfa-ead347cc007f/proposal.json';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

let files: ReadonlyMap<string, Buffer>;
let run: (old: Project) => Project;
let oldProject: Project;
let specs: ReadonlyMap<string, string>;

const text = (path: string): string | undefined => files.get(path)?.toString('utf8');

function proposalOf(path: string): Proposal {
  const parsed = parseProposalText(readFileSync(path, 'utf8'));
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return parsed.proposal;
}

/**
 * `applyAccepted` on the old project. The fixture is read with the new library copies, so their migrations are left
 * out here: the old proposal writes the old names, which a project with the new library refuses (#5789).
 */
function acceptedBeforeUpdate(project: Project, proposal: Proposal): Project {
  const specializations = project.specializations.map((s) =>
    s.spec ? { ...s, spec: { ...s.spec, migrations: [] } } : s,
  );
  const done = accepted({ ...project, specializations }, proposal);
  return { ...done, specializations: project.specializations };
}

function accepted(project: Project, proposal: Proposal): Project {
  const decisions = Object.fromEntries(
    proposal.changes.map((c) => [c.id, { state: 'accepted' as const, at: 'x' }]),
  );
  const result = applyAccepted(project, { ...proposal, decisions }, 'x');
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.project;
}

beforeAll(async () => {
  files = await exampleFiles();
  specs = new Map(
    [...files]
      .filter(([path]) => path.startsWith('specs/'))
      .map(([path, bytes]) => [path, bytes.toString('utf8')]),
  );
  // The library copies are the new ones: the old version (26) is what `mapping.json` says, and the nature of each
  // type, which the update reads from the copy, did not change.
  const parsed = deserialize(
    readFileSync(`${FIXTURE}/mapping.json`, 'utf8'),
    undefined,
    specs,
  );
  if (!parsed.ok) throw new Error(parsed.error.code);
  oldProject = parsed.project;
  const catalog: ComponentCatalog = new Map(
    oldProject.specializations.map((s) => {
      const spec = parseSpecText(text(s.file) ?? '');
      if (!spec.ok) throw new Error(spec.errors.join('; '));
      return [s.id, loadSpecComponents(spec.spec, s.file, spec.spec.version, text)];
    }),
  );
  const m3 = oldProject.specializations.find((s) => s.id === M3)!;
  const fonts = await buildPreviewFonts(oldProject, async (path) => {
    const bytes = files.get(path);
    return bytes ? new Uint8Array(bytes) : null;
  });
  const measure = measurerFor(fonts.book);
  const next = parseSpecText(text(m3.file) ?? '');
  if (!next.ok) throw new Error(next.errors.join('; '));
  const target: Spec = next.spec;
  run = (old) =>
    layoutAfterOperation(
      old,
      updateSpecialization(old, target, {
        packageSpecName: 'material3-compose.spec.json',
      }),
      catalog,
      measure,
    ).project;
});

/** The ids the run makes up (new markings, annotations, layers) replaced by their order of appearance. */
function normalized(json: string, known: string): unknown {
  const made = new Map<string, string>();
  return JSON.parse(
    json.replace(UUID, (id) => {
      if (known.includes(id)) return id;
      if (!made.has(id)) made.set(id, `new-${made.size}`);
      return made.get(id)!;
    }),
  );
}

const fixtureText = () => readFileSync(`${FIXTURE}/mapping.json`, 'utf8');

describe('full-example is the run of the migration chain', () => {
  it('mapping.json equals the update of version 26, laid out', () => {
    const migrated = serialize(run(oldProject));
    const path = `${EXAMPLE_DIR}/mapping.json`;
    if (process.env.UPDATE_EXAMPLES === '1') writeFileSync(path, migrated);
    expect(normalized(readFileSync(path, 'utf8'), fixtureText())).toEqual(
      normalized(migrated, fixtureText()),
    );
  });

  it('the open proposal, all accepted, equals the update of the old one all accepted', () => {
    const stored = deserialize(
      readFileSync(`${EXAMPLE_DIR}/mapping.json`, 'utf8'),
      undefined,
      specs,
    );
    if (!stored.ok) throw new Error(stored.error.code);
    const before = proposalOf(`${FIXTURE}/proposal.json`);
    const path = `${EXAMPLE_DIR}/${PROPOSAL}`;
    if (process.env.UPDATE_EXAMPLES === '1') {
      const done = run(acceptedBeforeUpdate(oldProject, before));
      const current = proposalOf(path);
      const changes = current.changes.map((c) => {
        const to = c.to as Record<string, unknown> | null;
        const marking = done.markings.find((m) => m.id === c.entityId);
        const annotation = done.annotations.find((a) => a.id === c.entityId);
        if (c.kind !== 'create' || to === null) return c;
        if (marking) return { ...c, to: { ...to, rect: marking.rect } };
        return annotation ? { ...c, to: { ...to, values: annotation.values } } : c;
      });
      writeFileSync(path, serializeProposal({ ...current, changes } as Proposal));
    }
    const after = proposalOf(path);
    const created = new Set(
      before.changes.filter((c) => c.kind === 'create').map((c) => c.entityId),
    );
    const migrated = run(acceptedBeforeUpdate(oldProject, before));
    const given = accepted(stored.project, after);
    const pick = (p: Project) => ({
      markings: p.markings
        .filter((m) => created.has(m.id))
        .map((m) => ({ id: m.id, rect: m.rect })),
      values: p.annotations
        .filter((a) => created.has(a.id))
        .map((a) => ({ id: a.id, type: a.type, values: a.values })),
    });
    expect(pick(given)).toEqual(pick(migrated));
  });
});
