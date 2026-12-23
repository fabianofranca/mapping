import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import type { SpecTagSetField } from '../../src/model/spec';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { TagSetField } from '../../src/ui/TagSetField';
import { createHarness, type Harness } from '../components/harness';
import { NOTE_TYPE, TAGS, tagProject } from '../support/tagProject';

// The Tags field of the Details (stage #5100, C3, decision 29).

const FIELD: SpecTagSetField = { key: 'topics', type: 'tagSet', set: 'topics' };
let copy = 0;

function mountField(harness: Harness) {
  const view = render(
    h(
      EditorContext.Provider,
      { value: harness.context },
      h(TagSetField, {
        field: FIELD,
        annotationId: 'A1',
        value: harness.project().annotations.find((a) => a.id === 'A1')?.values?.topics,
        label: 'Topics',
        readOnly: false,
      }),
    ),
  );
  return view;
}

const harnessOf = (count = 3) =>
  createHarness(tagProject(count, TAGS), false, { copyId: `copy-${++copy}` });

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('Tags field', () => {
  it('shows a chip per value with the tag color and a remove button', () => {
    const harness = harnessOf();
    harness.actions.assignTag('A1', 'topics', 'T1');
    const { container } = mountField(harness);
    const chip = container.querySelector<HTMLElement>('[data-tag="T1"]');
    expect(chip?.textContent).toContain('Navigation');
    expect(chip?.style.getPropertyValue('--tag-color')).toBe('#D32F2F');
    fireEvent.click(screen.getByLabelText(t('tags.remove', { name: 'Navigation' })));
    expect(harness.project().annotations[0]?.values?.topics).toBeUndefined();
  });

  it('filters the tags ignoring accents and case', () => {
    const harness = harnessOf();
    const { container } = mountField(harness);
    const input = screen.getByRole('combobox') as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'CAFE' } });
    const options = [...container.querySelectorAll('[role="option"]')].map(
      (o) => o.textContent,
    );
    expect(options.some((o) => o?.includes('Caf\u00e9'))).toBe(true);
    expect(options.some((o) => o?.includes('Navigation'))).toBe(false);
  });

  it('offers "Create tag" only without an exact match', () => {
    const harness = harnessOf();
    mountField(harness);
    const input = screen.getByRole('combobox') as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'error' } });
    expect(screen.queryByText(t('tags.create', { name: 'error' }))).toBeNull();
    fireEvent.input(input, { target: { value: 'Layout' } });
    expect(screen.getByText(t('tags.create', { name: 'Layout' }))).toBeTruthy();
  });

  it('Create tag makes the tag and assigns it', () => {
    const harness = harnessOf();
    mountField(harness);
    const input = screen.getByRole('combobox') as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'Layout' } });
    fireEvent.click(screen.getByText(t('tags.create', { name: 'Layout' })));
    const created = harness.project().tags?.find((tag) => tag.name === 'Layout');
    expect(created?.set).toBe('topics');
    expect(harness.project().annotations[0]?.values?.topics).toEqual([created?.id]);
  });

  it('"Configure tags…" asks for the Tags tab of the field\'s set', () => {
    const harness = harnessOf();
    mountField(harness);
    fireEvent.input(screen.getByRole('combobox'), { target: { value: '' } });
    fireEvent.click(screen.getByText(t('tags.configure')));
    expect(harness.ui.configureTags.value).toEqual({ type: NOTE_TYPE, set: 'topics' });
  });

  it('Enter picks the first item and Backspace in the empty input removes the last chip', () => {
    const harness = harnessOf();
    mountField(harness);
    const input = screen.getByRole('combobox') as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'err' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(harness.project().annotations[0]?.values?.topics).toEqual(['T3']);
    cleanup();
    mountField(harness);
    const again = screen.getByRole('combobox') as HTMLInputElement;
    fireEvent.keyDown(again, { key: 'Backspace' });
    expect(harness.project().annotations[0]?.values?.topics).toBeUndefined();
  });
});
