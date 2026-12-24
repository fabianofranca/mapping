import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_FORMAT_VERSION,
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_MIRRORS_FORMAT_VERSION,
  addBackgroundContainer,
  applyAccepted,
  buildMergeProposal,
  buildProposal,
  computeChanges,
  createArrow,
  createMarking,
  createMirror,
  decide,
  editedPerspectiveArrow,
  parseProposalText,
  patchProject,
  proposalFormatVersionFor,
  proposalIndex,
  removeContainer,
  replaceContainer,
  reviewTree,
  serializeProposal,
  setContainerClass,
  setContainerDensity,
  setContainerDirection,
  setContainerDrawingMode,
  usesMirrors,
  type Change,
  type Project,
  type Proposal,
} from '../../src/model';
import { emptyProject, expectValid, image, sampleProject } from './fixtures';

// Mirror containers in a proposal (stage #5513 MI4, decision 20): the created mirror carries `mirrorOf`, the
// version is raised only then, the dependencies hold and the followed settings are not proposed per mirror.

const AT = '2026-12-24T10:00:00.000Z';

const base: Project = ['A', 'B'].reduce(
  (p, id) =>
    addBackgroundContainer(p, { id, width: 400, height: 300, background: '#FFFFFF' }),
  emptyProject(),
);
const mirrored = (): Project => expectValid(createMirror(base, 'A', { id: 'R' }));

const build = (from: Project, after: Project): Proposal =>
  buildProposal(from, after, { title: 'Mirrors', createdAt: AT });

const changeOf = (proposal: Proposal, kind: Change['kind'], id: string): Change => {
  const found = proposal.changes.find(
    (c) => c.entity === 'image' && c.kind === kind && c.entityId === id,
  );
  if (!found) throw new Error(`no ${kind} of ${id}`);
  return found;
};

function accept(from: Project, proposal: Proposal, only?: readonly string[]): Project {
  const tree = reviewTree(proposal, from);
  let decisions = proposal.decisions;
  const ids = only ?? proposal.changes.map((c) => c.id);
  for (const id of ids) {
    const decided = decide(
      { ...proposal, decisions },
      tree,
      { level: 'change', id },
      'accepted',
      AT,
    );
    if (!decided.ok) throw new Error(decided.reason);
    decisions = decided.decisions;
  }
  const applied = applyAccepted(from, { ...proposal, decisions }, AT);
  if (!applied.ok) throw new Error(`blocked: ${JSON.stringify(applied.issues)}`);
  return expectValid(applied.project);
}

describe('proposal with a mirror', () => {
  it('the created mirror carries `mirrorOf` in the value', () => {
    const proposal = build(base, mirrored());
    expect(changeOf(proposal, 'create', 'R').to).toMatchObject({ mirrorOf: 'A' });
    expect(usesMirrors(proposal.changes)).toBe(true);
  });

  it('is written at the mirrors version, and only then', () => {
    expect(PROPOSAL_MIRRORS_FORMAT_VERSION).toBe(25);
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(PROPOSAL_MIRRORS_FORMAT_VERSION);
    expect(build(base, mirrored()).formatVersion).toBe(PROPOSAL_MIRRORS_FORMAT_VERSION);
    expect(build(mirrored(), removeContainer(mirrored(), 'A')).formatVersion).toBe(
      PROPOSAL_MIRRORS_FORMAT_VERSION,
    );
    const plain = build(base, removeContainer(base, 'B'));
    expect(plain.formatVersion).toBe(PROPOSAL_FORMAT_VERSION);
    expect(usesMirrors(plain.changes)).toBe(false);
  });

  it('a revision never lowers it', () => {
    expect(proposalFormatVersionFor([], 5, PROPOSAL_MIRRORS_FORMAT_VERSION)).toBe(
      PROPOSAL_MIRRORS_FORMAT_VERSION,
    );
  });

  it('is read back, and an earlier version with a mirror is refused', () => {
    const proposal = build(base, mirrored());
    const read = parseProposalText(serializeProposal(proposal));
    expect(read.ok ? [] : read.errors).toEqual([]);
    const lowered = parseProposalText(
      serializeProposal({
        ...proposal,
        formatVersion: PROPOSAL_MIRRORS_FORMAT_VERSION - 1,
      } as Proposal),
    );
    expect(lowered.ok ? '' : lowered.errors.join('\n')).toContain(
      `formatVersion ${PROPOSAL_MIRRORS_FORMAT_VERSION} or later`,
    );
  });

  it('accepting a created mirror accepts its created original', () => {
    const withOriginal = addBackgroundContainer(base, {
      id: 'C',
      width: 200,
      height: 200,
      background: '#FFFFFF',
    });
    const after = createMirror(withOriginal, 'C', { id: 'R' });
    const proposal = build(base, after);
    const mirror = changeOf(proposal, 'create', 'R');
    const original = changeOf(proposal, 'create', 'C');
    expect(proposalIndex(proposal).requires.get(mirror.id)).toContain(original.id);
    const applied = accept(base, proposal, [mirror.id]);
    expect(image(applied, 'R').mirrorOf).toBe('C');
  });

  it('removing an original requires the removal of its mirrors', () => {
    const from = mirrored();
    const proposal = build(from, removeContainer(from, 'A'));
    const original = changeOf(proposal, 'remove', 'A');
    const mirror = changeOf(proposal, 'remove', 'R');
    expect(proposalIndex(proposal).requires.get(original.id)).toContain(mirror.id);
    const applied = accept(from, proposal, [original.id]);
    expect(applied.containers.map((c) => c.id)).toEqual(['B']);
  });

  it('gives a created mirror the settings the original has when applied', () => {
    const proposal = build(base, mirrored());
    const changed = setContainerDirection(setContainerDensity(base, 'A', 2), 'A', 'rtl');
    const applied = accept(changed, proposal);
    expect(image(applied, 'R')).toMatchObject({ density: 2, direction: 'rtl' });
  });

  it('proposes a followed setting on the original only, and the mirror follows', () => {
    const from = mirrored();
    let after = setContainerDensity(from, 'A', 2);
    after = setContainerDirection(after, 'A', 'rtl');
    after = setContainerDrawingMode(after, 'A', { theme: 'dark' });
    after = setContainerClass(after, 'A', 'device', 'phone');
    const proposal = build(from, after);
    expect(new Set(proposal.changes.map((c) => c.entityId))).toEqual(new Set(['A']));
    const applied = accept(from, proposal);
    expect(image(applied, 'R')).toMatchObject({
      density: 2,
      direction: 'rtl',
      drawingMode: { theme: 'dark' },
      classes: { device: 'phone' },
    });
  });

  it('a merge conflict that creates a mirror is written at the mirrors version', () => {
    const conflicts = build(base, mirrored()).changes;
    const merge = buildMergeProposal(
      { project: base, conflicts, kept: [] },
      { id: 'MERGE1', createdAt: AT },
    );
    expect(merge.formatVersion).toBe(PROPOSAL_MIRRORS_FORMAT_VERSION);
    expect(parseProposalText(serializeProposal(merge)).ok).toBe(true);
  });
});

describe('a proposal that resizes a mirrored original', () => {
  const wide = { file: 'images/wide.jpg', width: 4000, height: 6000 };
  const reshaped = (p: Project) =>
    replaceContainer(p, 'I1', wide, { confirmAspectChange: true });

  /** `R`, a mirror of `I1`, with two markings, an arrow between them and its layout in the perspective `P1`. */
  function routed(): Project {
    let p = createMirror(sampleProject(), 'I1', { id: 'R' });
    for (const [id, x] of [
      ['D1', 100],
      ['D2', 600],
    ] as const) {
      p = createMarking(p, {
        id,
        containerId: 'R',
        rect: { x, y: 100, width: 200, height: 100 },
      });
    }
    p = createArrow(p, { id: 'AR', from: 'D1', to: 'D2' });
    const points = [{ x: 400, y: 500 }];
    p = { ...p, arrows: p.arrows.map((a) => (a.id === 'AR' ? { ...a, points } : a)) };
    const perspective = editedPerspectiveArrow(
      p,
      { id: 'P1', name: 'Mine', items: [] },
      'AR',
      { points },
    );
    return expectValid({ ...p, perspectives: [perspective] });
  }

  it('keeps the placement the proposal gave the mirror, never scaled twice', () => {
    const from = createMirror(sampleProject(), 'I1', { id: 'R' });
    const after = reshaped(from);
    const applied = patchProject(from, computeChanges(from, after));
    expect(applied.problems).toEqual([]);
    expect(image(expectValid(applied.project), 'R')).toEqual(image(after, 'R'));
  });

  it('rescales the routes of a mirror created after it, in every perspective', () => {
    const changes = computeChanges(sampleProject(), reshaped(sampleProject()));
    const applied = patchProject(routed(), changes);
    expect(applied.problems).toEqual([]);
    const expected = reshaped(routed());
    expect(applied.project.arrows).toEqual(expected.arrows);
    expect(applied.project.perspectives).toEqual(expected.perspectives);
  });
});
