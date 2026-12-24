import type { Change } from '../../src/model';
import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_FORMAT_VERSION,
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_PERSPECTIVES_FORMAT_VERSION,
  PROPOSAL_REVIEWERS_FORMAT_VERSION,
  PROPOSAL_STYLES_FORMAT_VERSION,
  addPackIcons,
  applyAccepted,
  applyStyle,
  compareProposals,
  createIconPack,
  deleteIconPack,
  deleteStyle,
  detachStyle,
  isProposalIconPackFile,
  parseProposal,
  patchProject,
  previewProject,
  proposalFormatVersionFor,
  proposalIconPackPath,
  removePackIcons,
  renameIconPack,
  serializeProposal,
  updateStyle,
  usesStyles,
  validateAccepted,
  type Project,
  type Proposal,
} from '../../src/model';
import {
  ICONS_FORMAT,
  ICONS_FORMAT_VERSION,
  type IconSet,
} from '../../src/model/components/icons';
import { currentValue } from '../../src/model/proposalValues';
import { AT, changeOf, decided, propose, stateOf } from './proposalFixtures';
import { addChip, addStyle, chipProject, counter } from './styleFixtures';

// Type styles and icon packs in a proposal (stage #4147, TS5): the `style` and `iconPack` entities and the
// annotation `style` field, written in `formatVersion` 18 only when the proposal carries one of them.

const square = { paths: [{ d: 'M0 0h24v24H0z' }] };
const circle = { paths: [{ d: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z' }] };

/** A valid `mapping-icons` set; `viewBox` and the icon names are chosen by the test. */
function iconSet(names: readonly string[]): IconSet {
  return {
    format: ICONS_FORMAT,
    formatVersion: ICONS_FORMAT_VERSION,
    viewBox: [24, 24],
    icons: Object.fromEntries(names.map((n) => [n, square])),
  } as unknown as IconSet;
}

/**
 * The base: one chip annotation `A1` that uses the style `S0` ("Base", tint red), a second style `S2` ("Spare"), the
 * icon pack `brand` ("Brand", icons `a` and `b`) and the icon pack `spare` ("Spare pack").
 */
function fixture(): Project {
  let p = chipProject();
  p = addStyle(p, 'S0', { tint: '#ff0000', size: 's' }, 'Base');
  p = addStyle(p, 'S2', { tint: '#00ff00' }, 'Spare');
  p = addChip(p, 'A1', { style: 'S0' });
  p = createIconPack(p, { id: 'brand', name: 'Brand', icons: iconSet(['a', 'b']) });
  p = createIconPack(p, { id: 'spare', name: 'Spare pack', icons: iconSet(['x']) });
  return p;
}

const written = (proposal: Proposal) =>
  JSON.parse(serializeProposal(proposal)) as Record<string, unknown>;

function errorsOf(raw: unknown): string[] {
  const result = parseProposal(raw);
  return result.ok ? [] : result.errors;
}

const ROW = counter('ROW');
const VERSION_MESSAGE = 'styles only exist in formatVersion 18 or later';

/** Everything the proposal carries: a new style used by A1, `S0` renamed and edited, a new pack, `brand` edited. */
function afterEverything(base: Project): Project {
  let p = updateStyle(
    base,
    'S0',
    { name: 'Primary', values: { tint: '#0000ff', weight: 7 } },
    { newId: ROW },
  );
  p = addStyle(p, 'S1', { tint: '#123456' }, 'Fresh');
  p = applyStyle(p, 'A1', 'S1', { newId: ROW });
  p = createIconPack(p, { id: 'extra', name: 'Extra', icons: iconSet(['z']) });
  p = renameIconPack(p, 'brand', 'Brand 2');
  p = addPackIcons(p, 'brand', {
    ...iconSet([]),
    icons: { c: circle },
  } as unknown as IconSet);
  p = removePackIcons(p, 'brand', ['b']);
  return p;
}

function acceptAll(base: Project, proposal: Proposal): Proposal {
  return decided(proposal, base, { level: 'proposal', id: null }, 'accepted');
}

describe('format version of a proposal with styles', () => {
  it('18 is listed and only 19 (the reviewers), 20 (the columns), 21 (the merge edit), 22 (the layer icon), 23 (the child layout), 24 (the weight fill) and 25 (the mirrors) come after it', () => {
    expect(PROPOSAL_STYLES_FORMAT_VERSION).toBe(18);
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(18);
    expect(PROPOSAL_FORMAT_VERSIONS.slice(-7)).toEqual([
      PROPOSAL_REVIEWERS_FORMAT_VERSION,
      20,
      21,
      22,
      23,
      24,
      25,
    ]);
    expect(PROPOSAL_PERSPECTIVES_FORMAT_VERSION).toBe(17);
  });

  it('an annotation field update whose value has a `style` key does not ask for 18', () => {
    const change = {
      id: 'c1',
      kind: 'update',
      entity: 'annotation',
      entityId: 'A1',
      imageId: null,
      markingId: 'M1',
      field: 'values.extra',
      from: { style: 'old' },
      to: { style: 'bold' },
    } as unknown as Change;
    expect(usesStyles([change])).toBe(false);
    expect(usesStyles([{ ...change, kind: 'create', field: null } as Change])).toBe(true);
  });

  it('a proposal that changes none of the three keeps the version it would have had', () => {
    const base = fixture();
    const after = {
      ...base,
      layers: base.layers.map((l, i) => (i === 0 ? { ...l, name: 'Renamed' } : l)),
    };
    const plain = propose(base, after);
    expect(usesStyles(plain.changes)).toBe(false);
    expect(plain.formatVersion).toBe(PROPOSAL_FORMAT_VERSION);
    expect(proposalFormatVersionFor([], 5, 5)).toBe(5);
    expect(proposalFormatVersionFor([], 4, 6)).toBe(6);
  });

  it('a revision keeps 18, 18 wins over 17 and 16, and a style change asks for it', () => {
    expect(proposalFormatVersionFor([], 5, 18)).toBe(18);
    const base = fixture();
    const changes = propose(base, afterEverything(base)).changes;
    expect(proposalFormatVersionFor(changes, 4)).toBe(18);
    expect(proposalFormatVersionFor(changes, 4, 17)).toBe(18);
    expect(proposalFormatVersionFor(changes, 4, 16)).toBe(18);
  });
});

describe('building, writing, reading and applying', () => {
  it('a proposal with styles, packs and the annotation style round-trips and applies to the proposed project', () => {
    const base = fixture();
    const after = afterEverything(base);
    const proposal = propose(base, after);
    expect(proposal.formatVersion).toBe(18);
    expect(usesStyles(proposal.changes)).toBe(true);

    const parsed = parseProposal(written(proposal));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.proposal.changes).toEqual(proposal.changes);
    expect(parsed.proposal.formatVersion).toBe(18);

    // The changes: the whole creations, the fields of the ones that existed, the annotation's `style`.
    const style = (id: string, field?: string | null) =>
      changeOf(proposal, 'style', id, field);
    expect(style('S1', null).kind).toBe('create');
    expect(style('S0', 'name').to).toBe('Primary');
    expect(style('S0', 'values.tint').from).toBe('#ff0000');
    expect(style('S0', 'values.tint').to).toBe('#0000ff');
    expect(style('S0', 'values.size').to).toBeNull();
    const pack = (id: string, field?: string | null) =>
      changeOf(proposal, 'iconPack', id, field);
    expect(pack('extra', null).kind).toBe('create');
    expect(pack('brand', 'name').to).toBe('Brand 2');
    expect(pack('brand', 'icons.c').from).toBeNull();
    expect(pack('brand', 'icons.b').to).toBeNull();
    const link = changeOf(proposal, 'annotation', 'A1', 'style');
    expect(link.from).toBe('S0');
    expect(link.to).toBe('S1');
    for (const c of proposal.changes.filter((x) => x.entity !== 'annotation')) {
      expect(c.imageId).toBeNull();
      expect(c.markingId).toBeNull();
    }

    const accepted = acceptAll(base, parsed.proposal);
    const result = applyAccepted(base, accepted, AT);
    if (!result.ok) throw new Error(result.issues.map((i) => i.code).join());
    expect(result.project.styles).toEqual(after.styles);
    expect(result.project.iconPacks).toEqual(after.iconPacks);
    expect(result.project.annotations).toEqual(after.annotations);
    expect(result.project).toEqual(after);
    // Only a created pack moves its file; an `icons.<name>` change never does.
    expect(result.iconPacks).toEqual([
      {
        id: 'extra',
        file: 'icons/extra.json',
        from: 'proposals/P1/icons/extra.json',
      },
    ]);
    expect(proposalIconPackPath(accepted.id, 'icons/extra.json')).toBe(
      'proposals/P1/icons/extra.json',
    );
  });

  it('the preview carries the same result and the current value of each entity reads back', () => {
    const base = fixture();
    const after = afterEverything(base);
    const proposal = propose(base, after);
    expect(previewProject(base, proposal).project).toEqual(after);
    for (const c of proposal.changes.filter((x) => x.entity !== 'annotation')) {
      expect(currentValue(after, c)).toEqual(c.to);
      expect(currentValue(base, c)).toEqual(c.kind === 'create' ? undefined : c.from);
    }
    const link = changeOf(proposal, 'annotation', 'A1', 'style');
    expect(currentValue(after, link)).toBe('S1');
    expect(currentValue(base, link)).toBe('S0');
  });

  it('removing a style and a pack round-trips (the style detaches its annotation first)', () => {
    const base = fixture();
    const after = deleteIconPack(deleteStyle(base, 'S0', { newId: ROW }), 'spare');
    const proposal = propose(base, after);
    expect(proposal.formatVersion).toBe(18);
    expect(changeOf(proposal, 'style', 'S0', null).kind).toBe('remove');
    expect(changeOf(proposal, 'iconPack', 'spare', null).kind).toBe('remove');
    const link = changeOf(proposal, 'annotation', 'A1', 'style');
    expect(link.to).toBeNull();

    const parsed = parseProposal(written(proposal));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const result = applyAccepted(base, acceptAll(base, parsed.proposal), AT);
    if (!result.ok) throw new Error(result.issues.map((i) => i.code).join());
    expect(result.project).toEqual(after);
    expect(result.iconPacks).toEqual([]);
  });

  it('removing the last style and the last pack leaves the keys absent, never an empty list', () => {
    let base = chipProject();
    base = addStyle(base, 'S0', { tint: '#ff0000' }, 'Base');
    base = createIconPack(base, { id: 'brand', name: 'Brand', icons: iconSet(['a']) });
    const after = deleteIconPack(deleteStyle(base, 'S0', { newId: ROW }), 'brand');
    const result = applyAccepted(base, acceptAll(base, propose(base, after)), AT);
    if (!result.ok) throw new Error(result.issues.map((i) => i.code).join());
    expect('styles' in result.project).toBe(false);
    expect('iconPacks' in result.project).toBe(false);
  });

  it('detaching an annotation is a style change to null that removes the key', () => {
    const base = fixture();
    const after = detachStyle(base, 'A1', { newId: ROW });
    const proposal = propose(base, after);
    expect(proposal.formatVersion).toBe(18);
    const link = changeOf(proposal, 'annotation', 'A1', 'style');
    expect(link.from).toBe('S0');
    expect(link.to).toBeNull();
    const result = applyAccepted(base, acceptAll(base, proposal), AT);
    if (!result.ok) throw new Error(result.issues.map((i) => i.code).join());
    expect(result.project).toEqual(after);
    const a1 = result.project.annotations.find((a) => a.id === 'A1');
    expect(a1 !== undefined && 'style' in a1).toBe(false);
  });

  it('an annotation created with a style carries it in the whole value and applies it', () => {
    const base = fixture();
    const after = addChip(base, 'A2', { style: 'S2' });
    const proposal = propose(base, after);
    expect(proposal.formatVersion).toBe(18);
    const created = changeOf(proposal, 'annotation', 'A2', null);
    expect(created.to).toMatchObject({ style: 'S2' });
    const result = applyAccepted(base, acceptAll(base, proposal), AT);
    if (!result.ok) throw new Error(result.issues.map((i) => i.code).join());
    expect(result.project).toEqual(after);
    // A stored `null` style in a hand-edited creation reads as absent, never stored.
    const raw = written(proposal);
    const change = (raw.changes as Record<string, unknown>[]).find(
      (c) => c.entityId === 'A2',
    ) as Record<string, unknown>;
    change.to = { ...(change.to as object), style: null };
    const reread = parseProposal(raw);
    expect(reread.ok).toBe(true);
    if (!reread.ok) return;
    const patched = patchProject(base, reread.proposal.changes).project;
    const a2 = patched.annotations.find((a) => a.id === 'A2');
    expect(a2 !== undefined && 'style' in a2).toBe(false);
  });
});

describe('the reader', () => {
  it('refuses styles under 18 with the version message, and applies nothing', () => {
    const base = fixture();
    const proposal = propose(base, afterEverything(base));
    for (const version of [4, 10, 16, 17]) {
      const raw = written(proposal);
      raw.formatVersion = version;
      const errors = errorsOf(raw);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.every((e) => e.endsWith(VERSION_MESSAGE))).toBe(true);
      const ok = parseProposal(raw);
      expect(ok.ok).toBe(false);
    }
  });

  it('refuses each way of carrying a style under 18: entity, annotation field and annotation value', () => {
    const base = fixture();
    const cases: [Project, string][] = [
      [
        createIconPack(base, { id: 'nine', name: 'Nine', icons: iconSet(['q']) }),
        'iconPack',
      ],
      [detachStyle(base, 'A1', { newId: ROW }), 'annotation field'],
      [addChip(base, 'A2', { style: 'S2' }), 'annotation value'],
    ];
    for (const [after] of cases) {
      const raw = written(propose(base, after));
      raw.formatVersion = 17;
      expect(errorsOf(raw).some((e) => e.endsWith(VERSION_MESSAGE))).toBe(true);
    }
  });

  it('a proposal with neither is not refused at 17', () => {
    const base = fixture();
    const proposal = propose(base, afterEverything(base));
    const raw = written(proposal);
    raw.changes = (raw.changes as Record<string, unknown>[]).filter(
      (c) => c.entity === 'layer',
    );
    raw.decisions = {};
    raw.formatVersion = 17;
    expect(errorsOf(raw)).toEqual([]);
  });

  it('refuses a malformed style, pack, field or header', () => {
    const base = fixture();
    const proposal = propose(base, afterEverything(base));
    const index = (entity: string, id: string, field: string | null) =>
      proposal.changes.findIndex(
        (c) => c.entity === entity && c.entityId === id && c.field === field,
      );
    const mutate = (at: number, edit: (c: Record<string, unknown>) => void): string[] => {
      const raw = written(proposal);
      edit((raw.changes as Record<string, unknown>[])[at] as Record<string, unknown>);
      return errorsOf(raw);
    };
    const styleAt = index('style', 'S1', null);
    expect(
      mutate(styleAt, (c) => (c.to = { id: 'S1', name: ' ', type: {}, values: {} })),
    ).not.toEqual([]);
    expect(mutate(styleAt, (c) => (c.imageId = 'I1')).join()).toContain(
      'project changes have neither imageId nor markingId',
    );
    const packAt = index('iconPack', 'extra', null);
    const packValue = (proposal.changes[packAt]?.to ?? {}) as Record<string, unknown>;
    expect(
      mutate(packAt, (c) => (c.to = { ...packValue, file: 'icons/other.json' })).join(),
    ).toContain('changes[');
    expect(
      mutate(
        packAt,
        (c) => (c.to = { ...packValue, id: 'Bad Id', file: 'icons/Bad Id.json' }),
      ),
    ).not.toEqual([]);
    expect(
      mutate(packAt, (c) => (c.to = { ...packValue, icons: { format: 'x' } })),
    ).not.toEqual([]);
    expect(mutate(packAt, (c) => (c.to = { ...packValue, icons: null }))).toEqual([]);
    const nameAt = index('style', 'S0', 'name');
    expect(mutate(nameAt, (c) => (c.to = '   '))).not.toEqual([]);
    const iconAt = index('iconPack', 'brand', 'icons.c');
    expect(mutate(iconAt, (c) => (c.to = { paths: [] }))).not.toEqual([]);
    expect(mutate(iconAt, (c) => (c.field = 'icons.Bad Name'))).not.toEqual([]);
    expect(mutate(iconAt, (c) => (c.field = 'bogus'))).not.toEqual([]);
    const linkAt = index('annotation', 'A1', 'style');
    expect(mutate(linkAt, (c) => (c.to = 5))).not.toEqual([]);
  });

  it('isProposalIconPackFile accepts only icons/<id>.json', () => {
    expect(isProposalIconPackFile('icons/brand.json')).toBe(true);
    expect(isProposalIconPackFile('icons/brand-2.json')).toBe(true);
    expect(isProposalIconPackFile('icons/Brand.json')).toBe(false);
    expect(isProposalIconPackFile('icons/.json')).toBe(false);
    expect(isProposalIconPackFile('icons/a/b.json')).toBe(false);
    expect(isProposalIconPackFile('images/a.json')).toBe(false);
    expect(proposalIconPackPath('P7', 'icons/brand.json')).toBe(
      'proposals/P7/icons/brand.json',
    );
  });
});

/** The proposal with exactly these decisions (the review's cascade is bypassed, as a hand-edited file could). */
function withDecisions(
  proposal: Proposal,
  states: Readonly<Record<string, 'accepted' | 'rejected'>>,
): Proposal {
  return {
    ...proposal,
    decisions: Object.fromEntries(
      Object.entries(states).map(([id, state]) => [id, { state, at: AT }]),
    ),
  };
}

describe('validation of the accepted set', () => {
  it('the annotation style accepted with the style creation rejected is blocked, with the changes behind it', () => {
    const base = fixture();
    const proposal = propose(base, afterEverything(base));
    const creation = changeOf(proposal, 'style', 'S1', null);
    const link = changeOf(proposal, 'annotation', 'A1', 'style');
    const withoutStyle = withDecisions(proposal, {
      [creation.id]: 'rejected',
      [link.id]: 'accepted',
    });
    expect(stateOf(withoutStyle, creation.id)).toBe('rejected');
    expect(stateOf(withoutStyle, link.id)).toBe('accepted');
    const validation = validateAccepted(base, withoutStyle);
    expect(validation.ok).toBe(false);
    const issue = validation.issues.find((i) => i.code === 'style-missing');
    expect(issue).toBeDefined();
    expect(issue?.changeIds).toEqual([link.id]);
    expect(applyAccepted(base, withoutStyle, AT).ok).toBe(false);
    // Rejecting the link too resolves it.
    const both = withDecisions(proposal, {
      [creation.id]: 'rejected',
      [link.id]: 'rejected',
    });
    expect(validateAccepted(base, both).ok).toBe(true);
  });

  it('the review cascade accepts the style creation along with the annotation that uses it', () => {
    const base = fixture();
    const proposal = propose(base, afterEverything(base));
    const creation = changeOf(proposal, 'style', 'S1', null);
    const link = changeOf(proposal, 'annotation', 'A1', 'style');
    const onlyLink = decided(
      proposal,
      base,
      { level: 'change', id: link.id },
      'accepted',
    );
    expect(stateOf(onlyLink, creation.id)).toBe('accepted');
    expect(validateAccepted(base, onlyLink).ok).toBe(true);
  });

  it('the style creation is listed as related while it is undecided', () => {
    const base = fixture();
    const proposal = propose(base, afterEverything(base));
    const creation = changeOf(proposal, 'style', 'S1', null);
    const link = changeOf(proposal, 'annotation', 'A1', 'style');
    const onlyLink = withDecisions(proposal, { [link.id]: 'accepted' });
    const issue = validateAccepted(base, onlyLink).issues.find(
      (i) => i.code === 'style-missing',
    );
    expect(issue?.changeIds).toEqual([link.id]);
    expect(issue?.related).toEqual([creation.id]);
  });

  it('a style removal accepted while the annotation still uses it is blocked', () => {
    const base = fixture();
    const proposal = propose(base, deleteStyle(base, 'S0', { newId: ROW }));
    const removal = changeOf(proposal, 'style', 'S0', null);
    const link = changeOf(proposal, 'annotation', 'A1', 'style');
    const only = withDecisions(proposal, { [removal.id]: 'accepted' });
    const validation = validateAccepted(base, only);
    expect(validation.ok).toBe(false);
    const issue = validation.issues.find((i) => i.code === 'style-missing');
    expect(issue?.changeIds).toEqual([removal.id]);
    expect(issue?.related).toEqual([link.id]);
    // The review's own cascade accepts the detach with the removal.
    const cascaded = decided(
      proposal,
      base,
      { level: 'change', id: removal.id },
      'accepted',
    );
    expect(stateOf(cascaded, link.id)).toBe('accepted');
    expect(validateAccepted(base, cascaded).ok).toBe(true);
  });

  it('a duplicate style name or pack name is blocked by the invariants', () => {
    const base = fixture();
    const proposal = propose(
      base,
      updateStyle(base, 'S2', { name: 'Spare 2' }, { newId: ROW }),
    );
    const rename = changeOf(proposal, 'style', 'S2', 'name');
    const clash = {
      ...proposal,
      changes: proposal.changes.map((c) =>
        c.id === rename.id ? { ...c, to: 'Base' } : c,
      ),
    };
    const accepted = acceptAll(base, clash);
    const result = validateAccepted(base, accepted);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain('style-duplicate-name');
  });

  it('a change to a style or pack that no longer exists is a problem, not a crash', () => {
    const base = fixture();
    const proposal = propose(base, afterEverything(base));
    const gone = { ...base, styles: base.styles?.filter((s) => s.id !== 'S0') ?? [] };
    const result = validateAccepted(gone, acceptAll(base, proposal));
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain('entity-missing');
  });
});

describe('comparing two proposals', () => {
  it('pairs the twin style and pack changes, and tells a different value apart', () => {
    const base = fixture();
    const first = propose(base, afterEverything(base), { id: 'P1' });
    const second = propose(base, afterEverything(base), { id: 'P2' });
    const same = compareProposals(first, second);
    for (const c of first.changes) expect(same.get(c.id)).toBe('same');
    const other = propose(
      base,
      updateStyle(base, 'S0', { name: 'Elsewhere' }, { newId: ROW }),
      { id: 'P3' },
    );
    const compared = compareProposals(first, other);
    expect(compared.get(changeOf(first, 'style', 'S0', 'name').id)).toBe('different');
    expect(compared.get(changeOf(first, 'iconPack', 'brand', 'name').id)).toBe('missing');
  });

  it('twin created styles pair by their type and name even when the ids differ', () => {
    const base = chipProject();
    // Created in the proposal: `base` is the project after.
    const first = propose(base, addStyle(base, 'SX', { tint: '#123456' }, 'Fresh'), {
      id: 'P1',
    });
    const second = propose(base, addStyle(base, 'SY', { tint: '#123456' }, 'Fresh'), {
      id: 'P2',
    });
    const compared = compareProposals(first, second);
    expect(compared.get(changeOf(first, 'style', 'SX', null).id)).toBe('same');
  });
});

describe('patching directly', () => {
  it('applies a creation before the annotation that cites it, whatever the change order', () => {
    const base = fixture();
    const after = afterEverything(base);
    const proposal = propose(base, after);
    const reversed = [...proposal.changes].reverse();
    expect(patchProject(base, reversed).project).toEqual(after);
  });
});
