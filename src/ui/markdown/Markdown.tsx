import { Fragment, type ComponentChild, type VNode } from 'preact';
import { useId, useMemo, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import {
  extractMentions,
  inlinesToText,
  isLibraryLink,
  parseCatalogMarkdown,
  parseMarkdown,
  type CalloutKind,
  type CatalogBlock,
  type CatalogCallout,
  type CatalogFrontMatter,
  type CatalogLinkCard,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownListItem,
} from '../../model';
import { Icon, type IconName } from '../icons';
import { MentionChip } from '../MentionChip';
import { usePeople, type PeopleView } from '../people/usePeople';

export interface MarkdownProps {
  readonly text: string;
  /** Called on clicking a `mapping://…` link; without it, the link becomes plain text. */
  readonly onLink?: (href: string) => void;
  /**
   * Draws the citation `[label](mapping://project/letter/code…)` (not the library links),
   * before `onLink`: the live chip of the threads. `null` lets the usual link apply.
   */
  readonly renderMapping?: (href: string, label: string) => ComponentChild | null;
  /** A simple line break becomes `<br/>` (thread messages); default: becomes a space. */
  readonly lineBreaks?: boolean;
  /**
   * A mention `@[email]` in the text (not in code) is drawn as the person's chip with the current name (stage #4149,
   * MN5; the thread messages). Without it, the text stays as written.
   */
  readonly mentions?: boolean;
  /**
   * A Catalog document (the type's document, the free section, a library document): reads with
   * `parseCatalogMarkdown` and draws the front matter row, callouts, do and don't pairs, key numbers,
   * the read-only checklist and link cards. Without it, nothing changes. `lineBreaks` has no effect with it.
   */
  readonly catalog?: boolean;
}

interface Ctx {
  readonly prefix: string;
  readonly root: { readonly current: HTMLElement | null };
  readonly ids: ReadonlySet<string>;
  readonly onLink?: (href: string) => void;
  readonly renderMapping?: (href: string, label: string) => ComponentChild | null;
  /** The project's people when mentions are drawn as chips; `undefined` leaves the text as written. */
  readonly people?: PeopleView;
}

/** A text node with its mentions as chips: `Hi @[ana@example.com]` reads "Hi (Ana)". */
function renderText(text: string, people: PeopleView | undefined): ComponentChild {
  if (people === undefined) return text;
  const found = extractMentions(text);
  if (found.length === 0) return text;
  const parts: ComponentChild[] = [];
  let at = 0;
  for (const mention of found) {
    if (mention.start > at) parts.push(text.slice(at, mention.start));
    parts.push(<MentionChip key={mention.start} person={people.faceOf(mention.email)} />);
    at = mention.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

function collectIds(blocks: readonly CatalogBlock[]): Set<string> {
  const ids = new Set<string>();
  for (const b of blocks) if (b.type === 'heading') ids.add(b.id);
  return ids;
}

function goToAnchor(root: HTMLElement | null, prefix: string, id: string): void {
  const wanted = prefix + id;
  const el = [...(root?.querySelectorAll<HTMLElement>('[id]') ?? [])].find(
    (e) => e.id === wanted,
  );
  if (!el) return;
  el.focus({ preventScroll: true });
  if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' });
}

function renderLink(
  n: Extract<MarkdownInline, { type: 'link' }>,
  i: number,
  ctx: Ctx,
): ComponentChild {
  const children = renderInlines(n.children, ctx);
  if (n.kind === 'external') {
    return (
      <a key={i} href={n.href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  if (n.kind === 'mapping') {
    const { onLink, renderMapping } = ctx;
    const custom =
      renderMapping && !isLibraryLink(n.href)
        ? renderMapping(n.href, inlinesToText(n.children))
        : null;
    if (custom !== null) return <Fragment key={i}>{custom}</Fragment>;
    if (!onLink) return children;
    return (
      <a
        key={i}
        href="#"
        onClick={(e) => {
          e.preventDefault();
          onLink(n.href);
        }}
      >
        {children}
      </a>
    );
  }
  const id = n.href.slice(1);
  if (!ctx.ids.has(id)) return children;
  return (
    <a
      key={i}
      href={`#${ctx.prefix}${id}`}
      onClick={(e) => {
        e.preventDefault();
        goToAnchor(ctx.root.current, ctx.prefix, id);
      }}
    >
      {children}
    </a>
  );
}

function renderInlines(nodes: readonly MarkdownInline[], ctx: Ctx): ComponentChild[] {
  return nodes.map((n, i): ComponentChild => {
    switch (n.type) {
      case 'text':
        return renderText(n.text, ctx.people);
      case 'code':
        return <code key={i}>{n.text}</code>;
      case 'strong':
        return <strong key={i}>{renderInlines(n.children, ctx)}</strong>;
      case 'em':
        return <em key={i}>{renderInlines(n.children, ctx)}</em>;
      case 'break':
        return <br key={i} />;
      case 'link':
        return renderLink(n, i, ctx);
    }
  });
}

function renderItem(item: MarkdownListItem, key: number, ctx: Ctx): VNode {
  if (item.checked !== undefined) return renderTask(item, item.checked, key, ctx);
  return (
    <li key={key}>
      {renderInlines(item.inlines, ctx)}
      {item.children.map((c, i) => renderBlock(c, i, ctx))}
    </li>
  );
}

// ------------------------------------------------------------------ Catalog blocks (stage #4355)

/** A read-only checklist item: a box (the control border) with the check when done; nothing toggles. */
function renderTask(
  item: MarkdownListItem,
  checked: boolean,
  key: number,
  ctx: Ctx,
): VNode {
  return (
    <li key={key} class="markdown-task">
      <span class="markdown-check" data-checked={checked ? 'true' : 'false'}>
        {checked && <Icon name="check" />}
        <span class="visually-hidden">
          {t(checked ? 'catalog.markdown.done' : 'catalog.markdown.todo')}
        </span>
      </span>
      <div class="markdown-task-body">
        {renderInlines(item.inlines, ctx)}
        {item.children.map((c, i) => renderBlock(c, i, ctx))}
      </div>
    </li>
  );
}

type StatusTone = 'success' | 'warning' | 'danger' | 'neutral';

const STATUS_TONES: Readonly<Record<string, StatusTone>> = {
  stable: 'success',
  beta: 'warning',
  experimental: 'warning',
  deprecated: 'danger',
};

/** The badge tone of a front matter status, compared after folding case; anything else is neutral. */
function statusTone(status: string): StatusTone {
  const key = status.toLowerCase();
  return Object.hasOwn(STATUS_TONES, key) ? STATUS_TONES[key]! : 'neutral';
}

function renderFront(front: CatalogFrontMatter): VNode {
  return (
    <div class="markdown-front">
      {front.status !== null && (
        <span class="markdown-status" data-tone={statusTone(front.status)}>
          {front.status}
        </span>
      )}
      {front.tags.map((tag) => (
        <span key={tag} class="markdown-tag">
          {tag}
        </span>
      ))}
      {front.updated !== null && (
        <span class="markdown-updated">
          {t('catalog.markdown.updated', { date: front.updated })}
        </span>
      )}
    </div>
  );
}

const CALLOUT_ICONS: Readonly<Record<CalloutKind, IconName>> = {
  note: 'info',
  tip: 'help',
  important: 'note',
  warning: 'warning',
  caution: 'error',
  do: 'check',
  dont: 'close',
};

function renderCallout(b: CatalogCallout, key: number, ctx: Ctx): VNode {
  const icon = CALLOUT_ICONS[b.kind];
  return (
    <div key={key} class="markdown-callout" role="note" data-kind={b.kind}>
      <p class="markdown-callout-title">
        <span class="markdown-callout-icon" data-icon={icon}>
          <Icon name={icon} />
        </span>
        <strong>{t(`catalog.markdown.callout.${b.kind}`)}</strong>
      </p>
      {b.children.map((c, i) => renderBlock(c, i, ctx))}
    </div>
  );
}

function renderLinkCard(card: CatalogLinkCard, key: number, ctx: Ctx): VNode {
  const body = (
    <>
      <span class="markdown-card-label">{card.label}</span>
      <span class="markdown-card-sub">
        {card.kind === 'external' ? card.host : t('catalog.markdown.component')}
      </span>
    </>
  );
  if (card.kind === 'external') {
    return (
      <li key={key}>
        <a
          class="markdown-card"
          href={card.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {body}
        </a>
      </li>
    );
  }
  const { onLink } = ctx;
  if (!onLink) {
    return (
      <li key={key}>
        <span class="markdown-card">{body}</span>
      </li>
    );
  }
  return (
    <li key={key}>
      <a
        class="markdown-card"
        href="#"
        onClick={(e) => {
          e.preventDefault();
          onLink(card.href);
        }}
      >
        {body}
      </a>
    </li>
  );
}

/** The blocks only `parseCatalogMarkdown` produces. */
function renderCatalogBlock(
  b: Exclude<CatalogBlock, MarkdownBlock>,
  key: number,
  ctx: Ctx,
): VNode {
  switch (b.type) {
    case 'callout':
      return renderCallout(b, key, ctx);
    case 'calloutPair':
      return (
        <div key={key} class="markdown-pair">
          {b.items.map((item, i) => renderCallout(item, i, ctx))}
        </div>
      );
    case 'facts':
      return (
        <ul key={key} class="markdown-facts" role="list">
          {b.items.map((fact, i) => (
            <li key={i} class="markdown-fact">
              <strong class="markdown-fact-value">
                {renderInlines(fact.value, ctx)}
              </strong>
              <span class="markdown-fact-label">{renderInlines(fact.label, ctx)}</span>
              {fact.hint !== undefined && (
                <span class="markdown-fact-hint">{renderInlines(fact.hint, ctx)}</span>
              )}
            </li>
          ))}
        </ul>
      );
    case 'linkCards':
      return (
        <ul key={key} class="markdown-cards" role="list">
          {b.items.map((card, i) => renderLinkCard(card, i, ctx))}
        </ul>
      );
  }
}

function renderBlock(b: CatalogBlock, key: number, ctx: Ctx): VNode {
  switch (b.type) {
    case 'heading': {
      const Tag = `h${b.level}` as 'h1';
      return (
        <Tag key={key} id={ctx.prefix + b.id} tabIndex={-1}>
          {renderInlines(b.inlines, ctx)}
        </Tag>
      );
    }
    case 'paragraph':
      return <p key={key}>{renderInlines(b.inlines, ctx)}</p>;
    case 'code':
      return (
        <pre key={key}>
          <code data-lang={b.lang === '' ? undefined : b.lang}>{b.text}</code>
        </pre>
      );
    case 'quote':
      return (
        <blockquote key={key}>
          {b.children.map((c, i) => renderBlock(c, i, ctx))}
        </blockquote>
      );
    case 'list': {
      const items = b.items.map((it, i) => renderItem(it, i, ctx));
      return b.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
    }
    case 'table':
      return (
        <div key={key} class="markdown-table">
          <table>
            <thead>
              <tr>
                {b.header.map((h, c) => (
                  <th key={c} style={{ textAlign: b.align[c] ?? undefined }}>
                    {renderInlines(h, ctx)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} style={{ textAlign: b.align[c] ?? undefined }}>
                      {renderInlines(cell, ctx)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return renderCatalogBlock(b, key, ctx);
  }
}

/** Markdown document (subset): never raw HTML or images; links only `mapping://`, anchors and absolute `http(s)://` (new tab). */
export function Markdown({
  text,
  onLink,
  renderMapping,
  lineBreaks,
  mentions,
  catalog,
}: MarkdownProps): VNode {
  const uid = useId();
  const people = usePeople();
  const { front, blocks } = useMemo(
    () =>
      catalog === true
        ? parseCatalogMarkdown(text)
        : {
            front: null,
            blocks: parseMarkdown(
              text,
              lineBreaks === true ? { lineBreaks: true } : undefined,
            ),
          },
    [text, lineBreaks, catalog],
  );
  const ids = useMemo(() => collectIds(blocks), [blocks]);
  const root = useRef<HTMLDivElement>(null);
  const ctx: Ctx = {
    prefix: `md-${uid}-`,
    root,
    ids,
    onLink,
    renderMapping,
    ...(mentions === true ? { people } : {}),
  };
  return (
    <div class="markdown" ref={root}>
      {front !== null && renderFront(front)}
      {blocks.map((b, i) => renderBlock(b, i, ctx))}
    </div>
  );
}
