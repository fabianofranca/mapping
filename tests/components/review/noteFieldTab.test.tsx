import { cleanup, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { propose } from '../../model/proposalFixtures';
import { PROPOSAL_MERGE_FORMAT_VERSION, renameMarking } from '../../../src/model';
import { sampleProject } from '../../model/fixtures';
import { locale } from '../../../src/store/settings';
import { NoteField } from '../../../src/ui/review/NoteField';
import { firstImport, openReviewHarness, renderInEditor } from './reviewHarness';

// Defect R4.6 (stage #2160): after typing a note in a field that was opened with focus (the
// suggested note of a rejection), the first `Tab` must leave the field. Saving the note turns
// the empty field into the saved one; that swap must not take the focus back.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('note field opened with focus', () => {
  it('the first Tab after typing leaves the field and saves the note once', async () => {
    const { base, proposal } = firstImport();
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open('P1')).toMatchObject({ ok: true });
    const target = { level: 'item', id: 'M1' } as const;
    renderInEditor(
      h,
      <div>
        <NoteField target={target} show focusSeq={1} onHide={() => {}} />
        <button type="button">Next</button>
      </div>,
    );
    const box = await screen.findByRole('textbox', { name: 'Note for the agent' });
    await waitFor(() => expect(document.activeElement).toBe(box));
    const addNote = vi.spyOn(h.review, 'addNote');
    const user = userEvent.setup();
    await user.keyboard('Because it is wrong');
    await user.tab();
    await waitFor(() =>
      expect(h.review.derived.notes.value.get('item:M1')?.[0]?.text).toBe(
        'Because it is wrong',
      ),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(addNote).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));
  });
});

// Defect R13.13/R13.14 (stage #4076): rejecting by mouse opens an empty note field with focus.
// Pressing Accept of another change blurs it; an empty field hides on blur, which shifted the
// layout between mouse-down and mouse-up and the click was lost. The hide waits for the release.
describe('empty note field left by a mouse press', () => {
  it('keeps the field until the pointer is released, so the click is not lost', async () => {
    const { base, proposal } = firstImport();
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open('P1')).toMatchObject({ ok: true });
    const target = { level: 'item', id: 'M1' } as const;
    const onHide = vi.fn();
    const onClick = vi.fn();
    renderInEditor(
      h,
      <div>
        <NoteField target={target} show focusSeq={1} onHide={onHide} />
        <button type="button" onClick={onClick}>
          Next
        </button>
      </div>,
    );
    const box = await screen.findByRole('textbox', { name: 'Note for the agent' });
    await waitFor(() => expect(document.activeElement).toBe(box));
    const user = userEvent.setup();
    const next = screen.getByRole('button', { name: 'Next' });
    await user.pointer({ keys: '[MouseLeft>]', target: next });
    expect(document.activeElement).toBe(next);
    expect(onHide).not.toHaveBeenCalled();
    await user.pointer({ keys: '[/MouseLeft]', target: next });
    expect(onClick).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onHide).toHaveBeenCalledTimes(1));
  });

  it('hides at once when the field is left by the keyboard', async () => {
    const { base, proposal } = firstImport();
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open('P1')).toMatchObject({ ok: true });
    const onHide = vi.fn();
    renderInEditor(
      h,
      <div>
        <NoteField
          target={{ level: 'item', id: 'M1' }}
          show
          focusSeq={1}
          onHide={onHide}
        />
        <button type="button">Next</button>
      </div>,
    );
    const box = await screen.findByRole('textbox', { name: 'Note for the agent' });
    await waitFor(() => expect(document.activeElement).toBe(box));
    await userEvent.setup().tab();
    expect(onHide).toHaveBeenCalledTimes(1);
  });
});

// Stage #5229, RV1 (D11): only an agent proposal has a reader for a note.
describe('notes by review origin', () => {
  const target = { level: 'item', id: 'M1' } as const;
  const fieldFor = async (id: string, extra: Record<string, unknown> = {}) => {
    const base = sampleProject();
    const proposal = {
      ...propose(base, renameMarking(base, 'M1', 'Renamed'), { id }),
      ...extra,
    };
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open(id)).toMatchObject({ ok: true });
    renderInEditor(h, <NoteField target={target} show focusSeq={1} onHide={() => {}} />);
  };

  it('an agent proposal shows the field', async () => {
    await fieldFor('P1');
    expect(screen.queryByRole('textbox', { name: 'Note for the agent' })).not.toBeNull();
  });

  it('a History comparison shows no field', async () => {
    await fieldFor('history-abc1234-def5678');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('a restore shows no field', async () => {
    await fieldFor('restore-abc1234');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('a merge shows no field', async () => {
    await fieldFor('P1', {
      formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
      origin: 'git merge',
      merge: { kept: [] },
    });
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
