# Screen container in the model and viewer — [Não lançado] (épico `epic/screen-container`, PR #3946, MCP 0.97.0 unchanged, schema v29 unchanged)

## Adicionado

- Records opened with the epic; each phase adds its own item.
- **SC1 (#3933):** a screen is its own container in the model. `layoutScreen` passes `$container.width`, `$container.height` and `$container.<set>` to every sizing, weight, slot layout and instance (`Screen.classes`, `screenContainer`, `screenClasses`, `Library.containerClasses`); `screenFromSource` takes `classes` and `container: 'none'` (the Catalog preview and `validate_library` keep drawing without a container); `screenFromFormat` screens carry the classes their container has in the library's specialization. The screen JSON `formatVersion` stays 1 and gains the optional `classes` key.
- **SC2 (#3934):** the viewer draws with the screen's container. `ScreenRenderer` instantiates every instance with `screenContainer(screen)` and keeps the part each one read (`readContainer`); when `Screen.classes` or the size changes, only the mounted instances whose component reads the changed part are re-instantiated (the others keep their node). `createViewer`, `update` and the `<MappingViewer>` prop take `classes` (set id → class id, compared by content; a ready-made `screen` ignores it). `mapping-viewer` goes from 0.15.0 to 0.16.0.
