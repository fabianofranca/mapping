import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import { t } from '../i18n';
import type { DisplayFieldLike, DisplayItem } from '../model/specFieldDisplay';
import { Button, HelpTip } from './controls';
import { classes } from './controls/classes';
import { Icon } from './icons';

// Field groups of a typed annotation (stage #2918, FG3; decisions 7 and 8): a collapsible subheading
// as a full-width row inside the `PropertyGrid`, and the "<n> hidden fields · Show" line. The state
// (collapsed groups, Show) belongs to the caller: the Details keeps it in `ui.collapsed` and in
// `TypedBody`, the Catalog Playground in local state. Nothing here changes the project.

interface FieldGroupProps {
  readonly name: string;
  readonly description: string | undefined;
  readonly collapsed: boolean;
  readonly onToggle: () => void;
  /** The group's fields (rows of the grid), shown only while it is open. */
  readonly children: ComponentChildren;
  /**
   * An `object` field's section (decision 25 of #4557) wears the same look; `nested` is one inside another object. A
   * `fieldKey` makes the header the target of "go to" and Ctrl+C (`data-focus`, `data-field`); the Table window's side
   * pane (OB7) has no field to copy and gives only a `focusKey`.
   */
  readonly object?: {
    readonly nested: boolean;
    readonly fieldKey?: string;
    readonly focusKey?: string;
  };
  /** A pending item inside the section: a mark on the header (the reason is its name). */
  readonly pending?: string | null;
  /** The field's ⋯ menu and, in the review, its change mark (the same ones the other fields carry). */
  readonly menu?: ComponentChildren;
  readonly mark?: ComponentChildren;
}

type ObjectLook = NonNullable<FieldGroupProps['object']>;

const headClass = (object: ObjectLook | undefined) =>
  classes(
    'field-group-head',
    object && 'field-group-object',
    object?.nested && 'field-group-nested',
  );

const bodyClass = (object: ObjectLook | undefined) =>
  classes('field-group-body', object?.nested && 'field-group-nested');

/** The toggle of a group: the chevron and its name. */
function GroupToggle({
  name,
  collapsed,
  bodyId,
  onToggle,
}: Pick<FieldGroupProps, 'name' | 'collapsed' | 'onToggle'> & {
  readonly bodyId: string;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      class="field-group-toggle"
      aria-expanded={!collapsed}
      aria-controls={collapsed ? undefined : bodyId}
      aria-label={t('typed.fieldGroup.toggle', { name })}
      onClick={onToggle}
    >
      <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} />
      <span class="field-group-name">{name}</span>
    </Button>
  );
}

/** The warning on a section header that holds a pending item (the reason is its name). */
function PendingMark({ reason }: { readonly reason: string }) {
  return (
    <span class="field-group-pending" role="img" aria-label={reason} title={reason}>
      <Icon name="warning" />
    </span>
  );
}

/** The subheading row and, while open, the group's rows (`display: contents`, so the grid holds). */
export function FieldGroup({
  name,
  description,
  collapsed,
  onToggle,
  children,
  object,
  pending,
  menu,
  mark,
}: FieldGroupProps) {
  const bodyId = useId();
  return (
    <>
      <div
        class={headClass(object)}
        data-focus={object?.focusKey ?? object?.fieldKey}
        data-field={object?.fieldKey}
      >
        <GroupToggle
          name={name}
          collapsed={collapsed}
          bodyId={bodyId}
          onToggle={onToggle}
        />
        {description !== undefined && <HelpTip name={name} text={description} />}
        {pending != null && <PendingMark reason={pending} />}
        {menu}
        {mark}
      </div>
      {!collapsed && (
        <div id={bodyId} class={bodyClass(object)}>
          {children}
        </div>
      )}
    </>
  );
}

interface FieldDisplayItemsProps<F extends DisplayFieldLike> {
  readonly items: readonly DisplayItem<F>[];
  readonly isCollapsed: (groupId: string) => boolean;
  readonly onToggle: (groupId: string) => void;
  readonly renderField: (field: F) => ComponentChildren;
}

/** The items of `fieldDisplay`: fields in place and each group as a subheading with its fields. */
export function FieldDisplayItems<F extends DisplayFieldLike>({
  items,
  isCollapsed,
  onToggle,
  renderField,
}: FieldDisplayItemsProps<F>) {
  return (
    <>
      {items.map((item) =>
        item.kind === 'field' ? (
          renderField(item.field)
        ) : (
          <FieldGroup
            key={`group:${item.group.id}`}
            name={item.group.name}
            description={item.group.description}
            collapsed={isCollapsed(item.group.id)}
            onToggle={() => onToggle(item.group.id)}
          >
            {item.fields.map(renderField)}
          </FieldGroup>
        ),
      )}
    </>
  );
}

interface HiddenFieldsLineProps {
  /** How many fields the conditions leave out. */
  readonly count: number;
  /** Whether **Show** is on (every hidden field is listed). */
  readonly shown: boolean;
  readonly onToggle: () => void;
}

/** "<n> hidden fields · Show": a full-width row at the end of the typed fields. */
export function HiddenFieldsLine({ count, shown, onToggle }: HiddenFieldsLineProps) {
  return (
    <div class="hidden-fields-line">
      <span class="hidden-fields-text">
        {count === 1 ? t('typed.hiddenFieldsOne') : t('typed.hiddenFields', { count })}
      </span>
      <Button variant="ghost" size="sm" aria-expanded={shown} onClick={onToggle}>
        {shown ? t('typed.hideHiddenFields') : t('typed.showHiddenFields')}
      </Button>
    </div>
  );
}
