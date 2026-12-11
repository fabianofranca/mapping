// Authorship (stage #4196 AU1): `stampAuthorship` writes `created` on what is new and `edited` on what had its content
// changed (the name, and the annotations the marking or arrow owns); `editedBySomeoneElse` tells who changed it last.
import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  editedBySomeoneElse,
  stampAuthorship,
  type Annotation,
  type Arrow,
  type AuthorStamp,
  type Marking,
  type Project,
  type Signer,
} from '../../src/model';
import { sampleProject } from './fixtures';
import { arrowBase, withArrow } from './arrowFixtures';

const ana: Signer = { name: 'Ana Costa', email: 'ana@example.com' };
const bruno: Signer = { name: 'Bruno Lima', email: 'bruno@example.com' };
const T1 = '2026-12-10T10:00:00.000Z';
const T2 = '2026-12-11T09:30:00.000Z';

const markingOf = (p: Project, id: string): Marking => {
  const m = p.markings.find((x) => x.id === id);
  if (!m) throw new Error(`marking ${id}`);
  return m;
};
const arrowOf = (p: Project, id: string): Arrow => {
  const a = p.arrows.find((x) => x.id === id);
  if (!a) throw new Error(`arrow ${id}`);
  return a;
};
const annotationOf = (p: Project, id: string): Annotation => {
  const a = p.annotations.find((x) => x.id === id);
  if (!a) throw new Error(`annotation ${id}`);
  return a;
};

/** Replaces one marking. */
function withMarking(p: Project, id: string, change: Partial<Marking>): Project {
  return {
    ...p,
    markings: p.markings.map((m) => (m.id === id ? { ...m, ...change } : m)),
  };
}
function withAnnotation(p: Project, id: string, change: Partial<Annotation>): Project {
  return {
    ...p,
    annotations: p.annotations.map((a) => (a.id === id ? { ...a, ...change } : a)),
  };
}

/** The sample project, every marking created by Ana at T1 (no edits). */
function stamped(): Project {
  const p = sampleProject();
  return {
    ...p,
    markings: p.markings.map((m) => ({ ...m, created: { by: ana, at: T1 } })),
  };
}

const stamp = (
  before: Project,
  after: Project,
  signer: Signer | null = bruno,
  options?: { readonly recordEdits: boolean },
): Project => stampAuthorship(before, after, signer, T2, options);

describe('stampAuthorship — creation', () => {
  it('a new marking gets created with the signer and the time', () => {
    const before = sampleProject();
    const fresh: Marking = { ...markingOf(before, 'M4'), id: 'M9', name: 'New' };
    const after = { ...before, markings: [...before.markings, fresh] };
    const out = stamp(before, after);
    expect(markingOf(out, 'M9').created).toEqual({ by: bruno, at: T2 });
    expect(markingOf(out, 'M9')).not.toHaveProperty('edited');
  });

  it('a new marking without a signer gets created with only the time', () => {
    const before = sampleProject();
    const fresh: Marking = { ...markingOf(before, 'M4'), id: 'M9' };
    const out = stamp(before, { ...before, markings: [...before.markings, fresh] }, null);
    const created = markingOf(out, 'M9').created;
    expect(created).toEqual({ at: T2 });
    expect(created).not.toHaveProperty('by');
  });

  it('a new arrow gets created', () => {
    const before = arrowBase();
    const after = withArrow(before, 'r1', 'a1', 'a3');
    const out = stamp(before, after);
    expect(arrowOf(out, 'r1').created).toEqual({ by: bruno, at: T2 });
    expect(arrowOf(out, 'r1')).not.toHaveProperty('edited');
  });

  it('a copy carrying the original’s created and edited gets its own created and no edited', () => {
    const base = sampleProject();
    const original: Marking = {
      ...markingOf(base, 'M4'),
      created: { by: ana, at: T1 },
      edited: { by: ana, at: T1 },
    };
    const before = {
      ...base,
      markings: base.markings.map((m) => (m.id === 'M4' ? original : m)),
    };
    const copy: Marking = { ...original, id: 'M4copy' };
    const out = stamp(before, { ...before, markings: [...before.markings, copy] });
    expect(markingOf(out, 'M4copy').created).toEqual({ by: bruno, at: T2 });
    expect(markingOf(out, 'M4copy')).not.toHaveProperty('edited');
    // The original keeps both, untouched.
    expect(markingOf(out, 'M4')).toBe(original);
  });

  it('an arrow copy carrying the original’s stamps gets its own created and no edited', () => {
    const base = withArrow(arrowBase(), 'r1', 'a1', 'a3');
    const original: Arrow = {
      ...arrowOf(base, 'r1'),
      created: { at: T1 },
      edited: { at: T1 },
    };
    const before = { ...base, arrows: [original] };
    const out = stamp(before, {
      ...before,
      arrows: [original, { ...original, id: 'r2' }],
    });
    expect(arrowOf(out, 'r2').created).toEqual({ by: bruno, at: T2 });
    expect(arrowOf(out, 'r2')).not.toHaveProperty('edited');
    expect(arrowOf(out, 'r1')).toBe(original);
  });

  it('a new marking with its annotations is only created, not edited', () => {
    const before = sampleProject();
    const fresh: Marking = { ...markingOf(before, 'M4'), id: 'M9' };
    const withNew = { ...before, markings: [...before.markings, fresh] };
    const after = addAnnotation(withNew, {
      id: 'A9',
      markingId: 'M9',
      layerId: 'L1',
      name: 'x',
    });
    const out = stamp(before, after);
    expect(markingOf(out, 'M9')).not.toHaveProperty('edited');
    expect(markingOf(out, 'M9').created).toEqual({ by: bruno, at: T2 });
  });

  it('records creations even with recordEdits false', () => {
    const before = sampleProject();
    const fresh: Marking = { ...markingOf(before, 'M4'), id: 'M9' };
    const out = stamp(
      before,
      { ...before, markings: [...before.markings, fresh] },
      bruno,
      {
        recordEdits: false,
      },
    );
    expect(markingOf(out, 'M9').created).toEqual({ by: bruno, at: T2 });
  });
});

describe('stampAuthorship — edits that count', () => {
  it('a rename', () => {
    const before = stamped();
    const out = stamp(before, withMarking(before, 'M1', { name: 'Porta dianteira' }));
    expect(markingOf(out, 'M1').edited).toEqual({ by: bruno, at: T2 });
    expect(markingOf(out, 'M1').created).toEqual({ by: ana, at: T1 });
    expect(markingOf(out, 'M2')).toBe(markingOf(before, 'M2'));
  });

  it('a rename of an arrow', () => {
    const base = withArrow(arrowBase(), 'r1', 'a1', 'a3');
    const after = { ...base, arrows: base.arrows.map((a) => ({ ...a, name: 'Opens' })) };
    const out = stamp(base, after);
    expect(arrowOf(out, 'r1').edited).toEqual({ by: bruno, at: T2 });
  });

  it('an annotation added to the marking', () => {
    const before = stamped();
    const after = addAnnotation(before, { id: 'A9', markingId: 'M3', layerId: 'L1' });
    const out = stamp(before, after);
    expect(markingOf(out, 'M3').edited).toEqual({ by: bruno, at: T2 });
    expect(markingOf(out, 'M1')).toBe(markingOf(before, 'M1'));
  });

  it('an annotation added to an arrow', () => {
    const base = withArrow(arrowBase(), 'r1', 'a1', 'a3');
    const after = addAnnotation(base, { id: 'ra1', markingId: 'r1', layerId: 'L1' });
    const out = stamp(base, after);
    expect(arrowOf(out, 'r1').edited).toEqual({ by: bruno, at: T2 });
  });

  it('an annotation removed from the marking', () => {
    const before = stamped();
    const after = {
      ...before,
      annotations: before.annotations.filter((a) => a.id !== 'A3'),
    };
    const out = stamp(before, after);
    expect(markingOf(out, 'M2').edited).toEqual({ by: bruno, at: T2 });
  });

  it('an annotation moved from one marking to another marks both', () => {
    const before = stamped();
    const after = withAnnotation(before, 'A3', { markingId: 'M3' });
    const out = stamp(before, after);
    expect(markingOf(out, 'M2').edited).toEqual({ by: bruno, at: T2 });
    expect(markingOf(out, 'M3').edited).toEqual({ by: bruno, at: T2 });
    expect(markingOf(out, 'M1')).toBe(markingOf(before, 'M1'));
  });

  it.each<[string, Partial<Annotation>]>([
    ['values', { type: { specId: 's', typeId: 't' }, values: { a: 1 } }],
    ['entries', { entries: [{ id: 'E9', key: 'k', value: 'v' }] }],
    ['name', { name: 'Renamed' }],
    ['type', { type: { specId: 's', typeId: 't2' }, values: {} }],
    ['layerId', { layerId: 'L2' }],
    ['style', { style: 'S1' }],
    ['parentAnnotationId', { parentAnnotationId: 'A2' }],
    ['parentRole', { parentRole: 'icon' }],
  ])('an annotation changed in %s', (_key, change) => {
    const before = stamped();
    const out = stamp(before, withAnnotation(before, 'A1', change));
    expect(markingOf(out, 'M1').edited).toEqual({ by: bruno, at: T2 });
  });

  it('a deep change inside values counts, an equal copy of the same values does not', () => {
    const base = stamped();
    const typed = withAnnotation(base, 'A1', {
      type: { specId: 's', typeId: 't' },
      values: { nested: { list: [1, 2, { k: 'v' }] } },
      entries: [],
    });
    const same = withAnnotation(typed, 'A1', {
      values: { nested: { list: [1, 2, { k: 'v' }] } },
    });
    const noChange = stamp(typed, same);
    expect(noChange).toBe(same);
    const deeper = withAnnotation(typed, 'A1', {
      values: { nested: { list: [1, 2, { k: 'w' }] } },
    });
    expect(markingOf(stamp(typed, deeper), 'M1').edited).toEqual({ by: bruno, at: T2 });
  });

  it('an annotation that only got a new object with the same content is no edit', () => {
    const before = stamped();
    const after = withAnnotation(before, 'A1', {
      entries: [...annotationOf(before, 'A1').entries],
    });
    expect(stamp(before, after)).toBe(after);
  });
});

describe('stampAuthorship — changes that do not count', () => {
  const unchanged = (before: Project, after: Project): void => {
    expect(stamp(before, after)).toBe(after);
  };

  it('a move and a resize', () => {
    const before = stamped();
    const m = markingOf(before, 'M1');
    unchanged(
      before,
      withMarking(before, 'M1', { rect: { ...m.rect, x: m.rect.x + 5 } }),
    );
    unchanged(
      before,
      withMarking(before, 'M1', { rect: { ...m.rect, width: m.rect.width + 9 } }),
    );
  });

  it('a container or a page change', () => {
    const before = stamped();
    unchanged(before, withMarking(before, 'M4', { containerId: 'I1' }));
    unchanged(before, withMarking(before, 'M4', { pageId: 'PG2' }));
  });

  it('a lock, floating, decorative, an anchor, needsReview and source', () => {
    const before = stamped();
    unchanged(before, withMarking(before, 'M1', { locked: true }));
    unchanged(before, withMarking(before, 'M1', { floating: true }));
    unchanged(before, withMarking(before, 'M1', { decorative: true }));
    unchanged(before, withMarking(before, 'M1', { anchor: { to: 'M4' } }));
    unchanged(before, withMarking(before, 'M1', { needsReview: true }));
    unchanged(
      before,
      withMarking(before, 'M1', { source: { system: 'sys', id: '1', url: null } }),
    );
  });

  it('a reorder of markings and of annotations', () => {
    const before = stamped();
    unchanged(before, { ...before, markings: [...before.markings].reverse() });
    unchanged(before, { ...before, annotations: [...before.annotations].reverse() });
  });

  it('a settle that changes parentId and slot', () => {
    const before = stamped();
    unchanged(before, withMarking(before, 'M3', { parentId: 'M1' }));
    unchanged(before, withMarking(before, 'M3', { slot: 's' }));
  });

  it('the lock of an arrow and its route', () => {
    const base = withArrow(arrowBase(), 'r1', 'a1', 'a3');
    unchanged(base, {
      ...base,
      arrows: base.arrows.map((a) => ({ ...a, locked: true })),
    });
    unchanged(base, {
      ...base,
      arrows: base.arrows.map((a) => ({
        ...a,
        points: [{ x: 1, y: 2 }],
        style: 'elbow',
      })),
    });
  });

  it('a change to created or edited alone is not an edit', () => {
    const before = stamped();
    unchanged(before, withMarking(before, 'M1', { created: { at: T2 } }));
  });
});

describe('stampAuthorship — the signer', () => {
  it.each<[string, Signer]>([
    ['name', { name: '  ', email: 'a@example.com' }],
    ['email', { name: 'Ana', email: '' }],
  ])(
    'a signer with a blank %s writes only the time, so the file stays valid',
    (_key, blank) => {
      const before = stamped();
      const out = stamp(before, withMarking(before, 'M1', { name: 'x' }), blank);
      const edited = markingOf(out, 'M1').edited;
      expect(edited).toEqual({ at: T2 });
      expect(edited).not.toHaveProperty('by');
    },
  );

  it('an edit without a signer writes only the time and drops the previous by', () => {
    const base = stamped();
    const before = withMarking(base, 'M1', { edited: { by: bruno, at: T1 } });
    const out = stamp(before, withMarking(before, 'M1', { name: 'Changed' }), null);
    const edited = markingOf(out, 'M1').edited;
    expect(edited).toEqual({ at: T2 });
    expect(edited).not.toHaveProperty('by');
    expect(markingOf(out, 'M1').created).toEqual({ by: ana, at: T1 });
  });

  it('the creator’s own edit also writes edited', () => {
    const before = stamped();
    const out = stamp(before, withMarking(before, 'M1', { name: 'Mine' }), ana);
    expect(markingOf(out, 'M1').edited).toEqual({ by: ana, at: T2 });
    expect(editedBySomeoneElse(markingOf(out, 'M1'))).toBe(false);
  });

  it('a later edit replaces the previous edited', () => {
    const base = stamped();
    const before = withMarking(base, 'M1', { edited: { by: ana, at: T1 } });
    const out = stamp(before, withMarking(before, 'M1', { name: 'Again' }), bruno);
    expect(markingOf(out, 'M1').edited).toEqual({ by: bruno, at: T2 });
  });

  it('the stamp holds a copy of the signer, not the caller’s object', () => {
    const before = stamped();
    const out = stamp(before, withMarking(before, 'M1', { name: 'x' }));
    expect(markingOf(out, 'M1').edited?.by).toEqual(bruno);
    expect(markingOf(out, 'M1').edited?.by).not.toBe(bruno);
  });
});

describe('stampAuthorship — recordEdits false', () => {
  it('records creations only', () => {
    const before = stamped();
    const edited = withMarking(before, 'M1', { name: 'Changed' });
    const fresh: Marking = { ...markingOf(before, 'M4'), id: 'M9' };
    const after = { ...edited, markings: [...edited.markings, fresh] };
    const out = stamp(before, after, bruno, { recordEdits: false });
    expect(markingOf(out, 'M1')).not.toHaveProperty('edited');
    expect(markingOf(out, 'M9').created).toEqual({ by: bruno, at: T2 });
  });

  it('with no creation, returns after itself', () => {
    const before = stamped();
    const after = withMarking(before, 'M1', { name: 'Changed' });
    expect(stamp(before, after, bruno, { recordEdits: false })).toBe(after);
  });
});

describe('stampAuthorship — identity', () => {
  it('returns after itself when nothing changed in content', () => {
    const before = stamped();
    expect(stamp(before, before)).toBe(before);
    const touched = { ...before, updatedAt: T2 };
    expect(stamp(before, touched)).toBe(touched);
  });

  it('keeps the objects of the markings and arrows that were not stamped', () => {
    const base = withArrow(arrowBase(), 'r1', 'a1', 'a3');
    const before = {
      ...base,
      markings: base.markings.map((m) => ({ ...m, created: { at: T1 } })),
    };
    const first = before.markings[0];
    if (!first) throw new Error('fixture');
    const after = withMarking(before, first.id, { name: 'Renamed' });
    const out = stamp(before, after);
    expect(markingOf(out, first.id).edited).toEqual({ by: bruno, at: T2 });
    for (const m of before.markings.slice(1)) expect(markingOf(out, m.id)).toBe(m);
    expect(out.arrows).toBe(after.arrows);
    expect(out.annotations).toBe(after.annotations);
    expect(out.containers).toBe(after.containers);
  });

  it('keeps the arrow objects when only a marking was stamped, and the marking objects when only an arrow was', () => {
    const base = withArrow(arrowBase(), 'r1', 'a1', 'a3');
    const after = { ...base, arrows: base.arrows.map((a) => ({ ...a, name: 'Opens' })) };
    const out = stamp(base, after);
    expect(out.markings).toBe(after.markings);
    expect(arrowOf(out, 'r1').edited).toEqual({ by: bruno, at: T2 });
  });

  it('does not change what it was given', () => {
    const before = stamped();
    const after = withMarking(before, 'M1', { name: 'Changed' });
    const snapshot = JSON.stringify(after);
    stamp(before, after);
    expect(JSON.stringify(after)).toBe(snapshot);
    expect(markingOf(after, 'M1')).not.toHaveProperty('edited');
  });
});

describe('editedBySomeoneElse', () => {
  const stampOf = (by: Signer | undefined, at = T1): AuthorStamp =>
    by === undefined ? { at } : { by, at };

  it('is false without edited', () => {
    expect(editedBySomeoneElse({ created: stampOf(ana) })).toBe(false);
    expect(editedBySomeoneElse({})).toBe(false);
  });

  it('is true when another person edited', () => {
    expect(editedBySomeoneElse({ created: stampOf(ana), edited: stampOf(bruno) })).toBe(
      true,
    );
  });

  it('is false for the same person', () => {
    expect(editedBySomeoneElse({ created: stampOf(ana), edited: stampOf(ana, T2) })).toBe(
      false,
    );
  });

  it('the same email in another case is the same person, whatever the name', () => {
    const shouting: Signer = { name: 'ANA', email: ' ANA@Example.COM ' };
    expect(
      editedBySomeoneElse({ created: stampOf(ana), edited: stampOf(shouting) }),
    ).toBe(false);
  });

  it('a missing by on either side counts as someone else', () => {
    expect(
      editedBySomeoneElse({ created: stampOf(undefined), edited: stampOf(ana) }),
    ).toBe(true);
    expect(
      editedBySomeoneElse({ created: stampOf(ana), edited: stampOf(undefined) }),
    ).toBe(true);
    expect(
      editedBySomeoneElse({ created: stampOf(undefined), edited: stampOf(undefined) }),
    ).toBe(true);
    expect(editedBySomeoneElse({ edited: stampOf(ana) })).toBe(true);
  });
});
