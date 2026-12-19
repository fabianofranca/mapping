import type { ComponentCatalog } from '../src/model/componentCatalog';
import { layerIconSources } from '../src/model/layerIcon';
import type { LayerIconRef, Project } from '../src/model/types';
import { ToolError } from './errors';

// The `icon` of `create_layer` and `update_layer` (stage #5127, LM2, decision 23): the source (an applied or loaded
// specialization's icon set, or a project pack) and the name must exist now, or the batch stops with `unknown-icon`.

/** Fails with `unknown-icon` unless the icon's source is applied/loaded (or a pack) and has the name. */
export function checkLayerIcon(
  p: Project,
  catalog: ComponentCatalog,
  icon: LayerIconRef,
): LayerIconRef {
  const sources = layerIconSources(p, catalog);
  const source = sources.find((s) =>
    'spec' in icon
      ? 'spec' in s && s.spec === icon.spec
      : 'pack' in s && s.pack === icon.pack,
  );
  const origin =
    'spec' in icon ? `specialization "${icon.spec}"` : `icon pack "${icon.pack}"`;
  if (source === undefined) {
    throw new ToolError(
      'unknown-icon',
      `the ${origin} is not applied or has no usable icon set`,
      {
        icon,
        hint: 'see `specializations` and `iconPacks` in get_project; a pack is created with `create_icon_pack` and a specialization applied with `apply_specialization` earlier in the batch',
      },
    );
  }
  if (!Object.hasOwn(source.set.icons, icon.name)) {
    throw new ToolError('unknown-icon', `the ${origin} has no icon "${icon.name}"`, {
      icon,
      hint: 'read the names in the icon set (`get_specialization`, or the pack file)',
    });
  }
  return icon;
}

/** The icon as the descriptions write it: `spec/name` or `pack:name`. */
export function iconText(icon: LayerIconRef): string {
  return 'spec' in icon ? `${icon.spec}/${icon.name}` : `${icon.pack}:${icon.name}`;
}
