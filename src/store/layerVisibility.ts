import { showAllLayers, showLayer, toggleLayerVisible, type EditorUi } from './ui';

// Visibility of the layers (stage #956, CE2; stage #3180 L2): the interface's (`ui.hiddenLayers`), the
// same in every perspective, since a perspective no longer hides layers. It is the only write
// path for components: Layers, List, panels and navigation go through here.

export interface LayerVisibility {
  /** The hidden layers in view: the interface's. */
  hidden(): ReadonlySet<string>;
  toggle(layerId: string): void;
  /** Removes the layer from the hidden ones; a layer already visible writes nothing. */
  show(layerId: string): void;
  showAll(): void;
}

export interface LayerVisibilityDeps {
  readonly ui: EditorUi;
}

export function createLayerVisibility(deps: LayerVisibilityDeps): LayerVisibility {
  const { ui } = deps;
  return {
    hidden: () => ui.hiddenLayers.value,
    toggle: (layerId) => toggleLayerVisible(ui, layerId),
    show: (layerId) => showLayer(ui, layerId),
    showAll: () => showAllLayers(ui),
  };
}
