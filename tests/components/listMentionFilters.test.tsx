import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { addTypedAnnotation, createMarking, type Project } from '../../src/model';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { ListView } from '../../src/ui/ListView';
import { ANA, project } from '../support/mentionProject';
import { createHarness } from './harness';

// The List filters "Mentions me" and "I'm responsible" (stage #4149, MN7, decision 23): the annotations with a `text`
// or an `assigned` item of the current person, combined with the other filters, only with a current person.

let copy = 0;

/** M1/A1 mentions Ana in a note; M2/A2 holds her in `owner`; M3/A3 holds Bruno; M4/A4 names nobody. */
function withFour(): Project {
  let p = project({ note: '@[ana@x.org]' });
  const add = (n: number, values: Record<string, string>): void => {
    p = createMarking(p, {
      id: `M${n}`,
      containerId: null,
      rect: { x: 200 * n, y: 0, width: 100, height: 50 },
    });
    p = addTypedAnnotation(p, {
      id: `A${n}`,
      markingId: `M${n}`,
      layerId: 'LP',
      type: { specId: 'people', typeId: 'card' },
    });
    p = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === `A${n}` ? { ...a, values: { ...a.values, ...values } } : a,
      ),
    };
  };
  add(2, { owner: 'ana@x.org' });
  add(3, { owner: 'bruno@x.org' });
  add(4, {});
  return p;
}

function mount(identified = true) {
  clearIdentity();
  if (identified) setIdentity('Ana', ANA);
  const harness = createHarness(withFour(), false, { copyId: `copy-${++copy}` });
  const view = render(
    <EditorContext.Provider value={harness.context}>
      <ListView onSelect={() => undefined} />
    </EditorContext.Provider>,
  );
  const rows = () =>
    [...view.container.querySelectorAll<HTMLElement>('[data-marking]')].map(
      (row) => row.dataset.marking,
    );
  return { harness, rows };
}

const box = (key: 'list.mentionsMe' | 'list.responsible') =>
  screen.getByLabelText(t(key)) as HTMLInputElement;

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(() => {
  cleanup();
  clearIdentity();
});

describe("List: Mentions me and I'm responsible", () => {
  it('Mentions me keeps the rows of annotations whose mentions field names the person', () => {
    const { rows } = mount();
    expect(rows().sort()).toEqual(['M1', 'M2', 'M3', 'M4']);
    fireEvent.click(box('list.mentionsMe'));
    expect(rows()).toEqual(['M1']);
  });

  it("I'm responsible keeps the rows with the person in a person field", () => {
    const { rows } = mount();
    fireEvent.click(box('list.responsible'));
    expect(rows()).toEqual(['M2']);
  });

  it('both together keep what both accept (all filters must hold)', () => {
    const { rows } = mount();
    fireEvent.click(box('list.mentionsMe'));
    fireEvent.click(box('list.responsible'));
    expect(rows()).toEqual([]);
  });

  it('combined with Incomplete only keeps what all three accept', async () => {
    const { rows, harness } = mount();
    // Nothing of this type is incomplete: the intersection with "Incomplete only" is empty.
    await act(() => {
      harness.ui.listIncompleteOnly.value = true;
    });
    expect(rows()).toEqual([]);
    await act(() => {
      harness.ui.listIncompleteOnly.value = false;
    });
    fireEvent.click(box('list.mentionsMe'));
    expect(rows()).toEqual(['M1']);
  });

  it('shows neither control without a current person', () => {
    mount(false);
    expect(screen.queryByLabelText(t('list.mentionsMe'))).toBeNull();
    expect(screen.queryByLabelText(t('list.responsible'))).toBeNull();
  });

  it('the filters are not stored: they start off', () => {
    const { harness } = mount();
    expect(harness.ui.listMentionsMe.value).toBe(false);
    expect(harness.ui.listResponsible.value).toBe(false);
  });
});
