import { cleanup, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t, type TranslationKey } from '../../src/i18n';
import {
  findingTexts,
  skipTexts,
  type DesignAudit,
  type DesignFinding,
  type DesignSkip,
  type Project,
} from '../../src/model';
import { locale } from '../../src/store/settings';
import { selectedItems } from '../../src/store/ui';
import { ContainerDesignSection } from '../../src/ui/ContainerDesignSection';
import { sampleProject } from '../model/fixtures';
import { createHarness, renderLive } from './harness';

// Stage #3637, phase A5 (decisions 8, 10 and 11): a container's "Design" section in Details. The audit itself is mocked
// with a fixed answer, so the tests are about what the section asks, when, and how it shows the answer.

const audits = vi.hoisted(() => ({
  calls: 0,
  answer: null as unknown,
}));

vi.mock('../../src/model', async (importOriginal) => {
  const model = await importOriginal<typeof import('../../src/model')>();
  return {
    ...model,
    auditContainer: (): DesignAudit => {
      audits.calls += 1;
      return audits.answer as DesignAudit;
    },
  };
});

beforeEach(() => {
  locale.value = 'en-US';
  audits.calls = 0;
  audits.answer = null;
});
afterEach(cleanup);

function finding(
  severity: 'must' | 'should',
  markings: readonly string[],
  extra: Partial<DesignFinding> = {},
): DesignFinding {
  const texts = findingTexts(
    ['design.spacing-off-scale.verticalOne', { gap: 5, step: 4 }],
    ['design.spacing-off-scale.hintPlaced', {}],
  );
  return {
    check: severity === 'must' ? 'contrast-low' : 'spacing',
    rule: severity === 'must' ? 'color.text-contrast' : 'spacing.scale',
    severity,
    markings,
    measured: {},
    expected: {},
    basis: 'declared',
    ...texts,
    ...extra,
  } as DesignFinding;
}

function skip(
  reason: DesignSkip['reason'],
  code: Parameters<typeof skipTexts>[0],
  params: Record<string, string | number>,
  extra: Partial<DesignSkip> = {},
): DesignSkip {
  return {
    check: 'spacing',
    rule: 'spacing.scale',
    reason,
    ...skipTexts(code, params),
    ...extra,
  };
}

function answer(findings: readonly DesignFinding[], skipped: readonly DesignSkip[] = []) {
  audits.answer = { findings, skipped, library: { spec: null } } satisfies DesignAudit;
}

function setup(project: Project = sampleProject()) {
  const harness = createHarness(project);
  renderLive(harness, (p) => {
    const image = p.containers[0];
    return image ? <ContainerDesignSection image={image} /> : null;
  });
  return { harness, user: userEvent.setup() };
}

const toggle = () => screen.getByRole('button', { name: /Design/ });

describe('ContainerDesignSection', () => {
  it('starts collapsed and runs no audit until it is opened', async () => {
    answer([finding('should', ['M1'])]);
    const { user } = setup();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(audits.calls).toBe(0);
    await user.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(audits.calls).toBe(1);
  });

  it('lists every finding, the must ones first, with the rule and basis', async () => {
    answer([finding('should', ['M1']), finding('must', ['M2'])]);
    const { user } = setup();
    await user.click(toggle());
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText('must')).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText('should')).toBeTruthy();
    expect(
      within(rows[1] as HTMLElement).getByText(
        `spacing.scale: ${t('design.rule.spacing.scale' as TranslationKey)} · ${t('review.design.basis', { basis: t('catalog.design.source.declared') })}`,
      ),
    ).toBeTruthy();
  });

  it('a click on a finding selects all its markings', async () => {
    answer([finding('should', ['M1', 'M2'])]);
    const { harness, user } = setup();
    await user.click(toggle());
    await user.click(screen.getByRole('button', { name: /Select M1, M2/ }));
    expect(selectedItems(harness.ui).map((i) => i.id)).toEqual(['M1', 'M2']);
  });

  it('shows one line when there is no finding and the audit is clean', async () => {
    answer([]);
    const { user } = setup();
    await user.click(toggle());
    expect(screen.getByText(t('container.design.none'))).toBeTruthy();
  });

  it('names the library values an unknown-input skip can declare', async () => {
    answer(
      [],
      [
        skip(
          'unknown-input',
          'design.skip.unknown-input.roles',
          { input: 'design.typeRoles', tool: 'validate_library', draft: 'draft' },
          { inputs: ['typeRoles'] },
        ),
      ],
    );
    const { user } = setup();
    await user.click(toggle());
    expect(screen.getByText(/design\.typeRoles/)).toBeTruthy();
  });

  it('shows the library reason of an off skip', async () => {
    answer(
      [],
      [
        skip(
          'off',
          'design.skip.off',
          { spec: 'notes', rule: 'spacing.scale', reason: 'Empty states center.' },
          { spec: 'notes', libraryReason: 'Empty states center.' },
        ),
      ],
    );
    const { user } = setup();
    await user.click(toggle());
    expect(screen.getByText(/Empty states center\./)).toBeTruthy();
  });

  it('a no-instances skip is a single line', async () => {
    answer(
      [],
      [
        skip('no-instances', 'design.skip.no-instances', {}),
        skip('no-instances', 'design.skip.no-instances', {}, { check: 'alignment' }),
      ],
    );
    const { user } = setup();
    await user.click(toggle());
    expect(screen.getAllByText(/no component instance/)).toHaveLength(1);
  });

  it('is in Portuguese when the interface is', async () => {
    locale.value = 'pt-BR';
    answer([finding('must', ['M1'])]);
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Design/ }));
    expect(screen.getByText(t('catalog.design.severity.must'))).toBeTruthy();
  });

  it('writes nothing to the project', async () => {
    answer([finding('should', ['M1'])]);
    const { harness, user } = setup();
    const before = harness.project();
    await user.click(toggle());
    await user.click(screen.getByRole('button', { name: /Select/ }));
    expect(harness.project()).toBe(before);
  });

  it('shows the library findings under a collapsed "From the library" line', async () => {
    const entry = {
      spec: 'ui',
      type: 'button',
      name: 'Button',
      instances: 3,
      findings: [finding('must', [])],
      sizes: [],
    };
    audits.answer = {
      findings: [],
      skipped: [],
      library: { spec: 'ui', entries: [entry] },
    } satisfies DesignAudit;
    const { user } = setup();
    await user.click(toggle());
    const line = screen.getByRole('button', {
      name: t('design.library.title', { count: 1 }),
    });
    expect(line.getAttribute('aria-expanded')).toBe('false');
    expect(
      screen.queryByText(t('design.library.type', { name: 'Button', count: 3 })),
    ).toBeNull();
    await user.click(line);
    expect(line.getAttribute('aria-expanded')).toBe('true');
    expect(
      screen.getByText(t('design.library.type', { name: 'Button', count: 3 })),
    ).toBeTruthy();
    expect(screen.getByText('must')).toBeTruthy();
  });
});
