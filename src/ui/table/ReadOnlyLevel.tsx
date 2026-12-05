import { t } from '../../i18n';
import type { TableLevel } from '../../store/tableNavigation';
import { Button } from '../controls';
import type { SubTableCell } from './TableGrid';

// A level of the Table window with no bound actions: plain text cells, no inputs, no ⋯ menu and no
// drag handle. A sub-table column keeps its "N rows ›" button, which only navigates.

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function ReadOnlyLevel({
  level,
  subTables,
}: {
  readonly level: TableLevel;
  readonly subTables: readonly SubTableCell[];
}) {
  const subKeys = new Set(subTables.map((s) => s.key));
  const columns = level.schema.columns.filter((c) => !subKeys.has(c.key));
  const template = `repeat(${columns.length + subTables.length}, minmax(var(--size-table-col-min), max-content))`;
  return (
    <div
      class="data-grid table-readonly"
      role="grid"
      style={{ gridTemplateColumns: template }}
    >
      <div class="grid-row grid-head" role="row">
        {columns.map((c) => (
          <span key={c.key} class="grid-cell" role="columnheader">
            {c.label}
          </span>
        ))}
        {subTables.map((s) => (
          <span key={s.key} class="grid-cell" role="columnheader">
            {s.label}
          </span>
        ))}
      </div>
      {level.rows.map((row) => (
        <div key={row._id} class="grid-row" role="row" data-row-id={row._id}>
          {columns.map((c) => (
            <span key={c.key} class="grid-cell" role="cell">
              {cellText(row[c.key])}
            </span>
          ))}
          {subTables.map((s) => {
            const count = s.count(row);
            return (
              <span key={s.key} class="grid-cell grid-cell-sub" role="cell">
                <Button size="sm" class="button-link" onClick={() => s.open(row)}>
                  {count === 1
                    ? t('tableWindow.openRowsOne')
                    : t('tableWindow.openRows', { count })}
                </Button>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
