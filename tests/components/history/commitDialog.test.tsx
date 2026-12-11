import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import type { CommitOutcome, CommitPlan } from '../../../src/store/gitHistory';
import { EditorContext } from '../../../src/ui/EditorContext';
import { CommitDialog, commitRefusalMessage } from '../../../src/ui/history/CommitDialog';
import { sampleProject } from '../../model/fixtures';
import { createHarness } from '../harness';
import { DEFAULT_PLAN, HASHES, fakeHistory } from './historyFake';

// The Commit dialog (stage #4763, GW3, decision 17): the message and the author, the files the
// commit takes, the notes and the outcomes of `commit`.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

function planWith(patch: Partial<CommitPlan>) {
  return { status: 'plan', plan: { ...DEFAULT_PLAN.plan, ...patch } } as const;
}

async function setup(
  plan: unknown = DEFAULT_PLAN,
  outcome?: CommitOutcome,
  {
    await: wait = true,
    onCommitted,
  }: { await?: boolean; onCommitted?: (outcome: unknown) => void } = {},
) {
  const history = fakeHistory();
  history.spies.commitPlan.mockResolvedValue(plan);
  if (outcome) history.spies.commit.mockResolvedValue(outcome);
  const onClose = vi.fn();
  const harness = createHarness(sampleProject());
  render(
    <EditorContext.Provider value={harness.context}>
      <CommitDialog
        history={history}
        onClose={onClose}
        {...(onCommitted ? { onCommitted } : {})}
      />
    </EditorContext.Provider>,
  );
  if (wait)
    await waitFor(() => expect(document.querySelector('textarea')).not.toBeNull());
  return { history, onClose, harness };
}

const message = () => document.querySelector('textarea') as HTMLTextAreaElement;
const field = (label: string) =>
  document.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
const submit = () =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) => b.type === 'submit',
  ) as HTMLButtonElement;
const write = (text: string) => fireEvent.input(message(), { target: { value: text } });
const files = () =>
  Array.from(document.querySelectorAll('[data-commit-file]')).map((e) =>
    e.getAttribute('data-commit-file'),
  );

describe('opening', () => {
  it('asks for the plan once and shows the branch, the files and the note', async () => {
    const { history } = await setup();
    expect(history.spies.commitPlan).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-commit-dialog]')).not.toBeNull();
    expect(document.body.textContent).toContain('On branch main');
    expect(files()).toEqual(['proj/mapping.json']);
    expect(document.body.textContent).toContain(t('history.commit.note'));
  });

  it('shows the loading line before the plan arrives', async () => {
    await setup(new Promise(() => undefined), undefined, { await: false });
    expect(document.body.textContent).toContain(t('history.commit.loading'));
  });

  it('shows an error when the plan cannot be read', async () => {
    await setup({ status: 'error' }, undefined, { await: false });
    await waitFor(() =>
      expect(document.body.textContent).toContain(t('history.commit.fail.error')),
    );
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('prefills the author and says where it came from', async () => {
    for (const source of ['config', 'last', 'profile'] as const) {
      cleanup();
      await setup(planWith({ author: { name: 'Ana', email: 'a@x.y', source } }));
      expect(field('Name').value).toBe('Ana');
      expect(field('Email').value).toBe('a@x.y');
      expect(
        document
          .querySelector('[data-commit-author-source]')
          ?.getAttribute('data-commit-author-source'),
      ).toBe(source);
    }
  });

  it('has empty fields and no source line when nothing identifies the author', async () => {
    await setup(planWith({ author: { name: '', email: '', source: 'none' } }));
    expect(field('Name').value).toBe('');
    expect(document.querySelector('[data-commit-author-source]')).toBeNull();
  });
});

describe('the files', () => {
  const OUTSIDE = [
    { path: 'README.md', change: 'modified', outside: true },
    { path: 'proj/a.png', change: 'added', outside: false },
    { path: 'proj/b.json', change: 'deleted', outside: false },
  ] as const;

  it('lists the project files with their change and collapses the outside group', async () => {
    await setup(planWith({ files: OUTSIDE }));
    expect(files()).toEqual(['proj/a.png', 'proj/b.json']);
    expect(
      document.querySelector('[data-commit-file="proj/b.json"]')?.textContent,
    ).toContain('deleted');
    const group = document.querySelector('[data-commit-outside]') as HTMLElement;
    expect(group.textContent).toContain('1 file outside the project');
    fireEvent.click(group.querySelector('button') as HTMLButtonElement);
    expect(files()).toEqual(['proj/a.png', 'proj/b.json', 'README.md']);
    expect(document.body.textContent).toContain(t('history.commit.outsideHint'));
  });

  it('counts several outside files', async () => {
    await setup(
      planWith({
        files: [
          { path: 'a', change: 'added', outside: true },
          { path: 'b', change: 'added', outside: true },
        ],
      }),
    );
    expect(document.querySelector('[data-commit-outside]')?.textContent).toContain(
      '2 files outside the project',
    );
  });

  it('says there is nothing to commit and disables the button', async () => {
    await setup(
      planWith({
        files: [],
        refusal: { kind: 'unsupported-write', reason: 'nothing-to-commit' },
      }),
    );
    write('x');
    expect(document.body.textContent).toContain(t('history.commit.noFiles'));
    expect(submit().disabled).toBe(true);
  });
});

describe('notes and refusals of the plan', () => {
  it('warns that the app does not sign when commit.gpgsign is on', async () => {
    await setup(planWith({ gpgSign: true }));
    expect(document.querySelector('[data-commit-gpgsign]')?.textContent).toContain(
      'does not sign',
    );
  });

  it('has no warning when gpgsign is off', async () => {
    await setup();
    expect(document.querySelector('[data-commit-gpgsign]')).toBeNull();
  });

  it('shows a refusal such as a detached HEAD and cannot commit', async () => {
    await setup(
      planWith({ refusal: { kind: 'unsupported-write', reason: 'detached-head' } }),
    );
    write('x');
    expect(document.querySelector('[data-commit-refusal]')?.textContent).toContain(
      'HEAD is detached',
    );
    expect(submit().disabled).toBe(true);
  });
});

describe('the form', () => {
  it('needs a message, a name and an email', async () => {
    await setup();
    expect(submit().disabled).toBe(true);
    write('Save the map');
    expect(submit().disabled).toBe(false);
    fireEvent.input(field('Name'), { target: { value: '  ' } });
    expect(submit().disabled).toBe(true);
    fireEvent.input(field('Name'), { target: { value: 'Ana' } });
    fireEvent.input(field('Email'), { target: { value: '' } });
    expect(submit().disabled).toBe(true);
  });

  it('commits with the message and the author from the click, synchronously', async () => {
    const { history } = await setup(DEFAULT_PLAN, {
      status: 'committed',
      hash: HASHES[1],
      branch: 'main',
    });
    write('Save the map');
    fireEvent.input(field('Email'), { target: { value: 'b@x.y' } });
    fireEvent.click(submit());
    expect(history.spies.commit).toHaveBeenCalledTimes(1);
    expect(history.spies.commit).toHaveBeenCalledWith({
      message: 'Save the map',
      author: { name: 'Ana', email: 'b@x.y' },
    });
  });

  it('closes and toasts the short hash on success', async () => {
    const { onClose, harness } = await setup(DEFAULT_PLAN, {
      status: 'committed',
      hash: HASHES[1],
      branch: 'main',
    });
    write('Save the map');
    fireEvent.click(submit());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(harness.context.ui.toast.value).toBe(`Committed ${HASHES[1].slice(0, 7)}`);
  });

  it('calls onCommitted once with the outcome after a successful commit, never on a failure', async () => {
    const onCommitted = vi.fn();
    const committed = {
      status: 'committed',
      hash: HASHES[1],
      branch: 'main',
    } as const;
    const { onClose } = await setup(DEFAULT_PLAN, committed, { onCommitted });
    write('Save the map');
    fireEvent.click(submit());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onCommitted).toHaveBeenCalledTimes(1);
    expect(onCommitted).toHaveBeenCalledWith(committed);
    cleanup();
    const failed = vi.fn();
    await setup(DEFAULT_PLAN, { status: 'permission' }, { onCommitted: failed });
    write('Save the map');
    fireEvent.click(submit());
    await act(() => Promise.resolve());
    expect(failed).not.toHaveBeenCalled();
  });

  it('commits once for a double click', async () => {
    const { history } = await setup();
    write('Save the map');
    fireEvent.click(submit());
    fireEvent.click(submit());
    expect(history.spies.commit).toHaveBeenCalledTimes(1);
    await act(() => Promise.resolve());
  });
});

describe('failures keep the dialog open with what was typed', () => {
  const cases: [string, CommitOutcome, string][] = [
    ['permission', { status: 'permission' }, 'Write permission was not granted.'],
    [
      'locked',
      { status: 'refused', refusal: { kind: 'locked', file: 'index.lock' } },
      'index.lock is locked',
    ],
    [
      'ref-moved',
      { status: 'refused', refusal: { kind: 'ref-moved' } as never },
      'The branch moved',
    ],
    [
      'index-changed',
      { status: 'refused', refusal: { kind: 'index-changed' } as never },
      'The index changed',
    ],
    [
      'unmerged',
      { status: 'refused', refusal: { kind: 'unsupported-write', reason: 'unmerged' } },
      'unmerged entries',
    ],
    [
      'a path the writer cannot take',
      {
        status: 'refused',
        refusal: { kind: 'unsupported-write', reason: 'filter', path: 'proj/big.bin' },
      },
      'proj/big.bin',
    ],
    ['error', { status: 'error' }, 'Could not commit. The branch was not moved.'],
    ['invalid', { status: 'invalid', field: 'email' }, 'The email is required'],
  ];

  it.each(cases)('%s', async (_name, outcome, text) => {
    const { onClose } = await setup(DEFAULT_PLAN, outcome);
    write('Keep me');
    fireEvent.click(submit());
    await waitFor(() =>
      expect(document.querySelector('[data-commit-failure]')?.textContent).toContain(
        text,
      ),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(message().value).toBe('Keep me');
    expect(submit().disabled).toBe(false);
  });

  it('turns a rejected commit into the error line', async () => {
    const { history } = await setup();
    history.spies.commit.mockRejectedValue(new Error('boom'));
    write('x');
    fireEvent.click(submit());
    await waitFor(() =>
      expect(document.querySelector('[data-commit-failure]')).not.toBeNull(),
    );
  });
});

describe('both locales', () => {
  it('every refusal and outcome has a sentence in pt-BR', () => {
    locale.value = 'pt-BR';
    for (const key of [
      'history.commit.fail.detached-head',
      'history.commit.fail.unmerged',
      'history.commit.fail.merge-in-progress',
      'history.commit.fail.missing-index',
      'history.commit.fail.nothing-to-commit',
      'history.commit.fail.non-utf8-path',
      'history.commit.fail.ref-moved',
      'history.commit.fail.index-changed',
      'history.commit.gpgsign',
    ] as const) {
      expect(t(key)).not.toBe(key);
    }
  });
});

describe('the line-endings refusal', () => {
  it('has its own sentence naming the file, in both languages', () => {
    const refusal = {
      kind: 'unsupported-write',
      reason: 'line-endings',
      path: 'proj/a.json',
    } as const;
    for (const language of ['en-US', 'pt-BR'] as const) {
      locale.value = language;
      const text = commitRefusalMessage(refusal);
      expect(text).toContain('proj/a.json');
      expect(text).not.toContain('line-endings');
    }
    locale.value = 'en-US';
  });
});
