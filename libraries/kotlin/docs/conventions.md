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
