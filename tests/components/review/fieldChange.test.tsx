import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renameMarking } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ReviewPanel } from '../../../src/ui/review/ReviewPanel';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// Stage #5229, RV3 (D4, D5, D14): a changed field of the Details in review is highlighted; a click
// on it shows the previous value below it ("Before …", struck through), a second click hides it;
// hover shows nothing. In an agent proposal the click also brings the decision; elsewhere only the
// previous value. The item shows its fields at once, with no "What changes" section.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

async function show(id: string, extra: Record<string, unknown> = {}) {
  const base = sampleProject();
  const proposal = {
    ...propose(base, renameMarking(base, 'M1', 'Renamed'), { id }),
    ...extra,
  };
  const h = await openReviewHarness({ project: base, proposals: [proposal] });
  expect(h.review.open(id)).toMatchObject({ ok: true });
  act(() => h.review.select({ level: 'item', id: 'M1' }));
  renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
  return h;
}

const cell = () => {
  const el = document.querySelector<HTMLElement>('.props-value:has(> .field-change)');
  if (!el) throw new Error('no changed field');
  return el;
};

describe('changed field', () => {
  it('the fields are shown at once, with no "What changes" section or toggle', async () => {
    await show('P1');
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();
    expect(screen.queryByText(/^What changes/)).toBeNull();
    expect(screen.queryByRole('button', { name: /all fields/ })).toBeNull();
  });

  it('is marked; a click shows the previous value struck, a second click hides it', async () => {
    await show('P1');
    expect(cell().querySelector('.field-change')?.getAttribute('data-open')).toBe(
      'false',
    );
    expect(document.querySelector('.field-change-before')).toBeNull();
    fireEvent.click(cell());
    const before = document.querySelector('.field-change-before') as HTMLElement;
    expect(within(before).getByText('Before')).toBeTruthy();
    expect(before.querySelector('del')?.textContent).not.toBe('');
    fireEvent.click(cell());
    expect(document.querySelector('.field-change-before')).toBeNull();
  });

  it('hover shows nothing', async () => {
    await show('P1');
    fireEvent.mouseEnter(cell());
    fireEvent.mouseOver(cell());
    expect(document.querySelector('.field-change-before')).toBeNull();
  });

  it('an agent proposal shows the decision after the click', async () => {
    await show('P1');
    expect(screen.queryByRole('button', { name: /^Accept: Name$/ })).toBeNull();
    fireEvent.click(cell());
    expect(screen.getByRole('button', { name: /^Accept: Name$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Reject: Name$/ })).toBeTruthy();
  });

  it.each(['history-abc1234-def5678', 'restore-abc1234'])(
    '%s shows only the previous value',
    async (id) => {
      await show(id);
      fireEvent.click(cell());
      expect(document.querySelector('.field-change-before')).not.toBeNull();
      expect(screen.queryByRole('button', { name: /^Accept: Name$/ })).toBeNull();
    },
  );
});

describe('deciding in the panel', () => {
  it('announces the decision and rejecting with the mouse opens the suggested note', async () => {
    await show('P1');
    fireEvent.click(cell());
    fireEvent.click(screen.getByRole('button', { name: 'Reject: Name' }));
    await waitFor(() =>
      expect(screen.getAllByRole('status').map((s) => s.textContent)).toContain(
        'Name: rejected',
      ),
    );
    expect(
      await screen.findByRole('textbox', { name: 'Note for the agent' }),
    ).toBeTruthy();
  });
});
