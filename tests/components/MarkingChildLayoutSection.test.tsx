// Details › In the parent (stage #5491, A1, decision 19): the child's own layout in its parent's slot.
import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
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

function place(harness: SlotsHarness, typeId: string, parentId: string | null): string {
  const added = harness.actions.addComponent({
    containerId: 'I1',
    parentId,
    specId: 'slots',
    typeId,
  });
  if (!added.ok) throw new Error(`${typeId}: ${added.error}`);
  return added.value.markingId;
}

function renderMarking(harness: SlotsHarness, markingId: string) {
  renderLive(harness, (p) => {
    const marking = p.markings.find((m) => m.id === markingId);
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
    expect(childLayoutFields('row')).toEqual(['align', 'weight']);
    expect(childLayoutFields('column')).toEqual(['align', 'weight']);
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
});
