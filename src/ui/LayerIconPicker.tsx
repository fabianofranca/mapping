import { t } from '../i18n';
import {
  layerIconRef,
  layerIconSources,
  type Layer,
  type LayerIconRef,
  type Project,
} from '../model';
import { useEditor } from './EditorContext';
import { IconGrid, type IconSection } from './IconPickerField';

interface LayerIconPickerProps {
  readonly project: Project;
  readonly layer: Layer;
  /** The picker is done (an icon or "None" was picked, or Esc). */
  readonly onDone: () => void;
}

/**
 * "Ícone…" of a free layer (stage #5127, decision 25): the grid of `IconPickerField` over one section per source
 * (each applied specialization's set, then each project pack), with "None" first. It opens where the color palette
 * opens. Picking sets the icon in one undo entry and closes; Esc closes without change.
 */
export function LayerIconPicker({ project, layer, onDone }: LayerIconPickerProps) {
  const { actions, derived } = useEditor();
  const catalog = derived.catalog.value;
  const sources = layerIconSources(project, catalog);
  const refs = new Map<string, LayerIconRef>();
  const sections: IconSection[] = sources.map((source) => {
    const id = 'spec' in source ? `spec:${source.spec}` : `pack:${source.pack}`;
    const prefix = `${id}:`;
    for (const name of Object.keys(source.set.icons)) {
      refs.set(
        prefix + name,
        'spec' in source ? { spec: source.spec, name } : { pack: source.pack, name },
      );
    }
    return {
      key: id,
      title:
        'spec' in source
          ? source.name
          : t('typed.iconPackSection', { name: source.name }),
      set: source.set,
      prefix,
      shown: '',
    };
  });
  const stored = layer.icon;
  const current = stored === undefined ? null : layerIconRef(project, catalog, layer);
  const value =
    current === null
      ? null
      : `${'spec' in current ? `spec:${current.spec}` : `pack:${current.pack}`}:${current.name}`;
  const dangling = stored !== undefined && current === null;
  return (
    <div
      class="layer-icon-picker"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onDone();
      }}
    >
      {dangling && (
        <p class="muted layer-icon-missing">
          {t('layer.iconNotFound', { name: stored.name })}
        </p>
      )}
      <IconGrid
        sections={sections}
        value={value}
        required={false}
        {...(sections.length === 0 ? { emptyText: t('layer.iconNoSources') } : {})}
        onPick={(picked) => {
          const ref = picked === null ? null : (refs.get(picked) ?? null);
          if (picked !== null && ref === null) return;
          if (actions.setLayerIcon(layer.id, ref).ok) onDone();
        }}
      />
    </div>
  );
}
