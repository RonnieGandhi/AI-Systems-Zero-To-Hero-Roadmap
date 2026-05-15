export const title = "Excel / Spreadsheet Engine";
export const summary = "Design an in-memory spreadsheet engine supporting cell value/formula assignment, reference resolution (`A1` style), dependency-ordered recalculation, and circular reference detection.";
export const category = "Productivity";
export const difficulty = 4;
export const keyFocus = "Dependency Graph, Cell Eval";
export const content = `# Excel / Spreadsheet Engine

## Problem statement

Design an in-memory spreadsheet engine supporting cell value/formula assignment, reference resolution (\`A1\` style), dependency-ordered recalculation, and circular reference detection.

## Core entities

- \`Cell\` with raw input (value or formula) and computed value
- \`FormulaParser\` building an AST with cell reference nodes
- \`DependencyGraph\` DAG: cell → cells it references
- \`Recalculator\` doing topological sort (Kahn's) to evaluate in dependency order
- \`CircularRefDetector\` using DFS to reject cyclic formulas before insertion

## Key design decisions

- On formula assignment: update DAG edges, check for cycles, topological-sort dirty subgraph, evaluate
- SUM/AVG/MIN/MAX over ranges: expand \`A1:B3\` to cell list before evaluation
- Error values: \`#REF!\` for invalid references, \`#CIRC!\` for circular dependency — propagate to dependents

## Critical interview points

- Incremental recalc: only re-evaluate cells downstream of the changed cell — not the entire sheet
- Multi-sheet references: \`Sheet2!A1\` requires inter-sheet dependency edges
- Formula cache: don't re-parse formula string on every recalc — cache parsed AST per cell

## Interview checklist

1. Build dependency DAG when formula is set
2. Cycle detection via DFS before accepting formula
3. Topological evaluation order via Kahn's BFS
4. Recalculate only dirty subgraph on cell change
5. Propagate \`#CIRC!\` / \`#REF!\` error values through dependent cells`;
