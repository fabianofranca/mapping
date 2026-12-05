import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  deserialize,
  moveMarking,
  removeMarking,
  renameMarking,
  serialize,
  type Project,
} from '../../src/model';
import { canonicalFile, serializeSpec, specFiles } from '../../src/model/serialization';
import { parseSpecText, type Spec } from '../../src/model/spec';
import { collectGarbage, expectBelow } from '../support/perfReport';
import { emptyProject, sampleProject } from './fixtures';
import { scenarioProject } from './scenarioProject';

/** What `serialize` must write: the canonical object stringified whole, with no per-item cache. */
function plain(p: Project): string {
  return `${JSON.stringify(canonicalFile(p), null, 2)}\n`;
}

function loaded(text: string): Project {
  const result = deserialize(text);
  if (!result.ok) throw new Error(`invalid fixture: ${JSON.stringify(result.error)}`);
  return result.project;
}

/** The same project with every item a new object: nothing of it is in the per-item cache. */
function coldCopy(p: Project): Project {
  return {
    ...p,
    containers: p.containers.map((c) => ({ ...c })),
    markings: p.markings.map((m) => ({ ...m })),
    arrows: p.arrows.map((a) => ({ ...a })),
    annotations: p.annotations.map((a) => ({ ...a })),
  };
}

function withPerspectives(base: Project): Project {
  const entry = {
    arrow: 'R1',
    fromSide: 'top',
    toSide: null,
    points: [{ x: 1.5, y: 2 }],
    style: 'straight',
  } as const;
  return {
    ...base,
    arrows: [
      {
        id: 'R1',
        from: 'M1',
        to: 'M4',
        fromSide: null,
        toSide: null,
        points: [{ x: 10, y: 20 }],
        style: 'curve' as const,
        name: 'Link',
        locked: false,
      },
    ],
    perspectives: [
      { id: 'PS', name: 'View', items: [{ root: 'I1', x: 0, y: 0 }] },
      { id: 'PT', name: 'Other', items: [{ root: 'I1', x: 0, y: 0 }], arrows: [entry] },
      { id: 'PU', name: 'Empty list', items: [{ root: 'I1', x: 0, y: 0 }], arrows: [] },
    ],
  };
}

describe('serialize writes the same text as the plain stringify of canonicalFile', () => {
  it('on the sample project', () => {
    const p = sampleProject();
    expect(serialize(p)).toBe(plain(p));
  });

  it('on a scenario project with components and arrows', () => {
    const p = scenarioProject({ size: 200, arrows: 40, components: true });
    expect(p.arrows.length).toBeGreaterThan(0);
    expect(serialize(p)).toBe(plain(p));
  });

  it('on a project with perspectives that have arrow layouts', () => {
    const p = withPerspectives(sampleProject());
    expect(serialize(p)).toBe(plain(p));
  });

  it('on a project with every large array empty', () => {
    const p = emptyProject();
    const text = serialize(p);
    expect(text).toBe(plain(p));
    expect(text).toContain('"markings": []');
    expect(text).toContain('"annotations": []');
  });

  it('on the round trip of the text of a fixture', () => {
    const fixture = readFileSync(
      join(process.cwd(), 'tests/fixtures/mapping-v1.json'),
      'utf8',
    );
    const p = loaded(fixture);
    const text = serialize(p);
    expect(text).toBe(plain(p));
    expect(serialize(loaded(text))).toBe(text);
  });

  it('on the round trip of a written scenario', () => {
    const text = serialize(scenarioProject({ size: 200, arrows: 40 }));
    const p = loaded(text);
    expect(serialize(p)).toBe(text);
    expect(serialize(coldCopy(p))).toBe(text);
  });

  it('whatever the strings hold, a slot-looking text included', () => {
    const base = sampleProject();
    const slot = '\n  "markings": "\u0001mapping-array:markings"';
    const p: Project = {
      ...base,
      markings: base.markings.map((m, i) => (i === 0 ? { ...m, name: slot } : m)),
    };
    expect(serialize(p)).toBe(plain(p));
  });
});

describe('serialize after a chain of operations', () => {
  it('matches the plain stringify at every version, and a cold copy of it', () => {
    const v0 = sampleProject();
    const v1 = renameMarking(v0, 'M1', 'Renamed');
    const v2 = moveMarking(v1, 'M4', 10, 10);
    const v3 = addAnnotation(v2, {
      id: 'A9',
      markingId: 'M2',
      layerId: v2.layers[0]?.id ?? 'L1',
      name: 'Note',
    });
    const v4 = removeMarking(v3, 'M3');
    const chain = [v0, v1, v2, v3, v4, v1, v0, v4, v2];
    for (const version of chain) {
      const text = serialize(version);
      expect(text).toBe(plain(version));
      expect(serialize(coldCopy(version))).toBe(text);
    }
    expect(serialize(v1)).not.toBe(serialize(v0));
    expect(serialize(v4)).not.toBe(serialize(v3));
  });
});

describe('serialize across the blocks of a large array', () => {
  it('matches the plain stringify when an edit, a removal in the middle and an older snapshot cross block boundaries', () => {
    const v0 = scenarioProject({ size: 1000, arrows: 300, backgrounds: true });
    expect(v0.markings.length).toBeGreaterThan(512);
    const idAt = (p: Project, index: number): string => p.markings[index]?.id ?? '';
    const v1 = renameMarking(v0, idAt(v0, 300), 'Renamed in the second block');
    const v2 = moveMarking(v1, idAt(v1, 700), 5, 5);
    // A removal early in the array shifts every later item: no block can be reused as it was.
    const v3 = removeMarking(v2, idAt(v2, 10));
    const v4 = renameMarking(v3, idAt(v3, v3.markings.length - 1), 'Last');
    const chain = [v0, v1, v2, v3, v4, v2, v0, v4, v3];
    for (const version of chain) {
      const text = serialize(version);
      expect(text).toBe(plain(version));
      expect(serialize(coldCopy(version))).toBe(text);
    }
  });
});

describe('serializeSpec caches by spec object', () => {
  function sample(): Spec {
    const fixture = readFileSync(
      join(process.cwd(), 'tests/fixtures/material3/material3.spec.json'),
      'utf8',
    );
    const parsed = parseSpecText(fixture);
    if (!parsed.ok) throw new Error('invalid material3.spec.json');
    return parsed.spec;
  }

  it('writes the same text for the same object and for an equal copy', () => {
    const spec = sample();
    const first = serializeSpec(spec);
    expect(serializeSpec(spec)).toBe(first);
    expect(serializeSpec(sample())).toBe(first);
  });

  it('is what specFiles writes for an unchanged library', () => {
    const spec = sample();
    const p: Project = {
      ...sampleProject(),
      specializations: [{ id: 'material3', version: 1, file: 'specs/m3.json', spec }],
    };
    expect(specFiles(p).get('specs/m3.json')).toBe(serializeSpec(spec));
    expect(specFiles({ ...p }).get('specs/m3.json')).toBe(serializeSpec(spec));
  });
});

// Budget (stage #4083, LP1): after a small edit the save writes only the text of what changed. A time
// measurement on a shared runner, so a retry separates noise from regression (as `performance.test.ts`).
const budgetIt = it.skipIf(process.env.PERF_BUDGETS === 'off');

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function timeOf(run: () => void): number {
  collectGarbage();
  const start = performance.now();
  run();
  return performance.now() - start;
}

describe('re-serialization of a large project', () => {
  budgetIt(
    'after renaming one marking costs under 25% of a cold serialization',
    { retry: 1, timeout: 120_000 },
    () => {
      const base = scenarioProject({ size: 10000, backgrounds: true });
      const ids = base.markings.map((m) => m.id);
      // Warm-up: the cache holds every item of `base`, and the JIT has seen both paths.
      serialize(base);
      for (let i = 0; i < 5; i++) serialize(renameMarking(base, ids[i] ?? '', `w${i}`));
      for (let i = 0; i < 2; i++) serialize(coldCopy(base));

      const cold = Array.from({ length: 7 }, () => {
        const fresh = coldCopy(base);
        return timeOf(() => serialize(fresh));
      });
      // Each run edits another marking: the edited one is the only item not in the cache.
      const warm = Array.from({ length: 15 }, (_, i) => {
        const edited = renameMarking(base, ids[100 + i * 7] ?? '', `renamed ${i}`);
        return timeOf(() => serialize(edited));
      });
      expectBelow(
        median(warm),
        median(cold) * 0.25,
        'warm re-serialization vs 25% of cold',
      );
    },
  );
});
