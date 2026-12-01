import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Memento Pattern";
export const summary = "Memento captures an object's internal state in an opaque snapshot so the object can later be restored to it, without exposing its fields to anyone else. Reach for it when you need undo, rollback or restore points and the state is too private or too tangled to copy from the outside.";

export const content: ProblemContent = {
  slug: "memento",
  title: "Memento Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You need to save and later restore an object's state without exposing its internal structure. Memento does this with three roles. The originator is the object whose state is saved, and it creates a memento from its current state and restores itself from one. The memento is an opaque snapshot that holds the saved values. The caretaker stores the mementos, for example on a history stack, but never looks inside them.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Memento Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Three problems keep a snapshot of state so they can go back to it. The first is the cleanest example of the pattern, and the other two use the same idea in a looser form.</p>
          <ContentTable
            headers={["Problem", "Originator", "Memento", "Caretaker and restore"]}
            rows={[
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/105-text-editor-undo-redo" className="content-internal-link">Text Editor with Undo and Redo</Link>,
                "Originator": "`Cursor`, through `save()` and `restore()`",
                "Memento": "`CursorMemento`, an immutable record of the caret position and nothing else",
                "Caretaker and restore": "`InsertCommand`, `DeleteCommand` and `ReplaceCommand` each keep one as their `before` field, and undo calls `restore(before)` to put the caret back"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/39-in-memory-db-sql" className="content-internal-link">In-Memory SQL Database</Link>,
                "Originator": "`Table`, through `getRawRows()` and `restoreRows()`",
                "Memento": "A copy of every row of every table, held as a plain list instead of an opaque class",
                "Caretaker and restore": "`Transaction.begin()` stores the copies in its `snapshots` map, `commit()` throws them away and `rollback()` calls `restoreRows` on each table"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/98-backup-manager" className="content-internal-link">Backup Manager</Link>,
                "Originator": "The live file set that the caller passes to `performBackup`",
                "Memento": "`BackupManifest`, a timestamped record of file checksums that is either full or only the changes since its parent",
                "Caretaker and restore": "`BackupManager` keeps every manifest in `backupRegistry` and `backupHistory`, and `resolveState` rebuilds the files at any point by replaying the chain from the last full backup"
              }
            ]}
          />
          <p>The Backup Manager is the loosest fit because an incremental manifest holds only the differences, so restoring needs the whole chain rather than one snapshot. The text editor also shows how Memento sits beside the <Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command Pattern</Link>. Each command knows how to undo its own text change, and the memento records only where the caret was before the change.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <p>The first tab is a text editor. <code>TextEditor</code> is the originator, <code>EditorMemento</code> is the snapshot of content and cursor, and <code>EditorHistory</code> is the caretaker that pushes mementos on a stack so two undos walk back through two saved states. The second tab is the smallest version, one <code>TextState</code> snapshot saved and restored by hand.</p>
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A text editor that saves snapshots of its content and cursor so undo can
// walk back through earlier states.
//
// WHERE THE MEMENTO FITS IN:
// EditorMemento is the Memento holding the saved values. TextEditor is the
// Originator whose state changes. EditorHistory is the Caretaker that keeps
// the mementos on a stack.
// ────────────────────────────────────────────────────────────────────────────
import java.util.ArrayDeque;
import java.util.Deque;

// --- Memento (opaque snapshot) ---
class EditorMemento {
    private final String content;
    private final int cursorPosition;

    EditorMemento(String content, int cursorPosition) {
        this.content = content;
        this.cursorPosition = cursorPosition;
    }

    String getContent() { return content; }
    int getCursorPosition() { return cursorPosition; }
}

// --- Originator ---
class TextEditor {
    private String content = "";
    private int cursorPosition = 0;

    public void write(String text) {
        content += text;
        cursorPosition = content.length();
    }

    public void deleteLast(int chars) {
        if (content.length() >= chars) {
            content = content.substring(0, content.length() - chars);
            cursorPosition = content.length();
        }
    }

    // Save state to memento
    public EditorMemento save() {
        return new EditorMemento(content, cursorPosition);
    }

    // Restore state from memento
    public void restore(EditorMemento memento) {
        this.content = memento.getContent();
        this.cursorPosition = memento.getCursorPosition();
    }

    public String getContent() { return content; }
}

// --- Caretaker ---
class EditorHistory {
    private final Deque<EditorMemento> history = new ArrayDeque<>();

    public void push(EditorMemento memento) {
        history.push(memento);
    }

    public EditorMemento pop() {
        return history.isEmpty() ? null : history.pop();
    }
}

public class Main {
    public static void main(String[] args) {
        TextEditor editor = new TextEditor();
        EditorHistory history = new EditorHistory();

        editor.write("Hello ");
        history.push(editor.save());

        editor.write("World!");
        history.push(editor.save());

        editor.write(" This is extra.");
        System.out.println("Current: " + editor.getContent());

        // Undo twice
        EditorMemento restored = history.pop();
        if (restored != null) editor.restore(restored);
        System.out.println("Undo 1: " + editor.getContent());

        restored = history.pop();
        if (restored != null) editor.restore(restored);
        System.out.println("Undo 2: " + editor.getContent());
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: TEXT HISTORY UNDO MEMENTO ───────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// The smallest version of a text editor undo. One snapshot of the text is
// saved by hand and restored later.
//
// WHERE THE MEMENTO FITS IN:
// TextState is the Memento. TextEditor is the Originator that creates and
// restores it. Main plays the Caretaker by holding state1 itself.
// ────────────────────────────────────────────────────────────────────────────
class TextState {
    private final String text;
    public TextState(String t) { this.text = t; }
    public String getText() { return text; }
}

class TextEditor {
    private String text = "";
    public void write(String val) { text += val; }
    public TextState save() { return new TextState(text); }
    public void restore(TextState m) { this.text = m.getText(); }
    public String getText() { return text; }
}

public class Main {
    public static void main(String[] args) {
        TextEditor editor = new TextEditor();
        editor.write("Version 1. ");
        TextState state1 = editor.save();
        editor.write("Version 2.");
        System.out.println("Current: " + editor.getText());
        editor.restore(state1);
        System.out.println("Restored: " + editor.getText());
    }
}`
              }
            ]}
          />
        </div>
      ),
    }
  ],
};
