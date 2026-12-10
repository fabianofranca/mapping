# Relation

A relation between two Kotlin declarations, drawn as an **arrow** from one card to the other. It is the only type of the library that applies to arrows: annotate the arrow, not a card.

## When to use

- To show how two declarations of the diagram relate: inheritance, implementation, ownership, reference or use.
- Name the arrow after the relation (see "Naming the label") and pick the **Kind**: it chooses the markers, the line and the color, so the arrows read the same way in every diagram.

## Direction

The arrow starts at its `from` end, on the subtype, the owner or the user, and ends at its `to` end, on the supertype or the target. So the triangle sits at the parent, the diamond at the whole and the open arrow at the thing that is used.

## The six kinds

| Kind          | Line   | Start marker     | End marker        | Color              | Kotlin example                                     |
| ------------- | ------ | ---------------- | ----------------- | ------------------ | -------------------------------------------------- |
| `extends`     | solid  | none             | `hollow-triangle` | `accent-interface` | `class Success<T> : Result<T>()`                   |
| `implements`  | dashed | none             | `hollow-triangle` | `accent-interface` | `class UserRepositoryImpl : UserRepository`        |
| `composition` | solid  | `diamond`        | `open-arrow`      | `accent-class`     | `class Order(val items: List<OrderItem>)`          |
| `aggregation` | solid  | `hollow-diamond` | `open-arrow`      | `accent-class`     | `class Team(val players: List<Player>)`            |
| `association` | solid  | `dot`            | `open-arrow`      | `muted`            | `class Invoice(val customer: Customer)`            |
| `dependency`  | dashed | `dot`            | `open-arrow`      | `muted`            | `fun pay(gateway: PaymentGateway) = gateway.pay()` |

The colors are the library's tokens and change with the drawing mode (`light` or `dark`). An arrow whose **Kind** is still empty draws the base look: a solid muted line with an open arrow.

### `extends`

The subtype inherits from a class. The arrow goes from the subclass to its parent class.

```kotlin
sealed class Result<out T>
class Success<T>(val value: T) : Result<T>()
```

### `implements`

A class implements an interface. The line is dashed.

```kotlin
interface UserRepository { fun find(id: Long): User? }
class UserRepositoryImpl : UserRepository { /* … */ }
```

### `composition`

The owner holds the part and controls its life: the part does not exist without the whole. The filled diamond sits at the owner.

```kotlin
class Order(val items: List<OrderItem>)
```

### `aggregation`

The whole holds parts that live on their own. The hollow diamond sits at the whole.

```kotlin
class Team(val players: List<Player>)
```

### `association`

A type keeps a reference to another one, with no ownership.

```kotlin
class Invoice(val customer: Customer)
```

### `dependency`

A type only uses another one: as a parameter, a return or a local variable. The line is dashed.

```kotlin
class CheckoutUseCase(private val gateway: PaymentGateway) {
    fun pay(order: Order) = gateway.charge(order.total)
}
```

## Naming the label

The label drawn on the arrow is the arrow's own **name**. Use these names:

- `extends` and `implements` for inheritance and implementation;
- `<member> · <multiplicity>` for the other relations that hold a member: `items · 1..*`, `players · 0..*`, `customer · 1`;
- `uses` for a dependency.

## What not to confuse

- **Composition × aggregation:** Kotlin writes both the same way (a property that holds the part). The difference is a modeling choice: who controls the life of the part.
- **Association × dependency:** the association is a held reference (a property); the dependency is a passing use (a parameter or a local).
