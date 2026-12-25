import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { t } from '../i18n';
import {
  containerLockStates,
  projectIndex,
  type Arrow,
  type LayerDot,
  type MarkingLockState,
  type Marking,
  type Project,
  type ProjectContainer,
  type ProjectIndex,
} from '../model';
import {
  editBlocked,
  isItemSelected,
  revealInTree,
  selectedItems,
  toggleSelectedItem,
  toggleTreeNode,
  treeKey,
  type Selection,
  type SelectionItem,
} from '../store/ui';
import { ItemMenu } from './CopyActions';
import { useEditor, type EditorContextValue } from './EditorContext';
import { isMultiSelectClick } from '../utils/platform';
import { editOnlyTitle } from './editOnly';
import { Icon } from './icons';
import { arrowEndLabel, arrowShort, arrowText, imageLabel, markingLabel } from './labels';
import { treeRows, treeSegments, type TreeRow } from './treeRows';
import { useTreeWindow, type TreeWindow } from './useTreeWindow';
import { reviewKey } from './review/mergeText';
import { reviewOrigin } from './review/reviewOrigin';

const NO_REMOVED: ReadonlySet<string> = new Set();

/** The `CanvasMenu` target kind of each kind of Tree row. */
const TREE_MENU_KIND = { image: 'i', marking: 'm', arrow: 'arrow' } as const;

interface MarkingTreeProps {
  readonly project: Project;
  readonly selection: Selection;
  readonly onSelect: (selection: NonNullable<Selection>) => void;
  /**
   * Rows of `project` that the review's Both view draws struck, as `marking:<id>` and `image:<id>` (stage
   * #3206, RV4): what the proposal removes, in its place. They have no lock, no menu and no layer dots.
   */
  readonly removed?: ReadonlySet<string>;
}

/**
 * Scrolls to the selected row (and, with `focus`, puts focus on it). Called after the
 * tree redraws, because opening the ancestors swaps the rows.
 */
export function scrollToSelected(root: HTMLElement | null, focus = false): void {
  const list = root?.matches('[data-rows]')
    ? root
    : root?.querySelector<HTMLElement>('[data-rows]');
  const reveal = list ? treeReveals.get(list) : undefined;
  if (reveal) reveal(focus);
  else showSelected(root, focus);
}

/** Puts the drawn row of the selection in view (and, with `focus`, focus on it). */
function showSelected(root: HTMLElement | null, focus: boolean): void {
  const row = root?.querySelector<HTMLElement>('[aria-current="true"]');
  if (!row) return;
  row.scrollIntoView?.({ block: 'nearest' });
  if (focus) row.focus();
}

/**
 * How each mounted tree brings its selected row into view by index, drawn or not: the window may have
 * left it out of the DOM, so a search for `[aria-current]` alone would miss it.
 */
const treeReveals = new WeakMap<HTMLElement, (focus: boolean) => void>();

/** Waits for the next paint (the tree updates through a signal) before touching the DOM. */
export function afterPaint(callback: () => void): void {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(callback);
  else setTimeout(callback, 0);
}

/** Dots of the layers that have an annotation on the marking. */
export function LayerDots({ dots }: { readonly dots: readonly LayerDot[] }) {
  return (
    <span class="tree-dots" aria-hidden="true">
      {dots.map(({ layer }) => (
        <span
          key={layer.id}
          class="tree-dot"
          style={{ '--layer-color': layer.color }}
          title={t('tree.layerDot', { name: layer.name })}
        />
      ))}
    </span>
  );
}

/** What every row of the Tree needs from the editor, built once per draw. */
interface RowEnv {
  readonly project: Project;
  readonly idx: ProjectIndex;
  readonly editor: EditorContextValue;
  readonly collapsed: ReadonlySet<string>;
  readonly dots: ReadonlyMap<string, readonly LayerDot[]>;
  readonly locks: ReadonlyMap<string, MarkingLockState>;
  readonly containerLocks: ReadonlyMap<string, MarkingLockState>;
  readonly readOnly: boolean;
  /** Locked project or View (`editBlocked`): the Edit-only padlock is disabled. */
  readonly editBlocked: boolean;
  readonly isSelected: (kind: SelectionItem['kind'], id: string) => boolean;
  readonly isGrouped: (kind: SelectionItem['kind'], id: string) => boolean;
  readonly pick: (e: MouseEvent, item: SelectionItem) => void;
  readonly openMenu: (e: MouseEvent, item: SelectionItem) => void;
}

/** The parts of a row that differ by kind; `treeRowView` wraps them in the shared chevron and slots. */
interface RowParts {
  readonly name: string;
  readonly current: boolean;
  readonly grouped: boolean;
  readonly item: ComponentChildren;
  readonly lock: ComponentChildren;
  readonly menu: ComponentChildren;
}

/** Row lock: button for its own lock; dimmed, with no action, if it comes from the parent. */
function lockControl(
  env: RowEnv,
  name: string,
  locked: boolean,
  inherited: boolean,
  toggle: () => void,
): ComponentChildren {
  if (inherited) {
    return (
      <span class="tree-lock tree-lock-inherited" title={t('lock.inherited')}>
        <Icon name="lock" />
        <span class="visually-hidden">{t('lock.inherited')}</span>
      </span>
    );
  }
  // View blocks the padlock like any Edit-only control; a locked project keeps its own wording.
  const viewHint = editOnlyTitle(env.editBlocked, env.readOnly);
  return (
    <button
      type="button"
      class={locked ? 'tree-lock tree-lock-on' : 'tree-lock'}
      aria-pressed={locked}
      aria-label={t('lock.treeLock', { name })}
      title={viewHint ?? t('lock.treeLock', { name })}
      disabled={env.readOnly || env.editBlocked}
      onClick={toggle}
    >
      <Icon name={locked ? 'lock' : 'unlock'} />
    </button>
  );
}

function rowClass(current: boolean, grouped: boolean, gone: boolean): string {
  let base = 'tree-row';
  if (current) base = 'tree-row tree-row-current';
  else if (grouped) base = 'tree-row tree-row-selected';
  return gone ? `${base} tree-row-removed` : base;
}

/** The row: chevron (or its empty slot), the item, the lock slot and the menu. */
function rowBox(env: RowEnv, row: TreeRow, parts: RowParts): ComponentChildren {
  const open = !env.collapsed.has(row.key);
  return (
    <div
      class={rowClass(parts.current, parts.grouped, row.removed)}
      style={{ '--depth': row.depth }}
    >
      {row.expandable ? (
        <button
          type="button"
          class="tree-toggle"
          aria-expanded={open}
          aria-label={t(open ? 'tree.collapse' : 'tree.expand', { name: parts.name })}
          onClick={() => toggleTreeNode(env.editor.ui, row.key)}
        >
          <Icon name={open ? 'chevronDown' : 'chevronRight'} />
        </button>
      ) : (
        <span class="tree-toggle tree-toggle-empty" aria-hidden="true" />
      )}
      {parts.item}
      <span class="tree-lock-slot">{parts.lock}</span>
      {parts.menu}
    </div>
  );
}

function canvasParts(env: RowEnv, row: TreeRow): RowParts {
  const name = t('canvas.name');
  return {
    name,
    current: false,
    grouped: false,
    item: (
      <button
        type="button"
        class="tree-item tree-canvas"
        title={name}
        onClick={() => toggleTreeNode(env.editor.ui, row.key)}
      >
        <span class="tree-label">{name}</span>
      </button>
    ),
    lock: null,
    menu: null,
  };
}

/** "<name>, removed by the proposal": worded per review origin (stage #5229, D17). */
function removedLabel(env: RowEnv, name: string): string {
  const origin = reviewOrigin(env.editor.review.derived.proposal.value);
  return t(reviewKey(origin, 'tree.removed'), { name });
}

function imageParts(env: RowEnv, row: TreeRow, image: ProjectContainer): RowParts {
  const name = imageLabel(image);
  const current = env.isSelected('image', image.id);
  const item: SelectionItem = { kind: 'image', id: image.id };
  return {
    name,
    current,
    grouped: env.isGrouped('image', image.id),
    item: (
      <button
        type="button"
        class="tree-item tree-image"
        title={name}
        aria-label={row.removed ? removedLabel(env, name) : undefined}
        aria-current={current || undefined}
        onClick={(e) => env.pick(e, item)}
        onContextMenu={(e) => env.openMenu(e, item)}
      >
        {row.removed && <Icon name="minus" />}
        {image.mirrorOf !== undefined && <Icon name="mirror" />}
        <span class="tree-label">{name}</span>
      </button>
    ),
    lock: row.removed
      ? null
      : lockControl(
          env,
          name,
          image.locked,
          env.containerLocks.get(image.id) === 'inherited',
          () => env.editor.actions.setImageLocked(image.id, !image.locked),
        ),
    menu: row.removed ? null : (
      <ItemMenu target={{ kind: 'i', id: image.id }} name={name} />
    ),
  };
}

function markingButton(
  env: RowEnv,
  row: TreeRow,
  m: Marking,
  current: boolean,
): ComponentChildren {
  const name = markingLabel(env.project, m);
  const item: SelectionItem = { kind: 'marking', id: m.id };
  return (
    <button
      type="button"
      class="tree-item"
      title={name}
      aria-label={row.removed ? removedLabel(env, name) : undefined}
      aria-current={current || undefined}
      onClick={(e) => env.pick(e, item)}
      onContextMenu={(e) => env.openMenu(e, item)}
    >
      {row.removed && <Icon name="minus" />}
      {m.needsReview && (
        <span class="tree-warning" title={t('marking.needsReview')}>
          ⚠
        </span>
      )}
      <span class={m.name === null ? 'tree-label muted' : 'tree-label'}>{name}</span>
      {!row.removed && <LayerDots dots={env.dots.get(m.id) ?? []} />}
    </button>
  );
}

function markingParts(env: RowEnv, row: TreeRow, m: Marking): RowParts {
  const name = markingLabel(env.project, m);
  const current = env.isSelected('marking', m.id);
  return {
    name,
    current,
    grouped: env.isGrouped('marking', m.id),
    item: markingButton(env, row, m, current),
    lock: row.removed
      ? null
      : lockControl(env, name, m.locked, env.locks.get(m.id) === 'inherited', () =>
          env.editor.actions.setMarkingLocked(m.id, !m.locked),
        ),
    menu: row.removed ? null : <ItemMenu target={{ kind: 'm', id: m.id }} name={name} />,
  };
}

/** The arrow under the source marking: "→ target" (or its name), with its own lock. */
function arrowParts(env: RowEnv, arrow: Arrow): RowParts {
  const current = env.isSelected('arrow', arrow.id);
  const to = arrowEndLabel(env.project, env.idx.markings.get(arrow.to));
  const text = arrowShort(env.project, arrow);
  const item: SelectionItem = { kind: 'arrow', id: arrow.id };
  return {
    name: arrowText(env.project, arrow),
    current,
    grouped: env.isGrouped('arrow', arrow.id),
    item: (
      <button
        type="button"
        class="tree-item tree-arrow"
        aria-current={current || undefined}
        aria-label={t('arrow.treeItem', { name: to })}
        title={arrowText(env.project, arrow)}
        onClick={(e) => env.pick(e, item)}
        onContextMenu={(e) => env.openMenu(e, item)}
      >
        <Icon name="arrow" />
        <span class={arrow.name === null ? 'tree-label muted' : 'tree-label'}>
          {text}
        </span>
        <LayerDots dots={env.dots.get(arrow.id) ?? []} />
      </button>
    ),
    lock: lockControl(env, t('arrow.treeItem', { name: to }), arrow.locked, false, () =>
      env.editor.actions.setArrowLocked(arrow.id, !arrow.locked),
    ),
    menu: null,
  };
}

/** The content of a row, by kind; `null` when what the row stands for is not in the project. */
function rowParts(env: RowEnv, row: TreeRow): RowParts | null {
  if (row.kind === 'canvas') return canvasParts(env, row);
  if (row.kind === 'image') {
    const image = env.idx.containers.get(row.id);
    return image ? imageParts(env, row, image) : null;
  }
  if (row.kind === 'marking') {
    const m = env.idx.markings.get(row.id);
    return m ? markingParts(env, row, m) : null;
  }
  const arrow = env.idx.arrows.get(row.id);
  return arrow ? arrowParts(env, arrow) : null;
}

/** One `li` of the flat list: the row's content, with its level and position among its siblings. */
function treeRowView(env: RowEnv, row: TreeRow): ComponentChildren {
  const parts = rowParts(env, row);
  if (!parts) return null;
  return (
    <li
      key={row.key}
      data-key={row.key}
      aria-level={row.depth + 1}
      aria-setsize={row.setsize}
      aria-posinset={row.posinset}
    >
      {rowBox(env, row, parts)}
    </li>
  );
}

/** What the windowed list draws: the rows (`win` and the focused one) between spacers. */
function drawnList(
  env: RowEnv,
  rows: readonly TreeRow[],
  win: TreeWindow,
): { readonly nodes: ComponentChildren[]; readonly drawn: number } {
  if (!win.windowed) {
    return { nodes: rows.map((row) => treeRowView(env, row)), drawn: rows.length };
  }
  const focused =
    win.focusedKey === null ? -1 : rows.findIndex((r) => r.key === win.focusedKey);
  const segments = treeSegments(win.offsets, win.start, win.end, focused);
  let drawn = 0;
  const nodes = segments.map((segment) => {
    if ('spacer' in segment) {
      return (
        <li
          key={`spacer-${segment.id}`}
          class="tree-spacer"
          aria-hidden="true"
          style={{ height: `${segment.spacer}px` }}
        />
      );
    }
    drawn++;
    const row = rows[segment.row];
    return row ? treeRowView(env, row) : null;
  });
  return { nodes, drawn };
}

/** The index of the selected item among the rows (-1 when it is not shown). */
function selectedRowIndex(rows: readonly TreeRow[], selection: Selection): number {
  if (!selection) return -1;
  const key = treeKey(selection.kind, selection.id);
  return rows.findIndex((r) => r.key === key);
}

/**
 * Image → nested markings tree, with collapsible nodes and the layer dots
 * on the row. Choosing an item selects it; when the selection changes from outside (canvas,
 * list, breadcrumbs), the tree opens the ancestors and scrolls to the row. It is one flat list of
 * rows (each with its level and position); above `TREE_WINDOW_FROM` rows only the ones in view are drawn.
 */
export function MarkingTree({
  project,
  selection,
  onSelect,
  removed = NO_REMOVED,
}: MarkingTreeProps) {
  const editor = useEditor();
  const { ui, derived, store, review } = editor;
  const collapsed = ui.collapsedTree.value;
  const containerLocks = useMemo(() => containerLockStates(project), [project]);
  const rows = useMemo(
    () => treeRows(project, collapsed, removed),
    [project, collapsed, removed],
  );
  const keys = useMemo(() => rows.map((r) => r.key), [rows]);
  const list = useRef<HTMLUListElement>(null);
  const win = useTreeWindow(list, keys);

  // Multiple selection: the other selected rows (the primary keeps the usual highlight).
  const items = selectedItems(ui);
  const env: RowEnv = {
    project,
    idx: projectIndex(project),
    editor,
    collapsed,
    dots: derived.layerDots.value,
    locks: derived.markingLocks.value,
    containerLocks,
    readOnly: store.locked.value,
    editBlocked: editBlocked(store, ui),
    isSelected: (kind, id) => selection?.kind === kind && selection.id === id,
    isGrouped: (kind, id) => items.length > 1 && isItemSelected(items, { kind, id }),
    /** Shift, Ctrl (outside macOS) or Cmd+click adds or removes the item from the selection; a plain click selects. */
    pick: (e, item) => {
      // A removed row (not in the shown project) is only ever selected alone, never grouped.
      if (isMultiSelectClick(e) && !removed.has(`${item.kind}:${item.id}`)) {
        toggleSelectedItem(ui, item);
      } else onSelect(item);
    },
    /**
     * Right-click on a row: selects it (unless it is already in the selection) and opens the same
     * menu as the canvas (`CanvasContextMenu`), instead of the browser's. Not in review.
     */
    openMenu: (e, item) => {
      e.preventDefault();
      if (review.proposalId.value !== null) return;
      if (!isItemSelected(selectedItems(ui), item)) onSelect(item);
      (e.currentTarget as HTMLElement | null)?.focus();
      ui.canvasMenu.value = {
        x: e.clientX,
        y: e.clientY,
        target: { kind: TREE_MENU_KIND[item.kind], id: item.id },
        comment: { kind: item.kind === 'image' ? 'container' : item.kind, id: item.id },
        here: null,
      };
    },
  };

  const latest = useRef({ project, selection, rows, scrollToRow: win.scrollToRow });
  latest.current = { project, selection, rows, scrollToRow: win.scrollToRow };
  const selectionKey = selection ? `${selection.kind}:${selection.id}` : '';
  useEffect(() => {
    const { project: current, selection: selected } = latest.current;
    if (!selected) return;
    revealInTree(ui, current, selected);
    // Only when the selection changes: collapsing a node afterwards does not pull the scroll back.
    afterPaint(() => scrollToSelected(list.current));
  }, [selectionKey, ui]);

  // The selected row by index: drawn or not, scrolls to it and (Locate) focuses it.
  const hasList = rows.length > 0;
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    treeReveals.set(el, (focus) => {
      if (el.querySelector('[aria-current="true"]')) return showSelected(el, focus);
      const index = selectedRowIndex(latest.current.rows, latest.current.selection);
      if (index < 0) return;
      latest.current.scrollToRow(index);
      afterPaint(() => showSelected(el, focus));
    });
    return () => treeReveals.delete(el);
  }, [hasList]);

  if (project.containers.length === 0 && rows.length === 0) {
    return <p class="muted">{t('panel.treeEmpty')}</p>;
  }
  const { nodes, drawn } = drawnList(env, rows, win);
  return (
    <ul
      class="tree"
      aria-label={t('panel.treeTitle')}
      ref={list}
      data-rows={rows.length}
      data-drawn={drawn}
    >
      {nodes}
    </ul>
  );
}
