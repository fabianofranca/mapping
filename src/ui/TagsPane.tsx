import { useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  LAYER_PALETTE,
  fieldLabel,
  nameKey,
  projectIndex,
  tagUsageCounts,
  tagsOfSet,
  type Project,
  type Tag,
} from '../model';
import { fold } from '../model/fold';
import { ColorDots } from './ColorField';
import { Button, Select, TextField } from './controls';
import { Dialog } from './Dialog';
import { useEditor } from './EditorContext';
import { IconPickerField, useIconSetOf } from './IconPickerField';

// The Tags tab of "Configure <spec>" (stage #5100, C4, decision 30; board 6): the sets the library's `tagSet` fields
// cite, "New tag", the list of the set's tags with their usage, and the form of the selected one (name, preview, color,
// icon, description, delete). Renaming onto an existing name asks first and merges. Every change is a store action,
// one undo entry; there is no "Merge with…" button.

interface TagsPaneProps {
  readonly project: Project;
  readonly specId: string;
  /** The set to show first (from "Configure tags…" in Details). */
  readonly tagSet?: string;
  readonly readOnly: boolean;
}

/** A field that cites a set: "<Type> › <Field> (<library>)". */
interface SetUse {
  readonly set: string;
  readonly specId: string;
  readonly text: string;
}

/** Every `tagSet` field of the project's types, in the library order, with the set it cites. */
function setUses(project: Project): readonly SetUse[] {
  const uses: SetUse[] = [];
  for (const r of projectIndex(project).types.values()) {
    for (const field of r.type.fields) {
      if (field.type !== 'tagSet') continue;
      uses.push({
        set: field.set,
        specId: r.spec.id,
        text: `${r.type.name} › ${fieldLabel(field)} (${r.spec.name})`,
      });
    }
  }
  return uses;
}

/** The sets the library's fields cite, in order of appearance. */
function librarySets(uses: readonly SetUse[], specId: string): readonly string[] {
  return [...new Set(uses.filter((u) => u.specId === specId).map((u) => u.set))];
}

const byName = (a: Tag, b: Tag): number => fold(a.name).localeCompare(fold(b.name));

/** "n markings" / "1 marking" / "Not used". */
function usageText(count: number): string {
  if (count === 0) return t('styleWin.usersNone');
  return count === 1 ? t('styleWin.usersOne') : t('styleWin.users', { count });
}

/** The first name `Tag n` (n from 1) no tag of the set has, ignoring case. */
function freeTagName(tags: readonly Tag[]): string {
  const taken = new Set(tags.map((x) => nameKey(x.name)));
  for (let n = 1; ; n++) {
    const name = t('tagsPane.newName', { n });
    if (!taken.has(nameKey(name))) return name;
  }
}

export function TagsPane({ project, specId, tagSet, readOnly }: TagsPaneProps) {
  const { actions } = useEditor();
  const uses = setUses(project);
  const sets = librarySets(uses, specId);
  const [pickedSet, setPickedSet] = useState(tagSet);
  const [selected, setSelected] = useState<string | null>(null);
  const set = sets.find((s) => s === pickedSet) ?? sets[0];
  if (set === undefined) return <p class="muted">{t('tagsPane.noSets')}</p>;
  const tags = [...tagsOfSet(project, set)].sort(byName);
  const counts = tagUsageCounts(project, set);
  const current = tags.find((x) => x.id === selected) ?? tags[0];
  const create = () => {
    const made = actions.createTag(set, freeTagName(tags));
    if (made.ok) setSelected(made.value);
  };
  return (
    <div class="style-window tags-pane">
      <div class="style-window-bar">
        {sets.length > 1 && (
          <Select
            label={t('tagsPane.set')}
            size="sm"
            value={set}
            onChange={(e) => {
              setPickedSet(e.currentTarget.value);
              setSelected(null);
            }}
          >
            {sets.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        )}
        <Button disabled={readOnly} onClick={create}>
          {t('tagsPane.new')}
        </Button>
      </div>
      <div class="style-window-body">
        <ul class="style-list" aria-label={t('tagsPane.list')}>
          {tags.map((tag) => (
            <li key={tag.id}>
              <Button
                class="style-list-item"
                aria-pressed={tag.id === current?.id}
                onClick={() => setSelected(tag.id)}
              >
                <span
                  class="tag-dot"
                  style={{ '--tag-color': tag.color }}
                  aria-hidden="true"
                />
                <span class="style-list-name">{tag.name}</span>
                <span class="muted">{usageText(counts[tag.id] ?? 0)}</span>
              </Button>
            </li>
          ))}
        </ul>
        {current === undefined ? (
          <p class="muted">{t('tagsPane.empty')}</p>
        ) : (
          <TagForm
            key={current.id}
            project={project}
            specId={specId}
            tag={current}
            count={counts[current.id] ?? 0}
            readOnly={readOnly}
            onSelect={setSelected}
          />
        )}
      </div>
      <p class="muted tags-pane-footer">
        {t('tagsPane.usedBy', {
          fields: uses
            .filter((u) => u.set === set)
            .map((u) => u.text)
            .join('; '),
        })}
      </p>
    </div>
  );
}

interface TagFormProps {
  readonly project: Project;
  readonly specId: string;
  readonly tag: Tag;
  readonly count: number;
  readonly readOnly: boolean;
  /** Selects a tag of the list (the one that remains after a merge). */
  readonly onSelect: (id: string) => void;
}

/** The form of the selected tag. */
function TagForm({ project, specId, tag, count, readOnly, onSelect }: TagFormProps) {
  const { actions } = useEditor();
  const iconSet = useIconSetOf(specId);
  const [problem, setProblem] = useState<string | null>(null);
  const [merging, setMerging] = useState<{ name: string; into: Tag } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const rename = (text: string): boolean => {
    const name = text.trim();
    const clash = tagsOfSet(project, tag.set).find(
      (x) => x.id !== tag.id && nameKey(x.name) === nameKey(name),
    );
    if (name !== '' && clash !== undefined) {
      // After the key's own events: the dialog focuses a button, and an Enter still pressed would click it (Cancel).
      setTimeout(() => setMerging({ name, into: clash }), 0);
      return false;
    }
    const ok = actions.renameTag(tag.id, name).ok;
    setProblem(ok ? null : t('tagsPane.nameEmpty'));
    return ok;
  };

  return (
    <div class="style-detail tags-pane-form">
      <div class="style-detail-head">
        <TextField
          label={t('tagsPane.name')}
          size="sm"
          value={tag.name}
          disabled={readOnly}
          invalid={problem !== null}
          onCommit={rename}
        />
        <Button variant="danger" disabled={readOnly} onClick={() => setDeleting(true)}>
          {t('tagsPane.delete')}
        </Button>
      </div>
      {problem !== null && (
        <p class="style-field-invalid" role="note">
          {problem}
        </p>
      )}
      <TagPreview tag={tag} />
      <div class="tags-pane-row">
        <span class="field-label">{t('tagsPane.color')}</span>
        <ColorDots
          label={t('tagsPane.color')}
          colors={LAYER_PALETTE}
          value={tag.color}
          disabled={readOnly}
          onPick={(color) => actions.recolorTag(tag.id, color)}
        />
      </div>
      <div class="tags-pane-row">
        <span class="field-label">{t('tagsPane.iconLabel')}</span>
        <IconPickerField
          label={t('tagsPane.iconLabel')}
          value={tag.icon ?? null}
          iconSet={iconSet}
          iconPacks={project.iconPacks}
          required={false}
          readOnly={readOnly}
          onSet={(icon) => actions.setTagIcon(tag.id, icon)}
        />
      </div>
      <TextField
        label={t('tagsPane.description')}
        size="sm"
        value={tag.description ?? ''}
        disabled={readOnly}
        onCommit={(text) => actions.setTagDescription(tag.id, text).ok}
      />
      {merging !== null && (
        <MergeDialog
          from={tag}
          into={merging.into}
          count={countOf(project, merging.into)}
          onCancel={() => setMerging(null)}
          onConfirm={() => {
            if (actions.renameTag(tag.id, merging.name).ok) onSelect(merging.into.id);
            setMerging(null);
          }}
        />
      )}
      {deleting && (
        <DeleteDialog
          tag={tag}
          count={count}
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            actions.deleteTag(tag.id);
            setDeleting(false);
          }}
        />
      )}
    </div>
  );
}

function countOf(project: Project, tag: Tag): number {
  return tagUsageCounts(project, tag.set)[tag.id] ?? 0;
}

/** The chip, and the dot the compact card draws ("on the compact card"). */
function TagPreview({ tag }: { readonly tag: Tag }) {
  return (
    <div class="tags-pane-preview" style={{ '--tag-color': tag.color }}>
      <span class="field-label">{t('tagsPane.preview')}</span>
      <span class="tag-chip" data-tag={tag.id}>
        <span class="tag-chip-name">{tag.name}</span>
      </span>
      <span class="tag-dot" aria-hidden="true" />
      <span class="muted">{t('tagsPane.compact')}</span>
    </div>
  );
}

interface MergeDialogProps {
  readonly from: Tag;
  readonly into: Tag;
  readonly count: number;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

/** Board 6's dialog: the name exists; merging moves this tag's markings to the existing one. */
function MergeDialog({ from, into, count, onCancel, onConfirm }: MergeDialogProps) {
  return (
    <Dialog
      title={t('tagsPane.mergeTitle')}
      alert
      onCancel={onCancel}
      actions={
        <>
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={onConfirm}>
            {t('tagsPane.merge')}
          </Button>
        </>
      }
    >
      <p>
        {t('tagsPane.mergeBody', {
          name: into.name,
          count: usageText(count),
          from: from.name,
        })}
      </p>
    </Dialog>
  );
}

interface DeleteDialogProps {
  readonly tag: Tag;
  readonly count: number;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

/** The confirmation of a delete: says how many markings hold the tag (it leaves each of them). */
function DeleteDialog({ tag, count, onCancel, onConfirm }: DeleteDialogProps) {
  return (
    <Dialog
      title={t('tagsPane.deleteTitle')}
      alert
      onCancel={onCancel}
      actions={
        <>
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          <Button variant="danger" onClick={onConfirm}>
            {t('common.delete')}
          </Button>
        </>
      }
    >
      <p>{t('tagsPane.deleteBody', { name: tag.name, count: usageText(count) })}</p>
    </Dialog>
  );
}
