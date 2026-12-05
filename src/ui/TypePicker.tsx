import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  chooseTypes,
  type SpecAnnotationType,
  type SpecLayerGroup,
  type Style,
  type TypeChoiceSection,
} from '../model';
import { Button, TextField } from './controls';
import { Icon } from './icons';
import { TypeNoticeBadge } from './NoticeBadge';

interface TypePickerProps {
  readonly types: readonly SpecAnnotationType[];
  /** Declared groups of the layer: they become headers (docs/SPEC-FORMAT.md). */
  readonly groups?: readonly SpecLayerGroup[];
  /** Chooses the type, or "Type · Style" (stage #4147, decision 30) with the style as the second argument. */
  readonly onChoose: (type: SpecAnnotationType, style?: Style) => void;
  /** The styles of a type: each is listed under it as "Type · Style". Without it, only the types. */
  readonly stylesOf?: (type: SpecAnnotationType) => readonly Style[];
  /** Text of the empty list; without it, the generic notice `typed.noTypes`. */
  readonly emptyMessage?: string;
}

function TypeOption({
  type,
  style,
  onChoose,
}: {
  readonly type: SpecAnnotationType;
  readonly style?: Style;
  readonly onChoose: (type: SpecAnnotationType, style?: Style) => void;
}) {
  return (
    <Button
      class="type-option"
      onClick={() => (style === undefined ? onChoose(type) : onChoose(type, style))}
    >
      <span class="type-option-head">
        <strong>
          {style === undefined
            ? type.name
            : t('typed.typeStyle', { type: type.name, style: style.name })}
        </strong>
        {style === undefined && <TypeNoticeBadge type={type} />}
      </span>
      {style === undefined && type.description && (
        <small class="muted">{type.description}</small>
      )}
    </Button>
  );
}

function sectionTitle(section: TypeChoiceSection): string {
  return section.group?.name ?? t('typed.otherTypes');
}

function TypeSection({
  section,
  headers,
  stylesOf,
  onChoose,
}: {
  readonly section: TypeChoiceSection;
  readonly headers: boolean;
  readonly stylesOf?: (type: SpecAnnotationType) => readonly Style[];
  readonly onChoose: (type: SpecAnnotationType, style?: Style) => void;
}) {
  return (
    <section class="type-section">
      {headers && <h3 class="type-group-title">{sectionTitle(section)}</h3>}
      <div class="dialog-stack">
        {section.types.map((type) => (
          <Fragment key={type.id}>
            <TypeOption type={type} onChoose={onChoose} />
            {stylesOf?.(type).map((style) => (
              <TypeOption key={style.id} type={type} style={style} onChoose={onChoose} />
            ))}
          </Fragment>
        ))}
      </div>
    </section>
  );
}

/** Types of the layer, with search, groups and the description of each. */
export function TypePicker({
  types,
  groups,
  onChoose,
  stylesOf,
  emptyMessage,
}: TypePickerProps) {
  const [query, setQuery] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
  }, []);
  if (types.length === 0) return <p>{emptyMessage ?? t('typed.noTypes')}</p>;
  const choice = chooseTypes(types, groups, query);
  const label = t(choice.total === 1 ? 'typed.searchOneType' : 'typed.searchTypes', {
    count: choice.total,
  });
  return (
    <>
      <p class="muted">{t('typed.chooseTypeHint')}</p>
      <div class="type-search">
        <Icon name="search" />
        <TextField
          type="search"
          inputRef={field}
          value={query}
          aria-label={label}
          placeholder={label}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
      </div>
      {choice.matches === 0 ? (
        <p role="status" class="muted">
          {t('typed.noTypeMatch', { query: query.trim() })}
        </p>
      ) : (
        choice.sections.map((section) => (
          <TypeSection
            key={section.key}
            section={section}
            headers={choice.headers}
            stylesOf={stylesOf}
            onChoose={onChoose}
          />
        ))
      )}
    </>
  );
}
