import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  setFieldValue,
  specFiles,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ReviewPanel } from '../../../src/ui/review/ReviewPanel';
import { propose } from '../../model/proposalFixtures';
import { objectProject } from '../../model/objectFixtures';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// The review of an object field (stage #4557, OB6, decision 25): the review records one change for the whole
// top-level field; the Details draws its mark on the section header and on each subfield that differs.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

async function openPanel(base: Project, after: Project) {
  const proposal = propose(base, after, { id: 'P1' });
  const files = Object.fromEntries(specFiles(base));
  const h = await openReviewHarness({ project: base, proposals: [proposal], files });
  expect(h.review.open('P1').ok).toBe(true);
  act(() => h.review.select({ level: 'item', id: 'M1' }));
  renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
  return h;
}

const marks = () => screen.queryAllByRole('button', { name: /^Previous value: / });

/** The marks in the grid cells of the field (its label cell and value cell). */
const marksAt = (name: string) => {
  const row = screen
    .getByText(name, { selector: '.props-label' })
    .closest('.props-label-cell');
  return row
    ? within(row as HTMLElement).queryAllByRole('button', { name: /^Previous value: / })
    : [];
};

describe('object field in the review', () => {
  it('marks the section header and only the subfield that differs', async () => {
    const base = objectProject();
    const after = setFieldValue(base, 'A', ['variant', 'label'], 'Changed');
    await openPanel(base, after);
    // The header and `label`: one mark each; `kind` and `category` are the same on both sides.
    expect(marks()).toHaveLength(2);
    expect(marksAt('label')).toHaveLength(1);
    expect(marksAt('kind')).toHaveLength(0);
  });

  it('the subfield toggle opens the panel of the object change', async () => {
    const base = objectProject();
    const after = setFieldValue(base, 'A', ['variant', 'label'], 'Changed');
    await openPanel(base, after);
    const toggle = marksAt('label')[0]!;
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const pop = document.querySelector('.field-change-panel') as HTMLElement;
    expect(pop.querySelector('.field-change-before del')).not.toBeNull();
    expect(within(pop).getByRole('button', { name: /^Accept/ })).toBeTruthy();
  });

  it('a created annotation shows no per-field or part marks on its subfields', async () => {
    const base = objectProject();
    const layerId = base.layers.find((l) => l.spec?.layerId === 'ui')!.id;
    const after = addTypedAnnotation(base, {
      id: 'A3',
      markingId: 'M1',
      layerId,
      type: { specId: 'objects', typeId: 'avatar' },
    });
    await openPanel(base, after);
    expect(marks()).toHaveLength(0);
    expect(document.querySelector('.field-change')).toBeNull();
    // The creation is decided by the annotation's own header, not by a mark per subfield.
    expect(
      screen.queryAllByRole('button', { name: /^variant(\.kind)? · Avatar: new/ }),
    ).toHaveLength(0);
  });
});

describe('"Only changed" with an object field (RV4, D5)', () => {
  it('keeps the object whose subfield changed and hides the unchanged top-level fields', async () => {
    const base = objectProject();
    const after = setFieldValue(base, 'A', ['variant', 'label'], 'Changed');
    await openPanel(base, after);
    expect(screen.getByText('title', { selector: '.props-label' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only changed' }));
    // The change is recorded on the top-level `variant`: it stays with its subfields.
    expect(screen.getByText('label', { selector: '.props-label' })).toBeTruthy();
    expect(screen.queryByText('title', { selector: '.props-label' })).toBeNull();
    expect(screen.queryByText('form', { selector: '.field-group-head' })).toBeNull();
    // Inside the kept object, the subfields equal on both sides leave too.
    expect(screen.queryByText('kind', { selector: '.props-label' })).toBeNull();
  });
});
