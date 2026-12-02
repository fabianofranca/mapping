# Layers in Details — [Não lançado] (épico `epic/layers-in-details`)

## Pendências

- Phase L1 changes no component, token or icon: Specializations only loses the "at least one layer" notice.
- Phase L2: **New perspective** (`NewPerspectiveDialog`) loses its Layers list (the `Choice` group and its hint) and the dialog's texts stop mentioning layers (`perspective.new.intro`, `perspective.new.startHint`, `perspective.delete.goesBody`). The guide's layer chips become a legend (`span`, no button, no pressed state).
- Phase L4, Details (pending items for the design system):
  - the Annotations header's **"+" menu** (`AnnotationLayerMenu`): layers grouped by origin ("Free" first, then one group per specialization by name), each entry with the layer's dot, name and the note "has N"; **New layer…** turns the popover into a form (color dot with the `LayerPalette`, Name field, Create);
  - the **free layer card's ⋮** (Rename, Color…, Comment) and the inline rename in the card header; a specialization layer's card has no ⋮;
  - the **"No annotation."** line with the **Add annotation…** button in place of the cards;
  - the **collapsed geometry of a materialized marking**: Annotations first, then the Marking and Anchor sections, collapsed from the start (their own state keys).

Not written yet (the epic closing writes it).

## Ficou sem gravar

None yet.
