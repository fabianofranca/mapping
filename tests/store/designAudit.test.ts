import { signal } from '@preact/signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addContainer,
  changedContainers,
  changedMarkings,
  containerNews,
  createMarking,
  type ComponentCatalog,
  type ComponentDrawings,
  type DesignAudit,
  type DesignFinding,
  type PatchResult,
  type Project,
} from '../../src/model';
import { createDesignAudit } from '../../src/store/designAudit';
import { createProjectStore } from '../../src/store/history';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// On-demand design audits in the store (stage #3637, phase A3, decisions 7, 8 and 10). The audit itself is mocked with a
// deterministic one (a marking named "bad" is a finding), so the tests are about what the store does with it: what it
// asks, when, and what it remembers.

const audits = vi.hoisted(() => ({ calls: [] as { project: unknown; id: string }[] }));

vi.mock('../../src/model', async (importOriginal) => {
  const model = await importOriginal<typeof import('../../src/model')>();
  return {
    ...model,
    auditContainer: (project: Project, containerId: string): DesignAudit => {
      audits.calls.push({ project, id: containerId });
      const bad = project.markings.filter(
        (m) => m.containerId === containerId && m.name === 'bad',
      );
      return {
        findings: bad.map(
          (m) =>
            ({
              check: 'spacing',
              rule: 'layout.spacing-scale',
              severity: 'should',
              markings: [m.id],
            }) as unknown as DesignFinding,
        ),
        skipped: [],
        library: { spec: null },
      } as unknown as DesignAudit;
    },
  };
});

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const M1 = 'dddddddd-0000-4000-8000-000000000004';
const BAD = 'eeeeeeee-0000-4000-8000-000000000005';
const CATALOG: ComponentCatalog = new Map();

function base(): Project {
  let p = projectWithLayer({
    name: 'Audit',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-0000000000aa',
      name: 'L',
      color: '#D32F2F',
    },
  });
  for (const id of [A, B]) {
    p = addContainer(p, {
      id,
      file: `images/${id.slice(0, 2)}.png`,
      width: 100,
      height: 100,
    });
  }
  return createMarking(p, {
    id: M1,
    containerId: A,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    name: 'ok',
  });
}

const withBad = (p: Project): Project =>
  createMarking(p, {
    id: BAD,
    containerId: A,
    rect: { x: 20, y: 20, width: 10, height: 10 },
    name: 'bad',
  });

/** The sources of the store over plain signals, and a `drawingsOf` that gives each project its own drawings. */
function setup(project: Project = base()) {
  const committed = signal<Project | null>(project);
  const preview = signal<PatchResult | null>(null);
  const proposalId = signal<string | null>(null);
  const shown = signal<Project | null>(project);
  const drawings = new WeakMap<Project, ComponentDrawings>();
  const drawingsOf = vi.fn((p: Project | null): ComponentDrawings => {
    const key = p ?? ({} as Project);
    let d = drawings.get(key);
    if (!d) drawings.set(key, (d = new Map() as unknown as ComponentDrawings));
    return d;
  });
  const design = createDesignAudit({
    committed,
    proposalId,
    preview,
    shown,
    catalog: signal(CATALOG),
    drawingsOf,
  });
  return { committed, preview, proposalId, shown, design };
}

const asPreview = (project: Project): PatchResult => ({ project, problems: [] });

beforeEach(() => {
  audits.calls.length = 0;
});

describe('proposalDesign', () => {
  it('is empty with no proposal open and runs no audit', () => {
    const { design, preview } = setup();
    preview.value = asPreview(withBad(base()));
    expect(design.proposalDesign().entries).toEqual([]);
    expect(audits.calls).toHaveLength(0);
  });

  it('gives, per changed container, the news of the as-it-would-be project', () => {
    const { design, committed, preview, proposalId } = setup();
    const after = withBad(committed.value!);
    preview.value = asPreview(after);
    proposalId.value = 'P1';
    const { entries } = design.proposalDesign();
    expect(entries.map((e) => e.containerId)).toEqual([A]);
    // Equal to `containerNews` over the current and the "as it would be" project.
    const expected = containerNews(
      committed.value!,
      A,
      {
        findings: entries[0]!.fresh,
        skipped: [],
        library: { spec: null },
      } as DesignAudit,
      () => ({ findings: [], skipped: [], library: { spec: null } }) as DesignAudit,
    );
    expect(entries[0]!.fresh).toEqual(expected.fresh);
    expect(entries[0]!.fresh.map((f) => f.markings)).toEqual([[BAD]]);
    expect([
      ...changedContainers(
        committed.value!,
        after,
        changedMarkings(committed.value!, after),
      ),
    ]).toEqual([A]);
  });

  it('rejecting the change that brought a finding removes it', () => {
    const { design, committed, preview, proposalId } = setup();
    proposalId.value = 'P1';
    preview.value = asPreview(withBad(committed.value!));
    expect(design.proposalDesign().entries).toHaveLength(1);
    // The change is rejected: the preview is the current project again.
    preview.value = asPreview(committed.value!);
    expect(design.proposalDesign().entries).toEqual([]);
  });

  it('a finding the container already had counts as existing, not as news', () => {
    const start = withBad(base());
    const { design, preview, proposalId } = setup(start);
    proposalId.value = 'P1';
    preview.value = asPreview(
      createMarking(start, {
        id: 'ffffffff-0000-4000-8000-000000000006',
        containerId: A,
        rect: { x: 50, y: 50, width: 10, height: 10 },
        name: 'ok too',
      }),
    );
    expect(design.proposalDesign().entries).toEqual([]);
  });

  it('a second read gives the same object without auditing again', () => {
    const { design, committed, preview, proposalId } = setup();
    proposalId.value = 'P1';
    preview.value = asPreview(withBad(committed.value!));
    const first = design.proposalDesign();
    const calls = audits.calls.length;
    expect(calls).toBeGreaterThan(0);
    expect(design.proposalDesign()).toBe(first);
    expect(audits.calls).toHaveLength(calls);
  });

  it('a new preview audits again, but the unchanged side comes from the memo', () => {
    const { design, committed, preview, proposalId } = setup();
    proposalId.value = 'P1';
    preview.value = asPreview(withBad(committed.value!));
    design.proposalDesign();
    audits.calls.length = 0;
    preview.value = asPreview(withBad(committed.value!));
    design.proposalDesign();
    // The "after" project is new; the committed one is not audited again.
    expect(audits.calls.every((c) => c.project !== committed.value)).toBe(true);
  });
});

describe('containerDesign', () => {
  it('audits only when asked, memoized by the project and the container', () => {
    const { design, shown } = setup(withBad(base()));
    expect(audits.calls).toHaveLength(0);
    const first = design.containerDesign(A);
    expect(first?.findings).toHaveLength(1);
    expect(audits.calls).toHaveLength(1);
    expect(design.containerDesign(A)).toBe(first);
    expect(audits.calls).toHaveLength(1);
    design.containerDesign(B);
    expect(audits.calls).toHaveLength(2);
    expect(shown.value).not.toBeNull();
  });

  it('follows a project edit', () => {
    const { design, shown } = setup();
    expect(design.containerDesign(A)?.findings).toHaveLength(0);
    shown.value = withBad(shown.value!);
    expect(design.containerDesign(A)?.findings).toHaveLength(1);
  });

  it('is null with no project', () => {
    const { design, shown } = setup();
    shown.value = null;
    expect(design.containerDesign(A)).toBeNull();
  });

  it('an edit while nothing is asked runs no audit, and the next ask follows the edit', () => {
    const store = createProjectStore();
    store.load(base());
    const design = createDesignAudit({
      committed: store.committed,
      proposalId: signal<string | null>(null),
      preview: signal<PatchResult | null>(null),
      shown: store.committed,
      catalog: signal(CATALOG),
      drawingsOf: () => new Map() as unknown as ComponentDrawings,
    });
    store.apply((p) => withBad(p));
    expect(audits.calls).toHaveLength(0);
    expect(design.containerDesign(A)?.findings).toHaveLength(1);
    expect(audits.calls).toHaveLength(1);
  });
});
