import { useEffect, useMemo, useRef } from 'preact/hooks';
import { t } from '../i18n';
import {
  projectIndex,
  roleLabelOf,
  type Annotation,
  type Arrow,
  type Layer,
  type ListedImage,
  type ListedMarking,
  type Marking,
  type Project,
  type Tag,
} from '../model';
import type { Selection } from '../store/ui';
import { AnnotationLines, AnnotationTitle, IssueBadge } from './AnnotationSummary';
import { Button, Choice } from './controls';
import { useEditor } from './EditorContext';
import { Icon } from './icons';
import { Popover } from './Popover';
import { arrowShort, arrowText, imageLabel, markingLabel } from './labels';
import { annotationDisplayName } from './typedText';
import { useRowsWindow } from './useRowsWindow';
import { rowCounts, rowSegments, WindowedBodies, type RowAttrs } from './WindowedBodies';
import { groupedRows, type DataRow, type FlatRow } from './windowedRows';

interface ListViewProps {
  readonly onSelect: (selection: NonNullable<Selection>) => void;
}

/** One table row: an annotation of a marking. */
type ListRow =
  | { readonly kind: 'own'; readonly layer: Layer; readonly annotation: Annotation }
  /** Marking without an annotation (only with "show without annotation"). */
  | { readonly kind: 'empty' };

/** Rows of the marking, in layer order. */
function rowsOf({ sections }: ListedMarking): readonly ListRow[] {
  const rows: ListRow[] = [
    ...sections.flatMap(({ layer, annotations }) =>
      annotations.map((annotation): ListRow => ({ kind: 'own', layer, annotation })),
    ),
  ];
  return rows.length > 0 ? rows : [{ kind: 'empty' }];
}

/** The layer tag (dot and name) of the List, Incomplete and Warnings tables. */
export function LayerCell({ layer }: { readonly layer: Layer }) {
  return (
    <span class="list-layer-tag" style={{ '--layer-color': layer.color }}>
      <span class="layer-dot" aria-hidden="true" />
      <span class="list-layer-name" title={layer.name}>
        {layer.name}
      </span>
    </span>
  );
}

/** Membership path of the marking, with the arrow (if any) at the end: "Origin › → Destination". */
export function markingPathLabel(
  project: Project,
  path: readonly Marking[],
  arrow?: Arrow,
): string {
  return [
    ...path.map((m) => markingLabel(project, m)),
    ...(arrow ? [arrowShort(project, arrow)] : []),
  ].join(t('marking.pathSeparator'));
}

interface MarkingCellProps {
  /** The visible text (path or name). */
  readonly label: string;
  /** The button's accessible name. */
  readonly name: string;
  readonly arrow?: boolean;
  readonly current?: boolean;
  readonly needsReview?: boolean;
}

/** The first column's button: the marking (or arrow) that the row describes. */
export function MarkingCell({
  label,
  name,
  arrow,
  current,
  needsReview,
}: MarkingCellProps) {
  return (
    <button
      type="button"
      class="list-marking"
      aria-current={current || undefined}
      aria-label={name}
    >
      {arrow && <Icon name="arrow" />}
      {needsReview && (
        <span class="tree-warning" title={t('marking.needsReview')}>
          ⚠{' '}
        </span>
      )}
      {label}
    </button>
  );
}

/** "↳ of Button" and, in the role link, "↳ of Button (Click)". */
function linkedText(project: Project, a: Annotation, owner: Annotation): string {
  const name = annotationDisplayName(project, owner);
  const role = roleLabelOf(project, a);
  return role === null
    ? t('annotation.linkedTo', { name })
    : t('annotation.linkedToRole', { name, role });
}

function AnnotationCell({
  project,
  row,
}: {
  readonly project: Project;
  readonly row: Exclude<ListRow, { kind: 'empty' }>;
}) {
  const { annotation: a } = row;
  const owner = a.parentAnnotationId
    ? projectIndex(project).annotations.get(a.parentAnnotationId)
    : undefined;
  // With no name or type, shows only the pending badge.
  const named = a.type !== null || a.name !== null;
  return (
    <>
      {named ? (
        <AnnotationTitle project={project} annotation={a} class="list-annotation-name" />
      ) : (
        <IssueBadge project={project} annotation={a} />
      )}
      {owner && <span class="muted list-linked">{linkedText(project, a, owner)}</span>}
    </>
  );
}

/**
 * The "Mentions me" and "I'm responsible" filters (stage #4149, MN7): only for a current person (a History view has
 * none). Without one the controls are gone, so a filter left on is turned off: it would hide every row with no way back.
 */
function MentionFilters() {
  const { ui, mentions } = useEditor();
  const hasPerson = mentions.email.value !== null;
  useEffect(() => {
    if (hasPerson) return;
    ui.listMentionsMe.value = false;
    ui.listResponsible.value = false;
  }, [hasPerson, ui]);
  if (!hasPerson) return null;
  return (
    <>
      <Choice
        checked={ui.listMentionsMe.value}
        label={t('list.mentionsMe')}
        onChange={(e) => (ui.listMentionsMe.value = e.currentTarget.checked)}
      />
      <Choice
        checked={ui.listResponsible.value}
        label={t('list.responsible')}
        onChange={(e) => (ui.listResponsible.value = e.currentTarget.checked)}
      />
    </>
  );
}

/** The project's tags grouped by set, in the order the sets first appear. */
function tagsBySet(tags: readonly Tag[]): readonly (readonly [string, readonly Tag[]])[] {
  const groups = new Map<string, Tag[]>();
  for (const tag of tags) groups.set(tag.set, [...(groups.get(tag.set) ?? []), tag]);
  return [...groups];
}

/**
 * The List's **Tags** menu (stage #5100, C3, decision 31): the project's tags as colored chips, grouped by set when
 * there are several, with multiple selection; with any chosen, the List shows only the annotations that hold any of
 * them. The choice is UI state, not saved; the button is hidden while the project has no tags.
 */
function TagsFilter({ project }: { readonly project: Project }) {
  const { ui } = useEditor();
  const { tags } = project;
  const chosen = ui.listTags.value;
  // A chosen tag that left the project (deleted, or another project) would hide every row with no way back.
  useEffect(() => {
    const present = new Set((tags ?? []).map((tag) => tag.id));
    if ([...ui.listTags.value].some((id) => !present.has(id)))
      ui.listTags.value = new Set([...ui.listTags.value].filter((id) => present.has(id)));
  }, [tags, ui]);
  if (tags === undefined || tags.length === 0) return null;
  const groups = tagsBySet(tags);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    ui.listTags.value = next;
  };
  return (
    <Popover
      role="menu"
      label={t('list.tagsMenu')}
      trigger={({ open, toggle: toggleMenu }) => (
        <Button size="sm" aria-haspopup="menu" aria-expanded={open} onClick={toggleMenu}>
          <Icon name="tag" />
          {t('list.tags')}
          {chosen.size > 0 && <span class="chip-count">{chosen.size}</span>}
        </Button>
      )}
    >
      <div class="tag-menu">
        {groups.map(([set, setTags]) => (
          <div key={set} class="tag-menu-group">
            {groups.length > 1 && <div class="tag-menu-set">{set}</div>}
            {setTags.map((tag) => (
              <Button
                key={tag.id}
                variant="ghost"
                size="sm"
                role="menuitemcheckbox"
                aria-checked={chosen.has(tag.id)}
                class="tag-option"
                style={{ '--tag-color': tag.color }}
                onClick={() => toggle(tag.id)}
              >
                <span class="tag-dot" aria-hidden="true" />
                {tag.name}
                {chosen.has(tag.id) && <Icon name="check" />}
              </Button>
            ))}
          </div>
        ))}
      </div>
    </Popover>
  );
}

/** What a data row of the List needs: the marking (or arrow) it describes and the row's own part of it. */
interface ListBodyRow {
  readonly listed: ListedMarking;
  /** The marking's id, or the arrow's in an arrow row. */
  readonly ownerId: string;
  readonly row: ListRow;
  /** 0 for the first row of the marking (it carries the marking's button). */
  readonly index: number;
}

type ListFlatRow = FlatRow<ListedImage, ListBodyRow>;

/** The key of a group's `tbody`: the image id, or `canvas`. */
const groupKeyOf = (group: ListedImage): string => group.image?.id ?? 'canvas';

/** The data rows of an image's group, with today's `tr` keys. */
function bodyRowsOf(group: ListedImage): DataRow<ListBodyRow>[] {
  return group.markings.flatMap((listed) => {
    // Arrow row: the owner is the arrow ("→ Destination", or its name).
    const ownerId = listed.arrow?.id ?? listed.marking.id;
    return rowsOf(listed).map((row, index) => ({
      key: `${ownerId}:${row.kind === 'empty' ? '' : `${row.kind}:${row.annotation.id}`}`,
      data: { listed, ownerId, row, index },
    }));
  });
}

interface ListBodyProps {
  readonly project: Project;
  readonly body: ListBodyRow;
  readonly attrs: RowAttrs;
  readonly selectedId: string | null;
  readonly onSelect: (selection: NonNullable<Selection>) => void;
}

/** One data row of the table. */
function ListBodyView({ project, body, attrs, selectedId, onSelect }: ListBodyProps) {
  const { listed, ownerId, row, index } = body;
  const { marking, path, arrow } = listed;
  const label = arrow
    ? arrowShort(project, arrow)
    : path.map((m) => markingLabel(project, m)).join(t('marking.pathSeparator'));
  return (
    <tr
      {...attrs}
      class={index === 0 ? 'list-row list-row-first' : 'list-row'}
      data-marking={index === 0 ? ownerId : undefined}
      data-selected={selectedId === ownerId || undefined}
      onClick={() => onSelect({ kind: arrow ? 'arrow' : 'marking', id: ownerId })}
    >
      <td class="list-cell list-cell-marking" data-label={t('list.col.marking')}>
        {index === 0 && (
          <MarkingCell
            label={label}
            name={t('list.select', { name: arrow ? arrowText(project, arrow) : label })}
            arrow={arrow !== undefined}
            current={selectedId === ownerId}
            needsReview={marking.needsReview}
          />
        )}
      </td>
      {row.kind === 'empty' ? (
        <td class="list-cell muted list-none" colSpan={3}>
          {t('list.noAnnotations')}
        </td>
      ) : (
        <>
          <td class="list-cell list-cell-layer" data-label={t('list.col.layer')}>
            <LayerCell layer={row.layer} />
          </td>
          <td class="list-cell" data-label={t('list.col.annotation')}>
            <AnnotationCell project={project} row={row} />
          </td>
          <td class="list-cell list-cell-content" data-label={t('list.col.content')}>
            <AnnotationLines
              project={project}
              annotation={row.annotation}
              lineClass="list-entry"
              keyClass="list-key"
            />
          </td>
        </>
      )}
    </tr>
  );
}

interface ListTableProps {
  readonly project: Project;
  readonly listing: readonly ListedImage[];
  readonly selectedId: string | null;
  readonly onSelect: (selection: NonNullable<Selection>) => void;
}

/**
 * The table of the List, as flat rows: a header row per image and a row per annotation. Up to
 * `ROWS_WINDOW_FROM` rows every row is drawn; above, only the ones in view (stage #4262).
 */
function ListTable({ project, listing, selectedId, onSelect }: ListTableProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const rows = useMemo(() => groupedRows(listing, groupKeyOf, bodyRowsOf), [listing]);
  const keys = useMemo(() => rows.map((r) => r.key), [rows]);
  const win = useRowsWindow(scroller, table, keys);
  const segments = rowSegments(rows, win);
  // The effect below runs on the selection changing, with the window and rows of that render.
  const latest = useRef({ rows, win });
  latest.current = { rows, win };

  // Selection made on the canvas (or in the tree): keeps the list row in view. A windowed table finds the
  // row by index (an undrawn row is not in the DOM); a plain one asks the browser.
  useEffect(() => {
    if (!selectedId) return;
    const { rows: flat, win: current } = latest.current;
    if (current.windowed) {
      const index = flat.findIndex((r) => !r.header && r.data.ownerId === selectedId);
      if (index >= 0) current.scrollToRow(index);
      return;
    }
    const el = [
      ...(scroller.current?.querySelectorAll<HTMLElement>('[data-marking]') ?? []),
    ];
    el.find((row) => row.dataset.marking === selectedId)?.scrollIntoView({
      block: 'nearest',
    });
  }, [selectedId, listing.length, win.windowed]);

  const renderRow = (row: ListFlatRow, attrs: RowAttrs) =>
    row.header ? (
      <tr class="list-image-row" {...attrs}>
        <th scope="colgroup" colSpan={4}>
          {row.data.image ? imageLabel(row.data.image) : t('canvas.name')}
        </th>
      </tr>
    ) : (
      <ListBodyView
        project={project}
        body={row.data}
        attrs={attrs}
        selectedId={selectedId}
        onSelect={onSelect}
      />
    );

  return (
    <div class="list-scroll" ref={scroller}>
      <table
        class="list-table list-table-fixed"
        aria-label={t('list.title')}
        ref={table}
        {...rowCounts(rows, segments)}
      >
        <thead>
          <tr>
            <th scope="col" class="list-col-marking">
              {t('list.col.marking')}
            </th>
            <th scope="col" class="list-col-layer">
              {t('list.col.layer')}
            </th>
            <th scope="col" class="list-col-annotation">
              {t('list.col.annotation')}
            </th>
            <th scope="col">{t('list.col.content')}</th>
          </tr>
        </thead>
        <WindowedBodies rows={rows} segments={segments} renderRow={renderRow} />
      </table>
    </div>
  );
}

/**
 * List window (P7): table Marking | Layer | Annotation | Content, grouped by
 * image, with one row per annotation. Choosing a row selects the marking. The
 * filters are "markings without annotation" and "incomplete only".
 */
export function ListView({ onSelect }: ListViewProps) {
  const { review, ui, derived } = useEditor();
  // The project in view, the same as `derived.listing` (in the Proposed view, the "as it would be").
  const project = review.derived.shownProject.value;
  const selection: Selection = ui.selection.value;
  const showEmpty = ui.listShowEmpty.value;
  const incompleteOnly = ui.listIncompleteOnly.value;
  const listing = derived.listing.value;
  // The selected arrow highlights its row (arrow and marking ids do not repeat).
  const selectedId =
    selection?.kind === 'marking' || selection?.kind === 'arrow' ? selection.id : null;

  if (!project) return null;

  return (
    <div class="list-view">
      <div class="list-filters">
        <Choice
          checked={showEmpty}
          label={t('list.showEmpty')}
          onChange={(e) => (ui.listShowEmpty.value = e.currentTarget.checked)}
        />
        <Choice
          checked={incompleteOnly}
          label={
            <>
              <Icon name="warning" />
              {t('list.incomplete')}
            </>
          }
          onChange={(e) => (ui.listIncompleteOnly.value = e.currentTarget.checked)}
        />
        <MentionFilters />
        <TagsFilter project={project} />
      </div>

      {project.containers.length === 0 && project.markings.length === 0 ? (
        <p class="muted list-message">{t('list.emptyNoImages')}</p>
      ) : listing.length === 0 ? (
        <p class="muted list-message">
          {t(incompleteOnly ? 'list.emptyIncomplete' : 'list.empty')}
        </p>
      ) : (
        <ListTable
          project={project}
          listing={listing}
          selectedId={selectedId}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}
