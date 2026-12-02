import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addLayer,
  computeChanges,
  deserialize,
  mergeProjects,
  patchProject,
  removeAnnotation,
  removeMarking,
  renameAnnotation,
  renameLayer,
  renameMarking,
  reorderMarking,
  serialize,
  setMarkingRect,
  siblingPosition,
  validateProject,
  type Change,
  type MergeResult,
  type Project,
} from '../../src/model';
import { currentValue, jsonEqual, toJson } from '../../src/model/proposalValues';
import { emptyProject, moveLayerForTest } from './fixtures';
import {
  CONTAINER,
  create,
  gridRect,
  int,
  pick,
  rng,
  same,
  tryOp,
  unexpressible,
  type Rand,
} from './proposalFuzzSupport';

// Guarantees of the three-way merge over random edits (stage #3220, decision 8). Both sides start
// from the same base and apply their own batch of the model's operations; then:
// - the result is always valid, and goes through `serialize` → `deserialize` unchanged;
// - theirs = base: the result is ours (only `revision` and `updatedAt` change);
// - ours = base: the result has theirs' values, with no conflict and no kept item;
// - accepting every change of the proposal over the result gives theirs' value at each conflicting point.
// Fixed seed: the same result on every run.

const CASES = 1500;
const SEED = 3220;

function baseProject(r: Rand): Project {
  let p: Project = { ...emptyProject(), containers: [CONTAINER] };
  p = addLayer(p, { id: 'L2', name: 'Two', color: '#1E88E5' });
  p = addLayer(p, { id: 'L3', name: 'Three', color: '#43A047' });
  const size = 3 + int(r, 4);
  for (let i = 0; i < size; i++) p = create(p, r, `B${i}`);
  for (const m of p.markings) {
    if (r() < 0.5) {
      p = addAnnotation(p, {
        id: `BA-${m.id}`,
        markingId: m.id,
        layerId: pick(r, ['L1', 'L2', 'L3']),
        name: `note ${m.id}`,
      });
    }
  }
  return p;
}

/** One random operation of a side; `tag` keeps the ids of the two sides apart (except the shared one). */
function randomOp(p: Project, r: Rand, tag: string, next: () => string): Project {
  const kind = int(r, 9);
  if (kind === 0) return create(p, r, next());
  if (kind === 1 && r() < 0.5) return create(p, r, 'S0');
  if (p.markings.length === 0) return create(p, r, next());
  const m = pick(r, p.markings);
  const word = `${tag}${int(r, 3)}`;
  switch (kind) {
    case 1:
      return tryOp(p, () =>
        addAnnotation(p, { id: next(), markingId: m.id, layerId: 'L2', name: word }),
      );
    case 2:
      return tryOp(p, () => renameMarking(p, m.id, word));
    case 3:
      return tryOp(p, () => setMarkingRect(p, m.id, gridRect(r, m.containerId !== null)));
    case 4:
      return tryOp(p, () => removeMarking(p, m.id));
    case 5:
      return tryOp(p, () =>
        reorderMarking(p, m.id, int(r, siblingPosition(p, m.id).count)),
      );
    case 6:
      return tryOp(p, () => renameLayer(p, pick(r, ['L1', 'L2', 'L3']), word));
    case 7:
      return tryOp(p, () => moveLayerForTest(p, pick(r, ['L1', 'L2', 'L3']), int(r, 3)));
    default: {
      const a = p.annotations.find((x) => x.markingId === m.id);
      if (!a) return p;
      return tryOp(p, () =>
        r() < 0.5 ? removeAnnotation(p, a.id) : renameAnnotation(p, a.id, word),
      );
    }
  }
}

function edit(base: Project, r: Rand, tag: string, ops: number): Project {
  let n = 0;
  const next = () => `${tag}${n++}`;
  let p = base;
  for (let i = 0; i < ops; i++) p = randomOp(p, r, tag, next);
  return p;
}

const stampless = (p: Project): Project => ({
  ...p,
  revision: 0,
  project: { ...p.project, updatedAt: '' },
});

interface Case {
  readonly index: number;
  readonly base: Project;
  readonly ours: Project;
  readonly theirs: Project;
}

function cases(): Case[] {
  const r = rng(SEED);
  const out: Case[] = [];
  for (let index = 0; index < CASES; index++) {
    const base = baseProject(r);
    out.push({
      index,
      base,
      ours: edit(base, r, 'O', 1 + int(r, 5)),
      theirs: edit(base, r, 'T', 1 + int(r, 5)),
    });
  }
  return out;
}

function merged(c: Case): MergeResult {
  const result = mergeProjects(c.base, c.ours, c.theirs);
  if ('refused' in result) throw new Error('refused');
  return result;
}

/** The value a change proposes is in the project (position changes depend on the others: left out). */
function holds(p: Project, c: Change): boolean {
  if (c.entity === 'marking' && c.field === 'position') return true;
  if (c.field === 'position') return true;
  const current = currentValue(p, c);
  if (c.kind === 'remove') return current === undefined;
  return current !== undefined;
}

describe('mergeProjects over random edits (fuzz, #3220)', () => {
  it(`${CASES} cases: valid result, round trip, fallback and kept stay rare`, () => {
    const invalid: number[] = [];
    const roundTrip: number[] = [];
    const stuck: number[] = [];
    let fallbacks = 0;
    let withConflicts = 0;
    for (const c of cases()) {
      if (validateProject(c.ours).length > 0 || validateProject(c.theirs).length > 0) {
        throw new Error(`case ${c.index}: a side is invalid`);
      }
      const r = merged(c);
      if (validateProject(r.project).length > 0) invalid.push(c.index);
      const read = deserialize(serialize(r.project));
      if (!read.ok || !jsonEqual(toJson(read.project), toJson(r.project))) {
        roundTrip.push(c.index);
      }
      if (r.fallback) fallbacks++;
      if (r.conflicts.length > 0) withConflicts++;
      // Accepting everything applies without a problem and the entities the proposal creates exist.
      const applied = patchProject(r.project, r.conflicts);
      if (applied.problems.length > 0) stuck.push(c.index);
      else if (!r.conflicts.every((x) => holds(applied.project, x))) stuck.push(c.index);
    }
    expect({ invalid, roundTrip, stuck }).toEqual({
      invalid: [],
      roundTrip: [],
      stuck: [],
    });
    // The generator reaches conflicts, and the fallback is the exception.
    expect(withConflicts).toBeGreaterThan(CASES / 10);
    expect(fallbacks).toBeLessThan(CASES / 20);
  });

  it('theirs = base: the result is ours, only revision and updatedAt change', () => {
    const different: number[] = [];
    for (const c of cases()) {
      const r = merged({ ...c, theirs: c.base });
      const exact =
        r.conflicts.length === 0 &&
        r.kept.length === 0 &&
        !r.fallback &&
        jsonEqual(toJson(stampless(r.project)), toJson(stampless(c.ours)));
      if (!exact) different.push(c.index);
    }
    expect(different).toEqual([]);
  });

  it('ours = base: the result has theirs values, with no conflict and nothing kept', () => {
    const different: number[] = [];
    for (const c of cases()) {
      const r = merged({ ...c, ours: c.base });
      const applied = patchProject(c.base, computeChanges(c.base, c.theirs)).project;
      const exact =
        r.conflicts.length === 0 &&
        r.kept.length === 0 &&
        !r.fallback &&
        jsonEqual(toJson(stampless(r.project)), toJson(stampless(applied))) &&
        // The model's own guarantee (fidelity fuzz): applying theirs' changes gives theirs, but for the known exception.
        (same(applied, c.theirs) || unexpressible({ base: c.base, after: c.theirs }));
      if (!exact) different.push(c.index);
    }
    expect(different).toEqual([]);
  });

  it('accepting the whole proposal gives theirs value at every conflicting update', () => {
    const wrong: number[] = [];
    for (const c of cases()) {
      const r = merged(c);
      if (r.fallback) continue;
      const applied = patchProject(r.project, r.conflicts).project;
      const updates = r.conflicts.filter(
        (x) => x.kind === 'update' && x.field !== 'position',
      );
      const ok = updates.every((x) => {
        const mine = currentValue(applied, x);
        const theirsValue = currentValue(c.theirs, x);
        return jsonEqual(mine, theirsValue) || mine === undefined;
      });
      if (!ok) wrong.push(c.index);
    }
    expect(wrong).toEqual([]);
  });
});
