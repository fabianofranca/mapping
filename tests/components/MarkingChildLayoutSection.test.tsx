// Details › In the parent (stage #5491, A1, decision 19): the child's own layout in its parent's slot.
import { signal } from '@preact/signals';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { childLayoutFields } from '../../src/ui/MarkingChildLayoutSection';
import { locale } from '../../src/store/settings';
import { MarkingPanel } from '../../src/ui/MarkingPanel';
import { renderLive } from './harness';
import { slotsHarness, type SlotsHarness } from './slotsHarness';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function place(
  harness: SlotsHarness,
  typeId: string,
  parentId: string | null,
  slot?: string,
): string {
  const added = harness.actions.addComponent({
    containerId: 'I1',
    parentId,
    specId: 'slots',
    typeId,
    ...(slot === undefined ? {} : { slot }),
  });
  if (!added.ok) throw new Error(`${typeId}: ${added.error}`);
  return added.value.markingId;
}

function renderMarking(harness: SlotsHarness, markingId: string | { value: string }) {
  renderLive(harness, (p) => {
    const shown = typeof markingId === 'string' ? markingId : markingId.value;
    const marking = p.markings.find((m) => m.id === shown);
    const image = p.containers.find((i) => i.id === marking?.containerId);
    if (!marking || !image) return null;
    return (
      <MarkingPanel
        project={p}
        marking={marking}
        image={image}
        readOnly={false}
        onDelete={() => undefined}
        onGoToAnnotation={() => undefined}
      />
    );
  });
}

describe('childLayoutFields', () => {
  it('lists what each slot layout reads', () => {
    expect(childLayoutFields('row')).toEqual(['align', 'weight', 'weightFill']);
    expect(childLayoutFields('column')).toEqual(['align', 'weight', 'weightFill']);
    expect(childLayoutFields('grid')).toEqual(['align', 'justify', 'span']);
    expect(childLayoutFields('none')).toEqual(['align', 'justify']);
  });
});

describe('Details: In the parent', () => {
  it('a marking without a parent shows no section', async () => {
    const harness = await slotsHarness();
    const bar = place(harness, 'bar', null);
    renderMarking(harness, bar);
    expect(screen.queryByText('In the parent')).toBeNull();
  });

  it('a child of a laid-out slot saves Align and clears it with Default, one undo each', async () => {
    const harness = await slotsHarness();
    const bar = place(harness, 'bar', null);
    const pin = place(harness, 'pin', bar);
    renderMarking(harness, pin);
    expect(screen.getByText('In the parent')).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Align' });
    fireEvent.click(within(group).getByText('End'));
    const stored = () => harness.project().markings.find((m) => m.id === pin);
    expect(stored()?.align).toBe('end');
    fireEvent.click(within(group).getByText('Default'));
    expect(stored()?.align).toBeUndefined();
    expect(stored() && 'align' in stored()!).toBe(false);
  });

  it('the error of one child does not show under its sibling (decision 14)', async () => {
    const harness = await slotsHarness();
    const bar = place(harness, 'bar', null);
    const first = place(harness, 'pin', bar, 'actions');
    const second = place(harness, 'pin', bar, 'actions');
    const shown = signal(first);
    renderMarking(harness, shown);
    const weight = screen.getByRole('spinbutton', { name: 'Weight' });
    fireEvent.input(weight, { target: { value: '0' } });
    fireEvent.keyDown(weight, { key: 'Enter' });
    fireEvent.blur(weight);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Weight must be a number greater than 0.',
    );
    await act(() => {
      shown.value = second;
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Takes is disabled without a weight, writes false for "Only what it needs" and clears with "Its whole share"', async () => {
    const harness = await slotsHarness();
    const bar = place(harness, 'bar', null);
    const pin = place(harness, 'pin', bar, 'actions');
    renderMarking(harness, pin);
    const stored = () => harness.project().markings.find((m) => m.id === pin);
    const takes = () => screen.getByRole('group', { name: 'Takes' });
    expect(
      (
        within(takes())
          .getByText('Only what it needs')
          .closest('button') as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    harness.actions.setChildLayout(pin, { weight: 1 });
    fireEvent.click(within(takes()).getByText('Only what it needs'));
    expect(stored()?.weightFill).toBe(false);
    fireEvent.click(within(takes()).getByText('Its whole share'));
    expect(stored() && 'weightFill' in stored()!).toBe(false);
    expect(stored()?.weight).toBe(1);
  });
});
