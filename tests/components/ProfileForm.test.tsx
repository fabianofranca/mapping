import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { personColorFor, type Person } from '../../src/model';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { ProfileForm } from '../../src/ui/people/ProfileForm';
import { sampleProject } from '../model/fixtures';
import { createHarness } from './harness';

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(props: Partial<Parameters<typeof ProfileForm>[0]> = {}, readOnly = false) {
  const harness = createHarness(sampleProject(), readOnly);
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(
    <EditorContext.Provider value={harness.context}>
      <ProfileForm
        submitLabel="Create"
        onSaved={onSaved}
        onCancel={onCancel}
        {...props}
      />
    </EditorContext.Provider>,
  );
  const people = harness.context.session.people;
  return { harness, people, onSaved, onCancel };
}
const name = () => screen.getByLabelText(t('profile.name')) as HTMLInputElement;
const email = () => screen.getByLabelText(t('profile.email')) as HTMLInputElement;
const submit = () => screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;

describe('ProfileForm', () => {
  it('creates a person with the typed fields and the email-derived color', async () => {
    const user = userEvent.setup();
    const { people, onSaved } = mount();
    await user.type(name(), 'Marina Alves');
    await user.type(email(), 'marina@example.com');
    await user.type(screen.getByLabelText(t('profile.role')), 'Designer');
    await user.click(submit());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const saved = onSaved.mock.calls[0]![0] as Person;
    expect(saved).toMatchObject({
      name: 'Marina Alves',
      email: 'marina@example.com',
      role: 'Designer',
      color: personColorFor('marina@example.com'),
    });
    expect(people.list.value).toHaveLength(1);
  });

  it('shows the inline validation and does not save', async () => {
    const user = userEvent.setup();
    const { people, onSaved } = mount();
    await user.type(email(), 'nope');
    expect(email().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(t('profile.error.emailInvalid'))).toBeTruthy();
    await user.click(submit());
    expect(name().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(t('profile.error.nameRequired'))).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    expect(people.list.value).toHaveLength(0);
  });

  it('rejects a role over the limit', async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText(t('profile.role')), 'x'.repeat(61));
    expect(screen.getByText(t('profile.error.roleTooLong'))).toBeTruthy();
  });

  it('shows the taken-email error at the email field', async () => {
    const user = userEvent.setup();
    const { people, onSaved } = mount();
    await people.create({ name: 'Other', email: 'marina@example.com' });
    await user.type(name(), 'Marina');
    await user.type(email(), 'Marina@Example.com');
    await user.click(submit());
    await waitFor(() =>
      expect(screen.getByText(t('profile.error.emailTaken'))).toBeTruthy(),
    );
    expect(email().getAttribute('aria-invalid')).toBe('true');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('the picked color wins over the email color', async () => {
    const user = userEvent.setup();
    const { onSaved } = mount();
    await user.type(name(), 'Marina');
    await user.type(email(), 'marina@example.com');
    const auto = personColorFor('marina@example.com');
    const other = auto === 'pink' ? 'teal' : 'pink';
    await user.click(screen.getByRole('radio', { name: t(`profile.color.${other}`) }));
    await user.click(submit());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect((onSaved.mock.calls[0]![0] as Person).color).toBe(other);
  });

  it('edit sends only the changed fields', async () => {
    const user = userEvent.setup();
    const { people, harness } = mount();
    const created = await people.create({ name: 'Marina', email: 'm@example.com' });
    if (!created.ok) throw new Error('setup');
    cleanup();
    const update = vi.spyOn(people, 'update');
    const onSaved = vi.fn();
    render(
      <EditorContext.Provider value={harness.context}>
        <ProfileForm
          person={created.person}
          submitLabel="Save"
          onSaved={onSaved}
          onCancel={vi.fn()}
        />
      </EditorContext.Provider>,
    );
    await user.clear(name());
    await user.type(name(), 'Marina Alves');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(update).toHaveBeenCalledWith(created.person.id, { name: 'Marina Alves' });
  });

  it('Cancel and Esc call onCancel', async () => {
    const user = userEvent.setup();
    const { onCancel } = mount();
    await user.click(screen.getByRole('button', { name: t('common.cancel') }));
    fireEvent.keyDown(name(), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('read-only shows a generic alert', async () => {
    const user = userEvent.setup();
    const { onSaved } = mount({}, true);
    await user.type(name(), 'Marina');
    await user.type(email(), 'm@example.com');
    await user.click(submit());
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByText(t('profile.error.readOnly'))).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('prefills name and email', () => {
    mount({ prefill: { name: 'Ana', email: 'ana@example.com' } });
    expect(name().value).toBe('Ana');
    expect(email().value).toBe('ana@example.com');
  });

  it('an unreadable photo shows an alert, drops the choice and the profile saves without it', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.reject(new Error('undecodable'))),
    );
    URL.createObjectURL = vi.fn(() => 'blob:bad');
    URL.revokeObjectURL = vi.fn();
    const user = userEvent.setup();
    const { people, onSaved } = mount();
    await user.type(name(), 'Marina Alves');
    await user.type(email(), 'marina@example.com');
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['x'], 'bad.png', { type: 'image/png' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      t('profile.error.photoUnreadable'),
    );
    expect(screen.queryByRole('button', { name: t('profile.removePhoto') })).toBeNull();
    await user.click(submit());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(people.list.value[0]?.photo).toBeNull();
  });
  it('keeps saving off while the picked photo is still decoding, so the photo is never dropped', async () => {
    let decoded: (bitmap: {
      width: number;
      height: number;
      close: () => void;
    }) => void = () => undefined;
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => new Promise((resolve) => (decoded = resolve))),
    );
    URL.createObjectURL = vi.fn(() => 'blob:big');
    URL.revokeObjectURL = vi.fn();
    const user = userEvent.setup();
    const { people, onSaved } = mount();
    await user.type(name(), 'Marina Alves');
    await user.type(email(), 'marina@example.com');
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['x'], 'big.jpg', { type: 'image/jpeg' }));
    expect(submit().disabled).toBe(true);
    // Enter in a field submits the form too: it must not save without the photo.
    fireEvent.submit(submit().closest('form') as HTMLFormElement);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onSaved).not.toHaveBeenCalled();
    expect(people.list.value).toHaveLength(0);
    // Once the picture is decoded the square is known and saving is allowed again.
    decoded({ width: 200, height: 100, close: () => undefined });
    await waitFor(() => expect(submit().disabled).toBe(false));
  });
});

describe('ProfileForm: a shared folder that is not connected (stage #4378, SF4)', () => {
  it('not-connected tells the person to connect the shared folder, not a generic failure', async () => {
    const user = userEvent.setup();
    const { people, onSaved } = mount();
    const create = vi
      .spyOn(people, 'create')
      .mockResolvedValue({ ok: false, error: 'not-connected' });
    await user.type(name(), 'Marina');
    await user.type(email(), 'm@example.com');
    await user.click(submit());
    await waitFor(() =>
      expect(screen.getByText(t('profile.error.notConnected'))).toBeTruthy(),
    );
    expect(create).toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
