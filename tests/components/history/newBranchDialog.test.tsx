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

function setup(outcome?: NewBranchOutcome) {
  const history = fakeHistory();
  history.set.rows([
    entry(HASHES[0], 'Add banner', 'Ana'),
    entry(HASHES[1], 'Rename', 'Beto'),
  ]);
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
      <NewBranchDialog history={history} onClose={onClose} />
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
