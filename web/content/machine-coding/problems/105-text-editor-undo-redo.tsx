import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Text Editor with Undo and Redo";
export const summary = "Design the editing core of a text editor where every change is a Command object with execute and undo, a bounded two-stack history coalesces fast typing into one step, a Memento restores the caret, and observers refresh the view.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "Command, Memento, Undo Stack";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;

// Memento: an immutable snapshot of the caret, taken before every edit.
record CursorMemento(int position) {}

class Cursor {
    private int position = 0;

    public int position() { return position; }
    public void moveTo(int position) { this.position = position; }
    public CursorMemento save() { return new CursorMemento(position); }
    public void restore(CursorMemento memento) { this.position = memento.position(); }
}

class Document {
    private final StringBuilder text = new StringBuilder();
    private final Cursor cursor = new Cursor();

    public String text() { return text.toString(); }
    public int length() { return text.length(); }
    public Cursor cursor() { return cursor; }

    public void insert(int position, String s) {
        checkPosition(position);
        text.insert(position, s);
    }

    public String delete(int position, int length) {
        checkRange(position, length);
        String removed = text.substring(position, position + length);
        text.delete(position, position + length);
        return removed;
    }

    public String replace(int position, int length, String s) {
        checkRange(position, length);
        String old = text.substring(position, position + length);
        text.replace(position, position + length, s);
        return old;
    }

    private void checkPosition(int position) {
        if (position < 0 || position > text.length()) {
            throw new IllegalArgumentException("Position " + position + " is outside 0.." + text.length());
        }
    }

    private void checkRange(int position, int length) {
        if (position < 0 || length < 0 || position + length > text.length()) {
            throw new IllegalArgumentException("Range " + position + "+" + length + " is outside 0.." + text.length());
        }
    }
}

interface Command {
    void execute(Document doc);
    void undo(Document doc);
    String describe();
    default boolean tryMerge(Command next) { return false; }
}

class InsertCommand implements Command {
    private final int position;
    private String text;
    private final CursorMemento before;

    public InsertCommand(int position, String text, CursorMemento before) {
        this.position = position;
        this.text = text;
        this.before = before;
    }

    public void execute(Document doc) {
        doc.insert(position, text);
        doc.cursor().moveTo(position + text.length());
    }

    public void undo(Document doc) {
        doc.delete(position, text.length());
        doc.cursor().restore(before);
    }

    // Typing coalesces only when the next character lands exactly where this run ends.
    public boolean tryMerge(Command next) {
        if (!(next instanceof InsertCommand other)) return false;
        if (other.position != position + text.length()) return false;
        text += other.text;
        return true;
    }

    public String describe() { return "Insert('" + text + "' @" + position + ")"; }
}

class DeleteCommand implements Command {
    private final int position;
    private final int length;
    private final CursorMemento before;
    private String removed;

    public DeleteCommand(int position, int length, CursorMemento before) {
        this.position = position;
        this.length = length;
        this.before = before;
    }

    public void execute(Document doc) {
        removed = doc.delete(position, length);
        doc.cursor().moveTo(position);
    }

    public void undo(Document doc) {
        doc.insert(position, removed);
        doc.cursor().restore(before);
    }

    public String describe() { return "Delete('" + removed + "' @" + position + ")"; }
}

class ReplaceCommand implements Command {
    private final int position;
    private final int length;
    private final String replacement;
    private final CursorMemento before;
    private String replaced;

    public ReplaceCommand(int position, int length, String replacement, CursorMemento before) {
        this.position = position;
        this.length = length;
        this.replacement = replacement;
        this.before = before;
    }

    public void execute(Document doc) {
        replaced = doc.replace(position, length, replacement);
        doc.cursor().moveTo(position + replacement.length());
    }

    public void undo(Document doc) {
        doc.replace(position, replacement.length(), replaced);
        doc.cursor().restore(before);
    }

    public String describe() { return "Replace('" + replaced + "' -> '" + replacement + "' @" + position + ")"; }
}

class UndoRedoManager {
    private final int maxHistory;
    private final long coalesceWindowMs;
    private final Deque<Command> undoStack = new ArrayDeque<>();
    private final Deque<Command> redoStack = new ArrayDeque<>();
    private boolean typingRunOpen = false;
    private long lastTypedAt = 0;

    public UndoRedoManager(int maxHistory, long coalesceWindowMs) {
        if (maxHistory < 1) throw new IllegalArgumentException("maxHistory must be at least 1");
        this.maxHistory = maxHistory;
        this.coalesceWindowMs = coalesceWindowMs;
    }

    public void execute(Command command, Document doc, boolean typing, long nowMs) {
        command.execute(doc);          // throws before any stack changes if the edit is invalid
        redoStack.clear();             // a new edit abandons the undone future
        boolean merged = typing
                && typingRunOpen
                && nowMs - lastTypedAt <= coalesceWindowMs
                && !undoStack.isEmpty()
                && undoStack.peekLast().tryMerge(command);
        if (!merged) {
            undoStack.addLast(command);
            if (undoStack.size() > maxHistory) undoStack.pollFirst();   // evict the oldest step
        }
        typingRunOpen = typing;
        lastTypedAt = nowMs;
    }

    public boolean undo(Document doc) {
        Command command = undoStack.pollLast();
        if (command == null) return false;
        command.undo(doc);
        redoStack.addLast(command);
        typingRunOpen = false;
        return true;
    }

    public boolean redo(Document doc) {
        Command command = redoStack.pollLast();
        if (command == null) return false;
        command.execute(doc);
        undoStack.addLast(command);
        typingRunOpen = false;
        return true;
    }

    // Any non-typing action ends the current typing run, so the next keystroke starts a new step.
    public void seal() { typingRunOpen = false; }

    public int undoDepth() { return undoStack.size(); }
    public int redoDepth() { return redoStack.size(); }

    public List<String> labels() {
        List<String> labels = new ArrayList<>();
        for (Command command : undoStack) labels.add(command.describe());
        return labels;
    }
}

interface EditorObserver {
    void onChange(String text, int cursor);
}

class TextEditor {
    private final Document doc = new Document();
    private final UndoRedoManager history;
    private final LongSupplier clock;
    private final List<EditorObserver> observers = new ArrayList<>();

    public TextEditor(int maxHistory, long coalesceWindowMs, LongSupplier clock) {
        this.history = new UndoRedoManager(maxHistory, coalesceWindowMs);
        this.clock = clock;
    }

    // Every public method takes the editor's monitor: one lock guards text, caret and both stacks.
    public synchronized void addObserver(EditorObserver observer) { observers.add(observer); }

    public synchronized void type(char ch) {
        Command command = new InsertCommand(doc.cursor().position(), String.valueOf(ch), doc.cursor().save());
        history.execute(command, doc, true, clock.getAsLong());
        notifyObservers();
    }

    public synchronized void deleteRange(int position, int length) {
        if (length < 1) throw new IllegalArgumentException("Length must be positive");
        history.execute(new DeleteCommand(position, length, doc.cursor().save()), doc, false, clock.getAsLong());
        notifyObservers();
    }

    public synchronized void replace(int position, int length, String replacement) {
        if (length < 1) throw new IllegalArgumentException("Length must be positive");
        history.execute(new ReplaceCommand(position, length, replacement, doc.cursor().save()), doc, false, clock.getAsLong());
        notifyObservers();
    }

    public synchronized void moveCursor(int position) {
        if (position < 0 || position > doc.length()) throw new IllegalArgumentException("Cursor " + position + " is outside the text");
        doc.cursor().moveTo(position);
        history.seal();
        notifyObservers();
    }

    public synchronized boolean undo() {
        boolean changed = history.undo(doc);
        if (changed) notifyObservers();
        return changed;
    }

    public synchronized boolean redo() {
        boolean changed = history.redo(doc);
        if (changed) notifyObservers();
        return changed;
    }

    public synchronized String text() { return doc.text(); }
    public synchronized int cursor() { return doc.cursor().position(); }
    public synchronized int undoDepth() { return history.undoDepth(); }
    public synchronized int redoDepth() { return history.redoDepth(); }
    public synchronized List<String> historyLabels() { return history.labels(); }

    private void notifyObservers() {
        String text = doc.text();
        int cursor = doc.cursor().position();
        for (EditorObserver observer : observers) observer.onChange(text, cursor);
    }
}

// Stand-in for a UI: counts refreshes and remembers what it last drew, with | as the caret.
class StatusBar implements EditorObserver {
    int refreshes = 0;
    String lastView = "";

    public void onChange(String text, int cursor) {
        refreshes++;
        lastView = text.substring(0, cursor) + "|" + text.substring(cursor);
    }
}

public class Main {
    private static void show(TextEditor editor, String label) {
        System.out.println(label + " -> text='" + editor.text() + "' cursor=" + editor.cursor()
                + " undo=" + editor.undoDepth() + " redo=" + editor.redoDepth());
    }

    public static void main(String[] args) throws Exception {
        AtomicLong now = new AtomicLong(0);
        TextEditor editor = new TextEditor(4, 500, now::get);
        StatusBar bar = new StatusBar();
        editor.addObserver(bar);

        System.out.println("--- Typing and coalescing ---");
        for (char ch : "Hello".toCharArray()) { editor.type(ch); now.addAndGet(100); }
        show(editor, "typed Hello (5 keystrokes, one step)");
        editor.moveCursor(5);
        for (char ch : " world".toCharArray()) { editor.type(ch); now.addAndGet(100); }
        show(editor, "cursor move sealed the run, typed ' world'");
        now.addAndGet(2000);
        editor.type('!');
        show(editor, "paused past the 500ms window, typed '!'");

        System.out.println("--- Undo, redo and the redo stack ---");
        editor.undo();
        show(editor, "undo");
        editor.undo();
        show(editor, "undo");
        editor.redo();
        show(editor, "redo");
        editor.type('?');
        show(editor, "typed '?' after an undo, redo history dropped");
        System.out.println("redo available: " + editor.redo());

        System.out.println("--- Replace, delete and bounded history (max 4) ---");
        editor.replace(0, 5, "Howdy");
        show(editor, "replace Hello with Howdy");
        editor.deleteRange(11, 1);
        show(editor, "delete the '?'");
        System.out.println("history: " + editor.historyLabels());
        try {
            editor.deleteRange(40, 2);
        } catch (IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage() + ", undo depth still " + editor.undoDepth());
        }

        System.out.println("--- Undo until the history is exhausted ---");
        int steps = 0;
        while (editor.undo()) { steps++; show(editor, "undo #" + steps); }
        System.out.println("steps undone: " + steps + ", the evicted first step stays: '" + editor.text() + "'");
        System.out.println("observer refreshes: " + bar.refreshes + ", last view: " + bar.lastView);

        System.out.println("--- Concurrency: 4 typists, then 4 threads racing undo and redo ---");
        TextEditor shared = new TextEditor(100, 1_000, () -> 0L);
        Thread[] typists = new Thread[4];
        for (int i = 0; i < typists.length; i++) {
            typists[i] = new Thread(() -> { for (int j = 0; j < 250; j++) shared.type('a'); });
            typists[i].start();
        }
        for (Thread t : typists) t.join();
        System.out.println("typed length=" + shared.text().length() + " undoDepth=" + shared.undoDepth());

        Thread[] racers = new Thread[4];
        for (int i = 0; i < racers.length; i++) {
            racers[i] = new Thread(() -> { for (int j = 0; j < 100; j++) { shared.undo(); shared.redo(); } });
            racers[i].start();
        }
        for (Thread t : racers) t.join();
        int length = shared.text().length();
        boolean consistent = shared.undoDepth() + shared.redoDepth() == 1
                && length == (shared.redoDepth() == 1 ? 0 : 1000);
        System.out.println("after the race: step is in exactly one stack and text matches it: " + consistent);
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────

// Memento: an immutable snapshot of the caret, taken before every edit.
class CursorMemento {
  constructor(readonly position: number) {}
}

class Cursor {
  private pos = 0;

  position(): number { return this.pos; }
  moveTo(position: number): void { this.pos = position; }
  save(): CursorMemento { return new CursorMemento(this.pos); }
  restore(memento: CursorMemento): void { this.pos = memento.position; }
}

class Document {
  private chars = "";
  private readonly caret = new Cursor();

  text(): string { return this.chars; }
  length(): number { return this.chars.length; }
  cursor(): Cursor { return this.caret; }

  insert(position: number, s: string): void {
    this.checkPosition(position);
    this.chars = this.chars.slice(0, position) + s + this.chars.slice(position);
  }

  delete(position: number, length: number): string {
    this.checkRange(position, length);
    const removed = this.chars.slice(position, position + length);
    this.chars = this.chars.slice(0, position) + this.chars.slice(position + length);
    return removed;
  }

  replace(position: number, length: number, s: string): string {
    this.checkRange(position, length);
    const old = this.chars.slice(position, position + length);
    this.chars = this.chars.slice(0, position) + s + this.chars.slice(position + length);
    return old;
  }

  private checkPosition(position: number): void {
    if (position < 0 || position > this.chars.length) {
      throw new RangeError("Position " + position + " is outside 0.." + this.chars.length);
    }
  }

  private checkRange(position: number, length: number): void {
    if (position < 0 || length < 0 || position + length > this.chars.length) {
      throw new RangeError("Range " + position + "+" + length + " is outside 0.." + this.chars.length);
    }
  }
}

interface Command {
  execute(doc: Document): void;
  undo(doc: Document): void;
  describe(): string;
  tryMerge(next: Command): boolean;
}

class InsertCommand implements Command {
  constructor(
    readonly position: number,
    private text: string,
    private readonly before: CursorMemento,
  ) {}

  execute(doc: Document): void {
    doc.insert(this.position, this.text);
    doc.cursor().moveTo(this.position + this.text.length);
  }

  undo(doc: Document): void {
    doc.delete(this.position, this.text.length);
    doc.cursor().restore(this.before);
  }

  // Typing coalesces only when the next character lands exactly where this run ends.
  tryMerge(next: Command): boolean {
    if (!(next instanceof InsertCommand)) return false;
    if (next.position !== this.position + this.text.length) return false;
    this.text += next.text;
    return true;
  }

  describe(): string { return "Insert('" + this.text + "' @" + this.position + ")"; }
}

class DeleteCommand implements Command {
  private removed = "";

  constructor(
    private readonly position: number,
    private readonly length: number,
    private readonly before: CursorMemento,
  ) {}

  execute(doc: Document): void {
    this.removed = doc.delete(this.position, this.length);
    doc.cursor().moveTo(this.position);
  }

  undo(doc: Document): void {
    doc.insert(this.position, this.removed);
    doc.cursor().restore(this.before);
  }

  tryMerge(_next: Command): boolean { return false; }

  describe(): string { return "Delete('" + this.removed + "' @" + this.position + ")"; }
}

class ReplaceCommand implements Command {
  private replaced = "";

  constructor(
    private readonly position: number,
    private readonly length: number,
    private readonly replacement: string,
    private readonly before: CursorMemento,
  ) {}

  execute(doc: Document): void {
    this.replaced = doc.replace(this.position, this.length, this.replacement);
    doc.cursor().moveTo(this.position + this.replacement.length);
  }

  undo(doc: Document): void {
    doc.replace(this.position, this.replacement.length, this.replaced);
    doc.cursor().restore(this.before);
  }

  tryMerge(_next: Command): boolean { return false; }

  describe(): string {
    return "Replace('" + this.replaced + "' -> '" + this.replacement + "' @" + this.position + ")";
  }
}

class UndoRedoManager {
  private readonly undoStack: Command[] = [];
  private readonly redoStack: Command[] = [];
  private typingRunOpen = false;
  private lastTypedAt = 0;

  constructor(private readonly maxHistory: number, private readonly coalesceWindowMs: number) {
    if (maxHistory < 1) throw new RangeError("maxHistory must be at least 1");
  }

  execute(command: Command, doc: Document, typing: boolean, nowMs: number): void {
    command.execute(doc);          // throws before any stack changes if the edit is invalid
    this.redoStack.length = 0;     // a new edit abandons the undone future
    const top = this.undoStack[this.undoStack.length - 1];
    const merged =
      typing &&
      this.typingRunOpen &&
      nowMs - this.lastTypedAt <= this.coalesceWindowMs &&
      top !== undefined &&
      top.tryMerge(command);
    if (!merged) {
      this.undoStack.push(command);
      if (this.undoStack.length > this.maxHistory) this.undoStack.shift();   // evict the oldest step
    }
    this.typingRunOpen = typing;
    this.lastTypedAt = nowMs;
  }

  undo(doc: Document): boolean {
    const command = this.undoStack.pop();
    if (command === undefined) return false;
    command.undo(doc);
    this.redoStack.push(command);
    this.typingRunOpen = false;
    return true;
  }

  redo(doc: Document): boolean {
    const command = this.redoStack.pop();
    if (command === undefined) return false;
    command.execute(doc);
    this.undoStack.push(command);
    this.typingRunOpen = false;
    return true;
  }

  // Any non-typing action ends the current typing run, so the next keystroke starts a new step.
  seal(): void { this.typingRunOpen = false; }

  undoDepth(): number { return this.undoStack.length; }
  redoDepth(): number { return this.redoStack.length; }
  labels(): string[] { return this.undoStack.map((c) => c.describe()); }
}

interface EditorObserver {
  onChange(text: string, cursor: number): void;
}

class TextEditor {
  private readonly doc = new Document();
  private readonly history: UndoRedoManager;
  private readonly observers: EditorObserver[] = [];

  constructor(maxHistory: number, coalesceWindowMs: number, private readonly clock: () => number) {
    this.history = new UndoRedoManager(maxHistory, coalesceWindowMs);
  }

  // Every method below is synchronous and never awaits, so the single-threaded event loop
  // already makes each edit, undo and redo atomic. That is this language's "document lock".
  addObserver(observer: EditorObserver): void { this.observers.push(observer); }

  type(ch: string): void {
    const command = new InsertCommand(this.doc.cursor().position(), ch, this.doc.cursor().save());
    this.history.execute(command, this.doc, true, this.clock());
    this.notifyObservers();
  }

  deleteRange(position: number, length: number): void {
    if (length < 1) throw new RangeError("Length must be positive");
    this.history.execute(new DeleteCommand(position, length, this.doc.cursor().save()), this.doc, false, this.clock());
    this.notifyObservers();
  }

  replace(position: number, length: number, replacement: string): void {
    if (length < 1) throw new RangeError("Length must be positive");
    const command = new ReplaceCommand(position, length, replacement, this.doc.cursor().save());
    this.history.execute(command, this.doc, false, this.clock());
    this.notifyObservers();
  }

  moveCursor(position: number): void {
    if (position < 0 || position > this.doc.length()) throw new RangeError("Cursor " + position + " is outside the text");
    this.doc.cursor().moveTo(position);
    this.history.seal();
    this.notifyObservers();
  }

  undo(): boolean {
    const changed = this.history.undo(this.doc);
    if (changed) this.notifyObservers();
    return changed;
  }

  redo(): boolean {
    const changed = this.history.redo(this.doc);
    if (changed) this.notifyObservers();
    return changed;
  }

  text(): string { return this.doc.text(); }
  cursor(): number { return this.doc.cursor().position(); }
  undoDepth(): number { return this.history.undoDepth(); }
  redoDepth(): number { return this.history.redoDepth(); }
  historyLabels(): string[] { return this.history.labels(); }

  private notifyObservers(): void {
    const text = this.doc.text();
    const cursor = this.doc.cursor().position();
    for (const observer of this.observers) observer.onChange(text, cursor);
  }
}

// Stand-in for a UI: counts refreshes and remembers what it last drew, with | as the caret.
class StatusBar implements EditorObserver {
  refreshes = 0;
  lastView = "";

  onChange(text: string, cursor: number): void {
    this.refreshes++;
    this.lastView = text.slice(0, cursor) + "|" + text.slice(cursor);
  }
}

function show(editor: TextEditor, label: string): void {
  console.log(label + " -> text='" + editor.text() + "' cursor=" + editor.cursor() +
    " undo=" + editor.undoDepth() + " redo=" + editor.redoDepth());
}

function main(): void {
  let now = 0;
  const editor = new TextEditor(4, 500, () => now);
  const bar = new StatusBar();
  editor.addObserver(bar);

  console.log("--- Typing and coalescing ---");
  for (const ch of "Hello") { editor.type(ch); now += 100; }
  show(editor, "typed Hello (5 keystrokes, one step)");
  editor.moveCursor(5);
  for (const ch of " world") { editor.type(ch); now += 100; }
  show(editor, "cursor move sealed the run, typed ' world'");
  now += 2000;
  editor.type("!");
  show(editor, "paused past the 500ms window, typed '!'");

  console.log("--- Undo, redo and the redo stack ---");
  editor.undo();
  show(editor, "undo");
  editor.undo();
  show(editor, "undo");
  editor.redo();
  show(editor, "redo");
  editor.type("?");
  show(editor, "typed '?' after an undo, redo history dropped");
  console.log("redo available: " + editor.redo());

  console.log("--- Replace, delete and bounded history (max 4) ---");
  editor.replace(0, 5, "Howdy");
  show(editor, "replace Hello with Howdy");
  editor.deleteRange(11, 1);
  show(editor, "delete the '?'");
  console.log("history: [" + editor.historyLabels().join(", ") + "]");
  try {
    editor.deleteRange(40, 2);
  } catch (e) {
    console.log("rejected: " + (e as Error).message + ", undo depth still " + editor.undoDepth());
  }

  console.log("--- Undo until the history is exhausted ---");
  let steps = 0;
  while (editor.undo()) { steps++; show(editor, "undo #" + steps); }
  console.log("steps undone: " + steps + ", the evicted first step stays: '" + editor.text() + "'");
  console.log("observer refreshes: " + bar.refreshes + ", last view: " + bar.lastView);

  console.log("--- Stress run: 1000 keystrokes, then 400 undo and redo pairs ---");
  const shared = new TextEditor(100, 1000, () => 0);
  for (let i = 0; i < 1000; i++) shared.type("a");
  console.log("typed length=" + shared.text().length + " undoDepth=" + shared.undoDepth());
  for (let i = 0; i < 400; i++) { shared.undo(); shared.redo(); }
  const consistent = shared.undoDepth() + shared.redoDepth() === 1 &&
    shared.text().length === (shared.redoDepth() === 1 ? 0 : 1000);
  console.log("after undo/redo calls: step is in exactly one stack and text matches it: " + consistent);
}

main();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import threading
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass
from typing import Callable, Deque, List, Protocol


# Memento: an immutable snapshot of the caret, taken before every edit.
@dataclass(frozen=True)
class CursorMemento:
    position: int


class Cursor:
    def __init__(self) -> None:
        self._position = 0

    def position(self) -> int:
        return self._position

    def move_to(self, position: int) -> None:
        self._position = position

    def save(self) -> CursorMemento:
        return CursorMemento(self._position)

    def restore(self, memento: CursorMemento) -> None:
        self._position = memento.position


class Document:
    def __init__(self) -> None:
        self._text = ""
        self._cursor = Cursor()

    def text(self) -> str:
        return self._text

    def length(self) -> int:
        return len(self._text)

    def cursor(self) -> Cursor:
        return self._cursor

    def insert(self, position: int, s: str) -> None:
        self._check_position(position)
        self._text = self._text[:position] + s + self._text[position:]

    def delete(self, position: int, length: int) -> str:
        self._check_range(position, length)
        removed = self._text[position:position + length]
        self._text = self._text[:position] + self._text[position + length:]
        return removed

    def replace(self, position: int, length: int, s: str) -> str:
        self._check_range(position, length)
        old = self._text[position:position + length]
        self._text = self._text[:position] + s + self._text[position + length:]
        return old

    def _check_position(self, position: int) -> None:
        if position < 0 or position > len(self._text):
            raise ValueError(f"Position {position} is outside 0..{len(self._text)}")

    def _check_range(self, position: int, length: int) -> None:
        if position < 0 or length < 0 or position + length > len(self._text):
            raise ValueError(f"Range {position}+{length} is outside 0..{len(self._text)}")


class Command(ABC):
    @abstractmethod
    def execute(self, doc: Document) -> None: ...

    @abstractmethod
    def undo(self, doc: Document) -> None: ...

    @abstractmethod
    def describe(self) -> str: ...

    def try_merge(self, nxt: "Command") -> bool:
        return False


class InsertCommand(Command):
    def __init__(self, position: int, text: str, before: CursorMemento) -> None:
        self.position = position
        self.text = text
        self._before = before

    def execute(self, doc: Document) -> None:
        doc.insert(self.position, self.text)
        doc.cursor().move_to(self.position + len(self.text))

    def undo(self, doc: Document) -> None:
        doc.delete(self.position, len(self.text))
        doc.cursor().restore(self._before)

    # Typing coalesces only when the next character lands exactly where this run ends.
    def try_merge(self, nxt: Command) -> bool:
        if not isinstance(nxt, InsertCommand):
            return False
        if nxt.position != self.position + len(self.text):
            return False
        self.text += nxt.text
        return True

    def describe(self) -> str:
        return f"Insert('{self.text}' @{self.position})"


class DeleteCommand(Command):
    def __init__(self, position: int, length: int, before: CursorMemento) -> None:
        self._position = position
        self._length = length
        self._before = before
        self._removed = ""

    def execute(self, doc: Document) -> None:
        self._removed = doc.delete(self._position, self._length)
        doc.cursor().move_to(self._position)

    def undo(self, doc: Document) -> None:
        doc.insert(self._position, self._removed)
        doc.cursor().restore(self._before)

    def describe(self) -> str:
        return f"Delete('{self._removed}' @{self._position})"


class ReplaceCommand(Command):
    def __init__(self, position: int, length: int, replacement: str, before: CursorMemento) -> None:
        self._position = position
        self._length = length
        self._replacement = replacement
        self._before = before
        self._replaced = ""

    def execute(self, doc: Document) -> None:
        self._replaced = doc.replace(self._position, self._length, self._replacement)
        doc.cursor().move_to(self._position + len(self._replacement))

    def undo(self, doc: Document) -> None:
        doc.replace(self._position, len(self._replacement), self._replaced)
        doc.cursor().restore(self._before)

    def describe(self) -> str:
        return f"Replace('{self._replaced}' -> '{self._replacement}' @{self._position})"


class UndoRedoManager:
    def __init__(self, max_history: int, coalesce_window_ms: int) -> None:
        if max_history < 1:
            raise ValueError("max_history must be at least 1")
        self._max_history = max_history
        self._window = coalesce_window_ms
        self._undo_stack: Deque[Command] = deque()
        self._redo_stack: Deque[Command] = deque()
        self._typing_run_open = False
        self._last_typed_at = 0

    def execute(self, command: Command, doc: Document, typing: bool, now_ms: int) -> None:
        command.execute(doc)           # raises before any stack changes if the edit is invalid
        self._redo_stack.clear()       # a new edit abandons the undone future
        merged = (
            typing
            and self._typing_run_open
            and now_ms - self._last_typed_at <= self._window
            and len(self._undo_stack) > 0
            and self._undo_stack[-1].try_merge(command)
        )
        if not merged:
            self._undo_stack.append(command)
            if len(self._undo_stack) > self._max_history:
                self._undo_stack.popleft()   # evict the oldest step
        self._typing_run_open = typing
        self._last_typed_at = now_ms

    def undo(self, doc: Document) -> bool:
        if not self._undo_stack:
            return False
        command = self._undo_stack.pop()
        command.undo(doc)
        self._redo_stack.append(command)
        self._typing_run_open = False
        return True

    def redo(self, doc: Document) -> bool:
        if not self._redo_stack:
            return False
        command = self._redo_stack.pop()
        command.execute(doc)
        self._undo_stack.append(command)
        self._typing_run_open = False
        return True

    # Any non-typing action ends the current typing run, so the next keystroke starts a new step.
    def seal(self) -> None:
        self._typing_run_open = False

    def undo_depth(self) -> int:
        return len(self._undo_stack)

    def redo_depth(self) -> int:
        return len(self._redo_stack)

    def labels(self) -> List[str]:
        return [command.describe() for command in self._undo_stack]


class EditorObserver(Protocol):
    def on_change(self, text: str, cursor: int) -> None: ...


class TextEditor:
    def __init__(self, max_history: int, coalesce_window_ms: int, clock: Callable[[], int]) -> None:
        self._doc = Document()
        self._history = UndoRedoManager(max_history, coalesce_window_ms)
        self._clock = clock
        self._observers: List[EditorObserver] = []
        # One reentrant lock guards text, caret and both stacks, so an edit and an undo never interleave.
        self._lock = threading.RLock()

    def add_observer(self, observer: EditorObserver) -> None:
        with self._lock:
            self._observers.append(observer)

    def type(self, ch: str) -> None:
        with self._lock:
            command = InsertCommand(self._doc.cursor().position(), ch, self._doc.cursor().save())
            self._history.execute(command, self._doc, True, self._clock())
            self._notify()

    def delete_range(self, position: int, length: int) -> None:
        if length < 1:
            raise ValueError("Length must be positive")
        with self._lock:
            command = DeleteCommand(position, length, self._doc.cursor().save())
            self._history.execute(command, self._doc, False, self._clock())
            self._notify()

    def replace(self, position: int, length: int, replacement: str) -> None:
        if length < 1:
            raise ValueError("Length must be positive")
        with self._lock:
            command = ReplaceCommand(position, length, replacement, self._doc.cursor().save())
            self._history.execute(command, self._doc, False, self._clock())
            self._notify()

    def move_cursor(self, position: int) -> None:
        with self._lock:
            if position < 0 or position > self._doc.length():
                raise ValueError(f"Cursor {position} is outside the text")
            self._doc.cursor().move_to(position)
            self._history.seal()
            self._notify()

    def undo(self) -> bool:
        with self._lock:
            changed = self._history.undo(self._doc)
            if changed:
                self._notify()
            return changed

    def redo(self) -> bool:
        with self._lock:
            changed = self._history.redo(self._doc)
            if changed:
                self._notify()
            return changed

    def text(self) -> str:
        with self._lock:
            return self._doc.text()

    def cursor(self) -> int:
        with self._lock:
            return self._doc.cursor().position()

    def undo_depth(self) -> int:
        with self._lock:
            return self._history.undo_depth()

    def redo_depth(self) -> int:
        with self._lock:
            return self._history.redo_depth()

    def history_labels(self) -> List[str]:
        with self._lock:
            return self._history.labels()

    def _notify(self) -> None:
        text = self._doc.text()
        cursor = self._doc.cursor().position()
        for observer in self._observers:
            observer.on_change(text, cursor)


# Stand-in for a UI: counts refreshes and remembers what it last drew, with | as the caret.
class StatusBar:
    def __init__(self) -> None:
        self.refreshes = 0
        self.last_view = ""

    def on_change(self, text: str, cursor: int) -> None:
        self.refreshes += 1
        self.last_view = text[:cursor] + "|" + text[cursor:]


def show(editor: TextEditor, label: str) -> None:
    print(f"{label} -> text='{editor.text()}' cursor={editor.cursor()} "
          f"undo={editor.undo_depth()} redo={editor.redo_depth()}")


if __name__ == "__main__":
    now = [0]
    editor = TextEditor(4, 500, lambda: now[0])
    bar = StatusBar()
    editor.add_observer(bar)

    print("--- Typing and coalescing ---")
    for ch in "Hello":
        editor.type(ch)
        now[0] += 100
    show(editor, "typed Hello (5 keystrokes, one step)")
    editor.move_cursor(5)
    for ch in " world":
        editor.type(ch)
        now[0] += 100
    show(editor, "cursor move sealed the run, typed ' world'")
    now[0] += 2000
    editor.type("!")
    show(editor, "paused past the 500ms window, typed '!'")

    print("--- Undo, redo and the redo stack ---")
    editor.undo()
    show(editor, "undo")
    editor.undo()
    show(editor, "undo")
    editor.redo()
    show(editor, "redo")
    editor.type("?")
    show(editor, "typed '?' after an undo, redo history dropped")
    print(f"redo available: {editor.redo()}")

    print("--- Replace, delete and bounded history (max 4) ---")
    editor.replace(0, 5, "Howdy")
    show(editor, "replace Hello with Howdy")
    editor.delete_range(11, 1)
    show(editor, "delete the '?'")
    print(f"history: [{', '.join(editor.history_labels())}]")
    try:
        editor.delete_range(40, 2)
    except ValueError as e:
        print(f"rejected: {e}, undo depth still {editor.undo_depth()}")

    print("--- Undo until the history is exhausted ---")
    steps = 0
    while editor.undo():
        steps += 1
        show(editor, f"undo #{steps}")
    print(f"steps undone: {steps}, the evicted first step stays: '{editor.text()}'")
    print(f"observer refreshes: {bar.refreshes}, last view: {bar.last_view}")

    print("--- Concurrency: 4 typists, then 4 threads racing undo and redo ---")
    shared = TextEditor(100, 1000, lambda: 0)

    def typist() -> None:
        for _ in range(250):
            shared.type("a")

    typists = [threading.Thread(target=typist) for _ in range(4)]
    for t in typists:
        t.start()
    for t in typists:
        t.join()
    print(f"typed length={len(shared.text())} undoDepth={shared.undo_depth()}")

    def racer() -> None:
        for _ in range(100):
            shared.undo()
            shared.redo()

    racers = [threading.Thread(target=racer) for _ in range(4)]
    for t in racers:
        t.start()
    for t in racers:
        t.join()
    length = len(shared.text())
    consistent = (shared.undo_depth() + shared.redo_depth() == 1
                  and length == (0 if shared.redo_depth() == 1 else 1000))
    print(f"after the race: step is in exactly one stack and text matches it: {consistent}")
`;

export const content: ProblemContent = {
  slug: "105-text-editor-undo-redo",
  quickCard: {
    kind: "lld",
    entities: [
      "TextEditor",
      "Document",
      "Command",
      "InsertCommand",
      "DeleteCommand",
      "UndoRedoManager",
      "CursorMemento",
      "EditorObserver",
    ],
    patterns: [
      { pattern: "Command", where: "`InsertCommand`, `DeleteCommand` and `ReplaceCommand` each run and reverse one edit, so history is just stacks of objects." },
      { pattern: "Memento", where: "`CursorMemento` snapshots only the caret before an edit, so undo restores it without copying the text." },
      { pattern: "Observer", where: "`EditorObserver` listeners get the text and caret after each action, so a view can redraw." },
    ],
    keyIdea: "Store the inverse of each edit, not a copy of the text, so memory scales with what changed. Two stacks drive history, a new edit clears redo, and contiguous keystrokes within a pause window merge so one undo removes a whole typed run.",
    hazard: "An undo can pop a step while a keystroke is merging into it, leaving text and history out of sync. Every `TextEditor` method runs under one lock, `synchronized` in Java and an `RLock` in Python, while TypeScript never awaits mid-edit.",
    extensions: [
      "Multi-cursor edits: one composite command with a child per caret, applied from the last position to the first and undone in reverse.",
      "Macro recording: log each executed command and replay the list as one composite step.",
      "Large files: replace the string with a piece table or gap buffer so an insert stops copying the whole text.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why is the invalid edit executed before any stack changes in UndoRedoManager.execute?",
        answer: "execute calls command.execute first, and Document.insert, delete and replace throw IllegalArgumentException for a bad range. If that happens, redoStack.clear and undoStack.addLast never run, so a rejected edit leaves history untouched, and the demo shows the undo depth unchanged after a bad deleteRange. If the order were reversed, a failed edit would wipe the redo stack and push a command that was never applied, and a later undo would corrupt the text.",
        level: "senior",
      },
      {
        question: "How does typing coalescing work, and when does a run end?",
        answer: "TextEditor.type passes typing true, and UndoRedoManager merges only if a typing run is open, the gap from lastTypedAt is within coalesceWindowMs, and the top command accepts tryMerge. InsertCommand.tryMerge accepts only a keystroke at exactly position plus text length, then appends to its text. moveCursor calls seal, and undo and redo clear typingRunOpen. Delete and replace pass typing false, so they always start a new step. The merged step keeps the first keystroke's cursor memento, so undo returns the caret to the run start.",
        level: "senior",
      },
      {
        question: "Add multi cursor editing. What changes in the Command design?",
        answer: "I would add a CompositeCommand that holds a list of child commands and implements the Command interface. execute applies children from the highest position to the lowest, so earlier offsets stay valid, and undo runs them in reverse. UndoRedoManager needs no change because it sees one Command, so one undo reverses the whole group. Cursor would become a list, and CursorMemento would hold several positions. The failure mode is partial application, so execute must undo already applied children if a later one throws.",
        level: "staff",
      },
      {
        question: "Undo and a keystroke race from two threads. What does the lock protect and what does it not?",
        answer: "Every public TextEditor method is synchronized, so the text, caret, both stacks and the typing run flag change together. Without it, a thread could merge a sixth character into the top InsertCommand while another thread undoes it, leaving a stray character and a step that claims six. The lock does not protect a pair of calls. Checking undoDepth then calling undo can lose the race, so a compound operation or a version number on edits would be needed.",
        level: "staff",
      },
      {
        question: "Observers run inside the lock. What goes wrong and how would you fix it?",
        answer: "notifyObservers is called from synchronized methods, so a slow EditorObserver stalls typing and undo, and one that waits on another thread needing the editor can deadlock. The current code already copies text and cursor into locals before the loop, so the fix is small. Collect those values under the lock, then deliver them after releasing it, ideally by posting to a UI thread queue. The cost is that observers may see an event slightly late, or out of order without a sequence number.",
        level: "staff",
      },
      {
        question: "Large files make Document slow. What changes, and what stays?",
        answer: "Document wraps a StringBuilder, so every insert in the middle shifts the tail, which is O(n). I would swap its internals for a gap buffer or a piece table while keeping insert, delete and replace signatures. The Command classes, UndoRedoManager and TextEditor stay the same, because they only talk to Document. A delete command also stores the removed string, so undoing a large delete holds that text in memory. A piece table can store only a reference to the original piece.",
        level: "senior",
      },
      {
        question: "How do you test coalescing and history eviction deterministically?",
        answer: "TextEditor takes a LongSupplier clock, so a test passes an AtomicLong and advances it by hand instead of sleeping. Type five characters 100 ms apart with a 500 ms window and assert undoDepth is 1, then advance 2000 ms, type again and assert it is 2. For eviction, build the editor with maxHistory 4, do five non typing edits, and assert undoDepth stays 4 and the oldest edit is no longer undoable. Also assert a new edit after undo makes redoDepth zero.",
        level: "senior",
      },
    ],
  },
  title: "Text Editor with Undo and Redo",
  order: 105,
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
              <li><strong>Editing</strong>: Type a character at the caret, delete a range, and replace a range, each expressed as a <code>Command</code> object with <code>execute</code> and <code>undo</code>.</li>
              <li><strong>Undo and Redo</strong>: Walk backwards and forwards through a history that is bounded by a maximum number of steps. The oldest step is evicted when the cap is exceeded.</li>
              <li><strong>Redo Invalidation</strong>: Any new edit that follows an undo clears the redo stack, because those steps describe a future that no longer exists.</li>
              <li><strong>Typing Coalescing</strong>: Consecutive single-character keystrokes merge into one undo step, so one undo removes a whole typed run instead of one letter.</li>
              <li><strong>Caret Restoration</strong>: Undo puts the caret back where it was before the edit, and redo leaves it at the end of the re-applied edit.</li>
              <li><strong>Change Notification</strong>: Observers receive the text and the caret after every action so a view can redraw.</li>
              <li><strong>Thread Safety</strong>: One lock per editor keeps an edit and an undo from interleaving.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Selections or Multiple Carets</strong>: The caret is a single index. A selection would widen <code>CursorMemento</code> to hold an anchor as well.</li>
              <li><strong>No Collaborative Editing</strong>: One user edits one document. Concurrent authors need operational transform or a CRDT, which the concurrency section points to.</li>
              <li><strong>No Rich Text, Files or Persistence</strong>: The document is a plain string held in memory, and the history is not saved across sessions.</li>
              <li><strong>No Unicode Normalisation</strong>: Positions index the language&rsquo;s own string units, which are UTF-16 code units in Java and TypeScript and code points in Python.</li>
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
          <p>The editor is a facade over three collaborators. The <code>Document</code> owns the text and the <code>Cursor</code>, the <code>UndoRedoManager</code> owns the two stacks of <code>Command</code> objects, and the observers receive a callback after each action. Every field and method below mirrors the Java blueprint, and the TypeScript and Python versions use the same names in their own casing.</p>
          <AsciiDiagram diagram={`
Text Editor with Undo and Redo  ·  UML Class Diagram
================================================================================================================

                                        ┌────────────────────────────────────────────┐
                                        │                 TextEditor                 │
                                        │               «synchronized»               │
                                        ├────────────────────────────────────────────┤
                                        │ - doc: Document                            │
                                        │ - history: UndoRedoManager                 │
                                        │ - clock: LongSupplier                      │
                                        │ - observers: List<EditorObserver>          │
                                        ├────────────────────────────────────────────┤
                                        │ + type(ch): void                           │
                                        │ + deleteRange(pos, len): void              │
                                        │ + replace(pos, len, s): void               │
                                        │ + moveCursor(pos): void                    │
                                        │ + undo(): bool                             │
                                        │ + redo(): bool                             │
                                        │ + addObserver(o): void                     │
                                        │ + text(): String                           │
                                        │ + cursor(): int                            │
                                        │ + undoDepth(): int                         │
                                        │ + redoDepth(): int                         │
                                        │ + historyLabels(): List<String>            │
                                        └────────────────────────────────────────────┘
                                        └──────────────────────┬─────────────────────┘
                    ┌──────────────────────────────────────────┼────────────────────────────────────┐
                    │ owns                                     │ owns                               │ notifies
┌───────────────────┬────────────────────┐    ┌────────────────┬───────────────┐    ┌───────────────┬────────────────┐
│            UndoRedoManager             │    │            Document            │    │          «interface»           │
├────────────────────────────────────────┤    ├────────────────────────────────┤    │         EditorObserver         │
│ - maxHistory: int                      │    │ - text: StringBuilder          │    ├────────────────────────────────┤
│ - coalesceWindowMs: long               │    │ - cursor: Cursor               │    │ + onChange(text, cursor): void │
│ - undoStack: Deque<Command>            │    ├────────────────────────────────┤    └────────────────────────────────┘
│ - undoStack: Deque<Command>            │    ├────────────────────────────────┤    └───────────────△────────────────┘
│ - redoStack: Deque<Command>            │    │ + text(): String               │                    ┊ implements
│ - lastTypedAt: long                    │    │ + cursor(): Cursor             │                    ┊
├────────────────────────────────────────┤    │ + insert(pos, s): void         │                    ┊
│ + execute(cmd, doc, typing, now): void │    │ + delete(pos, len): String     │                    ┊
│ + undo(doc): bool                      │    │ + replace(pos, len, s): String │                    ┊
│ + redo(doc): bool                      │    │ - checkPosition(pos): void     │                    ┊
│ + seal(): void                         │    │ - checkRange(pos, len): void   │                    ┊
│ + undoDepth(): int                     │    └────────────────────────────────┘                    ┊
│ + undoDepth(): int                     │    └────────────────┬───────────────┘                    ┊
│ + redoDepth(): int                     │                     ◆ owns                             ┊
│ + labels(): List<String>               │                     │                                    ┊
└───────────────────┬────────────────────┘                     │                                    ┊
                    ◆ holds two stacks of Command              │                                    ┊
                    │                                          │                                    ┊
┌───────────────────┬────────────────────┐    ┌────────────────┬───────────────┐    ┌────────────────────────────────┐
│              «interface»               │    │             Cursor             │    │           StatusBar            │
│                Command                 │    ├────────────────────────────────┤    │   (driver stand-in for a UI)   │
├────────────────────────────────────────┤    │ - position: int                │    ├────────────────────────────────┤
│ + execute(doc): void                   │    ├────────────────────────────────┤    │ + refreshes: int               │
│ + undo(doc): void                      │    │ + position(): int              │    │ + lastView: String             │
│ + describe(): String                   │    │ + moveTo(pos): void            │    ├────────────────────────────────┤
│ + tryMerge(next): bool                 │    │ + save(): CursorMemento        │    │ + onChange(text, cursor): void │
└───────────────────△────────────────────┘    │ + restore(m): void             │    └────────────────────────────────┘
                    ┊ implements                               └────────────────┬───────────────┘
                    ┊                                          ┊ creates
                    ┊                                          ▼
                    ┊                         ┌────────────────┬───────────────┐
                    ┊                         │            «record»            │
                    ┊                         │         CursorMemento          │
                    ┊                         ├────────────────────────────────┤
                    ┊                         │ + position: int  (immutable)   │
                    ┊                         └────────────────────────────────┘
                    ┊
                 ┌┄┄┴┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┬┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┐
                 ┊                                       ┊                                       ┊
┌────────────────┴─────────────────┐    ┌────────────────┴─────────────────┐    ┌────────────────┴─────────────────┐
│          InsertCommand           │    │          DeleteCommand           │    │          ReplaceCommand          │
├──────────────────────────────────┤    ├──────────────────────────────────┤    ├──────────────────────────────────┤
│ - position: int                  │    │ - position: int                  │    │ - position: int                  │
│ - text: String                   │    │ - length: int                    │    │ - length: int                    │
│ - before: CursorMemento          │    │ - before: CursorMemento          │    │ - replacement: String            │
├──────────────────────────────────┤    │ - removed: String                │    │ - before: CursorMemento          │
│ + execute / undo                 │    ├──────────────────────────────────┤    │ - replaced: String               │
│ + tryMerge(next): bool           │    │ + execute / undo                 │    ├──────────────────────────────────┤
│      «appends to text»           │    │ + describe(): String             │    │ + execute / undo                 │
│ + describe(): String             │    └──────────────────────────────────┘    │ + describe(): String             │
└──────────────────────────────────┘                                            └──────────────────────────────────┘

  AHA: every edit is stored as its own inverse. InsertCommand undoes by deleting the same
  text, DeleteCommand undoes by re-inserting the text it captured when it executed, and each
  command keeps a CursorMemento of the caret from before the edit. History therefore holds
  only what changed, never a copy of the whole document.

  Legend:   ◆── composition (owns)    ▼── association (owns, uses or notifies, as labelled)    △── implements
            ┊── dependency (creates, or realises an interface)
            Types are shown as in the Java blueprint. StatusBar is a driver stand-in for a UI.
`} />
          <ul>
            <li><strong>Commands carry what they need to reverse themselves</strong>: <code>DeleteCommand</code> and <code>ReplaceCommand</code> record the removed or replaced text inside <code>execute</code>, so <code>undo</code> needs no extra input and a redo can simply call <code>execute</code> again.</li>
            <li><strong>The manager is text-agnostic</strong>: <code>UndoRedoManager</code> only sees the <code>Command</code> interface and the <code>Document</code> it hands to each call, so adding a new kind of edit never touches it.</li>
            <li><strong>Memento kept small on purpose</strong>: <code>CursorMemento</code> is an immutable record holding only the caret position, which is cheap to store once per step and exact to restore.</li>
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
            <li><strong>Command Pattern (InsertCommand, DeleteCommand, ReplaceCommand)</strong>:
              Each edit becomes an object with <code>execute</code> and <code>undo</code>, so the history is just two stacks of <code>Command</code> values and the manager never needs to know what an edit does.
            </li>
            <li><strong>Memento Pattern (CursorMemento)</strong>:
              <code>Cursor</code> is the originator. <code>save()</code> returns an immutable <code>CursorMemento</code> that each command keeps as its <code>before</code> field, and <code>restore()</code> puts the caret back on undo. Only the caret is snapshotted, never the text.
            </li>
            <li><strong>Observer Pattern (EditorObserver)</strong>:
              <code>TextEditor</code> is the subject and calls <code>onChange(text, cursor)</code> on every registered <code>EditorObserver</code> once per action, so a view, a status bar or an autosave can react without the editor knowing they exist.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade Pattern</Link> (TextEditor)</strong>:
              One class exposes <code>type</code>, <code>deleteRange</code>, <code>replace</code>, <code>moveCursor</code>, <code>undo</code> and <code>redo</code>, and hides the document, the manager and the lock behind them.
            </li>
            <li><strong>Open-Closed Principle</strong>:
              <code>ReplaceCommand</code> needs no change in <code>UndoRedoManager</code>. A new edit type only has to implement <code>Command</code>, and it opts in to coalescing by overriding <code>tryMerge</code>.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Two Stacks of Inverse Commands",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Baseline: snapshot the whole text</h3>
          <p>
            The simplest undo copies the full text onto an undo stack before every edit and pops a copy back on undo. It is easy to get right, but each edit costs <code>O(N)</code> time and <code>O(N)</code> space, where <code>N</code> is the document length. With a 1,000,000 character document and a 100 step history, that is 100,000,000 characters of copies, even if every edit changed a single letter. Typing the five letters of a word would store five near-identical full copies.
          </p>
          <h3>Optimization: store the inverse of each edit (the aha moment)</h3>
          <p>
            An edit already knows exactly what it changed, so the history can keep only that. An insert is undone by deleting the text it inserted, a delete is undone by re-inserting the text it captured, and a replace is undone by replacing the new text with the captured old text. Each step costs <code>O(k)</code> space for <code>k</code> changed characters, and undoing it costs about the same as the edit itself. The two stacks then give the full behaviour.
          </p>
          <ol>
            <li>Executing a command runs it, clears the redo stack, and pushes it on the undo stack.</li>
            <li>Undo pops the undo stack, calls <code>undo</code>, and pushes the command on the redo stack.</li>
            <li>Redo pops the redo stack, calls <code>execute</code> again, and pushes the command back on the undo stack.</li>
            <li>When the undo stack grows past <code>maxHistory</code>, the oldest step at the bottom is dropped. That text stays in the document and simply cannot be undone any more.</li>
          </ol>
          <p>
            In the driver, typing <code>Hello</code>, then <code>&nbsp;world</code>, then <code>!</code> leaves three steps. One undo removes the <code>!</code> and puts the caret at 11, a second removes <code>&nbsp;world</code> and puts the caret at 5, and a redo re-inserts <code>&nbsp;world</code> and leaves the caret at 11.
          </p>
          <h3>Coalescing typed characters</h3>
          <p>
            Undoing one letter at a time is unusable, so a keystroke is merged into the step on top of the undo stack when all four conditions hold. It must be a single typed character, the previous action must also have been typing, the gap since the previous keystroke must be at most <code>coalesceWindowMs</code>, and it must land exactly where the top step ends. The last test lives in <code>InsertCommand.tryMerge</code>, which compares the next position with <code>position + text.length</code> and then appends the character to its own text. The merged step keeps the caret memento from the first keystroke, so one undo deletes the whole run and restores the caret from before the first letter.
          </p>
          <p>
            Any undo, redo, delete, replace or <code>moveCursor</code> closes the typing run, which ends it even when the next keystroke would be contiguous and quick. The driver shows this by moving the caret to 5 and typing <code>&nbsp;world</code> at 100 ms spacing, which still starts a new step. The window is measured between consecutive keystrokes, so a steady typist never splits a run, while a pause longer than the window does. Many editors also end a run at a space or newline, which would be one more condition inside <code>tryMerge</code>. The clock is injected so tests control time, and a production build would pass a monotonic clock.
          </p>
          <h3>When a Memento is the right tool</h3>
          <p>
            Snapshots are the better choice when the state is small or the edit is hard to invert. The caret is the first case, so every command stores a <code>CursorMemento</code> and a selection would extend it. A bulk transform such as format document or sort lines can change text in ways that are awkward to describe as a delta, so a snapshot of the affected range is simpler and obviously correct. A persistent structure such as a rope or a piece table also makes snapshots cheap, because it can copy a short list of pieces instead of the characters. That is how a Git commit can be a full snapshot of a tree while sharing every unchanged object.
          </p>
          <h3>Complexity</h3>
          <ul>
            <li><strong>Edit, undo and redo</strong>: <code>O(N)</code> in the worst case here, because the text after the edit shifts, or is copied for immutable strings. The cost of an undo matches the edit it reverses.</li>
            <li><strong>History memory</strong>: <code>O(k)</code> per step for <code>k</code> changed characters, so at most the sum of the retained edits, against <code>O(H × N)</code> for <code>H</code> snapshots.</li>
            <li><strong>Eviction</strong>: <code>O(1)</code> with a double-ended queue in Java and Python. The TypeScript <code>shift()</code> is <code>O(H)</code>, which is fine for small <code>H</code>.</li>
            <li><strong>Merging a keystroke</strong>: the checks are <code>O(1)</code>, and appending to an immutable string copies the run, so a very long run costs quadratic time overall. A string builder or a list of chunks would make it linear.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>1. Typing a Character</h3>
          <ol>
            <li>The caller invokes <code>type(ch)</code>, which takes the editor lock.</li>
            <li>The editor builds an <code>InsertCommand</code> at the caret position and stores <code>cursor.save()</code> as its <code>before</code> memento.</li>
            <li><code>UndoRedoManager.execute</code> runs the command, so the character is inserted and the caret moves to the end of it.</li>
            <li>The redo stack is cleared.</li>
            <li>If the run is open, the gap is within the window, and <code>tryMerge</code> accepts the position, the character is appended to the top step. Otherwise the command is pushed as a new step and the oldest step is evicted if the cap is exceeded.</li>
            <li>Observers are notified with the new text and caret, and the lock is released.</li>
          </ol>

          <h3>2. Undo</h3>
          <ol>
            <li>The caller invokes <code>undo()</code> and the editor takes its lock.</li>
            <li>If the undo stack is empty the call returns false and nothing changes. This is also what happens after the oldest steps have been evicted.</li>
            <li>Otherwise the top command is popped and its <code>undo</code> runs. An insert deletes its text, a delete re-inserts its captured text, and a replace swaps the old text back. The caret is restored from the <code>before</code> memento.</li>
            <li>The command moves to the redo stack, the typing run is closed, and observers are notified.</li>
          </ol>

          <h3>3. Redo</h3>
          <ol>
            <li>The caller invokes <code>redo()</code>. An empty redo stack returns false, which is what a fresh edit after an undo causes.</li>
            <li>Otherwise the top redo command is popped and <code>execute</code> runs again, which re-applies the edit and sets the caret at its end.</li>
            <li>The command moves back to the undo stack, the run is closed, and observers are notified.</li>
          </ol>

          <h3>4. Delete, Replace and Invalid Input</h3>
          <ol>
            <li><code>deleteRange</code> and <code>replace</code> reject a length below one before any command is built.</li>
            <li>The command is executed first and pushed second. <code>Document</code> validates the range before it mutates anything, so an out-of-range edit throws, and the stacks, the text and the observers are all untouched. The driver shows <code>deleteRange(40, 2)</code> failing while the undo depth stays at 4.</li>
            <li>A valid edit is pushed as a non-typing step, which closes any open typing run.</li>
          </ol>

          <h3>5. Moving the Caret</h3>
          <ol>
            <li><code>moveCursor(pos)</code> rejects a position outside the text.</li>
            <li>Otherwise it moves the caret, seals the typing run so the next keystroke starts a new step, and notifies observers. No command is created, so caret moves are not themselves undoable.</li>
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
            An editor looks single-user, but a background autosave, a spell checker, a plugin or a UI thread plus a macro runner can all call it at once. The shared mutable state is the document text, the caret, both stacks, the typing-run flag with its timestamp, and the observer list. Every one of them is reachable only through <code>TextEditor</code>, and none of the inner classes is thread-safe on its own.
          </p>
          <h3>The races</h3>
          <ul>
            <li><strong>Edit versus undo</strong>: Thread A types a sixth character and is about to merge it into the top step while thread B pops that step and deletes its recorded five characters. The text keeps one stray character, and the step on the redo stack now claims six, so a later redo inserts six more.</li>
            <li><strong>Undo versus undo</strong>: Two threads read the same top step and both call its <code>undo</code>. The second one deletes text that is no longer there or removes someone else&rsquo;s characters, and the step lands on the redo stack twice.</li>
            <li><strong>Edit versus redo</strong>: One thread clears the redo stack because of a new edit while another thread pops from it, so a redo re-applies a step against text it was never recorded for.</li>
            <li><strong>Container corruption</strong>: The text builder and the deques are not safe under concurrent mutation, so even two plain calls can corrupt them.</li>
          </ul>
          <h3>The guard and where it sits</h3>
          <p>
            In Java every public method of <code>TextEditor</code> is <code>synchronized</code>, so the editor&rsquo;s monitor is the single document lock and the text, caret, stacks and flags always change together. The Python version takes a <code>threading.RLock</code> with a <code>with</code> block in every public method, reads included. Both locks are reentrant, so an observer that calls back into the editor on the same thread does not deadlock. TypeScript has no lock because it is single-threaded and every method is synchronous with no <code>await</code>, so one call finishes before the next starts. If an asynchronous step such as autosave is added, it must not await between building a command and executing it.
          </p>
          <p>
            One coarse lock is enough because a document has a single human typist, so contention is negligible and correctness is easy to argue. The cost is that observers run inside the lock. A slow observer stalls typing and undo, and an observer that waits on another thread which needs the editor can deadlock. A production editor copies the text and caret under the lock and delivers the notification after releasing it, usually by posting to the UI thread.
          </p>
          <h3>What the blueprint does not guard</h3>
          <ul>
            <li><strong>Check-then-act across calls</strong>: Each call is atomic but a pair is not. <code>if (undoDepth() &gt; 0) undo()</code> can lose the race, and a caller that reads <code>text()</code> and then calls <code>deleteRange</code> can find that another thread shifted the offsets in between. A hardened API takes a document version with each edit and rejects it when the version is stale, or exposes a compound operation that runs under the lock.</li>
            <li><strong>Whose undo it is</strong>: With several writers on one history, undo reverts the most recent edit by anyone, so one thread can undo another&rsquo;s typing.</li>
            <li><strong>Several authors on different machines</strong>: Every command stores absolute positions, which stay valid only while the document is exactly as the command left it. A remote insert before your edit shifts those positions and invalidates your stack. Collaborative editors use operational transform, which rewrites each concurrent operation against the ones it raced with, or a sequence CRDT, which gives every character a stable identifier so operations do not depend on positions. Undo then becomes a new inverse operation of your own edit, transformed past later edits, instead of a pop from a stack. Neither is implemented here.</li>
          </ul>
          <h3>A test that exposes a broken guard</h3>
          <p>
            The Java and Python drivers run this check. Four threads each type 250 characters into a shared editor, which should end at length 1000 as one coalesced step. Then four threads each run 100 undo and redo pairs, and the driver prints whether the single step sits in exactly one stack with a text length of 0 or 1000 to match. Removing <code>synchronized</code> or the <code>with</code> block should eventually show up as an exception, a wrong depth sum or a text that disagrees with the stacks, though a race may need many runs to fire.
          </p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Below is a runnable Java, TypeScript and Python blueprint of the same design. Each driver types and coalesces a word, undoes and redoes it, shows the redo stack being dropped, replaces and deletes text under a history capped at four steps, and rejects an invalid edit. The Java and Python drivers also run the thread stress check, while TypeScript runs the same final consistency check sequentially because its event loop already serialises calls.</p>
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
          <p>A text editor is the classic home of undo and redo, and the same reversible-command history shows up wherever a system must step backwards through its own changes.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/35-smart-home-system" className="content-internal-link">Smart Home System</Link> keeps a bounded deque of reversible commands and groups them into macros, the multi-step version of this history.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/14-chess-game" className="content-internal-link">Chess Game</Link> pushes each move on a stack and undoes it by reversing the captured state.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> combines Command and Memento for nested transactions, where rollback is a pop off a stack.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/66-music-playlist" className="content-internal-link">Music Playlist Manager</Link> names command-based undo and redo as its extension, which this problem shows in full.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/104-git-version-control" className="content-internal-link">Git Version Control</Link> stores whole-tree snapshots that share unchanged objects, the opposite end of the delta versus snapshot choice.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> turns each edit into an object that can run and reverse itself.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/memento" className="content-internal-link">Memento</Link> snapshots the caret before each edit so undo can put it back.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> lets a view refresh after every action without the editor knowing about it.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing &amp; CQRS</Link> keeps a log of changes instead of state, the same preference for deltas over snapshots that drives this history.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL)</Link> records undo and redo information in a log so a database can reverse or replay its own changes.</li>
          </ul>
        </div>
      ),
    },
  ],
};
