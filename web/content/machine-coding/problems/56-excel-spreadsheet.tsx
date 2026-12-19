import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Excel / Spreadsheet Engine";
export const summary = "Design an in-memory spreadsheet engine supporting cell value/formula assignment, reference resolution (`A1` style), dependency-ordered recalculation, and circular reference detection.";
export const category = "Productivity";
export const difficulty = 4;
export const keyFocus = "Dependency Graph, Cell Eval";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.regex.*;

class Cell {

    private final String name;

    private String rawInput;

    // Either Double OR String error code
    private Object computedValue;

    // Cells THIS cell depends on
    private final Set<String> dependencies = new HashSet<>();

    // Cells depending on THIS cell
    private final Set<String> dependents = new HashSet<>();

    public Cell(String name) {
        this.name = name;
        this.rawInput = "";
        this.computedValue = 0.0;
    }

    public String getName() {
        return name;
    }

    public String getRawInput() {
        return rawInput;
    }

    public void setRawInput(String rawInput) {
        this.rawInput = rawInput;
    }

    public Object getComputedValue() {
        return computedValue;
    }

    public void setComputedValue(Object computedValue) {
        this.computedValue = computedValue;
    }

    public Set<String> getDependencies() {
        return dependencies;
    }

    public Set<String> getDependents() {
        return dependents;
    }
}

class Spreadsheet {

    private final Map<String, Cell> cells = new HashMap<>();

    private final ReentrantReadWriteLock rwLock =
        new ReentrantReadWriteLock();

    public Cell getOrCreateCell(String name) {
        return cells.computeIfAbsent(name, Cell::new);
    }

    public void setCell(String name, String input) throws Exception {

        rwLock.writeLock().lock();

        try {

            Cell cell = getOrCreateCell(name);

            Set<String> oldDeps =
                new HashSet<>(cell.getDependencies());

            Set<String> newDeps =
                parseDependencies(input);

            // TEMPORARILY update deps for cycle check
            cell.getDependencies().clear();
            cell.getDependencies().addAll(newDeps);

            if (hasCycle(name)) {

                // revert
                cell.getDependencies().clear();
                cell.getDependencies().addAll(oldDeps);

                throw new IllegalArgumentException(
                    "Circular dependency detected for cell: " + name
                );
            }

            // cleanup old relationships
            for (String oldDep : oldDeps) {

                if (!newDeps.contains(oldDep)) {

                    Cell depCell = cells.get(oldDep);

                    if (depCell != null) {
                        depCell.getDependents().remove(name);
                    }
                }
            }

            // add new relationships
            for (String newDep : newDeps) {

                if (!oldDeps.contains(newDep)) {

                    getOrCreateCell(newDep)
                        .getDependents()
                        .add(name);
                }
            }

            cell.setRawInput(input);

            recalculate(name);

        } finally {

            rwLock.writeLock().unlock();
        }
    }

    public Object getCellValue(String name) {

        rwLock.readLock().lock();

        try {

            Cell cell = cells.get(name);

            if (cell == null) {
                return 0.0;
            }

            return cell.getComputedValue();

        } finally {

            rwLock.readLock().unlock();
        }
    }

    // ─────────────────────────────────────────────────────────────

    private Set<String> parseDependencies(String input) {

        Set<String> deps = new HashSet<>();

        if (input == null || !input.startsWith("=")) {
            return deps;
        }

        Pattern rangePattern =
            Pattern.compile("([A-Z]+[0-9]+):([A-Z]+[0-9]+)");

        Matcher rangeMatcher =
            rangePattern.matcher(input);

        while (rangeMatcher.find()) {

            deps.addAll(
                expandRange(
                    rangeMatcher.group(1),
                    rangeMatcher.group(2)
                )
            );
        }

        Pattern cellPattern =
            Pattern.compile("\\\\b([A-Z]+[0-9]+)\\\\b");

        Matcher cellMatcher =
            cellPattern.matcher(
                input.replaceAll(
                    "([A-Z]+[0-9]+):([A-Z]+[0-9]+)",
                    ""
                )
            );

        while (cellMatcher.find()) {

            deps.add(cellMatcher.group(1));
        }

        return deps;
    }

    private List<String> expandRange(String start, String end) {

        List<String> list = new ArrayList<>();

        String startColStr =
            start.replaceAll("[0-9]", "");

        String endColStr =
            end.replaceAll("[0-9]", "");

        int startRow =
            Integer.parseInt(
                start.replaceAll("[A-Z]", "")
            );

        int endRow =
            Integer.parseInt(
                end.replaceAll("[A-Z]", "")
            );

        int startCol =
            columnToNumber(startColStr);

        int endCol =
            columnToNumber(endColStr);

        int minCol = Math.min(startCol, endCol);
        int maxCol = Math.max(startCol, endCol);

        int minRow = Math.min(startRow, endRow);
        int maxRow = Math.max(startRow, endRow);

        for (int col = minCol; col <= maxCol; col++) {

            String colName = numberToColumn(col);

            for (int row = minRow; row <= maxRow; row++) {

                list.add(colName + row);
            }
        }

        return list;
    }

    private int columnToNumber(String col) {

        int result = 0;

        for (int i = 0; i < col.length(); i++) {

            result =
                result * 26 +
                (col.charAt(i) - 'A' + 1);
        }

        return result;
    }

    private String numberToColumn(int num) {

        StringBuilder sb = new StringBuilder();

        while (num > 0) {

            num--;

            sb.append(
                (char) ('A' + (num % 26))
            );

            num /= 26;
        }

        return sb.reverse().toString();
    }

    // ─────────────────────────────────────────────────────────────

    private boolean hasCycle(String startCell) {

        Set<String> visited = new HashSet<>();

        Set<String> stack = new HashSet<>();

        return dfsCheck(startCell, visited, stack);
    }

    private boolean dfsCheck(
        String curr,
        Set<String> visited,
        Set<String> stack
    ) {

        if (stack.contains(curr)) {
            return true;
        }

        if (visited.contains(curr)) {
            return false;
        }

        visited.add(curr);

        stack.add(curr);

        Cell cell = cells.get(curr);

        if (cell != null) {

            for (String dep : cell.getDependencies()) {

                if (dfsCheck(dep, visited, stack)) {
                    return true;
                }
            }
        }

        stack.remove(curr);

        return false;
    }

    // ─────────────────────────────────────────────────────────────

    private void recalculate(String startCell) {

        List<String> order =
            getTopologicalOrder(startCell);

        for (String cellName : order) {

            evaluateCell(cells.get(cellName));
        }
    }

    private List<String> getTopologicalOrder(String start) {

        List<String> order = new ArrayList<>();

        Set<String> visited = new HashSet<>();

        dfsTopologicalSort(start, visited, order);

        // reversed post-order: every cell lands before all of its consumers
        Collections.reverse(order);

        return order;
    }

    private void dfsTopologicalSort(
        String curr,
        Set<String> visited,
        List<String> order
    ) {

        visited.add(curr);

        Cell cell = cells.get(curr);

        if (cell != null) {

            for (String dep : cell.getDependents()) {

                if (!visited.contains(dep)) {

                    dfsTopologicalSort(
                        dep,
                        visited,
                        order
                    );
                }
            }
        }

        order.add(curr); // post-order: add AFTER all dependents
    }

    // ─────────────────────────────────────────────────────────────

    private void evaluateCell(Cell cell) {

        String input = cell.getRawInput();

        if (input == null || input.isEmpty()) {

            cell.setComputedValue(0.0);

            return;
        }

        // RAW VALUE
        if (!input.startsWith("=")) {

            try {

                cell.setComputedValue(
                    Double.parseDouble(input)
                );

            } catch (NumberFormatException e) {

                cell.setComputedValue("#VAL!");
            }

            return;
        }

        // FORMULA
        String formula =
            input.substring(1).trim();

        try {

            // SUM(A1:C5)
            if (formula.startsWith("SUM(")) {

                String range =
                    formula.substring(
                        4,
                        formula.length() - 1
                    );

                String[] parts =
                    range.split(":");

                List<String> rangeCells =
                    expandRange(parts[0], parts[1]);

                double sum = 0;

                for (String rc : rangeCells) {

                    Object val = getCellValue(rc);

                    if (val instanceof String) {

                        cell.setComputedValue(val);

                        return;
                    }

                    sum += (Double) val;
                }

                cell.setComputedValue(sum);

            } else {

                // A1+B1+10

                String[] parts =
                    formula.split("\\\\+");

                double sum = 0;

                for (String part : parts) {

                    part = part.trim();

                    if (
                        part.matches("[A-Z]+[0-9]+")
                    ) {

                        Object val =
                            getCellValue(part);

                        if (val instanceof String) {

                            cell.setComputedValue(val);

                            return;
                        }

                        sum += (Double) val;

                    } else {

                        sum += Double.parseDouble(part);
                    }
                }

                cell.setComputedValue(sum);
            }

        } catch (Exception e) {

            cell.setComputedValue("#REF!");
        }
    }
}

// ─────────────────────────────────────────────────────────────

public class Main {

    public static void main(String[] args)
        throws Exception {

        System.out.println(
            "=== STARTING SPREADSHEET ENGINE DEMO ==="
        );

        Spreadsheet sheet =
            new Spreadsheet();

        // ─────────────────────────────────────────
        // BASIC VALUES
        // ─────────────────────────────────────────

        sheet.setCell("A1", "10");

        sheet.setCell("B1", "20");

        System.out.println(
            "A1: " + sheet.getCellValue("A1") +
            ", B1: " + sheet.getCellValue("B1")
        );

        // ─────────────────────────────────────────
        // SIMPLE FORMULA
        // ─────────────────────────────────────────

        sheet.setCell("C1", "=A1+B1");

        System.out.println(
            "Formula C1 (=A1+B1) resolved to: " +
            sheet.getCellValue("C1")
        );

        // ─────────────────────────────────────────
        // RANGE SUM
        // ─────────────────────────────────────────

        sheet.setCell("D1", "=SUM(A1:C1)");

        System.out.println(
            "Formula D1 (=SUM(A1:C1)) resolved to: " +
            sheet.getCellValue("D1")
        );

        // ─────────────────────────────────────────
        // CASCADE UPDATE
        // ─────────────────────────────────────────

        System.out.println(
            "\\n--- Changing cell A1 to 150 ---"
        );

        sheet.setCell("A1", "150");

        System.out.println(
            "C1 (expected 170): " +
            sheet.getCellValue("C1")
        );

        System.out.println(
            "D1 (expected 200): " +
            sheet.getCellValue("D1")
        );

        // ─────────────────────────────────────────
        // MULTI LETTER COLUMN TEST
        // ─────────────────────────────────────────

        sheet.setCell("AA1", "5");

        sheet.setCell("AB1", "15");

        sheet.setCell("AC1", "=AA1+AB1");

        System.out.println(
            "\\nAC1 (expected 20): " +
            sheet.getCellValue("AC1")
        );

        sheet.setCell("AD1", "=SUM(AA1:AC1)");

        System.out.println(
            "AD1 (expected 40): " +
            sheet.getCellValue("AD1")
        );

        // ─────────────────────────────────────────
        // CIRCULAR DEPENDENCY TEST
        // ─────────────────────────────────────────

        System.out.println(
            "\\n--- Attempting Circular Dependency ---"
        );

        try {

            sheet.setCell("C1", "=D1+10");

        } catch (IllegalArgumentException e) {

            System.out.println(
                "[REJECTED SUCCESSFULLY] " +
                e.getMessage()
            );
        }

        System.out.println(
            "C1 state after rejection: " +
            sheet.getCellValue("C1")
        );

        System.out.println(
            "\\n=== SIMULATION COMPLETE ==="
        );
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class Cell {
  public rawInput = "";
  public computedValue: number | string = 0;
  public readonly dependencies = new Set<string>(); // Cells this cell depends on
  public readonly dependents = new Set<string>();   // Cells that depend on this cell

  constructor(public readonly name: string) {}
}

export class Spreadsheet {
  private cells = new Map<string, Cell>();

  public getOrCreateCell(name: string): Cell {
    let cell = this.cells.get(name);
    if (!cell) {
      cell = new Cell(name);
      this.cells.set(name, cell);
    }
    return cell;
  }

  public setCell(name: string, input: string): void {
    const cell = this.getOrCreateCell(name);
    const oldDeps = new Set(cell.dependencies);
    const newDeps = this.parseDependencies(input);

    cell.dependencies.clear();
    for (const dep of newDeps) {
      cell.dependencies.add(dep);
    }

    if (this.hasCycle(name)) {
      cell.dependencies.clear();
      for (const dep of oldDeps) {
        cell.dependencies.add(dep);
      }
      throw new Error("Circular dependency detected for cell: " + name);
    }

    for (const oldDep of oldDeps) {
      if (!newDeps.has(oldDep)) {
        const depCell = this.cells.get(oldDep);
        if (depCell) depCell.dependents.delete(name);
      }
    }

    for (const newDep of newDeps) {
      if (!oldDeps.has(newDep)) {
        this.getOrCreateCell(newDep).dependents.add(name);
      }
    }

    cell.rawInput = input;
    this.recalculate(name);
  }

  public getCellValue(name: string): number | string {
    const cell = this.cells.get(name);
    if (!cell) return 0;
    return cell.computedValue;
  }

  private parseDependencies(input: string): Set<string> {
    const deps = new Set<string>();
    if (!input || !input.startsWith("=")) return deps;

    const rangeRegex = /([A-Z]+[0-9]+):([A-Z]+[0-9]+)/g;
    let match;
    while ((match = rangeRegex.exec(input)) !== null) {
      const expanded = this.expandRange(match[1], match[2]);
      for (const rCell of expanded) {
        deps.add(rCell);
      }
    }

    const formulaNoRanges = input.replace(/([A-Z]+[0-9]+):([A-Z]+[0-9]+)/g, "");
    const cellRegex = /\\b([A-Z]+[0-9]+)\\b/g;
    while ((match = cellRegex.exec(formulaNoRanges)) !== null) {
      deps.add(match[1]);
    }

    return deps;
  }

  // ─── FIX: helper methods to support multi-letter columns (AA, AB, ...) ────

  private columnToNumber(col: string): number {
    let result = 0;
    for (const ch of col) {
      result = result * 26 + (ch.charCodeAt(0) - 65 + 1); // 65 = 'A'
    }
    return result;
  }

  private numberToColumn(num: number): string {
    let result = '';
    while (num > 0) {
      num--;
      result = String.fromCharCode(65 + (num % 26)) + result; // 65 = 'A'
      num = Math.floor(num / 26);
    }
    return result;
  }

  // ─── FIX: expandRange now correctly handles multi-letter columns ──────────

  private expandRange(start: string, end: string): string[] {
    const list: string[] = [];
    const startMatch = start.match(/^([A-Z]+)([0-9]+)$/);
    const endMatch = end.match(/^([A-Z]+)([0-9]+)$/);
    if (!startMatch || !endMatch) return list;

    const startCol = this.columnToNumber(startMatch[1]);
    const startRow = parseInt(startMatch[2], 10);
    const endCol = this.columnToNumber(endMatch[1]);
    const endRow = parseInt(endMatch[2], 10);

    const minCol = Math.min(startCol, endCol);
    const maxCol = Math.max(startCol, endCol);
    const minRow = Math.min(startRow, endRow);
    const maxRow = Math.max(startRow, endRow);

    for (let col = minCol; col <= maxCol; col++) {
      for (let row = minRow; row <= maxRow; row++) {
        list.push(this.numberToColumn(col) + row);
      }
    }
    return list;
  }

  private hasCycle(startCell: string): boolean {
    const visited = new Set<string>();
    const stack = new Set<string>();
    return this.dfsCheck(startCell, visited, stack);
  }

  private dfsCheck(curr: string, visited: Set<string>, stack: Set<string>): boolean {
    if (stack.has(curr)) return true;
    if (visited.has(curr)) return false;

    visited.add(curr);
    stack.add(curr);

    const cell = this.cells.get(curr);
    if (cell) {
      for (const dep of cell.dependencies) {
        if (this.dfsCheck(dep, visited, stack)) return true;
      }
    }

    stack.delete(curr);
    return false;
  }

  private recalculate(startCell: string): void {
    const order = this.getTopologicalOrder(startCell);
    for (const cellName of order) {
      const cell = this.cells.get(cellName);
      if (cell) {
        this.evaluateCell(cell);
      }
    }
  }

  // ─── FIX: removed embedded Java code; replaced with correct TypeScript ────

  private getTopologicalOrder(start: string): string[] {
    const order: string[] = [];
    const visited = new Set<string>();
    this.dfsTopologicalSort(start, visited, order);
    // reversed post-order: every cell lands before all of its consumers
    return order.reverse();
  }

  private dfsTopologicalSort(curr: string, visited: Set<string>, order: string[]): void {
    visited.add(curr);
    const cell = this.cells.get(curr);
    if (cell) {
      for (const dep of cell.dependents) {
        if (!visited.has(dep)) {
          this.dfsTopologicalSort(dep, visited, order);
        }
      }
    }
    order.push(curr); // post-order: push AFTER all dependents
  }

  private evaluateCell(cell: Cell): void {
    const input = cell.rawInput;
    if (!input) {
      cell.computedValue = 0;
      return;
    }
    if (!input.startsWith("=")) {
      const val = parseFloat(input);
      if (isNaN(val)) {
        cell.computedValue = "#VAL!";
      } else {
        cell.computedValue = val;
      }
      return;
    }

    const formula = input.substring(1).trim();
    try {
      if (formula.startsWith("SUM(")) {
        const range = formula.substring(4, formula.length - 1);
        const parts = range.split(":");
        const rangeCells = this.expandRange(parts[0], parts[1]);
        let sum = 0;
        for (const rc of rangeCells) {
          const val = this.getCellValue(rc);
          if (typeof val === "string") {
            cell.computedValue = val;
            return;
          }
          sum += val;
        }
        cell.computedValue = sum;
      } else {
        const parts = formula.split("+");
        let sum = 0;
        for (let part of parts) {
          part = part.trim();
          if (part.match(/^[A-Z]+[0-9]+$/)) {
            const val = this.getCellValue(part);
            if (typeof val === "string") {
              cell.computedValue = val;
              return;
            }
            sum += val;
          } else {
            const num = parseFloat(part);
            if (isNaN(num)) {
              cell.computedValue = "#REF!";
              return;
            }
            sum += num;
          }
        }
        cell.computedValue = sum;
      }
    } catch (e) {
      cell.computedValue = "#REF!";
    }
  }
}

// Runnable test runner for TS
export function runSpreadsheetSimulation() {
  console.log("=== TS SPREADSHEET ENGINE RUN ===");
  const sheet = new Spreadsheet();
  sheet.setCell("A1", "5");
  sheet.setCell("A2", "15");
  sheet.setCell("A3", "=A1+A2");
  sheet.setCell("B1", "=SUM(A1:A3)");

  console.log("A3 computed value (expected 20): " + sheet.getCellValue("A3"));
  console.log("B1 range sum computed value (expected 40): " + sheet.getCellValue("B1"));

  // cascade modification
  sheet.setCell("A1", "10");
  console.log("Updated B1 after A1=10 (expected 10+15+25 = 50): " + sheet.getCellValue("B1"));
  console.log("=== TS SIMULATION RUN COMPLETE ===");
}


// Run the demo (directly executable).
runSpreadsheetSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import re
import threading

class Cell:
    def __init__(self, name: str):
        self.name = name
        self.raw_input = ""
        self.computed_value = 0.0
        self.dependencies = set()
        self.dependents = set()

class Spreadsheet:
    def __init__(self):
        self.cells = {}
        self.lock = threading.RLock()

    def get_or_create_cell(self, name: str) -> Cell:
        with self.lock:
            if name not in self.cells:
                self.cells[name] = Cell(name)
            return self.cells[name]

    def set_cell(self, name: str, input_str: str):
        with self.lock:
            cell = self.get_or_create_cell(name)
            old_deps = set(cell.dependencies)
            new_deps = self._parse_dependencies(input_str)

            cell.dependencies = new_deps
            if self._has_cycle(name):
                cell.dependencies = old_deps
                raise ValueError(f"Circular dependency detected for cell: {name}")

            for old_dep in old_deps:
                if old_dep not in new_deps:
                    dep_cell = self.cells.get(old_dep)
                    if dep_cell:
                        dep_cell.dependents.discard(name)

            for new_dep in new_deps:
                if new_dep not in old_deps:
                    self.get_or_create_cell(new_dep).dependents.add(name)

            cell.raw_input = input_str
            self._recalculate(name)

    def get_cell_value(self, name: str):
        with self.lock:
            cell = self.cells.get(name)
            if not cell:
                return 0.0
            return cell.computed_value

    def _parse_dependencies(self, input_str: str) -> set:
        deps = set()
        if not input_str or not input_str.startswith("="):
            return deps

        ranges = re.findall(r"([A-Z]+[0-9]+):([A-Z]+[0-9]+)", input_str)
        for r_start, r_end in ranges:
            expanded = self._expand_range(r_start, r_end)
            deps.update(expanded)

        formula_no_ranges = re.sub(r"([A-Z]+[0-9]+):([A-Z]+[0-9]+)", "", input_str)
        single_cells = re.findall(r"\\b([A-Z]+[0-9]+)\\b", formula_no_ranges)
        deps.update(single_cells)

        return deps

    # ─── FIX: helper methods to support multi-letter columns (AA, AB, ...) ────

    def _col_to_num(self, col: str) -> int:
        result = 0
        for ch in col:
            result = result * 26 + (ord(ch) - ord('A') + 1)
        return result

    def _num_to_col(self, num: int) -> str:
        result = ""
        while num > 0:
            num -= 1
            result = chr(ord('A') + (num % 26)) + result
            num //= 26
        return result

    # ─── FIX: _expand_range now correctly handles multi-letter columns ─────────

    def _expand_range(self, start: str, end: str) -> list:
        m_start = re.match(r'([A-Z]+)([0-9]+)', start)
        m_end = re.match(r'([A-Z]+)([0-9]+)', end)
        start_col = self._col_to_num(m_start.group(1))
        start_row = int(m_start.group(2))
        end_col = self._col_to_num(m_end.group(1))
        end_row = int(m_end.group(2))

        min_col, max_col = min(start_col, end_col), max(start_col, end_col)
        min_row, max_row = min(start_row, end_row), max(start_row, end_row)

        return [
            self._num_to_col(col) + str(row)
            for col in range(min_col, max_col + 1)
            for row in range(min_row, max_row + 1)
        ]

    def _has_cycle(self, start_cell: str) -> bool:
        visited = set()
        stack = set()
        return self._dfs_check(start_cell, visited, stack)

    def _dfs_check(self, curr: str, visited: set, stack: set) -> bool:
        if curr in stack:
            return True
        if curr in visited:
            return False

        visited.add(curr)
        stack.add(curr)

        cell = self.cells.get(curr)
        if cell:
            for dep in cell.dependencies:
                if self._dfs_check(dep, visited, stack):
                    return True

        stack.remove(curr)
        return False

    def _recalculate(self, start_cell: str):
        order = self._get_topological_order(start_cell)
        for cell_name in order:
            self._evaluate_cell(self.cells[cell_name])

    def _get_topological_order(self, start: str) -> list:
        order = []
        visited = set()
        self._dfs_topological_sort(start, visited, order)
        # reversed post-order: every cell lands before all of its consumers
        order.reverse()
        return order

    def _dfs_topological_sort(self, curr: str, visited: set, order: list):
        visited.add(curr)
        cell = self.cells.get(curr)
        if cell:
            for dep in cell.dependents:
                if dep not in visited:
                    self._dfs_topological_sort(dep, visited, order)
        order.append(curr)  # post-order: append AFTER all dependents

    def _evaluate_cell(self, cell: Cell):
        input_str = cell.raw_input
        if not input_str:
            cell.computed_value = 0.0
            return
        if not input_str.startswith("="):
            try:
                cell.computed_value = float(input_str)
            except ValueError:
                cell.computed_value = "#VAL!"
            return

        formula = input_str[1:].strip()
        try:
            if formula.startswith("SUM("):
                range_str = formula[4:-1]
                parts = range_str.split(":")
                range_cells = self._expand_range(parts[0], parts[1])
                total = 0.0
                for rc in range_cells:
                    val = self.get_cell_value(rc)
                    if isinstance(val, str):
                        cell.computed_value = val
                        return
                    total += val
                cell.computed_value = total
            else:
                parts = formula.split("+")
                total = 0.0
                for part in parts:
                    part = part.strip()
                    if re.match(r"^[A-Z]+[0-9]+$", part):
                        val = self.get_cell_value(part)
                        if isinstance(val, str):
                            cell.computed_value = val
                            return
                        total += val
                    else:
                        total += float(part)
                cell.computed_value = total
        except Exception:
            cell.computed_value = "#REF!"

if __name__ == "__main__":
    print("=== STARTING PYTHON SPREADSHEET SIMULATION ===")
    sheet = Spreadsheet()
    sheet.set_cell("X1", "100")
    sheet.set_cell("X2", "200")
    sheet.set_cell("Y1", "=X1+X2")
    sheet.set_cell("Z1", "=SUM(X1:Y1)")

    print(f"Y1 (=X1+X2) resolves to: {sheet.get_cell_value('Y1')}")
    print(f"Z1 range SUM resolves to: {sheet.get_cell_value('Z1')}")

    try:
        sheet.set_cell("X1", "=Z1+5")
    except ValueError as ex:
        print(f"[REJECTED] Circular reference check: {ex}")

    print(f"Verified X1 is still: {sheet.get_cell_value('X1')}")
    print("=== SIMULATION RUN COMPLETE ===")
`;

export const content: ProblemContent = {
  slug: "56-excel-spreadsheet",
  quickCard: {
    kind: "lld",
    entities: [
      "Spreadsheet",
      "Cell",
    ],
    patterns: [
      { pattern: "Interpreter", where: "`evaluateCell()` parses `A1` references, `A1:B3` ranges and `+` terms from the formula text and evaluates `=` formulas such as `SUM`." },
      { pattern: "Observer", where: "A `Cell`'s `dependents` set is its subscriber list, and `recalculate()` walks it to refresh every consumer." },
    ],
    keyIdea: "Each `Cell` keeps two edge sets, `dependencies` for its inputs and `dependents` for its consumers. Cycle checks walk dependencies. Recalculation walks only the edited cell's dependents in reversed post-order, so each cell follows its inputs. Errors travel as values.",
    hazard: "A formula that creates a cycle. `setCell()` installs the new dependencies as a trial set, runs stack-colored DFS, and on a back edge restores the old set and rejects. In Java writes take the write lock and reads share the read lock.",
    extensions: [
      "Recalculate only cells whose inputs actually changed value, so an edit that leaves a result unchanged stops the cascade early.",
      "Add `AVERAGE`, `MIN` and `MAX` beside `SUM`, reusing the same expanded range cells.",
      "Lock per topological path instead of one `rwLock` so very large sheets accept parallel edits.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "How do you add a new function like AVERAGE or MAX without turning evaluateCell into a long if chain?",
        answer: "Today evaluateCell checks formula.startsWith(\"SUM(\") and otherwise splits on plus. The dependency side needs no change because parseDependencies already expands any A1:B3 range into cells. Only evaluation changes. I would pull the SUM branch into a small map from function name to a reducer over the expanded range values, and keep the error short circuit in one place. The cost is a second parsing step for the function name. The failure mode is AVERAGE over an empty or error range, which must return an error value, not divide by zero.",
        level: "senior",
      },
      {
        question: "Why does setCell install the new dependencies before running hasCycle, and what happens if the check fails halfway?",
        answer: "hasCycle walks the dependencies edges, so the new edges must exist for the walk to see a loop. setCell copies oldDeps, clears and refills cell.getDependencies(), then runs dfsCheck from the edited cell. On a back edge it restores oldDeps and throws before touching dependents or rawInput. So a rejected edit leaves the sheet unchanged. One small leak is that getOrCreateCell may already have created empty cells while parsing, but those hold no edges and read as 0.0.",
        level: "senior",
      },
      {
        question: "Two threads call setCell on different cells at the same time, and a third calls getCellValue. What does each see?",
        answer: "In Java the setCell calls queue on the write lock, so each trial install, relink and recalculate runs alone. The reader takes the read lock, so it waits until the current edit finishes and never sees a half recomputed cone. Inside the edit, evaluateCell calls getCellValue, which re-takes the read lock while the writer holds the write lock. ReentrantReadWriteLock allows that. The miss is public getOrCreateCell, which is unlocked and would corrupt the HashMap if an outside thread called it.",
        level: "senior",
      },
      {
        question: "How would you test the cascade and the cycle rejection deterministically?",
        answer: "There is no clock or randomness here, so tests are plain. Set A1 to 10, C1 to =A1+B1 and D1 to =SUM(A1:C1), then change A1 and assert C1 and D1 in one call, which proves reversed post order. For the cycle, set C1 to =D1+10 and expect IllegalArgumentException, then assert C1 still returns its old value and D1 still sums correctly. Also test a diamond where one cell feeds two cells that feed a third, because a wrong order shows up as a stale value there.",
        level: "senior",
      },
      {
        question: "A 100000 cell sheet where one edit fans out to 50000 dependents is slow. Where does the design break and what do you change?",
        answer: "Everything runs under one write lock, so a long recalculate blocks every reader and every other edit. The recursive dfsTopologicalSort can also overflow the stack on a long dependency chain. First I would make the sort iterative. Then I would stop the cascade early when a recomputed computedValue equals the old one, which is the first extension on the card. Past that, I would split locks by connected component of the graph, at the cost of needing a way to merge components when a new formula links two of them.",
        level: "staff",
      },
      {
        question: "Why is the evaluator a string interpreter and not a parsed expression tree, and when does that stop working?",
        answer: "For SUM and plus only, splitting on plus and matching [A-Z]+[0-9]+ is the smallest thing that works. It breaks as soon as you add minus, multiply, parentheses or nested calls like SUM(A1:A3)+B1. Then evaluateCell would mis-split and silently return #REF!. The fix is to parse once in setCell into an expression tree, store it on Cell, and make parseDependencies walk that tree. That removes the regex that strips ranges, and evaluation stops re-parsing text on every cascade. The cost is a real tokenizer and a parse error path.",
        level: "staff",
      },
      {
        question: "The sheet becomes a shared service with many processes editing it. What no longer holds, and what would you build?",
        answer: "The rwLock and the in memory cells map only protect one JVM. With many processes, two edits can each pass hasCycle against their own view and together create a loop, such as A1 set to =B1 on one node and B1 set to =A1 on another. You need one owner per sheet, so route all edits for a sheet to a single writer by sheet id, or use versioned writes with a compare and swap on the dependency graph. Readers can then use replicas, accepting a short stale window after each edit.",
        level: "staff",
      },
    ],
  },
  title: "Excel / Spreadsheet Engine",
  order: 56,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Dynamic Formula Resolution</strong>: Evaluating raw strings starting with <code>=</code> supporting coordinate addition and functions (e.g. <code>SUM</code>).</li>
              <li><strong>Cell Reference Ranges</strong>: Expanding rectangular grid bounding coordinates like <code>A1:B3</code> to discrete coordinate sequences during dependency evaluation.</li>
              <li><strong>Strict Circular Reference Blocking</strong>: Intercepting circular loops via DFS checking before allowing any formula insertion.</li>
              <li><strong>Sub-Graph Incremental Recalculation</strong>: Minimizing overhead by only re-evaluating cells downstream from modified dependencies.</li>
              <li><strong>Error Cascade Propagation</strong>: Instantly bubbling standard spreadsheet error conditions like <code>#VAL!</code> or <code>#REF!</code> to all dependent downstream cell configurations.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Advanced Math Functions</strong>: Parsing external trigonometry modules, complex statistics formulas, or multi-argument logical operators (e.g. IF/VLOOKUP).</li>
              <li><strong>Physical Rendering Graphics</strong>: Canvas/WebGl layouts, cell border rendering, custom fonts, or CSV/XLSX file format encoders.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The spreadsheet owns a map of cells, and each cell tracks two edge sets: the cells it reads from and the cells that read from it. These two directions are the backbone of both cycle detection and cascading recalculation. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Excel / Spreadsheet Engine  ·  UML Class Diagram
================================================================================================================

          ┌─────────────────────────────────────────────────────┐
          │                     Spreadsheet                     │
          ├─────────────────────────────────────────────────────┤
          │ - cells: Map<String, Cell>                          │
          │ - rwLock: ReentrantReadWriteLock                    │
          ├─────────────────────────────────────────────────────┤
          │ + setCell(name, input)  «AHA cycle-check + recalc»  │
          │ + getCellValue(name)                                │
          │ - hasCycle(start)  - recalculate(start)             │
          │ - getTopologicalOrder(start)                        │
          └──────────────────────────┬──────────────────────────┘
                                     │
                  ┌──────────────────┴──────────────────┐
                  │ owns (map)                          │ evaluates to
                  ▼                                     ▼
  ┌──────────────────────────────┐          ┌───────────────────────┐
  │             Cell             │          │   «number | error»    │
  ├──────────────────────────────┤          │     ComputedValue     │
  │ - name: String               │          ├───────────────────────┤
  │ - rawInput: String           │          │ Double                │
  │ - computedValue: Object      │          │ #VAL!  #REF!          │
  │ - dependencies: Set<String>  │          └───────────────────────┘
  │ - dependents: Set<String>    │
  └──────────────────────────────┘

  Cell ── references ──▶ Cell (dependencies: inputs, scanned for cycles)
  Cell ── propagates ──▶ Cell (dependents: consumers, drive cascading recalc)

  AHA: an edit installs a TRIAL dependency set, then stack-colored DFS rejects back edges and rolls
  back untouched. Recalc walks ONLY the dependents cone in reversed post-order so inputs precede
  consumers, and an error value short-circuits downstream, tainting exactly its cone and nothing else.

  Legend:   ──▶ owns/evaluates    references=inputs    propagates=consumers
`} />
          <ul>
            <li><strong>Cell</strong>: Represents a coordinate container holding raw input, a resolved computed number or error string, and its two dependency edge sets.</li>
            <li><strong>Spreadsheet</strong>: Map container managing active coordinates, building topological orderings, and orchestrating evaluations.</li>
            <li><strong>Two directed edge sets</strong>: <code>dependencies</code> points at inputs for cycle checks, while <code>dependents</code> points at consumers for cascading recalculation.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>The engine is small, so both patterns appear in a lightweight form rather than as separate classes.</p>
          <ul>
            <li><strong>Interpreter Pattern</strong>: <code>evaluateCell()</code> interprets the formula text directly. It recognizes cell references, <code>A1:B3</code> ranges, <code>+</code> terms and <code>SUM</code> with string matching instead of an expression tree.</li>
            <li><strong>Observer Pattern</strong>: A cell&apos;s <code>dependents</code> set is its subscriber list. The <code>Spreadsheet</code> performs the notification by walking that set during <code>recalculate()</code>, so cells never call each other directly.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>Cell</code> only holds data and edges. Parsing, cycle checks, ordering and evaluation all live in <code>Spreadsheet</code> as separate private methods, which is a method-level split rather than a class-level one.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Cycle Detection & Topological Recalculation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A spreadsheet is a directed graph of cells. Every edit must answer two graph questions before showing a number: does this formula create a cycle, and in what order must the affected cells be recomputed. Getting either wrong produces either an infinite loop or a stale value.</p>
          <h3>Rejecting Cycles Before They Commit</h3>
          <p>When a formula is assigned, the engine first parses out its references and tentatively installs them as the cell&rsquo;s dependencies. It then runs a depth-first search that colors nodes on the current recursion stack. If the walk ever revisits a node already on the stack, a cycle exists and the edit is rolled back to the previous dependencies. The aha moment is that the check happens on a trial graph, so a rejected formula leaves the sheet exactly as it was.</p>
          <h3>Recomputing Only The Affected Sub-Graph</h3>
          <p>A naive engine recomputes every cell on every edit. Instead, the engine walks the dependents direction starting from the edited cell, producing an order where a cell always appears before the cells that read it. Evaluating in that order guarantees each formula sees fresh inputs. Because the walk only follows dependents, untouched regions of the sheet are never recomputed, which is what keeps large sheets responsive.</p>
          <h3>Propagating Errors As Values</h3>
          <p>An error such as a non-numeric input or a bad reference is treated as a first-class value. When an evaluated cell yields an error string, any dependent that consumes it short-circuits to the same error, so a single bad cell visibly taints exactly its downstream cone and nothing else.</p>
          <ol>
            <li>Parse references and install them as a trial dependency set.</li>
            <li>Run stack-colored DFS, and on a back edge roll back and reject.</li>
            <li>Order the edited cell and its dependents so inputs precede consumers.</li>
            <li>Evaluate in order, short-circuiting errors to downstream cells.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Topological Cell Dependency Recalculation</h3>
          <ol>
            <li>A user assigns a value or formula string to cell <code>X</code>.</li>
            <li>The formula is inspected to identify references.</li>
            <li>A cycle-detection traversal (DFS) verifies whether making <code>X</code> depend on the referenced cells creates a graph loop.</li>
            <li>If clean, old dependency references are unlinked, new references are saved, and <code>X</code>&apos;s raw input is written.</li>
            <li>An incremental sub-graph topological sort (reversed post-order DFS) is calculated containing <code>X</code> and all recursive dependents.</li>
            <li>The evaluator executes each node in dependency-sorted order, propagating calculations and cascading errors downstream.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            A single edit rewrites edge sets on several cells and then recomputes a whole sub-graph, so readers must never see it half done.
          </p>
          <ul>
            <li><strong>Read-Write Lock Separation (Java)</strong>: <code>setCell()</code> holds the write lock for the full trial-install, cycle check, relink and recalculation, while <code>getCellValue()</code> shares the read lock. The evaluator calls <code>getCellValue()</code> while the write lock is held, which works because <code>ReentrantReadWriteLock</code> lets the writer take the read lock.</li>
            <li><strong>Python</strong>: A single <code>RLock</code> guards every public method, so reads are exclusive too and re-entry from the evaluator is safe.</li>
            <li><strong>TypeScript</strong>: There is no lock because the runtime is single threaded and <code>setCell()</code> never awaits, so each edit runs to completion.</li>
            <li><strong>Known limitation</strong>: <code>getOrCreateCell()</code> in Java is public and unlocked, so it should only be called by the engine itself. A per-path lock for very large sheets is listed as an extension.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs demonstrating reversed post-order topological evaluation and cycle blocking in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A spreadsheet engine is a dependency-graph recalculation problem, so it connects to other DAG, parsing, and reactive designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/47-workflow-engine" className="content-internal-link">Workflow Engine</Link> shares DAG scheduling and topological ordering.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/51-package-manager" className="content-internal-link">Package Manager</Link> shares cycle detection over a dependency graph.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/52-news-feed-ranker" className="content-internal-link">News Feed Ranker</Link> shares incremental re-evaluation driven by changing inputs.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/interpreter" className="content-internal-link">Interpreter</Link> parses and evaluates cell formulas.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> lets a cell notify its dependents on change.</li>
          </ul>
        </div>
      ),
    },
  ],
};