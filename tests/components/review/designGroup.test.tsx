import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PROPOSAL_MERGE_FORMAT_VERSION,
  type DesignAudit,
  type DesignFinding,
  type Project,
  type Proposal,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ReviewDetails } from '../../../src/ui/review/ReviewDetails';
import { firstImport, openReviewHarness, renderInEditor } from './reviewHarness';

// pt-BR kept: the test checks the pt-BR text of the Design group and the firstImport fixture name (Formulário)
// The review's Design group (stage #3637, phase A4, decisions 7 to 9 and 11). The audit is mocked with a deterministic
// one (the marking "Formulário" has a `must` and a `should` finding, in the audit's order), so these tests are about
// what the group does with the findings: when it asks for them, what it shows and what a click does.

const audits = vi.hoisted(() => ({ calls: 0 }));

vi.mock('../../../src/model', async (importOriginal) => {
  const model = await importOriginal<typeof import('../../../src/model')>();
  const finding = (
    markingId: string,
    rule: string,
    severity: 'must' | 'should',
    text: string,
    hint: string,
  ) =>
    ({
      check: rule,
      rule,
      severity,
      markings: [markingId],
      measured: {},
      expected: {},
      basis: 'default',
      message: text,
      messageText: model.rawMessage(text),
      hint,
      hintText: model.rawMessage(hint),
    }) as unknown as DesignFinding;
  return {
    ...model,
    auditContainer: (project: Project, containerId: string): DesignAudit => {
      audits.calls += 1;
      const bad = project.markings.filter(
        (m) => m.containerId === containerId && m.name === 'Formulário',
      );
      return {
        findings: bad.flatMap((m) => [
          finding(m.id, 'color.contrast-text', 'must', 'Contrast 2.1', 'Darken the text'),
          finding(m.id, 'spacing.scale', 'should', 'Gap 5 off the scale', 'Use 4 or 8'),
        ]),
        skipped: [],
        library: { spec: null },
      } as unknown as DesignAudit;
    },
  };
});

beforeEach(() => {
  locale.value = 'en-US';
  audits.calls = 0;
});

afterEach(cleanup);

async function open(proposal: Proposal, base: Project) {
  const h = await openReviewHarness({ project: base, proposals: [proposal] });
  expect(h.review.open('P1').ok).toBe(true);
  act(() => h.review.select({ level: 'proposal', id: null }));
  renderInEditor(h, <ReviewDetails />, { form: false });
  return h;
}

const toggle = () => screen.getByRole('button', { name: /^Design/ });

describe('the review Design group', () => {
  it('is collapsed by default and runs no audit until it is opened', async () => {
    const { base, proposal } = firstImport();
    await open(proposal, base);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(audits.calls).toBe(0);
    fireEvent.click(toggle());
    expect(audits.calls).toBeGreaterThan(0);
  });

  it('lists the new findings per container, must first, with the counts line', async () => {
    const { base, proposal } = firstImport();
    await open(proposal, base);
    fireEvent.click(toggle());
    const list = screen.getByRole('list', { name: /^Container:/ });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('must');
    expect(rows[0]?.textContent).toContain('Contrast 2.1');
    expect(rows[0]?.textContent).toContain('Darken the text');
    expect(rows[0]?.textContent).toContain('color.contrast-text');
    expect(rows[1]?.textContent).toContain('should');
    expect(rows[1]?.textContent).toContain('Gap 5 off the scale');
    expect(screen.getByText('0 already there · 0 checks skipped')).toBeTruthy();
  });

  it('marks a finding whose rule id is cited in the description as a whole word', async () => {
    const { base, proposal } = firstImport();
    await open({ ...proposal, description: 'Kept spacing.scale as is.' }, base);
    fireEvent.click(toggle());
    const rows = screen.getAllByRole('listitem');
    const cited = rows.filter((r) => r.textContent?.includes('Cited in the description'));
    expect(cited).toHaveLength(1);
    expect(cited[0]?.textContent).toContain('spacing.scale');
  });

  it('a click on a finding selects its first marking as the review target', async () => {
    const { base, proposal } = firstImport();
    const h = await open(proposal, base);
    fireEvent.click(toggle());
    fireEvent.click(screen.getAllByRole('button', { name: /Select Formulário/ })[0]!);
    expect(h.review.selected.value).toEqual({ level: 'item', id: 'M1' });
  });

  it('says so when the proposal introduces no finding', async () => {
    const { base, proposal } = firstImport();
    await open(
      {
        ...proposal,
        changes: proposal.changes.filter((c) => c.entity !== 'marking'),
      },
      base,
    );
    fireEvent.click(toggle());
    expect(screen.getByText('The proposal introduces no design finding')).toBeTruthy();
  });

  it('a merge proposal and a read-only review show it too', async () => {
    const { base, proposal } = firstImport();
    const merge: Proposal = {
      ...proposal,
      formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
      origin: 'git merge',
      merge: { kept: [] },
    };
    const h = await open(merge, base);
    (h.context.store.readOnly as { value: boolean }).value = true;
    fireEvent.click(toggle());
    expect(
      within(screen.getByRole('list', { name: /^Container:/ })).getAllByRole('listitem'),
    ).toHaveLength(2);
  });

  it('shows the rule sentence and the section title in pt-BR', async () => {
    locale.value = 'pt-BR';
    const { base, proposal } = firstImport();
    await open(proposal, base);
    fireEvent.click(screen.getByRole('button', { name: /^Design/ }));
    expect(screen.getByText(/0 já existiam · 0 verificações puladas/)).toBeTruthy();
    expect(screen.getAllByText(/Base: padrão/).length).toBe(2);
    expect(screen.getByText(/^spacing\.scale: /).textContent).not.toContain(
      'Spacing between',
    );
  });
});
