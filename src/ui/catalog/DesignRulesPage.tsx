import { useMemo } from 'preact/hooks';
import { t } from '../../i18n';
import type { TranslationKey } from '../../i18n';
import { Button } from '../controls/Button';
import type { Catalog } from '../../model';
import {
  type CatalogDesign,
  type CatalogGenericRule,
  catalogDesign,
} from '../../model/catalogDesign';
import type { LibraryOwnRule } from '../../model/design/merge';
import type { DesignSeverity } from '../../model/design/rules';
import type {
  DesignSource,
  PrimaryAction,
  ResolvedScreenMargin,
  ScaleStep,
} from '../../model/design/resolveTypes';

// The Catalog's "Design rules" page (stage #3637, B2, decision 12): the library's four values with their
// `source` word, its own rules and the generic rules by topic with the library's changes and reasons.
// Read-only. The guide's long text is not here: the agent reads it through `get_design_guidance`.

export interface DesignRulesPageProps {
  readonly catalog: Catalog;
  /** Opens a library document's page (decision 13): the click on a document under a topic. */
  readonly onOpenDocument?: (id: string) => void;
}

const ruleText = (id: string) => t(`design.rule.${id}` as TranslationKey);
const topicName = (id: string) => t(`design.topic.${id}` as TranslationKey);
const sourceWord = (source: DesignSource) =>
  t(`catalog.design.source.${source}` as TranslationKey);
const severityWord = (severity: DesignSeverity) =>
  t(`catalog.design.severity.${severity}` as TranslationKey);

const stepText = (step: ScaleStep) =>
  step.token === undefined ? String(step.value) : `${step.value} (${step.token})`;

function marginText(margin: ResolvedScreenMargin): string {
  if (margin.value !== undefined) return stepText(margin.value);
  if (margin.values !== undefined) {
    const parts = Object.entries(margin.values).map(
      ([name, step]) => `${name}: ${stepText(step)}`,
    );
    const by =
      margin.by === undefined
        ? ''
        : `${t('catalog.design.screenMargin.by', { set: margin.by })}: `;
    return by + parts.join(', ');
  }
  return t('catalog.design.defaultByWidth');
}

function actionText(action: PrimaryAction): string {
  const where = Object.entries(action.where ?? {}).map(
    ([field, options]) => `${field} = ${options.join(', ')}`,
  );
  return where.length === 0 ? action.type : `${action.type} (${where.join('; ')})`;
}

interface ValueRowProps {
  readonly label: string;
  readonly source: DesignSource;
  readonly text: string | null;
}

/** One value: its name, what it is (or the line for an unknown one) and its `source` word. */
function ValueRow({ label, source, text }: ValueRowProps) {
  return (
    <li class="catalog-design-value">
      <span class="catalog-design-label">{label}</span>{' '}
      <span>
        {source === 'unknown' || text === null ? t('catalog.design.unknown') : text}
      </span>{' '}
      <span class="muted catalog-design-source">{sourceWord(source)}</span>
    </li>
  );
}

function Values({ values }: { readonly values: CatalogDesign['values'] }) {
  const { spacing, typography, actions } = values;
  const scale = spacing.scale.steps.map(stepText).join(', ');
  const roles = typography.roles.map((r) => `${r.name}: ${r.size}`).join(', ');
  const primary = actions.primary.map(actionText).join(', ');
  return (
    <section class="catalog-section" aria-label={t('catalog.design.values')}>
      <h3>{t('catalog.design.values')}</h3>
      <ul class="catalog-design-values">
        <ValueRow
          label={t('catalog.design.spacing')}
          source={spacing.scale.source}
          text={scale === '' ? null : scale}
        />
        <ValueRow
          label={t('catalog.design.screenMargin')}
          source={spacing.screenMargin.source}
          text={marginText(spacing.screenMargin)}
        />
        <ValueRow
          label={t('catalog.design.typography')}
          source={typography.source}
          text={roles === '' ? null : roles}
        />
        <ValueRow
          label={t('catalog.design.actions')}
          source={actions.source}
          text={primary === '' ? t('catalog.design.actions.none') : primary}
        />
      </ul>
    </section>
  );
}

function OwnRules({ own }: { readonly own: readonly LibraryOwnRule[] }) {
  return (
    <section class="catalog-section" aria-label={t('catalog.design.own')}>
      <h3>{t('catalog.design.own')}</h3>
      {own.length === 0 ? (
        <p class="muted">{t('catalog.design.own.none')}</p>
      ) : (
        <ul class="catalog-design-rules">
          {own.map((rule) => (
            <li key={rule.id} class="catalog-design-rule" data-rule-id={rule.id}>
              <code>{rule.id}</code>{' '}
              <span class="muted">
                {topicName(rule.topic)} · {severityWord(rule.severity)}
              </span>
              <p>{rule.text}</p>
              {rule.why !== undefined && (
                <p class="muted">{t('catalog.design.why', { why: rule.why })}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function changeText(item: CatalogGenericRule): string | null {
  const reason = item.change?.reason ?? '';
  switch (item.state) {
    case 'off':
      return t('catalog.design.change.off', { reason });
    case 'not-audited':
      return t('catalog.design.change.notAudited', { reason });
    case 'changed':
      return t('catalog.design.change.changed', {
        changes: item.params
          .map((p) => t('catalog.design.change.param', { ...p }))
          .join(', '),
        reason,
      });
    default:
      return null;
  }
}

function GenericRule({ item }: { readonly item: CatalogGenericRule }) {
  const change = changeText(item);
  return (
    <li class="catalog-design-rule" data-rule-id={item.rule.id} data-state={item.state}>
      <code>{item.rule.id}</code>{' '}
      <span class="muted">{severityWord(item.rule.severity)}</span>
      <p>{ruleText(item.rule.id)}</p>
      {change !== null && <p class="catalog-design-change">{change}</p>}
    </li>
  );
}

function TopicDocuments({
  topic,
  onOpen,
}: {
  readonly topic: CatalogDesign['topics'][number];
  readonly onOpen: ((id: string) => void) | undefined;
}) {
  if (topic.documents.length === 0) return null;
  return (
    <ul
      class="catalog-design-documents"
      aria-label={t('catalog.design.topicDocuments', { topic: topicName(topic.id) })}
    >
      {topic.documents.map((document) => (
        <li key={document.id}>
          <Button size="sm" variant="ghost" onClick={() => onOpen?.(document.id)}>
            {document.name}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function GenericRules({
  topics,
  onOpenDocument,
}: {
  readonly topics: CatalogDesign['topics'];
  readonly onOpenDocument: ((id: string) => void) | undefined;
}) {
  return (
    <section class="catalog-section" aria-label={t('catalog.design.generic')}>
      <h3>{t('catalog.design.generic')}</h3>
      {topics.map((topic) => (
        <div key={topic.id}>
          <h4>{topicName(topic.id)}</h4>
          <TopicDocuments topic={topic} onOpen={onOpenDocument} />
          <ul class="catalog-design-rules">
            {topic.rules.map((item) => (
              <GenericRule key={item.rule.id} item={item} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

export function DesignRulesPage({ catalog, onOpenDocument }: DesignRulesPageProps) {
  // Computed when the page opens (and when the catalog changes): `buildCatalog` never does.
  const design = useMemo(() => catalogDesign(catalog), [catalog]);
  if (design === null) return null;
  return (
    <article class="catalog-page" aria-label={t('catalog.design.page')}>
      <header class="catalog-page-header">
        <h2 class="catalog-page-name">{t('catalog.design')}</h2>
      </header>
      <Values values={design.values} />
      <OwnRules own={design.own} />
      <GenericRules topics={design.topics} onOpenDocument={onOpenDocument} />
      <p class="muted">{t('catalog.design.closing')}</p>
    </article>
  );
}
