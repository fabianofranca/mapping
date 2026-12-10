import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import { place } from '../Popover';
import { Avatar } from '../people/Avatar';
import type { PickerGroup, PickerOption } from './pickerOptions';

// The `@` picker in the composer (stage Comments, CM5, decision 31): a floating list of grouped
// options (the People group first when the project has people, stage #4149 MN5; then "here"), anchored to the editor. The focus stays in the editor, which points to
// the active option via `aria-activedescendant`; here it only draws and chooses with the mouse.

/** Id of option `index` of list `listId` (the editor uses it in `aria-activedescendant`). */
export const optionId = (listId: string, index: number): string => `${listId}-${index}`;

interface CitePickerProps {
  readonly id: string;
  /** The editor: the list sits below it, at least as wide as it. */
  readonly anchor: HTMLElement | null;
  readonly options: readonly PickerOption[];
  readonly active: number;
  readonly onPick: (option: PickerOption) => void;
  readonly onClose: () => void;
}

interface Section {
  readonly group: PickerGroup;
  readonly items: readonly {
    readonly option: PickerOption;
    readonly index: number;
  }[];
}

/** The options, already in group order, in consecutive sections; keeps the global index. */
function sectionsOf(options: readonly PickerOption[]): Section[] {
  const sections: { group: PickerGroup; items: Section['items'][number][] }[] = [];
  options.forEach((option, index) => {
    const current = sections.at(-1);
    if (current?.group === option.group) current.items.push({ option, index });
    else sections.push({ group: option.group, items: [{ option, index }] });
  });
  return sections;
}

/** What a row shows: the label and the short path of an item, or the name (with the photo) and the email of a person. */
function rowOf(option: PickerOption) {
  if (option.kind === 'cite') {
    return {
      label: option.candidate.label,
      detail: option.candidate.detail,
      person: null,
    };
  }
  return {
    label: option.person.name,
    detail: option.person.email,
    person: option.person,
  };
}

export function CitePicker({
  id,
  anchor,
  options,
  active,
  onPick,
  onClose,
}: CitePickerProps) {
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!anchor || !el) return;
    el.style.minWidth = `${anchor.offsetWidth}px`;
    place(anchor, el, 'start');
    const follow = () => place(anchor, el, 'start');
    document.addEventListener('scroll', follow, true);
    globalThis.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('scroll', follow, true);
      globalThis.removeEventListener('resize', onClose);
    };
    // `onClose` only notifies the editor; the positioning depends on the list size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, options.length]);

  useLayoutEffect(() => {
    const option = panel.current?.querySelector('[aria-selected="true"]');
    if (option && 'scrollIntoView' in option) option.scrollIntoView({ block: 'nearest' });
  }, [active, options]);

  return (
    <div
      class="popover suggestions cite-picker"
      id={id}
      role="listbox"
      aria-label={t('citation.picker')}
      ref={panel}
      // Without taking the focus off the editor.
      onMouseDown={(e) => e.preventDefault()}
    >
      {sectionsOf(options).map((section) => {
        const headingId = `${id}-g-${section.group}`;
        return (
          <div key={section.group} role="group" aria-labelledby={headingId}>
            <div id={headingId} class="cite-picker-group" role="presentation">
              {t(`citation.group.${section.group}`)}
            </div>
            {section.items.map(({ option, index }) => {
              const row = rowOf(option);
              return (
                <div
                  key={index}
                  id={optionId(id, index)}
                  role="option"
                  aria-selected={index === active}
                  class="suggestion"
                  onClick={() => onPick(option)}
                >
                  {row.person && (
                    <Avatar
                      name={row.person.name}
                      initials={row.person.initials}
                      color={row.person.color}
                      photoUrl={row.person.photoUrl}
                      size="sm"
                    />
                  )}
                  <span class="suggestion-label">{row.label}</span>
                  {row.detail !== '' && (
                    <span class="suggestion-detail">{row.detail}</span>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
