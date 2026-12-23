import { act, cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { SCHEMA_VERSION } from '../../src/model';
import { EditorContext } from '../../src/ui/EditorContext';
import { SettingsDialog } from '../../src/ui/SettingsDialog';
import { BUILD_ID } from '../../src/utils/build';
import { clearReportedErrors, reportError } from '../../src/utils/report';
import { sampleProject } from '../model/fixtures';
import { createHarness } from './harness';

beforeEach(() => {
  clearReportedErrors();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Settings › About', () => {
  const clipboard = (writeText: (text: string) => Promise<void>) =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

  it('shows build, channel and schema, and copies the report', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    clipboard(writeText);
    render(<SettingsDialog onClose={vi.fn()} onShowShortcuts={vi.fn()} />);

    const about = screen.getByRole('region', { name: t('about.title') });
    expect(within(about).getByText(BUILD_ID)).toBeTruthy();
    expect(within(about).getByText(t('status.channelMain'))).toBeTruthy();
    expect(within(about).getByText(String(SCHEMA_VERSION))).toBeTruthy();

    await user.click(within(about).getByRole('button', { name: t('about.copy') }));
    const text = writeText.mock.calls[0]?.[0] ?? '';
    expect(text).toContain(
      `build: ${BUILD_ID}\nchannel: main\nschema: ${SCHEMA_VERSION}\nremoteImages: 0 allowed origins\nstorage: -\n`,
    );
    expect(text).toContain('\nproblems: 0\nerrors: 0');
    expect(within(about).getByText(t('diagnostics.copied'))).toBeTruthy();
  });

  it('has the intro, then the lines in order, with the errors after Remote images', () => {
    render(<SettingsDialog onClose={vi.fn()} onShowShortcuts={vi.fn()} />);
    const about = screen.getByRole('region', { name: t('about.title') });
    const texts = [...about.querySelectorAll('p')].map((p) => p.textContent?.trim());
    expect(texts[0]).toBe(t('about.intro'));
    expect(texts.slice(1, 7)).toEqual([
      `${t('about.build')}: ${BUILD_ID}`,
      `${t('about.channel')}: ${t('status.channelMain')}`,
      `${t('about.schema')}: ${SCHEMA_VERSION}`,
      `${t('about.remoteImages')}: ${t('about.remoteImagesValue', { count: 0 })}`,
      t('about.errors', { count: 0 }),
      t('about.copy'),
    ]);
  });

  it('the count follows a new error with the dialog open', async () => {
    render(<SettingsDialog onClose={vi.fn()} onShowShortcuts={vi.fn()} />);
    const about = screen.getByRole('region', { name: t('about.title') });
    expect(within(about).getByText(t('about.errors', { count: 0 }))).toBeTruthy();
    await act(async () => {
      reportError('window', new Error('one'));
      reportError('window', new Error('one'));
    });
    expect(within(about).getByText(t('about.errors', { count: 2 }))).toBeTruthy();
  });

  it('says so when the copy fails', async () => {
    const user = userEvent.setup();
    clipboard(async () => {
      throw new Error('denied');
    });
    render(<SettingsDialog onClose={vi.fn()} onShowShortcuts={vi.fn()} />);
    const about = screen.getByRole('region', { name: t('about.title') });
    await user.click(within(about).getByRole('button', { name: t('about.copy') }));
    expect(within(about).getByRole('status').textContent).toBe(t('common.copyFailed'));
  });

  it('inside a project, copies the storage and the counts', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    clipboard(writeText);
    const harness = createHarness(sampleProject());
    render(
      <EditorContext.Provider value={harness.context}>
        <SettingsDialog
          onClose={vi.fn()}
          onShowShortcuts={vi.fn()}
          project={harness.project()}
        />
      </EditorContext.Provider>,
    );
    const about = screen.getByRole('region', { name: t('about.title') });
    await user.click(within(about).getByRole('button', { name: t('about.copy') }));
    const text = writeText.mock.calls[0]?.[0] ?? '';
    expect(text).toContain('\nstorage: folder\n');
    expect(text).toContain(`containers: ${harness.project().containers.length},`);
  });
});
