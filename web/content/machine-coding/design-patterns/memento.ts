export const title = "Memento Pattern";
export const summary = "| | |";
export const content = `# Memento Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — for save/restore state (undo/checkpoint) |
| **Appears in** | Text editor undo, Game save/checkpoint, Transaction snapshot, Config rollback |

## What Problem It Solves

You need to save and restore an object's state without exposing its internal structure. Memento captures the state in an opaque snapshot, the originator creates/restores from mementos, and the caretaker manages the history.

## The Pattern

<!-- @tabs -->
// @java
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
}
// @python
from dataclasses import dataclass
from typing import Optional

@dataclass
class EditorMemento:
    content: str
    cursor_position: int

class TextEditor:
    def __init__(self):
        self.content = ""
        self.cursor = 0

    def write(self, text: str):
        self.content += text
        self.cursor = len(self.content)

    def save(self) -> EditorMemento:
        return EditorMemento(self.content, self.cursor)

    def restore(self, memento: EditorMemento):
        self.content = memento.content
        self.cursor = memento.cursor_position

    def __repr__(self): return self.content

class EditorHistory:
    def __init__(self):
        self._stack = []

    def push(self, m: EditorMemento): self._stack.append(m)
    def pop(self) -> Optional[EditorMemento]:
        return self._stack.pop() if self._stack else None

if __name__ == "__main__":
    editor = TextEditor()
    history = EditorHistory()

    editor.write("Hello ")
    history.push(editor.save())
    editor.write("World!")
    history.push(editor.save())
    editor.write(" Extra")

    print(f"Current: {editor}")
    editor.restore(history.pop())
    print(f"Undo 1: {editor}")
    editor.restore(history.pop())
    print(f"Undo 2: {editor}")
// @c++
#include <iostream>
#include <stack>

class EditorMemento {
    std::string content;
    int cursor;
public:
    EditorMemento(const std::string& c, int pos) : content(c), cursor(pos) {}
    std::string getContent() const { return content; }
};

class TextEditor {
    std::string content;
    int cursor = 0;
public:
    void write(const std::string& text) { content += text; cursor = content.size(); }
    EditorMemento save() const { return EditorMemento(content, cursor); }
    void restore(const EditorMemento& m) { content = m.getContent(); }
    std::string getContent() const { return content; }
};

int main() {
    TextEditor editor;
    std::stack<EditorMemento> history;

    editor.write("Hello ");
    history.push(editor.save());
    editor.write("World!");
    history.push(editor.save());

    std::cout << "Current: " << editor.getContent() << "\n";
    editor.restore(history.top()); history.pop();
    std::cout << "Undo: " << editor.getContent() << "\n";
    return 0;
}
<!-- @endtabs -->

## 3-Minute Revision Card

- Memento = externalized snapshot of object state, enabling undo/restore
- Originator creates/restores mementos. Caretaker manages history. Memento is opaque to caretaker.
- Protects encapsulation: originator is the only one that reads/writes memento internals
- LLD: text editor undo, game checkpoints, transaction rollback, config snapshots`;
