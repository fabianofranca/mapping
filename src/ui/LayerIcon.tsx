import { layerIconRef, layerIconSources, type Layer, type Project } from '../model';
import { useEditor } from './EditorContext';
import { IconGlyph } from './IconPickerField';

interface LayerIconProps {
  readonly project: Project;
  readonly layer: Layer;
}

/**
 * The layer's marker in the Details header (stage #5127, decision 24): its resolved icon as an inline SVG in the
 * layer color (`--layer-color`, monochrome), or today's `.layer-dot` when it has none (or the reference dangles).
 * LM4 and LM6 reuse it.
 */
export function LayerIcon({ project, layer }: LayerIconProps) {
  const { derived } = useEditor();
  const catalog = derived.catalog.value;
  const ref = layerIconRef(project, catalog, layer);
  if (ref !== null) {
    const source = layerIconSources(project, catalog).find((s) =>
      'spec' in ref
        ? 'spec' in s && s.spec === ref.spec
        : 'pack' in s && s.pack === ref.pack,
    );
    if (source !== undefined) {
      return <IconGlyph set={source.set} name={ref.name} mono class="layer-icon" />;
    }
  }
  return <span class="layer-dot" aria-hidden="true" />;
}
