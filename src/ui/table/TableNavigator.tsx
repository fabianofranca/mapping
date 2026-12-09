import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import { tableRows, type TableRow } from '../../model';
import { getIn, toPath } from '../../model/objectPath';
import {
  crumbsOf,
  goToLevel,
  levelsOf,
  openSubTable,
  selectRow,
  subTableColumns,
  tabsOf,
  visibleLevels,
  type TableLevel,
  type TableLocation,
  type TableSchema,
  type TableView,
} from '../../store/tableNavigation';
import { Button, Tabs } from '../controls';
import { ReadOnlyLevel } from './ReadOnlyLevel';
import type { SubTableCell } from './TableGrid';

// The Table window's navigator (decision 10 of #4118): the path above and the panes below, over
// any depth of tables. The rules live in `src/store/tableNavigation.ts`; the panes' content is the
// caller's (`bindLevel`), a level with no binding is drawn read-only.

export interface PaneContext {
  /** `levels[index]`. */
  readonly level: TableLevel;
  /** Index in the full list of levels (0 is the first table). */
  readonly index: number;
  /** "N rows ›" cells, one per sub-table column of the level, for the grid. */
  readonly subTables: readonly SubTableCell[];
}

export interface LevelBinding {
  readonly render: (ctx: PaneContext) => ComponentChildren;
  /**
   * The side pane of the level's selected row (the row's object columns, stage #4557 decision 28): drawn beside the
   * grid while the level has a selected row; `null` for none.
   */
  readonly aside?: (ctx: PaneContext, rowId: string) => ComponentChildren;
}

export interface TableTable {
  readonly schema: TableSchema;
  readonly rows: readonly TableRow[];
}

export interface TableNavigatorProps {
  /** First crumb, plain text. */
  readonly annotationName: string;
  /** The annotation's `table` fields; more than one gives tabs in the first pane. */
  readonly tables: readonly TableTable[];
  readonly location: TableLocation;
  readonly view: TableView;
  readonly onLocation: (next: TableLocation) => void;
  /** The pane's actions, or `null`: the level is drawn read-only. */
  readonly bindLevel: (level: TableLevel, index: number) => LevelBinding | null;
  /** The window's actions (follow, view, maximize), at the end of the path row. */
  readonly actions?: ComponentChildren;
}

function sameLocation(a: TableLocation, b: TableLocation): boolean {
  return (
    a.fieldKey === b.fieldKey &&
    a.rowId === b.rowId &&
    a.steps.length === b.steps.length &&
    a.steps.every(
      (s, i) => s.rowId === b.steps[i]?.rowId && s.column === b.steps[i]?.column,
    )
  );
}

/** Marks the selected row of a pane and clears the stale marks. */
function markRows(pane: HTMLElement, selectedRowId: string | null): void {
  pane.querySelectorAll<HTMLElement>('[data-row-id]').forEach((el) => {
    const on = selectedRowId !== null && el.dataset['rowId'] === selectedRowId;
    el.classList.toggle('is-current-row', on);
    if (on) el.setAttribute('aria-selected', 'true');
    else el.removeAttribute('aria-selected');
  });
}

function Path({
  annotationName,
  levels,
  location,
  go,
}: {
  readonly annotationName: string;
  readonly levels: readonly TableLevel[];
  readonly location: TableLocation;
  readonly go: (next: TableLocation) => void;
}) {
  const crumbs = crumbsOf(levels, { row: (n) => t('tableWindow.rowName', { n }) });
  return (
    <nav class="table-path" aria-label={t('tableWindow.path')}>
      <span class="table-crumb table-crumb-static">{annotationName}</span>
      {crumbs.map((crumb) => (
        <span
          key={`${crumb.level}:${crumb.rowId ?? ''}:${crumb.label}`}
          class="table-crumb-item"
        >
          <span class="crumb-sep" aria-hidden="true">
            ›
          </span>
          {crumb.current ? (
            <span class="table-crumb table-crumb-current" aria-current="location">
              {crumb.label}
            </span>
          ) : (
            <Button
              size="sm"
              class="button-link table-crumb"
              onClick={() => go(goToLevel(location, crumb.level, crumb.rowId))}
            >
              {crumb.label}
            </Button>
          )}
        </span>
      ))}
    </nav>
  );
}

function PaneTabs({
  schemas,
  value,
  label,
  onChange,
}: {
  readonly schemas: TableSchema | readonly TableSchema[];
  readonly value: string;
  readonly label: string;
  readonly onChange: (key: string) => void;
}) {
  const tabs = tabsOf(schemas);
  if (tabs.length === 0) return null;
  return (
    <div class="table-pane-tabs">
      <Tabs
        tabs={tabs.map((x) => ({ id: x.key, label: x.label }))}
        value={value}
        label={label}
        onChange={onChange}
      />
    </div>
  );
}

export function TableNavigator(props: TableNavigatorProps): JSX.Element | null {
  const { annotationName, tables, location, view, onLocation, bindLevel, actions } =
    props;
  const lastColumn = useRef(new Map<number, string>());
  const panesRef = useRef<HTMLDivElement>(null);
  const bodies = useRef(new Map<number, HTMLElement>());
  const active = tables.find((x) => x.schema.key === location.fieldKey) ?? tables[0];
  const levels = active ? levelsOf(active.schema, active.rows, location) : [];
  const shown = visibleLevels(levels, view);
  const first = levels.length - shown.length;
  const tableKey = `${location.annotationId}:${location.fieldKey}`;
  const lastKey = useRef(tableKey);
  if (lastKey.current !== tableKey) {
    lastKey.current = tableKey;
    lastColumn.current.clear();
  }
  location.steps.forEach((s, i) => lastColumn.current.set(i, s.column));

  useLayoutEffect(() => {
    bodies.current.forEach((pane, i) => markRows(pane, levels[i]?.selectedRowId ?? null));
  });
  useEffect(() => {
    const el = panesRef.current;
    if (view === 'columns' && el && typeof el.scrollTo === 'function')
      el.scrollTo({ left: el.scrollWidth });
  }, [view, levels.length]);

  if (!active) return null;

  const go = (next: TableLocation): void => {
    next.steps.forEach((s, i) => lastColumn.current.set(i, s.column));
    onLocation(next);
  };
  const select = (index: number, rowId: string): void => {
    // Re-selecting the open row must not cut the deeper path.
    if (levels[index]?.selectedRowId === rowId) return;
    const next = selectRow(
      location,
      levels,
      index,
      rowId,
      lastColumn.current.get(index) ?? null,
    );
    if (!sameLocation(next, location)) go(next);
  };
  const onPaneEvent = (index: number, e: Event): void => {
    const target = e.target instanceof Element ? e.target : null;
    const rowId = target?.closest<HTMLElement>('[data-row-id]')?.dataset['rowId'];
    if (rowId !== undefined) select(index, rowId);
  };
  const subTablesOf = (level: TableLevel, index: number): SubTableCell[] =>
    subTableColumns(level.schema).map((c) => ({
      key: c.key,
      label: c.label,
      // `c.key` is a dotted path for a table inside an object column (`price.tiers`).
      count: (row) => tableRows(getIn(row, toPath(c.key))).length,
      open: (row) => go(openSubTable(location, index, row._id, c.key)),
    }));

  const paneTabs = (index: number): JSX.Element | null => {
    if (index === 0)
      return (
        <PaneTabs
          schemas={tables.map((x) => x.schema)}
          value={active.schema.key}
          label={t('tableWindow.rowTables')}
          onChange={(key) => go({ ...location, fieldKey: key, steps: [], rowId: null })}
        />
      );
    const parent = levels[index - 1];
    if (!parent || parent.selectedRowId === null || parent.column === null) return null;
    const rowId = parent.selectedRowId;
    return (
      <PaneTabs
        schemas={parent.schema}
        value={parent.column}
        label={t('tableWindow.rowTables')}
        onChange={(key) => go(openSubTable(location, index - 1, rowId, key))}
      />
    );
  };

  return (
    <div class="table-navigator">
      <div class="table-bar">
        <Path
          annotationName={annotationName}
          levels={levels}
          location={location}
          go={go}
        />
        {actions && <div class="table-bar-actions">{actions}</div>}
      </div>
      <div class={`table-panes table-panes-${view}`} ref={panesRef}>
        {shown.map((level, k) => {
          const index = first + k;
          const ctx: PaneContext = { level, index, subTables: subTablesOf(level, index) };
          const binding = bindLevel(level, index);
          return (
            <section
              key={index}
              class="table-pane"
              data-level={index}
              data-pane={k}
              aria-label={t('tableWindow.levelTable', { name: level.schema.label })}
              onClick={(e) => onPaneEvent(index, e)}
              onFocusIn={(e) => onPaneEvent(index, e)}
            >
              {paneTabs(index)}
              <div class="table-pane-split">
                <div
                  class="table-pane-body"
                  ref={(el) => {
                    if (el) bodies.current.set(index, el);
                    else bodies.current.delete(index);
                  }}
                >
                  {binding ? (
                    binding.render(ctx)
                  ) : (
                    <ReadOnlyLevel level={level} subTables={ctx.subTables} />
                  )}
                </div>
                {binding?.aside && level.selectedRowId !== null
                  ? binding.aside(ctx, level.selectedRowId)
                  : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
