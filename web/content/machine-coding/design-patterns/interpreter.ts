export const title = "Interpreter Pattern";
export const summary = "| | |";
export const content = `# Interpreter Pattern

| | |
|---|---|
| **Study time** | 5 min |
| **Interview weight** | Very Low — rarely standalone in LLD |
| **Appears in** | Expression evaluator, SQL parser, Rule engine, Config parser |

## What Problem It Solves

Given a language/grammar, interpret sentences in that language. Each grammar rule is represented as a class. The client builds an abstract syntax tree (AST) and evaluates it.

## 3-Minute Revision Card

- Interpreter = represent grammar rules as classes, evaluate by tree traversal
- TerminalExpression = leaf (a number, a variable). NonTerminalExpression = composite (AND, OR, PLUS).
- Each node has an \`interpret(context)\` method that returns the result for that subtree.
- Rare in standard LLD — only relevant for expression evaluators, rule engines, or simple DSL parsers.`;
