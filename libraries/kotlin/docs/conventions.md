# Kotlin conventions

How Kotlin declarations are mapped and how they link to each other and to the markings of other layers. They hold for the eleven types of the library; each type's own document (`class.md`, `interface.md`…) says only what is specific to it.

## One marking per declaration

Each declaration of the code is one marking: a `class`, `data class`, `sealed class`, `enum class`, `value class`, `annotation class`, `object` or `data object` in the **Kotlin classes** layer, and an `interface`, `sealed interface` or `fun interface` in the **Kotlin interfaces** layer. Choose the type by the keyword and the modifiers of the declaration, not by what it is used for. **Name** is the simple name as in the code and **Package** the package; a nested declaration has no package, because it belongs to its outer declaration.

The members are not markings. The properties are the rows of **Properties**, the functions the rows of **Functions** and the supertypes the rows of **Supertypes**, all in the table fields of the declaration's own annotation.

## Links between declarations

Three places point from one declaration to another, through `ref` fields that accept the tag `kotlin-type`, which every **Name** carries:

- **Declared in** (`outer`): the outer declaration of a nested class, inner class or companion object. It is a link in the data: drawing the nested marking inside the outer one is only an optional visual tidy-up and does not replace the field. Empty means top-level.
- **Supertypes › Mapped type** (`typeRef`): the declaration that a supertype of the list stands for. **Type** holds the supertype as written in the code, with its type arguments (`Base<Int>`, `Parcelable`), and **Mapped type** the mapped marking, when there is one. A subtype is linked to its sealed class or interface this way: the subclasses are the declarations whose `supertypes` point to it. A supertype outside the project (a library type) keeps only the text.
- **Properties › Mapped type** (`typeRef`): the declaration that a property's type stands for. **Type** holds the type with its nullability and arguments (`String?`, `List<Address>`) and **Mapped type** the mapped marking. Any text is still valid in **Type**; the link is optional.

Choosing a mapped declaration in **Type** fills in **Mapped type** by itself (`linkedRef`).

## Properties as targets

Each row of **Properties** is itself a reference target, with the tags `data-field` and `kotlin-property`. A `ref` field of another layer or another specialization that accepts one of them points to the property (for example, the field of a screen that shows `User.email`, or a column of a table that stores it), so the link survives a rename of the marking.

## How an agent reads the links

The agent never has to search for a name. On any annotation, `refs` lists what it points to (its **Declared in**, the **Mapped type** of its supertypes and properties) and `backlinks` lists what points to it: the nested declarations, the subtypes and the markings of other layers that target one of its properties. Reading a sealed hierarchy is the `backlinks` of the sealed declaration; reading what a type is made of is its `refs`. The same two lists apply to a property row, which is the target of the references from other layers.

## Relations

A **Relation** is an arrow between two declarations. It is the one type of the library that applies to arrows: annotate the arrow (`create_arrow`, then the Relation annotation), not a card. Its **Kind** (`extends`, `implements`, `composition`, `aggregation`, `association` or `dependency`) picks the markers, the line and the color; the arrow's **name** is the label (`extends`, `implements`, `items · 1..*`, `uses`). The kinds, the direction and the naming are in [`relation.md`](relation.md).

- **The Kind is a modeling choice.** The person or the agent makes it: composition and aggregation are written the same way in Kotlin, so no field tells them apart.
- **A filled `typeRef` and a parameter type are only hints.** A `supertypes[].typeRef` hints `extends` or `implements`, a `properties[].typeRef` hints association, composition or aggregation, and the type of a function parameter hints a dependency. An agent may use them to propose arrows to the user (`create_arrow` with a `name`, then the Relation annotation); the tool never creates one.

## Drawing

The library draws each declaration as a card and follows the **drawing mode** of the project or of the container (**Drawing mode** in the app; `drawingMode` of `update_project` and `update_container` in the MCP). It has two modes, `light` and `dark`; with none chosen it draws `light`. The card is 240 units wide and as tall as its content, and a longer member wraps and makes the card taller.

A card has a 4 px accent bar at the top, a header (the annotations, a chip with the visibility, modality and kind words, the name, the package and the supertypes), one labeled section per table (`PROPERTIES`, `FUNCTIONS` and, in an enum class, `CONSTANTS`) and, when the **Description** is filled, a footer with the KDoc. Each part is drawn only when its field is filled. The annotation class keeps its `@Target` and `@Retention` line in the header. A property without a **Type** draws `val active`, with no colon.

The colors come from these tokens, which change with the mode:

| Token              | `light`   | `dark`    | Role                                                                                                                      |
| ------------------ | --------- | --------- | ------------------------------------------------------------------------------------------------------------------------- |
| `surface`          | `#F6F7FB` | `#0B0F17` | The page behind the cards. It is the suggested container background, and the Catalog frames and `render_catalog` read it. |
| `card`             | `#FFFFFF` | `#151B27` | The card fill.                                                                                                            |
| `card-border`      | `#E2E8F0` | `#263043` | The card's 1 px border.                                                                                                   |
| `ink`              | `#0F172A` | `#E8ECF4` | The name.                                                                                                                 |
| `body`             | `#1E293B` | `#C9D3E3` | The members and the supertypes.                                                                                           |
| `muted`            | `#64748B` | `#94A3B8` | The package, the KDoc and the annotation class's target line.                                                             |
| `soft`             | `#94A3B8` | `#64748B` | The section labels.                                                                                                       |
| `divider`          | `#EEF1F6` | `#222B3B` | The lines between sections.                                                                                               |
| `footer`           | `#F8FAFC` | `#111723` | The KDoc footer fill.                                                                                                     |
| `accent-class`     | `#7F52FF` | `#A98BFF` | The accent of the eight class and object types.                                                                           |
| `accent-interface` | `#E5484D` | `#FF7378` | The accent of `interface`, `sealed interface` and `fun interface`.                                                        |
| `shadow`           | `#0F172A` | `#000000` | The color of the two shadow layers.                                                                                       |

The shadow has two layers: a close one (`y` 1, `blur` 3, at 0.08 of `shadow`) and a wide one (`y` 8, `blur` 24, at 0.05). Members and supertypes use the built-in `font-mono`.
