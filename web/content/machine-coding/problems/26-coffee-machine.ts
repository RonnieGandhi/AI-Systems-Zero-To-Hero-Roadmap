export const title = "Coffee Machine";
export const summary = "Design a coffee machine that brews base beverages and supports customizable add-ons (milk, sugar, syrup) with dynamic pricing.";
export const category = "Utility";
export const difficulty = 2;
export const keyFocus = "Decorator Pattern (Add-ons)";
export const content = `# Coffee Machine

## Problem statement

Design a coffee machine that brews base beverages and supports customizable add-ons (milk, sugar, syrup) with dynamic pricing.

## Core entities

- \`Beverage\` interface: \`getCost()\`, \`getDescription()\`
- Base beverages: \`Espresso\`, \`Americano\`, \`LongBlack\`
- Add-on decorators: \`MilkDecorator\`, \`SugarDecorator\`, \`VanillaDecorator\`
- \`CoffeeMachine\` accepting order and constructing the decorated beverage

## Key design decisions

- **Decorator pattern**: each add-on wraps a \`Beverage\` and adds cost + description incrementally
- Composition over inheritance: avoid combinatorial subclass explosion (EspressoWithMilkWithSugar etc.)
- Order is built as a chain of decorators resolved at price/description call time

## Critical interview points

- Multiple add-ons of the same type (double milk): decorator chain handles naturally
- Max add-ons: validate count limits in \`CoffeeMachine\` before building chain
- Inventory check: each add-on checks availability before being added to the chain

## Interview checklist

1. Define \`Beverage\` interface with cost and description
2. Implement base beverage classes
3. Implement one add-on decorator with wrapped delegation
4. Compose a double-milk latte to demonstrate chaining
5. Show price calculation as the chain resolves`;
