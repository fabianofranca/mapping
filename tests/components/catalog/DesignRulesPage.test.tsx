import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { designPtBR } from '../../../src/i18n/design';
import { buildCatalog } from '../../../src/model';
import { catalogDesign } from '../../../src/model/catalogDesign';
import { designRule } from '../../../src/model/design/rules';
import { DESIGN_TOPICS } from '../../../src/model/design/topics';
import { locale } from '../../../src/store/settings';
import { DesignRulesPage } from '../../../src/ui/catalog/DesignRulesPage';

// The Catalog's "Design rules" page (stage #3637, B2, decision 12): the library's four values with their
// `source` word, its own rules and the generic rules by topic with the library's changes and reasons.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function spec(extra: Json = {}): Json {
  return {
    format: 'mapping-spec',
    formatVersion: 29,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#336699',
        annotationTypes: [{ id: 'button', name: 'Button', fields: [] }],
      },
    ],
    ...extra,
  };
}

const catalogOf = (json: Json) =>
  buildCatalog([{ path: 'ui.json', text: JSON.stringify(json) }], { proofs: false });

const DESIGN = {
  spacing: { scale: [4, 8, 16], screenMargin: 24 },
  typography: { roles: { $tokens: 'type' } },
  actions: { primary: [{ type: 'button' }] },
  rules: [
    { id: 'lib.cards-gap', topic: 'spacing', text: 'Cards are 8 apart.', why: 'Rhythm.' },
    {
      overrides: 'alignment.center-short-only',
      off: true,
      reason: 'Empty states center.',
    },
    {
      overrides: 'typography.max-sizes',
      params: { max: 5 },
      reason: 'The overview adds a display size.',
    },
    {
      overrides: 'spacing.vertical-rhythm',
      check: false,
      reason: 'Not measurable here.',
    },
  ],
};
const TOKENS = {
  values: { 'type-body': { $value: { size: 14, weight: 400 }, $group: 'type' } },
};

const declared = catalogOf(spec({ design: DESIGN, tokens: TOKENS }));
const plain = catalogOf(spec());

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function page(catalog = declared) {
  return render(<DesignRulesPage catalog={catalog} />);
}

describe('DesignRulesPage', () => {
  it('shows the four values, each with its source word', () => {
    page();
    const values = screen.getByRole('region', { name: t('catalog.design.values') });
    for (const name of [
      'catalog.design.spacing',
      'catalog.design.screenMargin',
      'catalog.design.typography',
      'catalog.design.actions',
    ] as const) {
      const row = within(values).getByText(t(name)).closest('li')!;
      expect(row.textContent).toContain(t('catalog.design.source.declared'));
    }
    expect(values.textContent).toContain('4');
    expect(values.textContent).toContain('16');
    expect(values.textContent).toContain('24');
    expect(values.textContent).toContain('type-body');
    expect(values.textContent).toContain('button');
  });

  it('shows an unknown value as a line that says how to declare it', () => {
    const resolved = catalogDesign(plain)!;
    const unknown = [
      resolved.values.spacing.scale.source,
      resolved.values.spacing.screenMargin.source,
      resolved.values.typography.source,
      resolved.values.actions.source,
    ];
    page(plain);
    const values = screen.getByRole('region', { name: t('catalog.design.values') });
    if (unknown.includes('unknown')) {
      expect(within(values).getAllByText(t('catalog.design.unknown')).length).toBe(
        unknown.filter((s) => s === 'unknown').length,
      );
    }
    for (const source of new Set(unknown)) {
      expect(values.textContent).toContain(t(`catalog.design.source.${source}`));
    }
  });

  it('lists the library own rules with id, topic, severity, sentence and why', () => {
    page();
    const own = screen.getByRole('region', { name: t('catalog.design.own') });
    expect(own.textContent).toContain('lib.cards-gap');
    expect(own.textContent).toContain(t('design.topic.spacing'));
    expect(own.textContent).toContain('Cards are 8 apart.');
    expect(own.textContent).toContain(t('catalog.design.why', { why: 'Rhythm.' }));
    expect(own.textContent).toContain(t('catalog.design.severity.should'));
  });

  it('says there are no own rules when the library declares none', () => {
    page(plain);
    const own = screen.getByRole('region', { name: t('catalog.design.own') });
    expect(own.textContent).toContain(t('catalog.design.own.none'));
  });

  it('lists the generic rules by topic, in index order', () => {
    page();
    const generic = screen.getByRole('region', { name: t('catalog.design.generic') });
    const headings = within(generic)
      .getAllByRole('heading', { level: 4 })
      .map((h) => h.textContent);
    expect(headings).toEqual(DESIGN_TOPICS.map((topic) => t(`design.topic.${topic.id}`)));
    const row = generic.querySelector('[data-rule-id="color.text-contrast"]')!;
    expect(row.textContent).toContain('color.text-contrast');
    expect(row.textContent).toContain(designRule('color.text-contrast')!.text);
    expect(row.textContent).toContain(t('catalog.design.severity.must'));
  });

  it('shows a changed rule with its numbers and reason, an off rule and a not-audited rule', () => {
    page();
    const rule = (id: string) =>
      document.querySelector<HTMLElement>(`[data-rule-id="${id}"]`)!;
    expect(rule('typography.max-sizes').textContent).toContain(
      t('catalog.design.change.changed', {
        changes: t('catalog.design.change.param', { name: 'max', default: 4, value: 5 }),
        reason: 'The overview adds a display size.',
      }),
    );
    expect(rule('alignment.center-short-only').textContent).toContain(
      t('catalog.design.change.off', { reason: 'Empty states center.' }),
    );
    expect(rule('spacing.vertical-rhythm').textContent).toContain(
      t('catalog.design.change.notAudited', { reason: 'Not measurable here.' }),
    );
    expect(rule('spacing.scale').textContent).not.toContain(
      t('catalog.design.change.off', { reason: '' }),
    );
  });

  it('closes with the line about get_design_guidance', () => {
    page();
    expect(screen.getByText(t('catalog.design.closing'))).toBeTruthy();
    expect(t('catalog.design.closing')).toContain('get_design_guidance');
  });

  it('does not carry the guide long text', () => {
    page();
    expect(document.body.textContent).not.toContain('How to check.');
  });

  it('speaks pt-BR: rule sentences, topics and the labels follow the language', () => {
    locale.value = 'pt-BR';
    page();
    const rule = document.querySelector<HTMLElement>('[data-rule-id="spacing.scale"]')!;
    expect(rule.textContent).toContain(designPtBR['design.rule.spacing.scale']);
    expect(
      screen.getByRole('heading', { name: designPtBR['design.topic.spacing'] }),
    ).toBeTruthy();
    expect(screen.getByRole('region', { name: t('catalog.design.values') })).toBeTruthy();
    expect(t('catalog.design.source.declared')).not.toBe('declared');
  });

  it('computes catalogDesign once per catalog', () => {
    const { rerender } = page();
    rerender(<DesignRulesPage catalog={declared} />);
    expect(screen.getAllByRole('region').length).toBe(3);
  });
});

describe('DesignRulesPage documents per topic (stage #3637, B3, decision 13)', () => {
  const doc = (id: string, name: string, topics: string[]) => ({
    id,
    name,
    docText: 'Text.',
    docExternal: null,
    topics,
  });
  const withDocs = {
    ...declared,
    documents: [
      doc('rhythm', 'Rhythm guide', ['spacing', 'typography']),
      doc('scale', 'Scale notes', ['spacing']),
      doc('plain', 'Plain', []),
    ],
  };
  const group = (topic: string) =>
    screen.getByRole('list', {
      name: t('catalog.design.topicDocuments', {
        topic: t(`design.topic.${topic}` as never),
      }),
    });

  it('lists under a topic the documents that speak about it', () => {
    render(<DesignRulesPage catalog={withDocs} />);
    expect(
      within(group('spacing'))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Rhythm guide', 'Scale notes']);
    expect(
      within(group('typography'))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Rhythm guide']);
  });

  it('shows no list for a topic no document speaks about, and none for a document without topics', () => {
    render(<DesignRulesPage catalog={withDocs} />);
    expect(
      screen.queryByRole('list', {
        name: t('catalog.design.topicDocuments', { topic: t('design.topic.forms') }),
      }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Plain' })).toBeNull();
  });

  it('a click opens the document page', async () => {
    const onOpenDocument = vi.fn();
    render(<DesignRulesPage catalog={withDocs} onOpenDocument={onOpenDocument} />);
    await userEvent
      .setup()
      .click(within(group('spacing')).getByRole('button', { name: 'Scale notes' }));
    expect(onOpenDocument).toHaveBeenCalledWith('scale');
  });
});
