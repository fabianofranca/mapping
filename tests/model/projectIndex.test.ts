import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addBackgroundContainer,
  createArrow,
  getBacklinks,
  idInUse,
  linkVariant,
  projectIndex,
  projectIssues,
  typeKey,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { withArrow } from './arrowFixtures';
import { mk, multiProjectAnnotated, rect } from './multiSelectionFixtures';
import { cadastroProject } from './specFixtures';

describe('projectIndex', () => {
  const p = cadastroProject();

  it('returns the same index for the same project version', () => {
    expect(projectIndex(p)).toBe(projectIndex(p));
    const next = addAnnotation(p, {
      id: 'new',
      markingId: 'MT',
      layerId: 'LM',
      name: null,
      entries: [],
    });
    expect(projectIndex(next)).not.toBe(projectIndex(p));
    expect(projectIndex(next).annotations.get('new')?.id).toBe('new');
    expect(projectIndex(p).annotations.has('new')).toBe(false);
  });

  it('indexes by id, by marking, by owner and the tuples', () => {
    const index = projectIndex(p);
    expect(index.markings.get('MN')?.name).toBe('Nome');
    expect(index.layers.get('LM')?.name).toBe('Model');
    expect(index.containers.get('I1')?.file).toBe('images/cadastro.png');
    expect(index.entries.get('AU')?.get('EN')?.key).toBe('name');
    expect(index.annotationsByMarking.get('MC')?.map((a) => a.id)).toEqual([
      'AB',
      'AOC',
      'AOH',
    ]);
    expect(index.annotationsByOwner.get('AB')?.map((a) => a.id)).toEqual(['AOC', 'AOH']);
    expect(index.children.get(null)?.map((m) => m.id)).toEqual(['MT', 'MF']);
    expect(index.children.get('MF')?.map((m) => m.id)).toEqual(['MN', 'MI', 'ME', 'MC']);
    expect(index.types.get(typeKey('sdui', 'button'))?.type.name).toBe('Button');
    expect(index.specLayers.get(typeKey('sdui', 'componentes'))?.id).toBe('componentes');
  });

  it('indexes the arrows by id and under the source and target, in array order', () => {
    let q = createArrow(p, { id: 'R1', from: 'MT', to: 'MN' });
    q = createArrow(q, { id: 'R2', from: 'MN', to: 'MT' });
    q = createArrow(q, { id: 'R3', from: 'MN', to: 'MF' });
    const index = projectIndex(q);
    expect(index.arrows.get('R2')?.to).toBe('MT');
    expect(index.arrows.size).toBe(3);
    expect(index.arrowsByMarking.get('MN')?.map((a) => a.id)).toEqual(['R1', 'R2', 'R3']);
    expect(index.arrowsByMarking.get('MT')?.map((a) => a.id)).toEqual(['R1', 'R2']);
    expect(index.arrowsByMarking.get('MF')?.map((a) => a.id)).toEqual(['R3']);
    expect(index.arrowsByMarking.has('MC')).toBe(false);
    // With no arrows, the maps exist and are empty.
    expect(projectIndex(p).arrows.size).toBe(0);
    expect(projectIndex(p).arrowsByMarking.size).toBe(0);
    // An arrow from a marking to itself (invalid project) appears only once.
    const self: Project = { ...q, arrows: [{ ...q.arrows[0]!, to: 'MT' }] };
    expect(projectIndex(self).arrowsByMarking.get('MT')?.length).toBe(1);
  });

  it('with repeated ids, the first one counts (like find)', () => {
    const [first, second] = p.markings;
    if (!first || !second) throw new Error('fixture');
    const dup: Project = { ...p, markings: [first, { ...second, id: first.id }] };
    expect(projectIndex(dup).markings.get(first.id)).toBe(first);
  });

  it('pending items and backlinks are memoized by version', () => {
    expect(projectIssues(p)).toBe(projectIssues(p));
    expect(getBacklinks(p, 'AU').map((b) => b.source.id)).toEqual(['AIN', 'AII']);
    expect(getBacklinks(p, 'AU')).not.toBe(getBacklinks(p, 'AU'));
  });
});

describe('projectIndex: roots by position', () => {
  /** `multiProjectAnnotated` plus arrow `r1` (annotated), one more annotation on a canvas marking and one with a missing target. */
  function mixed(): Project {
    let p = withArrow(multiProjectAnnotated(), 'r1', 'a1', 'a3');
    p = addAnnotation(p, { id: 'ra1', markingId: 'r1', layerId: 'L1' });
    p = addAnnotation(p, { id: 'n5', markingId: 'H', layerId: 'L1' });
    // An annotation whose target does not exist (invalid project).
    return {
      ...p,
      annotations: [
        ...p.annotations,
        { ...p.annotations[0]!, id: 'lost', markingId: 'nowhere' },
      ],
    };
  }

  it('containerRoots, markingRoots and annotationRoots keep the array length and the order', () => {
    const p = mixed();
    const index = projectIndex(p);
    expect(index.containerRoots).toHaveLength(p.containers.length);
    expect(index.markingRoots).toHaveLength(p.markings.length);
    expect(index.annotationRoots).toHaveLength(p.annotations.length);
  });

  it('containerRoots and markingRoots are the rootOf of the item at the same position', () => {
    const p = mixed();
    const index = projectIndex(p);
    expect(index.containerRoots).toEqual(p.containers.map((c) => index.rootOf.get(c.id)));
    expect(index.markingRoots).toEqual(p.markings.map((m) => index.rootOf.get(m.id)));
    // Not trivially its own id: a container marking and a nested one end in the canvas root that surrounds them.
    const at = (id: string) => p.markings.findIndex((m) => m.id === id);
    expect(index.markingRoots[at('a1')]).toBe('G');
    expect(index.markingRoots[at('G2')]).toBe('G');
    expect(index.markingRoots[at('H')]).toBe('H');
    expect(index.containerRoots[p.containers.findIndex((c) => c.id === 'A')]).toBe('G');
    expect(index.containerRoots[p.containers.findIndex((c) => c.id === 'D')]).toBe('D');
  });

  it('annotationRoots: the root of the target marking; null for an arrow or a missing target', () => {
    const p = mixed();
    const index = projectIndex(p);
    const rootOfAnnotation = (id: string) =>
      index.annotationRoots[p.annotations.findIndex((a) => a.id === id)];
    expect(rootOfAnnotation('n1')).toBe('G');
    expect(rootOfAnnotation('n4')).toBe('G');
    expect(rootOfAnnotation('n5')).toBe('H');
    expect(rootOfAnnotation('ra1')).toBeNull();
    expect(rootOfAnnotation('lost')).toBeNull();
    expect(index.annotationRoots).toEqual(
      p.annotations.map((a) =>
        index.markings.has(a.markingId) ? index.rootOf.get(a.markingId) : null,
      ),
    );
  });

  it('a repeated id takes the root of that id, as rootOf does', () => {
    const base = multiProjectAnnotated();
    const p: Project = {
      ...base,
      markings: [...base.markings, mk('a1', 'B', rect(10, 10, 50, 50))],
    };
    const index = projectIndex(p);
    const root = index.rootOf.get('a1');
    p.markings.forEach((m, i) => {
      if (m.id === 'a1') expect(index.markingRoots[i]).toBe(root);
    });
    p.annotations.forEach((a, i) => {
      if (a.markingId === 'a1') expect(index.annotationRoots[i]).toBe(root);
    });
  });

  it('a cycle (invalid project) gets the same root as rootOf', () => {
    const base = multiProjectAnnotated();
    const p: Project = {
      ...base,
      markings: [
        ...base.markings,
        mk('x1', null, rect(0, 0, 10, 10), { parentId: 'x2' }),
        mk('x2', null, rect(0, 0, 10, 10), { parentId: 'x1' }),
      ],
      annotations: [
        ...base.annotations,
        { ...base.annotations[0]!, id: 'nx', markingId: 'x2' },
      ],
    };
    const index = projectIndex(p);
    expect(index.markingRoots).toEqual(p.markings.map((m) => index.rootOf.get(m.id)));
    const at = (id: string) => p.markings.findIndex((m) => m.id === id);
    expect(index.markingRoots[at('x1')]).toBe(index.markingRoots[at('x2')]);
    expect(index.annotationRoots[p.annotations.findIndex((a) => a.id === 'nx')]).toBe(
      index.rootOf.get('x2'),
    );
  });
});

describe('projectIndex: pages and variant groups (decision 8 of #3113)', () => {
  const base = ['c1', 'c2', 'c3'].reduce(
    (p, id) =>
      addBackgroundContainer(p, {
        id,
        name: id,
        width: 400,
        height: 300,
        background: '#FFFFFF',
      }),
    emptyProject(),
  );
  const linked = linkVariant(base, 'c1', 'c2');

  it('pages gives each page by id', () => {
    const index = projectIndex(linked);
    expect([...index.pages.keys()]).toEqual(linked.pages.map((g) => g.id));
    for (const g of linked.pages) expect(index.pages.get(g.id)).toBe(g);
  });

  it('variantGroups gives the members in project order, a group of one included', () => {
    const group = linked.containers[0]?.variantGroup ?? '';
    const alone = linkVariant(linked, 'c3', 'c1');
    const solo: Project = {
      ...linked,
      containers: linked.containers.map((c) =>
        c.id === 'c3' ? { ...c, variantGroup: 'solo' } : c,
      ),
    };
    const groups = projectIndex(solo).variantGroups;
    expect(groups.get(group)?.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(groups.get('solo')?.map((c) => c.id)).toEqual(['c3']);
    expect(groups.size).toBe(2);
    expect(
      projectIndex(alone)
        .variantGroups.get(group)
        ?.map((c) => c.id),
    ).toEqual(['c1', 'c2', 'c3']);
  });

  it('variantsOf lists the other members and leaves a group of one out', () => {
    const solo: Project = {
      ...linked,
      containers: linked.containers.map((c) =>
        c.id === 'c3' ? { ...c, variantGroup: 'solo' } : c,
      ),
    };
    const variantsOf = projectIndex(solo).variantsOf;
    expect(variantsOf.get('c1')?.map((c) => c.id)).toEqual(['c2']);
    expect(variantsOf.get('c2')?.map((c) => c.id)).toEqual(['c1']);
    expect(variantsOf.has('c3')).toBe(false);
  });

  it('each entry is shared by a following version that keeps its array', () => {
    const before = projectIndex(linked);
    const pages = before.pages;
    const groups = before.variantGroups;
    const variantsOf = before.variantsOf;
    const renamedPage: Project = {
      ...linked,
      containers: linked.containers.map((c) => ({ ...c })),
    };
    const afterContainers = projectIndex(renamedPage);
    expect(afterContainers.pages).toBe(pages);
    expect(afterContainers.variantGroups).not.toBe(groups);
    expect(afterContainers.variantsOf).not.toBe(variantsOf);
    const sameContainers: Project = {
      ...linked,
      pages: linked.pages.map((g) => ({ ...g })),
    };
    const afterPages = projectIndex(sameContainers);
    expect(afterPages.variantGroups).toBe(groups);
    expect(afterPages.variantsOf).toBe(variantsOf);
    expect(afterPages.pages).not.toBe(pages);
  });
});

describe('markingsBySpace', () => {
  // Stage #4508 (SC4), decision 14: the lists are a grouping of the marking array by `containerId`, in array order, on
  // whatever sequence of versions (built in full or derived from a recent one).
  const grouping = (p: Project): [string | null, string[]][] => {
    const by = new Map<string | null, string[]>();
    for (const m of p.markings)
      by.set(m.containerId, [...(by.get(m.containerId) ?? []), m.id]);
    return [...by].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  };
  const listed = (p: Project): [string | null, string[]][] =>
    [...projectIndex(p).markingsBySpace]
      .map(([k, list]): [string | null, string[]] => [k, list.map((m) => m.id)])
      .filter(([, ids]) => ids.length > 0)
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));

  function sequence(seed: number): void {
    let state = seed;
    const next = (n: number): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state % n;
    };
    const spaces = [null, 'C1', 'C2', 'C3'];
    let p = emptyProject();
    const versions: Project[] = [p];
    for (let step = 0; step < 60; step++) {
      const kind = next(5);
      if (kind === 0 || p.markings.length === 0) {
        const container = spaces[next(spaces.length)] as string | null;
        p = {
          ...p,
          markings: [...p.markings, mk(`m${step}`, container, rect(0, 0, 5, 5))],
        };
      } else if (kind === 1) {
        const at = next(p.markings.length);
        const copy = [...p.markings];
        copy[at] = { ...(copy[at] as Project['markings'][number]), name: `n${step}` };
        p = { ...p, markings: copy };
      } else if (kind === 2) {
        // moved to another space
        const at = next(p.markings.length);
        const copy = [...p.markings];
        const container = spaces[next(spaces.length)] as string | null;
        copy[at] = {
          ...(copy[at] as Project['markings'][number]),
          containerId: container,
        };
        p = { ...p, markings: copy };
      } else if (kind === 3) {
        const at = next(p.markings.length);
        p = { ...p, markings: p.markings.filter((_, i) => i !== at) };
      } else {
        p = versions[next(versions.length)] as Project;
      }
      versions.push(p);
      if (next(3) > 0) {
        expect(listed(p), `seed ${seed} step ${step}`).toEqual(grouping(p));
      }
    }
  }

  it('equals the grouping of the marking list on random sequences', () => {
    for (let seed = 1; seed <= 25; seed++) sequence(seed);
  });
});

describe('idInUse', () => {
  // Stage #4157 (CM3), decision 9: the answer is a scan's, whatever the sequence of versions it is asked on.
  const scan = (p: Project, id: string): boolean =>
    p.markings.some((m) => m.id === id) ||
    p.arrows.some((a) => a.id === id) ||
    p.containers.some((c) => c.id === id) ||
    p.pages.some((g) => g.id === id);

  function sequence(seed: number): void {
    let state = seed;
    const next = (n: number): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state % n;
    };
    let p = emptyProject();
    const probes = Array.from({ length: 40 }, (_, i) => `m${i}`);
    const versions: Project[] = [p];
    for (let step = 0; step < 60; step++) {
      const kind = next(4);
      const id = `m${next(40)}`;
      if (kind === 0) {
        // appended (a repeated id too)
        p = { ...p, markings: [...p.markings, mk(id, null, rect(0, 0, 5, 5))] };
      } else if (kind === 1 && p.markings.length > 0) {
        // replaced by one with the same id
        const at = next(p.markings.length);
        const copy = [...p.markings];
        copy[at] = { ...(copy[at] as Project['markings'][number]), name: `n${step}` };
        p = { ...p, markings: copy };
      } else if (kind === 2 && p.markings.length > 0) {
        // removed
        const at = next(p.markings.length);
        p = { ...p, markings: p.markings.filter((_, i) => i !== at) };
      } else if (kind === 3) {
        // an older version asked again
        p = versions[next(versions.length)] as Project;
      }
      versions.push(p);
      for (const probe of probes) {
        expect(idInUse(p, probe), `seed ${seed} step ${step} ${probe}`).toBe(
          scan(p, probe),
        );
      }
    }
  }

  it('equals the scan on random sequences of appended, replaced and removed markings', () => {
    for (let seed = 1; seed <= 25; seed++) sequence(seed);
  });

  it('finds the ids of arrows, containers and pages', () => {
    const p = cadastroProject();
    for (const id of ['I1', 'LM', 'MN', 'nothing']) {
      expect(idInUse(p, id), id).toBe(scan(p, id));
    }
    for (const c of p.containers) expect(idInUse(p, c.id)).toBe(true);
  });
});
