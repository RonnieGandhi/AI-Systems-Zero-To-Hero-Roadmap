import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Memento Pattern";
export const summary = "Walkthrough of the Memento Pattern design pattern.";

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
          <p>You need to save and restore an object's state without exposing its internal structure. Memento captures the state in an opaque snapshot, the originator creates/restores from mementos, and the caretaker manages the history.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A graphical canvas history buffer saving intermediate drafts to enable
// instant Ctrl-Z restores.
//
// WHERE THE MEMENTO FITS IN:
// CanvasState acts as the Memento storing values. CanvasEditor is the
// Originator whose internal state changes. History represents the Caretaker
// tracking history.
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
// A backup utility in a text document workspace archiving snapshots before
// editing files.
//
// WHERE THE MEMENTO FITS IN:
// TextState is the Memento. TextEditor acts as the Originator managing
// states.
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
