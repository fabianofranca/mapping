import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addAnnotation,
  addLayer,
  applySpecialization,
  dropEmptiedLayers,
  removeAnnotation,
  removeEntry,
  removeLayer,
  removeMarking,
  renameLayer,
  renameMarking,
  setMarkingLocked,
  updateEntry,
  type Project,
  type Proposal,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ReviewDetails } from '../../../src/ui/review/ReviewDetails';
import { MarkingPanel } from '../../../src/ui/MarkingPanel';
import { ReviewPanel } from '../../../src/ui/review/ReviewPanel';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { idGen, loadExample } from '../../model/specFixtures';
import { richScenario } from '../../store/proposalHarness';
import {
  firstImport,
  openReviewHarness,
  renderInEditor,
  rv3FieldCell,
  rv3OpenField,
  type ReviewHarness,
} from './reviewHarness';

// Details in the review (phases 9.5 and 9.6, HANDOFF-REVIEW-DETAILS; stage #5229, RV3): image and
// item show the normal panel, read-only, over the project on view; a changed field is highlighted and
// a click on it shows the previous value and the field's decision; the item header decides the item.
// The decisions, creation, removal, notes, "Other changes" and navigation have their own
// files in this folder; here live the panel, the values and the keyboard toggle of a field.
// pt-BR kept: shared fixture data asserted by tests/model and tests/store (names from sampleProject, richScenario and firstImport: Porta, Fechadura, Lataria, Vidros, Amassado, gravidade, Formulário, Importação, Eventos)

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Opens the proposal, selects the level and mounts the review Details. */
async function showLevel(
  options: Parameters<typeof openReviewHarness>[0],
  target: Parameters<ReviewHarness['review']['select']>[0],
) {
  const h = await openReviewHarness(options);
  expect(h.review.open('P1').ok).toBe(true);
  act(() => h.review.select(target));
  renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
  return h;
}

/** The (disabled) text field with the label. */
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;

describe('Details in the review: the normal panel with the changed fields', () => {
  it('change: the field shows the proposed value; a click shows the previous one and the Current view follows', async () => {
    const { proposal } = richScenario();
    const h = await showLevel({ proposals: [proposal] }, { level: 'item', id: 'M1' });
    // The normal panel, read-only, with the value of the Proposed view.
    expect(field('Name').value).toBe('Porta dianteira');
    expect(field('Name').disabled).toBe(true);
    // Only the changed field is marked, and it starts closed: no panel, no dialog, no marker button.
    expect(document.querySelectorAll('.field-change')).toHaveLength(1);
    expect(rv3FieldCell().querySelector('.field-change')?.getAttribute('data-open')).toBe(
      'false',
    );
    expect(document.querySelector('.field-change-panel')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Previous value: Name' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(rv3FieldCell());
    const panel = rv3OpenField();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // The previous value (the project's current one), struck through.
    expect(panel.querySelector('.field-change-before del')?.textContent).toBe('Porta');
    // The popover-only lines are gone: no dialog, no Current / Proposed rows, no state line.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(panel.querySelector('dt')).toBeNull();
    expect(screen.queryByText('Decision: Undecided')).toBeNull();

    // Current view: the panel follows the project and the previous value is the same current one.
    act(() => h.review.setView('before'));
    expect(field('Name').value).toBe('Porta');
    expect(rv3OpenField().querySelector('.field-change-before del')?.textContent).toBe(
      'Porta',
    );
  });

  it('every HelpTip of the review Details has a name with the subject (Position / Size included)', async () => {
    const { proposal } = richScenario();
    await showLevel({ proposals: [proposal] }, { level: 'item', id: 'M4' });
    const tips = screen
      .getAllByRole('button')
      .filter((b) => (b.getAttribute('aria-label') ?? '').startsWith('About'));
    expect(tips.length).toBeGreaterThan(0);
    for (const tip of tips) {
      expect((tip.getAttribute('aria-label') ?? '').replace('About', '').trim()).not.toBe(
        '',
      );
    }
    expect(screen.getByRole('button', { name: 'About Position / Size' })).toBeTruthy();
  });

  it('the item header decides the item and the field panel shows the decision', async () => {
    const { proposal } = richScenario();
    const h = await showLevel({ proposals: [proposal] }, { level: 'item', id: 'M4' });
    // Position and size: a single changed field; its panel shows the previous rect.
    const panel = rv3OpenField();
    expect(panel.querySelector('.field-change-before del')?.textContent).toMatch(/0/);
    const accept = within(panel).getByRole('button', { name: /^Accept: Position/ });
    expect(accept.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(
      screen.getByRole('button', { name: /^Accept marking: Unnamed marking$/ }),
    );
    await waitFor(() =>
      expect(h.review.derived.levels.value.get('item:M4')?.state).toBe('accepted'),
    );
    expect(
      within(rv3OpenField())
        .getByRole('button', { name: /^Accept: Position/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('all new: in the Proposed view, no per-field marks and one "New" flag in the header; in the Current one, the notice', async () => {
    const { base, proposal } = firstImport();
    const h = await showLevel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    expect(field('Name').value).toBe('Formulário');
    // A created item has no per-field marks or toggles: the creation is one flag in the header.
    expect(document.querySelector('.field-change')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Previous value/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /: new, part of creating/ })).toBeNull();
    const flags = document.querySelectorAll('.identity-flags');
    expect([...flags].some((f) => f.textContent === 'New')).toBe(true);
    // The created annotation, in the created layer, with its own "New" flag.
    const card = document.querySelector('[data-annotation="A1"]') as HTMLElement;
    expect(card.querySelector('.field-change')).toBeNull();

    // In the Current view the item does not exist yet: the panel shows how it would look, with the notice.
    act(() => h.review.setView('before'));
    expect(
      screen.getByText(
        'Not in Before. The proposal creates this item: showing how it would look.',
      ),
    ).toBeTruthy();
    expect(field('Name').value).toBe('Formulário');
    fireEvent.click(screen.getByRole('button', { name: 'See After' }));
    expect(h.review.view.value).toBe('after');
  });

  it('creation rejected: the panel still shows what the proposal would create', async () => {
    const { base, proposal } = firstImport();
    const h = await showLevel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    await act(async () => {
      await h.review.decide({ level: 'item', id: 'M1' }, 'rejected');
    });
    expect(
      screen.getByText(
        'The creation was rejected: showing what the proposal would create.',
      ),
    ).toBeTruthy();
    expect(field('Name').value).toBe('Formulário');
  });

  it('removal: in the Proposed view, the current project with the "Removed" flag; in the Current one, no notice', async () => {
    const base = sampleProject();
    const proposal = propose(base, removeMarking(base, 'M3'));
    const h = await showLevel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M3' },
    );
    // In Both the removed item is drawn: no notice (stage #3206, decision 7).
    expect(screen.queryByText(/^Not in After/)).toBeNull();
    act(() => h.review.setView('after'));
    expect(
      screen.getByText(
        "Not in After. This item doesn't exist once the proposal is applied: showing the project as it is.",
      ),
    ).toBeTruthy();
    // The removed item has no per-field marks: one "Removed" flag in the header, name struck through.
    expect(document.querySelector('.identity-flags')?.textContent).toBe('Removed');
    expect(document.querySelector('del.identity-name')?.textContent).toBe('Fechadura');
    expect(field('Name').value).toBe('Fechadura');
    expect(document.querySelector('.field-change')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Previous value/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See Before' }));
    expect(h.review.view.value).toBe('before');
    expect(
      screen.queryByText(
        "Not in After. This item doesn't exist once the proposal is applied: showing the project as it is.",
      ),
    ).toBeNull();
  });

  it('ghosts: removed pair and annotation show struck through in place, in the Proposed view', async () => {
    const base = sampleProject();
    let after = removeEntry(base, 'A1', 'E2');
    after = updateEntry(after, 'A1', 'E1', { key: 'tipo', value: 'scratch' });
    after = removeAnnotation(after, 'A2');
    const h = await showLevel(
      { project: base, proposals: [propose(base, after)] },
      { level: 'item', id: 'M1' },
    );
    // The pair that goes away: struck through, with the previous-value toggle in the actions column.
    const pairs = screen.getByRole('table', { name: 'Annotation pairs' });
    const rows = within(pairs).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.classList.contains('is-removed'))).toEqual([false, true]);
    expect(rows[1]?.querySelector('del')?.textContent).toBe('gravidade');
    expect(
      within(rows[1] as HTMLElement).getByRole('button', {
        name: 'Previous value: gravidade · Amassado',
      }),
    ).toBeTruthy();
    // The changed pair shows the proposed value, with the toggle in place of the ⋯ menu.
    expect(
      within(rows[0] as HTMLElement).getByRole('button', {
        name: 'Previous value: tipo · Amassado',
      }),
    ).toBeTruthy();
    expect(within(pairs).queryByRole('button', { name: /Actions/ })).toBeNull();
    // The annotation that goes away: struck-through header with its decision buttons.
    const ghost = document.querySelector('[data-annotation="A2"]') as HTMLElement;
    expect(ghost.classList.contains('annotation-removed')).toBe(true);
    expect(ghost.querySelector('del')).not.toBeNull();
    expect(
      within(ghost).getByRole('button', { name: /^Accept Annotation / }),
    ).toBeTruthy();

    // In the Current view, the pair and the annotation exist: no ghost, the card carries its removal decision.
    act(() => h.review.setView('before'));
    expect(document.querySelector('.is-removed')).toBeNull();
    expect(document.querySelector('.annotation-removed')).toBeNull();
    expect(document.querySelector('[data-annotation="A2"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^Reject Annotation / })).toBeTruthy();
  });

  it('ghost: the annotation that empties a free layer keeps its card in the Proposed view (the layer leaves with it)', async () => {
    const base = sampleProject();
    // L2 holds A2 (M1) and A4 (M4): removing both empties it and the batch drops the layer.
    const emptied = removeAnnotation(removeAnnotation(base, 'A2'), 'A4');
    const after = dropEmptiedLayers(base, emptied);
    expect(after.layers.some((l) => l.id === 'L2')).toBe(false);
    await showLevel(
      { project: base, proposals: [propose(base, after)] },
      { level: 'item', id: 'M1' },
    );
    const ghost = document.querySelector('[data-annotation="A2"]') as HTMLElement | null;
    expect(ghost).not.toBeNull();
    expect(ghost?.classList.contains('annotation-removed')).toBe(true);
  });

  it('conflict: the panel shows the previous value and the buttons state the effect', async () => {
    const { proposal, ids } = richScenario();
    const edited = renameMarking(sampleProject(), 'M1', 'Rear door');
    await showLevel(
      { project: edited, proposals: [proposal] },
      { level: 'change', id: ids.name },
    );
    const panel = rv3OpenField();
    // The previous value is the one the project has now.
    expect(panel.querySelector('.field-change-before del')?.textContent).toBe(
      'Rear door',
    );
    // The field decision is in the panel, and the buttons state the effect.
    const describedBy = (el: HTMLElement) =>
      document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent;
    const overwrite = within(panel).getByRole('button', { name: 'Overwrite: Name' });
    expect(describedBy(overwrite)).toBe(
      'Accept: overwrites Rear door with Porta dianteira',
    );
    const keep = within(panel).getByRole('button', { name: 'Keep current: Name' });
    expect(describedBy(keep)).toBe('Reject: keeps Rear door');
  });

  it('keyboard: Tab reaches the field toggle, Enter opens it and Tab goes through the panel buttons', async () => {
    const base = sampleProject();
    const long = 'Doors '.repeat(60).trim();
    const user = userEvent.setup();
    await showLevel(
      { project: base, proposals: [propose(base, renameMarking(base, 'M1', long))] },
      { level: 'item', id: 'M1' },
    );
    const toggle = screen.getByRole('button', { name: 'Previous value: Name' });
    for (let i = 0; i < 60 && document.activeElement !== toggle; i++) await user.tab();
    expect(document.activeElement).toBe(toggle);
    // Focus alone shows nothing; Enter opens the panel and a second Enter closes it.
    expect(document.querySelector('.field-change-panel')).toBeNull();
    await user.keyboard('{Enter}');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.field-change-panel')).not.toBeNull();
    await user.keyboard('{Enter}');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.field-change-panel')).toBeNull();
    expect(document.activeElement).toBe(toggle);
    await user.keyboard('{Enter}');
    // Tab goes through the buttons of the panel: Accept, Reject and Note.
    const panel = document.querySelector('.field-change-panel') as HTMLElement;
    for (const name of [/^Accept: /, /^Reject: /, 'Add note']) {
      await user.tab();
      expect(document.activeElement).toBe(within(panel).getByRole('button', { name }));
    }
    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
    expect(panel.contains(document.activeElement)).toBe(false);
  });

  it('sections with changes open; collapsed, the section says how many changes it has', async () => {
    const { proposal } = richScenario();
    const h = await openReviewHarness({ proposals: [proposal] });
    h.ui.collapsed.value = new Set(['marking', 'annotations']);
    expect(h.review.open('P1').ok).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
    // The Marking section (with the change) opened; the Annotations (without changes) stayed.
    expect(h.ui.collapsed.value.has('marking')).toBe(false);
    expect(h.ui.collapsed.value.has('annotations')).toBe(true);
    act(() => {
      h.ui.collapsed.value = new Set(['marking']);
    });
    const head = screen.getByRole('button', { name: /^Marking/ });
    expect(within(head).getByText('1 change(s)')).toBeTruthy();
  });

  it('large item: a layer with more than 8 annotations starts collapsed, with the counts', async () => {
    const base = sampleProject();
    let after = base;
    for (let i = 1; i <= 9; i++) {
      after = addAnnotation(after, {
        id: `N${i}`,
        markingId: 'M4',
        layerId: 'L1',
        name: `n${i}`,
      });
    }
    const h = await showLevel(
      { project: base, proposals: [propose(base, after)] },
      { level: 'item', id: 'M4' },
    );
    expect(h.ui.collapsed.value.has('layer:L1')).toBe(true);
    expect(h.ui.collapsed.value.has('annotation:N1')).toBe(true);
    const group = document.querySelector('[data-layer="L1"]') as HTMLElement;
    expect(within(group).getByText('9 change(s)')).toBeTruthy();
  });

  it('what has no field in the panel is still decidable in "Other changes", in the expanded row', async () => {
    const base = sampleProject();
    const proposal = propose(base, setMarkingLocked(base, 'M4', true));
    const h = await showLevel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M4' },
    );
    const others = screen.getByRole('region', { name: 'Other changes' });
    fireEvent.click(within(others).getByRole('button', { name: /^Expand Lock/ }));
    fireEvent.click(within(others).getByRole('button', { name: /^Accept:? Lock$/ }));
    await waitFor(() =>
      expect(h.review.derived.levels.value.get('item:M4')?.state).toBe('accepted'),
    );
  });

  it('locked item: notice above the panel; accepting is still allowed', async () => {
    const base = setMarkingLocked(sampleProject(), 'M4', true);
    const { proposal } = richScenario();
    await showLevel(
      { project: base, proposals: [proposal] },
      { level: 'item', id: 'M4' },
    );
    expect(screen.getByText('Locked item')).toBeTruthy();
    const accept = screen.getByRole('button', {
      name: /^Accept marking: Unnamed marking$/,
    });
    expect((accept as HTMLButtonElement).disabled).toBe(false);
  });

  it('item note: the header button opens the field, which saves when leaving it', async () => {
    const { proposal } = richScenario();
    const h = await showLevel({ proposals: [proposal] }, { level: 'item', id: 'M1' });
    expect(screen.queryByRole('textbox', { name: 'Note for the agent' })).toBeNull();
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Decision' })).getByRole('button', {
        name: 'Add note',
      }),
    );
    const box = screen.getByRole('textbox', { name: 'Note for the agent' });
    expect(document.activeElement).toBe(box);
    fireEvent.input(box, { target: { value: 'The old name was right.' } });
    fireEvent.blur(box);
    await waitFor(() =>
      expect(h.review.derived.notes.value.get('item:M1')?.[0]?.text).toBe(
        'The old name was right.',
      ),
    );
    // Empty text deletes the note.
    const saved = await screen.findByRole('textbox', { name: 'Note for the agent' });
    fireEvent.input(saved, { target: { value: '  ' } });
    fireEvent.blur(saved);
    await waitFor(() => expect(h.review.derived.notes.value.has('item:M1')).toBe(false));
  });

  // Phase 8.2 (P8, O9 of round 4): "suggested on a rejection" only with a rejection in the
  // level; "partial" from accepted and pending is not a rejection.
  it('the note is only "suggested on a rejection" when the level has a rejected change', async () => {
    const { proposal, ids } = richScenario();
    const h = await openReviewHarness({ proposals: [proposal] });
    h.review.open('P1');
    // Image I3 becomes partial: the marking (and, with it, the image) accepted, the annotation pending.
    await h.review.decide({ level: 'change', id: ids.marking }, 'accepted');
    act(() => h.review.select({ level: 'image', id: 'I3' }));
    renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
    expect(h.review.derived.levels.value.get('image:I3')?.state).toBe('partial');
    // The panel of the new image: the creation is one "New" flag, with no mark on the file field.
    expect(document.querySelector('.identity-flags')?.textContent).toContain('New');
    expect(document.querySelector('.field-change')).toBeNull();
    expect(screen.queryByText(/Leave a note on what to change/)).toBeNull();
    // A rejection in the level: the note becomes suggested.
    await act(async () => {
      await h.review.decide({ level: 'change', id: ids.annotation }, 'rejected');
    });
    expect(
      screen.getByText(
        'Leave a note on what to change: the agent reads it in the next round.',
      ),
    ).toBeTruthy();
  });

  it('outside the review the panel is the usual one: no changed fields, with the pairs menu', async () => {
    const { proposal } = richScenario();
    const h = await openReviewHarness({ proposals: [proposal] });
    const project = h.session.store.committed.value as Project;
    const marking = project.markings.find((m) => m.id === 'M1');
    const image = project.containers.find((i) => i.id === 'I1');
    if (!marking || !image) throw new Error('fixture');
    renderInEditor(
      h,
      <MarkingPanel
        project={project}
        marking={marking}
        image={image}
        readOnly={false}
        onDelete={() => {}}
        onGoToAnnotation={() => {}}
      />,
    );
    // The label cell also exists with the help icon: only the review field change does not.
    expect(document.querySelector('.field-change, .field-change-flag')).toBeNull();
    expect(field('Name').disabled).toBe(false);
    expect(screen.getAllByRole('button', { name: /^Actions for pair/ }).length).toBe(3);
  });

  it('the proposal has identity, Accept all, "Other changes" of the Project group and the images with Open', async () => {
    const { base, proposal } = firstImport();
    const h = await showLevel(
      { project: base, proposals: [proposal] },
      { level: 'proposal', id: null },
    );
    expect(screen.getByText('Importação', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText('Proposal')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Accept all: Importação' }).textContent,
    ).toBe('Accept all');
    // The Project group: the layer creation, with marker and popover.
    const others = screen.getByRole('region', { name: 'Other changes' });
    expect(within(others).getAllByRole('listitem')).toHaveLength(1);
    const layer = within(others).getByRole('listitem');
    expect(
      within(layer).getByRole('button', { name: /^Expand Layer Eventos/ }),
    ).toBeTruthy();
    expect(layer.querySelector('[data-badge="new"]')?.textContent).toBe('New');
    // The images: one row per image with changes and Open.
    const images = screen.getByRole('region', { name: 'Images' });
    fireEvent.click(within(images).getByRole('button', { name: /^Open / }));
    expect(h.review.selected.value).toEqual({ level: 'image', id: 'I1' });
  });

  it('the Project group is the same panel, only with "Other changes"', async () => {
    const { base, proposal } = firstImport();
    await showLevel(
      { project: base, proposals: [proposal] },
      { level: 'project', id: null },
    );
    expect(screen.getByText('Project group')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Other changes' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Images' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Accept the Project group: Project' })
        .textContent,
    ).toBe('Accept the Project group');
  });
});

// Return from the 8.2 gate: "Apply blocked" names the layer, specialization and annotation
// (before, only marking and image; the rest came out with the raw id), and says when the
// target of the change no longer exists.
describe('Apply blocked: the name of the target, never the id', () => {
  /** Opens the proposal, accepts everything and shows the proposal level (all the problems). */
  async function blocked(project: Project, proposal: Proposal) {
    const h = await openReviewHarness({ project, proposals: [proposal] });
    expect(h.review.open(proposal.id).ok).toBe(true);
    await h.review.decide({ level: 'proposal', id: null }, 'accepted');
    expect(h.review.derived.validation.value?.ok).toBe(false);
    act(() => h.review.select({ level: 'proposal', id: null }));
    renderInEditor(h, <ReviewDetails />);
    return h;
  }

  it('layer: creating a layer that already exists cites its name', async () => {
    const { base, proposal } = firstImport();
    await blocked(
      addLayer(base, { id: 'L2', name: 'Eventos', color: '#1E88E5' }),
      proposal,
    );
    expect(
      screen.getByText('The change to Eventos no longer fits the current project.'),
    ).toBeTruthy();
    expect(screen.queryByText(/The change to L2 /)).toBeNull();
  });

  it('specialization: applying a specialization that is already in the project cites its name', async () => {
    const base = sampleProject();
    const sdui = loadExample('sdui');
    const proposal = propose(
      base,
      applySpecialization(base, sdui, { newId: idGen('LS') }),
    );
    await blocked(applySpecialization(base, sdui, { newId: idGen('LX') }), proposal);
    expect(
      screen.getByText('The change to SDUI no longer fits the current project.'),
    ).toBeTruthy();
    expect(screen.queryByText(/The change to sdui /)).toBeNull();
  });

  it('annotation: creating an annotation that already exists cites its title', async () => {
    const base = sampleProject();
    const proposal = propose(
      base,
      addAnnotation(base, { id: 'A9', markingId: 'M1', layerId: 'L1', name: 'onClick' }),
    );
    await blocked(
      addAnnotation(base, { id: 'A9', markingId: 'M1', layerId: 'L1', name: 'onClick' }),
      proposal,
    );
    expect(
      screen.getByText('The change to onClick no longer fits the current project.'),
    ).toBeTruthy();
    expect(screen.queryByText(/The change to A9 /)).toBeNull();
  });

  it('target that no longer exists: says the target (layer) left the project, without the id', async () => {
    const base = sampleProject();
    const proposal = propose(base, renameLayer(base, 'L2', 'Windows'));
    await blocked(removeLayer(base, 'L2'), proposal);
    expect(
      screen.getByText(
        'The target of this change (layer) no longer exists in the current project.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/L2/)).toBeNull();
  });
});
