export const title = "Command Pattern";
export const summary = "| | |";
export const content = `# Command Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — for queuing, undo/redo, and parametrizing operations |
| **Appears in** | Job Scheduler, Elevator (request queue), Text Editor (undo/redo), Remote Control, Transaction Log |

## What Problem It Solves

Encapsulate a request as an object. This lets you parameterize clients with different requests, queue or log requests, and support undoable operations.

## The Pattern

<!-- @tabs -->
// @java
import java.util.ArrayDeque;
import java.util.Deque;

// --- Command interface ---
interface Command {
    void execute();
    void undo();
}

// --- Receiver ---
class TextEditor {
    private final StringBuilder content = new StringBuilder();

    public void append(String text) { content.append(text); }
    public void deleteLast(int length) {
        int start = Math.max(0, content.length() - length);
        content.delete(start, content.length());
    }
    public String getContent() { return content.toString(); }
}

// --- Concrete commands ---
class AppendCommand implements Command {
    private final TextEditor editor;
    private final String text;

    public AppendCommand(TextEditor editor, String text) {
        this.editor = editor;
        this.text = text;
    }

    public void execute() {
        editor.append(text);
    }

    public void undo() {
        editor.deleteLast(text.length());
    }
}

// --- Invoker (with undo stack) ---
class CommandHistory {
    private final Deque<Command> history = new ArrayDeque<>();
    private final Deque<Command> redoStack = new ArrayDeque<>();

    public void execute(Command cmd) {
        cmd.execute();
        history.push(cmd);
        redoStack.clear();
    }

    public void undo() {
        if (!history.isEmpty()) {
            Command cmd = history.pop();
            cmd.undo();
            redoStack.push(cmd);
        }
    }

    public void redo() {
        if (!redoStack.isEmpty()) {
            Command cmd = redoStack.pop();
            cmd.execute();
            history.push(cmd);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        TextEditor editor = new TextEditor();
        CommandHistory history = new CommandHistory();

        history.execute(new AppendCommand(editor, "Hello "));
        history.execute(new AppendCommand(editor, "World!"));

        System.out.println("After: " + editor.getContent());  // Hello World!

        history.undo();
        System.out.println("After undo: " + editor.getContent());  // Hello

        history.redo();
        System.out.println("After redo: " + editor.getContent());  // Hello World!
    }
}
// @python
from abc import ABC, abstractmethod

class Command(ABC):
    @abstractmethod
    def execute(self): pass
    @abstractmethod
    def undo(self): pass

class TextEditor:
    def __init__(self):
        self.content = ""
    def append(self, text: str): self.content += text
    def delete_last(self, length: int): self.content = self.content[:-length]

class AppendCommand(Command):
    def __init__(self, editor: TextEditor, text: str):
        self.editor = editor
        self.text = text
    def execute(self): self.editor.append(self.text)
    def undo(self): self.editor.delete_last(len(self.text))

class CommandHistory:
    def __init__(self):
        self._history = []
        self._redo = []
    def execute(self, cmd: Command):
        cmd.execute()
        self._history.append(cmd)
        self._redo.clear()
    def undo(self):
        if self._history:
            cmd = self._history.pop()
            cmd.undo()
            self._redo.append(cmd)
    def redo(self):
        if self._redo:
            cmd = self._redo.pop()
            cmd.execute()
            self._history.append(cmd)

if __name__ == "__main__":
    editor = TextEditor()
    history = CommandHistory()
    history.execute(AppendCommand(editor, "Hello "))
    history.execute(AppendCommand(editor, "World!"))
    print(editor.content)
    history.undo(); print(editor.content)
    history.redo(); print(editor.content)
// @c++
#include <iostream>
#include <stack>
#include <memory>

class Command {
public:
    virtual void execute() = 0;
    virtual void undo() = 0;
    virtual ~Command() = default;
};

class TextEditor {
    std::string content;
public:
    void append(const std::string& text) { content += text; }
    void deleteLast(int len) { content = content.substr(0, content.size() - len); }
    std::string getContent() const { return content; }
};

class AppendCommand : public Command {
    TextEditor& editor;
    std::string text;
public:
    AppendCommand(TextEditor& e, const std::string& t) : editor(e), text(t) {}
    void execute() override { editor.append(text); }
    void undo() override { editor.deleteLast(text.size()); }
};

int main() {
    TextEditor editor;
    std::stack<std::unique_ptr<Command>> history;

    auto cmd1 = std::make_unique<AppendCommand>(editor, "Hello ");
    cmd1->execute(); history.push(std::move(cmd1));

    auto cmd2 = std::make_unique<AppendCommand>(editor, "World!");
    cmd2->execute(); history.push(std::move(cmd2));

    std::cout << editor.getContent() << "\n"; // Hello World!
    history.pop()->undo();
    std::cout << editor.getContent() << "\n"; // Hello
    return 0;
}
<!-- @endtabs -->

## Where Command Appears in LLD Problems

| Problem | Command | Queues or Undo? |
|---|---|---|
| **Job Scheduler** (#32) | ScheduleJob, CancelJob | Queue (execute later) |
| **Elevator** (#3) | GoToFloor, OpenDoor, CloseDoor | Queue (internal request queue) |
| **Remote Control** (general) | TurnOn, TurnOff, VolumeUp | Undo (last action) |
| **Text Editor** / **Excel** (#56) | InsertText, DeleteText, FormatCell | Undo/Redo stack |
| **Chess** (#14) | MovePiece, Castle, Promote | Undo (takeback move) |

## 3-Minute Revision Card

- Command = encapsulate a request as an object. Enables queue, log, undo, redo.
- Components: Command (interface), ConcreteCommand, Invoker (calls execute), Receiver (does the work)
- Undo = keep history stack. Invert operation in \`undo()\`.
- LLD: job scheduler (queue commands), elevator (queue requests), undo/redo systems`;
