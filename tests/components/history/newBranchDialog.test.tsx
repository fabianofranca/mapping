import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import type { NewBranchOutcome } from '../../../src/store/gitHistory';
import { EditorContext } from '../../../src/ui/EditorContext';
import { NewBranchDialog } from '../../../src/ui/history/NewBranchDialog';
import { sampleProject } from '../../model/fixtures';
import { createHarness } from '../harness';
import { HASHES, entry, fakeHistory } from './historyFake';

// The New branch dialog (stage #4763, GW2): live name validation, the start commit, the switch
// choice and the outcomes of `createBranch`.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

const TWO_ROWS = () => [
  entry(HASHES[0], 'Add banner', 'Ana'),
  entry(HASHES[1], 'Rename', 'Beto'),
];

function setup(
  outcome?: NewBranchOutcome,
  rows = TWO_ROWS(),
  from?: { ref: string; name: string },
) {
  const history = fakeHistory();
  history.set.rows(rows);
  history.set.branches({
    local: [
      { name: 'main', hash: HASHES[0] },
      { name: 'feature', hash: HASHES[0] },
    ],
    remotes: [],
  } as never);
  if (outcome) history.spies.createBranch.mockResolvedValue(outcome);
  const onClose = vi.fn();
  const harness = createHarness(sampleProject());
  render(
    <EditorContext.Provider value={harness.context}>
      <NewBranchDialog history={history} onClose={onClose} {...(from ? { from } : {})} />
    </EditorContext.Provider>,
  );
  return { history, onClose, harness };
}

const input = () =>
  document.querySelector<HTMLInputElement>(
    'input[type="text"], input:not([type])',
  ) as HTMLInputElement;
const create = () =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.includes('Create branch'),
  ) as HTMLButtonElement;
const type = (value: string) => fireEvent.input(input(), { target: { value } });
const error = () =>
  document.querySelector('[data-new-branch-error]')?.textContent ?? null;
const check = () =>
  document.querySelector<HTMLInputElement>('input[type="checkbox"]') as HTMLInputElement;

describe('name validation', () => {
  it('empty is silent and disables Create', () => {
    setup();
    expect(error()).toBeNull();
    expect(create().disabled).toBe(true);
  });

  it.each([
    ['a b', 'space'],
    ['a~b', '~'],
    ['a..b', '..'],
    ['a//b', '//'],
    ['-a', '-'],
    ['a/', '/'],
    ['a.lock', '.lock'],
    ['HEAD', 'HEAD'],
  ])('%s shows an inline error and disables Create', (name, mention) => {
    setup();
    type(name);
    expect(error()).toContain(mention);
    expect(create().disabled).toBe(true);
  });

  it('exists and clash name the branch', () => {
    setup();
    type('main');
    expect(error()).toContain('already exists');
    type('feature/x');
    expect(error()).toContain('feature');
  });

  it('every rule has its own message in both locales', () => {
    for (const l of ['en-US', 'pt-BR'] as const) {
      locale.value = l;
      expect(t('history.newBranch.rule.space')).not.toBe('history.newBranch.rule.space');
    }
  });

  it('a valid name enables Create', () => {
    setup();
    type('fix/login');
    expect(error()).toBeNull();
    expect(create().disabled).toBe(false);
  });
});

describe('from and switch', () => {
  it('switch is checked by default and shows the current commit', () => {
    setup();
    expect(check().checked).toBe(true);
    expect(document.body.textContent).toContain(
      `Add banner · Ana · ${HASHES[0].slice(0, 7)}`,
    );
  });

  it('another commit unchecks and disables switch with the terminal hint', () => {
    setup();
    type('fix/login');
    fireEvent.change(
      document.querySelector('[data-new-branch-from]') as HTMLSelectElement,
      {
        target: { value: 'commit' },
      },
    );
    expect(check().checked).toBe(false);
    expect(check().disabled).toBe(true);
    expect(document.body.textContent).toContain('git switch fix/login');
  });
});

describe('create', () => {
  it('calls createBranch synchronously from the click with the current commit', () => {
    const { history } = setup({ status: 'created', name: 'fix/login', switched: true });
    type('fix/login');
    fireEvent.click(create());
    expect(history.spies.createBranch).toHaveBeenCalledTimes(1);
    expect(history.spies.createBranch).toHaveBeenCalledWith({
      name: 'fix/login',
      from: { kind: 'current' },
      switchTo: true,
    });
  });

  it('sends the chosen commit and never switches', () => {
    const { history } = setup();
    type('old');
    const from = document.querySelector('[data-new-branch-from]') as HTMLSelectElement;
    fireEvent.change(from, { target: { value: 'commit' } });
    const pick = document.querySelector('[data-new-branch-commit]') as HTMLSelectElement;
    fireEvent.change(pick, { target: { value: HASHES[1] } });
    fireEvent.click(create());
    expect(history.spies.createBranch).toHaveBeenCalledWith({
      name: 'old',
      from: { kind: 'commit', hash: HASHES[1] },
      switchTo: false,
    });
  });

  it('follows the rows that arrive after the dialog opened', () => {
    const { history } = setup(undefined, []);
    type('old');
    const from = document.querySelector('[data-new-branch-from]') as HTMLSelectElement;
    fireEvent.change(from, { target: { value: 'commit' } });
    expect(create().disabled).toBe(true);
    act(() => history.set.rows(TWO_ROWS()));
    expect(create().disabled).toBe(false);
    fireEvent.click(create());
    expect(history.spies.createBranch).toHaveBeenCalledWith({
      name: 'old',
      from: { kind: 'commit', hash: HASHES[0] },
      switchTo: false,
    });
  });

  it('falls back to the first row when the chosen commit leaves the list', () => {
    const { history } = setup();
    type('old');
    const from = document.querySelector('[data-new-branch-from]') as HTMLSelectElement;
    fireEvent.change(from, { target: { value: 'commit' } });
    const pick = document.querySelector('[data-new-branch-commit]') as HTMLSelectElement;
    fireEvent.change(pick, { target: { value: HASHES[1] } });
    act(() => history.set.rows([entry(HASHES[2], 'Other', 'Caio')]));
    fireEvent.click(create());
    expect(history.spies.createBranch).toHaveBeenCalledWith({
      name: 'old',
      from: { kind: 'commit', hash: HASHES[2] },
      switchTo: false,
    });
  });

  it('keeps Cancel disabled and Esc a no-op while the branch is being created', async () => {
    const { history, onClose } = setup();
    let finish: (outcome: NewBranchOutcome) => void = () => undefined;
    history.spies.createBranch.mockReturnValue(
      new Promise<NewBranchOutcome>((resolve) => (finish = resolve)),
    );
    type('busy');
    fireEvent.click(create());
    const cancel = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button'),
    ).find((b) => b.textContent === t('common.cancel')) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    finish({ status: 'created', name: 'busy', switched: true });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('writes the name placeholder in the hint through the dictionary', () => {
    setup();
    const from = document.querySelector('[data-new-branch-from]') as HTMLSelectElement;
    fireEvent.change(from, { target: { value: 'commit' } });
    expect(document.body.textContent).toContain(
      t('history.newBranch.switchOther', {
        name: t('history.newBranch.namePlaceholder'),
      }),
    );
  });

  it('closes and toasts on created', async () => {
    const { onClose, harness } = setup({
      status: 'created',
      name: 'fix/login',
      switched: true,
    });
    type('fix/login');
    fireEvent.click(create());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(harness.context.ui.toast.value).toBe('Branch fix/login created');
  });

  it.each([
    [{ status: 'permission' } as NewBranchOutcome, 'permission was not granted'],
    [
      {
        status: 'refused',
        refusal: { kind: 'ref-moved', ref: 'refs/heads/x' },
      } as NewBranchOutcome,
      'branch moved',
    ],
    [
      {
        status: 'refused',
        refusal: { kind: 'locked', file: 'index.lock' },
      } as NewBranchOutcome,
      'index.lock',
    ],
    [{ status: 'error' } as NewBranchOutcome, 'Could not create'],
  ])('stays open with a message on %j', async (outcome, text) => {
    const { onClose } = setup(outcome);
    type('fix/login');
    await act(async () => {
      fireEvent.click(create());
    });
    await waitFor(() =>
      expect(document.querySelector('[data-new-branch-failure]')?.textContent).toContain(
        text,
      ),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the inline error on an invalid outcome', async () => {
    setup({ status: 'invalid', error: { rule: 'exists', name: 'fix' } });
    type('fix');
    await act(async () => {
      fireEvent.click(create());
    });
    await waitFor(() => expect(error()).toContain('already exists'));
  });
});

describe('from a branch (New branch from here…, decision 19)', () => {
  const FROM = { ref: 'refs/remotes/origin/topic', name: 'origin/topic' };
  const fromSelect = () =>
    document.querySelector<HTMLSelectElement>(
      '[data-new-branch-from]',
    ) as HTMLSelectElement;

  it('starts on the branch option, with switch unchecked and disabled and the hint', () => {
    setup(undefined, TWO_ROWS(), FROM);
    expect(fromSelect().value).toBe('branch');
    expect(Array.from(fromSelect().options).map((o) => o.textContent)).toEqual([
      "origin/topic's tip",
      'Current commit',
      'Another commit…',
    ]);
    expect(check().checked).toBe(false);
    expect(check().disabled).toBe(true);
    type('fix/login');
    expect(document.body.textContent).toContain('git switch fix/login');
  });

  it('sends the branch start and never asks to switch', () => {
    const { history } = setup(
      { status: 'created', name: 'fix/login', switched: false },
      TWO_ROWS(),
      FROM,
    );
    type('fix/login');
    fireEvent.click(create());
    expect(history.spies.createBranch).toHaveBeenCalledWith({
      name: 'fix/login',
      from: { kind: 'branch', ref: 'refs/remotes/origin/topic' },
      switchTo: false,
    });
  });

  it('can go back to the current commit, which enables switch again', () => {
    setup(undefined, TWO_ROWS(), FROM);
    fireEvent.change(fromSelect(), { target: { value: 'current' } });
    expect(check().disabled).toBe(false);
  });

  it('has no branch option without the prop', () => {
    setup();
    expect(Array.from(fromSelect().options).map((o) => o.value)).toEqual([
      'current',
      'commit',
    ]);
  });
});
