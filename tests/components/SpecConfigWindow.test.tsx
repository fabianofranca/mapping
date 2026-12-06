import { cleanup, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Project } from '../../src/model';
import { locale } from '../../src/store/settings';
import { SpecConfigWindow } from '../../src/ui/SpecConfigWindow';
import {
  SPEC_ID,
  addChip,
  addStyle,
  ann,
  chipProject,
  chipSpec,
} from '../model/styleFixtures';
import { createHarness, renderLive, type Harness } from './harness';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const BOLT = '<svg viewBox="0 0 24 24"><path d="M13 2 3 14h9l-1 8 10-12h-9z"/></svg>';
const STAR =
  '<svg viewBox="0 0 24 24"><path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z"/></svg>';

/** A chip project with the styles Alert (`S1`) and Calm (`S2`); the marking A1 uses Alert, A2 uses it too. */
function project(): Project {
  let p = chipProject();
  p = addStyle(p, 'S1', { tint: '#FF0000', size: 'l' }, 'Alert');
  p = addStyle(p, 'S2', { tint: '#00FF00' }, 'Calm');
  p = addChip(p, 'A1', { style: 'S1' });
  return addChip(p, 'A2', { style: 'S1' });
}

function setup(
  p: Project,
  props: { typeId?: string; readOnly?: boolean } = {},
): { harness: Harness; user: ReturnType<typeof userEvent.setup> } {
  const harness = createHarness(p);
  renderLive(harness, (live) => (
    <SpecConfigWindow
      project={live}
      specId={SPEC_ID}
      {...(props.typeId === undefined ? {} : { typeId: props.typeId })}
      readOnly={props.readOnly ?? false}
      onClose={() => undefined}
    />
  ));
  return { harness, user: userEvent.setup() };
}

const styles = (h: Harness) => h.project().styles ?? [];
const names = (h: Harness) => styles(h).map((s) => s.name);

describe('SpecConfigWindow — Styles tab', () => {
  it('opens on the Styles tab, on the type, with its styles listed', () => {
    setup(project());
    expect(screen.getByRole('tab', { name: 'Styles', selected: true })).toBeTruthy();
    const type = screen.getByRole('combobox', { name: 'Type' }) as HTMLSelectElement;
    expect(type.value).toBe('chip');
    expect(screen.getByRole('button', { name: /Alert/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Calm/ })).toBeTruthy();
  });

  it('opens on the type it was asked for', () => {
    setup(project(), { typeId: 'other' });
    expect(
      (screen.getByRole('combobox', { name: 'Type' }) as HTMLSelectElement).value,
    ).toBe('other');
  });

  it('creates a style with a free name, in one undo entry', async () => {
    const { harness, user } = setup(project());
    await user.click(screen.getByRole('button', { name: 'New style' }));
    expect(names(harness)).toEqual(['Alert', 'Calm', 'Style 1']);
    await user.click(screen.getByRole('button', { name: 'New style' }));
    expect(names(harness)).toEqual(['Alert', 'Calm', 'Style 1', 'Style 2']);
    harness.store.undo();
    expect(names(harness)).toEqual(['Alert', 'Calm', 'Style 1']);
  });

  it('renames the selected style; its users keep following it', async () => {
    const { harness, user } = setup(project());
    await user.click(screen.getByRole('button', { name: /Alert/ }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Danger{Enter}');
    expect(names(harness)).toEqual(['Danger', 'Calm']);
    expect(ann(harness.project(), 'A1').style).toBe('S1');
  });

  it('refuses a name another style of the type already has', async () => {
    const { harness, user } = setup(project());
    await user.click(screen.getByRole('button', { name: /Alert/ }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'calm{Enter}');
    expect(names(harness)).toEqual(['Alert', 'Calm']);
  });

  it('duplicates a style under a free name, in one undo entry', async () => {
    const { harness, user } = setup(project());
    await user.click(screen.getByRole('button', { name: /Alert/ }));
    await user.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(names(harness)).toEqual(['Alert', 'Calm', 'Alert copy']);
    expect(styles(harness)[2]?.values).toEqual(styles(harness)[0]?.values);
    harness.store.undo();
    expect(names(harness)).toEqual(['Alert', 'Calm']);
  });

  it('asks before deleting, says how many markings use the style, and keeps their look', async () => {
    const { harness, user } = setup(project());
    await user.click(screen.getByRole('button', { name: /Alert/ }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const confirm = screen.getByRole('alertdialog');
    expect(within(confirm).getByText(/2 markings/)).toBeTruthy();
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(names(harness)).toEqual(['Alert', 'Calm']);

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    expect(names(harness)).toEqual(['Calm']);
    const a1 = ann(harness.project(), 'A1');
    expect(a1.style).toBeUndefined();
    expect(a1.values?.tint).toBe('#FF0000');
    expect(a1.values?.size).toBe('l');
    harness.store.undo();
    expect(names(harness)).toEqual(['Alert', 'Calm']);
    expect(ann(harness.project(), 'A1').style).toBe('S1');
  });

  it('editing a value changes every user of the style', async () => {
    const { harness, user } = setup(project());
    await user.click(screen.getByRole('button', { name: /Alert/ }));
    await user.click(
      within(screen.getByRole('group', { name: 'size' })).getByRole('button', {
        name: 'm',
      }),
    );
    expect(styles(harness)[0]?.values.size).toBe('m');
    // The users store nothing for the linked field: they follow.
    expect(ann(harness.project(), 'A1').values?.size ?? null).toBeNull();
    expect(ann(harness.project(), 'A2').values?.size ?? null).toBeNull();
  });

  it('marks each field Linked or Copied', async () => {
    const { user } = setup(project());
    await user.click(screen.getByRole('button', { name: /Alert/ }));
    const row = (label: string) => screen.getByTestId(`style-field-${label}`);
    expect(within(row('size')).getByText('Linked')).toBeTruthy();
    expect(within(row('label')).getByText('Copied')).toBeTruthy();
    expect(within(row('caption')).getByText('Linked')).toBeTruthy();
    // A ref never belongs to a style.
    expect(screen.queryByTestId('style-field-target')).toBeNull();
  });

  it('clears a value the style sets', async () => {
    const { harness, user } = setup(project());
    await user.click(screen.getByRole('button', { name: /Alert/ }));
    await user.click(screen.getByRole('button', { name: 'Clear size' }));
    expect(styles(harness)[0]?.values.size ?? null).toBeNull();
  });

  it('flags a value the field no longer accepts', async () => {
    let p = project();
    p = {
      ...p,
      styles: p.styles?.map((s) =>
        s.id === 'S2' ? { ...s, values: { ...s.values, size: 'xl' } } : s,
      ),
    };
    const { harness, user } = setup(p);
    await user.click(screen.getByRole('button', { name: /Calm/ }));
    expect(screen.getByRole('note').textContent).toMatch(/no longer valid/);
    await user.click(screen.getByRole('button', { name: 'Clear size' }));
    expect(styles(harness)[1]?.values.size ?? null).toBeNull();
  });

  it('flags a style whose type no longer exists, and lets it go', async () => {
    let p = project();
    p = {
      ...p,
      styles: [
        ...(p.styles ?? []),
        {
          id: 'S9',
          name: 'Ghost',
          type: { specId: SPEC_ID, typeId: 'gone' },
          values: {},
        },
      ],
    };
    const { harness, user } = setup(p);
    const group = screen.getByRole('group', {
      name: 'Styles of types that no longer exist',
    });
    expect(within(group).getByText(/Ghost/)).toBeTruthy();
    await user.click(within(group).getByRole('button', { name: 'Delete Ghost' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    expect(names(harness)).toEqual(['Alert', 'Calm']);
  });

  it('"Add from the library" offers only the example styles not in the project', async () => {
    const spec = chipSpec((s) => {
      s.layers[0].annotationTypes[0].styles = [
        { name: 'Alert', values: { tint: '#FF0000' } },
        { name: 'Quiet', values: { size: 's' } },
        { name: 'Loud', values: { size: 'l' } },
      ];
    });
    let p = chipProject(spec);
    p = addStyle(p, 'S1', { tint: '#FF0000' }, 'alert');
    const { harness, user } = setup(p);
    const library = screen.getByRole('group', { name: 'From the library' });
    expect(within(library).queryByRole('button', { name: 'Add Alert' })).toBeNull();
    expect(within(library).getByRole('button', { name: 'Add Quiet' })).toBeTruthy();
    await user.click(within(library).getByRole('button', { name: 'Add Quiet' }));
    expect(names(harness)).toEqual(['alert', 'Quiet']);
    expect(styles(harness)[1]?.values).toEqual({ size: 's' });
    expect(within(library).queryByRole('button', { name: 'Add Quiet' })).toBeNull();
    expect(within(library).getByRole('button', { name: 'Add Loud' })).toBeTruthy();
  });

  it('read-only: nothing changes', () => {
    setup(project(), { readOnly: true });
    expect(
      (screen.getByRole('button', { name: 'New style' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

/** The file input of the Icons tab. */
function upload(user: ReturnType<typeof userEvent.setup>, label: string, files: File[]) {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  return user.upload(input, files);
}

const svg = (name: string, text: string) =>
  new File([text], name, { type: 'image/svg+xml' });

describe('SpecConfigWindow — Icons tab', () => {
  async function iconsTab(p: Project) {
    const result = setup(p);
    await result.user.click(screen.getByRole('tab', { name: 'Icons' }));
    return result;
  }

  it('creates a pack from SVG files, listing the error of each file that fails', async () => {
    const { harness, user } = await iconsTab(project());
    await user.type(screen.getByRole('textbox', { name: 'New pack name' }), 'Brand');
    await upload(user, 'Import SVG files into a new pack', [
      svg('bolt.svg', BOLT),
      svg('broken.svg', '<svg><script>x</script></svg>'),
      svg('star.svg', STAR),
    ]);
    await waitFor(() => expect(harness.project().iconPacks?.length).toBe(1));
    const pack = harness.project().iconPacks?.[0];
    expect(pack?.id).toBe('brand');
    expect(Object.keys(pack?.icons?.icons ?? {}).sort()).toEqual(['bolt', 'star']);
    expect(screen.getByRole('alert').textContent).toContain('broken.svg');
    expect(screen.queryByText('bolt.svg:')).toBeNull();
    // One history entry for the whole import.
    harness.store.undo();
    expect(harness.project().iconPacks ?? []).toEqual([]);
  });

  it('adds files to a pack, removes an icon, renames and deletes the pack', async () => {
    const { harness, user } = await iconsTab(project());
    await user.type(screen.getByRole('textbox', { name: 'New pack name' }), 'Brand');
    await upload(user, 'Import SVG files into a new pack', [svg('bolt.svg', BOLT)]);
    await waitFor(() => expect(harness.project().iconPacks?.length).toBe(1));

    await upload(user, 'Add SVG files to Brand', [svg('star.svg', STAR)]);
    await waitFor(() =>
      expect(Object.keys(harness.project().iconPacks?.[0]?.icons?.icons ?? {})).toEqual([
        'bolt',
        'star',
      ]),
    );

    await user.click(screen.getByRole('button', { name: 'Remove bolt' }));
    expect(Object.keys(harness.project().iconPacks?.[0]?.icons?.icons ?? {})).toEqual([
      'star',
    ]);
    // The last icon cannot go: delete the pack instead.
    expect(
      (screen.getByRole('button', { name: 'Remove star' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    const name = screen.getByRole('textbox', { name: 'Pack name' });
    await user.clear(name);
    await user.type(name, 'Logos{Enter}');
    expect(harness.project().iconPacks?.[0]?.name).toBe('Logos');
    expect(harness.project().iconPacks?.[0]?.id).toBe('brand');

    await user.click(screen.getByRole('button', { name: 'Delete pack' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    expect(harness.project().iconPacks ?? []).toEqual([]);
  });

  it('an icon field can pick <pack>:<name> after the import', async () => {
    const { harness, user } = await iconsTab(project());
    await user.type(screen.getByRole('textbox', { name: 'New pack name' }), 'Brand');
    await upload(user, 'Import SVG files into a new pack', [svg('bolt.svg', BOLT)]);
    await waitFor(() => expect(harness.project().iconPacks?.length).toBe(1));
    expect(harness.actions.setFieldValue('A1', 'glyph', 'brand:bolt').ok).toBe(true);
    expect(ann(harness.project(), 'A1').values?.glyph).toBe('brand:bolt');
  });
});

describe('SpecConfigWindow — Styles tab, a value on a field a style cannot set (CL1 TS3-f)', () => {
  it('shows a ref key stored in a style as a value to clear, not as a hidden one', async () => {
    const base = project();
    const p: Project = {
      ...base,
      styles: base.styles!.map((s) =>
        s.id === 'S1'
          ? { ...s, values: { ...s.values, target: { annotationId: 'A2' } } }
          : s,
      ),
    };
    const { harness, user } = setup(p);
    await user.click(screen.getByRole('button', { name: /Alert/ }));
    expect(screen.getByTestId('style-field-target')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Clear target' }));
    expect(styles(harness)[0]?.values.target).toBeUndefined();
  });
});
