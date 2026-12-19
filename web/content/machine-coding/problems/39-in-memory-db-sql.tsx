import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "In-Memory SQL Database";
export const summary = "Design an in-memory relational database supporting CREATE TABLE, INSERT, SELECT (with WHERE, ORDER BY, LIMIT), DELETE, and basic transactions.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Row Storage, Filtering and Ordering, Transactions";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;
import java.util.function.Predicate;

enum ColumnType { INTEGER, STRING }

class Column {
    private final String name;
    private final ColumnType type;
    private final boolean isPrimaryKey;

    public Column(String name, ColumnType type, boolean isPrimaryKey) {
        this.name = name;
        this.type = type;
        this.isPrimaryKey = isPrimaryKey;
    }

    public String getName() { return name; }
    public ColumnType getType() { return type; }
    public boolean isPrimaryKey() { return isPrimaryKey; }
}

class Table {
    private final String name;
    private final Map<String, Column> schema = new LinkedHashMap<>();
    private final List<Map<String, Object>> rows = new ArrayList<>();
    private final Map<String, Map<Object, List<Map<String, Object>>>> indexes = new ConcurrentHashMap<>();
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();
    private String primaryKeyColumn = null;

    public Table(String name) {
        this.name = name;
    }

    public void addColumn(String name, ColumnType type, boolean isPrimaryKey) {
        rwLock.writeLock().lock();
        try {
            Column col = new Column(name, type, isPrimaryKey);
            schema.put(name, col);
            if (isPrimaryKey) {
                this.primaryKeyColumn = name;
                // Initialize primary key index
                indexes.put(name, new ConcurrentHashMap<>());
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public void insert(Map<String, Object> row) {
        rwLock.writeLock().lock();
        try {
            validateRow(row);

            // Enforce Primary Key uniqueness
            if (primaryKeyColumn != null) {
                Object pkVal = row.get(primaryKeyColumn);
                if (pkVal == null) throw new IllegalArgumentException("Primary Key value cannot be null.");
                Map<Object, List<Map<String, Object>>> pkIndex = indexes.get(primaryKeyColumn);
                if (pkIndex.containsKey(pkVal)) {
                    throw new IllegalArgumentException("Duplicate Primary Key exception for value: " + pkVal);
                }
            }

            // Perform insertion
            Map<String, Object> rowCopy = new HashMap<>(row);
            rows.add(rowCopy);

            // Update indices
            for (String indexCol : indexes.keySet()) {
                Object val = row.get(indexCol);
                if (val != null) {
                    indexes.get(indexCol).computeIfAbsent(val, k -> new CopyOnWriteArrayList<>()).add(rowCopy);
                }
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public void delete(Predicate<Map<String, Object>> predicate) {
        rwLock.writeLock().lock();
        try {
            Iterator<Map<String, Object>> iterator = rows.iterator();
            while (iterator.hasNext()) {
                Map<String, Object> row = iterator.next();
                if (predicate.test(row)) {
                    iterator.remove();
                    // Update index maps
                    for (String indexCol : indexes.keySet()) {
                        Object val = row.get(indexCol);
                        if (val != null) {
                            List<Map<String, Object>> indexedRows = indexes.get(indexCol).get(val);
                            if (indexedRows != null) {
                                indexedRows.remove(row);
                                if (indexedRows.isEmpty()) {
                                    indexes.get(indexCol).remove(val);
                                }
                            }
                        }
                    }
                }
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public List<Map<String, Object>> select(List<String> projection, 
                                            Predicate<Map<String, Object>> predicate,
                                            Comparator<Map<String, Object>> orderComparator, 
                                            int limit) {
        rwLock.readLock().lock();
        try {
            List<Map<String, Object>> matched = new ArrayList<>();
            for (Map<String, Object> row : rows) {
                if (predicate == null || predicate.test(row)) {
                    matched.add(row);
                }
            }

            if (orderComparator != null) {
                matched.sort(orderComparator);
            }

            List<Map<String, Object>> result = new ArrayList<>();
            int count = 0;
            for (Map<String, Object> row : matched) {
                if (limit > 0 && count >= limit) break;
                Map<String, Object> projected = new LinkedHashMap<>();
                for (String col : projection) {
                    if (schema.containsKey(col)) {
                        projected.put(col, row.get(col));
                    }
                }
                result.add(projected);
                count++;
            }
            return result;
        } finally {
            rwLock.readLock().unlock();
        }
    }

    private void validateRow(Map<String, Object> row) {
        for (Map.Entry<String, Column> entry : schema.entrySet()) {
            String colName = entry.getKey();
            Column col = entry.getValue();
            Object value = row.get(colName);

            if (value == null && col.isPrimaryKey()) {
                throw new IllegalArgumentException("Primary Key column " + colName + " cannot be null.");
            }

            if (value != null) {
                if (col.getType() == ColumnType.INTEGER && !(value instanceof Integer)) {
                    throw new IllegalArgumentException("Invalid type for column " + colName + ". Expected Integer.");
                }
                if (col.getType() == ColumnType.STRING && !(value instanceof String)) {
                    throw new IllegalArgumentException("Invalid type for column " + colName + ". Expected String.");
                }
            }
        }
    }

    public List<Map<String, Object>> getRawRows() {
        rwLock.readLock().lock();
        try {
            List<Map<String, Object>> copies = new ArrayList<>();
            for (Map<String, Object> r : rows) {
                copies.add(new HashMap<>(r));
            }
            return copies;
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public void restoreRows(List<Map<String, Object>> backup) {
        rwLock.writeLock().lock();
        try {
            // Build the restored state off to the side first. A bad row throws before anything live changes.
            List<Map<String, Object>> newRows = new ArrayList<>();
            Map<String, Map<Object, List<Map<String, Object>>>> newIndexes = new HashMap<>();
            for (String indexCol : indexes.keySet()) {
                newIndexes.put(indexCol, new HashMap<>());
            }
            for (Map<String, Object> r : backup) {
                validateRow(r);
                Map<String, Object> rowCopy = new HashMap<>(r);
                if (primaryKeyColumn != null) {
                    Object pkVal = rowCopy.get(primaryKeyColumn);
                    if (newIndexes.get(primaryKeyColumn).containsKey(pkVal)) {
                        throw new IllegalArgumentException("Duplicate Primary Key exception for value: " + pkVal);
                    }
                }
                newRows.add(rowCopy);
                for (Map.Entry<String, Map<Object, List<Map<String, Object>>>> e : newIndexes.entrySet()) {
                    Object val = rowCopy.get(e.getKey());
                    if (val != null) {
                        e.getValue().computeIfAbsent(val, k -> new CopyOnWriteArrayList<>()).add(rowCopy);
                    }
                }
            }
            // Swap the finished state in. Nothing below can fail.
            rows.clear();
            rows.addAll(newRows);
            for (Map.Entry<String, Map<Object, List<Map<String, Object>>>> e : indexes.entrySet()) {
                e.getValue().clear();
                e.getValue().putAll(newIndexes.get(e.getKey()));
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }
}

// Transaction Session Handler
class Transaction {
    private final Database db;
    private final Map<String, List<Map<String, Object>>> snapshots = new HashMap<>();
    private boolean active = false;

    public Transaction(Database db) {
        this.db = db;
    }

    public void begin() {
        if (active) throw new IllegalStateException("Transaction already in progress.");
        active = true;
        snapshots.clear();
        for (String tableName : db.getTableNames()) {
            Table t = db.getTable(tableName);
            snapshots.put(tableName, t.getRawRows());
        }
        System.out.println("[Tx] Transaction started. Captured catalog snapshot.");
    }

    public void commit() {
        if (!active) throw new IllegalStateException("No active transaction to commit.");
        active = false;
        snapshots.clear();
        System.out.println("[Tx] Transaction committed successfully.");
    }

    public void rollback() {
        if (!active) throw new IllegalStateException("No active transaction to rollback.");
        active = false;
        for (Map.Entry<String, List<Map<String, Object>>> entry : snapshots.entrySet()) {
            Table t = db.getTable(entry.getKey());
            if (t != null) {
                t.restoreRows(entry.getValue());
            }
        }
        snapshots.clear();
        System.out.println("[Tx] Transaction rolled back. Restored original snapshots.");
    }
}

class Database {
    private final Map<String, Table> tables = new ConcurrentHashMap<>();

    public void createTable(String name) {
        tables.putIfAbsent(name.toUpperCase(), new Table(name));
    }

    public Table getTable(String name) {
        return tables.get(name.toUpperCase());
    }

    public Set<String> getTableNames() {
        return tables.keySet();
    }
}

// Complete Simulation
public class Main {
    public static void main(String[] args) {
        Database db = new Database();

        // 1. Create table and define schema
        db.createTable("Users");
        Table users = db.getTable("Users");
        users.addColumn("id", ColumnType.INTEGER, true);
        users.addColumn("name", ColumnType.STRING, false);
        users.addColumn("age", ColumnType.INTEGER, false);

        // 2. Perform safe type-checked insertions
        Map<String, Object> r1 = new HashMap<>();
        r1.put("id", 1); r1.put("name", "Alice"); r1.put("age", 25);
        users.insert(r1);

        Map<String, Object> r2 = new HashMap<>();
        r2.put("id", 2); r2.put("name", "Bob"); r2.put("age", 30);
        users.insert(r2);

        Map<String, Object> r3 = new HashMap<>();
        r3.put("id", 3); r3.put("name", "Charlie"); r3.put("age", 22);
        users.insert(r3);

        // 3. Select with WHERE filter, ORDER BY, and LIMIT
        System.out.println("--- Querying Users: age >= 24 ---");
        List<Map<String, Object>> result = users.select(
            Arrays.asList("id", "name", "age"),
            row -> (Integer) row.get("age") >= 24,
            (rowA, rowB) -> ((Integer) rowB.get("age")).compareTo((Integer) rowA.get("age")), // Sort age DESC
            10
        );

        for (Map<String, Object> row : result) {
            System.out.println(row);
        }

        // 4. Transaction simulation with ROLLBACK
        Transaction tx = new Transaction(db);
        tx.begin();

        try {
            Map<String, Object> r4 = new HashMap<>();
            r4.put("id", 4); r4.put("name", "David"); r4.put("age", 28);
            users.insert(r4);

            System.out.println("Inserted row inside transaction.");
            System.out.println("Current count: " + users.getRawRows().size());

            // Force a rollback to test logic
            throw new RuntimeException("Simulating checkout cancellation");
        } catch (Exception e) {
            System.out.println("Encountered exception: " + e.getMessage() + ". Performing rollback.");
            tx.rollback();
        }

        System.out.println("Count after rollback: " + users.getRawRows().size());

        // 5. DELETE with a predicate, then prove the primary key index was cleaned
        users.delete(row -> (Integer) row.get("age") < 25);
        System.out.println("Count after delete (age < 25): " + users.getRawRows().size());
        Map<String, Object> r3Again = new HashMap<>();
        r3Again.put("id", 3); r3Again.put("name", "Charlie"); r3Again.put("age", 22);
        users.insert(r3Again);
        System.out.println("Count after re-inserting id 3: " + users.getRawRows().size());

        // 6. A restore with one bad row must leave the table untouched
        List<Map<String, Object>> badBackup = new ArrayList<>();
        Map<String, Object> good = new HashMap<>();
        good.put("id", 9); good.put("name", "Zed"); good.put("age", 20);
        Map<String, Object> bad = new HashMap<>();
        bad.put("id", 10); bad.put("name", 5); bad.put("age", 20);
        badBackup.add(good);
        badBackup.add(bad);
        try {
            users.restoreRows(badBackup);
        } catch (IllegalArgumentException e) {
            System.out.println("Restore rejected: " + e.getMessage());
        }
        System.out.println("Count after failed restore: " + users.getRawRows().size());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum ColumnType {
  INTEGER = "INTEGER",
  STRING = "STRING"
}

export class Column {
  constructor(
    public readonly name: string,
    public readonly type: ColumnType,
    public readonly isPrimaryKey: boolean
  ) {}
}

export class Table {
  private readonly schema = new Map<string, Column>();
  private readonly rows: Record<string, any>[] = [];
  private readonly indexes = new Map<string, Map<any, Record<string, any>[]>>();
  private primaryKeyColumn: string | null = null;

  constructor(public readonly name: string) {}

  public addColumn(name: string, type: ColumnType, isPrimaryKey: boolean): void {
    const col = new Column(name, type, isPrimaryKey);
    this.schema.set(name, col);
    if (isPrimaryKey) {
      this.primaryKeyColumn = name;
      this.indexes.set(name, new Map());
    }
  }

  public insert(row: Record<string, any>): void {
    this.validateRow(row);

    if (this.primaryKeyColumn) {
      const pkVal = row[this.primaryKeyColumn];
      if (pkVal === undefined || pkVal === null) {
        throw new Error("Primary Key value cannot be null.");
      }
      const pkIndex = this.indexes.get(this.primaryKeyColumn)!;
      if (pkIndex.has(pkVal)) {
        throw new Error(\`Duplicate Primary Key Exception: \${pkVal}\`);
      }
    }

    const rowCopy = { ...row };
    this.rows.push(rowCopy);

    this.indexes.forEach((idxMap, colName) => {
      const val = row[colName];
      if (val !== undefined && val !== null) {
        if (!idxMap.has(val)) {
          idxMap.set(val, []);
        }
        idxMap.get(val)!.push(rowCopy);
      }
    });
  }

  public select(
    projection: string[],
    predicate?: (row: Record<string, any>) => boolean,
    orderComparator?: (a: Record<string, any>, b: Record<string, any>) => number,
    limit?: number
  ): Record<string, any>[] {
    let matched = this.rows.filter(row => !predicate || predicate(row));

    if (orderComparator) {
      matched.sort(orderComparator);
    }

    if (limit !== undefined && limit > 0) {
      matched = matched.slice(0, limit);
    }

    return matched.map(row => {
      const projected: Record<string, any> = {};
      projection.forEach(col => {
        if (this.schema.has(col)) {
          projected[col] = row[col];
        }
      });
      return projected;
    });
  }

  private validateRow(row: Record<string, any>): void {
    this.schema.forEach((col, colName) => {
      const value = row[colName];
      if (col.isPrimaryKey && (value === undefined || value === null)) {
        throw new Error(\`Primary Key column \${colName} cannot be null.\`);
      }

      if (value !== undefined && value !== null) {
        if (col.type === ColumnType.INTEGER && typeof value !== "number") {
          throw new Error(\`Invalid type for column \${colName}. Expected number.\`);
        }
        if (col.type === ColumnType.STRING && typeof value !== "string") {
          throw new Error(\`Invalid type for column \${colName}. Expected string.\`);
        }
      }
    });
  }

  public delete(predicate: (row: Record<string, any>) => boolean): void {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const row = this.rows[i];
      if (!predicate(row)) continue;
      this.rows.splice(i, 1);
      this.indexes.forEach((idxMap, colName) => {
        const val = row[colName];
        if (val === undefined || val === null) return;
        const indexedRows = idxMap.get(val);
        if (!indexedRows) return;
        const pos = indexedRows.indexOf(row);
        if (pos >= 0) indexedRows.splice(pos, 1);
        if (indexedRows.length === 0) idxMap.delete(val);
      });
    }
  }

  public getRawRows(): Record<string, any>[] {
    return this.rows.map(r => ({ ...r }));
  }

  public restoreRows(backup: Record<string, any>[]): void {
    // Build the restored state off to the side first. A bad row throws before anything live changes.
    const newRows: Record<string, any>[] = [];
    const newIndexes = new Map<string, Map<any, Record<string, any>[]>>();
    this.indexes.forEach((_idx, colName) => newIndexes.set(colName, new Map()));
    backup.forEach(r => {
      this.validateRow(r);
      const rowCopy = { ...r };
      if (this.primaryKeyColumn && newIndexes.get(this.primaryKeyColumn)!.has(rowCopy[this.primaryKeyColumn])) {
        throw new Error(\`Duplicate Primary Key Exception: \${rowCopy[this.primaryKeyColumn]}\`);
      }
      newRows.push(rowCopy);
      newIndexes.forEach((idxMap, colName) => {
        const val = rowCopy[colName];
        if (val === undefined || val === null) return;
        if (!idxMap.has(val)) idxMap.set(val, []);
        idxMap.get(val)!.push(rowCopy);
      });
    });
    // Swap the finished state in. Nothing below can fail.
    this.rows.length = 0;
    this.rows.push(...newRows);
    this.indexes.forEach((idxMap, colName) => {
      idxMap.clear();
      newIndexes.get(colName)!.forEach((v, k) => idxMap.set(k, v));
    });
  }
}

export class Transaction {
  private readonly snapshots = new Map<string, Record<string, any>[]>();
  private active = false;

  constructor(private readonly db: Database) {}

  public begin(): void {
    if (this.active) throw new Error("Transaction already active.");
    this.active = true;
    this.snapshots.clear();
    this.db.getTableNames().forEach(tName => {
      const table = this.db.getTable(tName)!;
      this.snapshots.set(tName, table.getRawRows());
    });
    console.log("[Tx] Transaction snapshot catalog initialized.");
  }

  public commit(): void {
    if (!this.active) throw new Error("No active transaction to commit.");
    this.active = false;
    this.snapshots.clear();
    console.log("[Tx] Transaction changes committed.");
  }

  public rollback(): void {
    if (!this.active) throw new Error("No active transaction to rollback.");
    this.active = false;
    this.snapshots.forEach((backup, tName) => {
      const table = this.db.getTable(tName);
      if (table) {
        table.restoreRows(backup);
      }
    });
    this.snapshots.clear();
    console.log("[Tx] Transaction reverted successfully.");
  }
}

export class Database {
  private readonly tables = new Map<string, Table>();

  public createTable(name: string): void {
    this.tables.set(name.toUpperCase(), new Table(name));
  }

  public getTable(name: string): Table | undefined {
    return this.tables.get(name.toUpperCase());
  }

  public getTableNames(): string[] {
    return Array.from(this.tables.keys());
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  const db = new Database();

  db.createTable("Users");
  const users = db.getTable("Users")!;
  users.addColumn("id", ColumnType.INTEGER, true);
  users.addColumn("name", ColumnType.STRING, false);
  users.addColumn("age", ColumnType.INTEGER, false);

  users.insert({ id: 1, name: "Alice", age: 25 });
  users.insert({ id: 2, name: "Bob", age: 30 });
  users.insert({ id: 3, name: "Charlie", age: 22 });

  console.log("--- Querying Users: age >= 24 (ordered by age desc) ---");
  const result = users.select(
    ["id", "name", "age"],
    (row) => (row.age ?? 0) >= 24,
    (a, b) => (b.age ?? 0) - (a.age ?? 0),
    10
  );
  result.forEach((row) => console.log(JSON.stringify(row)));

  const tx = new Transaction(db);
  tx.begin();
  try {
    users.insert({ id: 4, name: "David", age: 28 });
    console.log("Inserted row inside transaction.");
    console.log("Current count: " + users.getRawRows().length);
    throw new Error("Simulating checkout cancellation");
  } catch (e: any) {
    console.log("Encountered exception: " + e.message + ". Performing rollback.");
    tx.rollback();
  }

  console.log("Count after rollback: " + users.getRawRows().length);

  users.delete((row) => (row.age ?? 0) < 25);
  console.log("Count after delete (age < 25): " + users.getRawRows().length);
  users.insert({ id: 3, name: "Charlie", age: 22 });
  console.log("Count after re-inserting id 3: " + users.getRawRows().length);

  // A restore with one bad row must leave the table untouched
  try {
    users.restoreRows([
      { id: 9, name: "Zed", age: 20 },
      { id: 10, name: 5, age: 20 },
    ]);
  } catch (e: any) {
    console.log("Restore rejected: " + e.message);
  }
  console.log("Count after failed restore: " + users.getRawRows().length);
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from enum import Enum
from typing import Dict, List, Any, Callable, Optional, Set

class ColumnType(Enum):
    INTEGER = 1
    STRING = 2

class Column:
    def __init__(self, name: str, col_type: ColumnType, is_primary_key: bool):
        self.name = name
        self.type = col_type
        self.is_primary_key = is_primary_key

class Table:
    def __init__(self, name: str):
        self.name = name
        self.schema: Dict[str, Column] = {}
        self.rows: List[Dict[str, Any]] = []
        self.indexes: Dict[str, Dict[Any, List[Dict[str, Any]]]] = {}
        self.primary_key_column: Optional[str] = None
        self._lock = threading.RLock()

    def add_column(self, name: str, col_type: ColumnType, is_primary_key: bool):
        with self._lock:
            col = Column(name, col_type, is_primary_key)
            self.schema[name] = col
            if is_primary_key:
                self.primary_key_column = name
                self.indexes[name] = {}

    def insert(self, row: Dict[str, Any]):
        with self._lock:
            self._validate_row(row)

            if self.primary_key_column:
                pk_val = row.get(self.primary_key_column)
                if pk_val is None:
                    raise ValueError("Primary Key value cannot be null.")
                pk_index = self.indexes[self.primary_key_column]
                if pk_val in pk_index:
                    raise ValueError(f"Duplicate Primary Key exception: {pk_val}")

            row_copy = row.copy()
            self.rows.append(row_copy)

            for col_name, idx_map in self.indexes.items():
                val = row.get(col_name)
                if val is not None:
                    if val not in idx_map:
                        idx_map[val] = []
                    idx_map[val].append(row_copy)

    def select(self, projection: List[str], predicate: Optional[Callable[[Dict[str, Any]], bool]] = None,
               order_comparator: Optional[Callable[[Dict[str, Any]], Any]] = None, limit: Optional[int] = None) -> List[Dict[str, Any]]:
        with self._lock:
            matched = [r for r in self.rows if predicate is None or predicate(r)]

            if order_comparator:
                import functools
                matched.sort(key=functools.cmp_to_key(order_comparator))

            if limit is not None and limit > 0:
                matched = matched[:limit]

            result = []
            for row in matched:
                projected = {col: row.get(col) for col in projection if col in self.schema}
                result.append(projected)
            return result

    def _validate_row(self, row: Dict[str, Any]):
        for col_name, col in self.schema.items():
            val = row.get(col_name)
            if col.is_primary_key and val is None:
                raise ValueError(f"Primary Key column {col_name} cannot be null.")

            if val is not None:
                if col.type == ColumnType.INTEGER and not isinstance(val, int):
                    raise TypeError(f"Invalid type for {col_name}. Expected integer.")
                if col.type == ColumnType.STRING and not isinstance(val, str):
                    raise TypeError(f"Invalid type for {col_name}. Expected string.")

    def delete(self, predicate: Callable[[Dict[str, Any]], bool]):
        with self._lock:
            survivors = []
            for row in self.rows:
                if not predicate(row):
                    survivors.append(row)
                    continue
                for col_name, idx_map in self.indexes.items():
                    val = row.get(col_name)
                    if val is None:
                        continue
                    indexed_rows = idx_map.get(val)
                    if indexed_rows is None:
                        continue
                    indexed_rows[:] = [r for r in indexed_rows if r is not row]
                    if not indexed_rows:
                        del idx_map[val]
            self.rows[:] = survivors

    def get_raw_rows(self) -> List[Dict[str, Any]]:
        with self._lock:
            return [r.copy() for r in self.rows]

    def restore_rows(self, backup: List[Dict[str, Any]]):
        with self._lock:
            # Build the restored state off to the side first. A bad row raises before anything live changes.
            new_rows = []
            new_indexes = {col_name: {} for col_name in self.indexes}
            for r in backup:
                self._validate_row(r)
                row_copy = r.copy()
                if self.primary_key_column and row_copy.get(self.primary_key_column) in new_indexes[self.primary_key_column]:
                    raise ValueError(f"Duplicate Primary Key exception: {row_copy.get(self.primary_key_column)}")
                new_rows.append(row_copy)
                for col_name, idx_map in new_indexes.items():
                    val = row_copy.get(col_name)
                    if val is not None:
                        idx_map.setdefault(val, []).append(row_copy)
            # Swap the finished state in. Nothing below can fail.
            self.rows[:] = new_rows
            for col_name, idx_map in self.indexes.items():
                idx_map.clear()
                idx_map.update(new_indexes[col_name])

class Transaction:
    def __init__(self, db):
        self.db = db
        self.snapshots: Dict[str, List[Dict[str, Any]]] = {}
        self.active = False
        self._lock = threading.Lock()

    def begin(self):
        with self._lock:
            if self.active:
                raise RuntimeError("Transaction already active.")
            self.active = True
            self.snapshots.clear()
            for t_name in self.db.get_table_names():
                table = self.db.get_table(t_name)
                self.snapshots[t_name] = table.get_raw_rows()
            print("[Tx] In-Memory transaction started.")

    def commit(self):
        with self._lock:
            if not self.active:
                raise RuntimeError("No active transaction.")
            self.active = False
            self.snapshots.clear()
            print("[Tx] In-Memory transaction committed.")

    def rollback(self):
        with self._lock:
            if not self.active:
                raise RuntimeError("No active transaction.")
            self.active = False
            for t_name, backup in self.snapshots.items():
                table = self.db.get_table(t_name)
                if table:
                    table.restore_rows(backup)
            self.snapshots.clear()
            print("[Tx] In-Memory transaction rolled back.")

class Database:
    def __init__(self):
        self.tables: Dict[str, Table] = {}
        self._lock = threading.Lock()

    def create_table(self, name: str):
        with self._lock:
            name_upper = name.upper()
            if name_upper not in self.tables:
                self.tables[name_upper] = Table(name)

    def get_table(self, name: str) -> Optional[Table]:
        with self._lock:
            return self.tables.get(name.upper())

    def get_table_names(self) -> Set[str]:
        with self._lock:
            return set(self.tables.keys())
if __name__ == "__main__":
    db = Database()

    # 1. Create table and define schema
    db.create_table("Users")
    users = db.get_table("Users")
    users.add_column("id", ColumnType.INTEGER, True)
    users.add_column("name", ColumnType.STRING, False)
    users.add_column("age", ColumnType.INTEGER, False)

    # 2. Perform safe insertions
    users.insert({"id": 1, "name": "Alice", "age": 25})
    users.insert({"id": 2, "name": "Bob", "age": 30})
    users.insert({"id": 3, "name": "Charlie", "age": 22})

    # 3. Select with filter and order
    print("--- Querying Users: age >= 24 ---")
    result = users.select(
        ["id", "name", "age"],
        lambda row: row.get("age", 0) >= 24,
        lambda row_a, row_b: (row_b.get("age", 0) > row_a.get("age", 0)) - (row_b.get("age", 0) < row_a.get("age", 0)),
        10
    )

    for row in result:
        print(row)

    # 4. Transaction simulation with ROLLBACK
    tx = Transaction(db)
    tx.begin()

    try:
        users.insert({"id": 4, "name": "David", "age": 28})
        print("Inserted row inside transaction.")
        print(f"Current count: {len(users.get_raw_rows())}")
        raise RuntimeError("Simulating checkout cancellation")
    except Exception as e:
        print(f"Encountered exception: {str(e)}. Performing rollback.")
        tx.rollback()

    print(f"Count after rollback: {len(users.get_raw_rows())}")

    users.delete(lambda row: row.get("age", 0) < 25)
    print(f"Count after delete (age < 25): {len(users.get_raw_rows())}")
    users.insert({"id": 3, "name": "Charlie", "age": 22})
    print(f"Count after re-inserting id 3: {len(users.get_raw_rows())}")

    # A restore with one bad row must leave the table untouched
    try:
        users.restore_rows([{"id": 9, "name": "Zed", "age": 20}, {"id": 10, "name": 5, "age": 20}])
    except (TypeError, ValueError) as e:
        print(f"Restore rejected: {e}")
    print(f"Count after failed restore: {len(users.get_raw_rows())}")
`;

export const content: ProblemContent = {
  slug: "39-in-memory-db-sql",
  quickCard: {
    kind: "lld",
    entities: [
      "Database",
      "Table",
      "Column",
      "ColumnType",
      "Transaction",
    ],
    patterns: [
      { pattern: "Memento", where: "`Transaction.begin()` copies every table's rows and `rollback()` restores them through `restoreRows()`." },
      { pattern: "Single Responsibility", where: "`Table` owns rows and indexes, `Transaction` owns snapshots, `Database` only registers tables." },
    ],
    keyIdea: "`select()` is a pipeline of filter, sort, limit, project. Hash indexes give O(1) equality probes and primary key uniqueness checks. Rollback copies rows on begin instead of keeping a per-operation undo log.",
    hazard: "Duplicate primary keys under concurrent inserts. `Table.insert()` holds the write lock across type validation, the primary key index check and the row and index update. `select()` takes the read lock so readers run in parallel.",
    extensions: [
      "Secondary hash indexes on chosen columns so equality WHERE clauses skip the full scan.",
      "Swap a hash index for a sorted tree map to serve range predicates and ORDER BY.",
      "Snapshot only the tables a transaction touches to cut rollback memory on large databases.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "You add a secondary index on age. What changes in Table and what does it buy?",
        answer: "addColumn only creates an index for the primary key today. Add a method such as createIndex(column) that builds a map from value to row list under the write lock, and insert and delete already loop over every key in the indexes map, so they keep it current. The real gain needs select to accept an equality condition and read the index instead of scanning rows. The cost is memory and slower writes.",
        level: "senior",
      },
      {
        question: "Does the primary key index make select fast today?",
        answer: "No. Table.select always walks the whole rows list and applies the Predicate, because a predicate is an opaque lambda that the table cannot inspect. The indexes map only serves the duplicate key check in insert. To use it, select needs a structured condition such as column equals value, so it can look up the list in indexes and skip the scan. Lambdas stay for the other filters.",
        level: "senior",
      },
      {
        question: "Rollback calls restoreRows. What happens if one snapshot row is invalid, and what does the approach cost?",
        answer: "restoreRows validates each backup row and builds a new rows list and new index maps in local variables, all under the write lock. A bad row, such as a wrong type, throws before any live state is touched, so the table keeps its current rows. Only after the whole build succeeds does it clear and refill rows and indexes. The cost is double memory during the swap, and a rollback that fails still leaves the transaction's later tables unrestored.",
        level: "senior",
      },
      {
        question: "Two threads each run a Transaction on the same Database. What happens?",
        answer: "Each Transaction.begin copies all table rows through getRawRows and writes go straight to the live tables. If thread A rolls back, restoreRows replaces the rows with A's snapshot and wipes thread B's inserts made since. Also B can read A's uncommitted rows. The blueprint gives rollback, not isolation. A fix is one database level transaction lock, or versioned rows, where each row has a created and deleted version number.",
        level: "staff",
      },
      {
        question: "Snapshots copy every table at begin. What breaks at a hundred million rows and what do you change?",
        answer: "begin copies all rows of all tables, so memory and pause time grow with database size, even if a transaction touches one row. Replace snapshots with an undo log in Transaction, where each insert and delete records its inverse and rollback replays them in reverse. That is the same shape as the Command pattern. The cost is that writes must go through the transaction object, not directly to Table.",
        level: "staff",
      },
      {
        question: "How would you test the duplicate primary key race and the rollback deterministically?",
        answer: "For the race, start many threads with a CountDownLatch gate that each insert id 1 into Users, and assert exactly one succeeds and getRawRows has one row. For rollback, begin a Transaction, insert id 4, call rollback, and assert the count is back to 3 and that id 4 can be inserted again, which proves the index was cleared too. A failing restore test passes a snapshot with a wrong typed value and asserts the row count is unchanged.",
        level: "senior",
      },
      {
        question: "Why a read write lock on Table rather than one synchronized block?",
        answer: "select and getRawRows only read, so many queries can run together under the read lock, while insert, delete and restoreRows take the exclusive write lock. A single synchronized block would serialize all readers. The cost is write starvation risk and more code. The write lock also makes the swap at the end of restoreRows invisible to readers.",
        level: "senior",
      },
    ],
  },
  title: "In-Memory SQL Database",
  order: 39,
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
              <li><strong>Schema Definitions</strong>: Build table schema catalogs mapping column names to strict type rules.</li>
              <li><strong>Type-Checked Inserts</strong>: Validate incoming row fields against table types before completing inserts.</li>
              <li><strong>Filtered Query Executors</strong>: Perform SELECT selections supporting WHERE filters, sorted ORDER BY constraints, and row LIMIT values.</li>
              <li><strong>Snapshot Transactions</strong>: Copy every table&rsquo;s rows on BEGIN so ROLLBACK can restore them, and drop the copy on COMMIT.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No High Disk File Serialization</strong>: Bypasses persisting data pages to disk or maintaining WAL logs.</li>
              <li><strong>No Complex SQL Joins (Hash/Merge Joins)</strong>: Excludes foreign key relationships, multi-table joins, or sub-query parsers.</li>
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
          <p>The database owns named tables, each table holds its schema, rows, and indexes under a read-write lock, and a transaction captures per-table snapshots so it can roll back. Columns are typed value objects. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
In-Memory SQL Database  ·  UML Class Diagram
========================================================================================================

  ┌─────────────────────────────────┐           ┌─────────────────────────────────────┐
  │            Database             │           │             Transaction             │
  ├─────────────────────────────────┤ guards    ├─────────────────────────────────────┤
  │ - tables: Map<String, Table>    │◀──────────│ - db: Database                      │
  ├─────────────────────────────────┤           │ - snapshots: Map<String, List<..>>  │
  │ + createTable(name): void       │           │ - active: boolean                   │
  │ + getTable(name): Table         │           ├─────────────────────────────────────┤
  │ + getTableNames(): Set<String>  │           │ + begin(): void  «snapshot all»     │
  └─────────┬───────────────────────┘           │ + commit(): void                    │
            │                                   │ + rollback(): void  «restore»       │
            │                                   └───┬─────────────────────────────────┘
            │ owns tables                           │
            │                                       │ snapshots
            ▼                                       ▼
  ┌──────────────────────────────────────────────────────┐
  │                        Table                         │
  ├──────────────────────────────────────────────────────┤
  │ - name: String                                       │
  │ - schema: Map<String, Column>                        │
  │ - rows: List<Map<String, Object>>                    │
  │ - indexes: Map<String, Map<Object, List<..>>>        │
  │ - rwLock: ReentrantReadWriteLock                     │
  │ - primaryKeyColumn: String                           │
  ├──────────────────────────────────────────────────────┤
  │ + insert(row): void  «PK uniqueness»                 │
  │ + select(proj, where, order, limit)  «AHA pipeline»  │
  │ + delete(predicate): void                            │
  │ + getRawRows()/restoreRows(backup)                   │
  └───────────────────────────┬──────────────────────────┘
                              │
                              │ schema of
                              ▼
                ┌──────────────────────────┐
                │         «value»          │
                │          Column          │
                ├──────────────────────────┤
                │ - name: String           │
                │ - type: ColumnType       │
                │ - isPrimaryKey: boolean  │
                └──────────────────────────┘

  ·· Transaction snapshots every Table's rows on begin(); rollback() restores them (Memento)

  AHA: SELECT = filter(WHERE) -> sort(ORDER BY) -> limit -> project, each a plain function;
  hash indexes turn equality lookups + PK uniqueness checks into O(1) probes.

  Legend:   ◆── owns    ──▶ owns/guarded    ▼ schema
`} />
          <ul>
            <li><strong>Table as the engine</strong>: <code>Table</code> validates, stores, indexes, and queries rows behind a <code>ReentrantReadWriteLock</code>.</li>
            <li><strong>Snapshot transactions</strong>: <code>Transaction</code> copies every table&rsquo;s rows on begin and restores them on rollback.</li>
            <li><strong>Typed schema</strong>: <code>Column</code> carries name, type, and primary-key flag, driving type-checked inserts.</li>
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
          <ul>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/memento" className="content-internal-link">Memento Pattern</Link> (Transaction Snapshots)</strong>:
              <code>Transaction.begin()</code> asks every table for a copy of its rows through <code>getRawRows()</code>, and <code>rollback()</code> hands each copy back to <code>restoreRows()</code>, which builds the restored rows and indexes first and swaps them in only if every row is valid. There are no command objects and no undo log, so commit simply discards the copies.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/iterator" className="content-internal-link">Iterator Pattern</Link> (Row Deletion)</strong>:
              In the Java blueprint, <code>Table.delete</code> walks the row list with an explicit <code>Iterator</code> and calls <code>iterator.remove()</code> on each row that matches the predicate, then drops that row from every index. Removing through the iterator keeps the traversal safe while the list shrinks. The TypeScript and Python blueprints implement the same <code>delete</code> by scanning the rows (backwards in TypeScript, with a survivors list in Python), so the removal is equally safe while the list shrinks.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Table</code> manages row storage; <code>Transaction</code> tracks catalog states; <code>Database</code> manages table registers.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Query Pipeline, Indexing & Snapshot Transactions",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Three mechanisms make this a real database rather than a list of maps: a composable query pipeline, hash indexes for fast lookups and uniqueness, and snapshot isolation for transactions.</p>
          <h3>SELECT As A Filter, Sort, Project, Limit Pipeline</h3>
          <p>A query is expressed as four independent stages rather than one monolithic method. The WHERE clause is a predicate that filters rows, ORDER BY is a comparator that sorts the survivors, LIMIT truncates, and the projection picks the requested columns. Modelling each clause as a plain function makes the query engine trivially extensible and mirrors how real planners compose operators.</p>
          <ol>
            <li>Scan rows and keep those satisfying the WHERE predicate.</li>
            <li>Sort the matches with the ORDER BY comparator if present.</li>
            <li>Truncate to the LIMIT.</li>
            <li>Project only the requested columns into fresh rows.</li>
          </ol>
          <h3>Hash Indexes For Lookups And Primary Keys</h3>
          <p>Each indexed column maintains a map from value to the list of rows holding that value. This turns an equality lookup from an O(n) scan into an O(1) probe, and it is also how primary-key uniqueness is enforced cheaply: an insert checks the primary-key index for the incoming value before committing the row. Indexes are maintained incrementally on every insert and delete so they never drift from the data.</p>
          <h3>Transactions By Snapshot And Restore</h3>
          <p>The aha moment for transactions is choosing simplicity over a write-ahead log. On begin, the transaction copies every table&rsquo;s rows into a snapshot. Commit simply discards the snapshot, while rollback restores each table from its snapshot, rebuilding indexes in the process. This gives clean all-or-nothing semantics for an in-memory engine without the machinery of per-operation undo records, trading extra memory for a dramatically simpler and less error-prone rollback.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Transaction & Rollback Lifecycle</h3>
          <ol>
            <li>Caller starts a transaction: <code>tx.begin()</code> marks it active.</li>
            <li>The transaction copies the rows of every table with <code>getRawRows()</code> and keeps the copies as snapshots.</li>
            <li>Caller performs an insert: <code>users.insert(row)</code> runs against the live table.
              <ol type="a">
                <li>Validate columns against target types.</li>
                <li>Check the primary key index for a duplicate, then store a copy of the row and update the indexes.</li>
              </ol>
            </li>
            <li>If the caller executes <code>commit()</code>: discard the snapshots and mark the transaction inactive.</li>
            <li>If the caller executes <code>rollback()</code>:
              <ol type="a">
                <li>For each table, <code>restoreRows(snapshot)</code> validates the snapshot rows and builds a fresh row list and fresh indexes on the side.</li>
                <li>Only when the build succeeds, swap them in, which removes the rows added during the transaction and rebuilds every index. A bad row aborts before the live table changes.</li>
              </ol>
            </li>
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
            When multiple threads insert, select, and delete rows in parallel:
          </p>
          <ul>
            <li><strong>Read-Write Locking</strong>: The Java <code>Table</code> guards its rows, schema and indexes with a <Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link>. <code>select</code> and <code>getRawRows</code> take the read lock so queries run in parallel, while <code>addColumn</code>, <code>insert</code>, <code>delete</code> and <code>restoreRows</code> take the write lock, so a delete never interleaves with an insert or a select. <code>restoreRows</code> builds the restored state and swaps it in while it holds the write lock, so readers never see a half filled table. The Python <code>Table</code> uses one reentrant mutex for reads, inserts and deletes, and the TypeScript blueprint has no lock because it runs on a single thread.</li>
            <li><strong>Snapshots Are For Rollback, Not Isolation</strong>: A transaction writes straight to the live tables and keeps its snapshot only to undo those writes. Another thread can therefore read uncommitted rows, and a rollback also overwrites whatever other threads changed after <code>begin</code>. Real isolation would need versioned rows or a lock held for the whole transaction.</li>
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
          <p>Clean reference designs demonstrating the query pipeline, indexing, and snapshot transactions in Java, TypeScript, and Python.</p>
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
          <p>An in-memory SQL database is a storage engine with indexing, querying, and transactions, so it connects to other infrastructure and data-structure designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> is the simpler storage engine this generalises with schema and queries.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/31-in-memory-cache-lru" className="content-internal-link">In-Memory Cache (LRU/LFU)</Link> shares the concurrent in-memory store with its own eviction twist.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/25-search-engine-trie" className="content-internal-link">Search Engine with Trie</Link> is another indexing-heavy query engine.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/memento" className="content-internal-link">Memento</Link> captures table snapshots for transactional rollback.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates row storage, snapshots and the table registry.</li>
          </ul>
        </div>
      ),
    },
  ],
};
