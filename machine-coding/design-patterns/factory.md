# Factory Pattern

Category: Creational Design Pattern

Source reference:
- LLD-Prep-main/src/main/java/com/conceptcoding/creationalpatterns/factory

## Why this pattern matters

Factory is about separating object creation from object usage.

Without Factory:
- client code directly calls constructors,
- creation logic gets duplicated,
- adding a new type causes edits in many places.

With Factory:
- client asks for an abstraction,
- one place decides which concrete class to create,
- behavior can grow with less client churn.

## Problem statement

We need a system that can work with multiple shapes (Circle, Rectangle, Square).
The client should call `draw()` and `computeArea()` without caring about concrete construction details.

## Two variants implemented in this repo

### 1) Simple Factory

File walkthrough:
- Shape contract: `.../factory/Shape.java`
- Concrete implementations: `Circle.java`, `Rectangle.java`, `Square.java`
- Type enum: `ShapeType.java`
- Factory class: `.../factory/simplefactory/ShapeFactory.java`

How it works:
1. Client provides `ShapeType`.
2. `ShapeFactory.createShape(shapeType)` runs a switch.
3. It returns the matching concrete instance.

Pros:
- very easy to read,
- centralized creation.

Trade-off:
- the switch grows over time and can violate Open/Closed when adding many new families.

### 2) Factory Method

File walkthrough:
- Abstract creator: `.../factory/factorymethod/ShapeFactory.java`
- Concrete creators: `CircleCreator.java`, `RectangleCreator.java`, `SquareCreator.java`
- Client demo: `FactoryMethodDemo.java`

How it works:
1. Client decides the high-level type.
2. It picks a specific creator class.
3. Creator returns `Shape` via `createShape()`.

What this improves:
- creation responsibility moves to creator subclasses,
- easier to extend per-product creation behavior.

## End-to-end call flow in current code

Using `FactoryMethodDemo.java`:
1. select enum value (`ShapeType.SQUARE` etc.),
2. call helper `getShapeInstance(shapeType)`,
3. helper picks creator implementation,
4. creator returns concrete shape,
5. client invokes `draw()` and `computeArea()` via `Shape` interface.

This is the key interview point: client depends on `Shape`, not on `new Square()`.

## Design principles demonstrated

- Program to interface: `Shape`
- Single responsibility: construction logic isolated
- Open/Closed (partially): adding new product is localized to creators/factory routing

## Interview discussion points

1. When to choose Simple Factory vs Factory Method?
2. How does this compare with Abstract Factory?
3. What changes if shape construction needs dependency injection?
4. Where should input validation and error mapping live in production code?

## Practical improvements for production

- Replace null returns with explicit exceptions or Result types.
- Avoid giant switch in clients by introducing a creator registry map.
- Add unit tests for unknown enum handling.
- Add benchmark if object creation is on a hot path.

## Quick recap

This implementation is a clean baseline for interviews:
- Simple Factory shows central creation,
- Factory Method shows subtype-driven creation,
- both preserve a stable client-facing interface.
