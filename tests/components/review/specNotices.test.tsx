import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  setFieldValue,
  specFiles,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { propose } from '../../model/proposalFixtures';
import { layerOf } from '../../model/specFixtures';
import { noticeProject } from '../noticeFixtures';
import { openReviewHarness, renderInEditor, rv3OpenField } from './reviewHarness';
import { ReviewPanel } from '../../../src/ui/review/ReviewPanel';

// Specialization notices left the review (stage #2085, decision 5): the change popover of an
// annotation of a type with a notice, or of a field with a notice, carries no notice line;
// Accept and Apply work as before.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

async function openPanel(base: Project, after: Project) {
  const proposal = propose(base, after, { id: 'P1' });
  // The `specs/` copies go along: without them the folder opens without the specialization.
  const files = Object.fromEntries(specFiles(base));
  const h = await openReviewHarness({ project: base, proposals: [proposal], files });
  expect(h.review.open('P1').ok).toBe(true);
  act(() => h.review.select({ level: 'item', id: 'M1' }));
  renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
  return h;
}

function openMark(name: RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.getByRole('dialog');
}

describe('no notice in the change panel (stage #2085)', () => {
  it('writing a value in a field with a notice shows no notice and keeps Accept enabled', async () => {
    const base = noticeProject();
    await openPanel(base, setFieldValue(base, 'AA', 'legacyStyle', 'new'));
    const pop = rv3OpenField(0);
    expect(pop.querySelector('.field-change-before')).not.toBeNull();
    expect(within(pop).queryByRole('note')).toBeNull();
    expect(pop.querySelector('.notice-line, .change-notices')).toBeNull();
    const accept = within(pop).getByRole('button', { name: /^Accept/ });
    expect((accept as HTMLButtonElement).disabled).toBe(false);
  });

  it('creating an annotation of a type with a notice shows no notice', async () => {
    const base = noticeProject();
    const after = addTypedAnnotation(base, {
      id: 'AN',
      markingId: 'M1',
      layerId: layerOf(base, 'avisos', 'componentes'),
      type: { specId: 'avisos', typeId: 'gone' },
      parentAnnotationId: null,
    });
    await openPanel(base, after);
    const pop = openMark(/^Annotation Gone/);
    expect(within(pop).queryByRole('note')).toBeNull();
  });

  it('swapping the type to one with a notice shows no notice', async () => {
    const base = noticeProject();
    const after: Project = {
      ...base,
      annotations: base.annotations.map((a) =>
        a.id === 'AP' ? { ...a, type: { specId: 'avisos', typeId: 'gone' } } : a,
      ),
    };
    await openPanel(base, after);
    // The type of an annotation is marked by the flag in its header (its panel is not rendered
    // there: reported as a product gap); either way no notice shows.
    const flag = screen.getByRole('button', { name: 'Previous value: Type · Gone' });
    fireEvent.click(flag);
    expect(screen.queryByRole('note')).toBeNull();
    expect(document.querySelector('.notice-line, .change-notices')).toBeNull();
  });
});
