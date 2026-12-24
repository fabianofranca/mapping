import { beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import {
  addBackgroundContainer,
  addLayer,
  changeType,
  createArrow,
  createMarking,
  createMirror,
  approximateMeasurer,
  linkVariant,
  renameMarking,
  setContainerClass,
  setMarkingParent,
  setBackgroundContainer,
  setContainerDensity,
  setMarkingAnchor,
  setMarkingDecorative,
  snapToAnchor,
  unlinkVariant,
  setContainerDirection,
  setProjectDirection,
  setProjectDrawingMode,
  INSTANCE_LABEL_MAX,
  type Change,
  type JsonValue,
  type Project,
  type Proposal,
} from '../../src/model';
import {
  changePerspectiveName,
  changeSummary,
  changeTitle,
  droppedChangeSummary,
  entityName,
  markingName,
} from '../../src/ui/review/changeText';
import { emptyProject, sampleProject } from '../model/fixtures';
import { propose } from '../model/proposalFixtures';
import {
  addObservation,
  addStructured,
  structureBase,
  structureCatalog,
} from '../support/structureLibrary';
import { cadastroProject, loadExample } from '../model/specFixtures';
import { pagesProject } from '../store/pageHarness';

// Stage 6 (6.4), finding 6: the type name of a created annotation has the same casing in the
// list ("Annotation Button created") and in Details, even when the annotation is not in the
// "how it would look" (rejected) and the title comes from the change itself.

function created(to: JsonValue): Change {
  return {
    id: 'C1',
    kind: 'create',
    entity: 'annotation',
    entityId: 'NOVA',
    imageId: null,
    markingId: null,
    field: null,
    from: null,
    to,
  };
}

// pt-BR kept: shared fixture data asserted by tests/model, tests/components (marking names of sampleProject)
const PORTA = 'Porta';
const ARROW_NAME = `${PORTA} → Maçaneta`;

const proposalOf = (changes: readonly Change[]) => ({ changes }) as unknown as Proposal;

describe('changeTitle: type name', () => {
  const button = created({ name: null, type: { specId: 'sdui', typeId: 'button' } });

  it('uses the type name from the project specialization, not the id', () => {
    const names = {
      current: cadastroProject(),
      preview: null,
      proposal: proposalOf([button]),
    };
    expect(changeTitle(names, button)).toContain('Button');
    expect(changeTitle(names, button)).not.toContain('button');
  });

  it('in a new import, finds the name in the specialization the proposal applies', () => {
    const spec: Change = {
      ...created({
        id: 'sdui',
        version: 2,
        spec: loadExample('sdui') as unknown as JsonValue,
      }),
      id: 'C0',
      entity: 'specialization',
      entityId: 'sdui',
    };
    const names = {
      current: emptyProject(),
      preview: null,
      proposal: proposalOf([spec, button]),
    };
    expect(changeTitle(names, button)).toContain('Button');
    expect(changeTitle(names, button)).not.toContain('button');
  });
});

// Arrow (ME4): its name, otherwise "Source → Target" by the names of the markings at the ends.
describe('changeTitle: arrow', () => {
  const base = sampleProject();
  const named = createArrow(base, { id: 'R1', from: 'M1', to: 'M2', name: 'opens' });
  const plain = createArrow(base, { id: 'R2', from: 'M1', to: 'M2' });

  it('uses the arrow name', () => {
    const proposal = propose(base, named);
    const c = proposal.changes[0]!;
    const title = changeTitle({ current: base, preview: named, proposal }, c);
    expect(title).toContain('opens');
    expect(title).toContain(t('review.entity.arrow'));
  });

  it('with no name, uses the markings at the ends, with the arrow still only in the proposal', () => {
    const proposal = propose(base, plain);
    const c = proposal.changes[0]!;
    // Without the preview, the name comes from the creation record (`to`) and from the marking names.
    const title = changeTitle({ current: base, preview: null, proposal }, c);
    expect(title).toContain(ARROW_NAME);
  });

  it('the review item that is an arrow has its name', () => {
    const proposal = propose(base, plain);
    expect(markingName({ current: base, preview: plain, proposal }, 'R2')).toBe(
      ARROW_NAME,
    );
    expect(markingName({ current: base, preview: null, proposal }, 'R2')).toBe(
      ARROW_NAME,
    );
    // The marking goes by its own name.
    expect(markingName({ current: base, preview: null, proposal }, 'M1')).toBe(PORTA);
  });

  it('the removal of the arrow uses the earlier record', () => {
    const proposal = propose(plain, base);
    const c = proposal.changes[0]!;
    expect(changeTitle({ current: plain, preview: base, proposal }, c)).toContain(
      ARROW_NAME,
    );
  });
});

describe('droppedChangeSummary: summary of the withdrawn change', () => {
  it('shows the type of the created annotation, which is no longer in the proposal', () => {
    const button = created({ name: null, type: { specId: 'sdui', typeId: 'button' } });
    // The change was withdrawn: the proposal no longer has it in `changes`.
    const names = { current: cadastroProject(), preview: null, proposal: proposalOf([]) };
    const summary = droppedChangeSummary(names, button);
    expect(summary).toContain('Button');
    expect(summary).not.toContain(t('annotation.unnamed'));
  });
});

describe('changeTitle: fitting to the content (MC3, decision 18 of #898)', () => {
  it('the rectangle change that fit_marking generates is the usual Position, of the moved type', () => {
    const rect: Change = {
      id: 'C1',
      kind: 'update',
      entity: 'marking',
      entityId: 'M1',
      imageId: 'I1',
      markingId: 'M1',
      field: 'rect',
      from: { x: 20, y: 20, width: 120, height: 40 },
      to: { x: 20, y: 20, width: 120, height: 96 },
    };
    const names = {
      current: sampleProject(),
      preview: null,
      proposal: proposalOf([rect]),
    };
    expect(changeType(rect)).toBe('moved');
    expect(changeTitle(names, rect)).toBe(t('review.field.rect'));
  });
});

describe('changeTitle and changeSummary: the container density (D2, decision 7 of #1085)', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const base = addBackgroundContainer(emptyProject(), {
    id: 'c1',
    width: 1080,
    height: 2400,
    background: '#FFFFFF',
  });
  const summaryOf = (before: typeof base, after: typeof base) => {
    const proposal = propose(before, after);
    const change = proposal.changes.find((c) => c.field === 'density');
    if (!change) throw new Error('no density change');
    const names = { current: before, preview: null, proposal };
    return `${changeTitle(names, change)}: ${changeSummary(names, change)}`;
  };

  it('a proposal with update_container density shows "Density: 1 → 3"', () => {
    expect(summaryOf(base, setContainerDensity(base, 'c1', 3))).toBe('Density: 1 → 3');
  });

  it('going back to 1 (null) shows "3 → 1", and a fractional value uses the locale separator', () => {
    const fixed = setContainerDensity(base, 'c1', 3);
    expect(summaryOf(fixed, base)).toBe('Density: 3 → 1');
    expect(summaryOf(base, setContainerDensity(base, 'c1', 2.5))).toBe(
      'Density: 1 → 2.5',
    );
    locale.value = 'pt-BR';
    // pt-BR kept: the decimal separator of the locale is the object of this assertion
    expect(summaryOf(base, setContainerDensity(base, 'c1', 2.5))).toBe(
      'Densidade: 1 → 2,5',
    );
  });
});

describe('changeTitle and changeSummary: the reading direction (R2 of stage #1096)', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const base = addBackgroundContainer(emptyProject(), {
    id: 'c1',
    width: 1080,
    height: 2400,
    background: '#FFFFFF',
  });
  const summaryOf = (before: typeof base, after: typeof base, entity: string) => {
    const proposal = propose(before, after);
    const change = proposal.changes.find(
      (c) => c.entity === entity && (entity === 'project' || c.field === 'direction'),
    );
    if (!change) throw new Error('no direction change');
    const names = { current: before, preview: null, proposal };
    const summary = changeSummary(names, change);
    return entity === 'project' ? summary : `${changeTitle(names, change)}: ${summary}`;
  };

  it('the container that fixes rtl shows "Direction: Follows the project → right to left"', () => {
    expect(summaryOf(base, setContainerDirection(base, 'c1', 'rtl'), 'image')).toBe(
      'Direction: Follows the project → right to left',
    );
  });

  it('going back to following the project shows the text of "Follows the project"', () => {
    const fixed = setContainerDirection(base, 'c1', 'rtl');
    expect(summaryOf(fixed, base, 'image')).toBe(
      'Direction: right to left → Follows the project',
    );
  });

  it('the project direction appears in the project change, with the "Direction" field', () => {
    const empty = t('review.value.empty');
    expect(summaryOf(base, setProjectDirection(base, 'rtl'), 'project')).toBe(
      `${empty} → Direction: right to left`,
    );
  });

  it('changing only the mode in an rtl project keeps the direction on both sides', () => {
    const rtl = setProjectDirection(base, 'rtl');
    expect(summaryOf(rtl, setProjectDrawingMode(rtl, { mode: 'dark' }), 'project')).toBe(
      'Direction: right to left → mode: dark · Direction: right to left',
    );
  });

  it('the field and the values come from t(), in en-US and in pt-BR', () => {
    locale.value = 'en-US';
    expect(summaryOf(base, setContainerDirection(base, 'c1', 'rtl'), 'image')).toBe(
      'Direction: Follows the project → right to left',
    );
    locale.value = 'pt-BR';
    // pt-BR kept: the Portuguese field and values are the object of this assertion
    expect(summaryOf(base, setContainerDirection(base, 'c1', 'rtl'), 'image')).toBe(
      'Direção: Segue o projeto → direita para a esquerda',
    );
  });
});

describe('changeTitle and changeSummary: the marking anchor (R3 of stage #1096)', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const base = createMarking(
    createMarking(
      addBackgroundContainer(emptyProject(), {
        id: 'c1',
        width: 400,
        height: 400,
        background: '#FFFFFF',
      }),
      {
        id: 'T',
        containerId: 'c1',
        name: 'Button',
        rect: { x: 100, y: 100, width: 80, height: 30 },
      },
    ),
    {
      id: 'B',
      containerId: 'c1',
      name: 'Hint',
      rect: { x: 300, y: 10, width: 60, height: 20 },
    },
  );
  const summaryOf = (before: typeof base, after: typeof base, field = 'anchor') => {
    const proposal = propose(before, after);
    const change = proposal.changes.find((c) => c.field === field);
    if (!change) throw new Error(`no ${field} change`);
    const names = { current: before, preview: null, proposal };
    return `${changeTitle(names, change)}: ${changeSummary(names, change)}`;
  };

  it('anchoring shows "Anchor: … → side/alignment of <anchor name>"', () => {
    const anchored = setMarkingAnchor(base, 'B', {
      to: 'T',
      side: 'top',
      align: 'start',
    });
    expect(summaryOf(base, anchored)).toBe(
      `Anchor: ${t('review.value.empty')} → top/start of Button`,
    );
  });

  it('a corner alignment reads "end corner" (and pt-BR "canto do fim")', () => {
    const anchored = setMarkingAnchor(base, 'B', {
      to: 'T',
      side: 'top',
      align: 'corner-end',
    });
    expect(summaryOf(base, anchored)).toBe(
      `Anchor: ${t('review.value.empty')} → top/end corner of Button`,
    );
    locale.value = 'pt-BR';
    expect(summaryOf(base, anchored)).toContain('canto do fim');
  });

  it('what the anchor does not say appears as "default" and removing the anchor goes back to empty', () => {
    const anchored = setMarkingAnchor(base, 'B', { to: 'T' });
    expect(summaryOf(base, anchored)).toBe(
      `Anchor: ${t('review.value.empty')} → default/default of Button`,
    );
    expect(summaryOf(anchored, base)).toBe(
      `Anchor: default/default of Button → ${t('review.value.empty')}`,
    );
  });

  it('the field and the values come from t(), in en-US and in pt-BR', () => {
    locale.value = 'en-US';
    const anchored = setMarkingAnchor(base, 'B', {
      to: 'T',
      side: 'end',
      align: 'center',
    });
    expect(summaryOf(base, anchored)).toBe(
      `Anchor: ${t('review.value.empty')} → end/center of Button`,
    );
    locale.value = 'pt-BR';
    const topStart = setMarkingAnchor(base, 'B', {
      to: 'T',
      side: 'top',
      align: 'start',
    });
    // pt-BR kept: the Portuguese field and values are the object of this assertion
    expect(summaryOf(base, topStart)).toBe(
      `Âncora: ${t('review.value.empty')} → acima/início de Button`,
    );
  });

  it('snap_to_anchor is the usual Position, of the moved type', () => {
    const anchored = setMarkingAnchor(base, 'B', { to: 'T', side: 'bottom' });
    const proposal = propose(anchored, snapToAnchor(anchored, 'B').project);
    const rect = proposal.changes.find((c) => c.field === 'rect')!;
    expect(changeType(rect)).toBe('moved');
    expect(changeTitle({ current: anchored, preview: null, proposal }, rect)).toBe(
      t('review.field.rect'),
    );
  });
});

describe('changeTitle and changeSummary: the container classes (decision 13 of #1901)', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const withSpecs = (p: Project): Project => ({
    ...p,
    specializations: [
      {
        id: 'ds',
        version: 1,
        file: 'specs/ds.json',
        spec: {
          format: 'mapping-spec' as const,
          formatVersion: 21,
          id: 'ds',
          name: 'DS',
          version: 1,
          layers: [],
          containerClasses: [
            {
              id: 'platform',
              name: 'Platform',
              classes: [
                { id: 'android', name: 'Android' },
                { id: 'ios', name: 'iOS' },
              ],
            },
            {
              id: 'form',
              name: 'Form factor',
              classes: [
                { id: 'phone', name: 'Phone' },
                { id: 'tablet', name: 'Tablet' },
              ],
            },
          ],
        },
      },
    ],
  });
  const base = withSpecs(
    addBackgroundContainer(emptyProject(), {
      id: 'c1',
      width: 1080,
      height: 2400,
      background: '#FFFFFF',
    }),
  );
  const summaryOf = (before: typeof base, after: typeof base) => {
    const proposal = propose(before, after);
    const change = proposal.changes.find((c) => c.field === 'classes');
    if (!change) throw new Error('no classes change');
    const names = { current: before, preview: null, proposal };
    return `${changeTitle(names, change)}: ${changeSummary(names, change)}`;
  };

  it('shows the set and class names, not the ids', () => {
    const after = setContainerClass(
      setContainerClass(base, 'c1', 'platform', 'android'),
      'c1',
      'form',
      'tablet',
    );
    expect(summaryOf(base, after)).toBe(
      'Classes: (empty) → Platform: Android, Form factor: Tablet',
    );
  });

  it('removing the choice shows the names on the left and (empty) on the right', () => {
    const fixed = setContainerClass(base, 'c1', 'platform', 'ios');
    expect(summaryOf(fixed, base)).toBe('Classes: Platform: iOS → (empty)');
  });

  it('an undeclared set or class shows its id', () => {
    const after = setContainerClass(base, 'c1', 'gone', 'x');
    expect(summaryOf(base, after)).toBe('Classes: (empty) → gone: x');
  });

  it('the pt-BR text uses the pt-BR labels', () => {
    locale.value = 'pt-BR';
    const after = setContainerClass(base, 'c1', 'platform', 'android');
    expect(summaryOf(base, after)).toMatch(/^Classes: .* → Platform: Android$/);
  });
});

describe('changeTitle and changeSummary: the background token (stage #1900, NV4, decision 27)', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const base = addBackgroundContainer(emptyProject(), {
    id: 'c1',
    width: 1080,
    height: 2400,
    background: '#FFFFFF',
  });
  const summaryOf = (before: typeof base, after: typeof base) => {
    const proposal = propose(before, after);
    const change = proposal.changes.find((c) => c.field === 'background');
    if (!change) throw new Error('no background change');
    const names = { current: before, preview: null, proposal };
    return `${changeTitle(names, change)}: ${changeSummary(names, change)}`;
  };

  it('a change to a token shows "token <name>" and a change back shows the color', () => {
    const tokened = setBackgroundContainer(base, 'c1', {
      background: { $token: 'surface' },
    });
    expect(summaryOf(base, tokened)).toBe('Background color: #FFFFFF → token surface');
    expect(summaryOf(tokened, base)).toBe('Background color: token surface → #FFFFFF');
  });

  it('the creation of a container with a token shows its default name and the token form', () => {
    const created = addBackgroundContainer(emptyProject(), {
      id: 'c2',
      width: 100,
      height: 100,
      background: { $token: 'surface' },
    });
    const proposal = propose(emptyProject(), created);
    const change = proposal.changes.find(
      (c) => c.entity === 'image' && c.kind === 'create',
    );
    if (!change) throw new Error('no creation');
    const names = { current: emptyProject(), preview: null, proposal };
    expect(changeSummary(names, change)).toContain(t('image.containerUntitled'));
  });
});

describe('changeTitle and changeSummary: the marking decorative field (stage #2826, DM2)', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const base = createMarking(
    addBackgroundContainer(emptyProject(), {
      id: 'c1',
      width: 400,
      height: 400,
      background: '#FFFFFF',
    }),
    { id: 'F', containerId: 'c1', rect: { x: 10, y: 10, width: 300, height: 200 } },
  );
  const textOf = (before: typeof base, after: typeof base) => {
    const proposal = propose(before, after);
    const change = proposal.changes.find((c) => c.field === 'decorative');
    if (!change) throw new Error('no decorative change');
    const names = { current: before, preview: null, proposal };
    return `${changeTitle(names, change)}: ${changeSummary(names, change)}`;
  };

  it('turning it on shows "Decorative: no → yes" and off shows the way back', () => {
    const decorative = setMarkingDecorative(base, 'F', true);
    expect(textOf(base, decorative)).toBe('Decorative: no → yes');
    expect(textOf(decorative, base)).toBe('Decorative: yes → no');
  });

  it('in pt-BR the label is "Decorativa"', () => {
    locale.value = 'pt-BR';
    // pt-BR kept: the Portuguese field and values are the object of this assertion
    expect(textOf(base, setMarkingDecorative(base, 'F', true))).toBe(
      'Decorativa: não → sim',
    );
  });
});

describe('changeTitle and changeSummary: the variants (decision 9 of #2034)', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const named = ['Compact', 'Expanded', 'Medium'].reduce(
    (p, name, i) =>
      addBackgroundContainer(p, {
        id: `c${i + 1}`,
        name,
        width: 400,
        height: 300,
        background: '#FFFFFF',
      }),
    emptyProject(),
  );
  const changesOf = (before: Project, after: Project) => {
    const proposal = propose(before, after);
    const names = { current: before, preview: null, proposal };
    return proposal.changes
      .filter((c) => c.field === 'variantGroup')
      .map((c) => `${c.entityId}|${changeTitle(names, c)}: ${changeSummary(names, c)}`);
  };

  it('shows the names of the other containers of the group, never the id', () => {
    const lines = changesOf(named, linkVariant(named, 'c1', 'c2'));
    expect(lines).toEqual([
      'c1|Variants: No variants → Variant of: Expanded',
      'c2|Variants: No variants → Variant of: Compact',
    ]);
  });

  it('a third container lists the other two, in project order', () => {
    const linked = linkVariant(named, 'c1', 'c2');
    const lines = changesOf(linked, linkVariant(linked, 'c3', 'c1'));
    expect(lines).toEqual(['c3|Variants: No variants → Variant of: Compact, Expanded']);
  });

  it('removing the link shows the names before and "No variants" after', () => {
    const linked = linkVariant(named, 'c1', 'c2');
    expect(changesOf(linked, unlinkVariant(linked, 'c1'))).toEqual([
      'c1|Variants: Variant of: Expanded → No variants',
      'c2|Variants: Variant of: Compact → No variants',
    ]);
  });

  describe('a container leaves the group and another one joins it in the same proposal', () => {
    // c1 and c2 share the group; the proposal takes c2 out and puts c3 in (the group id is kept).
    const linked = linkVariant(named, 'c1', 'c2');
    const group = linked.containers[0]?.variantGroup ?? '';
    const swapped: Project = {
      ...linked,
      containers: linked.containers.map((c) => {
        if (c.id === 'c2') return { ...c, variantGroup: undefined };
        return c.id === 'c3' ? { ...c, variantGroup: group } : c;
      }),
    };
    const lines = (preview: Project | null) => {
      const proposal = propose(linked, swapped);
      const names = { current: linked, preview, proposal };
      return proposal.changes
        .filter((c) => c.field === 'variantGroup')
        .map((c) => `${c.entityId}|${changeSummary(names, c)}`);
    };

    it.each([
      ['without the preview', null],
      ['with the preview', swapped],
    ])('lists who is in the group before and after, %s', (_label, preview) => {
      expect(lines(preview)).toEqual([
        'c2|Variant of: Compact → No variants',
        'c3|No variants → Variant of: Compact',
      ]);
    });
  });

  describe('the rejected changes of the proposal do not count (decision 7 of #3113)', () => {
    const reject = (proposal: Proposal, changeId: string): Proposal => ({
      ...proposal,
      decisions: { ...proposal.decisions, [changeId]: { state: 'rejected', at: 'now' } },
    });

    describe('a rejected unlink', () => {
      // c1 and c2 share a group; the proposal links c3 to it and unlinks c2, and the unlink is rejected.
      const linked = linkVariant(named, 'c1', 'c2');
      const group = linked.containers[0]?.variantGroup ?? '';
      const after: Project = {
        ...linked,
        containers: linked.containers.map((c) => {
          if (c.id === 'c2') return { ...c, variantGroup: undefined };
          return c.id === 'c3' ? { ...c, variantGroup: group } : c;
        }),
      };
      const accepted: Project = {
        ...linked,
        containers: linked.containers.map((c) =>
          c.id === 'c3' ? { ...c, variantGroup: group } : c,
        ),
      };
      it.each([
        ['without the preview', null],
        ['with the preview', accepted],
      ])('the new container still lists the member, %s', (_label, preview) => {
        const proposal = propose(linked, after);
        const unlink = proposal.changes.find(
          (c) => c.entityId === 'c2' && c.field === 'variantGroup',
        );
        const join = proposal.changes.find(
          (c) => c.entityId === 'c3' && c.field === 'variantGroup',
        );
        if (!unlink || !join) throw new Error('missing change');
        const names = { current: linked, preview, proposal: reject(proposal, unlink.id) };
        expect(changeSummary(names, join)).toBe(
          'No variants → Variant of: Compact, Expanded',
        );
      });
    });

    describe('a rejected linked creation', () => {
      const base = addBackgroundContainer(emptyProject(), {
        id: 'n1',
        name: 'Compact',
        width: 400,
        height: 300,
        background: '#FFFFFF',
      });
      const withNew = (ids: readonly string[]): Project =>
        ids.reduce(
          (p, id) =>
            linkVariant(
              addBackgroundContainer(p, {
                id,
                name: id === 'n2' ? 'Medium' : 'Wide',
                width: 400,
                height: 300,
                background: '#FFFFFF',
              }),
              id,
              'n1',
            ),
          base,
        );
      const both = withNew(['n2', 'n3']);
      const only = withNew(['n2']);
      it.each([
        ['without the preview', null],
        ['with the preview', only],
      ])('the rejected container leaves the list, %s', (_label, preview) => {
        const proposal = propose(base, both);
        const rejected = proposal.changes.find(
          (c) => c.entityId === 'n3' && c.kind === 'create',
        );
        const kept = proposal.changes.find(
          (c) => c.entityId === 'n2' && c.kind === 'create',
        );
        if (!rejected || !kept) throw new Error('missing change');
        const names = { current: base, preview, proposal: reject(proposal, rejected.id) };
        expect(changeSummary(names, kept)).toBe(
          'Medium · 400 × 300 px · Variant of: Compact',
        );
      });
    });
  });

  describe('containers created already linked (add_container with variantOf)', () => {
    const created = (() => {
      const first = addBackgroundContainer(emptyProject(), {
        id: 'n1',
        name: 'Compact',
        width: 400,
        height: 300,
        background: '#FFFFFF',
      });
      const second = addBackgroundContainer(first, {
        id: 'n2',
        name: 'Expanded',
        width: 400,
        height: 300,
        background: '#FFFFFF',
      });
      return linkVariant(second, 'n1', 'n2');
    })();
    const lines = (preview: Project | null) => {
      const proposal = propose(emptyProject(), created);
      const names = { current: emptyProject(), preview, proposal };
      return proposal.changes
        .filter((c) => c.entity === 'image' && c.kind === 'create')
        .map((c) => `${c.entityId}|${changeSummary(names, c)}`);
    };

    it.each([
      ['without the preview', null],
      ['with the preview', created],
    ])('the creation row names the other container, %s', (_label, preview) => {
      expect(lines(preview)).toEqual([
        'n1|Compact · 400 × 300 px · Variant of: Expanded',
        'n2|Expanded · 400 × 300 px · Variant of: Compact',
      ]);
    });

    it('two created containers with an empty group (a hand-edited proposal) name no variant', () => {
      const two = addBackgroundContainer(
        addBackgroundContainer(emptyProject(), {
          id: 'e1',
          name: 'Compact',
          width: 400,
          height: 300,
          background: '#FFFFFF',
        }),
        { id: 'e2', name: 'Expanded', width: 400, height: 300, background: '#FFFFFF' },
      );
      const proposal = propose(emptyProject(), two);
      const edited = {
        ...proposal,
        changes: proposal.changes.map((c) =>
          c.entity === 'image' && c.kind === 'create'
            ? { ...c, to: { ...(c.to as Record<string, JsonValue>), variantGroup: '' } }
            : c,
        ),
      } as Proposal;
      const names = { current: emptyProject(), preview: null, proposal: edited };
      const texts = edited.changes
        .filter((c) => c.entity === 'image' && c.kind === 'create')
        .map((c) => changeSummary(names, c));
      expect(texts).toHaveLength(2);
      for (const text of texts) expect(text).not.toContain('Variant of');
    });
  });

  it('the pt-BR text uses the pt-BR labels', () => {
    locale.value = 'pt-BR';
    const [line] = changesOf(named, linkVariant(named, 'c1', 'c2'));
    expect(line).toBe('c1|Variantes: Sem variantes → Variante de: Expanded');
  });
});

describe('changeTitle and changeSummary: the stored parent (stage #3087, MS5)', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const base = (() => {
    let p = addObservation(structureBase, 'Area', {
      x: 10,
      y: 10,
      width: 900,
      height: 700,
    });
    p = addStructured(p, 'P', 'panel', { center: { x: 300, y: 200 } });
    p = addStructured(p, 'T1', 'tile', { center: { x: 700, y: 500 } });
    p = renameMarking(p, 'P', 'Panel');
    return setMarkingParent(p, structureCatalog, approximateMeasurer, 'T1', null);
  })();
  const into = (parent: string | null, slot?: string): Project =>
    setMarkingParent(
      base,
      structureCatalog,
      approximateMeasurer,
      'T1',
      parent === null ? null : { parentId: parent, ...(slot ? { slot } : {}) },
    );
  const line = (before: Project, after: Project): string => {
    const proposal = propose(before, after);
    const change = proposal.changes.find((c) => c.field === 'parent');
    if (!change) throw new Error('no parent change');
    const names = { current: before, preview: null, proposal };
    return `${changeTitle(names, change)}: ${changeSummary(names, change)}`;
  };

  it('shows "Parent: None → <name> · <slot>" and the way back', () => {
    const inLeft = into('P', 'left');
    expect(line(base, inLeft)).toBe('Parent: None → Panel · left');
    expect(line(inLeft, base)).toBe('Parent: Panel · left → None');
  });

  it('a parent without a slot (an observation marking) shows only its name', () => {
    const inArea = renameMarking(base, 'Area', 'Screen');
    const after = setMarkingParent(inArea, structureCatalog, approximateMeasurer, 'T1', {
      parentId: 'Area',
    });
    expect(line(inArea, after)).toBe('Parent: None → Screen');
  });

  it('the field and the values come from t(), in en-US and in pt-BR', () => {
    const inLeft = into('P', 'left');
    locale.value = 'pt-BR';
    expect(line(base, inLeft)).toBe('Pai: Nenhum → Panel · left');
    expect(t('review.field.parent')).toBe('Pai');
  });
});

// Stage #2802 (PP5, decision 16): the six texts of a perspective change, whole numbers.
describe('perspective changes', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });
  const base = pagesProject();
  const change = (over: Partial<Change>): Change => ({
    id: 'C1',
    kind: 'update',
    entity: 'perspective',
    entityId: 'V',
    imageId: null,
    markingId: null,
    field: null,
    from: null,
    to: null,
    ...over,
  });
  const line = (c: Change): string => {
    const names = { current: base, preview: null, proposal: proposalOf([c]) };
    return [changeTitle(names, c), changeSummary(names, c)].filter(Boolean).join(' | ');
  };
  const cases: readonly [string, Partial<Change>, string, string][] = [
    [
      'creation',
      { kind: 'create', entityId: 'N', to: { id: 'N', name: 'Mobile' } },
      'Perspective “Mobile”: created',
      'Perspectiva “Mobile”: criada',
    ],
    [
      'removal',
      { kind: 'remove', entityId: 'W', from: { id: 'W', name: 'Only I2', items: [] } },
      'Perspective “Only I2”: deleted',
      'Perspectiva “Only I2”: excluída',
    ],
    [
      'rename',
      { field: 'name', from: 'View', to: 'Renamed' },
      'Name: View → Renamed',
      'Nome: View → Renamed',
    ],
    [
      'send',
      { field: 'items.I2', imageId: 'I2', from: null, to: { x: 10.4, y: 20.6 } },
      'Enters “View” at (10, 21)',
      'Entra em “View” em (10, 21)',
    ],
    [
      'leave',
      { field: 'items.I1', imageId: 'I1', from: { x: 0, y: 0 }, to: null },
      'Leaves “View”',
      'Sai de “View”',
    ],
    [
      'move',
      {
        field: 'items.I1',
        imageId: 'I1',
        from: { x: 0, y: 0 },
        to: { x: 30.2, y: 40 },
      },
      'In “View”: (0, 0) → (30, 40)',
      'Em “View”: (0, 0) → (30, 40)',
    ],
  ];
  it.each(cases)('%s reads as decision 16 says (en-US)', (_n, over, en) => {
    expect(line(change(over))).toBe(en);
  });
  it.each(cases)('%s reads as decision 16 says (pt-BR)', (_n, over, _en, pt) => {
    locale.value = 'pt-BR';
    expect(line(change(over))).toBe(pt);
  });

  it('the row tells its perspective by name, from the project or from the change', () => {
    const names = { current: base, preview: null, proposal: proposalOf([]) };
    expect(changePerspectiveName(names, change({}))).toBe('View');
    const made = change({
      kind: 'create',
      entityId: 'N',
      to: { id: 'N', name: 'Mobile' },
    });
    expect(changePerspectiveName({ ...names, proposal: proposalOf([made]) }, made)).toBe(
      'Mobile',
    );
    expect(changePerspectiveName(names, created({}))).toBeNull();
  });

  it('an item kept as ours names its perspective by name, not by id (R65.8)', () => {
    const names = { current: base, preview: null, proposal: proposalOf([]) };
    expect(entityName(names, 'V')).toBe('View');
    expect(entityName(names, 'NOPE')).toBeNull();
  });
});

describe('changeTitle: a layer created by a rejected proposal (CL1 1.1)', () => {
  it('names the layer, never its id, when it is in neither the preview nor the current project', () => {
    locale.value = 'en-US';
    const before = emptyProject();
    const after = addLayer(before, { id: 'L2', name: 'Events', color: '#336699' });
    const proposal = propose(before, after);
    const created = proposal.changes.find(
      (c) => c.entity === 'layer' && c.field === null,
    );
    if (!created) throw new Error('no layer creation');
    const title = changeTitle({ current: before, preview: null, proposal }, created);
    expect(title).toContain('Events');
    expect(title).not.toContain('L2');
  });
});

// Stage #5229 (RV2), D22: a tag's summary names its set by the field label ("Tags"), never the set id.
describe('changeSummary: the tag set label (stage #5229, RV2, D22)', () => {
  it('names the set by its field label, not by the set id', () => {
    const project = {
      specializations: [
        {
          id: 'notes',
          spec: {
            layers: [
              {
                id: 'L',
                annotationTypes: [
                  {
                    id: 'note',
                    fields: [
                      { key: 'topics', label: 'Tags', type: 'tagSet', set: 'topics' },
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
    } as unknown as Project;
    const change: Change = {
      id: 'C1',
      kind: 'create',
      entity: 'tag',
      entityId: 'T1',
      imageId: null,
      markingId: null,
      field: null,
      from: null,
      to: { name: 'urgent', set: 'topics' },
    };
    const names = { current: project, preview: project, proposal: proposalOf([change]) };
    const summary = changeSummary(names, change);
    expect(summary).toContain('Tags');
    expect(summary).not.toContain('topics');
  });
});

// Stage #5499 (P1): an unnamed component instance that a proposal creates, rejects or removes reads
// `<Type> · <label>` (or `<Type>`), as `markingLabel` does, never "Unnamed marking".
describe('review names of unnamed instances (stage #5499, P1)', () => {
  const baseProject = {
    ...emptyProject(),
    specializations: [
      {
        id: 'm3',
        spec: {
          id: 'm3',
          name: 'M3',
          layers: [
            {
              id: 'L',
              annotationTypes: [
                {
                  id: 'button',
                  name: 'Button',
                  labelField: 'label',
                  component: 'button',
                  fields: [{ key: 'label', label: 'Label', type: 'text' }],
                },
              ],
            },
          ],
        },
      },
    ],
  } as unknown as Project;

  const markingCreation = (id: string, name: string | null = null): Change => ({
    id: `C-${id}`,
    kind: 'create',
    entity: 'marking',
    entityId: id,
    imageId: null,
    markingId: id,
    field: null,
    from: null,
    to: {
      id,
      name,
      containerId: 'I1',
      rect: { x: 16, y: 600, width: 120, height: 40 },
    },
  });
  const annotationCreation = (markingId: string, values: JsonValue): Change => ({
    id: `C-A-${markingId}`,
    kind: 'create',
    entity: 'annotation',
    entityId: `A-${markingId}`,
    imageId: null,
    markingId,
    field: null,
    from: null,
    to: {
      markingId,
      name: null,
      type: { specId: 'm3', typeId: 'button' },
      values,
    },
  });
  const namesOf = (changes: Change[], current: Project = baseProject) => ({
    current,
    preview: null,
    proposal: proposalOf(changes),
  });

  beforeEach(() => {
    locale.value = 'en-US';
  });

  it('(a) reads Type · label for an undecided creation, in the name and the summary', () => {
    const c = markingCreation('M1');
    const names = namesOf([c, annotationCreation('M1', { label: 'Entrar' })]);
    expect(markingName(names, 'M1')).toBe('Button · Entrar');
    expect(changeSummary(names, c)).toMatch(/^Button · Entrar · /);
  });

  it('(b) keeps the name when the creation is rejected (it is in no project)', () => {
    const c = markingCreation('M1');
    const names = namesOf([c, annotationCreation('M1', { label: 'Entrar' })]);
    const rejected = {
      ...names,
      proposal: {
        ...names.proposal,
        decisions: {
          'C-M1': { state: 'rejected' },
          'C-A-M1': { state: 'rejected' },
        },
      },
    } as unknown as typeof names;
    expect(markingName(rejected, 'M1')).toBe('Button · Entrar');
    expect(changeSummary(rejected, c)).toMatch(/^Button · Entrar · /);
  });

  it('(b2) keeps the instance name on the annotation of a rejected creation (CL1 2)', () => {
    const names = namesOf([
      markingCreation('M1'),
      annotationCreation('M1', { label: 'Sair' }),
    ]);
    const rejected = {
      ...names,
      proposal: {
        ...names.proposal,
        decisions: { 'C-M1': { state: 'rejected' }, 'C-A-M1': { state: 'rejected' } },
      },
    } as unknown as typeof names;
    const created = rejected.proposal.changes.find((c) => c.id === 'C-A-M1');
    if (!created) throw new Error('missing change');
    expect(changeSummary(names, created)).toMatch(/^Button · Sair/);
    expect(changeSummary(rejected, created)).toMatch(/^Button · Sair/);
  });

  it('(c) reads the type alone when the label is empty', () => {
    const names = namesOf([
      markingCreation('M1'),
      annotationCreation('M1', { label: '' }),
    ]);
    expect(markingName(names, 'M1')).toBe('Button');
  });

  it('(d) cuts a label over INSTANCE_LABEL_MAX with an ellipsis', () => {
    const names = namesOf([
      markingCreation('M1'),
      annotationCreation('M1', { label: 'x'.repeat(INSTANCE_LABEL_MAX + 10) }),
    ]);
    expect(markingName(names, 'M1')).toBe(
      `Button · ${'x'.repeat(INSTANCE_LABEL_MAX - 1)}…`,
    );
  });

  it('(e) a named marking keeps its name; one with no component annotation stays unnamed', () => {
    const named = namesOf([
      markingCreation('M1', 'Login'),
      annotationCreation('M1', { label: 'Entrar' }),
    ]);
    expect(changeSummary(named, markingCreation('M1', 'Login'))).toMatch(/^Login · /);
    const plain = namesOf([markingCreation('M2')]);
    expect(markingName(plain, 'M2')).toBe('Unnamed marking');
    expect(changeSummary(plain, markingCreation('M2'))).toMatch(/^Unnamed marking · /);
  });

  it('(f) entityName of a rejected unnamed instance creation reads Type · label', () => {
    const names = namesOf([
      markingCreation('M1'),
      annotationCreation('M1', { label: 'Entrar' }),
    ]);
    expect(entityName(names, 'M1')).toBe('Button · Entrar');
  });
});

// A changed object field (R111, #4557): the summary reads the inner values that differ, not the JSON of the object.
describe('changeSummary: an object value', () => {
  const variant = (url: string, note: string) => ({
    kind: 'photo',
    category: 'person',
    label: 'A label long enough to push the change past the cut',
    url,
    meta: { note },
  });
  const change: Change = {
    ...created(null),
    kind: 'update',
    field: 'values.variant',
    from: variant('images/avatar.png', 'a'),
    to: variant('images/other.png', 'b'),
  };
  const names = {
    current: emptyProject(),
    preview: null,
    proposal: proposalOf([change]),
  };

  it('shows only the inner values that differ, by their path', () => {
    expect(changeSummary(names, change)).toBe(
      'url: images/avatar.png · meta.note: a → url: images/other.png · meta.note: b',
    );
  });
});

describe('changeSummary: a created mirror (decision 20 of #5513)', () => {
  const original = addBackgroundContainer(emptyProject(), {
    id: 'c1',
    name: 'Home',
    width: 400,
    height: 300,
    background: '#FFFFFF',
  });
  const after = createMirror(original, 'c1', { id: 'm1' });
  const proposal = propose(original, after);
  const created = () => proposal.changes.find((c) => c.entityId === 'm1')!;

  it.each([
    ['en-US', 'Mirror of: Home'],
    ['pt-BR', 'Espelho de: Home'],
  ] as const)('names the original in %s, with or without the preview', (lang, line) => {
    locale.value = lang;
    for (const preview of [after, null]) {
      const names = { current: original, preview, proposal };
      expect(changeSummary(names, created())).toContain(line);
      expect(changeTitle(names, created())).not.toContain('m1');
    }
  });

  it('names an unnamed mirror that is in neither project', () => {
    locale.value = 'en-US';
    const names = { current: original, preview: null, proposal };
    expect(entityName(names, 'm1')).toBe(t('image.containerUntitled'));
  });
});
