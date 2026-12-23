import { useState } from 'preact/hooks';
import { t } from '../i18n';
import { projectIndex, type JsonValue, type Tag } from '../model';
import { isTagIdList } from '../model/fieldValues';
import { fold } from '../model/fold';
import type { SpecTagSetField } from '../model/spec';
import { tagsOfSet } from '../model/tags';
import { useEditor, useScratchFlag } from './EditorContext';
import { useDraft, useFieldActions, useFieldProject } from './fieldActions';
import { Button, IconButton, TextField } from './controls';

// The Details field of a `tagSet` (stage #5100, C3, decision 29; board 5): chips in the tag's color, each with an ✕,
// followed by an input. Typing filters the set's tags ignoring accents and case; "+ Create tag “…”" shows when no tag
// has exactly that name; "Configure tags…" opens the Tags tab of the set. Enter picks the first item and Backspace in
// the empty input removes the last chip. Any name becomes a tag: the tool never locks.

/** What the list under the input offers for a typed text. */
export interface TagMenu {
  /** The set's tags the annotation does not hold yet, whose name holds the text (accents and case ignored). */
  readonly tags: readonly Tag[];
  /** The name "+ Create tag" would create, when no tag of the set has exactly that name (case ignored). */
  readonly create: string | null;
}

const exactKey = (name: string): string => name.trim().toLowerCase();

export function tagMenu(
  setTags: readonly Tag[],
  held: readonly string[],
  text: string,
): TagMenu {
  const query = fold(text.trim());
  const tags = setTags.filter(
    (tag) => !held.includes(tag.id) && fold(tag.name).includes(query),
  );
  const name = text.trim();
  const exact = setTags.some((tag) => exactKey(tag.name) === exactKey(name));
  return { tags, create: name === '' || exact ? null : name };
}

interface TagSetFieldProps {
  readonly field: SpecTagSetField;
  readonly annotationId: string;
  readonly value: JsonValue | undefined;
  /** Accessible name of the field. */
  readonly label: string;
  readonly readOnly: boolean;
  readonly id?: string;
  readonly invalid?: boolean;
}

export function TagSetField({
  field,
  annotationId,
  value,
  label,
  readOnly,
  id,
  invalid = false,
}: TagSetFieldProps) {
  const { ui } = useEditor();
  const actions = useFieldActions();
  const project = useFieldProject();
  // The merge review's Edit offers only the tags that exist: no create row and no tag settings.
  const drafting = useDraft() !== null;
  const scratch = useScratchFlag();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  if (!project) return null;
  const setTags = tagsOfSet(project, field.set);
  const ids = isTagIdList(value) ? value : [];
  const chips = ids.map((tagId) => ({
    id: tagId,
    tag: setTags.find((tag) => tag.id === tagId),
  }));
  const found = tagMenu(setTags, ids, text);
  const menu = drafting ? { ...found, create: null } : found;
  const reset = () => {
    setText('');
    setOpen(false);
  };
  const assign = (tag: Tag) => {
    actions.assignTag(annotationId, field.key, tag.id);
    reset();
  };
  const create = (name: string) => {
    actions.createAndAssignTag(annotationId, field.key, name);
    reset();
  };
  const configure = () => {
    const type = projectIndex(project).annotations.get(annotationId)?.type;
    if (type) ui.configureTags.value = { type, set: field.set };
    reset();
  };
  const onEscape = (e: KeyboardEvent) => {
    // In a draft and in the Catalog Playground, Esc closes the list only; the next one cancels the edit (or closes
    // the Catalog).
    if ((drafting || scratch) && open) {
      e.preventDefault();
      e.stopPropagation();
    }
    setOpen(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = menu.tags[0];
      if (first) assign(first);
      else if (menu.create !== null) create(menu.create);
    } else if (e.key === 'Backspace' && text === '') {
      const last = ids.at(-1);
      if (last !== undefined) actions.unassignTag(annotationId, field.key, last);
    } else if (e.key === 'Escape') onEscape(e);
  };

  return (
    <div class="tag-field" role="group" aria-label={label}>
      <ul class="tag-chips">
        {chips.map(({ id: tagId, tag }) => (
          <li
            key={tagId}
            class={tag ? 'tag-chip' : 'tag-chip tag-chip-unknown'}
            data-tag={tagId}
            style={tag ? { '--tag-color': tag.color } : undefined}
          >
            <span class="tag-chip-name">{tag?.name ?? tagId}</span>
            {!readOnly && (
              <IconButton
                icon="close"
                size="sm"
                label={t('tags.remove', { name: tag?.name ?? tagId })}
                onClick={() => actions.unassignTag(annotationId, field.key, tagId)}
              />
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <div
          class="tag-input"
          onFocusOut={(e) => {
            // Its own options keep the list; a focus anywhere else closes it, so it covers no other field.
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
          }}
        >
          <TextField
            id={id}
            size="sm"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-label={label}
            invalid={invalid}
            placeholder={t(drafting ? 'tags.search' : 'tags.placeholder')}
            value={text}
            onInput={(e) => {
              setText(e.currentTarget.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
          />
          {open && (
            <div
              class="tag-options"
              role="listbox"
              aria-label={t('tags.options', { name: label })}
            >
              {menu.tags.map((tag) => (
                <Button
                  key={tag.id}
                  variant="ghost"
                  size="sm"
                  role="option"
                  aria-selected="false"
                  class="tag-option"
                  style={{ '--tag-color': tag.color }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => assign(tag)}
                >
                  <span class="tag-dot" aria-hidden="true" />
                  {tag.name}
                </Button>
              ))}
              {menu.create !== null && (
                <Button
                  variant="ghost"
                  size="sm"
                  role="option"
                  aria-selected="false"
                  class="tag-option tag-option-create"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => create(menu.create ?? '')}
                >
                  {t('tags.create', { name: menu.create })}
                </Button>
              )}
              <TagListFoot
                drafting={drafting}
                empty={menu.tags.length === 0}
                onConfigure={configure}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The last row of the list: the tag settings, or, in a draft, that nothing matches. */
function TagListFoot({
  drafting,
  empty,
  onConfigure,
}: {
  readonly drafting: boolean;
  readonly empty: boolean;
  readonly onConfigure: () => void;
}) {
  // The Catalog Playground's tags live in memory only: there is nothing to configure.
  const scratch = useScratchFlag();
  if (scratch) return null;
  if (drafting) {
    return empty ? <p class="muted tag-options-empty">{t('tags.noMatch')}</p> : null;
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      role="option"
      aria-selected="false"
      class="tag-option tag-option-configure"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onConfigure}
    >
      {t('tags.configure')}
    </Button>
  );
}
