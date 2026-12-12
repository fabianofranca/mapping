import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { SpecConfigWindow } from '../../src/ui/SpecConfigWindow';
import { createHarness, renderLive, type Harness } from '../components/harness';
import { TAGS, TAG_SPEC_ID, tagProject } from '../support/tagProject';

// The Tags tab of "Configure <spec>" (stage #5100, C4, decisions 28 and 30; board 6).

let copy = 0;

function mount(extra: { tab?: 'tags'; tagSet?: string; readOnly?: boolean } = {}) {
  const harness: Harness = createHarness(tagProject(3, TAGS), false, {
    copyId: `tags-pane-${++copy}`,
  });
  harness.actions.assignTag('A1', 'topics', 'T1');
  harness.actions.assignTag('A2', 'topics', 'T1');
  harness.actions.assignTag('A2', 'topics', 'T3');
  renderLive(harness, (live) =>
    h(SpecConfigWindow, {
      project: live,
      specId: TAG_SPEC_ID,
      readOnly: extra.readOnly ?? false,
      onClose: () => undefined,
      ...(extra.tab === undefined ? {} : { tab: extra.tab }),
      ...(extra.tagSet === undefined ? {} : { tagSet: extra.tagSet }),
    }),
  );
  return harness;
}

const tag = (harness: Harness, id: string) =>
  harness.project().tags?.find((x) => x.id === id);
async function typeInto(field: HTMLElement, text: string) {
  const user = userEvent.setup();
  await user.clear(field);
  // Leaves the field with Tab: an Enter would also act on the button a dialog focuses while the key is down.
  await user.type(field, text);
  await user.tab();
}
const rows = () =>
  within(screen.getByRole('list', { name: t('tagsPane.list') })).getAllByRole('listitem');

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('Tags tab', () => {
  it('is the third tab, after Styles and Icons', () => {
    mount();
    const tabs = screen.getAllByRole('tab').map((x) => x.textContent);
    expect(tabs).toEqual(['Styles', 'Icons', 'Tags']);
  });

  it('opens on the Tags tab when asked, and hides the set selector with one set', () => {
    mount({ tab: 'tags', tagSet: 'topics' });
    expect(screen.getByRole('tab', { name: 'Tags', selected: true })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: t('tagsPane.set') })).toBeNull();
  });

  it('lists the tags sorted by name, with their usage', () => {
    mount({ tab: 'tags' });
    const text = rows().map((r) => r.textContent ?? '');
    expect(rows().map((r) => r.querySelector('.style-list-name')?.textContent)).toEqual([
      TAGS[1]!.name,
      'Error',
      'Navigation',
    ]);
    expect(text[0]).toContain(t('styleWin.usersNone'));
    expect(text[1]).toContain(t('styleWin.usersOne'));
    expect(text[2]).toContain(t('styleWin.users', { count: 2 }));
  });

  it('"New tag" creates a tag with the next free color and selects it', () => {
    const harness = mount({ tab: 'tags' });
    fireEvent.click(screen.getByRole('button', { name: t('tagsPane.new') }));
    const created = harness.project().tags?.find((x) => !TAGS.some((o) => o.id === x.id));
    expect(created?.set).toBe('topics');
    expect(created?.name).toBe(t('tagsPane.newName', { n: 1 }));
    const name = screen.getByRole('textbox', {
      name: t('tagsPane.name'),
    }) as HTMLInputElement;
    expect(name.value).toBe(created?.name);
  });

  it('shows the form of the selected tag: name, preview with the dot, color, icon, description, delete', () => {
    const { container } = { container: document.body };
    mount({ tab: 'tags' });
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    expect(
      (screen.getByRole('textbox', { name: t('tagsPane.name') }) as HTMLInputElement)
        .value,
    ).toBe('Navigation');
    const preview = container.querySelector<HTMLElement>('.tags-pane-preview')!;
    expect(preview.querySelector('[data-tag="T1"]')?.textContent).toContain('Navigation');
    expect(preview.textContent).toContain(t('tagsPane.compact'));
    expect(preview.querySelector('.tag-dot')).not.toBeNull();
    expect(screen.getByRole('group', { name: t('tagsPane.color') })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: t('tagsPane.description') })).toBeTruthy();
    expect(screen.getByRole('button', { name: t('tagsPane.delete') })).toBeTruthy();
    expect(container.textContent).toContain(t('tagsPane.iconLabel'));
  });

  it('has no "Merge with…" button', () => {
    mount({ tab: 'tags' });
    expect(screen.queryByRole('button', { name: /merge with/i })).toBeNull();
  });

  it('recolors with the color control and edits the description', async () => {
    const harness = mount({ tab: 'tags' });
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    const group = screen.getByRole('group', { name: t('tagsPane.color') });
    fireEvent.click(within(group).getAllByRole('button')[1]!);
    expect(tag(harness, 'T1')?.color).not.toBe('#D32F2F');
    const description = screen.getByRole('textbox', { name: t('tagsPane.description') });
    await typeInto(description, 'Moving around');
    expect(tag(harness, 'T1')?.description).toBe('Moving around');
  });

  it('renames a tag', async () => {
    const harness = mount({ tab: 'tags' });
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    const name = screen.getByRole('textbox', { name: t('tagsPane.name') });
    await typeInto(name, 'Flow');
    expect(tag(harness, 'T1')?.name).toBe('Flow');
  });

  it('renaming onto an existing name asks first; Merge merges, Cancel changes nothing', async () => {
    const harness = mount({ tab: 'tags' });
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    const name = screen.getByRole('textbox', { name: t('tagsPane.name') });
    await typeInto(name, 'error');
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain(
      t('tagsPane.mergeBody', {
        name: 'Error',
        count: t('styleWin.usersOne'),
        from: 'Navigation',
      }),
    );
    expect(tag(harness, 'T1')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: t('common.cancel') }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(tag(harness, 'T1')?.name).toBe('Navigation');
    await typeInto(name, 'error');
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: t('tagsPane.merge'),
      }),
    );
    expect(tag(harness, 'T1')).toBeUndefined();
    expect(
      harness.project().annotations.find((a) => a.id === 'A1')?.values?.topics,
    ).toEqual(['T3']);
  });

  it('Enter in the Name keeps the Merge dialog open (fix CL1, 2.10)', async () => {
    const harness = mount({ tab: 'tags' });
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    const name = screen.getByRole('textbox', { name: t('tagsPane.name') });
    const user = userEvent.setup();
    await user.clear(name);
    await user.type(name, 'error{Enter}');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const dialog = screen.getByRole('alertdialog');
    expect(
      within(dialog).getByRole('button', { name: t('tagsPane.merge') }),
    ).toBeTruthy();
    expect(tag(harness, 'T1')?.name).toBe('Navigation');
  });

  it('a name that differs only by an accent is not a clash: it renames, as the model does', async () => {
    const harness = mount({ tab: 'tags' });
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    await typeInto(screen.getByRole('textbox', { name: t('tagsPane.name') }), 'cafe');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(tag(harness, 'T1')?.name).toBe('cafe');
  });

  it('after a merge the tag that remains is the selected one', async () => {
    mount({ tab: 'tags' });
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    await typeInto(screen.getByRole('textbox', { name: t('tagsPane.name') }), 'error');
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: t('tagsPane.merge'),
      }),
    );
    const name = screen.getByRole('textbox', {
      name: t('tagsPane.name'),
    }) as HTMLInputElement;
    expect(name.value).toBe('Error');
  });

  it('deletes after a confirmation that says how many markings hold the tag', () => {
    const harness = mount({ tab: 'tags' });
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    fireEvent.click(screen.getByRole('button', { name: t('tagsPane.delete') }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain(
      t('tagsPane.deleteBody', {
        name: 'Navigation',
        count: t('styleWin.users', { count: 2 }),
      }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: t('common.delete') }));
    expect(tag(harness, 'T1')).toBeUndefined();
    expect(harness.project().annotations.find((a) => a.id === 'A1')?.values).toEqual({
      title: null,
    });
  });

  it('the footer names the fields that use the set', () => {
    mount({ tab: 'tags' });
    expect(document.body.textContent).toContain(
      t('tagsPane.usedBy', { fields: 'Note › topics (Notes)' }),
    );
  });
});
