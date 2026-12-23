import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorDialogs } from '../../src/app/EditorDialogs';
import { useEditorDialogs } from '../../src/app/useEditorDialogs';
import { sampleProject } from '../model/fixtures';
import { sampleThread } from '../model/threadFixtures';
import { clearIdentity, rememberedEmail, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { WhoAreYouDialog } from '../../src/ui/people/WhoAreYouDialog';
import { createHarness, type Harness } from './harness';

// "Who are you?" (stage #4146, PE4, decision 13): the dialog and when it opens.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  clearIdentity();
});
afterEach(() => {
  cleanup();
  clearIdentity();
  localStorage.clear();
});

async function withPeople(harness: Harness, names: readonly string[]) {
  const out = [];
  for (const name of names) {
    const first = name.split(' ')[0]!.toLowerCase();
    const created = await harness.context.session.people.create({
      name,
      email: `${first}@example.com`,
      role: first === 'ana' ? 'Designer' : null,
    });
    if (!created.ok) throw new Error(`profile ${name}: ${created.error}`);
    out.push(created.person);
  }
  return out;
}

function mountDialog(harness: Harness, onClose = vi.fn()) {
  render(
    <EditorContext.Provider value={harness.context}>
      <WhoAreYouDialog onClose={onClose} />
    </EditorContext.Provider>,
  );
  return onClose;
}

const who = (h: Harness) => h.context.session.who;

describe('WhoAreYouDialog › listing', () => {
  it('lists the profiles (name, role, email) and the authors without a profile', async () => {
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza', 'Bia Lima']);
    await harness.context.session.threads.create(
      sampleThread({
        id: 't1',
        messages: [
          {
            id: 'm1',
            author: { kind: 'human', name: 'Carlos Dias', email: 'carlos@example.com' },
            at: '2026-09-01T10:00:00.000Z',
            text: 'Hello',
            proposal: null,
          },
        ],
      }),
    );
    mountDialog(harness);
    expect(screen.getByRole('heading', { name: 'Who are you?' })).toBeTruthy();
    expect(screen.getByText('Ana Souza')).toBeTruthy();
    expect(screen.getByText('Designer')).toBeTruthy();
    expect(screen.getByText('ana@example.com')).toBeTruthy();
    expect(screen.getByText('From comments')).toBeTruthy();
    expect(screen.getByText('Carlos Dias')).toBeTruthy();
    expect(screen.getByText('No profile')).toBeTruthy();
  });

  it('the profile with the Settings email comes first and has the focus', async () => {
    setIdentity('Dev', 'bia@example.com');
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza', 'Bia Lima']);
    mountDialog(harness);
    const options = screen.getAllByRole('button', { name: /@example\.com/ });
    expect(options[0]!.textContent).toContain('Bia Lima');
    expect(document.activeElement).toBe(options[0]);
  });
});

describe('WhoAreYouDialog › choosing', () => {
  it('a profile signs and, with "Remember on this device" (default), the device keeps it', async () => {
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza', 'Bia Lima']);
    const onClose = mountDialog(harness);
    const remember = screen.getByRole('checkbox', {
      name: 'Remember on this device',
    }) as HTMLInputElement;
    expect(remember.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Bia Lima/ }));
    expect(who(harness).effective.value).toEqual({
      name: 'Bia Lima',
      email: 'bia@example.com',
    });
    expect(rememberedEmail(harness.project().project.id)).toBe('bia@example.com');
    expect(onClose).toHaveBeenCalled();
  });

  it('unchecked, it signs for this session and clears any stored choice', async () => {
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza', 'Bia Lima']);
    who(harness).choosePerson(harness.context.session.people.list.value[0]!, true);
    expect(rememberedEmail(harness.project().project.id)).not.toBeNull();
    mountDialog(harness);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Remember on this device' }));
    fireEvent.click(screen.getByRole('button', { name: /Bia Lima/ }));
    expect(who(harness).effective.value?.email).toBe('bia@example.com');
    expect(rememberedEmail(harness.project().project.id)).toBeNull();
  });

  it('an author without a profile signs with its name and email and writes nothing', async () => {
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza']);
    await harness.context.session.threads.create(
      sampleThread({
        id: 't1',
        messages: [
          {
            id: 'm1',
            author: { kind: 'human', name: 'Carlos Dias', email: 'carlos@example.com' },
            at: '2026-09-01T10:00:00.000Z',
            text: 'Hello',
            proposal: null,
          },
        ],
      }),
    );
    const before = harness.context.session.people.list.value;
    const onClose = mountDialog(harness);
    fireEvent.click(screen.getByRole('button', { name: /Carlos Dias/ }));
    expect(who(harness).effective.value).toEqual({
      name: 'Carlos Dias',
      email: 'carlos@example.com',
    });
    expect(harness.context.session.people.list.value).toBe(before);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('WhoAreYouDialog › I am new here', () => {
  it('shows the form filled with the Settings identity; saving creates the profile and signs', async () => {
    setIdentity('Dev Person', 'dev@example.com');
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza']);
    const onClose = mountDialog(harness);
    fireEvent.click(screen.getByRole('button', { name: "I'm new here…" }));
    const name = screen.getByRole('textbox', { name: /Name/ }) as HTMLInputElement;
    const email = screen.getByRole('textbox', { name: /Email/ }) as HTMLInputElement;
    expect(name.value).toBe('Dev Person');
    expect(email.value).toBe('dev@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Create profile and continue' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(
      harness.context.session.people.list.value.some(
        (p) => p.email === 'dev@example.com',
      ),
    ).toBe(true);
    expect(who(harness).effective.value).toEqual({
      name: 'Dev Person',
      email: 'dev@example.com',
    });
  });

  it('Back returns to the list without creating anything', async () => {
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza']);
    mountDialog(harness);
    fireEvent.click(screen.getByRole('button', { name: "I'm new here…" }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Ana Souza')).toBeTruthy();
    expect(harness.context.session.people.list.value).toHaveLength(1);
  });
});

describe('WhoAreYouDialog › reading only', () => {
  it('"Just read for now" closes with no identity and stops asking', async () => {
    setIdentity('Dev', 'dev@example.com');
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza']);
    const onClose = mountDialog(harness);
    fireEvent.click(screen.getByRole('button', { name: 'Just read for now' }));
    expect(who(harness).effective.value).toBeNull();
    expect(who(harness).needsChoice.value).toBe(false);
    expect(onClose).toHaveBeenCalled();
  });

  it('"Just read for now" while someone is signed leaves no identity', async () => {
    const harness = createHarness(sampleProject());
    const [ana] = await withPeople(harness, ['Ana Souza']);
    who(harness).choosePerson(ana!, false);
    const onClose = mountDialog(harness);
    fireEvent.click(screen.getByRole('button', { name: 'Just read for now' }));
    expect(who(harness).effective.value).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Esc with nobody signed is "Just read for now"; Esc while signed keeps the identity', async () => {
    const harness = createHarness(sampleProject());
    const [ana] = await withPeople(harness, ['Ana Souza']);
    const onClose = mountDialog(harness);
    const dialog = document.querySelector('dialog')!;
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(who(harness).needsChoice.value).toBe(false);
    expect(who(harness).effective.value).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    cleanup();

    who(harness).choosePerson(ana!, false);
    const again = mountDialog(harness);
    fireEvent(
      document.querySelector('dialog')!,
      new Event('cancel', { cancelable: true }),
    );
    expect(who(harness).effective.value?.email).toBe('ana@example.com');
    expect(again).toHaveBeenCalledTimes(1);
  });
});

describe('who opens the dialog (decision 13)', () => {
  function Host() {
    const dialogs = useEditorDialogs();
    return <EditorDialogs dialogs={dialogs} />;
  }
  function mountHost(harness: Harness) {
    render(
      <EditorContext.Provider value={harness.context}>
        <Host />
      </EditorContext.Provider>,
    );
  }
  const isOpen = () => screen.queryByRole('heading', { name: 'Who are you?' }) !== null;

  it('opens in a writable project with people and no remembered choice', async () => {
    const harness = createHarness(sampleProject());
    mountHost(harness);
    expect(isOpen()).toBe(false); // no people: it never asks
    await withPeople(harness, ['Ana Souza']);
    await waitFor(() => expect(isOpen()).toBe(true));
  });

  it('does not open once a choice exists in the session', async () => {
    const harness = createHarness(sampleProject());
    const [ana] = await withPeople(harness, ['Ana Souza']);
    who(harness).choosePerson(ana!, false);
    mountHost(harness);
    await new Promise((r) => setTimeout(r, 20));
    expect(isOpen()).toBe(false);
  });

  it('never opens in a read-only project', async () => {
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza']);
    // The copy turns read-only after the profiles were written (e.g. a History view of the folder).
    (harness.store.readOnly as unknown as { value: boolean }).value = true;
    mountHost(harness);
    await new Promise((r) => setTimeout(r, 20));
    expect(isOpen()).toBe(false);
  });

  it('the composer button and the menu ask for it on purpose, even when signed', async () => {
    const harness = createHarness(sampleProject());
    const [ana] = await withPeople(harness, ['Ana Souza']);
    who(harness).choosePerson(ana!, false);
    mountHost(harness);
    expect(isOpen()).toBe(false);
    who(harness).ask();
    await waitFor(() => expect(isOpen()).toBe(true));
  });

  it('a request counted in the previous project does not open it in the next one', async () => {
    const a = createHarness(sampleProject());
    const [ana] = await withPeople(a, ['Ana Souza']);
    who(a).choosePerson(ana!, false);
    const b = createHarness(sampleProject());
    const view = (h: Harness) => (
      <EditorContext.Provider value={h.context}>
        <Host />
      </EditorContext.Provider>
    );
    const { rerender } = render(view(a));
    who(a).ask();
    await waitFor(() => expect(isOpen()).toBe(true));
    cleanup();
    const second = render(view(a));
    second.rerender(view(b));
    await new Promise((r) => setTimeout(r, 20));
    expect(isOpen()).toBe(false);
    void rerender;
  });

  it('closing another dialog does not bring it back once it was shown', async () => {
    const harness = createHarness(sampleProject());
    await withPeople(harness, ['Ana Souza']);
    let dialogs: ReturnType<typeof useEditorDialogs> | null = null;
    function Capture() {
      dialogs = useEditorDialogs();
      return <EditorDialogs dialogs={dialogs} />;
    }
    render(
      <EditorContext.Provider value={harness.context}>
        <Capture />
      </EditorContext.Provider>,
    );
    await waitFor(() => expect(isOpen()).toBe(true));
    dialogs!.show({ kind: 'help' });
    await waitFor(() => expect(isOpen()).toBe(false));
    dialogs!.close();
    await new Promise((r) => setTimeout(r, 30));
    expect(isOpen()).toBe(false);
  });
});
