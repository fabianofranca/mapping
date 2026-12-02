import { cleanup, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { MarkingPanel } from '../../src/ui/MarkingPanel';
import { renderLive } from './harness';
import { libraryHarness, type LibraryHarness } from './libraryHarness';

// Details of a materialized marking: Annotations first, Marking and Anchor below and collapsed (stage #3180, L4,
// decisions 12, 13 and 35).

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function add(harness: LibraryHarness, typeId: string): string {
  const result = harness.actions.addComponent({
    containerId: 'I1',
    parentId: null,
    specId: 'material3',
    typeId,
  });
  if (!result.ok) throw new Error(result.error);
  return result.value.markingId;
}

function show(harness: LibraryHarness, markingId: string) {
  renderLive(harness, (project) => {
    const marking = project.markings.find((m) => m.id === markingId);
    const image = project.containers.find((i) => i.id === marking?.containerId);
    if (!marking || !image) return null;
    return (
      <MarkingPanel
        project={project}
        marking={marking}
        image={image}
        readOnly={false}
        onDelete={() => undefined}
        onGoToAnnotation={() => undefined}
      />
    );
  });
  return userEvent.setup();
}

const titles = () =>
  [...document.querySelectorAll('.details-section-title')].map((el) => el.textContent);
const toggle = (title: string) =>
  screen.getByRole('button', { name: new RegExp(`^${title}`) });

describe('Details — a materialized marking', () => {
  it('shows Annotations before Marking and Anchor, both collapsed with their summaries', async () => {
    const harness = await libraryHarness();
    show(harness, add(harness, 'm3-button'));
    const order = [
      t('annotation.heading'),
      t('marking.section'),
      t('anchor.section'),
    ].map((title) => titles().indexOf(title));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(toggle(t('marking.section')).getAttribute('aria-expanded')).toBe('false');
    expect(toggle(t('anchor.section')).getAttribute('aria-expanded')).toBe('false');
    expect(toggle(t('marking.section')).textContent).toMatch(/X \d+/);
    expect(toggle(t('anchor.section')).textContent).toContain(t('anchor.none'));
  });

  it('opening Marking keeps it open on another materialized marking', async () => {
    const harness = await libraryHarness();
    const first = add(harness, 'm3-button');
    const second = add(harness, 'm3-button');
    const user = show(harness, first);
    await user.click(toggle(t('marking.section')));
    expect(toggle(t('marking.section')).getAttribute('aria-expanded')).toBe('true');
    cleanup();
    show(harness, second);
    expect(toggle(t('marking.section')).getAttribute('aria-expanded')).toBe('true');
  });

  it('an observation marking keeps Marking first and open', async () => {
    const harness = await libraryHarness();
    show(harness, 'M1');
    expect(titles()[0]).toBe(t('marking.section'));
    expect(toggle(t('marking.section')).getAttribute('aria-expanded')).toBe('true');
  });

  it('no marking has the Container or Belongs to rows', async () => {
    const harness = await libraryHarness();
    show(harness, 'M2');
    expect(screen.queryByText('Container')).toBeNull();
    expect(screen.queryByText('Belongs to')).toBeNull();
  });
});
